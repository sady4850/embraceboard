import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { planMessage } from '../services/planning.service';
import { responsesExecute, openai } from '../services/openai.service';
import { sessionManager } from '../services/session-manager';
import { requireStreamToken } from '../middleware/stream-auth';
import { acquireStreamSlot } from '../middleware/concurrency';
import { validateRequest, PlanRequestSchema, ExecuteRequestSchema } from '../types/schemas';

const router = Router();

// POST /v1/chat/plan
router.post('/plan', validateRequest(PlanRequestSchema), async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const { message = '', sessionId = 'default' } = req.body || {};
  if (!message) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'message required', requestId: (req as any).id });
  const plan = await planMessage(message);
  sessionManager.addMessage(userId, sessionId, { id: Date.now().toString(), role: 'user', content: message, timestamp: new Date().toISOString() });
  return res.json({ success: true, plan, requestId: (req as any).id });
});

// POST /v1/chat/execute (non-streaming)
router.post('/execute', validateRequest(ExecuteRequestSchema), async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const { message = '', sessionId = 'default' } = req.body || {};
  if (!message) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'message required', requestId: (req as any).id });

  const input = [
    { role: 'system', content: 'Answer concisely.' },
    { role: 'user', content: message }
  ];
  const { text } = await responsesExecute(input);
  const ts = new Date().toISOString();
  sessionManager.addMessage(userId, sessionId, { id: ts + ':u', role: 'user', content: message, timestamp: ts });
  sessionManager.addMessage(userId, sessionId, { id: ts + ':a', role: 'assistant', content: text, timestamp: ts });
  return res.json({ success: true, response: text, requestId: (req as any).id });
});

// POST /v1/chat/exec/stream/init
router.post('/exec/stream/init', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const { message = '', plan, canvasContext, snapshots, sessionId = 'default' } = req.body || {};
  if (!message) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'message required', requestId: (req as any).id });
  const streamId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  sessionManager.createStreamContext({ streamId, userId, plan, message, canvasContext, snapshots, createdAt: new Date().toISOString() });
  const secret = process.env.STREAM_TOKEN_SECRET;
  if (!secret) return res.status(500).json({ success: false, code: 'INTERNAL_ERROR', error: 'STREAM_TOKEN_SECRET not set', requestId: (req as any).id });
  const accessToken = jwt.sign({ streamId, userId, type: 'stream_access', aud: 'llm-sse', iat: Math.floor(Date.now() / 1000) }, secret, { expiresIn: '2m' });
  return res.json({ success: true, streamId, accessToken, requestId: (req as any).id });
});

// GET /v1/chat/exec/stream/:streamId (SSE)
router.get('/exec/stream/:streamId', requireStreamToken, acquireStreamSlot, async (req: Request, res: Response) => {
  const { streamId } = req.params;
  const userId = (req as any).userId as string;
  const context = sessionManager.getStreamContext(streamId);
  if (!context) return res.status(404).json({ success: false, code: 'STREAM_NOT_FOUND', error: 'Stream not found or expired', requestId: (req as any).id });
  if (context.userId !== userId) return res.status(403).json({ success: false, code: 'FORBIDDEN', error: 'Not authorized to access this stream', requestId: (req as any).id });

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write('event: connected\n');
  res.write('data: {}\n\n');

  const heartbeat = setInterval(() => { res.write(': ping\n\n'); }, 15000);
  const cleanup = () => { clearInterval(heartbeat); sessionManager.deleteStreamContext(streamId); if (!res.writableEnded) res.end(); };
  req.on('close', cleanup);

  try {
    const controller = new AbortController();
    req.on('close', () => controller.abort());
    const messages = [
      ...(context.plan?.system ? [{ role: 'system', content: context.plan.system }] : []),
      ...(context.plan?.messages || []).map((m: any) => ({ role: m.role, content: m.content })),
      { role: 'user', content: context.message }
    ];
    const stream = await openai.chat.completions.create({
      model: process.env.OPENAI_RESPONSES_MODEL_EXEC || 'gpt-4o',
      messages: messages as any,
      max_tokens: parseInt(process.env.OPENAI_MAX_OUTPUT_TOKENS || '4096', 10),
      stream: true
    }, {
      signal: controller.signal
    });
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) {
        res.write('event: token\n');
        res.write(`data: ${JSON.stringify({ content: delta })}\n\n`);
      }
      if (chunk.choices[0]?.finish_reason) {
        res.write('event: done\n');
        res.write('data: {}\n\n');
      }
    }
    cleanup();
  } catch (error: any) {
    res.write('event: error\n');
    res.write(`data: ${JSON.stringify({ error: 'Stream error' })}\n\n`);
    cleanup();
  }
});

// DELETE /v1/chat/exec/stream/:streamId
router.delete('/exec/stream/:streamId', async (req: Request, res: Response) => {
  const { streamId } = req.params;
  const userId = (req as any).userId as string;
  const context = sessionManager.getStreamContext(streamId);
  if (!context) return res.status(404).json({ success: false, code: 'STREAM_NOT_FOUND', error: 'Stream not found or expired', requestId: (req as any).id });
  if (context.userId !== userId) return res.status(403).json({ success: false, code: 'FORBIDDEN', error: 'Not authorized to cancel this stream', requestId: (req as any).id });
  sessionManager.deleteStreamContext(streamId);
  return res.json({ success: true, message: 'Stream cancelled', requestId: (req as any).id });
});

// DELETE /v1/chat/history/:sessionId
router.delete('/history/:sessionId', (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const { sessionId } = req.params;
  sessionManager.clearSession(userId, sessionId);
  return res.json({ success: true, message: 'History cleared', requestId: (req as any).id });
});

export default router;
