import { prisma } from '../server';
import { config } from '../config';
import { Subscription, UsageQuota } from '@prisma/client';

/**
 * Get the current monthly window for quota tracking
 * Used for yearly subscriptions which still enforce monthly quotas
 */
function getMonthlyWindow(referenceDate: Date) {
  const start = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);
  const end = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + 1, 1);
  return { periodStart: start, periodEnd: end };
}

/**
 * Get or reset usage quota for a user
 * Handles both monthly and yearly subscriptions with monthly quota windows
 */
export async function getOrResetQuota(
  userId: string,
  subscription: Subscription
): Promise<UsageQuota> {
  let quota = await prisma.usageQuota.findUnique({
    where: { userId },
  });

  const now = new Date();

  // Determine the active monthly window
  // Yearly subscriptions still have monthly quotas that reset each month
  const { periodStart, periodEnd } =
    subscription.billingInterval === 'year'
      ? getMonthlyWindow(now)
      : {
          periodStart: subscription.currentPeriodStart,
          periodEnd: subscription.currentPeriodEnd,
        };

  // If quota doesn't exist or period has expired, reset it
  const needsReset =
    !quota ||
    quota.periodEnd < now ||
    quota.periodStart.getTime() !== periodStart.getTime();

  if (needsReset) {
    quota = await prisma.usageQuota.upsert({
      where: { userId },
      update: {
        periodStart,
        periodEnd,
        aiMessagesUsed: 0,
        aiTokensUsed: 0,
      },
      create: {
        userId,
        periodStart,
        periodEnd,
        aiMessagesUsed: 0,
        aiTokensUsed: 0,
      },
    });

    console.log(`✅ Quota reset for user ${userId} (period: ${periodStart.toISOString()} - ${periodEnd.toISOString()})`);
  }

  // After upsert, quota is guaranteed to exist
  return quota!;
}

/**
 * Check if user has quota available for tokens
 * @param clerkUserId - The Clerk user ID (not the database UUID)
 */
export async function checkTokenQuota(clerkUserId: string): Promise<{
  allowed: boolean;
  quota: UsageQuota | null;
  subscription: Subscription | null;
  tokensRemaining: number;
  conversationsRemaining: number;
}> {
  // Get user's subscription by Clerk ID
  const user = await prisma.user.findUnique({
    where: { clerkUserId },
    include: { subscription: true },
  });

  if (!user) {
    return {
      allowed: false,
      quota: null,
      subscription: null,
      tokensRemaining: 0,
      conversationsRemaining: 0,
    };
  }

  if (!user.subscription || user.subscription.status !== 'active') {
    return {
      allowed: false,
      quota: null,
      subscription: user.subscription,
      tokensRemaining: 0,
      conversationsRemaining: 0,
    };
  }

  // Get or reset quota using database UUID
  const quota = await getOrResetQuota(user.id, user.subscription);

  // Check if under token limit
  const tokenLimit = config.tiers.pro.tokensPerMonth;
  const tokensRemaining = Math.max(0, tokenLimit - quota.aiTokensUsed);
  const allowed = quota.aiTokensUsed < tokenLimit;

  return {
    allowed,
    quota,
    subscription: user.subscription,
    tokensRemaining,
    conversationsRemaining: Math.floor(tokensRemaining / 1500),
  };
}

/**
 * Track token usage and update quota
 * @param params.userId - The Clerk user ID (not the database UUID)
 */
export async function trackTokenUsage(params: {
  userId: string;
  eventType: 'ai_token' | 'ai_message';
  quantity: number;
  metadata?: {
    sessionId?: string;
    model?: string;
    roomId?: string;
    promptTokens?: number;
    completionTokens?: number;
  };
  costCents?: number;
}): Promise<{
  success: boolean;
  quotaRemaining: number;
}> {
  const { userId: clerkUserId, eventType, quantity, metadata, costCents } = params;

  // Get user and subscription by Clerk ID
  const user = await prisma.user.findUnique({
    where: { clerkUserId },
    include: { subscription: true },
  });

  if (!user) {
    throw new Error(`User not found with Clerk ID: ${clerkUserId}`);
  }

  if (!user.subscription) {
    throw new Error(`No subscription found for user: ${clerkUserId}`);
  }

  // Ensure quota exists (robust: creates/resets if missing or expired)
  await getOrResetQuota(user.id, user.subscription);

  // Create usage event with database UUID
  await prisma.usageEvent.create({
    data: {
      userId: user.id,
      eventType,
      quantity,
      metadata: metadata || {},
      costCents,
    },
  });

  // Increment token usage with database UUID
  const updatedQuota = await prisma.usageQuota.update({
    where: { userId: user.id },
    data: {
      aiTokensUsed: {
        increment: eventType === 'ai_token' ? quantity : 0,
      },
      aiMessagesUsed: {
        increment: eventType === 'ai_message' ? 1 : 0,
      },
    },
  });

  const quotaRemaining = Math.max(
    0,
    config.tiers.pro.tokensPerMonth - updatedQuota.aiTokensUsed
  );

  console.log(
    `📊 Tracked ${quantity} tokens for user ${clerkUserId}. Remaining: ${quotaRemaining.toLocaleString()}`
  );

  return {
    success: true,
    quotaRemaining,
  };
}

/**
 * Calculate cost in cents from token usage
 * Uses OpenAI pricing for gpt-4o-mini and gpt-4o
 */
export function calculateTokenCost(params: {
  model: string;
  promptTokens: number;
  completionTokens: number;
}): number {
  const { model, promptTokens, completionTokens } = params;

  let inputCostPer1M: number;
  let outputCostPer1M: number;

  // OpenAI pricing (as of Nov 2024)
  if (model.includes('gpt-4o-mini')) {
    inputCostPer1M = 0.15;   // $0.15 per 1M input tokens
    outputCostPer1M = 0.60;  // $0.60 per 1M output tokens
  } else if (model.includes('gpt-4o')) {
    inputCostPer1M = 2.50;   // $2.50 per 1M input tokens
    outputCostPer1M = 10.00; // $10.00 per 1M output tokens
  } else {
    // Default to gpt-4o pricing
    inputCostPer1M = 2.50;
    outputCostPer1M = 10.00;
  }

  // Calculate cost in dollars
  const inputCost = (promptTokens / 1_000_000) * inputCostPer1M;
  const outputCost = (completionTokens / 1_000_000) * outputCostPer1M;
  const totalCostDollars = inputCost + outputCost;

  // Convert to cents
  return Math.round(totalCostDollars * 100);
}
