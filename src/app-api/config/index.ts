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

  // Internal API
  internalApiKey: process.env.INTERNAL_API_KEY || "",

  // Frontend URLs
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  frontendUrls: parseCsvList(
    process.env.FRONTEND_URLS ||
      process.env.FRONTEND_URL ||
      "http://localhost:5173",
  ).map(normalizeOrigin), // Normalize to origin form (no trailing slash)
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

}
