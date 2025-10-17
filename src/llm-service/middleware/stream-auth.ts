import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export function requireStreamToken(req: Request, res: Response, next: NextFunction) {
  const token = req.query.access_token as string;
  const { streamId } = req.params as { streamId: string };

  if (!token) {
    return res.status(401).json({
      success: false,
      code: 'MISSING_STREAM_TOKEN',
      error: 'Access token required',
      requestId: (req as any).id
    });
  }

  try {
    const secret = process.env.STREAM_TOKEN_SECRET;
    if (!secret) throw new Error('STREAM_TOKEN_SECRET not configured');

    const payload = jwt.verify(token, secret, { audience: 'llm-sse' }) as any;
    if (payload.streamId !== streamId) {
      throw new Error('Token streamId mismatch');
    }

    (req as any).userId = payload.userId;
    (req as any).streamId = streamId;
    return next();
  } catch (err: any) {
    return res.status(401).json({
      success: false,
      code: 'INVALID_STREAM_TOKEN',
      error: 'Invalid or expired stream token',
      requestId: (req as any).id
    });
  }
}

