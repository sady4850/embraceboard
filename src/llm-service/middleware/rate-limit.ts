import { Request, Response, NextFunction } from 'express';

interface RateLimitEntry { count: number; resetAt: number }

class RateLimiter {
  private limits = new Map<string, RateLimitEntry>();
  constructor(private readonly maxRequests = 20, private readonly windowMs = 60_000) {
    setInterval(() => this.cleanup(), 60_000).unref();
  }
  check(userId: string): { allowed: boolean; retryAfter?: number } {
    const now = Date.now();
    const entry = this.limits.get(userId);
    if (!entry || now > entry.resetAt) {
      this.limits.set(userId, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true };
    }
    if (entry.count >= this.maxRequests) {
      return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
    }
    entry.count++;
    return { allowed: true };
  }
  private cleanup() {
    const now = Date.now();
    for (const [key, entry] of this.limits.entries()) {
      if (now > entry.resetAt) this.limits.delete(key);
    }
  }
}

const chatRateLimiter = new RateLimiter(
  parseInt(process.env.RATE_LIMIT_CHAT_PER_MIN || '20', 10),
  60_000
);
const streamRateLimiter = new RateLimiter(
  parseInt(process.env.RATE_LIMIT_STREAM_PER_MIN || '10', 10),
  60_000
);

export function rateLimitChat(req: Request, res: Response, next: NextFunction) {
  const userId = (req as any).userId as string;
  const { allowed, retryAfter } = chatRateLimiter.check(userId);
  if (!allowed) {
    return res.status(429).json({ success: false, code: 'RATE_LIMITED', error: 'Too many requests', requestId: (req as any).id, details: { retryAfter } });
  }
  next();
}

export function rateLimitStream(req: Request, res: Response, next: NextFunction) {
  const userId = (req as any).userId as string;
  const { allowed, retryAfter } = streamRateLimiter.check(userId);
  if (!allowed) {
    return res.status(429).json({ success: false, code: 'RATE_LIMITED', error: 'Too many stream requests', requestId: (req as any).id, details: { retryAfter } });
  }
  next();
}

