import express, { Express, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { clerkMiddleware } from "@clerk/express";
import { PrismaClient } from "@prisma/client";
import { config, validateConfig, normalizeOrigin } from "./config";
import { errorHandler } from "./middleware/error-handler";
import sessionRouter from "./routes/session";
import accountRouter from "./routes/account";

// Validate configuration
validateConfig();

// Initialize Prisma client
export const prisma = new PrismaClient();

// Initialize Express app
const app: Express = express();
const PORT = config.port;

// Trust proxy - required when behind reverse proxy/load balancer
app.set("trust proxy", 1);

// Disable x-powered-by header
app.disable("x-powered-by");

// Security headers via Helmet
app.use(
  helmet({
    contentSecurityPolicy: false, // CSP not needed for API-only service
  }),
);

// HSTS (Strict Transport Security) - Production only
if (config.nodeEnv === "production") {
  app.use(
    helmet.hsts({
      maxAge: 15552000, // 180 days in seconds
      includeSubDomains: true,
      preload: true,
    }),
  );
}

// CORS configuration with strict origin validation
const allowedOrigins = config.frontendUrls;
app.use(
  cors({
    origin(origin, callback) {
      // Allow requests with no origin (e.g., mobile apps, curl, server-to-server)
      if (!origin) {
        return callback(null, true);
      }

      // Normalize incoming origin to avoid scheme/port/trailing-slash mismatches
      const requestOrigin = normalizeOrigin(origin);

      // Check if normalized origin is in allowlist
      if (allowedOrigins.includes(requestOrigin)) {
        return callback(null, true);
      }

      // Reject all other origins
      return callback(new Error("CORS: origin not allowed"));
    },
    // Enable credentials so browsers sending credentials: 'include' pass CORS checks
    // Safe due to strict origin allow-list
    credentials: true,
    methods: ["GET", "POST", "DELETE", "PUT", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600, // 10 minutes preflight cache
  }),
);

// Rate limiting configuration
// Note: Trust proxy must be set for accurate IP detection behind load balancers (already set above)

// Global API rate limiter - 100 requests per 15 minutes per IP
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requests per window
  standardHeaders: true, // Return rate limit info in RateLimit-* headers
  legacyHeaders: false, // Disable X-RateLimit-* headers
  message: "Too many requests from this IP, please try again later.",
});

// Body parsing middleware - reduced limits to prevent DoS
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Clerk authentication middleware (makes auth context available globally)
app.use(
  clerkMiddleware({
    publishableKey: config.clerk.publishableKey,
    secretKey: config.clerk.secretKey,
  }),
);

// Health check endpoint - minimal public info
app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({
    status: "ok",
    service: "app-api",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// Apply rate limiters to API routes
app.use("/api/", apiLimiter); // Global API rate limiter

// API Routes
app.use("/api/session", sessionRouter);
app.use("/api/account", accountRouter);

// 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: "Not Found",
    message: `Cannot ${req.method} ${req.path}`,
  });
});

// Global error handler
app.use(errorHandler);

// Start server
// Bind to all interfaces so container platforms (e.g., Railway) can route traffic in
const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 App API server running on port ${PORT}`);
  console.log(`📍 Environment: ${process.env.NODE_ENV || "development"}`);
  console.log(`🔗 Health check: http://localhost:${PORT}/health`);
});

// Graceful shutdown
const gracefulShutdown = async () => {
  console.log("\n🛑 Shutting down gracefully...");

  server.close(() => {
    console.log("✅ HTTP server closed");
  });

  await prisma.$disconnect();
  console.log("✅ Database connection closed");

  process.exit(0);
};

process.on("SIGTERM", gracefulShutdown);
process.on("SIGINT", gracefulShutdown);

export default app;
