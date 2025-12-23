#!/usr/bin/env ts-node

/**
 * Backfill DodoPayments Subscriptions
 * 
 * This script reconciles DodoPayments subscriptions with local database records.
 * Use this after fixing webhook configuration issues to ensure all subscriptions
 * are properly synced.
 * 
 * Usage:
 *   cd src/app-api
 *   yarn ts-node scripts/backfill-dodopayments.ts
 */

import { PrismaClient } from "@prisma/client";
import DodoPayments from "dodopayments";
import { config } from "../config";
import * as dodopaymentsService from "../services/dodopayments.service";

const prisma = new PrismaClient();

// Initialize DodoPayments SDK
if (!config.dodopayments.apiKey) {
  console.error("❌ DODOPAYMENTS_API_KEY not configured");
  process.exit(1);
}

const dodopaymentsClient = new DodoPayments({
  bearerToken: config.dodopayments.apiKey,
  environment: config.dodopayments.environment,
});

interface ReconciliationResult {
  processed: number;
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ subscriptionId: string; error: string }>;
}

/**
 * Fetch subscriptions from DodoPayments
 * Note: Adjust API method based on actual DodoPayments SDK
 */
async function fetchDodoPaymentsSubscriptions(): Promise<any[]> {
  try {
    // Try common patterns for listing subscriptions
    // Adjust based on actual DodoPayments SDK API
    let subscriptions: any[] = [];

    if (typeof dodopaymentsClient.subscriptions?.list === "function") {
      const response: any = await dodopaymentsClient.subscriptions.list({});
      subscriptions = response.data || response.subscriptions || (Array.isArray(response) ? response : []);
    } else if (typeof (dodopaymentsClient.subscriptions as any)?.all === "function") {
      subscriptions = await (dodopaymentsClient.subscriptions as any).all();
    } else {
      console.warn(
        "⚠️  Could not find subscriptions.list() method. " +
        "Please check DodoPayments SDK documentation and update this script."
      );
      console.warn(
        "Attempting to use subscriptions.retrieve() with known IDs from database..."
      );
      // Fallback: get subscription IDs from database and fetch individually
      const localSubscriptions = await prisma.subscription.findMany({
        where: {
          dodopaymentsSubscriptionId: { not: null },
        },
        select: {
          dodopaymentsSubscriptionId: true,
        },
      });

      for (const sub of localSubscriptions) {
        if (sub.dodopaymentsSubscriptionId) {
          try {
            const fetched = await dodopaymentsClient.subscriptions.retrieve(
              sub.dodopaymentsSubscriptionId
            );
            subscriptions.push(fetched);
          } catch (error) {
            console.warn(
              `⚠️  Could not fetch subscription ${sub.dodopaymentsSubscriptionId}:`,
              error instanceof Error ? error.message : error
            );
          }
        }
      }
    }

    return Array.isArray(subscriptions) ? subscriptions : [];
  } catch (error) {
    console.error("❌ Error fetching subscriptions from DodoPayments:", error);
    throw error;
  }
}

/**
 * Create or update subscription from DodoPayments data
 */
async function reconcileSubscription(
  dodopaymentsSub: any,
  result: ReconciliationResult
): Promise<void> {
  try {
    const subscriptionId =
      dodopaymentsSub.subscription_id || dodopaymentsSub.id;
    const customerId =
      dodopaymentsSub.customer?.customer_id ||
      dodopaymentsSub.customer_id ||
      dodopaymentsSub.customer?.id;
    const status = dodopaymentsSub.status || "active";
    const metadata = dodopaymentsSub.metadata || {};
    const userId = metadata.user_id || metadata.userId;

    if (!subscriptionId) {
      console.warn("⚠️  Skipping subscription without subscription_id:", dodopaymentsSub);
      result.skipped++;
      return;
    }

    // Find existing subscription
    const existing = await prisma.subscription.findUnique({
      where: { dodopaymentsSubscriptionId: subscriptionId },
      include: { user: true },
    });

    // Determine user ID
    let targetUserId: string | null = null;

    if (existing) {
      targetUserId = existing.userId;
    } else if (userId) {
      // Try to find user by ID from metadata
      const user = await prisma.user.findUnique({
        where: { id: userId },
      });
      if (user) {
        targetUserId = user.id;
      }
    }

    if (!targetUserId) {
      console.warn(
        `⚠️  Skipping subscription ${subscriptionId}: no user ID found in metadata or database`
      );
      result.skipped++;
      return;
    }

    // Calculate billing period
    const periodStart = dodopaymentsSub.next_billing_date
      ? new Date(dodopaymentsSub.next_billing_date)
      : dodopaymentsSub.created_at
      ? new Date(dodopaymentsSub.created_at)
      : new Date();

    const periodEnd = new Date(periodStart);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    // Fetch price from DodoPayments API
    const subscriptionProductId = dodopaymentsSub.product_id || config.dodopayments.priceIds.proMonthly;
    let pricePerPeriodCents: number;
    try {
      const pricingData = await dodopaymentsService.getProductPrice(subscriptionProductId);
      pricePerPeriodCents = pricingData.pricePerPeriodCents;
    } catch (error) {
      console.error(`Failed to fetch product price for ${subscriptionProductId}:`, error);
      // Try to extract from subscription data as fallback
      pricePerPeriodCents = 
        dodopaymentsSub.amount || 
        dodopaymentsSub.price?.amount ||
        0;
      
      if (pricePerPeriodCents === 0) {
        throw new Error(
          `Failed to fetch product price and no price found in subscription data for product ${subscriptionProductId}`,
        );
      }
      console.warn(
        `Using price from subscription data: ${pricePerPeriodCents} cents (API fetch failed)`,
      );
    }
    const billingInterval: "month" | "year" = "month";

    if (existing) {
      // Update existing subscription
      await prisma.subscription.update({
        where: { id: existing.id },
        data: {
          dodopaymentsCustomerId: customerId || existing.dodopaymentsCustomerId,
          dodopaymentsPriceId: subscriptionProductId || existing.dodopaymentsPriceId,
          status: status,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd:
            dodopaymentsSub.cancel_at_next_billing_date || false,
          canceledAt: status === "canceled" ? new Date() : null,
        },
      });

      // Update usage quota period
      await prisma.usageQuota.upsert({
        where: { userId: targetUserId },
        create: {
          userId: targetUserId,
          periodStart,
          periodEnd,
          aiTokensUsed: 0,
          aiInputTokensUsed: 0,
          aiOutputTokensUsed: 0,
          aiCostUsedMilli: 0,
        },
        update: {
          periodStart,
          periodEnd,
          aiTokensUsed: 0,
          aiInputTokensUsed: 0,
          aiOutputTokensUsed: 0,
          aiCostUsedMilli: 0,
        },
      });

      result.updated++;
      console.log(`✅ Updated subscription ${subscriptionId} for user ${targetUserId}`);
    } else {
      // Create new subscription
      await prisma.subscription.create({
        data: {
          userId: targetUserId,
          dodopaymentsSubscriptionId: subscriptionId,
          dodopaymentsCustomerId: customerId || null,
          dodopaymentsPriceId: subscriptionProductId || null,
          status: status,
          tier: "pro",
          billingInterval,
          pricePerPeriodCents,
          currency: config.dodopayments.pricing.currency,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: dodopaymentsSub.cancel_at_next_billing_date || false,
          canceledAt: status === "canceled" ? new Date() : null,
        },
      });

      // Create usage quota
      await prisma.usageQuota.upsert({
        where: { userId: targetUserId },
        create: {
          userId: targetUserId,
          periodStart,
          periodEnd,
          aiTokensUsed: 0,
          aiInputTokensUsed: 0,
          aiOutputTokensUsed: 0,
          aiCostUsedMilli: 0,
        },
        update: {
          periodStart,
          periodEnd,
          aiTokensUsed: 0,
          aiInputTokensUsed: 0,
          aiOutputTokensUsed: 0,
          aiCostUsedMilli: 0,
        },
      });

      result.created++;
      console.log(`✅ Created subscription ${subscriptionId} for user ${targetUserId}`);
    }

    result.processed++;
  } catch (error) {
    const subscriptionId =
      dodopaymentsSub.subscription_id || dodopaymentsSub.id || "unknown";
    const errorMessage =
      error instanceof Error ? error.message : String(error);
    result.errors.push({ subscriptionId, error: errorMessage });
    console.error(`❌ Error reconciling subscription ${subscriptionId}:`, errorMessage);
  }
}

/**
 * Main backfill function
 */
async function backfillSubscriptions(): Promise<void> {
  console.log("🔄 Starting DodoPayments subscription backfill...");
  console.log(`📍 Environment: ${config.dodopayments.environment}`);
  console.log("");

  const result: ReconciliationResult = {
    processed: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    errors: [],
  };

  try {
    // Fetch subscriptions from DodoPayments
    console.log("📥 Fetching subscriptions from DodoPayments...");
    const subscriptions = await fetchDodoPaymentsSubscriptions();
    console.log(`✓ Found ${subscriptions.length} subscription(s) in DodoPayments`);
    console.log("");

    // Process each subscription
    for (const sub of subscriptions) {
      await reconcileSubscription(sub, result);
    }

    // Print summary
    console.log("");
    console.log("📊 Backfill Summary:");
    console.log(`   Processed: ${result.processed}`);
    console.log(`   Created: ${result.created}`);
    console.log(`   Updated: ${result.updated}`);
    console.log(`   Skipped: ${result.skipped}`);
    console.log(`   Errors: ${result.errors.length}`);

    if (result.errors.length > 0) {
      console.log("");
      console.log("❌ Errors encountered:");
      for (const err of result.errors) {
        console.log(`   - ${err.subscriptionId}: ${err.error}`);
      }
    }

    if (result.processed > 0) {
      console.log("");
      console.log("✅ Backfill completed successfully!");
    } else {
      console.log("");
      console.log("⚠️  No subscriptions were processed. Check DodoPayments API access.");
    }
  } catch (error) {
    console.error("❌ Backfill failed:", error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

// Run if executed directly
if (require.main === module) {
  backfillSubscriptions()
    .then(() => {
      process.exit(0);
    })
    .catch((error) => {
      console.error("Fatal error:", error);
      process.exit(1);
    });
}

export { backfillSubscriptions };
