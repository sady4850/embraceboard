import { Router, Request, Response } from 'express';
import { validateRequest, RegisterAIRequestSchema } from '../types/schemas';
import { botRegistry } from '../services/bot-registry';
import { canvasBotClient } from '../services/canvas-bot-client.service';

const router = Router();

// POST /v1/ai/register
router.post('/register', validateRequest(RegisterAIRequestSchema), async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId as string;
    const { roomId, roomKey, username = 'AI Assistant' } = (req as any).body;

    console.log('[AI] Registering bot for room', { roomId, username, userId });

    const existingBot = botRegistry.get(roomId);
    if (existingBot) {
      console.log('[AI] Existing bot detected, restarting connection', { roomId });
      await canvasBotClient.leaveRoom(roomId);
    }

    // Register bot in registry
    const record = botRegistry.register({ roomId, roomKey, username, userId });

    // Connect bot to canvas-server via Socket.io
    // This happens asynchronously - don't await to avoid blocking the response
    canvasBotClient.joinRoom(roomId, roomKey, username, userId).catch((error) => {
      console.error('[AI] Failed to connect bot to canvas-server', {
        roomId,
        error: error.message,
      });
      // Update bot status to error
      const bot = botRegistry.get(roomId);
      if (bot) {
        bot.status = 'error';
      }
    });

    // Do not echo roomKey back
    const { roomKey: _omit, ...safe } = record as any;
    return res.json({ success: true, bot: safe, requestId: (req as any).id });
  } catch (err: any) {
    console.error('[AI] Failed to register bot', { error: err?.message });
    return res.status(500).json({ success: false, code: 'INTERNAL_ERROR', error: err?.message || 'Failed to register AI bot', requestId: (req as any).id });
  }
});

export default router;
