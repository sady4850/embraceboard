import { Response, NextFunction } from "express";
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
