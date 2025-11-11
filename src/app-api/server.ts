import express, { Express, Request, Response } from "express";
import cors from "cors";
import { clerkMiddleware } from "@clerk/express";
import { PrismaClient } from "@prisma/client";
import { config, validateConfig } from "./config";
import { errorHandler } from "./middleware/error-handler";
import sessionRouter from "./routes/session";
import subscriptionRouter from "./routes/subscription";
import webhooksDodoPaymentsRouter from "./routes/webhooks-dodopayments";
import usageRouter from "./routes/usage";
import accountRouter from "./routes/account";
import adminRouter from "./routes/admin";
import { isPaymentProviderHealthy } from "./services/payment-health.service";

// Validate configuration
validateConfig();

// Initialize Prisma client
export const prisma = new PrismaClient();

// Initialize Express app
const app: Express = express();
const PORT = config.port;

// CORS configuration
app.use(
  cors({
    origin: config.frontendUrl,
    credentials: true,
  }),
);

// Webhooks routes (BEFORE body parsing middleware - needs raw body)
app.use("/webhooks", webhooksDodoPaymentsRouter); // DodoPayments webhooks

// Body parsing middleware
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Clerk authentication middleware (makes auth context available globally)
app.use(
  clerkMiddleware({
    publishableKey: config.clerk.publishableKey,
    secretKey: config.clerk.secretKey,
  }),
);

// Health check endpoint
app.get("/health", (_req: Request, res: Response) => {
  const paymentHealthy = isPaymentProviderHealthy();
  
  const status = paymentHealthy ? "healthy" : "degraded";
  const statusCode = paymentHealthy ? 200 : 503;
  
  res.status(statusCode).json({
    status,
    service: "app-api",
    environment: config.nodeEnv,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    paymentProvider: {
      healthy: paymentHealthy,
      configured: !!(
        config.dodopayments.apiKey &&
        config.dodopayments.webhookKey &&
        config.dodopayments.priceIds.proMonthly
      ),
    },
  });
});

// API Routes
app.use("/api/session", sessionRouter);
app.use("/api/subscription", subscriptionRouter);
app.use("/api/account", accountRouter);
app.use("/api/usage", usageRouter);
app.use("/api/admin", adminRouter);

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
// Listen on 127.0.0.1 (IPv4) instead of ::1 (IPv6) for better compatibility with tunnels
const server = app.listen(PORT, "127.0.0.1", () => {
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
