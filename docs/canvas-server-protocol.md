# Canvas Server - Collaboration Protocol Specification

## Overview

The Canvas Server is a Socket.io-based WebSocket server that manages real-time collaboration for Excalidraw canvases. It handles room management, participant tracking, and message broadcasting for both human collaborators and AI Bots.

This document specifies the exact protocol based on the existing canvas-chat (Excalidraw) implementation.

## Key Findings from canvas-chat

- **Transport**: Socket.io (WebSocket with polling fallback)
- **Encryption**: All broadcasted data is AES-encrypted using room key
- **Persistence**: Uses Firebase (we'll replace with PostgreSQL + Redis)
- **Room Model**: roomId (10 random bytes) + roomKey (encryption key)
- **AI Bot Integration**: Bot connects as a special collaborator

## Configuration

```typescript
// Environment variables
VITE_APP_WS_SERVER_URL=http://localhost:3002  // Canvas Server URL
```

## Socket.io Server Setup

```typescript
import { Server } from 'socket.io';
import express from 'express';
import { createServer } from 'http';

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true
  },
  transports: ['websocket', 'polling']
});

httpServer.listen(3002, () => {
  console.log('Canvas Server listening on port 3002');
});
```

## Room Structure

### Room Data Model

```typescript
interface Room {
  id: string;              // 10-byte random ID (base64)
  key: string;             // Encryption key (base64)
  participants: Map<SocketId, Participant>;
  elements: ExcalidrawElement[];
  createdAt: Date;
  lastActivity: Date;
}

interface Participant {
  socketId: SocketId;
  userId: string;
  username: string;
  isAIBot: boolean;
  joinedAt: Date;
  lastActive: Date;
  userState: 'ACTIVE' | 'IDLE' | 'AWAY';
}
```

### Redis Cache Structure

```typescript
// Active room state
key: `room:${roomId}:state`
value: {
  elements: ExcalidrawElement[],
  participants: Participant[],
  lastUpdate: timestamp
}
TTL: 24 hours

// Room participants
key: `room:${roomId}:participants`
value: Set<socketId>
TTL: 2 hours

// Socket → Room mapping
key: `socket:${socketId}:room`
value: roomId
TTL: 2 hours
```

## Socket Events

### Server → Client Events

#### 1. `init-room`

**Sent when**: Client first connects to server

**Purpose**: Tell client to join a specific room

**Payload**: None (client already knows roomId from connection)

**Example**:
```typescript
socket.emit('init-room');
```

---

#### 2. `new-user`

**Sent when**: A new user joins the room

**Purpose**: Trigger existing users to send SCENE_INIT to the new user

**Payload**:
```typescript
{
  socketId: string  // The new user's socket ID
}
```

**Example**:
```typescript
socket.to(roomId).emit('new-user', newSocketId);
```

**Handling**: Existing users should broadcast SCENE_INIT with full scene

---

#### 3. `room-user-change`

**Sent when**: User joins or leaves

**Purpose**: Update list of all participants

**Payload**:
```typescript
string[]  // Array of socket IDs
```

**Example**:
```typescript
io.to(roomId).emit('room-user-change', Array.from(participants.keys()));
```

---

#### 4. `client-broadcast`

**Sent when**: Another user broadcasts an update

**Purpose**: Deliver encrypted scene updates, cursor movements, etc.

**Payload**:
```typescript
{
  encryptedData: ArrayBuffer,  // Encrypted payload
  iv: Uint8Array               // Initialization vector for decryption
}
```

**Decrypted payload structure**:
```typescript
type BroadcastPayload =
  | SceneInitPayload
  | SceneUpdatePayload
  | MouseLocationPayload
  | IdleStatusPayload
  | VisibleSceneBoundsPayload;
```

**Example**:
```typescript
socket.on('client-broadcast', async (encryptedData: ArrayBuffer, iv: Uint8Array) => {
  // Frontend decrypts using roomKey
  const decrypted = await decryptData(iv, encryptedData, roomKey);
  const payload = JSON.parse(decrypted);
  // Handle based on payload.type
});
```

---

#### 5. `first-in-room`

**Sent when**: User joins an empty room

**Purpose**: Signal to load scene from persistence (Firebase/DB)

**Payload**: None

**Example**:
```typescript
if (room.participants.size === 1) {
  socket.emit('first-in-room');
}
```

---

#### 6. `user-follow-room-change`

**Sent when**: Someone starts/stops following you

**Purpose**: Update list of followers (for viewport broadcasting)

**Payload**:
```typescript
string[]  // Array of socket IDs following you
```

**Example**:
```typescript
socket.emit('user-follow-room-change', Array.from(followers));
```

---

### Client → Server Events

#### 1. `join-room`

**Sent when**: Client wants to join a room

**Purpose**: Add client to room and broadcast presence

**Payload**:
```typescript
string  // roomId
```

**Server handling**:
```typescript
socket.on('join-room', async (roomId: string) => {
  // 1. Validate room exists or create it
  // 2. Add socket to room
  socket.join(roomId);

  // 3. Store room association
  await redis.set(`socket:${socket.id}:room`, roomId, 'EX', 7200);
  await redis.sadd(`room:${roomId}:participants`, socket.id);

  // 4. Get all participants
  const participants = await redis.smembers(`room:${roomId}:participants`);

  // 5. If first user
  if (participants.length === 1) {
    socket.emit('first-in-room');
  } else {
    // 6. Tell others about new user
    socket.to(roomId).emit('new-user', socket.id);
  }

  // 7. Broadcast updated participant list
  io.to(roomId).emit('room-user-change', participants);

  // 8. Load and send current scene state
  const sceneState = await loadRoomState(roomId);
  // ... send via client-broadcast or other means
});
```

---

#### 2. `server-broadcast`

**Sent when**: Client broadcasts non-volatile data (scene updates)

**Purpose**: Distribute encrypted scene changes to all room participants

**Payload**:
```typescript
{
  roomId: string,
  encryptedData: ArrayBuffer,
  iv: Uint8Array
}
```

**Server handling**:
```typescript
socket.on('server-broadcast', async (roomId: string, encryptedData: ArrayBuffer, iv: Uint8Array) => {
  // Validate room membership
  const socketRoom = await redis.get(`socket:${socket.id}:room`);
  if (socketRoom !== roomId) {
    return socket.emit('error', 'Not in room');
  }

  // Broadcast to all other participants
  socket.to(roomId).emit('client-broadcast', encryptedData, iv);

  // Optional: Persist to database for recovery
  // await persistSceneUpdate(roomId, encryptedData);
});
```

---

#### 3. `server-volatile-broadcast`

**Sent when**: Client broadcasts volatile data (cursors, selections)

**Purpose**: Distribute real-time updates that can be dropped

**Payload**: Same as `server-broadcast`

**Server handling**:
```typescript
socket.on('server-volatile-broadcast', (roomId: string, encryptedData: ArrayBuffer, iv: Uint8Array) => {
  // Validate room membership (fast check)
  if (!socket.rooms.has(roomId)) {
    return;
  }

  // Volatile broadcast (may be dropped under load)
  socket.volatile.to(roomId).emit('client-broadcast', encryptedData, iv);
});
```

---

#### 4. `user-follow`

**Sent when**: User starts/stops following another user

**Purpose**: Enable viewport synchronization

**Payload**:
```typescript
{
  action: 'FOLLOW' | 'UNFOLLOW',
  followedSocketId: string
}
```

**Server handling**:
```typescript
socket.on('user-follow', ({ action, followedSocketId }) => {
  // Track follower relationships
  if (action === 'FOLLOW') {
    followers.get(followedSocketId)?.add(socket.id);
  } else {
    followers.get(followedSocketId)?.delete(socket.id);
  }

  // Notify the followed user
  io.to(followedSocketId).emit(
    'user-follow-room-change',
    Array.from(followers.get(followedSocketId) || [])
  );
});
```

---

## Broadcast Data Types (Encrypted Payloads)

### WS_SUBTYPES Enum

```typescript
enum WS_SUBTYPES {
  INVALID_RESPONSE = "INVALID_RESPONSE",
  INIT = "SCENE_INIT",
  UPDATE = "SCENE_UPDATE",
  MOUSE_LOCATION = "MOUSE_LOCATION",
  IDLE_STATUS = "IDLE_STATUS",
  USER_VISIBLE_SCENE_BOUNDS = "USER_VISIBLE_SCENE_BOUNDS",
}
```

### 1. SCENE_INIT

**Purpose**: Send full scene state to new collaborators

**When**: New user joins, or periodic full sync

**Structure**:
```typescript
{
  type: "SCENE_INIT",
  payload: {
    elements: ExcalidrawElement[]  // All non-deleted elements
  }
}
```

**Example**:
```json
{
  "type": "SCENE_INIT",
  "payload": {
    "elements": [
      {
        "id": "elem_123",
        "type": "rectangle",
        "x": 100,
        "y": 100,
        "width": 200,
        "height": 100,
        "version": 1,
        ...
      },
      ...
    ]
  }
}
```

---

### 2. SCENE_UPDATE

**Purpose**: Incremental scene updates (elements added/modified/deleted)

**When**: User modifies canvas

**Structure**:
```typescript
{
  type: "SCENE_UPDATE",
  payload: {
    elements: ExcalidrawElement[]  // Only changed elements
  }
}
```

**Notes**:
- Only elements with version > last broadcasted version are included
- Deleted elements have `isDeleted: true`
- Server tracks last broadcast version per element to optimize bandwidth

---

### 3. MOUSE_LOCATION

**Purpose**: Cursor position and selection state

**When**: Mouse moves (throttled to ~30fps)

**Structure**:
```typescript
{
  type: "MOUSE_LOCATION",
  payload: {
    socketId: string,
    pointer: { x: number, y: number },
    button: "down" | "up",
    selectedElementIds: Record<string, boolean>,
    username: string
  }
}
```

**Example**:
```json
{
  "type": "MOUSE_LOCATION",
  "payload": {
    "socketId": "abc123",
    "pointer": { "x": 450, "y": 200 },
    "button": "up",
    "selectedElementIds": { "elem_456": true },
    "username": "Alice"
  }
}
```

---

### 4. IDLE_STATUS

**Purpose**: User activity state

**When**: User becomes idle/active/away

**Structure**:
```typescript
{
  type: "IDLE_STATUS",
  payload: {
    socketId: string,
    userState: "ACTIVE" | "IDLE" | "AWAY",
    username: string
  }
}
```

**Idle Detection**:
- **ACTIVE**: User actively interacting (mouse moving, typing)
- **IDLE**: No activity for >60 seconds
- **AWAY**: Tab not visible

---

### 5. USER_VISIBLE_SCENE_BOUNDS

**Purpose**: Viewport bounds for user following

**When**: User is being followed and scrolls/zooms

**Structure**:
```typescript
{
  type: "USER_VISIBLE_SCENE_BOUNDS",
  payload: {
    socketId: string,
    username: string,
    sceneBounds: {
      minX: number,
      minY: number,
      maxX: number,
      maxY: number
    }
  }
}
```

**Example**:
```json
{
  "type": "USER_VISIBLE_SCENE_BOUNDS",
  "payload": {
    "socketId": "abc123",
    "username": "Alice",
    "sceneBounds": {
      "minX": 0,
      "minY": 0,
      "maxX": 1920,
      "maxY": 1080
    }
  }
}
```

---

## Encryption

All broadcast data is encrypted using AES-GCM with the room key.

### Encryption Flow (Client)

```typescript
import { encryptData } from "@excalidraw/excalidraw/data/encryption";

const data = { type: "SCENE_UPDATE", payload: {...} };
const json = JSON.stringify(data);
const encoded = new TextEncoder().encode(json);
const { encryptedBuffer, iv } = await encryptData(roomKey, encoded);

socket.emit('server-broadcast', roomId, encryptedBuffer, iv);
```

### Decryption Flow (Client)

```typescript
import { decryptData } from "@excalidraw/excalidraw/data/encryption";

socket.on('client-broadcast', async (encryptedData: ArrayBuffer, iv: Uint8Array) => {
  const decrypted = await decryptData(iv, encryptedData, roomKey);
  const decodedData = new TextDecoder("utf-8").decode(new Uint8Array(decrypted));
  const payload = JSON.parse(decodedData);

  // Handle based on payload.type
  switch (payload.type) {
    case "SCENE_INIT": ...
    case "SCENE_UPDATE": ...
    ...
  }
});
```

### Server Perspective

**Important**: The Canvas Server does NOT decrypt messages. It simply:
1. Receives encrypted data from clients
2. Validates room membership
3. Broadcasts encrypted data to other room participants

This ensures **end-to-end encryption** where the server never sees plaintext data.

---

## AI Bot Integration

The AI Bot connects to Canvas Server as a special collaborator.

### AI Bot Connection

```typescript
// AI Bot connects just like a human user
import io from 'socket.io-client';

class AIBot {
  socket: Socket;
  roomId: string;
  roomKey: string;

  constructor(roomId: string, roomKey: string) {
    this.roomId = roomId;
    this.roomKey = roomKey;

    // Connect to Canvas Server
    this.socket = io('http://localhost:3002', {
      transports: ['websocket', 'polling']
    });

    // Wait for init-room
    this.socket.on('init-room', () => {
      this.socket.emit('join-room', this.roomId);
    });

    // Listen for broadcasts
    this.socket.on('client-broadcast', this.handleBroadcast.bind(this));
  }

  async createRectangle(x: number, y: number, width: number, height: number, text?: string) {
    const element = {
      id: generateId(),
      type: 'rectangle',
      x, y, width, height,
      text,
      version: 1,
      versionNonce: generateNonce(),
      isDeleted: false,
      // ... all required Excalidraw element properties
    };

    // Encrypt and broadcast
    const payload = {
      type: 'SCENE_UPDATE',
      payload: { elements: [element] }
    };

    const { encryptedBuffer, iv } = await encryptData(
      this.roomKey,
      JSON.stringify(payload)
    );

    this.socket.emit('server-broadcast', this.roomId, encryptedBuffer, iv);
  }
}
```

### Identifying AI Bot

**Option 1**: Special username pattern
```typescript
{
  username: "AI Assistant",  // Fixed name for AI
  socketId: "ai-bot-room_abc123"
}
```

**Option 2**: Custom socket metadata
```typescript
socket.on('join-room', (roomId: string, metadata?: { isAIBot?: boolean }) => {
  // Track AI bot status
  participants.set(socket.id, {
    ...
    isAIBot: metadata?.isAIBot || false
  });
});
```

**Recommendation**: Use Option 2 for explicit tracking.

---

## Canvas Server Implementation Checklist

### Core Functionality
- [ ] Socket.io server setup with CORS
- [ ] Room management (create, join, leave)
- [ ] Participant tracking (Map<socketId, Participant>)
- [ ] Broadcast routing (to room, volatile)
- [ ] Connection lifecycle (connect, disconnect, reconnect)

### Data Layer
- [ ] Redis integration for room state cache
- [ ] PostgreSQL for persistent canvas storage
- [ ] Element version tracking for incremental sync
- [ ] Cleanup of inactive rooms/connections

### Events Implementation
- [ ] `join-room` handler
- [ ] `server-broadcast` handler
- [ ] `server-volatile-broadcast` handler
- [ ] `user-follow` handler
- [ ] `disconnect` handler
- [ ] Emit: `init-room`
- [ ] Emit: `new-user`
- [ ] Emit: `room-user-change`
- [ ] Emit: `client-broadcast`
- [ ] Emit: `first-in-room`
- [ ] Emit: `user-follow-room-change`

### AI Bot Support
- [ ] AI Bot metadata tracking
- [ ] Special handling for AI Bot joins
- [ ] AI Bot command API
- [ ] AI Bot lifecycle management

### Security & Performance
- [ ] Room validation (roomId format check)
- [ ] Rate limiting per socket
- [ ] Memory limits for room state
- [ ] Graceful degradation under load
- [ ] Connection timeout handling

### Monitoring
- [ ] Active rooms count
- [ ] Active connections count
- [ ] Broadcast latency metrics
- [ ] Error logging

---

## Example: Complete Canvas Server Implementation

```typescript
import { Server, Socket } from 'socket.io';
import { createServer } from 'http';
import express from 'express';
import Redis from 'ioredis';

const app = express();
const httpServer = createServer(app);
const redis = new Redis(process.env.REDIS_URL);

const io = new Server(httpServer, {
  cors: { origin: process.env.FRONTEND_URL, credentials: true },
  transports: ['websocket', 'polling']
});

// Track rooms and participants
const rooms = new Map<string, Set<string>>();
const followers = new Map<string, Set<string>>();

io.on('connection', (socket: Socket) => {
  console.log(`Client connected: ${socket.id}`);

  // Tell client to join room
  socket.emit('init-room');

  socket.on('join-room', async (roomId: string) => {
    // Validate room
    if (!isValidRoomId(roomId)) {
      return socket.emit('error', 'Invalid room ID');
    }

    // Join Socket.io room
    socket.join(roomId);

    // Track in Redis
    await redis.sadd(`room:${roomId}:participants`, socket.id);
    await redis.set(`socket:${socket.id}:room`, roomId, 'EX', 7200);

    // Get all participants
    const participantIds = await redis.smembers(`room:${roomId}:participants`);

    // First user in room?
    if (participantIds.length === 1) {
      socket.emit('first-in-room');
    } else {
      // Notify others
      socket.to(roomId).emit('new-user', socket.id);
    }

    // Broadcast updated participant list
    io.to(roomId).emit('room-user-change', participantIds);

    console.log(`${socket.id} joined room ${roomId}`);
  });

  socket.on('server-broadcast', async (roomId: string, encryptedData: ArrayBuffer, iv: Uint8Array) => {
    // Verify membership
    const socketRoom = await redis.get(`socket:${socket.id}:room`);
    if (socketRoom !== roomId) {
      return socket.emit('error', 'Not in room');
    }

    // Broadcast to others
    socket.to(roomId).emit('client-broadcast', encryptedData, iv);
  });

  socket.on('server-volatile-broadcast', async (roomId: string, encryptedData: ArrayBuffer, iv: Uint8Array) => {
    // Fast path, skip Redis check
    if (!socket.rooms.has(roomId)) return;

    // Volatile broadcast
    socket.volatile.to(roomId).emit('client-broadcast', encryptedData, iv);
  });

  socket.on('user-follow', ({ action, followedSocketId }) => {
    if (action === 'FOLLOW') {
      if (!followers.has(followedSocketId)) {
        followers.set(followedSocketId, new Set());
      }
      followers.get(followedSocketId)!.add(socket.id);
    } else {
      followers.get(followedSocketId)?.delete(socket.id);
    }

    // Notify followed user
    const followerList = Array.from(followers.get(followedSocketId) || []);
    io.to(followedSocketId).emit('user-follow-room-change', followerList);
  });

  socket.on('disconnect', async () => {
    console.log(`Client disconnected: ${socket.id}`);

    // Get room
    const roomId = await redis.get(`socket:${socket.id}:room`);
    if (!roomId) return;

    // Remove from room
    await redis.srem(`room:${roomId}:participants`, socket.id);
    await redis.del(`socket:${socket.id}:room`);

    // Update participant list
    const participantIds = await redis.smembers(`room:${roomId}:participants`);
    io.to(roomId).emit('room-user-change', participantIds);

    // Cleanup followers
    followers.delete(socket.id);
    for (const [followedId, followerSet] of followers.entries()) {
      followerSet.delete(socket.id);
    }
  });
});

httpServer.listen(3002, () => {
  console.log('Canvas Server running on port 3002');
});

function isValidRoomId(roomId: string): boolean {
  // Validate format (e.g., base64 string of ROOM_ID_BYTES length)
  return /^[A-Za-z0-9-_]{10,20}$/.test(roomId);
}
```

---

## Next Steps

1. Implement Canvas Server following this protocol
2. Test with existing canvas-chat frontend
3. Implement AI Bot client
4. Integrate with LLM Service
5. Add persistence layer (PostgreSQL)
6. Performance tuning and load testing

---

## References

- canvas-chat Collab.tsx: `/src/frontend/canvas-chat/excalidraw-app/collab/Collab.tsx`
- canvas-chat Portal.tsx: `/src/frontend/canvas-chat/excalidraw-app/collab/Portal.tsx`
- Socket.io Documentation: https://socket.io/docs/v4/
- Excalidraw Encryption: `@excalidraw/excalidraw/data/encryption`
