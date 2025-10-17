import { Router, Request, Response } from 'express';
import { validateRequest, RegisterAIRequestSchema } from '../types/schemas';
import { botRegistry } from '../services/bot-registry';

const router = Router();

// POST /v1/ai/register
router.post('/register', validateRequest(RegisterAIRequestSchema), async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId as string;
    const { roomId, roomKey, username = 'AI Assistant' } = (req as any).body;

    const record = botRegistry.register({ roomId, roomKey, username, userId });
    // Do not echo roomKey back
    const { roomKey: _omit, ...safe } = record as any;
    return res.json({ success: true, bot: safe, requestId: (req as any).id });
  } catch (err: any) {
    return res.status(500).json({ success: false, code: 'INTERNAL_ERROR', error: err?.message || 'Failed to register AI bot', requestId: (req as any).id });
  }
});

export default router;

