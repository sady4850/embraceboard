import {
  ExcalidrawElement,
  ViewportWithTimestamp,
  Viewport,
} from '../contracts';
import fs from 'fs';
import path from 'path';
import { ErrorCode } from '../types/schemas';

/**
 * Custom error types for scene mirror service
 */
export class RoomNotReadyError extends Error {
  constructor(roomId: string) {
    super(`Room ${roomId} is not ready - bot not joined or scene not initialized`);
    this.name = 'RoomNotReadyError';
  }
}

export class ViewportNotAvailableError extends Error {
  constructor(roomId: string, userId?: string) {
    super(
      userId
        ? `No viewport available for user ${userId} in room ${roomId}`
        : `No viewport available for room ${roomId}`
    );
    this.name = 'ViewportNotAvailableError';
  }
}

export class RoomLimitExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoomLimitExceededError';
  }
}

export class SnapshotTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = ErrorCode.enum.SNAPSHOT_TOO_LARGE;
  }
}

export class SnapshotNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = ErrorCode.enum.SNAPSHOT_NOT_FOUND;
  }
}

export class SnapshotStaleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = ErrorCode.enum.SNAPSHOT_STALE;
  }
}

export type SnapshotKind = 'canvas' | 'selection' | 'viewport' | 'thumbnail';
export type SnapshotResolution = 'low' | 'high';

interface SnapshotBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom?: number;
}

interface SnapshotRecord {
  type: SnapshotKind;
  resolution?: SnapshotResolution;
  hash?: string;
  capturedAt?: string;
  dataUrl?: string;
  mimeType?: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  bounds?: SnapshotBounds;
  lastSeenAt: number;
}

/**
 * Room state tracked by scene mirror
 */
interface RoomState {
  elements: ExcalidrawElement[];
  viewports: Map<string, ViewportWithTimestamp>;
  lastActivity: number;
  isReady: boolean;
  snapshots: Map<string, SnapshotRecord>; // key: `${type}:${resolution ?? 'low'}`
}

/**
 * Scene Mirror Service
 *
 * Maintains in-memory mirror of canvas state per room:
 * - Elements: updated via SCENE_INIT/SCENE_UPDATE messages
 * - Viewports: updated via USER_VISIBLE_SCENE_BOUNDS events
 *
 * Note: This service provides the data structure and query methods.
 * Bot integration (Socket.io client, encryption) is handled separately.
 */
export class SceneMirrorService {
  private rooms = new Map<string, RoomState>();
  private cleanupInterval: NodeJS.Timeout;

  private readonly maxElementsPerRoom: number;
  private readonly maxViewportsPerRoom: number;
  private readonly viewportTtlMs: number;
  private readonly roomInactivityTimeoutMs: number;
  private readonly snapshotTtlMs: number;
  private readonly snapshotMaxPerRoomBytes: number;
  private readonly snapshotMaxSizeBytes: number;
  private readonly snapshotDumpEnabled: boolean;
  private readonly snapshotDumpDir: string;

  constructor() {
    // Load configuration from environment
    this.maxElementsPerRoom = parseInt(process.env.MAX_ELEMENTS_PER_ROOM || '10000', 10);
    this.maxViewportsPerRoom = parseInt(process.env.MAX_VIEWPORTS_PER_ROOM || '100', 10);
    // Keep viewports around longer so executor calls made shortly after a user pauses
    // still have access to the last seen viewport.
    this.viewportTtlMs = parseInt(process.env.VIEWPORT_TTL_SECONDS || '300', 10) * 1000;
    this.roomInactivityTimeoutMs =
      parseInt(process.env.ROOM_INACTIVITY_TIMEOUT_MINUTES || '60', 10) * 60 * 1000;
    this.snapshotTtlMs = parseInt(process.env.SNAPSHOT_TTL_SECONDS || '300', 10) * 1000;
    this.snapshotMaxPerRoomBytes = parseInt(process.env.SNAPSHOT_MAX_PER_ROOM_BYTES || `${10 * 1024 * 1024}`, 10);
    this.snapshotMaxSizeBytes = parseInt(process.env.SNAPSHOT_MAX_SIZE_BYTES || `${150 * 1024}`, 10);
    this.snapshotDumpEnabled = String(process.env.SNAPSHOT_DUMP_ENABLED || 'false').toLowerCase() === 'true';
    // Default to repo-root logs/snapshots; allow override. Use PROJECT_ROOT if provided.
    const defaultProjectRoot = process.env.PROJECT_ROOT || path.resolve(__dirname, '../../..');
    // Guard against resolving to `${repo}/src` when running from compiled `dist`; normalize up one level.
    const projectRoot =
      path.basename(defaultProjectRoot) === 'src'
        ? path.resolve(defaultProjectRoot, '..')
        : defaultProjectRoot;
    this.snapshotDumpDir =
      process.env.SNAPSHOT_DUMP_DIR ||
      path.resolve(projectRoot, 'logs', 'snapshots');

    // Start cleanup task
    this.cleanupInterval = setInterval(() => this.cleanup(), 60_000); // Run every minute
    this.cleanupInterval.unref();

    console.log('[SceneMirror] Service initialized', {
      maxElementsPerRoom: this.maxElementsPerRoom,
      maxViewportsPerRoom: this.maxViewportsPerRoom,
      viewportTtlSeconds: this.viewportTtlMs / 1000,
      roomInactivityTimeoutMinutes: this.roomInactivityTimeoutMs / 60000,
      snapshotTtlSeconds: this.snapshotTtlMs / 1000,
      snapshotMaxPerRoomBytes: this.snapshotMaxPerRoomBytes,
      snapshotMaxSizeBytes: this.snapshotMaxSizeBytes,
      snapshotDumpEnabled: this.snapshotDumpEnabled,
    });

    this.ensureDumpDir();
  }

  /**
   * Initialize room state
   * Called when bot joins a room
   */
  initializeRoom(roomId: string): void {
    if (!this.rooms.has(roomId)) {
      this.rooms.set(roomId, {
        elements: [],
        viewports: new Map(),
        lastActivity: Date.now(),
        isReady: true,
        snapshots: new Map(),
      });
      console.log(`[SceneMirror] Room ${roomId} initialized`);
    }
  }

  /**
   * Update elements for a room (from SCENE_INIT or SCENE_UPDATE)
   * Note: Bot integration would call this after decrypting messages
   */
  updateElements(roomId: string, elements: ExcalidrawElement[]): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new RoomNotReadyError(roomId);
    }

    // Enforce element limit
    if (elements.length > this.maxElementsPerRoom) {
      console.warn(`[SceneMirror] Room ${roomId} exceeds element limit`, {
        count: elements.length,
        limit: this.maxElementsPerRoom,
      });
      throw new RoomLimitExceededError(
        `Room ${roomId} exceeds max elements: ${elements.length} > ${this.maxElementsPerRoom}`
      );
    }

    // Filter out deleted elements
    room.elements = elements.filter((el) => !el.isDeleted);
    room.lastActivity = Date.now();

    console.log(`[SceneMirror] Updated elements for room ${roomId}`, {
      count: room.elements.length,
    });
  }

  /**
   * Update viewport for a user (from USER_VISIBLE_SCENE_BOUNDS)
   * Note: Bot integration would call this when receiving viewport events
   */
  updateViewport(roomId: string, userId: string, viewport: Viewport): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new RoomNotReadyError(roomId);
    }

    // Enforce viewport tracking limit
    if (!room.viewports.has(userId) && room.viewports.size >= this.maxViewportsPerRoom) {
      console.warn(`[SceneMirror] Room ${roomId} exceeds viewport tracking limit`, {
        count: room.viewports.size,
        limit: this.maxViewportsPerRoom,
      });
      return; // Silently skip new viewports if limit reached
    }

    room.viewports.set(userId, {
      ...viewport,
      userId,
      timestamp: Date.now(),
    });
    room.lastActivity = Date.now();

    console.log(`[SceneMirror] Updated viewport for user ${userId} in room ${roomId}`);
  }

  /**
   * Get elements for a room
   * Throws RoomNotReadyError if room not initialized
   */
  getElements(roomId: string): ExcalidrawElement[] {
    const room = this.rooms.get(roomId);
    if (!room || !room.isReady) {
      throw new RoomNotReadyError(roomId);
    }

    return room.elements;
  }

  /**
   * Get viewport for a user in a room
   * Returns undefined if:
   * - Room not ready
   * - User has no viewport
   * - Viewport is stale (older than TTL)
   */
  getViewport(roomId: string, userId?: string): Viewport | undefined {
    const room = this.rooms.get(roomId);
    if (!room || !room.isReady) {
      return undefined;
    }

    // If no userId specified, return any available viewport (prefer most recent)
    if (!userId) {
      let mostRecent: ViewportWithTimestamp | undefined;
      for (const vp of room.viewports.values()) {
        if (this.isViewportFresh(vp)) {
          if (!mostRecent || vp.timestamp > mostRecent.timestamp) {
            mostRecent = vp;
          }
        }
      }
      return mostRecent;
    }

    // Get viewport for specific user
    const viewport = room.viewports.get(userId);
    if (!viewport || !this.isViewportFresh(viewport)) {
      return undefined;
    }

    return viewport;
  }

  /**
   * Remove room state (called when bot leaves or room is cleaned up)
   */
  removeRoom(roomId: string): void {
    this.rooms.delete(roomId);
    console.log(`[SceneMirror] Room ${roomId} removed`);
  }

  /**
  * Update snapshot cache for a room
  */
  updateSnapshots(
    roomId: string,
    payload:
      | undefined
      | null
      | {
          fullCanvas?: string;
          fullCanvasHash?: string;
          fullCanvasCapturedAt?: string;
          fullCanvasHashStatus?: 'new' | 'unchanged' | 'skipped';
          fullCanvasHigh?: string;
          fullCanvasHighHash?: string;
          fullCanvasHighCapturedAt?: string;
          fullCanvasHighHashStatus?: 'new' | 'unchanged' | 'skipped';
          selection?: string;
          selectionHash?: string;
          selectionCapturedAt?: string;
          selectionHashStatus?: 'new' | 'unchanged' | 'skipped';
          selectionHigh?: string;
          selectionHighHash?: string;
          selectionHighCapturedAt?: string;
          selectionHighHashStatus?: 'new' | 'unchanged' | 'skipped';
          thumbnail?: string;
          thumbnailHash?: string;
          thumbnailCapturedAt?: string;
          thumbnailHashStatus?: 'new' | 'unchanged' | 'skipped';
          viewport?: {
            dataUrl?: string;
            hash?: string;
            capturedAt?: string;
            hashStatus?: 'new' | 'unchanged' | 'skipped';
            width?: number;
            height?: number;
            bounds?: SnapshotBounds;
          };
          viewportHash?: string;
          viewportCapturedAt?: string;
          viewportHashStatus?: 'new' | 'unchanged' | 'skipped';
        }
  ): void {
    if (!payload) return;

    let room = this.rooms.get(roomId);
    if (!room) {
      this.initializeRoom(roomId);
      room = this.rooms.get(roomId);
    }
    if (!room) return;

    const now = Date.now();
    room.lastActivity = now;

    const applyUpdate = (type: SnapshotKind, resolution: SnapshotResolution = 'low', update?: {
      dataUrl?: string;
      hash?: string;
      capturedAt?: string;
      hashStatus?: 'new' | 'unchanged' | 'skipped';
      width?: number;
      height?: number;
      bounds?: SnapshotBounds;
    }) => {
      if (!update) return;
      const key = `${type}:${resolution}`;
      const existing = room!.snapshots.get(key);
      const effectiveHash = update.hash || existing?.hash;

      // No hash and no data means nothing to store
      if (!update.dataUrl && !effectiveHash && !existing?.dataUrl) return;

      const hasData = Boolean(update.dataUrl);
      let dataUrl = existing?.dataUrl;
      let sizeBytes = existing?.sizeBytes || 0;
      let mimeType = existing?.mimeType;

      if (hasData) {
        dataUrl = update.dataUrl!;
        sizeBytes = this.calculateDataUrlBytes(dataUrl);
        if (sizeBytes > this.snapshotMaxSizeBytes) {
          throw new SnapshotTooLargeError(
            `Snapshot ${type} (${sizeBytes} bytes) exceeds limit ${this.snapshotMaxSizeBytes} bytes`
          );
        }

        const totalAfter = this.computeTotalSnapshotBytes(room!, key, sizeBytes);
        if (totalAfter > this.snapshotMaxPerRoomBytes) {
          throw new RoomLimitExceededError(
            `Snapshots for room ${roomId} exceed per-room limit: ${totalAfter} > ${this.snapshotMaxPerRoomBytes}`
          );
        }

        mimeType = this.extractMimeType(dataUrl);
      }

      const record: SnapshotRecord = {
        type,
        resolution,
        hash: effectiveHash,
        capturedAt: update.capturedAt || existing?.capturedAt || new Date(now).toISOString(),
        dataUrl,
        mimeType,
        sizeBytes,
        width: update.width ?? existing?.width,
        height: update.height ?? existing?.height,
        bounds: update.bounds ?? existing?.bounds,
        lastSeenAt: now,
      };

      room!.snapshots.set(key, record);

      if (this.snapshotDumpEnabled && dataUrl) {
        this.dumpSnapshot(roomId, record);
      }
    };

    applyUpdate('canvas', 'low', {
      dataUrl: payload.fullCanvas,
      hash: payload.fullCanvasHash,
      capturedAt: payload.fullCanvasCapturedAt,
      hashStatus: payload.fullCanvasHashStatus,
    });

    applyUpdate('canvas', 'high', {
      dataUrl: payload.fullCanvasHigh,
      hash: payload.fullCanvasHighHash,
      capturedAt: payload.fullCanvasHighCapturedAt,
      hashStatus: payload.fullCanvasHighHashStatus,
    });

    applyUpdate('selection', 'low', {
      dataUrl: payload.selection,
      hash: payload.selectionHash,
      capturedAt: payload.selectionCapturedAt,
      hashStatus: payload.selectionHashStatus,
    });

    applyUpdate('selection', 'high', {
      dataUrl: payload.selectionHigh,
      hash: payload.selectionHighHash,
      capturedAt: payload.selectionHighCapturedAt,
      hashStatus: payload.selectionHighHashStatus,
    });

    applyUpdate('thumbnail', 'low', {
      dataUrl: payload.thumbnail,
      hash: payload.thumbnailHash,
      capturedAt: payload.thumbnailCapturedAt,
      hashStatus: payload.thumbnailHashStatus,
    });

    applyUpdate('viewport', 'low', {
      dataUrl: payload.viewport?.dataUrl,
      hash: payload.viewport?.hash || payload.viewportHash,
      capturedAt: payload.viewport?.capturedAt || payload.viewportCapturedAt,
      hashStatus: payload.viewport?.hashStatus || payload.viewportHashStatus,
        width: payload.viewport?.width,
        height: payload.viewport?.height,
        bounds: payload.viewport?.bounds,
      });
    
    // Log viewport deduplication status for debugging
    const viewportUpdate = {
      dataUrl: payload.viewport?.dataUrl,
      hash: payload.viewport?.hash || payload.viewportHash,
      hashStatus: payload.viewport?.hashStatus || payload.viewportHashStatus,
    };
    if (viewportUpdate.hash) {
      const existingViewport = room.snapshots.get('viewport:low');
      const hasDataUrl = Boolean(viewportUpdate.dataUrl);
      const hashUnchanged = existingViewport?.hash === viewportUpdate.hash;
      console.log(
        JSON.stringify({
          metric: 'snapshot.viewport.deduplication',
          roomId,
          hash: viewportUpdate.hash,
          hashStatus: viewportUpdate.hashStatus,
          hasDataUrl,
          hashUnchanged,
          existingHash: existingViewport?.hash,
          timestamp: new Date().toISOString(),
        })
      );
    }

    const totalBytes = Array.from(room.snapshots.values()).reduce((sum, snap) => sum + (snap.sizeBytes || 0), 0);
    console.log(
      JSON.stringify({
        metric: 'snapshot.store',
        roomId,
        totalBytes,
        types: Array.from(room.snapshots.values()).map((snap) => ({
          type: snap.type,
          resolution: snap.resolution || 'low',
          hash: snap.hash,
          sizeBytes: snap.sizeBytes,
          capturedAt: snap.capturedAt,
        })),
        timestamp: new Date().toISOString(),
      })
    );
  }

  /**
   * Retrieve snapshot by type (throws if missing or stale)
   */
  getSnapshot(roomId: string, type: SnapshotKind, resolution: SnapshotResolution = 'low'): SnapshotRecord {
    const room = this.rooms.get(roomId);
    if (!room || !room.isReady) {
      throw new RoomNotReadyError(roomId);
    }

    const key = `${type}:${resolution}`;
    const fallbackKey = `${type}:low`;
    const snapshot = room.snapshots.get(key) || room.snapshots.get(fallbackKey);
    if (!snapshot || !snapshot.dataUrl) {
      throw new SnapshotNotFoundError(`No snapshot available for ${type} in room ${roomId}`);
    }

    if (!this.isSnapshotFresh(snapshot)) {
      throw new SnapshotStaleError(`Snapshot for ${type} in room ${roomId} is stale`);
    }

    console.log(
      JSON.stringify({
        metric: 'snapshot.get',
        roomId,
        type,
        resolution: snapshot.resolution || resolution,
        hash: snapshot.hash,
        sizeBytes: snapshot.sizeBytes,
        capturedAt: snapshot.capturedAt,
        timestamp: new Date().toISOString(),
      })
    );

    return snapshot;
  }


  private dumpSnapshot(roomId: string, snapshot: SnapshotRecord) {
    if (!this.snapshotDumpEnabled) return;
    if (!this.ensureDumpDir()) return;
    try {
      const { type, resolution = 'low', hash, dataUrl, mimeType } = snapshot;
      if (!dataUrl) return;
      const base64Index = dataUrl.indexOf(',');
      const payload = base64Index >= 0 ? dataUrl.slice(base64Index + 1) : dataUrl;
      const guessedExt = mimeType?.includes('jpeg') ? 'jpg' : mimeType?.includes('png') ? 'png' : 'bin';
      const safeHash = hash || `${Date.now()}`;
      const fileName = `${roomId}-${type}-${resolution}-${safeHash}.${guessedExt}`;
      const filePath = path.join(this.snapshotDumpDir, fileName);
      fs.writeFile(filePath, payload, { encoding: 'base64' }, (err) => {
        if (err) {
          console.warn('[SceneMirror] Failed to dump snapshot', { filePath, err });
        }
      });
    } catch (err) {
      console.warn('[SceneMirror] Snapshot dump error', { err });
    }
  }

  private ensureDumpDir(): boolean {
    if (!this.snapshotDumpEnabled) return false;
    try {
      fs.mkdirSync(this.snapshotDumpDir, { recursive: true });
      return true;
    } catch (err) {
      console.warn('[SceneMirror] Failed to create snapshot dump dir', { dir: this.snapshotDumpDir, err });
      return false;
    }
  }

  /**
   * Check if viewport is within TTL
   */
  private isViewportFresh(viewport: ViewportWithTimestamp): boolean {
    return Date.now() - viewport.timestamp < this.viewportTtlMs;
  }

  private isSnapshotFresh(snapshot: SnapshotRecord): boolean {
    return Date.now() - snapshot.lastSeenAt < this.snapshotTtlMs;
  }

  private calculateDataUrlBytes(dataUrl: string): number {
    const commaIndex = dataUrl.indexOf(',');
    const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    return Math.ceil((base64.length * 3) / 4) - padding;
  }

  private extractMimeType(dataUrl?: string): string | undefined {
    if (!dataUrl) return undefined;
    const match = dataUrl.match(/^data:([^;]+);base64,/);
    return match?.[1];
  }

  private computeTotalSnapshotBytes(room: RoomState, keyBeingUpdated: string, newSizeBytes: number): number {
    const current = Array.from(room.snapshots.values()).reduce((sum, snap) => sum + (snap?.sizeBytes || 0), 0);
    const existingSize = room.snapshots.get(keyBeingUpdated)?.sizeBytes || 0;
    return current - existingSize + newSizeBytes;
  }

  /**
   * Cleanup stale viewports and inactive rooms
   */
  private cleanup(): void {
    const now = Date.now();
    let roomsRemoved = 0;
    let viewportsRemoved = 0;

    for (const [roomId, room] of this.rooms.entries()) {
      // Remove stale viewports
      for (const [userId, viewport] of room.viewports.entries()) {
        if (!this.isViewportFresh(viewport)) {
          room.viewports.delete(userId);
          viewportsRemoved++;
        }
      }

      // Remove stale snapshots
      for (const [key, snapshot] of room.snapshots.entries()) {
        if (!snapshot || !this.isSnapshotFresh(snapshot)) {
          room.snapshots.delete(key);
        }
      }

      // Remove inactive rooms
      if (now - room.lastActivity > this.roomInactivityTimeoutMs) {
        this.rooms.delete(roomId);
        roomsRemoved++;
      }
    }

    if (roomsRemoved > 0 || viewportsRemoved > 0) {
      console.log(`[SceneMirror] Cleanup completed`, {
        roomsRemoved,
        viewportsRemoved,
        activeRooms: this.rooms.size,
      });
    }
  }

  /**
   * Get service statistics (for monitoring/debugging)
   */
  getStats() {
    const stats = {
      activeRooms: this.rooms.size,
      rooms: Array.from(this.rooms.entries()).map(([roomId, room]) => ({
        roomId,
        elementCount: room.elements.length,
        viewportCount: room.viewports.size,
        isReady: room.isReady,
        lastActivity: new Date(room.lastActivity).toISOString(),
      })),
    };
    return stats;
  }

  /**
   * Shutdown service (clear interval)
   */
  shutdown(): void {
    clearInterval(this.cleanupInterval);
    console.log('[SceneMirror] Service shut down');
  }
}

// Singleton instance
export const sceneMirrorService = new SceneMirrorService();
