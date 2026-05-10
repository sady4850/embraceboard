import { Router, Response } from 'express';
import { authenticate } from "../middleware/auth";
import { AuthenticatedRequest } from "../types";
import { prisma } from "../server";

const router = Router();

/**
 * GET /api/session
 * Returns the current user session.
 * In the OSS build the user is auto-provisioned on first access.
 */
router.get("/", authenticate, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const externalUserId = req.auth!.userId;

    const user = await prisma.user.upsert({
      where: { externalUserId },
      update: {},
      create: {
        externalUserId,
        email: `${externalUserId}@embraceboard.local`,
        displayName: externalUserId === 'local-user' ? 'Local User' : null,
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
