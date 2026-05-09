import { Router, Response } from 'express';
import { authenticateClerk } from "../middleware/auth";
import { AuthenticatedRequest } from "../types";
import { prisma } from "../server";

const router = Router();

/**
 * GET /api/session
 * Returns current user session.
 */
router.get("/", authenticateClerk, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const clerkUserId = req.auth!.userId;

    const user = await prisma.user.findUnique({
      where: { clerkUserId },
    });

    if (!user) {
      return res.status(404).json({
        error: "Not Found",
        message: "User not found",
      });
    }

    const session = {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
    };

    return res.status(200).json(session);
  } catch (error) {
    console.error("Session error:", error);
    return res.status(500).json({
      error: "Internal Server Error",
      message: "Failed to fetch session",
    });
  }
});

export default router;
