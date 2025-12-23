/**
 * Usage Tracking Service
 * 
 * HTTP client to track token usage with app-api
 * Fire-and-forget: errors are logged but don't block requests
 */

interface TrackUsageParams {
  userId: string; // Clerk user ID
  model: string; // e.g., "gpt-5.1", "gpt-4o-mini"
  usage: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
  };
  metadata?: {
    sessionId?: string;
    roomId?: string;
    phase?: 'planning' | 'execution';
    responseId?: string;
    streamId?: string;
    operation?: string;
    jobId?: string;
    documentId?: string;
    [key: string]: unknown;
  };
}

/**
 * Track token usage (fire-and-forget)
 * Errors are logged but don't throw
 */
export async function trackUsage(params: TrackUsageParams): Promise<void> {
  const { userId, model, usage, metadata } = params;

  const appApiUrl = process.env.APP_API_URL || 'http://localhost:8787';
  const internalApiKey = process.env.INTERNAL_API_KEY;

  // Skip tracking if not configured
  if (!internalApiKey) {
    console.warn('[UsageTracking] INTERNAL_API_KEY not set - skipping usage tracking');
    return;
  }

  // Extract token counts
  const inputTokens = usage.input_tokens || 0;
  const outputTokens = usage.output_tokens || 0;
  const totalTokens = usage.total_tokens || (inputTokens + outputTokens);

  // Only track if we have valid token counts
  if (totalTokens === 0 || (!inputTokens && !outputTokens)) {
    console.warn('[UsageTracking] Skipping tracking - no valid token counts', { userId, model });
    return;
  }

  try {
    const response = await fetch(`${appApiUrl}/api/usage/track`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${internalApiKey}`,
      },
      body: JSON.stringify({
        userId,
        eventType: 'ai_token',
        quantity: totalTokens,
        inputTokens,
        outputTokens,
        metadata: {
          model,
          ...metadata,
        },
      }),
      // Timeout after 2 seconds to avoid hanging
      signal: AbortSignal.timeout(2000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unknown error');
      throw new Error(`Usage tracking failed: ${response.status} ${errorText}`);
    }

    console.log(`[UsageTracking] Tracked ${totalTokens} tokens (${inputTokens} input + ${outputTokens} output) for user ${userId} using ${model}`);
  } catch (error) {
    // Log but don't throw - tracking failures shouldn't block requests
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error('[UsageTracking] Failed to track usage:', errorMessage, {
      userId,
      model,
      inputTokens,
      outputTokens,
    });
  }
}

/**
 * Check if user has quota available (blocks request if not)
 * @throws Error if quota exceeded or check fails
 */
export async function checkQuota(userId: string): Promise<void> {
  const appApiUrl = process.env.APP_API_URL || 'http://localhost:8787';
  const internalApiKey = process.env.INTERNAL_API_KEY;

  if (!internalApiKey) {
    console.warn('[UsageTracking] INTERNAL_API_KEY not set - skipping quota check');
    return;
  }

  try {
    const response = await fetch(`${appApiUrl}/api/usage/check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${internalApiKey}`,
      },
      body: JSON.stringify({
        userId,
        eventType: 'ai_token',
      }),
      signal: AbortSignal.timeout(2000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unknown error');
      throw new Error(`Usage check failed: ${response.status} ${errorText}`);
    }

    const data = await response.json() as { allowed: boolean };
    if (!data.allowed) {
      throw new Error('Quota exceeded');
    }
  } catch (error: any) {
    // If quota exceeded, throw specific error to be handled by caller
    if (error.message === 'Quota exceeded') {
      throw error;
    }

    // For other errors (network, timeout), log warning but allow request to proceed
    // (fail-open policy to prevent downtime due to usage service issues)
    console.warn('[UsageTracking] Quota check failed (fail-open):', error.message);
  }
}
