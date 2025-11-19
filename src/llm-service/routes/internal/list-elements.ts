import { Router, Request, Response } from 'express';
import {
  ListElementsParamsSchema,
  ListElementsErrorCode,
  Viewport,
  ViewportWithTimestamp,
  UsedViewport,
} from '@embraceboard/mcp-contracts';
import { internalAuth } from '../../middleware/internal-auth';
import { sceneMirrorService, RoomNotReadyError } from '../../services/scene-mirror.service';
import { elementFilterService } from '../../services/element-filter.service';

const router = Router();

/**
 * POST /internal/bot/:roomId/list-elements
 *
 * Internal API endpoint for listing canvas elements
 * Called by mcp-server (external MCP clients only - OpenAI bot has its own path)
 *
 * Authentication: X-Internal-Token header
 * Body: ListElementsParams (filter only; viewport auto-resolved when available)
 * Returns: ListElementsResponse (elements, count, usedViewport)
 */
router.post(
  '/bot/:roomId/list-elements',
  internalAuth,
  async (req: Request, res: Response): Promise<void> => {
    const { roomId } = req.params;
    const startTime = Date.now();

    try {
      console.log('[InternalAPI] list-elements request', {
        requestId: (req as any).id,
        roomId,
        body: {
          hasFilter: !!req.body.filter,
        },
      });

      // Validate request body using Zod schema
      const params = ListElementsParamsSchema.parse(req.body);

      // Get elements from scene mirror
      const elements = sceneMirrorService.getElements(roomId);

      // Resolve viewport automatically (best-effort)
      let viewport: Viewport | undefined;
      let resolvedViewport: UsedViewport | undefined;
      const trackedViewport = sceneMirrorService.getViewport(roomId) as ViewportWithTimestamp | undefined;
      if (trackedViewport) {
        viewport = trackedViewport;
        resolvedViewport = { ...trackedViewport, sourceUserId: trackedViewport.userId };
        console.log('[InternalAPI] Using viewport from most recent viewer', {
          requestId: (req as any).id,
          roomId,
          sourceUserId: trackedViewport.userId,
        });
      }

      // Apply filtering
      const result = elementFilterService.filterElements(
        elements,
        params.filter,
        viewport
      );

      // Add sourceUserId to usedViewport if we resolved it
      if (result.usedViewport && resolvedViewport) {
        result.usedViewport = resolvedViewport;
      }

      const duration = Date.now() - startTime;

      console.log('[InternalAPI] list-elements success', {
        requestId: (req as any).id,
        roomId,
        count: result.count,
        hasUsedViewport: !!result.usedViewport,
        duration,
      });

      res.status(200).json(result);
    } catch (error: any) {
      const duration = Date.now() - startTime;

      // Handle known errors
      if (error instanceof RoomNotReadyError) {
        console.warn('[InternalAPI] Room not ready', {
          requestId: (req as any).id,
          roomId,
          error: error.message,
          duration,
        });
        res.status(404).json({
          success: false,
          code: ListElementsErrorCode.ROOM_NOT_READY,
          error: error.message,
        });
        return;
      }

      // Zod validation errors
      if (error.name === 'ZodError') {
        console.warn('[InternalAPI] Invalid parameters', {
          requestId: (req as any).id,
          roomId,
          errors: error.errors,
          duration,
        });
        res.status(422).json({
          success: false,
          code: ListElementsErrorCode.INVALID_PARAMS,
          error: 'Invalid parameters',
          details: error.errors,
        });
        return;
      }

      // Unexpected errors
      console.error('[InternalAPI] Internal error', {
        requestId: (req as any).id,
        roomId,
        error: error.message,
        stack: error.stack,
        duration,
      });
      res.status(500).json({
        success: false,
        code: ListElementsErrorCode.INTERNAL_ERROR,
        error: 'Internal server error',
      });
    }
  }
);

export default router;
