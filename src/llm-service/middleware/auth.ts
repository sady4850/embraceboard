import { Request, Response, NextFunction } from 'express';

export function attachUserId(req: Request, res: Response, next: NextFunction) {
  const auth = (req as any).auth;
  const userId = (typeof auth === 'function' ? auth()?.userId : auth?.userId) as string | undefined;
  if (!userId) {
    return res.status(401).json({
      success: false,
      code: 'MISSING_TOKEN',
      error: 'User not authenticated',
      requestId: (req as any).id
    });
  }

  // Check user whitelist if configured
  const allowedUserIds = process.env.ALLOWED_USER_IDS?.trim();
  if (allowedUserIds) {
    const whitelist = allowedUserIds.split(',').map(id => id.trim()).filter(id => id.length > 0);
    if (whitelist.length > 0 && !whitelist.includes(userId)) {
      return res.status(403).json({
        success: false,
        code: 'ACCESS_RESTRICTED',
        error: 'Access to this service is currently restricted. Please contact support.',
        requestId: (req as any).id
      });
    }
  }

  (req as any).userId = userId;
  next();
}

