import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';

export function requestId(req: Request, res: Response, next: NextFunction) {
  (req as any).id = (req.headers['x-request-id'] as string) || randomUUID();
  res.setHeader('X-Request-ID', (req as any).id);
  next();
}

