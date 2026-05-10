import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { corsMiddleware } from './middleware/cors';
import { requestId } from './middleware/request-id';
import { attachUserId } from './middleware/auth';
import healthRouter from './routes/health';
import chatRouter, { chatStreamRouter } from './routes/chat';
import aiRouter from './routes/ai';
import ragRouter, { ragStreamRouter } from './routes/rag';

const app = express();

// Basic model config validation for planner/executor
const plannerModel = process.env.OPENAI_RESPONSES_MODEL_PLAN || 'gpt-4o-mini';
const executorModel = process.env.OPENAI_RESPONSES_MODEL_EXEC || 'gpt-5.1';

// eslint-disable-next-line no-console
console.log('[llm-service] Using planner model:', plannerModel);
// eslint-disable-next-line no-console
console.log('[llm-service] Using executor model:', executorModel);

// Core middleware
app.use(requestId);
app.use(corsMiddleware);
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '10mb' }));

// Public routes
app.use('/', healthRouter);

// Public stream endpoints (secured via stream token)
app.use('/v1/chat/exec/stream', chatStreamRouter);
app.use('/v1/rag/embed-events', ragStreamRouter);

// Authenticated routes under /v1 (auth is no-op in OSS build; attaches local user)
app.use('/v1', attachUserId);

app.use('/v1/chat', chatRouter);
app.use('/v1/ai', aiRouter);
app.use('/v1/rag', ragRouter);

// Global error handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  // SSE / streaming responses have already flushed headers — let express
  // close the socket instead of trying to write JSON over a streamed body.
  if (res.headersSent) {
    return next(err);
  }
  const status = err?.status || 500;
  const code = status === 401 ? 'INVALID_TOKEN' : 'INTERNAL_ERROR';
  const message = err?.message || 'Internal server error';
  res.status(status).json({ success: false, code, error: message, requestId: (req as any).id });
});

const port = parseInt(process.env.PORT || '3001', 10);
app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`llm-service listening on :${port}`);
});
