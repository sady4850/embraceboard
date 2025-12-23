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
        aiTokensUsed: 0,
        aiInputTokensUsed: 0,
        aiOutputTokensUsed: 0,
        aiCostUsedMilli: 0,
      },
      create: {
        userId,
        periodStart,
        periodEnd,
        aiTokensUsed: 0,
        aiInputTokensUsed: 0,
        aiOutputTokensUsed: 0,
        aiCostUsedMilli: 0,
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

  // Check if under cost limit (stored in millicents: 1 = $0.001)
  const costLimit = config.tiers.pro.monthlyCostLimitMilli;
  const costUsed = quota.aiCostUsedMilli; // Note: column stores millicents despite name
  const costRemaining = Math.max(0, costLimit - costUsed);
  const allowed = costUsed < costLimit;

  // Estimate remaining tokens based on average blended cost (simplified for display)
  // Assuming a blend of gpt-4o-mini and gpt-5.1, roughly $2.00/1M tokens = 2000 milli per 1M
  const estimatedTokensRemaining = Math.floor((costRemaining / 2000) * 1_000_000);

  return {
    allowed,
    quota,
    subscription: user.subscription,
    tokensRemaining: estimatedTokensRemaining, // Backward compatibility
    conversationsRemaining: Math.floor(estimatedTokensRemaining / 1500),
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
  inputTokens?: number;
  outputTokens?: number;
  metadata?: {
    sessionId?: string;
    model?: string;
    roomId?: string;
  };
  costMilli?: number;
}): Promise<{
  success: boolean;
  quotaRemaining: number;
}> {
  const { userId: clerkUserId, eventType, quantity, inputTokens, outputTokens, metadata, costMilli } = params;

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
      inputTokens,
      outputTokens,
      metadata: metadata || {},
    },
  });

  // Increment token usage with database UUID
  const updatedQuota = await prisma.usageQuota.update({
    where: { userId: user.id },
    data: {
      aiTokensUsed: {
        increment: eventType === 'ai_token' ? quantity : 0,
      },
      aiInputTokensUsed: {
        increment: inputTokens || 0,
      },
      aiOutputTokensUsed: {
        increment: outputTokens || 0,
      },
      aiCostUsedMilli: {
        increment: costMilli || 0,
      },
    },
  });

  const quotaRemaining = Math.max(
    0,
    config.tiers.pro.monthlyCostLimitMilli - updatedQuota.aiCostUsedMilli
  );

  // costMilli is in millicents (1 = $0.001), so divide by 1000 to get dollars
  console.log(
    `📊 Tracked ${quantity} tokens ($${((costMilli || 0)/1000).toFixed(4)}) for user ${clerkUserId}. Budget Remaining: $${(quotaRemaining/1000).toFixed(2)}`
  );

  return {
    success: true,
    quotaRemaining,
  };
}

/**
 * Calculate cost in millicents from token usage
 * 1 millicent = $0.001 (one tenth of a cent)
 * Uses OpenAI pricing from config.modelPricing
 */
export function calculateTokenCost(params: {
  model: string;
  promptTokens: number;
  completionTokens: number;
}): number {
  const { model, promptTokens, completionTokens } = params;

  // Try to find exact or partial match in config
  // We sort keys by length descending to match most specific first (e.g. "gpt-5.1" vs "gpt-4o-mini")
  const pricingKeys = Object.keys(config.modelPricing)
    .filter(k => k !== 'default')
    .sort((a, b) => b.length - a.length);

  const matchedKey = pricingKeys.find(key => model.includes(key));

  const pricing = matchedKey
    ? (config.modelPricing as any)[matchedKey]
    : config.modelPricing.default;

  const { inputCostPer1M, outputCostPer1M } = pricing;

  // Calculate cost in dollars
  const inputCost = (promptTokens / 1_000_000) * inputCostPer1M;
  const outputCost = (completionTokens / 1_000_000) * outputCostPer1M;
  const totalCostDollars = inputCost + outputCost;

  // Convert to millicents (1 milli = $0.001)
  return Math.round(totalCostDollars * 1000);
}
