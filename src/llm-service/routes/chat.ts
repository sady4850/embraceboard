import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { planMessage, PlannerServiceError } from '../services/planning.service';
import { sessionManager } from '../services/session-manager';
import { requireStreamToken } from '../middleware/stream-auth';
import { acquireStreamSlot } from '../middleware/concurrency';
import { validateRequest, PlanRequestSchema, ExecuteRequestSchema } from '../types/schemas';
import { responsesRunner } from '../services/responses-runner';
import { sendSSE } from '../types/sse';
import { planStore } from '../services/plan-store';
import { getToolMetadata, type RegisteredToolName } from '../tool-registry';
import { DEFAULT_REASONING_MODE, normalizeReasoningMode } from '../types/planner';
import type { PlannerResponse, ReasoningMode } from '../types/planner';
import {
  sceneMirrorService,
  SnapshotTooLargeError,
  RoomLimitExceededError,
} from '../services/scene-mirror.service';
import { trackUsage, checkQuota } from '../services/usage-tracking.service';

const chatRouter = Router();
const chatStreamRouter = Router();
const DEFAULT_STREAM_INSTRUCTIONS =
  [
    'You are the EmbraceBoard canvas assistant. Respond concisely and reference the live canvas when possible.',
    'Always use available tools to inspect the current canvas before answering questions about counts, elements, or the live board state; do not rely on prior messages for canvas facts.',
    'Snapshot tools: prefer low resolution first; if details are unreadable, request high once. If hashStatus is "unchanged", mention that you are reusing the previous image and avoid reattaching the payload.',
    'CRITICAL: When a tool returns success=true or "TASK COMPLETE", STOP calling that tool. Do NOT retry successful tool calls. Each tool should be called at most once per user request unless explicitly needed for verification.',
    'When using search_documents tool results, include citation markers in your response using full-width brackets: 〖R:1〗 for the first result, 〖R:2〗 for the second, etc. Place citations immediately after the information you\'re referencing from the documents.',
  ].join(' ');

// POST /v1/chat/plan
chatRouter.post('/plan', validateRequest(PlanRequestSchema), async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const requestId = (req as any).id;
  const startTime = Date.now();
  const { message = '', sessionId = 'default', plannerModel, history } = req.body || {};
  if (!message)
    return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'message required', requestId });

  // Configuration flags
  const maxHistory = parseInt(process.env.PLANNER_MAX_HISTORY_MESSAGES || '20', 10);
  const useHistory = process.env.PLANNER_USE_HISTORY !== 'false';
  const usePlanner = process.env.PLANNER_ENABLED !== 'false';

  // Check if planner is disabled
  if (!usePlanner) {
    return res.json({ success: true, planId: null, plan: null, requestId, disabled: true });
  }

  try {
    // Check quota before planning
    await checkQuota(userId);

    // Use provided history or fetch from session manager, with truncation
    const conversationHistory = useHistory
      ? (history || sessionManager.getMessages(userId, sessionId).slice(-maxHistory).map((m) => ({
          role: m.role,
          content: m.content,
          ...(m.name ? { name: m.name } : {}),
        })))
      : [];

    // Log history length for observability
    logMetric({ metric: 'planner.history_length', value: conversationHistory.length, requestId });
    logMetric({
      metric: 'planner.history_preview',
      requestId,
      count: conversationHistory.length,
      items: conversationHistory.map((m: { role: string; content: string; name?: string | undefined }) => ({
        role: m.role,
        name: m.name,
        contentPreview: m.content.slice(0, 200),
        contentLength: m.content.length,
      })),
    });

    // Write the user turn once here (before planning so failures still record the turn)
    const userMessageTimestamp = new Date().toISOString();
    sessionManager.addMessage(userId, sessionId, {
      id: `${userMessageTimestamp}:u`, // Align with existing timestamp:id pattern
      role: 'user',
      content: message,
      timestamp: userMessageTimestamp,
    });

    const { planId, plan, modelUsed, droppedTools, usage } = await planMessage(message, {
      plannerModel,
      history: conversationHistory
    });
    const latency = Date.now() - startTime;

    // Track usage (fire-and-forget)
    if (usage) {
      trackUsage({
        userId,
        model: modelUsed,
        usage: {
          input_tokens: usage.input_tokens,
          output_tokens: usage.output_tokens,
          total_tokens: usage.total_tokens,
        },
        metadata: {
          phase: 'planning',
          sessionId,
          // planId not available in trackUsage params but could be added to metadata
        },
      }).catch(err => console.error('Failed to track planning usage:', err));
    }

    logPlannerModel(modelUsed, requestId);
    logPlannerLatency(latency, requestId);
    logPlannerTools(plan.tools, requestId);
    logPlannerToolsDropped(droppedTools, requestId);

    return res.json({ success: true, planId, plan, requestId });
  } catch (error) {
    if (error instanceof PlannerServiceError) {
      logPlannerError(error, requestId);
      const { code, publicMessage } = classifyPlannerError(error);
      return res.status(500).json({
        success: false,
        code,
        error: publicMessage,
        requestId,
        details: { message: error.message, ...(error.details || {}) },
      });
    }
    if ((error as Error).message === 'Quota exceeded') {
      return res.status(403).json({
        success: false,
        code: 'QUOTA_EXCEEDED',
        error: 'Monthly AI token quota exceeded. Please upgrade your plan or wait for the next billing cycle.',
        requestId,
      });
    }
    throw error;
  }
});

function logMetric(entry: Record<string, unknown>) {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      ...entry,
    }),
  );
}

function logPlannerModel(model: string, requestId: string) {
  logMetric({ metric: 'planner.model_used', model, requestId });
}

function logPlannerLatency(latencyMs: number, requestId: string) {
  logMetric({ metric: 'planner.latency_ms', value: latencyMs, requestId });
}

function logPlannerTools(tools: string[] | undefined, requestId: string) {
  (tools || []).forEach((tool) => {
    logMetric({ metric: 'planner.tool_selected', tool, requestId });
  });
}

function logPlannerToolsDropped(tools: string[] | undefined, requestId: string) {
  (tools || []).forEach((tool) => {
    logMetric({ metric: 'planner.tool_dropped', tool, reason: 'invalid', requestId });
  });
}

function logPlannerError(error: PlannerServiceError, requestId: string) {
  logMetric({
    metric: 'planner.error',
    requestId,
    message: error.message,
  });
}

function classifyPlannerError(error: PlannerServiceError): { code: string; publicMessage: string } {
  const message = error.message || 'Planner failed';
  if (/connection error/i.test(message)) {
    return { code: 'PLANNER_CONNECTION_ERROR', publicMessage: message };
  }
  return { code: 'PLANNER_API_ERROR', publicMessage: message };
}

function logExecutorModel(model: string, requestId: string) {
  logMetric({ metric: 'executor.model_used', model, requestId });
}

function logExecutorLatency(latencyMs: number, requestId: string) {
  logMetric({ metric: 'executor.latency_ms', value: latencyMs, requestId });
}

function logExecutorToolCalled(toolName: string, requestId: string) {
  logMetric({ metric: 'executor.tool_called', tool: toolName, requestId });
}

function logExecutorToolDropped(toolName: string, reason: string, requestId: string) {
  logMetric({ metric: 'executor.tool_dropped', tool: toolName, reason, requestId });
}

function logExecutorReasoningMode(details: { requestId: string; mode: ReasoningMode; source: 'env' | 'plan' | 'default' }) {
  logMetric({
    metric: 'executor.reasoning_mode',
    requestId: details.requestId,
    mode: details.mode,
    source: details.source,
  });
}

function sanitizeToolResult(result: unknown): unknown {
  if (!result || typeof result !== 'object') return result;
  const payload = { ...(result as any) };
  if (typeof payload.dataUrl === 'string') {
    payload.dataUrl = '[omitted]';
  }
  return payload;
}

function normalizeUsageForSSE(usage: any): any {
  if (!usage || typeof usage !== 'object') return usage;
  const normalized = { ...usage };
  const inputDetails =
    (usage as any).input_tokens_details ||
    (usage as any).input_token_details;
  if (inputDetails && typeof inputDetails === 'object') {
    const imageTokens = (inputDetails as any).image_tokens;
    const textTokens = (inputDetails as any).text_tokens;
    if (typeof imageTokens === 'number') {
      (normalized as any).image_tokens = imageTokens;
    }
    if (typeof textTokens === 'number') {
      (normalized as any).text_tokens = textTokens;
    }
  }
  return normalized;
}

function logExecutorStreamInit(details: {
  requestId: string;
  streamId: string;
  hasPlanId: boolean;
  hasInlinePlan: boolean;
  hasRoomContext: boolean;
  hasCanvasContext: boolean;
}) {
  logMetric({
    metric: 'executor.stream_init',
    requestId: details.requestId,
    streamId: details.streamId,
    hasPlanId: details.hasPlanId,
    hasInlinePlan: details.hasInlinePlan,
    hasRoomContext: details.hasRoomContext,
    hasCanvasContext: details.hasCanvasContext,
  });
}

function logExecutorStreamStart(details: {
  requestId: string;
  streamId: string;
  planToolCount: number;
  hasRoomContext: boolean;
}) {
  logMetric({
    metric: 'executor.stream_start',
    requestId: details.requestId,
    streamId: details.streamId,
    planToolCount: details.planToolCount,
    hasRoomContext: details.hasRoomContext,
  });
}

function logExecutorError(code: string, message: string, requestId: string) {
  logMetric({ metric: 'executor.error', code, message, requestId });
}

function resolveReasoningMode(planReasoningMode?: ReasoningMode | null): { mode: ReasoningMode; source: 'env' | 'plan' | 'default' } {
  const envOverride = normalizeReasoningMode(process.env.EXECUTOR_DEFAULT_REASONING_MODE);
  if (envOverride) {
    return { mode: envOverride, source: 'env' };
  }
  if (planReasoningMode && planReasoningMode !== null) {
    return { mode: planReasoningMode, source: 'plan' };
  }
  return { mode: DEFAULT_REASONING_MODE, source: 'default' };
}

// POST /v1/chat/exec/stream/init
chatRouter.post('/exec/stream/init', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const requestId = (req as any).id;

  try {
    await checkQuota(userId);
  } catch (error: any) {
    if (error.message === 'Quota exceeded') {
      return res.status(403).json({
        success: false,
        code: 'QUOTA_EXCEEDED',
        error: 'Monthly AI token quota exceeded. Please upgrade your plan or wait for the next billing cycle.',
        requestId,
      });
    }
    // Log other errors but allow to proceed (fail-open logic handled in checkQuota but re-thrown)
    console.warn('[StreamInit] Quota check error:', error);
  }

  const parsed = ExecuteRequestSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      error: 'Request validation failed',
      requestId,
      details: parsed.error.errors.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  const {
    message,
    planId,
    plan,
    canvasContext,
    snapshots,
    sessionId,
    executorModel,
    roomId,
    viewerUserId,
  } = parsed.data;

  let resolvedPlanId = planId;
  let resolvedPlan = plan;

  if (planId) {
    const storedPlan = planStore.get(planId);
    if (!storedPlan) {
      return res.status(404).json({
        success: false,
        code: 'PLAN_NOT_FOUND',
        error: 'Plan not found or expired',
        requestId,
      });
    }
    resolvedPlan = storedPlan;
  }

  if (!resolvedPlan) {
    return res.status(400).json({
      success: false,
      code: 'BAD_REQUEST',
      error: 'Plan payload is required when planId is not provided',
      requestId,
    });
  }

  if (roomId && snapshots) {
    try {
      sceneMirrorService.updateSnapshots(roomId, snapshots);
    } catch (error: any) {
      if (error instanceof SnapshotTooLargeError) {
        return res.status(413).json({
          success: false,
          code: 'SNAPSHOT_TOO_LARGE',
          error: error.message,
          requestId,
        });
      }
      if (error instanceof RoomLimitExceededError) {
        return res.status(413).json({
          success: false,
          code: 'SNAPSHOT_ROOM_LIMIT',
          error: error.message,
          requestId,
        });
      }
      console.warn('[StreamInit] Failed to persist snapshots', {
        requestId,
        roomId,
        message: error?.message,
      });
    }
  }

  const streamId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  sessionManager.createStreamContext({
    streamId,
    userId,
    planId: resolvedPlanId,
    plan: resolvedPlan,
    message,
    sessionId,
    executorModel,
    canvasContext,
    snapshots,
    roomId,
    viewerUserId,
    createdAt: new Date().toISOString(),
  });
  logExecutorStreamInit({
    requestId,
    streamId,
    hasPlanId: Boolean(resolvedPlanId),
    hasInlinePlan: Boolean(plan && !resolvedPlanId),
    hasRoomContext: Boolean(roomId),
    hasCanvasContext: Boolean(canvasContext),
  });
  const secret = process.env.STREAM_TOKEN_SECRET;
  if (!secret)
    return res
      .status(500)
      .json({ success: false, code: 'INTERNAL_ERROR', error: 'STREAM_TOKEN_SECRET not set', requestId });
  const accessToken = jwt.sign({ streamId, userId, type: 'stream_access', aud: 'llm-sse', iat: Math.floor(Date.now() / 1000) }, secret, { expiresIn: '2m' });
  return res.json({ success: true, streamId, accessToken, requestId });
});

// GET /v1/chat/exec/stream/:streamId (SSE)
chatStreamRouter.get('/:streamId', requireStreamToken, acquireStreamSlot, async (req: Request, res: Response) => {
  const { streamId } = req.params;
  const userId = (req as any).userId as string;
  const requestId = (req as any).id;
  const context = sessionManager.getStreamContext(streamId);
  if (!context)
    return res
      .status(404)
      .json({ success: false, code: 'STREAM_NOT_FOUND', error: 'Stream not found or expired', requestId });
  if (context.userId !== userId)
    return res
      .status(403)
      .json({ success: false, code: 'FORBIDDEN', error: 'Not authorized to access this stream', requestId });
  const sessionId = context.sessionId || 'default';

  // Check if user message already exists in session history (from /plan route)
  const existingMessages = sessionManager.getMessages(userId, sessionId);
  const messageAlreadyAdded = existingMessages.some(
    (m) => m.role === 'user' && m.content === context.message
  );

  // Only add if not already in history (handles direct stream init calls without /plan)
  if (!messageAlreadyAdded) {
    const userMessageTimestamp = new Date().toISOString();
    sessionManager.addMessage(userId, sessionId, {
      id: `${userMessageTimestamp}:u`,
      role: 'user',
      content: context.message,
      timestamp: userMessageTimestamp,
    });
  }

  let plan: PlannerResponse | undefined = context.plan;
  if (!plan && context.planId) {
    plan = planStore.get(context.planId);
    if (!plan) {
      return res.status(404).json({
        success: false,
        code: 'PLAN_NOT_FOUND',
        error: 'Plan not found or expired',
        requestId,
      });
    }
    context.plan = plan;
  }

  if (!plan) {
    return res.status(500).json({
      success: false,
      code: 'PLAN_NOT_FOUND',
      error: 'No plan available for this stream',
      requestId,
    });
  }

  const { mode: reasoningMode, source: reasoningSource } = resolveReasoningMode(plan.reasoningMode);
  logExecutorReasoningMode({ requestId, mode: reasoningMode, source: reasoningSource });

  logExecutorStreamStart({
    requestId,
    streamId,
    planToolCount: plan.tools?.length ?? 0,
    hasRoomContext: Boolean(context.roomId),
  });

  const uniqueToolNames = Array.from(new Set(plan.tools ?? []));
  const filteredToolNames: RegisteredToolName[] = [];
  for (const toolName of uniqueToolNames) {
    const metadata = getToolMetadata(toolName as RegisteredToolName);
    if (!metadata) {
      logExecutorToolDropped(toolName, 'unknown_tool', requestId);
      sendSSE(res, { event: 'warning', data: { message: `Planner requested unknown tool "${toolName}"` } });
      continue;
    }
    if (metadata.requiresRoomContext && !context.roomId) {
      logExecutorToolDropped(toolName, 'missing_room_context', requestId);
      sendSSE(res, {
        event: 'warning',
        data: { message: `Tool "${toolName}" requires room context but none is available; dropping tool.` },
      });
      continue;
    }
    filteredToolNames.push(metadata.name);
  }

  let toolDefinitions: Array<Record<string, unknown>> | undefined = undefined;

  if (filteredToolNames.length > 0) {
    toolDefinitions = filteredToolNames.map((toolName) => {
      const metadata = getToolMetadata(toolName as RegisteredToolName)!;
      const schema = metadata.schema as Record<string, unknown>;
      const properties =
        schema && typeof schema === 'object' && (schema as any).properties
          ? (schema as any).properties
          : {};
      const requiredKeys = Object.keys(properties);
      const parameters = {
        type: 'object',
        properties,
        required: requiredKeys,
        additionalProperties:
          typeof (schema as any).additionalProperties === 'boolean'
            ? (schema as any).additionalProperties
            : false,
      };
      return {
        type: 'function',
        name: metadata.name,
        description: metadata.description,
        parameters,
        strict: true,
      };
    });
  }
  const executorModelName = context.executorModel || process.env.OPENAI_RESPONSES_MODEL_EXEC || 'gpt-5.1';
  const executorStart = Date.now();
  logExecutorModel(executorModelName, requestId);

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  sendSSE(res, { event: 'executionStart' });

  const heartbeat = setInterval(() => { res.write(': ping\n\n'); }, 15000);
  const cleanup = () => { clearInterval(heartbeat); sessionManager.deleteStreamContext(streamId); if (!res.writableEnded) res.end(); };
  req.on('close', cleanup);

  const controller = new AbortController();
  req.on('close', () => controller.abort());

  const historyMessages: Array<{ role: 'user' | 'assistant' | 'system' | 'tool'; content: string; name?: string }> =
    sessionManager.getMessages(userId, sessionId).map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.name ? { name: m.name } : {}),
    }));

  // Filter to only roles supported by OpenAI Responses API (user, assistant, system)
  const responseInput: Array<{ role: 'user' | 'assistant' | 'system'; content: string }> = historyMessages
    .filter((m): m is { role: 'user' | 'assistant' | 'system'; content: string } =>
      m.role === 'user' || m.role === 'assistant' || m.role === 'system'
    );
  const instructions = DEFAULT_STREAM_INSTRUCTIONS;

  let assistantBuffer = '';
  const assistantTimestamp = new Date().toISOString();
  const promptCacheRetention = (process.env.OPENAI_PROMPT_CACHE_RETENTION as any) || undefined;

  const finalizeAssistantMessage = () => {
    if (!assistantBuffer) return;
    sessionManager.addMessage(userId, sessionId, {
      id: `${assistantTimestamp}:a`,
      role: 'assistant',
      content: assistantBuffer,
      timestamp: assistantTimestamp,
    });
  };

  const handleError = (errorMessage: string, code = 'EXECUTOR_API_ERROR') => {
    if (!res.writableEnded) {
      sendSSE(res, { event: 'error', data: { code, message: errorMessage } });
    }
    logExecutorError(code, errorMessage, requestId);
    cleanup();
  };

  responsesRunner
    .stream({
      model: executorModelName,
      instructions,
      input: responseInput,
      tools: toolDefinitions,
      reasoningMode,
      roomId: context.roomId,
      viewerUserId: context.viewerUserId,
      userId,
      promptCacheRetention,
      signal: controller.signal,
      onToken: (chunk) => {
        assistantBuffer += chunk;
        sendSSE(res, { event: 'token', data: { content: chunk } });
      },
      onDone: ({ usage, responseId } = {}) => {
        finalizeAssistantMessage();
        if (usage) {
          const normalizedUsage = normalizeUsageForSSE(usage);
          const inputTokens = (normalizedUsage as any).input_tokens;
          const outputTokens = (normalizedUsage as any).output_tokens;
          const totalTokens = (normalizedUsage as any).total_tokens;
          const imageTokens = (normalizedUsage as any).image_tokens;
          const textTokens = (normalizedUsage as any).text_tokens;
          const reasoningTokens =
            (normalizedUsage as any).reasoning_tokens ??
            (normalizedUsage as any).output_tokens_details?.reasoning_tokens;
            
          // Track usage (fire-and-forget)
          trackUsage({
            userId,
            model: executorModelName,
            usage: {
              input_tokens: inputTokens,
              output_tokens: outputTokens,
              total_tokens: totalTokens,
            },
            metadata: {
              phase: 'execution',
              sessionId,
              responseId,
              streamId,
            },
          }).catch(err => console.error('Failed to track execution usage:', err));

          logMetric({
            metric: 'executor.usage',
            requestId,
            responseId,
            input_tokens: inputTokens,
            output_tokens: outputTokens,
            total_tokens: totalTokens,
            image_tokens: imageTokens,
            text_tokens: textTokens,
            reasoning_tokens: reasoningTokens,
          });
          sendSSE(res, { event: 'usage', data: { usage: normalizedUsage, responseId } });
        }
        sendSSE(res, { event: 'done' });
        logExecutorLatency(Date.now() - executorStart, requestId);
        cleanup();
      },
      onError: (err) => {
        handleError(err.message || 'Stream error');
      },
      onToolCallStart: ({ toolName, args }) => {
        sendSSE(res, { event: 'toolCallStart', data: { toolName, args } });
        logExecutorToolCalled(toolName, requestId);
      },
      onToolCallResult: ({ toolName, result }) => {
        sendSSE(res, { event: 'toolCallResult', data: { toolName, result: sanitizeToolResult(result) } });
      },
    })
    .catch((err) => {
      handleError(err?.message || 'Stream error');
    });
});

// DELETE /v1/chat/exec/stream/:streamId
chatRouter.delete('/exec/stream/:streamId', async (req: Request, res: Response) => {
  const { streamId } = req.params;
  const userId = (req as any).userId as string;
  const context = sessionManager.getStreamContext(streamId);
  if (!context) return res.status(404).json({ success: false, code: 'STREAM_NOT_FOUND', error: 'Stream not found or expired', requestId: (req as any).id });
  if (context.userId !== userId) return res.status(403).json({ success: false, code: 'FORBIDDEN', error: 'Not authorized to cancel this stream', requestId: (req as any).id });
  sessionManager.deleteStreamContext(streamId);
  return res.json({ success: true, message: 'Stream cancelled', requestId: (req as any).id });
});

// DELETE /v1/chat/history/:sessionId
chatRouter.delete('/history/:sessionId', (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const { sessionId } = req.params;
  sessionManager.clearSession(userId, sessionId);
  return res.json({ success: true, message: 'History cleared', requestId: (req as any).id });
});

export { chatRouter, chatStreamRouter };
export default chatRouter;
