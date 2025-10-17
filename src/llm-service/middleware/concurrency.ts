import { Request, Response, NextFunction } from 'express';

class ConcurrencyCounter {
  private counts = new Map<string, number>();
  constructor(private readonly max = 1) {}
  tryAcquire(userId: string) {
    const cur = this.counts.get(userId) || 0;
    if (cur >= this.max) return false;
    this.counts.set(userId, cur + 1);
    return true;
  }
  release(userId: string) {
    const cur = this.counts.get(userId) || 0;
    if (cur <= 1) this.counts.delete(userId);
    else this.counts.set(userId, cur - 1);
  }
}

const maxConcurrent = parseInt(process.env.MAX_CONCURRENT_STREAMS_PER_USER || '1', 10);
export const streamConcurrency = new ConcurrencyCounter(maxConcurrent);

export function acquireStreamSlot(req: Request, res: Response, next: NextFunction) {
  const userId = (req as any).userId as string;
  if (!streamConcurrency.tryAcquire(userId)) {
    return res.status(429).json({ success: false, code: 'RATE_LIMITED', error: 'Too many concurrent streams', requestId: (req as any).id });
  }
  const release = () => streamConcurrency.release(userId);
  res.on('close', release);
  res.on('finish', release);
  next();
}

