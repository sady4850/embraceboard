import { Router, Request, Response } from "express";
import { Webhook } from "standardwebhooks";
import { prisma } from "../server";
import { config } from "../config";
import {
  recordSignatureFailure,
  recordSignatureSuccess,
} from "../services/payment-health.service";
import {
  startWebhookProcessing,
  completeWebhookProcessing,
  failWebhookProcessing,
  WebhookEventData,
} from "../services/webhook-idempotency.service";
import * as dodopaymentsService from "../services/dodopayments.service";

const router = Router();

// Initialize Standard Webhooks verifier
let webhookVerifier: Webhook | null = null;

if (config.dodopayments.webhookKey) {
  webhookVerifier = new Webhook(config.dodopayments.webhookKey);
}

// Middleware to parse raw body for signature verification with size limit
router.use((req: Request, res: Response, next) => {
  const MAX_BYTES = 256 * 1024; // 256KB max webhook body size
  let rawBody = "";
  let bytes = 0;
  let aborted = false;

  req.setEncoding("utf8");

  req.on("data", (chunk) => {
    if (aborted) return; // Stop processing if already aborted

    bytes += Buffer.byteLength(chunk, "utf8");

    // Fast-fail if size exceeded
    if (bytes > MAX_BYTES) {
      aborted = true;
      req.removeAllListeners("data");
      req.removeAllListeners("end");
      res.status(413).json({
        error: "Payload Too Large",
        message: `Webhook body exceeds maximum size of ${MAX_BYTES} bytes`,
      });
      req.destroy(); // Close connection
      return;
    }

    rawBody += chunk;
  });

  req.on("end", () => {
    if (aborted) return; // Already handled

    (req as any).rawBody = rawBody;
    try {
      req.body = JSON.parse(rawBody);
      return next();
    } catch (error) {
      return res.status(400).json({ error: "Invalid JSON" });
    }
  });
});

/**
 * POST /webhooks/dodopayments
 * Handles all DodoPayments webhook events using Standard Webhooks specification
 */
router.post("/dodopayments", async (req: Request, res: Response) => {
  const processingStartTime = new Date();
  let eventId: string | undefined;

  try {
    // Verify webhook signature using Standard Webhooks
    const webhookId = req.headers["webhook-id"] as string;
    const webhookSignature = req.headers["webhook-signature"] as string;
    const webhookTimestamp = req.headers["webhook-timestamp"] as string;
    const rawBody = (req as any).rawBody as string;

    // Reject webhooks if signature verification is not configured
    if (!config.dodopayments.webhookKey) {
      console.error(
        "❌ DodoPayments webhook key not configured - rejecting webhook for security",
      );
      console.error(
        "🔒 Set DODOPAYMENTS_WEBHOOK_KEY in your .env file to accept webhooks",
      );
      return res.status(500).json({
        error: "Webhook verification not configured",
        message:
          "Server configuration error - webhook signature verification is required but not configured",
      });
    }

    // Verify required webhook headers are present
    if (!webhookId || !webhookSignature || !webhookTimestamp) {
      console.error("❌ Missing DodoPayments webhook headers");
      return res.status(401).json({
        error: "Missing webhook headers",
        message:
          "Required webhook headers (webhook-id, webhook-signature, webhook-timestamp) are missing",
      });
    }

    // Verify webhook signature
    if (!webhookVerifier) {
      console.error(
        "❌ Webhook verifier not initialized despite webhook key being present",
      );
      return res.status(500).json({
        error: "Webhook verification failed",
        message:
          "Server configuration error - webhook verifier not initialized",
      });
    }

    try {
      const webhookHeaders = {
        "webhook-id": webhookId,
        "webhook-signature": webhookSignature,
        "webhook-timestamp": webhookTimestamp,
      };
      await webhookVerifier.verify(rawBody, webhookHeaders);
      // Record successful verification for circuit breaker
      recordSignatureSuccess();
    } catch (error) {
      // Record failure for circuit breaker tracking
      recordSignatureFailure();

      console.error("❌ Invalid DodoPayments webhook signature");
      console.error("🔍 Signature verification failed - possible causes:");
      console.error(
        "   1. DODOPAYMENTS_WEBHOOK_KEY does not match key in DodoPayments Dashboard",
      );
      console.error("   2. Webhook payload was modified in transit");
      console.error(
        "   3. Webhook timestamp is too old (replay attack prevention)",
      );

      // Emit structured error for monitoring/alerting
      console.error("🚨 WEBHOOK_SIGNATURE_VERIFICATION_FAILED", {
        webhookId,
        timestamp: webhookTimestamp,
        error: error instanceof Error ? error.message : String(error),
        // Include Sentry-compatible error context
        errorContext: {
          message: "DodoPayments webhook signature verification failed",
          tags: {
            component: "webhook-dodopayments",
            severity: "error",
          },
        },
      });

      return res.status(401).json({
        error: "Invalid signature",
        message: "Webhook signature verification failed",
      });
    }

    const payload = req.body;
    const eventType = payload.type;
    const data = payload.data;

    console.log(
      `📨 Received DodoPayments webhook: ${eventType} (${webhookId})`,
    );

    // ============================================
    // IDEMPOTENCY CHECK - Prevent duplicate processing
    // ============================================
    const webhookData: WebhookEventData = {
      webhookId,
      eventType,
      payload,
    };

    const startResult = await startWebhookProcessing(webhookData);

    if (!startResult.success) {
      // This webhook has already been processed
      console.log(`✓ Duplicate webhook ignored: ${webhookId}`);
      return res.status(200).json({
        received: true,
        duplicate: true,
        message: "Webhook already processed",
      });
    }

    eventId = startResult.eventId;

    // ============================================
    // PROCESS WEBHOOK - Route to handler
    // ============================================
    try {
      switch (eventType) {
        case "payment.succeeded":
          await handlePaymentSucceeded(data, payload);
          break;
        case "payment.failed":
          await handlePaymentFailed(data, payload);
          break;
        case "subscription.active":
          await handleSubscriptionActive(data, payload);
          break;
        case "subscription.renewed":
          await handleSubscriptionRenewed(data, payload);
          break;
        case "subscription.cancelled":
          await handleSubscriptionCancelled(data, payload);
          break;
        case "subscription.on_hold":
          await handleSubscriptionOnHold(data, payload);
          break;
        case "subscription.failed":
          await handleSubscriptionFailed(data, payload);
          break;
        default:
          console.log(`⚠️  Unhandled DodoPayments webhook event: ${eventType}`);
      }

      // Mark webhook as successfully processed
      if (eventId) {
        await completeWebhookProcessing(eventId, processingStartTime);
      }

      return res.status(200).json({ received: true });
    } catch (processingError) {
      // Mark webhook as failed
      if (eventId) {
        await failWebhookProcessing(
          eventId,
          processingError instanceof Error
            ? processingError
            : new Error(String(processingError)),
        );
      }
      throw processingError;
    }
  } catch (error) {
    console.error("DodoPayments webhook processing error:", error);

    // If we have an eventId but haven't marked it failed yet, do so now
    if (eventId) {
      try {
        await failWebhookProcessing(
          eventId,
          error instanceof Error ? error : new Error(String(error)),
        );
      } catch (failError) {
        console.error("Failed to mark webhook as failed:", failError);
      }
    }

    return res.status(500).json({ error: "Webhook processing failed" });
  }
});

/**
 * Handle payment.succeeded event
 * This can be either initial subscription creation OR a renewal payment
 */
async function handlePaymentSucceeded(data: any, payload: any) {
  const subscriptionId =
    data.subscription_id || data.subscription?.subscription_id;
  // Metadata is in data.metadata, not payload.metadata
  const metadata = data.metadata || payload.metadata || {};
  // Support both user_id (snake_case) and userId (camelCase)
  const userId = metadata.user_id || metadata.userId;

  // If this is a subscription transaction
  if (subscriptionId) {
    // Check if subscription already exists
    const existingSubscription = await prisma.subscription.findFirst({
      where: { dodopaymentsSubscriptionId: subscriptionId },
    });

    if (existingSubscription) {
      // This is a renewal payment - reset quota
      await handleSubscriptionRenewal(data, payload);
    } else if (userId) {
      // This is a new subscription - create it
      await createSubscriptionFromPayment(data, userId, payload);
    } else {
      console.error("❌ No user_id in metadata for new subscription payment");
    }
  }
}

/**
 * Create a new subscription from payment data
 */
async function createSubscriptionFromPayment(
  data: any,
  userId: string,
  _payload: any,
) {
  const productId = data.product_id || data.subscription?.product_id;

  if (!productId) {
    throw new Error("Missing product_id in payment data");
  }

  let billingInterval: "month" | "year" = "month";

  // Fetch price from DodoPayments API
  let pricePerPeriodCents: number;
  try {
    const pricingData = await dodopaymentsService.getProductPrice(productId);
    pricePerPeriodCents = pricingData.pricePerPeriodCents;
  } catch (error) {
    console.error("Failed to fetch product price in webhook handler:", error);
    // Try to extract from webhook payload as fallback
    pricePerPeriodCents =
      data.amount || data.subscription?.amount || data.price?.amount || 0;

    if (pricePerPeriodCents === 0) {
      throw new Error(
        `Failed to fetch product price and no price found in webhook payload for product ${productId}`,
      );
    }
    console.warn(
      `Using price from webhook payload: ${pricePerPeriodCents} cents (API fetch failed)`,
    );
  }

  if (productId !== config.dodopayments.priceIds.proMonthly) {
    console.warn(
      "Received DodoPayments product ID that does not match monthly plan:",
      productId,
    );
  }

  const subscriptionData = data.subscription || data;
  const periodStart = subscriptionData.next_billing_date
    ? new Date(subscriptionData.next_billing_date)
    : new Date();

  // Calculate period end based on billing interval
  const periodEnd = new Date(periodStart);
  periodEnd.setMonth(periodEnd.getMonth() + 1);

  // ============================================
  // ATOMIC TRANSACTION - All or nothing
  // ============================================
  await prisma.$transaction(async (tx) => {
    // Create/update subscription
    await tx.subscription.upsert({
      where: { userId },
      create: {
        userId,
        dodopaymentsSubscriptionId: subscriptionData.subscription_id,
        dodopaymentsCustomerId: data.customer?.customer_id || data.customer_id,
        dodopaymentsTransactionId: data.payment_id || data.id,
        dodopaymentsPriceId: productId,
        status: "active",
        tier: "pro",
        billingInterval,
        pricePerPeriodCents,
        currency: data.currency || config.dodopayments.pricing.currency,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
      update: {
        dodopaymentsSubscriptionId: subscriptionData.subscription_id,
        dodopaymentsCustomerId: data.customer?.customer_id || data.customer_id,
        dodopaymentsTransactionId: data.payment_id || data.id,
        dodopaymentsPriceId: productId,
        status: "active",
        tier: "pro",
        billingInterval,
        pricePerPeriodCents,
        currency: data.currency || config.dodopayments.pricing.currency,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
    });

    // Create/update usage quota
    await tx.usageQuota.upsert({
      where: { userId },
      create: {
        userId,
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

    console.log(
      `✅ Subscription created for user ${userId} via payment ${data.payment_id || data.id} (transaction)`,
    );
  });
}

/**
 * Handle subscription renewal (payment.succeeded for existing subscription)
 */
async function handleSubscriptionRenewal(data: any, _payload: any) {
  const subscriptionId =
    data.subscription_id || data.subscription?.subscription_id;

  const subscription = await prisma.subscription.findFirst({
    where: { dodopaymentsSubscriptionId: subscriptionId },
  });

  if (!subscription) {
    console.error(`❌ Subscription not found for renewal: ${subscriptionId}`);
    return;
  }

  const subscriptionData = data.subscription || data;
  const periodStart = subscriptionData.next_billing_date
    ? new Date(subscriptionData.next_billing_date)
    : new Date();

  // Calculate period end based on billing interval
  const periodEnd = new Date(periodStart);
  periodEnd.setMonth(periodEnd.getMonth() + 1);

  // ============================================
  // ATOMIC TRANSACTION - All or nothing
  // ============================================
  await prisma.$transaction(async (tx) => {
    // Update subscription with new period
    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        status: "active",
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        dodopaymentsTransactionId: data.payment_id || data.id,
      },
    });

    // Reset usage quota for new billing period
    await tx.usageQuota.update({
      where: { userId: subscription.userId },
      data: {
        periodStart,
        periodEnd,
        aiTokensUsed: 0,
        aiInputTokensUsed: 0,
        aiOutputTokensUsed: 0,
        aiCostUsedMilli: 0,
      },
    });

    console.log(
      `✅ Quota reset for user ${subscription.userId} after renewal (transaction)`,
    );
  });
}

/**
 * Handle subscription.active event
 */
async function handleSubscriptionActive(data: any, payload: any) {
  const subscriptionId = data.subscription_id;
  // Metadata is in data.metadata, not payload.metadata
  const metadata = data.metadata || payload.metadata || {};
  // Support both user_id (snake_case) and userId (camelCase)
  const userId = metadata.user_id || metadata.userId;

  if (!userId) {
    console.error("❌ No user_id in metadata for subscription activation");
    return;
  }

  const productId = data.product_id;

  let billingInterval: "month" | "year" = "month";

  // Fetch price from DodoPayments API
  let pricePerPeriodCents: number;
  if (productId) {
    try {
      const pricingData = await dodopaymentsService.getProductPrice(productId);
      pricePerPeriodCents = pricingData.pricePerPeriodCents;
    } catch (error) {
      console.error(
        "Failed to fetch product price in subscription.active handler:",
        error,
      );
      // Try to extract from webhook payload as fallback
      pricePerPeriodCents =
        data.amount || data.subscription?.amount || data.price?.amount || 0;

      if (pricePerPeriodCents === 0) {
        throw new Error(
          `Failed to fetch product price and no price found in webhook payload for product ${productId}`,
        );
      }
      console.warn(
        `Using price from webhook payload: ${pricePerPeriodCents} cents (API fetch failed)`,
      );
    }
  } else {
    // No product ID - use default monthly price ID
    const defaultProductId = config.dodopayments.priceIds.proMonthly;
    if (defaultProductId) {
      const pricingData =
        await dodopaymentsService.getProductPrice(defaultProductId);
      pricePerPeriodCents = pricingData.pricePerPeriodCents;
    } else {
      throw new Error(
        "No product ID in webhook and no default product ID configured",
      );
    }
  }

  if (productId && productId !== config.dodopayments.priceIds.proMonthly) {
    console.warn(
      "Received DodoPayments product ID that does not match monthly plan:",
      productId,
    );
  }

  const periodStart = data.next_billing_date
    ? new Date(data.next_billing_date)
    : new Date();

  const periodEnd = new Date(periodStart);
  periodEnd.setMonth(periodEnd.getMonth() + 1);

  // ============================================
  // ATOMIC TRANSACTION - All or nothing
  // ============================================
  await prisma.$transaction(async (tx) => {
    // Create or update subscription
    await tx.subscription.upsert({
      where: { userId },
      create: {
        userId,
        dodopaymentsSubscriptionId: subscriptionId,
        dodopaymentsCustomerId: data.customer?.customer_id || data.customer_id,
        dodopaymentsPriceId: productId,
        status: data.status || "active",
        tier: "pro",
        billingInterval,
        pricePerPeriodCents,
        currency: config.dodopayments.pricing.currency,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
      update: {
        dodopaymentsSubscriptionId: subscriptionId,
        dodopaymentsCustomerId: data.customer?.customer_id || data.customer_id,
        dodopaymentsPriceId: productId,
        status: data.status || "active",
        tier: "pro",
        billingInterval,
        pricePerPeriodCents,
        currency: config.dodopayments.pricing.currency,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
    });

    // Create initial usage quota if not exists
    await tx.usageQuota.upsert({
      where: { userId },
      create: {
        userId,
        periodStart,
        periodEnd,
        aiTokensUsed: 0,
        aiInputTokensUsed: 0,
        aiOutputTokensUsed: 0,
        aiCostUsedMilli: 0,
      },
      update: {
        // Don't reset quota on activation (payment.succeeded handles that)
      },
    });

    console.log(`✅ Subscription activated for user ${userId} (transaction)`);
  });
}

/**
 * Handle subscription.renewed event
 */
async function handleSubscriptionRenewed(data: any, _payload: any) {
  const subscriptionId = data.subscription_id;

  const subscription = await prisma.subscription.findFirst({
    where: { dodopaymentsSubscriptionId: subscriptionId },
  });

  if (!subscription) {
    console.error(`❌ Subscription not found for renewal: ${subscriptionId}`);
    return;
  }

  const periodStart = data.next_billing_date
    ? new Date(data.next_billing_date)
    : new Date();

  const periodEnd = new Date(periodStart);
  periodEnd.setMonth(periodEnd.getMonth() + 1);

  // ============================================
  // ATOMIC TRANSACTION - All or nothing
  // ============================================
  await prisma.$transaction(async (tx) => {
    // Update subscription with new period
    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        status: "active",
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      },
    });

    // Reset usage quota for new billing period
    await tx.usageQuota.update({
      where: { userId: subscription.userId },
      data: {
        periodStart,
        periodEnd,
        aiTokensUsed: 0,
        aiInputTokensUsed: 0,
        aiOutputTokensUsed: 0,
        aiCostUsedMilli: 0,
      },
    });

    console.log(`✅ Subscription renewed: ${subscriptionId} (transaction)`);
  });
}

/**
 * Handle subscription.cancelled event
 */
async function handleSubscriptionCancelled(data: any, _payload: any) {
  const subscriptionId = data.subscription_id;

  await prisma.subscription.updateMany({
    where: { dodopaymentsSubscriptionId: subscriptionId },
    data: {
      status: "canceled",
      cancelAtPeriodEnd: data.cancel_at_next_billing_date || false,
      canceledAt: data.cancelled_at ? new Date(data.cancelled_at) : new Date(),
      currentPeriodEnd: data.next_billing_date
        ? new Date(data.next_billing_date)
        : undefined,
    },
  });

  console.log(`✅ Subscription canceled: ${subscriptionId}`);
}

/**
 * Handle subscription.on_hold event
 */
async function handleSubscriptionOnHold(data: any, _payload: any) {
  const subscriptionId = data.subscription_id;

  await prisma.subscription.updateMany({
    where: { dodopaymentsSubscriptionId: subscriptionId },
    data: {
      status: "past_due",
    },
  });

  console.log(`⚠️  Subscription on hold: ${subscriptionId}`);
}

/**
 * Handle subscription.failed event
 */
async function handleSubscriptionFailed(data: any, _payload: any) {
  const subscriptionId = data.subscription_id;

  await prisma.subscription.updateMany({
    where: { dodopaymentsSubscriptionId: subscriptionId },
    data: {
      status: "past_due",
    },
  });

  console.log(`❌ Subscription failed: ${subscriptionId}`);
}

/**
 * Handle payment.failed event
 */
async function handlePaymentFailed(data: any, _payload: any) {
  const subscriptionId =
    data.subscription_id || data.subscription?.subscription_id;

  if (!subscriptionId) {
    console.log("⚠️  Payment failed for non-subscription transaction");
    return;
  }

  await prisma.subscription.updateMany({
    where: { dodopaymentsSubscriptionId: subscriptionId },
    data: {
      status: "past_due",
    },
  });

  console.log(`⚠️  Payment failed for subscription: ${subscriptionId}`);
}

export default router;
