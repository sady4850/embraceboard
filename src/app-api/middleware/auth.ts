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
 */
export function authenticateInternal(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    // Check if internal API key is configured
    if (!config.internalApiKey) {
      return res.status(500).json({
        error: "Internal Authentication Not Configured",
        message: "Internal API key is not configured on this server",
      });
    }

    // Get token from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Unauthorized",
        message: "Missing or invalid Authorization header",
      });
    }

    const token = authHeader.substring(7); // Remove "Bearer " prefix

    // Verify internal API key
    if (token !== config.internalApiKey) {
      return res.status(403).json({
        error: "Forbidden",
        message: "Invalid internal API key",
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
