import { Router, Response } from "express";
import { z } from "zod";
import { authenticateClerk } from "../middleware/auth";
import { AuthenticatedRequest, CheckoutResponse } from "../types";
import { config } from "../config";
import { prisma } from "../server";
import * as dodopaymentsService from "../services/dodopayments.service";
import { isPaymentProviderHealthy } from "../services/payment-health.service";

const router = Router();

// Zod validation schemas
const CheckoutSessionSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  billingInterval: z.literal("month", {
    errorMap: () => ({ message: "Only 'month' billing interval is supported" }),
  }),
  customerEmail: z.string().email("Invalid email address"),
  customData: z.record(z.any()).optional(),
});

const CheckoutSchema = z.object({
  billingInterval: z.literal("month", {
    errorMap: () => ({ message: "Only 'month' billing interval is supported" }),
  }),
  customerEmail: z.string().optional(),
});

const UpdateSubscriptionSchema = z.object({
  billingInterval: z.literal("month", {
    errorMap: () => ({ message: "Only 'month' billing interval is supported" }),
  }),
});

/**
 * GET /api/subscription
 * Returns current subscription details from database
 */
router.get(
  "/",
  authenticateClerk,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.auth!.userId;

      // Get user from database
      const user = await prisma.user.findUnique({
        where: { clerkUserId: userId },
        include: { subscription: true },
      });

      if (!user) {
        return res.status(404).json({
          error: "Not Found",
          message: "User not found",
        });
      }

      if (!user.subscription) {
        return res.status(404).json({
          error: "Not Found",
          message: "No active subscription",
        });
      }

      const sub = user.subscription;

      // Fetch pricing from DodoPayments
      const productId = config.dodopayments.priceIds.proMonthly;
      const pricingData = await dodopaymentsService.getProductPrice(productId);
      const pricing = {
        monthly: {
          pricePerPeriodCents: pricingData.pricePerPeriodCents,
          pricePerPeriod: pricingData.pricePerPeriod,
          currency: pricingData.currency,
        },
      };

      return res.status(200).json({
        subscription: {
          id: sub.id,
          tier: sub.tier,
          status: sub.status,
          billingInterval: sub.billingInterval,
          pricePerPeriod: `$${(sub.pricePerPeriodCents / 100).toFixed(2)}`,
          pricePerPeriodCents: sub.pricePerPeriodCents,
          currency: sub.currency,
          currentPeriodStart: sub.currentPeriodStart.toISOString(),
          currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        },
        pricing,
      });
    } catch (error) {
      console.error("Subscription fetch error:", error);
      return res.status(500).json({
        error: "Internal Server Error",
        message: "Failed to fetch subscription",
      });
    }
  },
);

/**
 * POST /api/subscription/checkout
 * Returns checkout configuration for DodoPayments checkout
 * Body: { billingInterval: "month" }
 * Response includes productId, customerEmail, and customData for frontend to pass to DodoPayments checkout
 */
router.post(
  "/checkout",
  authenticateClerk,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      // Check payment provider health before processing checkout
      if (!isPaymentProviderHealthy()) {
        return res.status(503).json({
          error: "Service Unavailable",
          message:
            "Payment provider is currently unavailable. Please try again later or contact support.",
          code: "PAYMENT_PROVIDER_UNAVAILABLE",
        });
      }

      // Validate request body with Zod
      const validation = CheckoutSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({
          error: "Validation Error",
          message: "Invalid request data",
          details: validation.error.format(),
        });
      }

      const { billingInterval, customerEmail: rawCustomerEmail } =
        validation.data;
      const userId = req.auth!.userId;
      const requestedEmail =
        typeof rawCustomerEmail === "string" &&
        rawCustomerEmail.trim().length > 0
          ? rawCustomerEmail.trim()
          : undefined;

      // Get or create user in database
      let user = await prisma.user.findUnique({
        where: { clerkUserId: userId },
      });

      if (!user) {
        // Create user record (email and displayName would come from Clerk in production)
        user = await prisma.user.create({
          data: {
            clerkUserId: userId,
            email: requestedEmail ?? `user+${userId}@example.com`, // TODO: Get from Clerk session
            displayName: "User",
          },
        });
      } else if (requestedEmail && user.email !== requestedEmail) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { email: requestedEmail },
        });
      }

      // Check if DodoPayments is configured
      if (
        !config.dodopayments.apiKey ||
        !config.dodopayments.priceIds.proMonthly
      ) {
        return res.status(501).json({
          error: "Not Implemented",
          message: "DodoPayments payment provider not configured yet",
          code: "PAYMENT_NOT_CONFIGURED",
        });
      }

      // Determine product ID (DodoPayments uses product IDs)
      const productId = config.dodopayments.priceIds.proMonthly;

      const userEmail = requestedEmail ?? user.email;
      if (!userEmail) {
        throw new Error("User email not available for DodoPayments checkout");
      }

      console.log("Preparing checkout data:", {
        productId,
        billingInterval,
        environment: config.dodopayments.environment,
      });

      // Fetch actual price from DodoPayments
      const pricing = await dodopaymentsService.getProductPrice(productId);

      const response: CheckoutResponse = {
        priceId: productId, // Keep priceId for compatibility, but it's actually productId
        billingInterval: "month",
        environment:
          config.dodopayments.environment === "test_mode"
            ? "sandbox"
            : "production",
        customerEmail: userEmail,
        customData: {
          userId: user.id,
          clerkUserId: userId,
        },
        successUrl: config.checkout.successUrl,
        cancelUrl: config.checkout.cancelUrl,
        pricePerPeriodCents: pricing.pricePerPeriodCents,
        pricePerPeriod: pricing.pricePerPeriod,
        currency: pricing.currency,
      };

      return res.status(200).json(response);
    } catch (error) {
      console.error("Checkout error:", error);
      return res.status(500).json({
        error: "Internal Server Error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to create checkout session",
      });
    }
  },
);

/**
 * POST /api/subscription/checkout-session
 * Creates a DodoPayments checkout session and returns the checkout URL
 * Body: { productId, billingInterval, customerEmail, customData }
 */
router.post(
  "/checkout-session",
  authenticateClerk,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      // Check payment provider health before processing checkout session
      if (!isPaymentProviderHealthy()) {
        return res.status(503).json({
          error: "Service Unavailable",
          message:
            "Payment provider is currently unavailable. Please try again later or contact support.",
          code: "PAYMENT_PROVIDER_UNAVAILABLE",
        });
      }

      // Validate request body with Zod
      const validation = CheckoutSessionSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({
          error: "Validation Error",
          message: "Invalid request data",
          details: validation.error.format(),
        });
      }

      const { productId, customerEmail, customData } = validation.data;

      // Check if DodoPayments is configured
      if (!config.dodopayments.apiKey) {
        return res.status(501).json({
          error: "Not Implemented",
          message: "DodoPayments payment provider not configured yet",
          code: "PAYMENT_NOT_CONFIGURED",
        });
      }

      // Create checkout session via service
      const session = await dodopaymentsService.createCheckoutSession({
        productId,
        customerEmail,
        billingCurrency: config.dodopayments.pricing.currency,
        returnUrl: config.checkout.successUrl,
        metadata: customData || {},
      });

      return res.status(200).json({
        checkoutUrl: session.checkoutUrl,
        sessionId: session.sessionId,
      });
    } catch (error) {
      console.error("Checkout session error:", error);
      return res.status(500).json({
        error: "Internal Server Error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to create checkout session",
      });
    }
  },
);

/**
 * POST /api/subscription/portal
 * Returns customer portal URL for subscription management
 * Uses DodoPayments customer portal - allows users to update payment methods, view invoices, etc.
 *
 * For canceled subscriptions, we still try to create a portal session first.
 * If that fails, users can use /api/subscription/invoices to view their payment history.
 */
router.post(
  "/portal",
  authenticateClerk,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.auth!.userId;

      // Get user's subscription
      const user = await prisma.user.findUnique({
        where: { clerkUserId: userId },
        include: { subscription: true },
      });

      if (!user?.subscription) {
        return res.status(404).json({
          error: "Not Found",
          message: "No subscription found",
        });
      }

      const subscription = user.subscription;

      if (!subscription.dodopaymentsCustomerId) {
        return res.status(404).json({
          error: "Not Found",
          message: "No DodoPayments customer ID found",
        });
      }

      // Check if subscription is canceled
      const isCanceled =
        subscription.status === "canceled" ||
        subscription.cancelAtPeriodEnd === true;

      // Even for canceled subscriptions, try to create portal if we have subscription ID
      // Sometimes canceled subscriptions (especially cancelAtPeriodEnd=true) can still access portal
      if (subscription.dodopaymentsSubscriptionId) {
        try {
          const portalUrl = await dodopaymentsService.getCustomerPortalUrl(
            subscription.dodopaymentsCustomerId,
            [subscription.dodopaymentsSubscriptionId],
          );
          return res.status(200).json({ portalUrl });
        } catch (error: any) {
          // If portal fails for canceled subscription, provide helpful error
          const errorMessage = error.message || "";
          if (
            isCanceled &&
            (errorMessage.includes("canceled") ||
              errorMessage.includes("not found"))
          ) {
            return res.status(200).json({
              portalUrl: null,
              error: "Portal not available",
              message:
                "Customer portal is not available for canceled subscriptions. " +
                'You can view your invoices and payment history using the "View Invoices" option.',
              canViewInvoices: true,
            });
          }
          // For other errors, throw to be caught by outer catch
          throw error;
        }
      }

      // No subscription ID - can't create portal
      return res.status(400).json({
        error: "Bad Request",
        message:
          "Cannot access customer portal without subscription ID. " +
          (isCanceled
            ? 'You can view your invoices and payment history using the "View Invoices" option.'
            : "If you need to view invoices or update payment methods, please contact support."),
        canViewInvoices: isCanceled && !!subscription.dodopaymentsCustomerId,
      });
    } catch (error) {
      console.error("Portal error:", error);
      const errorMessage =
        error instanceof Error
          ? error.message
          : "Failed to get customer portal URL";

      return res.status(500).json({
        error: "Internal Server Error",
        message: errorMessage,
      });
    }
  },
);

/**
 * POST /api/subscription/update
 * Updates subscription billing interval (monthly only)
 * Body: { billingInterval: "month" }
 */
router.post(
  "/update",
  authenticateClerk,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      // Validate request body with Zod
      const validation = UpdateSubscriptionSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({
          error: "Validation Error",
          message: "Invalid request data",
          details: validation.error.format(),
        });
      }

      const userId = req.auth!.userId;

      // Get user's subscription
      const user = await prisma.user.findUnique({
        where: { clerkUserId: userId },
        include: { subscription: true },
      });

      if (!user?.subscription) {
        return res.status(404).json({
          error: "Not Found",
          message: "No subscription found",
        });
      }

      const subscription = user.subscription;

      if (!subscription.dodopaymentsSubscriptionId) {
        return res.status(404).json({
          error: "Not Found",
          message: "No DodoPayments subscription ID found",
        });
      }

      // Determine new product ID
      const newProductId = config.dodopayments.priceIds.proMonthly;

      // Check if already on this plan
      if (subscription.dodopaymentsPriceId === newProductId) {
        return res.status(400).json({
          error: "Bad Request",
          message: `Already subscribed to monthly plan`,
        });
      }

      // Update subscription via DodoPayments
      await dodopaymentsService.updateSubscriptionBillingInterval(
        subscription.dodopaymentsSubscriptionId,
        newProductId,
      );

      // Fetch price from DodoPayments for the new product
      const pricingData =
        await dodopaymentsService.getProductPrice(newProductId);

      // Update local record (webhook will also update this)
      const newBillingInterval = "month";
      const newPricePerPeriodCents = pricingData.pricePerPeriodCents;

      await prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          billingInterval: newBillingInterval,
          dodopaymentsPriceId: newProductId,
          pricePerPeriodCents: newPricePerPeriodCents,
        },
      });

      return res.status(200).json({
        success: true,
        message: "Subscription updated to monthly billing",
        billingInterval: newBillingInterval,
      });
    } catch (error) {
      console.error("Update error:", error);
      return res.status(500).json({
        error: "Internal Server Error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to update subscription",
      });
    }
  },
);

/**
 * POST /api/subscription/cancel
 * Cancels subscription at end of current period
 * Cancels DodoPayments subscription at end of current period
 */
router.post(
  "/cancel",
  authenticateClerk,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.auth!.userId;

      // Get user's subscription
      const user = await prisma.user.findUnique({
        where: { clerkUserId: userId },
        include: { subscription: true },
      });

      if (!user?.subscription) {
        return res.status(404).json({
          error: "Not Found",
          message: "No subscription found",
        });
      }

      const subscription = user.subscription;

      if (!subscription.dodopaymentsSubscriptionId) {
        return res.status(404).json({
          error: "Not Found",
          message: "No DodoPayments subscription ID found",
        });
      }

      // Cancel via DodoPayments
      await dodopaymentsService.cancelSubscription(
        subscription.dodopaymentsSubscriptionId,
      );

      // Update local record (webhook will also update this)
      await prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          cancelAtPeriodEnd: true,
        },
      });

      return res.status(200).json({
        success: true,
        message:
          "Subscription will be canceled at the end of the current billing period",
        cancelAtPeriodEnd: true,
        currentPeriodEnd: subscription.currentPeriodEnd.toISOString(),
      });
    } catch (error) {
      console.error("Cancel error:", error);
      return res.status(500).json({
        error: "Internal Server Error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to cancel subscription",
      });
    }
  },
);

export default router;
