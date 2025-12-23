import { Router, Request, Response } from 'express';
import { authenticateInternal } from '../middleware/auth';
import { config } from '../config';
import {
  UsageCheckRequest,
  UsageCheckResponse,
  UsageTrackRequest,
  UsageTrackResponse
} from '../types';
import * as usageService from '../services/usage.service';

const router = Router();

/**
 * POST /api/usage/check
 * Check if user has quota available before processing AI request
 * Body: { userId: string (Clerk ID), eventType: "ai_message" | "ai_token" }
 * Used by LLM service to validate quota before processing requests
 */
router.post('/check', authenticateInternal, async (req: Request, res: Response) => {
  try {
    const { userId, eventType } = req.body as UsageCheckRequest;

    // Validate request
    if (!userId) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Missing required field: userId',
      });
    }

    if (!eventType || !['ai_message', 'ai_token'].includes(eventType)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid eventType. Must be "ai_message" or "ai_token"',
      });
    }

    // Check cost quota
    const result = await usageService.checkTokenQuota(userId);
    const tierKey = result.subscription?.tier as keyof typeof config.tiers | undefined;
    if (!tierKey || !(tierKey in config.tiers)) {
      console.error('Usage check failed: invalid subscription tier', {
        tier: result.subscription?.tier ?? null,
        userId,
      });
      return res.status(500).json({
        error: 'Internal Server Error',
        message: `Invalid subscription tier: ${result.subscription?.tier ?? 'null'}`,
      });
    }
    const costLimitMilli = config.tiers[tierKey].monthlyCostLimitMilli;
    const costUsedMilli = result.quota?.aiCostUsedMilli || 0;

    const response: UsageCheckResponse = {
      allowed: result.allowed,
      quota: {
        costUsedMilli,
        costLimitMilli,
        costRemainingMilli: Math.max(0, costLimitMilli - costUsedMilli),
        period: result.quota
          ? `${result.quota.periodStart.toISOString()} to ${result.quota.periodEnd.toISOString()}`
          : 'No active period',
      },
    };

    return res.status(200).json(response);
  } catch (error) {
    console.error('Usage check error:', error);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: error instanceof Error ? error.message : 'Failed to check usage quota',
    });
  }
});

/**
 * POST /api/usage/track
 * Track token/message usage after AI request completion
 * Body: { userId (Clerk ID), eventType, quantity, inputTokens, outputTokens, metadata?, costMilli? }
 * Used by LLM service to record actual token consumption
 */
router.post('/track', authenticateInternal, async (req: Request, res: Response) => {
  try {
    const { userId, eventType, quantity, inputTokens, outputTokens, metadata, costMilli } = req.body as UsageTrackRequest;

    // Validate request
    if (!userId) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Missing required field: userId',
      });
    }

    if (!eventType || !['ai_message', 'ai_token'].includes(eventType)) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid eventType. Must be "ai_message" or "ai_token"',
      });
    }

    if (quantity === undefined || quantity < 0) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid quantity. Must be a non-negative number',
      });
    }

    if (inputTokens !== undefined && inputTokens < 0) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid inputTokens. Must be a non-negative number',
      });
    }

    if (outputTokens !== undefined && outputTokens < 0) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid outputTokens. Must be a non-negative number',
      });
    }

    if (costMilli !== undefined && costMilli < 0) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid costMilli. Must be a non-negative number',
      });
    }

    // Calculate cost if not provided but token details are available
    // Cost is in millicents (1 = $0.001)
    let finalCostMilli = costMilli;
    if (finalCostMilli === undefined && metadata?.model && inputTokens !== undefined && outputTokens !== undefined) {
      finalCostMilli = usageService.calculateTokenCost({
        model: metadata.model,
        promptTokens: inputTokens,
        completionTokens: outputTokens,
      });
    }

    // Track usage
    const result = await usageService.trackTokenUsage({
      userId,
      eventType,
      quantity,
      inputTokens,
      outputTokens,
      metadata,
      costMilli: finalCostMilli,
    });

    const response: UsageTrackResponse = {
      success: result.success,
      quotaRemaining: result.quotaRemaining,
    };

    return res.status(200).json(response);
  } catch (error) {
    console.error('Usage tracking error:', error);
    return res.status(500).json({
      error: 'Internal Server Error',
      message: error instanceof Error ? error.message : 'Failed to track usage',
    });
  }
});

export default router;
