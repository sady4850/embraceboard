/**
 * RAG SSE Authentication Middleware
 *
 * Validates JWT tokens for RAG embedding status streams.
 * Similar to stream-auth.ts but validates jobId instead of streamId.
 */

import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export function requireEmbedToken(req: Request, res: Response, next: NextFunction) {
  const token = req.query.access_token as string;
  const { jobId } = req.params as { jobId: string };

  if (!token) {
    return res.status(401).json({
      success: false,
      code: 'MISSING_EMBED_TOKEN',
      error: 'Access token required',
      requestId: (req as any).id,
    });
  }

  try {
    const secret = process.env.STREAM_TOKEN_SECRET;
    if (!secret) throw new Error('STREAM_TOKEN_SECRET not configured');

    const payload = jwt.verify(token, secret, { audience: 'llm-sse' }) as any;
    if (payload.jobId !== jobId) {
      throw new Error('Token jobId mismatch');
    }

    (req as any).userId = payload.userId;
    (req as any).jobId = jobId;
    return next();
  } catch (err: any) {
    return res.status(401).json({
      success: false,
      code: 'INVALID_EMBED_TOKEN',
      error: 'Invalid or expired embed token',
      requestId: (req as any).id,
    });
  }
}
