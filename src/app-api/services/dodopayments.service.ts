import DodoPayments from "dodopayments";
import { config } from "../config";

// Initialize DodoPayments SDK
let dodopaymentsClient: DodoPayments | null = null;

if (config.dodopayments.apiKey) {
  dodopaymentsClient = new DodoPayments({
    bearerToken: config.dodopayments.apiKey,
    environment: config.dodopayments.environment,
  });
}

/**
 * Get customer portal URL for subscription management
 * Creates an authenticated portal session that allows users to:
 * - Update payment methods
 * - View invoices
 * - Update billing address
 * - Cancel subscriptions
 */
export async function getCustomerPortalUrl(
  customerId: string,
  subscriptionIds: string[],
): Promise<string> {
  if (!dodopaymentsClient) {
    throw new Error("DodoPayments not configured");
  }

  try {
    console.log("Creating customer portal session:", {
      customerId,
      subscriptionIds,
      subscriptionCount: subscriptionIds.length,
      environment: config.dodopayments.environment,
    });

    // DodoPayments customer portal requires at least one subscription ID
    if (subscriptionIds.length === 0) {
      throw new Error(
        "Cannot create portal session without subscription IDs. Canceled subscriptions may not be eligible for portal access.",
      );
    }

    // Create customer portal session
    const frontendBaseUrl = config.frontendUrl.replace(/\/$/, "");
    const returnUrl = `${frontendBaseUrl}/settings`;
    const portalParams: Record<string, unknown> = {
      return_url: returnUrl,
      cancel_url: returnUrl,
    };

    if (subscriptionIds.length > 0) {
      portalParams.subscription_ids = subscriptionIds;
    }

    const portalSession: any =
      await dodopaymentsClient.customers.customerPortal.create(
        customerId,
        portalParams,
      );

    // The portal session might return url directly or in a nested property
    const portalUrl =
      portalSession.url ||
      portalSession.portal_url ||
      portalSession.portalUrl ||
      portalSession.customer_portal_url ||
      portalSession.link ||
      portalSession.session?.url ||
      portalSession.session?.portal_url ||
      portalSession.session?.link;

    if (!portalUrl) {
      console.error("Portal session missing URL:", {
        session: portalSession,
        availableKeys: Object.keys(portalSession || {}),
      });
      throw new Error("Portal session created but no URL returned");
    }

    console.log("Customer portal session created:", {
      customerId,
      subscriptionIds,
      portalUrl: portalUrl.substring(0, 50) + "...",
    });

    return portalUrl;
  } catch (error: any) {
    console.error("DodoPayments customer portal error:", error);
    console.error("Error details:", {
      message: error.message,
      statusCode: error.statusCode,
      customerId,
      subscriptionIds,
    });

    if (error.statusCode === 401 || error.statusCode === 403) {
      throw new Error(
        "DodoPayments authentication failed. Please verify your DODOPAYMENTS_API_KEY is correct and has customer portal permissions.",
      );
    }

    if (error.statusCode === 404) {
      throw new Error(
        "Subscription or customer not found in DodoPayments. This may occur if the subscription was canceled or deleted.",
      );
    }

    throw new Error(
      `DodoPayments customer portal error: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * Cancel a subscription (will cancel at end of billing period)
 * Includes 10-second timeout to prevent indefinite hangs
 */
export async function cancelSubscription(
  subscriptionId: string,
): Promise<void> {
  if (!dodopaymentsClient) {
    throw new Error("DodoPayments not configured");
  }

  try {
    // Add 10-second timeout for cancellation to prevent indefinite hangs
    const cancelPromise = dodopaymentsClient.subscriptions.update(
      subscriptionId,
      {
        cancel_at_next_billing_date: true,
      },
    );

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error("Cancellation timeout after 10 seconds")),
        10000,
      );
    });

    await Promise.race([cancelPromise, timeoutPromise]);

    console.log(`✅ DodoPayments subscription ${subscriptionId} canceled`);
  } catch (error) {
    console.error("DodoPayments cancellation error:", error);
    throw new Error(
      `DodoPayments cancellation error: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * Update subscription billing interval (month/year)
 * Changes the subscription plan/product
 */
export async function updateSubscriptionBillingInterval(
  subscriptionId: string,
  newPriceId: string,
): Promise<void> {
  if (!dodopaymentsClient) {
    throw new Error(
      "DodoPayments not configured - DODOPAYMENTS_API_KEY is missing",
    );
  }

  try {
    // First, verify we can read the subscription
    console.log("Attempting to read subscription:", subscriptionId);
    const currentSubscription =
      await dodopaymentsClient.subscriptions.retrieve(subscriptionId);
    console.log("✓ Successfully read subscription:", {
      id: currentSubscription.subscription_id,
      status: currentSubscription.status,
      product_id: currentSubscription.product_id,
    });

    // Change subscription plan using changePlan method
    console.log("Attempting to change subscription plan to:", newPriceId);
    // Note: API might use 'product_id' or 'new_product_id' - adjust based on actual SDK
    await dodopaymentsClient.subscriptions.changePlan(subscriptionId, {
      product_id: newPriceId,
    } as any);

    console.log("✓ Subscription plan changed successfully:", {
      id: subscriptionId,
      newProductId: newPriceId,
    });
  } catch (error: any) {
    console.error("❌ DodoPayments subscription update error:", error);
    console.error("Error details:", {
      message: error.message,
      statusCode: error.statusCode,
      subscriptionId,
      newPriceId,
    });

    const errorMessage = error.message || "Unknown error";
    if (error.statusCode === 401 || error.statusCode === 403) {
      throw new Error(
        `DodoPayments authentication failed (${error.statusCode}). ` +
          "Please verify your DODOPAYMENTS_API_KEY is correct and has subscription update permissions.",
      );
    }

    throw new Error(`DodoPayments subscription update error: ${errorMessage}`);
  }
}

/**
 * Get product price from DodoPayments
 * Fetches the actual product price from DodoPayments API
 */
export async function getProductPrice(productId: string): Promise<{
  pricePerPeriodCents: number;
  pricePerPeriod: string;
  currency: string;
}> {
  if (!dodopaymentsClient) {
    throw new Error("DodoPayments not configured");
  }

  try {
    const product: any = await dodopaymentsClient.products.retrieve(productId);

    console.log("Raw product data from DodoPayments:", JSON.stringify(product, null, 2));

    // Extract price from product
    // For recurring products, price might be in price_detail with structure:
    // price_detail: { price: number, currency: string, ... }
    // For one-time products, price might be: { amount: number, currency: string }
    let priceAmount: number = 0;
    let currency: string = config.dodopayments.pricing.currency;

    // Check price_detail first (for recurring products)
    if (product.price_detail) {
      if (typeof product.price_detail.price === "number") {
        priceAmount = product.price_detail.price;
        currency = product.price_detail.currency || currency;
      } else if (product.price_detail.unit_amount) {
        priceAmount = product.price_detail.unit_amount;
        currency = product.price_detail.unit_amount_currency || currency;
      } else if (product.price_detail.fixed_price) {
        priceAmount = product.price_detail.fixed_price;
        currency = product.price_detail.currency || currency;
      }
    }
    // Check if price is an object with amount property
    else if (product.price && typeof product.price === "object") {
      if ("amount" in product.price) {
        priceAmount = product.price.amount;
        currency = product.price.currency || currency;
      } else if ("price" in product.price && typeof product.price.price === "number") {
        priceAmount = product.price.price;
        currency = product.price.currency || currency;
      }
    }
    // Check if price is a number directly
    else if (typeof product.price === "number") {
      priceAmount = product.price;
    }
    // Check other possible structures
    else if (product.pricing?.unit_amount) {
      priceAmount = product.pricing.unit_amount;
      currency = product.pricing.unit_amount_currency || currency;
    }
    else if (product.amount) {
      priceAmount = product.amount;
    }
    
    if (priceAmount === 0) {
      console.error("Could not extract price from product. Product structure:", {
        productId,
        availableKeys: Object.keys(product),
        price: product.price,
        priceType: typeof product.price,
        price_detail: product.price_detail,
        pricing: product.pricing,
      });
      throw new Error(
        `Product ${productId} does not have a valid price field. Available fields: ${Object.keys(product).join(", ")}. Price field type: ${typeof product.price}, value: ${JSON.stringify(product.price)}`,
      );
    }

    const pricePerPeriodCents = priceAmount;
    
    const pricePerPeriod = `$${(pricePerPeriodCents / 100).toFixed(2)}`;

    console.log("Fetched product price from DodoPayments:", {
      productId,
      pricePerPeriodCents,
      pricePerPeriod,
      currency,
    });

    return {
      pricePerPeriodCents,
      pricePerPeriod,
      currency,
    };
  } catch (error: any) {
    console.error("Failed to fetch product price from DodoPayments:", error);
    throw new Error(
      `Failed to fetch product price from DodoPayments: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * Create a checkout session for a product
 * Returns a checkout URL that can be used with the overlay SDK
 */
export async function createCheckoutSession(params: {
  productId: string;
  customerEmail: string;
  billingCurrency?: string;
  returnUrl?: string;
  metadata?: Record<string, unknown>;
}): Promise<{ checkoutUrl: string; sessionId: string }> {
  if (!dodopaymentsClient) {
    throw new Error("DodoPayments not configured");
  }

  try {
    // Convert metadata to string values if needed
    const metadata: Record<string, string> = {};
    if (params.metadata) {
      for (const [key, value] of Object.entries(params.metadata)) {
        metadata[key] = String(value);
      }
    }

    const session = await dodopaymentsClient.checkoutSessions.create({
      product_cart: [
        {
          product_id: params.productId,
          quantity: 1,
        },
      ],
      customer: {
        email: params.customerEmail,
        name: params.customerEmail.split("@")[0], // Use email prefix as name
      },
      billing_currency: (params.billingCurrency ||
        config.dodopayments.pricing.currency) as any,
      return_url: params.returnUrl || config.checkout.successUrl,
      metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
    });

    return {
      checkoutUrl: session.checkout_url,
      sessionId: session.session_id,
    };
  } catch (error: any) {
    console.error("DodoPayments checkout session creation error:", error);
    throw new Error(
      `Failed to create checkout session: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}
