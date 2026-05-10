import { Response, NextFunction } from "express";
import { config } from "../config";
import { AuthenticatedRequest } from "../types";

const LOCAL_USER_ID = "local-user";

/**
 * No-op auth middleware for the OSS build.
 * Injects a fixed local user so downstream code can rely on req.auth.userId.
 * Replace with your own auth proxy or middleware (Clerk, Authelia, oauth2-proxy,
 * Cloudflare Access, etc.) when deploying multi-user.
 */
export function authenticate(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
) {
  req.auth = { userId: LOCAL_USER_ID, sessionId: "local" };
  next();
}

/**
 * Middleware to authenticate internal service-to-service requests
 * Expects Authorization header: "Bearer <internal-api-key>"
 */
export function authenticateInternal(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Unauthorized",
        message: "Authentication required",
      });
    }

    const token = authHeader.substring(7);

    if (!config.internalApiKey || token !== config.internalApiKey) {
      return res.status(403).json({
        error: "Forbidden",
        message: "Access denied",
      });
    }

    return next();
  } catch (error) {
    console.error("Internal authentication error:", error);
    return res.status(401).json({
      error: "Unauthorized",
      message: "Authentication failed",
    });
  }
}
