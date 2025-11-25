import { Router, Request, Response } from "express";
import { authenticateInternal } from "../middleware/auth";
import {
  resetHealthStatus,
  getPaymentHealthStatus,
} from "../services/payment-health.service";

const router = Router();

/**
 * GET /api/admin/payment-health
 * Get current payment provider health status (admin only)
 */
router.get(
  "/payment-health",
  authenticateInternal,
  async (_req: Request, res: Response) => {
    try {
      const status = getPaymentHealthStatus();
      return res.status(200).json({
        success: true,
        health: status,
      });
    } catch (error) {
      console.error("Admin health status fetch error:", error);
      return res.status(500).json({
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "Failed to fetch health status",
      });
    }
  },
);

/**
 * POST /api/admin/payment-health/reset
 * Reset payment provider health status (admin only)
 * Use this after fixing webhook key configuration issues
 */
router.post(
  "/payment-health/reset",
  authenticateInternal,
  async (_req: Request, res: Response) => {
    try {
      resetHealthStatus();
      return res.status(200).json({
        success: true,
        message: "Payment provider health status reset successfully",
      });
    } catch (error) {
      console.error("Admin health reset error:", error);
      return res.status(500).json({
        error: "Internal Server Error",
        message: error instanceof Error ? error.message : "Failed to reset health status",
      });
    }
  },
);

export default router;







