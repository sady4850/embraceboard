import { Router, Response } from "express";
import { authenticateClerk } from "../middleware/auth";
import { AuthenticatedRequest } from "../types";
import { prisma } from "../server";

const router = Router();

/**
 * DELETE /api/account
 * Permanently deletes the authenticated user's account and associated data.
 */
router.delete(
  "/",
  authenticateClerk,
  async (req: AuthenticatedRequest, res: Response) => {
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

      await prisma.user.delete({
        where: { id: user.id },
      });

      console.log(`✅ Account deleted for user ${clerkUserId}`);

      return res.status(200).json({
        success: true,
        message: "Account deleted successfully",
      });
    } catch (error) {
      console.error("Account deletion error:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Failed to delete account";
      return res.status(500).json({
        error: "Internal Server Error",
        message: errorMessage,
      });
    }
  },
);

export default router;
