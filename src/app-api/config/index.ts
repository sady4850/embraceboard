import dotenv from "dotenv";
import path from "path";

// Load .env from project root
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const parseCsvList = (value?: string | null) =>
  value
    ? value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
    : [];

export const config = {
  // Server
  nodeEnv: process.env.NODE_ENV || "development",
  port: parseInt(process.env.PORT || "8787", 10),
  logLevel: process.env.LOG_LEVEL || "info",

  // Database
  databaseUrl: process.env.DATABASE_URL!,

  // Clerk Authentication
  clerk: {
    publishableKey: process.env.CLERK_PUBLISHABLE_KEY || "",
    secretKey: process.env.CLERK_SECRET_KEY || "",
    webhookSecret: process.env.CLERK_WEBHOOK_SECRET || "",
  },

  // DodoPayments (sole payment provider)
  dodopayments: {
    apiKey: process.env.DODOPAYMENTS_API_KEY || "",
    environment: (process.env.DODOPAYMENTS_ENV || "test_mode") as
      | "test_mode"
      | "live_mode",
    webhookKey: process.env.DODOPAYMENTS_WEBHOOK_KEY || "",
    priceIds: {
      proMonthly: process.env.DODOPAYMENTS_PRICE_ID_PRO_MONTHLY || "",
    },
    // Currency (price is always fetched from DodoPayments API)
    pricing: {
      currency: process.env.DODOPAYMENTS_CURRENCY || "USD",
    },
  },

  // Checkout URLs
  checkout: {
    successUrl:
      process.env.CHECKOUT_SUCCESS_URL ||
      "http://localhost:5173?subscribed=true",
    cancelUrl:
      process.env.CHECKOUT_CANCEL_URL || "http://localhost:5173/pricing",
  },

  // Internal API
  internalApiKey: process.env.INTERNAL_API_KEY || "",

  // Frontend URLs
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",

  // Paywall bypass
  paywallBypassUserIds: parseCsvList(process.env.PAYWALL_BYPASS_USER_IDS),

  // Subscription Tiers
  tiers: {
    pro: {
      tokensPerMonth: 1_000_000, // 1M tokens per month
      aiMessages: 500, // Deprecated: kept for backwards compatibility
      collaborators: -1, // unlimited
      hasHistory: true,
      hasExport: true,
      canUseGPT4: true,
      models: {
        planning: "gpt-4o-mini",
        execution: "gpt-4o",
      },
    },
  },
} as const;

// Validate required environment variables
export function validateConfig() {
  const required = {
    DATABASE_URL: config.databaseUrl,
  };

  const missing = Object.entries(required)
    .filter(([_, value]) => !value)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}`,
    );
  }

  // Warn about optional but recommended variables
  if (!config.clerk.secretKey) {
    console.warn("⚠️  CLERK_SECRET_KEY not set - authentication will not work");
  }

  // Validate DodoPayments configuration - FAIL FAST on misconfiguration
  if (!config.dodopayments.apiKey) {
    console.warn(
      "⚠️  DODOPAYMENTS_API_KEY not set - DodoPayments payments will not work",
    );
  }

  // Validate webhook key format - must start with whsec_
  // Required in production, optional in development
  if (!config.dodopayments.webhookKey) {
    if (config.nodeEnv === "production") {
      throw new Error(
        "DODOPAYMENTS_WEBHOOK_KEY is required in production but not set. " +
        "Set it in your environment variables to enable webhook signature verification.",
      );
    } else {
      console.warn(
        "⚠️  DODOPAYMENTS_WEBHOOK_KEY not set - webhook signature verification disabled (development mode)",
      );
    }
  } else if (!config.dodopayments.webhookKey.startsWith("whsec_")) {
    throw new Error(
      `DODOPAYMENTS_WEBHOOK_KEY must start with "whsec_" but got: ${config.dodopayments.webhookKey.substring(0, 20)}... ` +
      "Please verify the webhook key from your DodoPayments dashboard.",
    );
  } else {
    console.log("✓ Webhook key configured (format validated)");
  }

  // Validate price ID is set
  if (!config.dodopayments.priceIds.proMonthly) {
    if (config.nodeEnv === "production") {
      throw new Error(
        "DODOPAYMENTS_PRICE_ID_PRO_MONTHLY is required in production but not set. " +
        "Set it in your environment variables to enable checkout functionality.",
      );
    } else {
      console.warn(
        "⚠️  DODOPAYMENTS_PRICE_ID_PRO_MONTHLY not set - checkout functionality disabled (development mode)",
      );
    }
  } else {
    console.log("✓ Price ID configured");
  }

  console.log(
    `✓ Payment provider: DodoPayments (${config.dodopayments.environment})`,
  );

  if (!config.internalApiKey) {
    console.warn(
      "⚠️  INTERNAL_API_KEY not set - internal service communication will not work",
    );
  }

  if (config.paywallBypassUserIds.length > 0) {
    console.log(
      `✓ Paywall bypass list loaded (${config.paywallBypassUserIds.length} IDs)`,
    );
  } else {
    console.log("ℹ️ Paywall bypass list is empty");
  }
}

export function shouldBypassPaywall(clerkUserId?: string | null): boolean {
  if (!clerkUserId) {
    return false;
  }

  return config.paywallBypassUserIds.includes(clerkUserId);
}
