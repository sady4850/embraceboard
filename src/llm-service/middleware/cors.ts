import cors from 'cors';

export const corsMiddleware = cors({
  origin: process.env.FRONTEND_URL || '*',
  credentials: false,
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-ID']
});

