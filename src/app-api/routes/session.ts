import { Router, Response } from 'express';
import { authenticateClerk } from "../middleware/auth";
import { AuthenticatedRequest } from "../types";
import { config, shouldBypassPaywall } from "../config";
import { prisma } from "../server";

const router = Router();

/**
 * GET /api/session
 * Returns current user session with subscription and quota information from database
 */
router.get("/", authenticateClerk, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const clerkUserId = req.auth!.userId;

    // Get user from database with subscription and quota
    const user = await prisma.user.findUnique({
      where: { clerkUserId },
      include: {
        subscription: true,
        usageQuota: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        error: "Not Found",
        message: "User not found",
      });
    }

    // Check if user has an active subscription
    const bypassPaywall = shouldBypassPaywall(clerkUserId);
    const hasActiveSubscription = user.subscription?.status === "active";
    const premium = hasActiveSubscription || bypassPaywall;

    const features = {
      hasExport: config.tiers.pro.hasExport,
      hasHistory: config.tiers.pro.hasHistory,
    };

    // Cost is stored in millicents (1 = $0.001)
    const costUsed = user.usageQuota?.aiCostUsedMilli || 0;
    const costLimit = config.tiers.pro.monthlyCostLimitMilli;
    const costRemaining = Math.max(0, costLimit - costUsed);

    // Calculate approximate remaining tokens for display (assuming blended rate ~$2.00/1M = 2000 milli/1M)
    const estimatedTokensRemaining = Math.floor((costRemaining / 2000) * 1_000_000);
    const estimatedTokensUsed = Math.floor((costUsed / costLimit) * 1_000_000); // Rough visual approximation

    const quota = {
      tokens: {
        used: estimatedTokensUsed,
        limit: 1_000_000, // Visual anchor
        remaining: estimatedTokensRemaining,
        percentUsed: Math.round((costUsed / costLimit) * 100),
        conversationsRemaining: Math.max(
          0,
          Math.floor(estimatedTokensRemaining / 1500),
        ),
      },
    };

    const subscription =
      user.subscription && hasActiveSubscription
        ? {
            tier: user.subscription.tier as "pro",
            status: user.subscription.status as
              | "active"
              | "canceled"
              | "past_due"
              | "trialing"
              | "expired",
            billingInterval: user.subscription.billingInterval as "month" | "year",
            currentPeriodEnd: user.subscription.currentPeriodEnd.toISOString(),
            cancelAtPeriodEnd: user.subscription.cancelAtPeriodEnd,
            features,
            quota,
          }
        : bypassPaywall
          ? {
              tier: "pro" as const,
              status: "active" as const,
              billingInterval:
                user.subscription?.billingInterval === "year" ? "year" : ("month" as const),
              currentPeriodEnd: new Date(
                Date.now() + 30 * 24 * 60 * 60 * 1000,
              ).toISOString(),
              cancelAtPeriodEnd: false,
              features,
              quota,
            }
          : undefined;

    // Build session response matching frontend PremiumSession interface
    const session = {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      premium,
      ...(subscription ? { subscription } : {}),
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
