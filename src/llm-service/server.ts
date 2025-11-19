import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { clerkMiddleware, requireAuth } from '@clerk/express';
import { corsMiddleware } from './middleware/cors';
import { requestId } from './middleware/request-id';
import { attachUserId } from './middleware/auth';
import healthRouter from './routes/health';
import chatRouter, { chatStreamRouter } from './routes/chat';
import aiRouter from './routes/ai';
import internalRouter from './routes/internal';

const app = express();

// Basic model config validation for planner/executor
const plannerModel = process.env.OPENAI_RESPONSES_MODEL_PLAN || 'gpt-4o-mini';
const executorModel = process.env.OPENAI_RESPONSES_MODEL_EXEC || 'gpt-4o';

// eslint-disable-next-line no-console
console.log('[llm-service] Using planner model:', plannerModel);
// eslint-disable-next-line no-console
console.log('[llm-service] Using executor model:', executorModel);

// Fail fast if MCP server configuration is missing.
if (!process.env.MCP_SERVER_URL) {
  // eslint-disable-next-line no-console
  console.error(
    '[llm-service] MCP_SERVER_URL is required (planner tools depend on MCP); set it in .env before starting the service.'
  );
  process.exit(1);
}

// Core middleware
app.use(requestId);
app.use(corsMiddleware);
app.use(express.json({ limit: '2mb' }));
app.use(clerkMiddleware());

// Public routes
app.use('/', healthRouter);

// Internal API routes (authenticated with internal token)
app.use('/internal', internalRouter);

// Public stream endpoint (secured via stream token)
app.use('/v1/chat/exec/stream', chatStreamRouter);

// Authenticated routes under /v1
app.use('/v1', requireAuth(), attachUserId);

app.use('/v1/chat', chatRouter);
app.use('/v1/ai', aiRouter);

// Global error handler (incl. Clerk errors)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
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
