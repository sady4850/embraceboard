import type {
  ResponseCreateParamsStreaming,
  ResponseInput,
  ResponseStreamEvent,
} from 'openai/resources/responses/responses';
import { openai } from './openai.service';
import { DEFAULT_REASONING_MODE, type ReasoningMode } from '../types/planner';

type ResponseInputMessage = {
  role: 'user' | 'assistant' | 'system' | 'developer';
  content: string;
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
  signal?: AbortSignal;
  reasoningMode?: ReasoningMode;
}

type StreamFactory = (
  body: ResponseCreateParamsStreaming,
  options?: { signal?: AbortSignal },
) => Promise<AsyncIterable<ResponseStreamEvent>> | AsyncIterable<ResponseStreamEvent>;

const defaultStreamFactory: StreamFactory = async (body, options) =>
  openai.responses.stream(body, options);

interface PendingMcpCall {
  itemId: string;
  callId: string;
  name: string;
  arguments: string;
}

export class ResponsesRunner {
  private readonly streamFactory: StreamFactory;

  constructor(deps?: {
    streamFactory?: StreamFactory;
  }) {
    this.streamFactory = deps?.streamFactory ?? defaultStreamFactory;
  }

  async stream(options: ResponsesStreamOptions): Promise<void> {
    let currentInput = [...options.input] as ResponseInput;

    while (true) {
      const requestBody = this.buildRequestBody(currentInput, options);
      const stream = await this.streamFactory(requestBody, { signal: options.signal });
      const continuation = await this.consumeStream(stream, options);
      if (!continuation) {
        return;
      }
      currentInput = [...currentInput, ...continuation];
    }
  }

  private async consumeStream(
    stream: AsyncIterable<ResponseStreamEvent>,
    options: ResponsesStreamOptions,
  ): Promise<ResponseInput | undefined> {
    const pendingMcpCalls = new Map<string, PendingMcpCall>();

    try {
      for await (const event of stream) {
        // Debug: log event types to help identify MCP events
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
            const usage = completion?.response?.usage;
            const responseId = completion?.response?.id;
            options.onDone({ usage, responseId });
            return undefined;
          }
          case 'error':
            throw new Error(event.message || 'OpenAI response error');
          case 'response.output_item.added':
            if ((event.item as any).type === 'mcp_call') {
              // Track MCP call when item is added
              const itemId = (event.item as any).id;
              const name = (event.item as any).name ?? 'mcp_tool';
              pendingMcpCalls.set(itemId, {
                itemId,
                callId: itemId,
                name,
                arguments: '',
              });
            }
            break;
          case 'response.output_item.done':
            // Handle MCP call completion with output
            if ((event.item as any).type === 'mcp_call') {
              const itemId = (event.item as any).id;
              const mcpCall = pendingMcpCalls.get(itemId);
              if (mcpCall) {
                const output = (event.item as any).output;
                let parsedOutput: unknown;
                try {
                  parsedOutput = typeof output === 'string' ? JSON.parse(output) : output;
                } catch {
                  parsedOutput = output;
                }
                // Notify frontend that MCP tool completed
                options.onToolCallResult?.({
                  toolName: mcpCall.name,
                  result: parsedOutput,
                });
                pendingMcpCalls.delete(itemId);
              }
            }
            break;
          default:
            // Handle MCP-specific events (not yet in OpenAI SDK types)
            this.handleMcpEvent(event as any, pendingMcpCalls, options);
            break;
        }
      }
    } catch (error: any) {
      options.onError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }

    return undefined;
  }

  private handleMcpEvent(
    event: any,
    pendingMcpCalls: Map<string, PendingMcpCall>,
    options: ResponsesStreamOptions,
  ): void {
    const eventType = event.type as string;

    // Handle MCP-specific events with correct naming (underscores, not dots)
    if (eventType === 'response.mcp_call_arguments.delta') {
      const mcpCall = pendingMcpCalls.get(event.item_id);
      if (mcpCall) {
        mcpCall.arguments += event.delta || '';
      }
    } else if (eventType === 'response.mcp_call_arguments.done') {
      const mcpCall = pendingMcpCalls.get(event.item_id);
      if (mcpCall) {
        mcpCall.arguments = event.arguments ?? mcpCall.arguments;
        const parsedArgs = this.parseCallArguments(mcpCall);
        options.onToolCallStart?.({
          toolName: mcpCall.name,
          args: parsedArgs,
        });
      }
    }
    // Note: Tool result is handled in response.output_item.done case above
    // Ignore other MCP event types (in_progress, completed, etc.)
  }

  private parseCallArguments(call: PendingMcpCall): unknown {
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

  private buildRequestBody(
    input: ResponseInput,
    options: ResponsesStreamOptions,
  ): ResponseCreateParamsStreaming {
    const effort: ReasoningMode = options.reasoningMode || DEFAULT_REASONING_MODE;
    return {
      model: options.model,
      instructions: options.instructions,
      input,
      stream: true,
      parallel_tool_calls: true,
      max_output_tokens: parseInt(process.env.OPENAI_MAX_OUTPUT_TOKENS || '4096', 10),
      tools: options.tools && options.tools.length > 0 ? (options.tools as any) : undefined,
      reasoning: {
        effort,
      },
    };
  }
}

export const responsesRunner = new ResponsesRunner();
