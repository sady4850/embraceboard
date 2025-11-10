import { Router, Response } from 'express';
import { authenticateClerk } from '../middleware/auth';
import { AuthenticatedRequest } from '../types';
import { config } from '../config';
import { prisma } from '../server';

const router = Router();

/**
 * GET /api/session
 * Returns current user session with subscription and quota information from database
 */
router.get('/', authenticateClerk, async (req: AuthenticatedRequest, res: Response) => {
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
        error: 'Not Found',
        message: 'User not found',
      });
    }

    // Check if user has an active subscription
    const hasActiveSubscription = user.subscription?.status === 'active';
    const premium = hasActiveSubscription;

    // Build session response matching frontend PremiumSession interface
    const session = {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      premium,
      ...(user.subscription && hasActiveSubscription ? {
        subscription: {
          tier: user.subscription.tier as 'pro',
          status: user.subscription.status as 'active' | 'canceled' | 'past_due' | 'trialing' | 'expired',
          billingInterval: user.subscription.billingInterval as 'month' | 'year',
          currentPeriodEnd: user.subscription.currentPeriodEnd.toISOString(),
          cancelAtPeriodEnd: user.subscription.cancelAtPeriodEnd,
          features: {
            hasExport: config.tiers.pro.hasExport,
            hasHistory: config.tiers.pro.hasHistory,
            canUseGPT4: config.tiers.pro.canUseGPT4,
          },
          quota: {
            tokens: {
              used: user.usageQuota?.aiTokensUsed || 0,
              limit: config.tiers.pro.tokensPerMonth,
              remaining: Math.max(0, config.tiers.pro.tokensPerMonth - (user.usageQuota?.aiTokensUsed || 0)),
              percentUsed: Math.round(((user.usageQuota?.aiTokensUsed || 0) / config.tiers.pro.tokensPerMonth) * 100),
              conversationsRemaining: Math.floor((config.tiers.pro.tokensPerMonth - (user.usageQuota?.aiTokensUsed || 0)) / 1500),
            },
            aiMessages: {
              used: user.usageQuota?.aiMessagesUsed || 0,
              limit: config.tiers.pro.aiMessages,
              remaining: Math.max(0, config.tiers.pro.aiMessages - (user.usageQuota?.aiMessagesUsed || 0)),
              percentUsed: Math.round(((user.usageQuota?.aiMessagesUsed || 0) / config.tiers.pro.aiMessages) * 100),
            },
          },
        },
      } : {}),
    };

    return res.status(200).json(session);
  } catch (error) {
    console.error('Session error:', error);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch session',
    });
  }
});

export default router;
