import { config } from "../config";

/**
 * Payment Provider Health Status
 * Tracks whether the payment provider is healthy based on recent failures
 */
interface PaymentHealthStatus {
  isHealthy: boolean;
  consecutiveFailures: number;
  lastFailureAt: Date | null;
  markedUnhealthyAt: Date | null;
}

// In-memory health status (could be moved to Redis in production)
let healthStatus: PaymentHealthStatus = {
  isHealthy: true,
  consecutiveFailures: 0,
  lastFailureAt: null,
  markedUnhealthyAt: null,
};

// Circuit breaker thresholds
const FAILURE_THRESHOLD = 3; // Mark unhealthy after 3 failures
const FAILURE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Check if payment provider is healthy
 * Returns true if:
 * - Configuration is valid
 * - No recent consecutive failures exceed threshold
 */
export function isPaymentProviderHealthy(): boolean {
  // First check configuration
  if (
    !config.dodopayments.apiKey ||
    !config.dodopayments.webhookKey ||
    !config.dodopayments.priceIds.proMonthly
  ) {
    return false;
  }

  // Check webhook key format
  if (!config.dodopayments.webhookKey.startsWith("whsec_")) {
    return false;
  }

  // Check circuit breaker status
  return healthStatus.isHealthy;
}

/**
 * Record a signature verification failure
 * Marks provider as unhealthy if threshold is exceeded
 */
export function recordSignatureFailure(): void {
  const now = new Date();
  healthStatus.consecutiveFailures += 1;
  healthStatus.lastFailureAt = now;

  // Check if we should mark as unhealthy
  if (healthStatus.consecutiveFailures >= FAILURE_THRESHOLD) {
    if (!healthStatus.markedUnhealthyAt) {
      healthStatus.markedUnhealthyAt = now;
      healthStatus.isHealthy = false;

      // Emit structured log for monitoring/alerting
      console.error("🚨 PAYMENT_PROVIDER_MARKED_UNHEALTHY", {
        reason: "signature_verification_failures",
        consecutiveFailures: healthStatus.consecutiveFailures,
        threshold: FAILURE_THRESHOLD,
        windowMinutes: FAILURE_WINDOW_MS / 60000,
        timestamp: now.toISOString(),
        // Include Sentry-compatible error context
        error: {
          message: "Payment provider marked unhealthy due to consecutive signature verification failures",
          tags: {
            component: "payment-health",
            severity: "critical",
          },
        },
      });
    }
  }
}

/**
 * Record a successful signature verification
 * Resets failure count if within window, or clears unhealthy status
 */
export function recordSignatureSuccess(): void {
  const now = new Date();

  // If we're unhealthy, check if enough time has passed
  if (!healthStatus.isHealthy && healthStatus.markedUnhealthyAt) {
    const timeSinceUnhealthy = now.getTime() - healthStatus.markedUnhealthyAt.getTime();
    // After 10 minutes of being unhealthy, allow recovery on first success
    if (timeSinceUnhealthy > 10 * 60 * 1000) {
      resetHealthStatus();
      console.log("✅ Payment provider health status reset after recovery period");
      return;
    }
  }

  // Reset failure count if last failure was outside the window
  if (healthStatus.lastFailureAt) {
    const timeSinceLastFailure = now.getTime() - healthStatus.lastFailureAt.getTime();
    if (timeSinceLastFailure > FAILURE_WINDOW_MS) {
      healthStatus.consecutiveFailures = 0;
      healthStatus.lastFailureAt = null;
    } else {
      // Decrement failure count on success (but don't reset completely)
      healthStatus.consecutiveFailures = Math.max(0, healthStatus.consecutiveFailures - 1);
    }
  }
}

/**
 * Reset health status (for manual recovery/admin use)
 */
export function resetHealthStatus(): void {
  healthStatus = {
    isHealthy: true,
    consecutiveFailures: 0,
    lastFailureAt: null,
    markedUnhealthyAt: null,
  };
  console.log("✅ Payment provider health status manually reset");
}

/**
 * Get current health status (for monitoring/admin endpoints)
 */
export function getPaymentHealthStatus(): PaymentHealthStatus {
  return { ...healthStatus };
}




