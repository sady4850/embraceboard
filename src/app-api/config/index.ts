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

// Normalize URL to origin form (protocol://host:port, no trailing slash or path)
export const normalizeOrigin = (url: string): string => {
  try {
    const parsed = new URL(url);
    return parsed.origin; // Returns protocol://host:port
  } catch {
    // If invalid URL, return as-is
    return url;
  }
};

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
  frontendUrls: parseCsvList(
    process.env.FRONTEND_URLS ||
      process.env.FRONTEND_URL ||
      "http://localhost:5173",
  ).map(normalizeOrigin), // Normalize to origin form (no trailing slash)

  // Paywall bypass
  paywallBypassUserIds: parseCsvList(process.env.PAYWALL_BYPASS_USER_IDS),

  // Subscription Tiers
  tiers: {
    pro: {
      monthlyCostLimitMilli: 20_000, // $20.00 limit (in tenths of cents: 1 = $0.001)
      collaborators: -1, // unlimited
      hasHistory: true,
      hasExport: true,
      models: {
        planning: "gpt-4o-mini",
        execution: "gpt-5.1",
      },
    },
  },

  // Model Pricing (per 1M tokens, in dollars)
  modelPricing: {
    'gpt-4o-mini': {
      inputCostPer1M: 0.15,
      outputCostPer1M: 0.60,
    },
    'gpt-5.1': {
      inputCostPer1M: 1.25,
      outputCostPer1M: 10.00,
    },
    'text-embedding-3-small': {
      inputCostPer1M: 0.02,
      outputCostPer1M: 0.00,
    },
    'text-embedding-3-large': {
      inputCostPer1M: 0.13,
      outputCostPer1M: 0.00,
    },
    // Default fallback (use gpt-5.1 pricing)
    default: {
      inputCostPer1M: 1.25,
      outputCostPer1M: 10.00,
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

  // Production: Require CLERK_SECRET_KEY
  if (config.nodeEnv === "production") {
    if (!config.clerk.secretKey) {
      throw new Error(
        "CLERK_SECRET_KEY is required in production but not set. " +
          "Set it in your environment variables to enable authentication.",
      );
    }
  } else if (!config.clerk.secretKey) {
    console.warn("⚠️  CLERK_SECRET_KEY not set - authentication will not work");
  }

  // Validate DodoPayments configuration - FAIL FAST on misconfiguration
  if (config.nodeEnv === "production") {
    if (!config.dodopayments.apiKey) {
      throw new Error(
        "DODOPAYMENTS_API_KEY is required in production but not set. " +
          "Set it in your environment variables to enable payment processing.",
      );
    }
  } else if (!config.dodopayments.apiKey) {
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

  // Production: Require INTERNAL_API_KEY
  if (config.nodeEnv === "production") {
    if (!config.internalApiKey) {
      throw new Error(
        "INTERNAL_API_KEY is required in production but not set. " +
          "Set it in your environment variables to enable internal service communication.",
      );
    }
  } else if (!config.internalApiKey) {
    console.warn(
      "⚠️  INTERNAL_API_KEY not set - internal service communication will not work",
    );
  }

  // Production: Require FRONTEND_URL to be HTTPS and not wildcard
  if (config.nodeEnv === "production") {
    const url = config.frontendUrl;
    const isHttps = /^https:\/\//i.test(url);
    if (!isHttps || url === "*") {
      throw new Error(
        "FRONTEND_URL must be a specific HTTPS origin in production. " +
          `Got: ${url}. Set it to a proper HTTPS URL (e.g., https://yourdomain.com).`,
      );
    }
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
