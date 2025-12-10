/**
 * RAG (Retrieval-Augmented Generation) Type Definitions
 */

import type { Response } from 'express';

// ============================================
// Request/Response Types
// ============================================

/**
 * Chunk data in ingest payload (frontend format with snake_case)
 */
export interface IngestChunk {
  chunk_index: number;
  page: number;
  text: string;  // Maps to 'content' in database
  metadata: Record<string, any>;
}

/**
 * Request payload for ingest endpoint (matches frontend buildIngestPayload)
 */
export interface IngestPayload {
  title: string;
  source: string;  // e.g., "pdf:abc123"
  kind: string;    // e.g., "pdf"
  chunks: IngestChunk[];
}

/**
 * Response from ingest endpoint
 */
export interface IngestResponse {
  // Primary fields (snake_case) for frontend compatibility
  document_id: string;
  is_new: boolean;
  // Legacy/camelCase mirrors to avoid breaking older callers
  documentId?: string;
  isNew?: boolean;
}

/**
 * Search result chunk structure
 */
export interface SearchResultChunk {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  content: string;
  page: number | null;
  similarity: number;
}

/**
 * Search result structure
 */
export interface SearchResult {
  chunks: SearchResultChunk[];
  totalFound: number;
}

/**
 * Document status response
 */
export interface DocumentStatus {
  title: string;
  chunks: number;           // Total chunk count
  embedded: number;         // Chunks with embeddings
  embeddingPending: number; // Chunks without embeddings
  progress: number;         // Percentage (0-100)
  isComplete: boolean;      // All chunks embedded
}

// ============================================
// Job Management Types
// ============================================

/**
 * Embedding job status
 */
export type EmbeddingJobStatus = 'running' | 'done' | 'error' | 'cancelled';

/**
 * Embedding job for SSE tracking
 */
export interface EmbeddingJob {
  id: string;
  documentId: string;
  status: EmbeddingJobStatus;
  total: number;
  embedded: number;
  failed: number;
  lastError?: string;
  sseClients: Set<Response>;  // For SSE streaming
}

/**
 * Job status response
 */
export interface JobStatusResponse {
  status: EmbeddingJobStatus;
  embedded: number;
  total: number;
  failed: number;
  progress: number;
  lastError?: string;
}

/**
 * Start embedding job response
 */
export interface StartEmbeddingJobResponse {
  success: boolean;
  jobId: string | null;  // null if no work needed
  total: number;
  batchSize: number;
  accessToken?: string;  // JWT for SSE authentication
}

// ============================================
// Internal Service Types
// ============================================

/**
 * OpenAI embedding response
 */
export interface EmbeddingResponse {
  object: string;
  data: Array<{
    object: string;
    embedding: number[];
    index: number;
  }>;
  model: string;
  usage: {
    prompt_tokens: number;
    total_tokens: number;
  };
}

/**
 * Chunk with embedding for batch processing
 */
export interface ChunkWithEmbedding {
  id: string;
  content: string;
  embedding: number[];
}

// ============================================
// Error Response
// ============================================

/**
 * Standard error response format
 */
export interface RagErrorResponse {
  success: false;
  code: string;  // e.g., 'DOCUMENT_NOT_FOUND', 'EMBEDDING_FAILED'
  error: string;
  requestId?: string;
}
