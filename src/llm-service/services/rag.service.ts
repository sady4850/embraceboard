/**
 * RAG Service - Document Ingestion, Embedding, and Search
 *
 * Handles:
 * - Document and chunk ingestion
 * - Asynchronous embedding generation via OpenAI
 * - Vector similarity search using pgvector
 */

import crypto from 'node:crypto';
import { prismaClient } from './prisma.service';
import OpenAI from 'openai';
import type {
  IngestPayload,
  IngestResponse,
  SearchResult,
  DocumentStatus,
  EmbeddingJob,
  StartEmbeddingJobResponse,
  JobStatusResponse,
  EmbeddingResponse,
} from '../types/rag';

import { trackUsage, checkQuota } from './usage-tracking.service';

// ============================================
// Configuration
// ============================================

const EMBEDDING_MODEL = process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small';
const EMBEDDING_BATCH_SIZE = parseInt(process.env.RAG_EMBEDDING_BATCH_SIZE || '20', 10);
const EMBEDDING_DIMENSIONS = 1536; // For text-embedding-3-small

// Initialize OpenAI client
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// ============================================
// Job Manager (In-Memory)
// ============================================

class JobManager {
  private jobs = new Map<string, EmbeddingJob>();

  create(documentId: string, total: number): EmbeddingJob {
    const job: EmbeddingJob = {
      id: crypto.randomUUID(),
      documentId,
      status: 'running',
      total,
      embedded: 0,
      failed: 0,
      sseClients: new Set(),
    };
    this.jobs.set(job.id, job);
    return job;
  }

  get(jobId: string): EmbeddingJob | undefined {
    return this.jobs.get(jobId);
  }

  update(jobId: string, update: Partial<EmbeddingJob>): void {
    const job = this.jobs.get(jobId);
    if (job) {
      Object.assign(job, update);
      this.broadcastStatus(job);
    }
  }

  broadcastStatus(job: EmbeddingJob): void {
    const progress = job.total > 0 ? Math.round(((job.embedded + job.failed) / job.total) * 100) : 0;
    const data = JSON.stringify({
      status: job.status,
      embedded: job.embedded,
      failed: job.failed,
      total: job.total,
      progress,
      lastError: job.lastError,
    });

    for (const client of job.sseClients) {
      try {
        client.write(`event: status\ndata: ${data}\n\n`);
      } catch (error) {
        console.error('Failed to broadcast to SSE client:', error);
        job.sseClients.delete(client);
      }
    }
  }

  delete(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (job) {
      job.status = 'cancelled';
      this.broadcastStatus(job);
      for (const client of job.sseClients) {
        try {
          client.end();
        } catch (error) {
          // Ignore errors when closing clients
        }
      }
      this.jobs.delete(jobId);
    }
  }

  getJobStatus(jobId: string): JobStatusResponse | null {
    const job = this.get(jobId);
    if (!job) return null;

    const progress = job.total > 0 ? Math.round(((job.embedded + job.failed) / job.total) * 100) : 0;
    return {
      status: job.status,
      embedded: job.embedded,
      total: job.total,
      failed: job.failed,
      progress,
      lastError: job.lastError,
    };
  }
}

export const jobManager = new JobManager();

// ============================================
// User Helper (Map Clerk ID to User.id)
// ============================================

/**
 * Ensure user record exists and return User.id for FK relationships
 */
async function ensureUserRecord(clerkUserId: string): Promise<string> {
  let user = await prismaClient.user.findUnique({
    where: { clerkUserId },
  });

  if (!user) {
    // Create user if doesn't exist (matches app-api behavior)
    user = await prismaClient.user.create({
      data: {
        clerkUserId,
        email: `${clerkUserId}@clerk.placeholder`, // Placeholder, should be updated by app-api
      },
    });
  }

  return user.id;
}

// ============================================
// Ingest Service
// ============================================

/**
 * Ingest document and chunks into the database
 * Returns documentId and whether it's newly created
 */
export async function ingest(clerkUserId: string, payload: IngestPayload): Promise<IngestResponse> {
  const userId = await ensureUserRecord(clerkUserId);

  // Check if document already exists (unique constraint on userId + source)
  const existing = await prismaClient.ragDocument.findUnique({
    where: {
      userId_source: {
        userId,
        source: payload.source,
      },
    },
  });

  if (existing) {
    return {
      document_id: existing.id,
      is_new: false,
      documentId: existing.id,
      isNew: false,
    };
  }

  // Create document with chunks
  const document = await prismaClient.ragDocument.create({
    data: {
      userId,
      source: payload.source,
      kind: payload.kind,
      title: payload.title,
      status: 'PENDING',
      chunkCount: payload.chunks.length,
      chunks: {
        create: payload.chunks.map((chunk) => ({
          content: chunk.text,  // Map 'text' to 'content'
          chunkIndex: chunk.chunk_index,
          page: chunk.page,
          metadata: chunk.metadata,
        })),
      },
    },
  });

  return {
    document_id: document.id,
    is_new: true,
    documentId: document.id,
    isNew: true,
  };
}

// ============================================
// Embedding Service
// ============================================

/**
 * Generate embeddings for a batch of texts
 */
async function generateEmbeddings(texts: string[]): Promise<{ embeddings: number[][]; usage?: { prompt_tokens: number; total_tokens: number } }> {
  const response = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: texts,
    dimensions: EMBEDDING_DIMENSIONS,
  });

  // Sort by index to ensure correct order
  const sorted = response.data.sort((a, b) => a.index - b.index);
  return {
    embeddings: sorted.map((item) => item.embedding),
    usage: response.usage,
  };
}

/**
 * Start embedding job for document
 * Processes chunks with null embeddings in batches
 */
export async function startEmbeddingJob(
  documentId: string,
  clerkUserId: string
): Promise<StartEmbeddingJobResponse> {
  // Verify document ownership
  const userId = await ensureUserRecord(clerkUserId);
  const document = await prismaClient.ragDocument.findFirst({
    where: {
      id: documentId,
      userId,
    },
  });

  if (!document) {
    throw new Error('Document not found or access denied');
  }

  // Find chunks with null embeddings (use raw SQL since embedding is Unsupported type)
  const chunksToEmbed: Array<{ id: string; content: string }> = await prismaClient.$queryRaw`
    SELECT id, content
    FROM "RagChunk"
    WHERE "documentId" = ${documentId}
      AND embedding IS NULL
  `;

  if (chunksToEmbed.length === 0) {
    return {
      success: true,
      jobId: null,
      total: 0,
      batchSize: EMBEDDING_BATCH_SIZE,
    };
  }

  // Create job
  const job = jobManager.create(documentId, chunksToEmbed.length);

  // Update document status
  await prismaClient.ragDocument.update({
    where: { id: documentId },
    data: { status: 'PROCESSING' },
  });

  // Start async embedding process
  processEmbeddings(job, chunksToEmbed, clerkUserId).catch((error) => {
    console.error('Embedding process failed:', error);
    jobManager.update(job.id, {
      status: 'error',
      lastError: error.message,
    });
  });

  return {
    success: true,
    jobId: job.id,
    total: chunksToEmbed.length,
    batchSize: EMBEDDING_BATCH_SIZE,
  };
}

/**
 * Process embeddings in batches
 */
async function processEmbeddings(
  job: EmbeddingJob,
  chunks: Array<{ id: string; content: string }>,
  userId: string
): Promise<void> {
  const batches = [];
  for (let i = 0; i < chunks.length; i += EMBEDDING_BATCH_SIZE) {
    batches.push(chunks.slice(i, i + EMBEDDING_BATCH_SIZE));
  }

  for (const batch of batches) {
    try {
      // Check if job was cancelled
      const currentJob = jobManager.get(job.id);
      if (!currentJob || currentJob.status === 'cancelled') {
        break;
      }

      // Check quota before processing batch
      try {
        await checkQuota(userId);
      } catch (error: any) {
        if (error.message === 'Quota exceeded') {
          // Fail the job if quota exceeded
          throw new Error('Monthly AI token quota exceeded. Cannot embed document.');
        }
        // Log other errors but proceed (fail-open)
        console.warn('Quota check failed during embedding:', error);
      }

      // Generate embeddings for batch
      const texts = batch.map((c) => c.content);
      const { embeddings, usage } = await generateEmbeddings(texts);

      // Track usage
      if (usage) {
        trackUsage({
          userId,
          model: EMBEDDING_MODEL,
          usage: {
            input_tokens: usage.prompt_tokens,
            output_tokens: 0, // Embeddings have no output tokens
            total_tokens: usage.total_tokens,
          },
          metadata: {
            phase: 'execution', // Using 'execution' for background jobs
            // @ts-ignore
            jobId: job.id,
            documentId: job.documentId,
          },
        }).catch(err => console.error('Failed to track embedding usage:', err));
      }

      // Update chunks with embeddings in database (use raw SQL for vector type)
      for (let idx = 0; idx < batch.length; idx++) {
        const embeddingVector = `[${embeddings[idx].join(',')}]`;
        await prismaClient.$executeRaw`
          UPDATE "RagChunk"
          SET embedding = ${embeddingVector}::vector
          WHERE id = ${batch[idx].id}
        `;
      }

      // Update job progress
      jobManager.update(job.id, {
        embedded: (currentJob.embedded || 0) + batch.length,
      });
    } catch (error: any) {
      console.error('Batch embedding failed:', error);
      jobManager.update(job.id, {
        failed: (job.failed || 0) + batch.length,
        lastError: error.message,
      });
    }
  }

  // Mark job as complete
  const finalJob = jobManager.get(job.id);
  if (finalJob && finalJob.status === 'running') {
    jobManager.update(job.id, { status: 'done' });

    // Update document status
    await prismaClient.ragDocument.update({
      where: { id: job.documentId },
      data: { status: 'COMPLETED' },
    });
  }
}

// ============================================
// Search Service
// ============================================

/**
 * Search documents using vector similarity
 * CRITICAL: Always filters by userId to prevent cross-user access
 */
export async function search(
  clerkUserId: string,
  query: string,
  limit: number = 5
): Promise<SearchResult> {
  const userId = await ensureUserRecord(clerkUserId);

  // Generate embedding for query
  const { embeddings: queryEmbedding, usage } = await generateEmbeddings([query]);
  const embeddingVector = `[${queryEmbedding[0].join(',')}]`;

  // Track usage for query embedding
  if (usage) {
    trackUsage({
      userId: clerkUserId, // Search takes clerkUserId
      model: EMBEDDING_MODEL,
      usage: {
        input_tokens: usage.prompt_tokens,
        output_tokens: 0,
        total_tokens: usage.total_tokens,
      },
      metadata: {
        phase: 'execution',
        // @ts-ignore
        operation: 'search_query',
      },
    }).catch(err => console.error('Failed to track search usage:', err));
  }

  // Perform vector similarity search with user filtering
  // NOTE: Using raw query because Prisma doesn't support vector operations natively
  const results: any[] = await prismaClient.$queryRaw`
    SELECT
      c.id as "chunkId",
      c."documentId",
      c.content,
      c.page,
      d.title as "documentTitle",
      1 - (c.embedding <=> ${embeddingVector}::vector) as similarity
    FROM "RagChunk" c
    JOIN "RagDocument" d ON c."documentId" = d.id
    WHERE d."userId" = ${userId}
      AND c.embedding IS NOT NULL
    ORDER BY c.embedding <=> ${embeddingVector}::vector
    LIMIT ${limit}
  `;

  return {
    chunks: results.map((row) => ({
      chunkId: row.chunkId,
      documentId: row.documentId,
      documentTitle: row.documentTitle,
      content: row.content,
      page: row.page,
      similarity: parseFloat(row.similarity),
    })),
    totalFound: results.length,
  };
}

// ============================================
// Document Status
// ============================================

/**
 * Get document status including embedding progress
 */
export async function getDocumentStatus(
  documentId: string,
  clerkUserId: string
): Promise<DocumentStatus> {
  const userId = await ensureUserRecord(clerkUserId);

  const document = await prismaClient.ragDocument.findFirst({
    where: {
      id: documentId,
      userId,
    },
    include: {
      _count: {
        select: {
          chunks: true,
        },
      },
    },
  });

  if (!document) {
    throw new Error('Document not found or access denied');
  }

  // Count embedded chunks (use raw SQL since embedding is Unsupported type)
  const result: Array<{ count: bigint }> = await prismaClient.$queryRaw`
    SELECT COUNT(*)::bigint as count
    FROM "RagChunk"
    WHERE "documentId" = ${documentId}
      AND embedding IS NOT NULL
  `;
  const embeddedCount = Number(result[0]?.count || 0);

  const totalChunks = document._count.chunks;
  const pendingChunks = totalChunks - embeddedCount;
  const progress = totalChunks > 0 ? Math.round((embeddedCount / totalChunks) * 100) : 0;

  return {
    title: document.title,
    chunks: totalChunks,
    embedded: embeddedCount,
    embeddingPending: pendingChunks,
    progress,
    isComplete: pendingChunks === 0,
  };
}

// ============================================
// Job Management Exports
// ============================================
// jobManager is already exported above
