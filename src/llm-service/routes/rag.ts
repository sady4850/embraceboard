/**
 * RAG (Retrieval-Augmented Generation) Routes
 *
 * Endpoints:
 * - POST /v1/rag/ingest - Ingest document chunks
 * - POST /v1/rag/embed-missing - Start embedding job for document
 * - GET /v1/rag/embed-status/:jobId - Get embedding job status
 * - GET /v1/rag/embed-events/:jobId - SSE stream for job progress (separate router)
 * - DELETE /v1/rag/embed-jobs/:jobId - Cancel embedding job
 * - GET /v1/rag/doc/:id/status - Get document embedding status
 * - POST /v1/rag/search - Search documents by query
 */

import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { requireEmbedToken } from '../middleware/rag-stream-auth';
import * as ragService from '../services/rag.service';
import { jobManager } from '../services/rag.service';
import type {
  IngestPayload,
  StartEmbeddingJobResponse,
} from '../types/rag';

// Main authenticated router (mounted under /v1/rag with Clerk auth)
const ragRouter = Router();

// Separate router for SSE endpoint (custom token auth)
const ragStreamRouter = Router();

// ============================================
// POST /v1/rag/ingest
// ============================================

ragRouter.post('/ingest', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const requestId = (req as any).id;

  try {
    const payload: IngestPayload = req.body;

    // Validate payload
    if (!payload.title || !payload.source || !payload.kind || !Array.isArray(payload.chunks)) {
      return res.status(400).json({
        success: false,
        code: 'BAD_REQUEST',
        error: 'Invalid ingest payload',
        requestId,
      });
    }

    const result = await ragService.ingest(userId, payload);

    return res.json({
      success: true,
      document_id: result.document_id,
      is_new: result.is_new,
      // Backward compatibility fields
      documentId: result.documentId ?? result.document_id,
      isNew: result.isNew ?? result.is_new,
      requestId,
    });
  } catch (error: any) {
    console.error('Ingest error:', error);
    return res.status(500).json({
      success: false,
      code: 'INGEST_ERROR',
      error: error.message || 'Failed to ingest document',
      requestId,
    });
  }
});

// ============================================
// POST /v1/rag/embed-missing
// ============================================

ragRouter.post('/embed-missing', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const requestId = (req as any).id;

  try {
    const { documentId } = req.body;

    if (!documentId) {
      return res.status(400).json({
        success: false,
        code: 'BAD_REQUEST',
        error: 'documentId required',
        requestId,
      });
    }

    const result = await ragService.startEmbeddingJob(documentId, userId);

    // Generate SSE access token if job was created
    let accessToken: string | undefined;
    if (result.jobId) {
      const secret = process.env.STREAM_TOKEN_SECRET;
      if (!secret) {
        return res.status(500).json({
          success: false,
          code: 'INTERNAL_ERROR',
          error: 'STREAM_TOKEN_SECRET not configured',
          requestId,
        });
      }

      accessToken = jwt.sign(
        {
          jobId: result.jobId,
          userId,
          type: 'embed_access',
          aud: 'llm-sse',
          iat: Math.floor(Date.now() / 1000),
        },
        secret,
        { expiresIn: '30m' }  // Longer than chat streams since embedding can take time
      );
    }

    const response: StartEmbeddingJobResponse = {
      ...result,
      accessToken,
    };

    return res.json(response);
  } catch (error: any) {
    console.error('Embed-missing error:', error);
    return res.status(500).json({
      success: false,
      code: 'EMBEDDING_ERROR',
      error: error.message || 'Failed to start embedding job',
      requestId,
    });
  }
});

// ============================================
// GET /v1/rag/embed-status/:jobId
// ============================================

ragRouter.get('/embed-status/:jobId', async (req: Request, res: Response) => {
  const requestId = (req as any).id;
  const { jobId } = req.params;

  try {
    const status = jobManager.getJobStatus(jobId);

    if (!status) {
      return res.status(404).json({
        success: false,
        code: 'JOB_NOT_FOUND',
        error: 'Job not found',
        requestId,
      });
    }

    return res.json({
      success: true,
      job: status,
      requestId,
    });
  } catch (error: any) {
    console.error('Job status error:', error);
    return res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: error.message || 'Failed to get job status',
      requestId,
    });
  }
});

// ============================================
// DELETE /v1/rag/embed-jobs/:jobId
// ============================================

ragRouter.delete('/embed-jobs/:jobId', async (req: Request, res: Response) => {
  const requestId = (req as any).id;
  const { jobId } = req.params;

  try {
    jobManager.delete(jobId);

    return res.json({
      success: true,
      requestId,
    });
  } catch (error: any) {
    console.error('Job delete error:', error);
    return res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: error.message || 'Failed to cancel job',
      requestId,
    });
  }
});

// ============================================
// GET /v1/rag/doc/:id/status
// ============================================

ragRouter.get('/doc/:id/status', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const requestId = (req as any).id;
  const { id: documentId } = req.params;

  try {
    const status = await ragService.getDocumentStatus(documentId, userId);

    return res.json({
      success: true,
      ...status,
      requestId,
    });
  } catch (error: any) {
    console.error('Document status error:', error);
    const statusCode = error.message.includes('not found') ? 404 : 500;
    return res.status(statusCode).json({
      success: false,
      code: statusCode === 404 ? 'DOCUMENT_NOT_FOUND' : 'INTERNAL_ERROR',
      error: error.message || 'Failed to get document status',
      requestId,
    });
  }
});

// ============================================
// POST /v1/rag/search
// ============================================

ragRouter.post('/search', async (req: Request, res: Response) => {
  const userId = (req as any).userId as string;
  const requestId = (req as any).id;

  try {
    const { query, limit } = req.body;

    if (!query) {
      return res.status(400).json({
        success: false,
        code: 'BAD_REQUEST',
        error: 'query required',
        requestId,
      });
    }

    const result = await ragService.search(userId, query, limit);

    return res.json({
      success: true,
      ...result,
      requestId,
    });
  } catch (error: any) {
    console.error('Search error:', error);
    return res.status(500).json({
      success: false,
      code: 'SEARCH_ERROR',
      error: error.message || 'Failed to search documents',
      requestId,
    });
  }
});

// ============================================
// SSE Endpoint: GET /v1/rag/embed-events/:jobId
// (Mounted separately with custom auth)
// ============================================

ragStreamRouter.get('/:jobId', requireEmbedToken, async (req: Request, res: Response) => {
  const { jobId } = req.params;
  const userId = (req as any).userId as string;

  // Get job
  const job = jobManager.get(jobId);
  if (!job) {
    return res.status(404).json({
      success: false,
      code: 'JOB_NOT_FOUND',
      error: 'Job not found',
    });
  }

  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // Register client for updates
  job.sseClients.add(res);

  // Send initial status
  jobManager.broadcastStatus(job);

  // Heartbeat to keep connection alive
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch (error) {
      clearInterval(heartbeat);
    }
  }, 15000);

  // Cleanup on disconnect
  req.on('close', () => {
    clearInterval(heartbeat);
    job.sseClients.delete(res);
    if (!res.writableEnded) {
      res.end();
    }
  });
});

// ============================================
// Exports
// ============================================

export { ragRouter, ragStreamRouter };
export default ragRouter;
