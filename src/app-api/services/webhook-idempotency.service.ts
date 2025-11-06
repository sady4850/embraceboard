import { prisma } from '../server';
import { Prisma } from '@prisma/client';

export interface WebhookEventData {
  webhookId: string;
  eventType: string;
  payload: any;
}

/**
 * Check if webhook has already been processed
 * Returns the existing event if duplicate, null if new
 */
export async function checkWebhookDuplicate(
  webhookId: string
): Promise<boolean> {
  const existing = await prisma.webhookEvent.findUnique({
    where: { webhookId },
  });
  
  return existing !== null;
}

/**
 * Start processing a webhook event
 * Creates a WebhookEvent record with status='processing'
 * 
 * Returns:
 * - true: Successfully started processing (unique webhook)
 * - false: Duplicate webhook (already being processed or completed)
 */
export async function startWebhookProcessing(
  data: WebhookEventData
): Promise<{ success: boolean; eventId?: string }> {
  try {
    const event = await prisma.webhookEvent.create({
      data: {
        webhookId: data.webhookId,
        eventType: data.eventType,
        provider: 'dodopayments',
        status: 'processing',
        payload: data.payload,
        receivedAt: new Date(),
      },
    });
    
    return { success: true, eventId: event.id };
  } catch (error) {
    // Unique constraint violation = duplicate webhook
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        console.log(`✓ Duplicate webhook detected: ${data.webhookId}`);
        return { success: false };
      }
    }
    
    // Other error - rethrow
    throw error;
  }
}

/**
 * Mark webhook processing as completed
 */
export async function completeWebhookProcessing(
  eventId: string,
  processingStartTime: Date
): Promise<void> {
  const processingMs = Date.now() - processingStartTime.getTime();
  
  await prisma.webhookEvent.update({
    where: { id: eventId },
    data: {
      status: 'processed',
      processedAt: new Date(),
      processingMs,
    },
  });
  
  console.log(`✅ Webhook ${eventId} processed in ${processingMs}ms`);
}

/**
 * Mark webhook processing as failed
 */
export async function failWebhookProcessing(
  eventId: string,
  error: Error,
  retryCount: number = 0
): Promise<void> {
  await prisma.webhookEvent.update({
    where: { id: eventId },
    data: {
      status: 'failed',
      errorMessage: error.message,
      retryCount,
      processedAt: new Date(),
    },
  });
  
  console.error(`❌ Webhook ${eventId} failed:`, error.message);
}

/**
 * Cleanup old webhook events (run daily via cron)
 * Keep records for 30 days for debugging
 */
export async function cleanupOldWebhookEvents(): Promise<number> {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  
  const result = await prisma.webhookEvent.deleteMany({
    where: {
      receivedAt: {
        lt: thirtyDaysAgo,
      },
      status: 'processed',
    },
  });
  
  console.log(`🧹 Cleaned up ${result.count} old webhook events`);
  return result.count;
}

