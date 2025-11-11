import { Response, NextFunction } from "express";
import { requireAuth } from "@clerk/express";
import { config } from "../config";
import { AuthenticatedRequest } from "../types";

/**
 * Middleware to authenticate requests using Clerk JWT tokens
 * Uses Clerk's built-in authentication middleware
 * Expects Authorization header: "Bearer <token>"
 *
 * After authentication, req.auth will contain:
 * - userId: Clerk user ID
 * - sessionId: Clerk session ID
 */
export const authenticateClerk = requireAuth();

/**
 * Middleware to authenticate internal service-to-service requests
 * Expects Authorization header: "Bearer <internal-api-key>"
 *
 * Note: In production, INTERNAL_API_KEY is required by config validation.
 * If somehow missing at runtime, fail closed (unauthorized) rather than 500.
 */
export function authenticateInternal(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    // Get token from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Unauthorized",
        message: "Authentication required",
      });
    }

    const token = authHeader.substring(7); // Remove "Bearer " prefix

    // If internal API key is not configured (shouldn't happen in prod due to validation)
    // or token doesn't match, fail closed with generic unauthorized error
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
