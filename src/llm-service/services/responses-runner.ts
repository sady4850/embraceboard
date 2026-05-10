import type {
  ResponseCreateParamsStreaming,
  ResponseInput,
  ResponseStreamEvent,
} from 'openai/resources/responses/responses';
import { openai } from './openai.service';
import { DEFAULT_REASONING_MODE, type ReasoningMode } from '../types/planner';
import {
  executeFunctionCall,
  type FunctionCallContext,
  type FunctionCallResult,
  type FunctionCallResultBlock,
} from './function-tools.service';

type ResponseContent = any;
type ResponseInputMessage = {
  role: 'user' | 'assistant' | 'system' | 'developer';
  content: ResponseContent;
};

type StreamCallbacks = {
  onToken: (chunk: string) => void;
  onDone: (payload?: { usage?: any; responseId?: string }) => void;
  onError: (error: Error) => void;
  onToolCallStart?: (payload: { toolName: string; args: unknown }) => void;
  onToolCallResult?: (payload: { toolName: string; result: unknown }) => void;
};

type ToolDefinition = Record<string, unknown>;

export interface ResponsesStreamOptions extends StreamCallbacks {
  model: string;
  instructions?: string;
  input: ResponseInputMessage[];
  tools?: ToolDefinition[];
  roomId?: string;
  viewerUserId?: string;
  userId?: string;
  signal?: AbortSignal;
  reasoningMode?: ReasoningMode;
  promptCacheRetention?: 'short' | 'long' | '24h';
  functionCallHandler?: (
    name: string,
    args: unknown,
    context: FunctionCallContext,
  ) => Promise<FunctionCallResult>;
}

type StreamFactory = (
  body: ResponseCreateParamsStreaming,
  options?: { signal?: AbortSignal },
) => Promise<AsyncIterable<ResponseStreamEvent>> | AsyncIterable<ResponseStreamEvent>;

const defaultStreamFactory: StreamFactory = async (body, options) =>
  openai.responses.stream(body, options);

type PendingFunctionCall = {
  itemId: string;
  callId?: string;
  name: string;
  arguments: string;
  parsedArgs?: unknown;
  outputIndex?: number;
};

type ContinuationItem = {
  outputIndex: number;
  callId: string;
  toolName: string;
  output: string | FunctionCallResultBlock[];
};

const defaultFunctionCallHandler = (
  name: string,
  args: unknown,
  context: FunctionCallContext,
) => executeFunctionCall(name, args, context);

export class ResponsesRunner {
  private readonly streamFactory: StreamFactory;

  constructor(deps?: {
    streamFactory?: StreamFactory;
  }) {
    this.streamFactory = deps?.streamFactory ?? defaultStreamFactory;
  }

  async stream(options: ResponsesStreamOptions): Promise<void> {
    let currentInput = [...options.input] as ResponseInput;
    let aggregatedUsage: any | undefined;
    let lastResponseId: string | undefined;
    let previousResponseId: string | undefined;

    while (true) {
      const requestBody = this.buildRequestBody(currentInput, options, previousResponseId);
      const stream = await this.streamFactory(requestBody, { signal: options.signal });
      const { continuation, usage, responseId } = await this.consumeStream(stream, options);
      if (usage) {
        aggregatedUsage = mergeUsage(aggregatedUsage, usage);
      }
      if (responseId) {
        lastResponseId = responseId;
      }
      if (!continuation) {
        options.onDone({ usage: aggregatedUsage, responseId: lastResponseId });
        return;
      }

      if (!lastResponseId) {
        throw new Error('Missing response id for continuation; cannot set previous_response_id.');
      }
      previousResponseId = lastResponseId;
      currentInput = continuation;
    }
  }

  private async consumeStream(
    stream: AsyncIterable<ResponseStreamEvent>,
    options: ResponsesStreamOptions,
  ): Promise<{ continuation?: ResponseInput; usage?: any; responseId?: string }> {
    const pendingFunctionCalls = new Map<string, PendingFunctionCall>();
    const continuationItems: ContinuationItem[] = [];
    const runFunctionCall = options.functionCallHandler ?? defaultFunctionCallHandler;
    let completedUsage: any | undefined;
    let completedResponseId: string | undefined;

    try {
      for await (const event of stream) {
        // Debug: log event types to help identify streaming events
        if (process.env.DEBUG_EVENTS === 'true' && event.type !== 'response.output_text.delta') {
          console.log('[ResponsesRunner] Event:', event.type, event);
        }

        switch (event.type) {
          case 'response.created':
            break;
          case 'response.output_text.delta':
            options.onToken(event.delta);
            break;
          case 'response.completed': {
            const completion = event as any;
            completedUsage = completion?.response?.usage;
            completedResponseId = completion?.response?.id;
            if (continuationItems.length === 0) {
              return { continuation: undefined, usage: completedUsage, responseId: completedResponseId };
            }
            return {
              continuation: this.buildContinuationInput(continuationItems),
              usage: completedUsage,
              responseId: completedResponseId,
            };
          }
          case 'error':
            throw new Error(event.message || 'OpenAI response error');
          case 'response.output_item.added':
            if ((event.item as any).type === 'function_call') {
              const itemId = (event.item as any).id;
              const name = (event.item as any).name ?? 'function';
              const callId = (event.item as any).call_id;
              pendingFunctionCalls.set(itemId, {
                itemId,
                callId,
                name,
                arguments: '',
                outputIndex: (event as any).output_index ?? 0,
              });
            }
            break;
          case 'response.output_item.done':
            if ((event.item as any).type === 'function_call') {
              const itemId = (event.item as any).id;
              const call = pendingFunctionCalls.get(itemId);
              if (call) {
                call.callId = call.callId ?? (event.item as any).call_id;
                const callId = this.requireCallId(call);
                const parsedArgs = call.parsedArgs ?? this.parseCallArguments(call);
                try {
                  const result = await runFunctionCall(call.name, parsedArgs ?? {}, {
                    roomId: options.roomId,
                    viewerUserId: options.viewerUserId,
                    userId: options.userId,
                  });
                  continuationItems.push({
                    outputIndex: call.outputIndex ?? 0,
                    callId,
                    toolName: call.name,
                    output: this.toFunctionCallOutput(result),
                  });
                  options.onToolCallResult?.({
                    toolName: call.name,
                    result: result.result,
                  });
                } catch (error: any) {
                  const err = error instanceof Error ? error : new Error(String(error));
                  continuationItems.push({
                    outputIndex: call.outputIndex ?? 0,
                    callId,
                    toolName: call.name,
                    output: this.toToolErrorOutput(call.name, err),
                  });
                  options.onToolCallResult?.({
                    toolName: call.name,
                    result: { success: false, error: err.message },
                  });
                } finally {
                  pendingFunctionCalls.delete(itemId);
                }
              }
            }
            break;
          default:
            this.handleFunctionEvent(event as any, pendingFunctionCalls, options);
            break;
        }
      }
    } catch (error: any) {
      options.onError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }

    if (continuationItems.length === 0) {
      return { continuation: undefined, usage: completedUsage, responseId: completedResponseId };
    }
    return {
      continuation: this.buildContinuationInput(continuationItems),
      usage: completedUsage,
      responseId: completedResponseId,
    };
  }

  private handleFunctionEvent(
    event: any,
    pendingFunctionCalls: Map<string, PendingFunctionCall>,
    options: ResponsesStreamOptions,
  ): void {
    const eventType = event.type as string;

    if (eventType === 'response.function_call_arguments.delta') {
      const call = pendingFunctionCalls.get(event.item_id);
      if (call) {
        call.callId = call.callId ?? event.call_id;
        call.arguments += event.delta || '';
      }
    } else if (eventType === 'response.function_call_arguments.done') {
      const call = pendingFunctionCalls.get(event.item_id);
      if (call) {
        call.callId = call.callId ?? event.call_id;
        call.arguments = event.arguments ?? call.arguments;
        const parsedArgs = this.parseCallArguments(call);
        call.parsedArgs = parsedArgs;
        options.onToolCallStart?.({
          toolName: call.name,
          args: parsedArgs,
        });
      }
    }
  }

  private parseCallArguments(call: PendingFunctionCall): unknown {
    if (!call.arguments) return {};
    try {
      return JSON.parse(call.arguments);
    } catch (error: any) {
      return {
        __parseError: true,
        message: error?.message || 'Invalid JSON arguments',
      };
    }
  }

  private buildContinuationInput(items: ContinuationItem[]): ResponseInput {
    const sorted = items.sort((a, b) => a.outputIndex - b.outputIndex);
    return sorted.map(
      (item) =>
        ({
          type: 'function_call_output',
          call_id: item.callId,
          output: item.output as any,
        }) as any,
    ) as any;
  }

  private requireCallId(call: PendingFunctionCall): string {
    if (call.callId && typeof call.callId === 'string') return call.callId;

    const payload = {
      metric: 'executor.missing_call_id',
      tool: call.name,
      itemId: call.itemId,
      hasArgs: Boolean(call.arguments),
    };
    try {
      console.error(JSON.stringify(payload));
    } catch {
      // ignore
    }

    throw new Error(
      `Missing call_id for function_call itemId=${call.itemId} tool=${call.name}; cannot send function_call_output.`,
    );
  }

  private toFunctionCallOutput(result: FunctionCallResult): string | FunctionCallResultBlock[] {
    const blocks = Array.isArray(result.blocks) ? result.blocks : [];
    if (blocks.length > 0) return blocks;
    return JSON.stringify(result.result ?? {});
  }

  private toToolErrorOutput(toolName: string, error: Error): string {
    const code = (error as any)?.code;
    const retryable = typeof code === 'string' ? code.startsWith('SNAPSHOT_') || code === 'ROOM_NOT_READY' : false;
    return JSON.stringify({
      success: false,
      tool: toolName,
      error: { code: typeof code === 'string' ? code : 'TOOL_ERROR', message: error.message },
      retryable,
      guidance: retryable
        ? 'If needed, ask the user to retry the action and call this tool again (prefer low resolution for snapshots).'
        : 'Ask the user for missing context or choose an alternative tool; do not repeat failing calls without new information.',
    });
  }

  private buildRequestBody(
    input: ResponseInput,
    options: ResponsesStreamOptions,
    previousResponseId?: string,
  ): ResponseCreateParamsStreaming {
    const effort: ReasoningMode = options.reasoningMode || DEFAULT_REASONING_MODE;
    const baseBody: ResponseCreateParamsStreaming = {
      model: options.model,
      instructions: options.instructions,
      input,
      stream: true,
      parallel_tool_calls: true,
      max_output_tokens: parseInt(process.env.OPENAI_MAX_OUTPUT_TOKENS || '4096', 10),
      tools: options.tools && options.tools.length > 0 ? (options.tools as any) : undefined,
      // Only attach reasoning to models that support it. gpt-4o et al. reject
      // any `reasoning` field; reasoning models (o1/o3) require it.
      ...(effort !== 'none' ? { reasoning: { effort } } : {}),
    };
    if (previousResponseId) {
      (baseBody as any).previous_response_id = previousResponseId;
    }
    if (options.promptCacheRetention) {
      (baseBody as any).prompt_cache_retention = options.promptCacheRetention;
    }
    if (process.env.DEBUG_RESPONSES_INPUT === 'true') {
      try {
        const snapshot = input.map((item: any) => {
          if (item?.type === 'function_call_output') {
            return {
              type: item.type,
              call_id: item.call_id,
              output:
                Array.isArray(item.output) && item.output.length
                  ? item.output.map((c: any) =>
                      c?.type === 'input_image'
                        ? { type: c.type, image_url_len: String(c.image_url || '').length }
                        : c
                    )
                  : item.output,
            };
          }
          return {
            role: item?.role,
            content:
              Array.isArray(item?.content) && item.content.length
                ? item.content.map((c: any) =>
                    c?.type === 'input_image'
                      ? { type: c.type, image_url_len: String(c.image_url || '').length }
                      : c
                  )
                : item?.content,
          };
        });
        const snap = JSON.stringify(snapshot);
        if (snap.length <= 512) {
          (baseBody as any).metadata = {
            debug_input_snapshot: snap,
          };
        }
      } catch {
        // ignore debug failures
      }
    }
    return baseBody;
  }
}

function mergeUsage(base: any | undefined, incoming: any | undefined): any | undefined {
  if (!incoming) return base;
  if (!base) return incoming;

  const merged: any = { ...base };

  const sumField = (field: string) => {
    const a = typeof base[field] === 'number' ? base[field] : 0;
    const b = typeof incoming[field] === 'number' ? incoming[field] : 0;
    merged[field] = a + b;
  };

  sumField('input_tokens');
  sumField('output_tokens');
  sumField('total_tokens');

  // Merge input token details (image/text/cached)
  const inputDetails =
    (incoming as any).input_tokens_details ||
    (incoming as any).input_token_details;
  const baseDetails =
    (base as any).input_tokens_details ||
    (base as any).input_token_details;

  if (inputDetails || baseDetails) {
    const mergedDetails: any = { ...(baseDetails || {}) };
    const sumDetail = (key: string) => {
      const a = baseDetails && typeof baseDetails[key] === 'number' ? baseDetails[key] : 0;
      const b = inputDetails && typeof inputDetails[key] === 'number' ? inputDetails[key] : 0;
      if (a + b > 0) mergedDetails[key] = a + b;
    };
    ['image_tokens', 'text_tokens', 'cached_tokens', 'audio_tokens'].forEach(sumDetail);
    if (Object.keys(mergedDetails).length > 0) {
      merged.input_tokens_details = mergedDetails;
    }
  }

  // Merge output token details (reasoning, audio)
  const outputDetails = (incoming as any).output_tokens_details;
  const baseOutputDetails = (base as any).output_tokens_details;
  if (outputDetails || baseOutputDetails) {
    const mergedOutputDetails: any = { ...(baseOutputDetails || {}) };
    const sumOut = (key: string) => {
      const a = baseOutputDetails && typeof baseOutputDetails[key] === 'number' ? baseOutputDetails[key] : 0;
      const b = outputDetails && typeof outputDetails[key] === 'number' ? outputDetails[key] : 0;
      if (a + b > 0) mergedOutputDetails[key] = a + b;
    };
    ['reasoning_tokens', 'text_tokens', 'audio_tokens'].forEach(sumOut);
    if (Object.keys(mergedOutputDetails).length > 0) {
      merged.output_tokens_details = mergedOutputDetails;
      if (typeof mergedOutputDetails.reasoning_tokens === 'number') {
        merged.reasoning_tokens = mergedOutputDetails.reasoning_tokens;
      }
    }
  }

  return merged;
}

export const responsesRunner = new ResponsesRunner();
