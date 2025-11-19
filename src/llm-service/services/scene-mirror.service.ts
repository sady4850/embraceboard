import {
  ExcalidrawElement,
  ViewportWithTimestamp,
  Viewport,
} from '@embraceboard/mcp-contracts';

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

/**
 * Room state tracked by scene mirror
 */
interface RoomState {
  elements: ExcalidrawElement[];
  viewports: Map<string, ViewportWithTimestamp>;
  lastActivity: number;
  isReady: boolean;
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

  constructor() {
    // Load configuration from environment
    this.maxElementsPerRoom = parseInt(process.env.MAX_ELEMENTS_PER_ROOM || '10000', 10);
    this.maxViewportsPerRoom = parseInt(process.env.MAX_VIEWPORTS_PER_ROOM || '100', 10);
    // Keep viewports around longer so executor calls made shortly after a user pauses
    // still have access to the last seen viewport.
    this.viewportTtlMs = parseInt(process.env.VIEWPORT_TTL_SECONDS || '300', 10) * 1000;
    this.roomInactivityTimeoutMs =
      parseInt(process.env.ROOM_INACTIVITY_TIMEOUT_MINUTES || '60', 10) * 60 * 1000;

    // Start cleanup task
    this.cleanupInterval = setInterval(() => this.cleanup(), 60_000); // Run every minute
    this.cleanupInterval.unref();

    console.log('[SceneMirror] Service initialized', {
      maxElementsPerRoom: this.maxElementsPerRoom,
      maxViewportsPerRoom: this.maxViewportsPerRoom,
      viewportTtlSeconds: this.viewportTtlMs / 1000,
      roomInactivityTimeoutMinutes: this.roomInactivityTimeoutMs / 60000,
    });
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
   * Check if viewport is within TTL
   */
  private isViewportFresh(viewport: ViewportWithTimestamp): boolean {
    return Date.now() - viewport.timestamp < this.viewportTtlMs;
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
