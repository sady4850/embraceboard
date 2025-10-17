import { Router } from 'express';

const router = Router();

router.get('/health', (_req, res) => res.status(200).send('OK'));

router.get('/ready', (_req, res) => {
  const ok = Boolean(process.env.OPENAI_API_KEY);
  if (!ok) return res.status(500).json({ ok: false, reason: 'Missing OPENAI_API_KEY' });
  return res.json({ ok: true });
});

export default router;

