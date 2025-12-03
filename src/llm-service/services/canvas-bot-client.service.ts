import { io, Socket } from 'socket.io-client';
import { botRegistry, BotRecord } from './bot-registry';
import { sceneMirrorService } from './scene-mirror.service';
import { decryptAndParse, encryptMessage, generateIV } from '../utils/crypto';
import { ExcalidrawElement } from '../contracts';

/**
 * Bot connection state
 */
interface BotConnection {
  socket: Socket;
  roomId: string;
  roomKey: string;
  username: string;
  status: 'connecting' | 'connected' | 'error' | 'disconnected';
  reconnectAttempts: number;
  lastActivity: number;
}

/**
 * Canvas Bot Client Service
 *
 * Socket.io client that connects bots to canvas-server to receive
 * real-time collaboration events (encrypted element updates, viewport changes).
 *
 * Responsibilities:
 * - Connect to canvas-server via Socket.io
 * - Join collaboration rooms as bot users
 * - Listen for encrypted messages (SCENE_INIT, SCENE_UPDATE, USER_VISIBLE_SCENE_BOUNDS)
 * - Decrypt messages using roomKey
 * - Feed scene mirror service with decrypted data
 * - Manage bot lifecycle (connect, reconnect, disconnect)
 */
export class CanvasBotClient {
  private connections = new Map<string, BotConnection>();
  private canvasServerUrl: string;
  private maxReconnectAttempts: number;
  private reconnectDelayMs: number;

  constructor() {
    this.canvasServerUrl = process.env.CANVAS_SERVER_URL || 'http://localhost:3002';
    this.maxReconnectAttempts = parseInt(process.env.BOT_RECONNECT_ATTEMPTS || '5', 10);
    this.reconnectDelayMs = parseInt(process.env.BOT_RECONNECT_DELAY_MS || '1000', 10);

    console.log('[CanvasBot] Service initialized', {
      canvasServerUrl: this.canvasServerUrl,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectDelayMs: this.reconnectDelayMs,
    });
  }

  /**
   * Join a room as a bot
   * Called after bot registration to establish Socket.io connection
   */
  async joinRoom(
    roomId: string,
    roomKey: string,
    username: string,
    userId: string
  ): Promise<void> {
    // Check if already connected
    const existing = this.connections.get(roomId);
    if (existing) {
      console.log(`[CanvasBot] Already connected to room ${roomId}`, {
        status: existing.status,
      });
      return;
    }

    console.log(`[CanvasBot] Joining room ${roomId} as ${username}`);

    // Initialize scene mirror for this room
    sceneMirrorService.initializeRoom(roomId);

    // Create Socket.io connection
    const socket = io(this.canvasServerUrl, {
      transports: ['websocket'],
      reconnection: true,
      reconnectionAttempts: this.maxReconnectAttempts,
      reconnectionDelay: this.reconnectDelayMs,
      reconnectionDelayMax: this.reconnectDelayMs * 10,
    });

    const connection: BotConnection = {
      socket,
      roomId,
      roomKey,
      username,
      status: 'connecting',
      reconnectAttempts: 0,
      lastActivity: Date.now(),
    };

    this.connections.set(roomId, connection);

    // Setup event handlers
    this.setupSocketHandlers(connection);

    // Update bot registry status
    this.updateBotStatus(roomId, 'connecting');

    // Note: Socket.io will auto-connect on creation
    // No need to call socket.connect() explicitly
  }

  /**
   * Leave a room and cleanup
   */
  async leaveRoom(roomId: string): Promise<void> {
    const connection = this.connections.get(roomId);
    if (!connection) {
      console.log(`[CanvasBot] Room ${roomId} not connected, nothing to leave`);
      return;
    }

    console.log(`[CanvasBot] Leaving room ${roomId}`);

    // Disconnect socket
    connection.socket.disconnect();
    connection.status = 'disconnected';

    // Cleanup
    this.connections.delete(roomId);
    sceneMirrorService.removeRoom(roomId);
    botRegistry.remove(roomId);

    console.log(`[CanvasBot] Left room ${roomId} and cleaned up`);
  }

  /**
   * Get connection status for a room
   */
  getStatus(roomId: string): 'disconnected' | 'connecting' | 'connected' | 'error' {
    const connection = this.connections.get(roomId);
    return connection?.status || 'disconnected';
  }

  /**
   * Get all active bot connections (for monitoring/debugging)
   */
  getActiveConnections(): Array<{ roomId: string; status: string; lastActivity: string }> {
    return Array.from(this.connections.entries()).map(([roomId, conn]) => ({
      roomId,
      status: conn.status,
      lastActivity: new Date(conn.lastActivity).toISOString(),
    }));
  }

  /**
   * Setup Socket.io event handlers for a connection
   */
  private setupSocketHandlers(connection: BotConnection): void {
    const { socket, roomId, username } = connection;

    // Connection lifecycle events
    socket.on('connect', () => {
      console.log(`[CanvasBot] Connected to canvas-server for room ${roomId}`, {
        socketId: socket.id,
      });

      connection.status = 'connected';
      connection.reconnectAttempts = 0;
      connection.lastActivity = Date.now();

      this.updateBotStatus(roomId, 'connected');

      // Join the collaboration room
      socket.emit('join-room', roomId);
      console.log(`[CanvasBot] Sent join-room for ${roomId}`);
    });

    socket.on('init-room', () => {
      console.log(`[CanvasBot] Received init-room signal for ${roomId}`);
    });

    socket.on('first-in-room', () => {
      console.log(`[CanvasBot] Bot is first in room ${roomId}`);
    });

    socket.on('new-user', (socketId: string) => {
      console.log(`[CanvasBot] New user joined room ${roomId}: ${socketId}`);
    });

    socket.on('room-user-change', (participantIds: string[]) => {
      console.log(`[CanvasBot] Room ${roomId} participants changed`, {
        count: participantIds.length,
      });
    });

    socket.on('disconnect', (reason: string) => {
      console.log(`[CanvasBot] Disconnected from room ${roomId}`, { reason });
      connection.status = 'disconnected';
    });

    socket.on('connect_error', (error: Error) => {
      console.error(`[CanvasBot] Connection error for room ${roomId}`, {
        error: error.message,
        attempts: connection.reconnectAttempts,
      });

      connection.status = 'error';
      connection.reconnectAttempts++;

      this.updateBotStatus(roomId, 'error');

      if (connection.reconnectAttempts >= this.maxReconnectAttempts) {
        console.error(`[CanvasBot] Max reconnection attempts reached for room ${roomId}`);
        this.leaveRoom(roomId);
      }
    });

    // Canvas collaboration messages (encrypted)
    socket.on('client-broadcast', async (encryptedData: ArrayBuffer, iv: Uint8Array) => {
      try {
        connection.lastActivity = Date.now();
        await this.handleEncryptedMessage(connection, encryptedData, iv);
      } catch (error: any) {
        console.error(`[CanvasBot] Failed to handle message for room ${roomId}`, {
          error: error.message,
        });
      }
    });
  }

  /**
   * Handle encrypted message from canvas
   */
  private async handleEncryptedMessage(
    connection: BotConnection,
    encryptedData: ArrayBuffer,
    iv: Uint8Array
  ): Promise<void> {
    const { roomId, roomKey } = connection;

    try {
      // Decrypt and parse message
      const { type, payload } = decryptAndParse(
        Buffer.from(encryptedData),
        roomKey,
        iv
      );

      console.log(`[CanvasBot] Received ${type} for room ${roomId}`);

      // Route to appropriate handler
      switch (type) {
        case 'SCENE_INIT':
          await this.handleSceneInit(roomId, payload);
          break;

        case 'SCENE_UPDATE':
          await this.handleSceneUpdate(roomId, payload);
          break;

        case 'USER_VISIBLE_SCENE_BOUNDS':
          await this.handleViewportUpdate(roomId, payload);
          break;

        case 'MOUSE_LOCATION':
        case 'IDLE_STATUS':
          // Ignore these frequent events (not needed for element queries)
          break;

        default:
          console.log(`[CanvasBot] Ignoring unknown message type: ${type}`);
          break;
      }
    } catch (error: any) {
      // Don't crash on decryption failures - just log
      console.error(`[CanvasBot] Failed to decrypt/parse message for room ${roomId}`, {
        error: error.message,
      });
    }
  }

  /**
   * Handle SCENE_INIT message (full element state)
   */
  private async handleSceneInit(roomId: string, payload: any): Promise<void> {
    try {
      const elements: ExcalidrawElement[] = payload.elements || [];

      console.log(`[CanvasBot] SCENE_INIT for room ${roomId}`, {
        elementCount: elements.length,
      });

      sceneMirrorService.updateElements(roomId, elements);
    } catch (error: any) {
      console.error(`[CanvasBot] Failed to handle SCENE_INIT for room ${roomId}`, {
        error: error.message,
      });
    }
  }

  /**
   * Handle SCENE_UPDATE message (incremental updates)
   */
  private async handleSceneUpdate(roomId: string, payload: any): Promise<void> {
    try {
      const incomingElements: ExcalidrawElement[] = payload.elements || [];

      console.log(`[CanvasBot] SCENE_UPDATE for room ${roomId}`, {
        incomingCount: incomingElements.length,
      });

      // Get existing elements
      const existingElements = sceneMirrorService.getElements(roomId);

      // Merge: incoming elements override existing by ID
      const elementMap = new Map(existingElements.map((el) => [el.id, el]));

      for (const element of incomingElements) {
        elementMap.set(element.id, element);
      }

      // Convert back to array and filter deleted
      const mergedElements = Array.from(elementMap.values()).filter(
        (el) => !el.isDeleted
      );

      sceneMirrorService.updateElements(roomId, mergedElements);

      console.log(`[CanvasBot] SCENE_UPDATE merged for room ${roomId}`, {
        totalElements: mergedElements.length,
      });
    } catch (error: any) {
      console.error(`[CanvasBot] Failed to handle SCENE_UPDATE for room ${roomId}`, {
        error: error.message,
      });
    }
  }

  /**
   * Handle USER_VISIBLE_SCENE_BOUNDS message (viewport updates)
   *
   * Frontend sends: { socketId, username, sceneBounds: [minX, minY, maxX, maxY] }
   */
  private async handleViewportUpdate(roomId: string, payload: any): Promise<void> {
    try {
      const { socketId, username, sceneBounds } = payload;

      // Validate payload structure
      if (!socketId || !sceneBounds || !Array.isArray(sceneBounds) || sceneBounds.length !== 4) {
        console.warn(`[CanvasBot] Invalid viewport update for room ${roomId}`, { payload });
        return;
      }

      // Convert sceneBounds array [minX, minY, maxX, maxY] to viewport object
      const [minX, minY, maxX, maxY] = sceneBounds;
      const viewport = {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
        zoom: 1, // Frontend doesn't send zoom in this message
      };

      console.log(`[CanvasBot] Viewport update for user ${socketId} (${username || 'unknown'}) in room ${roomId}`, {
        viewport,
      });

      // Use socketId as userId for viewport tracking
      sceneMirrorService.updateViewport(roomId, socketId, viewport);
    } catch (error: any) {
      console.error(`[CanvasBot] Failed to handle viewport update for room ${roomId}`, {
        error: error.message,
      });
    }
  }

  /**
   * Update bot status in registry
   */
  private updateBotStatus(
    roomId: string,
    status: 'registered' | 'connecting' | 'connected' | 'error'
  ): void {
    const bot = botRegistry.get(roomId);
    if (bot) {
      bot.status = status;
      console.log(`[CanvasBot] Updated bot status for room ${roomId}`, { status });
    }
  }

  /**
   * Broadcast elements to canvas as SCENE_UPDATE message
   * 
   * @param roomId - Room ID to broadcast to
   * @param elements - Excalidraw elements to broadcast
   * @throws Error if bot not connected or room not found
   */
  async broadcastElements(roomId: string, elements: ExcalidrawElement[]): Promise<void> {
    const connection = this.connections.get(roomId);

    if (!connection) {
      throw new Error(`Bot not connected to room ${roomId}`);
    }

    if (connection.status !== 'connected') {
      throw new Error(`Bot connection status is ${connection.status}, not connected`);
    }

    if (!connection.socket.connected) {
      throw new Error(`Socket not connected for room ${roomId}`);
    }

    try {
      // Create SCENE_UPDATE message
      const message = {
        type: 'SCENE_UPDATE',
        payload: {
          elements: elements
        }
      };

      // Serialize to JSON
      const jsonString = JSON.stringify(message);
      const dataBuffer = Buffer.from(jsonString, 'utf8');

      // Encrypt message
      const iv = generateIV();
      const encryptedBuffer = encryptMessage(dataBuffer, connection.roomKey, iv);

      // Convert Buffer to ArrayBuffer for socket emission
      // Web Crypto API expects the encrypted buffer to include auth tag at the end (last 16 bytes)
      // Our encryptMessage already appends the auth tag, so we need to convert Buffer to ArrayBuffer
      // Create a new ArrayBuffer and copy the data to ensure clean conversion
      const arrayBuffer = new ArrayBuffer(encryptedBuffer.length);
      const view = new Uint8Array(arrayBuffer);
      view.set(encryptedBuffer);

      // Broadcast via socket
      connection.socket.emit('server-broadcast', roomId, arrayBuffer, iv);

      console.log(`[CanvasBot] Broadcasted ${elements.length} elements to room ${roomId}`);
    } catch (error: any) {
      console.error(`[CanvasBot] Failed to broadcast elements to room ${roomId}`, {
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Shutdown all connections (cleanup on server shutdown)
   */
  shutdown(): void {
    console.log(`[CanvasBot] Shutting down, disconnecting ${this.connections.size} bots`);

    for (const [roomId] of this.connections) {
      this.leaveRoom(roomId);
    }
  }
}

// Singleton instance
export const canvasBotClient = new CanvasBotClient();
