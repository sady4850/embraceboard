import { Request, Response, NextFunction } from 'express';

/**
 * Internal API Authentication Middleware
 *
 * Verifies X-Internal-Token header against configured token
 * Used to protect internal API endpoints called by mcp-server
 */
export function internalAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.headers['x-internal-token'];
  const expectedToken = process.env.INTERNAL_API_TOKEN;

  if (!expectedToken) {
    console.error('[InternalAuth] INTERNAL_API_TOKEN not configured');
    res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'Internal API not configured',
    });
    return;
  }

  if (!token) {
    console.warn('[InternalAuth] Missing X-Internal-Token header', {
      requestId: (req as any).id,
      path: req.path,
    });
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Missing authentication token',
    });
    return;
  }

  if (token !== expectedToken) {
    console.warn('[InternalAuth] Invalid X-Internal-Token', {
      requestId: (req as any).id,
      path: req.path,
    });
    res.status(403).json({
      success: false,
      code: 'FORBIDDEN',
      error: 'Invalid authentication token',
    });
    return;
  }

  // Token is valid, proceed
  next();
}
