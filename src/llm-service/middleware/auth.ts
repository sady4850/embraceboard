import { Request, Response, NextFunction } from 'express';

const LOCAL_USER_ID = 'local-user';

/**
 * No-op auth middleware for the OSS build.
 * Attaches a fixed local user ID so downstream code can rely on req.userId.
 *
 * The optional ALLOWED_USER_IDS env var is preserved as a defense-in-depth
 * gate (e.g., when self-hosters wire up their own auth in front).
 */
export function attachUserId(req: Request, res: Response, next: NextFunction) {
  const userId = LOCAL_USER_ID;

  // Optional whitelist (kept for users who layer their own auth on top)
  const allowedUserIds = process.env.ALLOWED_USER_IDS?.trim();
  if (allowedUserIds) {
    const whitelist = allowedUserIds.split(',').map(id => id.trim()).filter(id => id.length > 0);
    if (whitelist.length > 0 && !whitelist.includes(userId)) {
      return res.status(403).json({
        success: false,
        code: 'ACCESS_RESTRICTED',
        error: 'Access to this service is currently restricted.',
        requestId: (req as any).id
      });
    }
  }

  (req as any).userId = userId;
  next();
}
