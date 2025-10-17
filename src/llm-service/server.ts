import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { clerkMiddleware, requireAuth } from '@clerk/express';
import { corsMiddleware } from './middleware/cors';
import { requestId } from './middleware/request-id';
import { attachUserId } from './middleware/auth';
import healthRouter from './routes/health';
import chatRouter from './routes/chat';
import aiRouter from './routes/ai';

const app = express();

// Core middleware
app.use(requestId);
app.use(corsMiddleware);
app.use(express.json({ limit: '2mb' }));
app.use(clerkMiddleware());

// Public routes
app.use('/', healthRouter);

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
