import { Router, Response } from "express";
import { authenticateClerk } from "../middleware/auth";
import { AuthenticatedRequest } from "../types";
import { prisma } from "../server";
import * as dodopaymentsService from "../services/dodopayments.service";

const router = Router();

/**
 * DELETE /api/account
 * Permanently deletes the authenticated user's account and associated data.
 * Cancels any active DodoPayments subscription before removing local records.
 */
router.delete(
  "/",
  authenticateClerk,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const clerkUserId = req.auth!.userId;

      const user = await prisma.user.findUnique({
        where: { clerkUserId },
        include: { subscription: true },
      });

      if (!user) {
        return res.status(404).json({
          error: "Not Found",
          message: "User not found",
        });
      }

      // Cancel subscription BEFORE deleting (atomic operation)
      // If cancellation fails, the entire deletion fails - prevents ghost subscriptions
      const subscription = user.subscription;
      if (subscription?.dodopaymentsSubscriptionId) {
        // Let this throw if it fails - we want deletion to fail too
        await dodopaymentsService.cancelSubscription(
          subscription.dodopaymentsSubscriptionId,
        );

        console.log(
          `✅ Subscription ${subscription.dodopaymentsSubscriptionId} canceled for account deletion`,
        );
      }

      // Only delete if cancellation succeeded (or no subscription exists)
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

      // Provide specific error message for payment failures
      const errorMessage =
        error instanceof Error ? error.message : "Failed to delete account";
      const isPaymentError =
        errorMessage.toLowerCase().includes("dodo") ||
        errorMessage.toLowerCase().includes("subscription");

      return res.status(500).json({
        error: "Internal Server Error",
        message: isPaymentError
          ? "Failed to cancel subscription. Please try again or contact support."
          : errorMessage,
      });
    }
  },
);

export default router;
