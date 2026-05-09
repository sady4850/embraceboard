import { Router, Response } from 'express';
import { authenticateClerk } from "../middleware/auth";
import { AuthenticatedRequest } from "../types";
import { prisma } from "../server";

const router = Router();

/**
 * GET /api/session
 * Returns the current user session.
 * In the OSS build the user is auto-provisioned on first access.
 */
router.get("/", authenticateClerk, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const clerkUserId = req.auth!.userId;

    const user = await prisma.user.upsert({
      where: { clerkUserId },
      update: {},
      create: {
        clerkUserId,
        email: `${clerkUserId}@embraceboard.local`,
        displayName: clerkUserId === 'local-user' ? 'Local User' : null,
      },
    });

    return res.status(200).json({
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
    });
  } catch (error) {
    console.error("Session error:", error);
    return res.status(500).json({
      error: "Internal Server Error",
      message: "Failed to fetch session",
    });
  }
});

export default router;
