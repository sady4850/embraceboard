import { Router, Request, Response } from 'express';
import { internalAuth } from '../../middleware/internal-auth';
import {
  sceneMirrorService,
  RoomNotReadyError,
  SnapshotNotFoundError,
  SnapshotStaleError,
  SnapshotKind,
} from '../../services/scene-mirror.service';

const router = Router();

const toSnapshotKind = (type: string): SnapshotKind | null => {
  if (type === 'canvas') return 'canvas';
  if (type === 'selection') return 'selection';
  if (type === 'viewport') return 'viewport';
  return null;
};

/**
 * GET /internal/bot/:roomId/snapshots/:type
 *
 * Returns the most recent cached snapshot for the given room/type.
 * Auth: X-Internal-Token header
 */
router.get(
  '/bot/:roomId/snapshots/:type',
  internalAuth,
  async (req: Request, res: Response): Promise<Response | void> => {
    const { roomId, type } = req.params;
    const requestId = (req as any).id;
    const snapshotType = toSnapshotKind(type);

    const resolutionRaw = (req.query.resolution as string | undefined)?.toLowerCase();
    const resolution = resolutionRaw && ['low', 'high'].includes(resolutionRaw) ? resolutionRaw : 'low';

    if (!snapshotType) {
      res.status(400).json({
        success: false,
        code: 'BAD_REQUEST',
        error: `Invalid snapshot type "${type}". Expected one of: viewport, canvas, selection.`,
        requestId,
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const effectiveResolution: 'low' | 'high' = snapshotType === 'viewport' ? 'low' : (resolution as 'low' | 'high');
      const snapshot = sceneMirrorService.getSnapshot(roomId, snapshotType, effectiveResolution);
      const durationMs = Date.now() - startedAt;

      res.status(200).json({
        success: true,
        snapshot: {
          hash: snapshot.hash,
          capturedAt: snapshot.capturedAt,
          width: snapshot.width,
          height: snapshot.height,
          bounds: snapshot.bounds,
          mimeType: snapshot.mimeType,
          sizeBytes: snapshot.sizeBytes,
          dataUrl: snapshot.dataUrl,
          lastSeenAt: new Date(snapshot.lastSeenAt).toISOString(),
        },
        requested: { resolution },
        requestId,
        durationMs,
      });

      console.log(
        JSON.stringify({
          metric: 'snapshot.api.success',
          roomId,
          type: snapshotType,
          resolution: effectiveResolution,
          hash: snapshot.hash,
          sizeBytes: snapshot.sizeBytes,
          durationMs,
          requestId,
          timestamp: new Date().toISOString(),
        })
      );
    } catch (error: any) {
      const durationMs = Date.now() - startedAt;

      if (error instanceof RoomNotReadyError) {
        res.status(404).json({
          success: false,
          code: 'ROOM_NOT_READY',
          error: error.message,
          requestId,
          durationMs,
        });
        return;
      }

      if (error instanceof SnapshotNotFoundError) {
        res.status(404).json({
          success: false,
          code: 'NO_SNAPSHOT_AVAILABLE',
          error: error.message,
          requestId,
          durationMs,
        });
        return;
      }

      if (error instanceof SnapshotStaleError) {
        res.status(410).json({
          success: false,
          code: 'SNAPSHOT_STALE',
          error: error.message,
          requestId,
          durationMs,
        });
        return;
      }

      console.error('[InternalAPI] snapshot error', {
        requestId,
        roomId,
        type,
        message: error?.message,
      });

      res.status(500).json({
        success: false,
        code: 'INTERNAL_ERROR',
        error: 'Internal server error',
        requestId,
        durationMs,
      });
      console.log(
        JSON.stringify({
          metric: 'snapshot.api.error',
          roomId,
          type: snapshotType,
          requestId,
          status: '500',
          message: error?.message,
          durationMs,
          timestamp: new Date().toISOString(),
        })
      );
    }
  }
);

export default router;
