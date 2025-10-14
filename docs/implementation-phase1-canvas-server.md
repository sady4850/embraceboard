# Implementation Plan: Phase 1 - Canvas Server

## Overview

This document provides a detailed, step-by-step plan to implement the Canvas Server (Collaboration Server) - the foundation of EmbraceBoard. This is a standalone implementation that enables real-time collaboration using the Excalidraw protocol.

**Scope**: Canvas Server only (no LLM, no AI Bot, no RAG)

**Goal**: Working collaboration server that connects with existing canvas-chat frontend

**Deployment**: Railway.app

---

## Prerequisites

- Node.js 18+ installed
- Yarn package manager
- Git initialized in project root
- Basic understanding of Socket.io
- Railway.app account (free tier works)

## Design Decisions

### Why In-Memory Storage for Phase 1?

Phase 1 uses simple in-memory Map storage for:
- **Simplicity**: No database setup required for development
- **Fast Development**: Get collaboration working quickly
- **Easy Testing**: No external dependencies for local development
- **Future Migration**: Easy to add PostgreSQL+Redis later (see separate implementation plan)

**Note**: Rooms will be lost on server restart. For production persistence, see the PostgreSQL+Redis implementation plan in `docs/implementation-phase1-canvas-server-persistent.md`.

### Directory Structure Note

**Canvas Server Location**: The server code lives directly in `src/canvas-server/` (not nested under `src/canvas-server/src/`). This keeps the structure flat and simple.

**Centralized Logs**: All logs are written to the repository root `logs/` directory (`./logs/canvas-server.log`). This centralizes logs across all services for easier monitoring and log aggregation.

**Shared Scripts**: Operational scripts are located at the repository root `scripts/` directory for use across multiple services.

### Monorepo Structure Note

The existing `canvas-chat` project is a **monorepo** using Yarn workspaces:
- **Root `package.json`**: Defines workspaces for `excalidraw-app`, `packages/*`, and `examples/*`
- **Individual packages**: Each workspace has its own `package.json` (e.g., `src/frontend/canvas-chat/excalidraw-app/package.json`)
- **Shared dependencies**: Managed through Yarn workspaces at the monorepo root

For Phase 1, `canvas-server` is set up as a **standalone service** outside the monorepo structure for simplicity. If you want to integrate it into the monorepo later:
1. Move `src/canvas-server` to be a workspace in the root `package.json`
2. Update the root `package.json` workspaces array
3. Run `yarn install` from repository root
4. Adjust build commands to work within the monorepo context

For simplicity, Phase 1 treats `canvas-server` as an independent service.

---

## Architecture for Phase 1

```
┌────────────────────────────────────────┐
│         Frontend (canvas-chat)         │
│         Excalidraw + Chat UI           │
└──────────────┬─────────────────────────┘
               │
               │ Socket.io
               │ (WebSocket)
               │
┌──────────────▼─────────────────────────┐
│        Canvas Server                   │
│                                        │
│  - Socket.io WebSocket server          │
│  - Room management (in-memory)          │
│  - Participant tracking (Map)           │
│  - Message broadcasting                │
│  - End-to-end encryption passthrough   │
│                                        │
│  ┌─────────────────────────────────┐   │
│  │     In-Memory Storage          │   │
│  │  - Map<string, Room>           │   │
│  │  - Map<SocketId, Participant>  │   │
│  │  - No persistence              │   │
│  └─────────────────────────────────┘   │
└────────────────────────────────────────┘
```

---

## Project Structure

**Note**: Canvas Server code resides directly in `src/canvas-server/` and all logs are centralized in the repository root `logs/` directory.

```
embraceboard/
├── src/
│   ├── canvas-chat/                   # Existing submodule (Excalidraw frontend)
│   └── canvas-server/                 # New: Canvas Server
│       ├── server.ts                  # Main entry point
│       ├── socket-handler.ts          # Socket.io event handlers
│       ├── room-manager.ts            # Room management logic (in-memory)
│       ├── utils/
│       │   ├── validation.ts          # Input validation
│       │   └── logger.ts              # Logging utility
│       ├── types/
│       │   └── socket.types.ts        # TypeScript types
│       ├── scripts/                   # Operational scripts (root level)
│       │   ├── canvas-server-start.sh  # Start server
│       │   ├── canvas-server-stop.sh   # Stop server
│       │   ├── canvas-server-restart.sh # Restart server
│       │   ├── canvas-server-dev.sh    # Development mode
│       │   ├── canvas-server-logs.sh   # View logs
│       │   ├── canvas-server-status.sh # Server status
│       │   └── canvas-server-clean.sh  # Cleanup
│       ├── .env.example
│       ├── package.json
│       ├── tsconfig.json
│       └── README.md
├── logs/                              # Centralized logs directory
│   └── canvas-server.log              # Canvas server logs (created at runtime)
├── docs/
└── README.md
```

---

## Implementation Steps

### Step 1: Project Setup

#### 1.1 Create Project Structure

```bash
# From project root
mkdir -p src/canvas-server/{utils,types,scripts}
mkdir -p logs
cd src/canvas-server
```

#### 1.2 Initialize Node.js Project

```bash
yarn init -y
```

**Note**: This project uses **Yarn** as the package manager. While `package.json` is the standard configuration file format for Node.js projects (compatible with npm, yarn, pnpm, etc.), all package installation and script execution uses Yarn commands.

#### 1.3 Install Dependencies

```bash
yarn add express socket.io cors dotenv
yarn add -D typescript @types/node @types/express @types/cors ts-node nodemon
```

**Dependencies Explained**:
- `express`: HTTP server framework
- `socket.io`: WebSocket library
- `cors`: Cross-origin resource sharing
- `dotenv`: Environment variables
- TypeScript tooling for development

**Note**: Phase 1 uses no database dependencies - everything is in-memory for simplicity.

#### 1.4 Configure TypeScript

Create `tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "outDir": "./dist",
    "rootDir": ".",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "moduleResolution": "node"
  },
  "include": ["./**/*.ts"],
  "exclude": ["node_modules", "dist", "scripts"]
}
```

#### 1.5 Setup Package Scripts

Update `package.json`:
```json
{
  "name": "canvas-server",
  "version": "1.0.0",
  "description": "EmbraceBoard Canvas Collaboration Server",
  "main": "dist/server.js",
  "scripts": {
    "dev": "nodemon --exec ts-node server.ts",
    "build": "tsc",
    "start": "node dist/server.js",
    "lint": "tsc --noEmit"
  },
  "engines": {
    "node": ">=18.0.0"
  }
}
```

#### 1.6 Create Environment Configuration

Create `.env.example`:
```bash
# Server
PORT=3002
NODE_ENV=development

# CORS
FRONTEND_URL=http://localhost:5173

# Limits
MAX_ROOM_SIZE=50
MESSAGE_SIZE_LIMIT=5242880
```

Create `.env`:
```bash
cp .env.example .env
# Edit .env with your local values
```

#### 1.7 Add to .gitignore

Create/update `src/canvas-server/.gitignore`:
```
node_modules/
dist/
.env
*.log
.DS_Store
```

**Checkpoint**: You should be able to run `yarn dev` (will error but TS setup works)

---

### Step 2: TypeScript Types

Create `types/socket.types.ts`:
```typescript
export type SocketId = string & { __brand: 'SocketId' };

export interface Participant {
  socketId: SocketId;
  username: string;
  isAIBot: boolean;
  joinedAt: Date;
  lastActive: Date;
  userState: 'ACTIVE' | 'IDLE' | 'AWAY';
}

export interface Room {
  id: string;
  roomKey: string;
  participants: Map<SocketId, Participant>;
  createdAt: Date;
  lastActivity: Date;
}

export enum WS_SUBTYPES {
  INVALID_RESPONSE = 'INVALID_RESPONSE',
  INIT = 'SCENE_INIT',
  UPDATE = 'SCENE_UPDATE',
  MOUSE_LOCATION = 'MOUSE_LOCATION',
  IDLE_STATUS = 'IDLE_STATUS',
  USER_VISIBLE_SCENE_BOUNDS = 'USER_VISIBLE_SCENE_BOUNDS',
}

export const WS_EVENTS = {
  SERVER_VOLATILE: 'server-volatile-broadcast',
  SERVER: 'server-broadcast',
  USER_FOLLOW_CHANGE: 'user-follow',
  USER_FOLLOW_ROOM_CHANGE: 'user-follow-room-change',
} as const;

// Broadcast payload types (encrypted)
export interface BroadcastPayload {
  type: WS_SUBTYPES;
  payload: any;
}

// Note: JoinRoomData and UserFollowData interfaces removed
// Server handles room creation and participant management internally
// Frontend only sends roomId, server generates usernames and manages room state
```

**Checkpoint**: Types are defined

---

### Step 3: Room Manager (In-Memory)

Create `room-manager.ts`:
```typescript
import { Room, Participant, SocketId } from './types/socket.types';
import { logger } from './utils/logger';

export class RoomManager {
  private rooms: Map<string, Room> = new Map();
  private followers: Map<SocketId, Set<SocketId>> = new Map();

  createRoom(roomId: string, roomKey: string): Room {
    // Check if room exists
    let room = this.rooms.get(roomId);
    if (room) {
      return room;
    }

    // Create in memory only (server manages room keys internally)
    room = {
      id: roomId,
      roomKey,
      participants: new Map(),
      createdAt: new Date(),
      lastActivity: new Date(),
    };

    this.rooms.set(roomId, room);
    return room;
  }

  getRoom(roomId: string): Room | null {
    return this.rooms.get(roomId) || null;
  }

  addParticipant(
    roomId: string,
    socketId: SocketId,
    username: string,
    isAIBot: boolean = false
  ): void {
    const room = this.getRoom(roomId);
    if (!room) {
      throw new Error('Room not found');
    }

    const participant: Participant = {
      socketId,
      username,
      isAIBot,
      joinedAt: new Date(),
      lastActive: new Date(),
      userState: 'ACTIVE',
    };

    room.participants.set(socketId, participant);
    room.lastActivity = new Date();
  }

  removeParticipant(socketId: SocketId): string | null {
    // Find room by socket ID
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.participants.has(socketId)) {
        room.participants.delete(socketId);

        // Cleanup followers
        this.followers.delete(socketId);
        for (const [, followerSet] of this.followers.entries()) {
          followerSet.delete(socketId);
        }

        // If room is empty, clean up
        if (room.participants.size === 0) {
          this.rooms.delete(roomId);
        }

        return roomId;
      }
    }

    return null;
  }

  getParticipantIds(roomId: string): SocketId[] {
    const room = this.rooms.get(roomId);
    if (room) {
      return Array.from(room.participants.keys());
    }

    return [];
  }

  updateRoomActivity(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (room) {
      room.lastActivity = new Date();
    }
  }

  // Follower management
  addFollower(followedSocketId: SocketId, followerSocketId: SocketId): void {
    if (!this.followers.has(followedSocketId)) {
      this.followers.set(followedSocketId, new Set());
    }
    this.followers.get(followedSocketId)!.add(followerSocketId);
  }

  removeFollower(followedSocketId: SocketId, followerSocketId: SocketId): void {
    this.followers.get(followedSocketId)?.delete(followerSocketId);
  }

  getFollowers(socketId: SocketId): SocketId[] {
    return Array.from(this.followers.get(socketId) || []);
  }

  // Simple cleanup for old rooms (in-memory only)
  cleanupOldRooms(): void {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000); // 24 hours ago

    for (const [roomId, room] of this.rooms.entries()) {
      if (room.lastActivity < cutoff) {
        this.rooms.delete(roomId);
      }
    }

    logger.debug('Cleaned up old rooms');
  }
}

export const roomManager = new RoomManager();
```

**Checkpoint**: Room management logic is complete

---

### Step 5: Socket Event Handlers


Create `socket-handler.ts`:
```typescript
import { Server, Socket } from 'socket.io';
import { roomManager } from './room-manager';
import { SocketId, WS_EVENTS } from './types/socket.types';
import { isValidRoomId, generateRoomKey, isWithinMessageLimit } from './utils/validation';
import { logger } from './utils/logger';

const MAX_ROOM_SIZE = Number(process.env.MAX_ROOM_SIZE || 50);

export function setupSocketHandlers(io: Server) {
  io.on('connection', (socket: Socket) => {
    logger.info(`Client connected: ${socket.id}`);

    // Tell client to join room
    socket.emit('init-room');

    // Handle room join (frontend sends only roomId)
    socket.on('join-room', (roomId: string) => {
      try {
        // Validate room ID
        if (!isValidRoomId(roomId)) {
          socket.emit('error', { message: 'Invalid room ID' });
          return;
        }

        // Enforce room size limit before adding the participant
        const existingRoom = roomManager.getRoom(roomId);
        if (existingRoom && roomManager.getParticipantIds(roomId).length >= MAX_ROOM_SIZE) {
          socket.emit('error', { message: 'Room is full' });
          return;
        }

        // Get or create room (server generates roomKey internally)
        let room = existingRoom;
        if (!room) {
          const roomKey = generateRoomKey(); // Server generates secure room key
          room = roomManager.createRoom(roomId, roomKey);
          logger.info(`Room ${roomId} created by ${socket.id} with server-generated key`);
        }

        // Join Socket.io room
        socket.join(roomId);

        // Add participant (server generates username)
        const username = `User-${socket.id.substring(0, 4)}`;
        roomManager.addParticipant(
          roomId,
          socket.id as SocketId,
          username,
          false // Not an AI bot
        );

        // Get all participants
        const participantIds = roomManager.getParticipantIds(roomId);

        // If first user in room
        if (participantIds.length === 1) {
          socket.emit('first-in-room');
          logger.info(`${socket.id} (${username}) is first in room ${roomId}`);
        } else {
          // Notify others about new user
          socket.to(roomId).emit('new-user', socket.id);
          logger.info(`${socket.id} (${username}) joined room ${roomId}`);
        }

        // Broadcast updated participant list
        io.to(roomId).emit('room-user-change', participantIds);
      } catch (error) {
        logger.error('Error joining room:', error);
        socket.emit('error', { message: 'Failed to join room' });
      }
    });

    // Handle scene broadcasts (non-volatile)
    socket.on(
      'server-broadcast',
      (roomId: string, encryptedData: ArrayBuffer, iv: Uint8Array) => {
        try {
          // Verify membership
          if (!socket.rooms.has(roomId)) {
            logger.warn(`${socket.id} tried to broadcast to ${roomId} without membership`);
            return;
          }

          if (!isWithinMessageLimit(encryptedData)) {
            logger.warn(`${socket.id} attempted to send payload over MESSAGE_SIZE_LIMIT`);
            return;
          }

          // Broadcast to all other participants
          socket.to(roomId).emit('client-broadcast', encryptedData, iv);

          // Update room activity (in-memory)
          roomManager.updateRoomActivity(roomId);

          logger.debug(`Broadcast from ${socket.id} to room ${roomId}`);
        } catch (error) {
          logger.error('Error in server-broadcast:', error);
        }
      }
    );

    // Handle volatile broadcasts (cursors, selections)
    socket.on(
      'server-volatile-broadcast',
      (roomId: string, encryptedData: ArrayBuffer, iv: Uint8Array) => {
        if (!socket.rooms.has(roomId)) {
          return;
        }

        if (!isWithinMessageLimit(encryptedData)) {
          return;
        }

        socket.volatile.to(roomId).emit('client-broadcast', encryptedData, iv);
      }
    );

    // Handle user follow
    socket.on(WS_EVENTS.USER_FOLLOW_CHANGE, ({ action, followedSocketId }) => {
      if (action === 'FOLLOW') {
        roomManager.addFollower(followedSocketId, socket.id as SocketId);
      } else {
        roomManager.removeFollower(followedSocketId, socket.id as SocketId);
      }

      // Notify followed user
      const followers = roomManager.getFollowers(followedSocketId);
      io.to(followedSocketId).emit(WS_EVENTS.USER_FOLLOW_ROOM_CHANGE, followers);

      logger.debug(`${socket.id} ${action} ${followedSocketId}`);
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      logger.info(`Client disconnected: ${socket.id}`);

      try {
        const roomId = roomManager.removeParticipant(socket.id as SocketId);

        if (roomId) {
          // Get updated participant list
          const participantIds = roomManager.getParticipantIds(roomId);

          // Broadcast to remaining participants
          io.to(roomId).emit('room-user-change', participantIds);

          logger.info(`${socket.id} left room ${roomId}`);
        }
      } catch (error) {
        logger.error('Error handling disconnect:', error);
      }
    });
  });
}
```

**Checkpoint**: Socket handlers are implemented

---

### Step 6: Utilities

Update the helpers so validation covers message-size enforcement and logging always writes to `logs/canvas-server.log`, regardless of how the server is started.

Create `utils/validation.ts`:
```typescript
import { randomBytes } from 'crypto';

export function isValidRoomId(roomId: string): boolean {
  // Room ID should be 10-20 characters, base64-like
  return /^[A-Za-z0-9_-]{10,20}$/.test(roomId);
}

export function generateRoomKey(): string {
  // Generate a secure random room key (32 characters, hex uppercase)
  return randomBytes(16).toString('hex').toUpperCase();
}

export function isWithinMessageLimit(payload: ArrayBuffer): boolean {
  const limit = Number(process.env.MESSAGE_SIZE_LIMIT || 5_242_880);
  return payload.byteLength <= limit;
}
```

Create `utils/logger.ts`:
```typescript
import { appendFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LOG_DIR = join(__dirname, '..', '..', '..', 'logs');
const LOG_FILE = join(LOG_DIR, 'canvas-server.log');

function ensureLogDir(): void {
  if (!existsSync(LOG_DIR)) {
    mkdirSync(LOG_DIR, { recursive: true });
  }
}

class Logger {
  private shouldLog(level: LogLevel): boolean {
    const levels: LogLevel[] = ['debug', 'info', 'warn', 'error'];
    const currentLevel = (process.env.LOG_LEVEL || 'info') as LogLevel;
    return levels.indexOf(level) >= levels.indexOf(currentLevel);
  }

  private write(level: LogLevel, message: string, args: any[]): void {
    ensureLogDir();
    const formatted = `[${level.toUpperCase()}] ${message} ${args
      .map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
      .join(' ')}\n`;
    appendFileSync(LOG_FILE, formatted);
  }

  debug(message: string, ...args: any[]): void {
    if (this.shouldLog('debug')) {
      this.write('debug', message, args);
    }
  }

  info(message: string, ...args: any[]): void {
    if (this.shouldLog('info')) {
      this.write('info', message, args);
    }
  }

  warn(message: string, ...args: any[]): void {
    if (this.shouldLog('warn')) {
      this.write('warn', message, args);
    }
  }

  error(message: string, ...args: any[]): void {
    if (this.shouldLog('error')) {
      this.write('error', message, args);
    }
  }
}

export const logger = new Logger();
```

**Checkpoint**: Utilities are ready

---

### Step 7: Operational Scripts


Create operational scripts in the root `scripts/` directory for managing the server.

#### 6.1 Create scripts directory

```bash
# From project root
mkdir -p scripts
```

#### 6.2 Create canvas-server-start.sh

Create `scripts/canvas-server-start.sh`:
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"
PID_FILE="$CANVAS_SERVER_DIR/.canvas-server.pid"
LOG_FILE="$SCRIPT_DIR/../logs/canvas-server.log"

# Ensure logs directory exists
mkdir -p "$SCRIPT_DIR/../logs"

cd "$CANVAS_SERVER_DIR"

# Check if already running
if [ -f "$PID_FILE" ]; then
  PID=$(cat "$PID_FILE")
  if ps -p "$PID" > /dev/null 2>&1; then
    echo "❌ Canvas Server is already running (PID: $PID)"
    exit 1
  else
    echo "⚠️  Removing stale PID file"
    rm "$PID_FILE"
  fi
fi

# Build and start
echo "🔨 Building Canvas Server..."
yarn build

echo "🚀 Starting Canvas Server..."
nohup node dist/server.js > "$LOG_FILE" 2>&1 &
PID=$!
echo $PID > "$PID_FILE"

# Wait a moment and check if still running
sleep 2
if ps -p "$PID" > /dev/null 2>&1; then
  echo "✅ Canvas Server started successfully (PID: $PID)"
  echo "📝 Logs: $LOG_FILE"
else
  echo "❌ Canvas Server failed to start. Check logs: $LOG_FILE"
  rm "$PID_FILE"
  exit 1
fi
```

#### 6.3 Create canvas-server-stop.sh

Create `scripts/canvas-server-stop.sh`:
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"
PID_FILE="$CANVAS_SERVER_DIR/.canvas-server.pid"

if [ ! -f "$PID_FILE" ]; then
  echo "❌ Canvas Server is not running (no PID file found)"
  exit 1
fi

PID=$(cat "$PID_FILE")

if ! ps -p "$PID" > /dev/null 2>&1; then
  echo "⚠️  Process $PID is not running. Removing stale PID file."
  rm "$PID_FILE"
  exit 0
fi

echo "🛑 Stopping Canvas Server (PID: $PID)..."
kill -TERM "$PID"

# Wait for graceful shutdown (max 10 seconds)
for i in {1..10}; do
  if ! ps -p "$PID" > /dev/null 2>&1; then
    echo "✅ Canvas Server stopped successfully"
    rm "$PID_FILE"
    exit 0
  fi
  sleep 1
done

# Force kill if still running
echo "⚠️  Forcing shutdown..."
kill -KILL "$PID" 2>/dev/null || true
rm "$PID_FILE"
echo "✅ Canvas Server stopped (forced)"
```

#### 6.4 Create canvas-server-restart.sh

Create `scripts/canvas-server-restart.sh`:
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🔄 Restarting Canvas Server..."

# Stop if running
if [ -f "$SCRIPT_DIR/../src/canvas-server/.canvas-server.pid" ]; then
  "$SCRIPT_DIR/canvas-server-stop.sh"
  sleep 1
fi

# Start
"$SCRIPT_DIR/canvas-server-start.sh"
```

#### 6.5 Create canvas-server-dev.sh

Create `scripts/canvas-server-dev.sh`:
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"

# Ensure logs directory exists
mkdir -p "$SCRIPT_DIR/../logs"

cd "$CANVAS_SERVER_DIR"

echo "🔧 Starting Canvas Server in development mode..."
echo "📝 Press Ctrl+C to stop"

yarn dev
```

#### 6.6 Create canvas-server-logs.sh

Create `scripts/canvas-server-logs.sh`:
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_FILE="$SCRIPT_DIR/../logs/canvas-server.log"

if [ ! -f "$LOG_FILE" ]; then
  echo "❌ Log file not found: $LOG_FILE"
  exit 1
fi

# Follow logs with -f flag, otherwise just cat
if [ "$1" = "-f" ] || [ "$1" = "--follow" ]; then
  echo "📝 Following logs (Ctrl+C to stop)..."
  tail -f "$LOG_FILE"
else
  echo "📝 Showing last 50 lines (use -f to follow)..."
  tail -n 50 "$LOG_FILE"
fi
```

#### 6.7 Create canvas-server-status.sh

Create `scripts/canvas-server-status.sh`:
```bash
#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"
PID_FILE="$CANVAS_SERVER_DIR/.canvas-server.pid"

echo "Canvas Server Status:"
echo "===================="

if [ ! -f "$PID_FILE" ]; then
  echo "Status: ❌ Not running"
  exit 0
fi

PID=$(cat "$PID_FILE")

if ps -p "$PID" > /dev/null 2>&1; then
  echo "Status: ✅ Running"
  echo "PID: $PID"

  # Get process info
  if command -v ps &> /dev/null; then
    echo "Uptime: $(ps -p "$PID" -o etime= | tr -d ' ')"
    echo "Memory: $(ps -p "$PID" -o rss= | awk '{printf "%.1f MB", $1/1024}')"
    echo "CPU: $(ps -p "$PID" -o %cpu= | tr -d ' ')%"
  fi

  # Check if server is responding
  if command -v curl &> /dev/null; then
    echo ""
    echo "Checking health endpoint..."
    if curl -s http://localhost:3002/health > /dev/null 2>&1; then
      echo "Health: ✅ Responding"
    else
      echo "Health: ⚠️  Not responding"
    fi
  fi
else
  echo "Status: ❌ Not running (stale PID file)"
  rm "$PID_FILE"
fi
```

#### 6.8 Create canvas-server-clean.sh

Create `scripts/canvas-server-clean.sh`:
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"

cd "$CANVAS_SERVER_DIR"

echo "🧹 Cleaning Canvas Server..."

# Stop server if running
if [ -f "$CANVAS_SERVER_DIR/.canvas-server.pid" ]; then
  "$SCRIPT_DIR/canvas-server-stop.sh" || true
fi

# Clean build artifacts
echo "Removing dist/..."
rm -rf dist/

# Clean logs (only canvas-server logs)
echo "Removing canvas-server logs..."
rm -f "$SCRIPT_DIR/../logs/canvas-server.log"

# Clean PID file
rm -f .canvas-server.pid

# Optionally clean node_modules (with confirmation)
if [ "$1" = "--full" ]; then
  read -p "Remove node_modules? (y/N) " -n 1 -r
  echo
  if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "Removing node_modules/..."
    rm -rf node_modules/
    echo "Run 'yarn install' to reinstall dependencies"
  fi
fi

echo "✅ Cleanup complete"
```

#### 6.9 Make scripts executable

```bash
chmod +x scripts/canvas-server-*.sh
```

#### 6.10 Update .gitignore

Create `src/canvas-server/.gitignore`:
```
node_modules/
dist/
.env
.DS_Store
.canvas-server.pid
```

Update repository root `.gitignore` to include logs:
```
# Add to root .gitignore
logs/
*.log
```

#### 6.11 Add scripts to package.json

Update `package.json` to include script shortcuts:
```json
{
  "scripts": {
    "dev": "nodemon --exec ts-node src/server.ts",
    "build": "tsc",
    "start": "node dist/server.js",
    "lint": "tsc --noEmit",
    "server:start": "./scripts/canvas-server-start.sh",
    "server:stop": "./scripts/canvas-server-stop.sh",
    "server:restart": "./scripts/canvas-server-restart.sh",
    "server:status": "./scripts/canvas-server-status.sh",
    "server:logs": "./scripts/canvas-server-logs.sh",
    "server:clean": "./scripts/canvas-server-clean.sh"
  }
}
```

#### Usage Examples

```bash
# Development mode (with auto-reload)
yarn dev
# OR
./scripts/canvas-server-dev.sh

# Frontend dev
./scripts/canvas-chat-dev-start.sh    # Start Excalidraw dev server (background)
./scripts/canvas-chat-dev-stop.sh     # Stop Excalidraw dev server
./scripts/canvas-chat-dev-restart.sh  # Restart Excalidraw dev server

# Production / background mode
./scripts/canvas-server-start.sh      # Start server in background
./scripts/canvas-server-status.sh     # Check if running
./scripts/canvas-server-logs.sh       # View logs
./scripts/canvas-server-logs.sh -f    # Follow logs
./scripts/canvas-server-restart.sh    # Restart server
./scripts/canvas-server-stop.sh       # Stop server

# Combined helpers
./scripts/canvas-stack-start.sh       # Start server + frontend, open browser
./scripts/canvas-stack-stop.sh        # Stop both services
./scripts/canvas-stack-restart.sh     # Restart both services

# Cleanup
./scripts/canvas-server-clean.sh            # Clean build artifacts and logs
./scripts/canvas-server-clean.sh --full     # Also remove node_modules

# Via yarn
yarn server:start
yarn server:stop
yarn server:status
```

**Checkpoint**: Operational scripts are ready

---

### Step 7: Main Server


Create `server.ts`:
```typescript
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import { setupSocketHandlers } from './socket-handler';
import { roomManager } from './room-manager';
import { logger } from './utils/logger';

dotenv.config();

const app = express();
const httpServer = createServer(app);

// CORS configuration
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true,
}));

app.use(express.json());

// Socket.io server
const io = new Server(httpServer, {
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  },
  transports: ['websocket', 'polling'],
  pingTimeout: 60000,
  pingInterval: 25000,
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// Metrics endpoint (simple)
app.get('/metrics', (req, res) => {
  const rooms = io.sockets.adapter.rooms;
  const connectedSockets = io.sockets.sockets.size;

  res.json({
    connectedSockets,
    activeRooms: rooms.size,
    timestamp: new Date().toISOString(),
  });
});

// Setup Socket.io handlers
setupSocketHandlers(io);

// Cleanup old rooms every hour (in-memory only)
setInterval(() => {
  roomManager.cleanupOldRooms();
}, 60 * 60 * 1000);

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully...');
  httpServer.close(() => {
    logger.info('Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully...');
  httpServer.close(() => {
    logger.info('Server closed');
    process.exit(0);
  });
});

// Start server
const PORT = parseInt(process.env.PORT || '3002');

function startServer() {
  // Start HTTP server (no database initialization needed for Phase 1)
  httpServer.listen(PORT, () => {
    logger.info(`✅ Canvas Server listening on port ${PORT}`);
    logger.info(`   WebSocket URL: ws://localhost:${PORT}`);
    logger.info(`   HTTP URL: http://localhost:${PORT}`);
    logger.info(`   Environment: ${process.env.NODE_ENV}`);
    logger.info(`   Storage: In-Memory (Phase 1)`);
  });
}

startServer();
```

**Checkpoint**: Server is ready to run

---

### Step 8: Local Testing


#### 8.1 Test Endpoints

```bash
# Health check
curl http://localhost:3002/health

# Metrics
curl http://localhost:3002/metrics
```

#### 8.2 Test with Frontend

Update `src/frontend/canvas-chat/.env.development`:
```
VITE_APP_WS_SERVER_URL=http://localhost:3002
```

**Important**: The frontend sends only `roomId` in the `join-room` event. Server handles room creation and participant management internally:
```typescript
// Frontend sends:
socket.emit('join-room', roomId);

// Server handles:
// - Room creation (if needed)
// - Room key generation
// - Participant username generation
// - Room state management
```

Start frontend:
```bash
cd src/frontend/canvas-chat
yarn dev
```

Navigate to `http://localhost:5173` and click "Share" → "Start Session"

**Note**: The frontend sends only `roomId` in the `join-room` event. The server handles room creation and key generation internally, so no frontend changes are needed.

**Checkpoint**: Server works locally

---

### Step 9: Deployment Preparation


#### 9.1 Create Railway Configuration

Create `railway.json` in `src/canvas-server/`:
```json
{
  "$schema": "https://railway.app/railway.schema.json",
  "build": {
    "builder": "NIXPACKS",
    "buildCommand": "yarn build"
  },
  "deploy": {
    "startCommand": "yarn start",
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 10
  }
}
```

#### 9.2 Create Procfile (Alternative)

Create `Procfile` in `src/canvas-server/`:
```
web: yarn start
```

#### 9.3 Update package.json for Production

Ensure these scripts exist:
```json
{
  "scripts": {
    "build": "tsc",
    "start": "node dist/server.js",
    "postinstall": "yarn build"
  }
}
```

**Note**: Phase 1 uses in-memory storage only, so no database plugins are needed for Railway deployment.

#### 9.4 Create README

Create `README.md` in `src/canvas-server/`:
```markdown
# Canvas Server

Collaboration server for EmbraceBoard.

## Environment Variables

Required (Phase 1 - In-Memory):
- `PORT` - Server port (default: 3002)
- `FRONTEND_URL` - Frontend URL for CORS

**Note**: Phase 1 uses in-memory storage only - no database configuration needed.

Optional:
- `NODE_ENV` - Environment (development/production)
- `LOG_LEVEL` - Logging level (debug/info/warn/error)

## Local Development

1. Install dependencies: `yarn install`
2. Copy `.env.example` to `.env` and configure
3. Create logs directory: `mkdir -p ../../logs` (from src/canvas-server/)
4. Run: `yarn dev`

## Logs

All logs are written to `../../logs/canvas-server.log` (repository root `logs/` directory).

View logs:
```bash
./scripts/canvas-server-logs.sh         # Last 50 lines
./scripts/canvas-server-logs.sh -f      # Follow logs in real-time
```

## Deployment

Deployed on Railway.app with:
- No database plugins needed (in-memory storage)
- Automatic deploys from main branch
```

**Checkpoint**: Ready for deployment

---

### Step 10: Deploy to Railway


#### 10.1 Create Railway Account

1. Go to https://railway.app
2. Sign up with GitHub
3. Verify email

#### 10.2 Create New Project

1. Click "New Project"
2. Select "Deploy from GitHub repo"
3. Connect your GitHub account
4. Select `embraceboard` repository
5. Railway will detect the project

#### 10.3 Configure Build Path

Since Canvas Server is in a subdirectory:

1. Go to project settings
2. Click "Settings" tab
3. Set **Root Directory**: `src/canvas-server`
4. Set **Build Command**: `yarn install && yarn build`
5. Set **Start Command**: `yarn start`

#### 10.4 Configure Environment Variables

In project settings, add:
```
PORT=3002
NODE_ENV=production
FRONTEND_URL=https://your-frontend-domain.com
LOG_LEVEL=info
MAX_ROOM_SIZE=50
```

**Note**: Phase 1 uses no databases, so no PostgreSQL or Redis plugins are needed.

#### 10.5 Deploy

1. Railway will automatically deploy on push to main
2. Or click "Deploy" button manually
3. Monitor logs in Railway dashboard

#### 10.6 Get Deployment URL

1. Go to "Settings" → "Networking"
2. Click "Generate Domain"
3. Railway will provide a URL like: `canvas-server-production.up.railway.app`
4. Copy this URL

#### 10.7 Configure Frontend

Update frontend environment to use Railway URL:

In `src/frontend/canvas-chat/.env.production`:
```
VITE_APP_WS_SERVER_URL=https://canvas-server-production.up.railway.app
```

#### 10.8 Test Production Deployment

```bash
# Health check
curl https://canvas-server-production.up.railway.app/health

# Expected response:
# {"status":"healthy","timestamp":"...","uptime":123}
```

Test WebSocket connection from frontend:
1. Deploy frontend to Vercel/Netlify
2. Navigate to your frontend URL
3. Click "Share" → "Start Session"
4. Open in two tabs - verify collaboration works

**Note**: Since this is in-memory storage, rooms will be lost on server restarts. For persistence, upgrade to the PostgreSQL+Redis version in `implementation-phase1-canvas-server-persistent.md`.

**Checkpoint**: Successfully deployed to Railway! 🎉

---

## Verification Checklist

- [ ] Local development works
- [ ] WebSocket connections established
- [ ] Room creation works
- [ ] Multiple users can join same room
- [ ] Scene updates broadcast correctly
- [ ] User presence tracking works
- [ ] Disconnect cleanup works
- [ ] Health endpoint responds
- [ ] Metrics endpoint responds
- [ ] Railway deployment successful
- [ ] Production WebSocket works
- [ ] CORS configured correctly
- [ ] Frontend_can connect to production

---

## Troubleshooting

### Issue: Socket.io connection fails
- Check CORS settings in `server.ts`
- Verify `FRONTEND_URL` in `.env`
- Check browser console for errors
- Verify WebSocket is not blocked by firewall

### Issue: Railway deployment fails
- Check build logs in Railway dashboard
- Verify `package.json` scripts are correct
- Ensure `tsconfig.json` is present
- Check environment variables are set

### Issue: Room state lost on refresh
- This is expected behavior for Phase 1 (in-memory storage)
- Upgrade to persistent version in `implementation-phase1-canvas-server-persistent.md` for room persistence

### Issue: Server won't start
- Check if port 3002 is already in use: `lsof -i :3002`
- Verify Node.js version is 18+: `node --version`
- Check logs in Railway dashboard for deployment issues

---

## Next Steps

After Canvas Server is deployed and tested:

1. **Phase 2**: Implement LLM Service
   - Chat endpoints
   - OpenAI integration
   - Conversation management

2. **Phase 3**: Implement AI Bot Service
   - Bot as collaborator client
   - Command execution
   - Integration with Canvas Server

3. **Phase 4**: Implement RAG Service
   - Document upload
   - Vector embeddings
   - Semantic search

4. **Optional**: Upgrade to persistent storage using `implementation-phase1-canvas-server-persistent.md`

---

## Monitoring & Maintenance

### Key Metrics to Monitor
- Active connections (Socket.io)
- Active rooms
- API response times
- Error rates
- Memory usage

### Railway Dashboard
- View logs: Railway dashboard → Logs tab
- View metrics: Railway dashboard → Metrics tab
- Set up alerts: Railway dashboard → Settings → Alerts

### Maintenance Tasks
- Weekly: Check error logs
- Monthly: Monitor room cleanup (in-memory only)
- As needed: Update dependencies

---

## Cost Estimation (Railway Free Tier)

- **Phase 1 (In-Memory)**: $0/month for low traffic
- Compute: $0.000463/GB-hour
- Estimated: $0-5/month for low traffic

**Note**: For production use with persistence, upgrade to Phase 1 Persistent version which uses PostgreSQL + Redis (~$5-10/month)

---

## Success Criteria

✅ Canvas Server deployed to Railway
✅ Real-time collaboration works
✅ Multiple users can connect
✅ Scene updates broadcast in real-time
✅ In-memory storage works correctly
✅ Health checks passing
✅ Frontend integration successful
✅ Rooms are cleaned up after 24 hours of inactivity

---

**You have completed Phase 1 (In-Memory)!** 🎉

The Canvas Server is now live with in-memory storage. For production use with persistence, upgrade to the PostgreSQL+Redis version in `implementation-phase1-canvas-server-persistent.md`.
