# LLM Service Implementation Plan - Phase 2 (Revised)

## Critical Issues Addressed

This revision addresses:
1. **SSE Authentication**: Query-string token auth (EventSource can't send headers)
2. **Auth Architecture**: Using `@clerk/express` middleware (not direct SDK)
3. **Stream Cancellation**: Added DELETE endpoint for immediate cleanup
4. **Request/Response Schemas**: Strict validation with zod
5. **Missing Scripts**: Added logs.sh, clean.sh, restart.sh, dev.sh
6. **Modern OpenAI Models**: Use OpenAI Responses API models (e.g., gpt-4.1 / gpt-4.1-mini or gpt-4o / gpt-4o-mini)
7. **Build Reliability**: Always rebuild on restart
8. **Input Validation**: Size limits (413 for oversize)
9. **Observability**: Request IDs, structured logging, audit trails

## Overview
Implement the LLM Service as a **stateless** Node.js/TypeScript Express API that integrates with:
- **Clerk Authentication** via `@clerk/express` middleware
- **OpenAI Responses API** for LLM capabilities and streaming
- **Zod** for request/response validation
- **In-memory session storage** (no Redis/PostgreSQL for now)
- **Service management scripts** for easy dev/prod operations

## Architecture Summary

**Service Location**: `src/llm-service/` (new directory)

**Technology Stack**:
- Node.js 18+ + TypeScript
- Express.js 5.x for HTTP/SSE
- `@clerk/express` middleware for auth
- OpenAI SDK (Responses API) for LLM integration
- Zod for schema validation
- jsonwebtoken for SSE access tokens
- **In-memory storage** (Map-based, like canvas-server)

## Authentication Flow

### Using @clerk/express Middleware
```typescript
// middleware/auth.ts
import { ClerkExpressRequireAuth } from '@clerk/express';
import { Request, Response, NextFunction } from 'express';

// Clerk auth middleware (handles JWT verification)
export const requireAuth = ClerkExpressRequireAuth();

// Extract and validate userId from req.auth
export function attachUserId(req: Request, res: Response, next: NextFunction) {
  if (!req.auth?.userId) {
    return res.status(401).json({
      success: false,
      code: 'MISSING_TOKEN',
      error: 'User not authenticated',
      requestId: req.id
    });
  }

  req.userId = req.auth.userId;
  next();
}

// Combined middleware
export const authenticate = [requireAuth, attachUserId];

// Global error handler for Clerk errors (in server.ts)
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err.name === 'ClerkAuthenticationError') {
    return res.status(401).json({
      success: false,
      code: 'INVALID_TOKEN',
      error: err.message || 'Authentication failed',
      requestId: req.id
    });
  }
  next(err);
});
```

### SSE Authentication Problem & Solution

**Problem**: EventSource cannot send custom headers (`Authorization: Bearer`).

**Solution**: Short-lived access token in query string.

```typescript
// Frontend: Initialize stream
const initResponse = await fetch(`${LLM_BASE_URL}/v1/chat/exec/stream/init`, {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${await getToken()}`,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ plan, message, ... })
});

const { streamId, accessToken } = await initResponse.json();
// accessToken: JWT with 2-min TTL, scoped to streamId

// Connect SSE with token in query
const eventSource = new EventSource(
  `${LLM_BASE_URL}/v1/chat/exec/stream/${streamId}?access_token=${accessToken}`
);
```

**Backend: Generate Stream Access Token**
```typescript
import jwt from 'jsonwebtoken';

// In POST /v1/chat/exec/stream/init
const accessToken = jwt.sign(
  {
    streamId,
    userId,
    type: 'stream_access',
    aud: 'llm-sse', // Audience claim
    iat: Math.floor(Date.now() / 1000)
  },
  process.env.STREAM_TOKEN_SECRET!,
  { expiresIn: '2m' } // Short TTL for security
);

return res.json({
  success: true,
  streamId,
  accessToken, // Send to client for SSE connection
  message: 'Stream initialized',
  requestId: req.id
});
```

**Backend: Validate SSE Query Token**
```typescript
// middleware/stream-auth.ts
import jwt from 'jsonwebtoken';

export function requireStreamToken(req, res, next) {
  const token = req.query.access_token as string;
  const { streamId } = req.params;

  if (!token) {
    return res.status(401).json({
      success: false,
      code: 'MISSING_STREAM_TOKEN',
      error: 'Access token required',
      requestId: req.id
    });
  }

  try {
    const payload = jwt.verify(token, process.env.STREAM_TOKEN_SECRET!, {
      audience: 'llm-sse' // Verify audience claim
    }) as any;

    // Validate token matches streamId
    if (payload.streamId !== streamId) {
      throw new Error('Token streamId mismatch');
    }

    req.userId = payload.userId;
    req.streamId = streamId;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      code: 'INVALID_STREAM_TOKEN',
      error: 'Invalid or expired stream token',
      requestId: req.id
    });
  }
}
```

### SSE Endpoint Skeleton (Responses API)

```typescript
// routes/chat.ts - GET /v1/chat/exec/stream/:streamId
router.get(
  '/exec/stream/:streamId',
  requireStreamToken,
  acquireStreamSlot,
  async (req: Request, res: Response) => {
    const { streamId } = req.params;
    const userId = req.userId!;

    // Get stream context
    const context = sessionManager.getStreamContext(streamId);
    if (!context) {
      return res.status(404).json({
        success: false,
        code: 'STREAM_NOT_FOUND',
        error: 'Stream not found or expired',
        requestId: req.id
      });
    }

    // Ownership check
    if (context.userId !== userId) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        error: 'Not authorized to access this stream',
        requestId: req.id
      });
    }

    // Set SSE headers (+ ensure CORS allows your frontend origin)
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering

    // Send initial connected event
    res.write('event: connected\ndata: {}\n\n');

    // Heartbeat every 15s to keep connection alive
    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 15000);

    // Cleanup function
    const cleanup = () => {
      clearInterval(heartbeat);
      sessionManager.deleteStreamContext(streamId);
      if (!res.writableEnded) {
        res.end();
      }
    };

    // Handle client disconnect
    req.on('close', () => {
      logger.info('SSE client disconnected', { streamId, userId, requestId: req.id });
      cleanup();
    });

    try {
      // Abort controller to cancel upstream on disconnect
      const controller = new AbortController();
      req.on('close', () => controller.abort());

      // Prepare Responses API input (messages → input)
      const input = [
        ...(context.plan.system ? [{ role: 'system', content: context.plan.system }] : []),
        ...context.plan.messages.map((m: any) => ({ role: m.role, content: m.content }))
      ];

      // Start OpenAI Responses streaming
      const stream = await openai.responses.create({
        model: process.env.OPENAI_RESPONSES_MODEL_EXEC || 'gpt-4o',
        input,
        max_output_tokens: parseInt(process.env.OPENAI_MAX_OUTPUT_TOKENS || '4096', 10),
        stream: true
      }, {
        signal: controller.signal // Pass signal in options parameter
      });

      // Map Responses stream events to SSE events
      for await (const event of stream) {
        switch (event.type) {
          case 'response.output_text.delta': {
            const text = event.delta;
            res.write(`event: token\ndata: ${JSON.stringify({ content: text })}\n\n`);
            break;
          }
          case 'response.refusal.delta': {
            // Optional: surface refusal/ineligibility to client
            res.write(`event: refusal\ndata: ${JSON.stringify({ content: event.delta })}\n\n`);
            break;
          }
          case 'response.tool_call.started': {
            res.write(`event: toolCallStart\ndata: ${JSON.stringify({ id: event.id, name: event.name })}\n\n`);
            break;
          }
          case 'response.tool_call.delta': {
            res.write(`event: toolCallDelta\ndata: ${JSON.stringify({ id: event.id, argumentsDelta: event.delta })}\n\n`);
            break;
          }
          case 'response.tool_call.completed': {
            res.write(`event: toolCallEnd\ndata: ${JSON.stringify({ id: event.id, result: event.result })}\n\n`);
            break;
          }
          case 'response.completed': {
            res.write('event: done\ndata: {}\n\n');
            break;
          }
          case 'error': {
            res.write(`event: error\ndata: ${JSON.stringify({ error: event.error?.message || 'Stream error' })}\n\n`);
            break;
          }
          default:
            // Ignore other event types or add debugging if needed
            break;
        }
      }

      cleanup();
    } catch (error) {
      logger.error('SSE stream error', { streamId, userId, error, requestId: req.id });
      res.write(`event: error\ndata: ${JSON.stringify({ error: 'Stream error' })}\n\n`);
      cleanup();
    }
  }
);
```

## API Endpoints (v1 Versioned)

### Versioning Strategy
All endpoints prefixed with `/v1` for future compatibility.

### Public Endpoints (No Auth)
- `GET /health` - Liveness check (always 200 OK)
- `GET /ready` - Readiness check (validates OpenAI API key / minimal Responses API call)

### Protected Endpoints (Require Clerk JWT via Authorization header)
- `POST /v1/chat/plan` - Plan message execution
- `POST /v1/chat/execute` - Non-streaming execution
- `POST /v1/chat/exec/stream/init` - Initialize streaming (returns streamId + accessToken)
- `DELETE /v1/chat/history/:sessionId` - Clear conversation history

### Stream Endpoints (Require stream access token via query string)
- `GET /v1/chat/exec/stream/:streamId?access_token=<jwt>` - SSE streaming (Responses API)
- `DELETE /v1/chat/exec/stream/:streamId` - Cancel active stream (requires Clerk JWT)

### Stream Cancellation Endpoint

```typescript
// routes/chat.ts - DELETE /v1/chat/exec/stream/:streamId
router.delete(
  '/exec/stream/:streamId',
  authenticate, // Requires Clerk JWT
  async (req: Request, res: Response) => {
    const { streamId } = req.params;
    const userId = req.userId!;

    // Get stream context
    const context = sessionManager.getStreamContext(streamId);
    if (!context) {
      return res.status(404).json({
        success: false,
        code: 'STREAM_NOT_FOUND',
        error: 'Stream not found or expired',
        requestId: req.id
      });
    }

    // Ownership check
    if (context.userId !== userId) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        error: 'Not authorized to cancel this stream',
        requestId: req.id
      });
    }

    // Cancel stream
    sessionManager.deleteStreamContext(streamId);

    logger.info('Stream cancelled', { streamId, userId, requestId: req.id });

    return res.json({
      success: true,
      message: 'Stream cancelled',
      requestId: req.id
    });
  }
);
```

### Optional: Idempotency Support

For production environments, consider adding `Idempotency-Key` header support to prevent duplicate executions:

```typescript
// middleware/idempotency.ts
import { Request, Response, NextFunction } from 'express';

interface IdempotencyRecord {
  response: any;
  createdAt: number;
}

class IdempotencyStore {
  private store = new Map<string, IdempotencyRecord>();
  private readonly ttlMs = 24 * 60 * 60 * 1000; // 24 hours

  constructor() {
    // Cleanup expired keys every hour
    setInterval(() => this.cleanup(), 60 * 60 * 1000);
  }

  get(key: string): any | undefined {
    const record = this.store.get(key);
    if (!record) return undefined;

    if (Date.now() - record.createdAt > this.ttlMs) {
      this.store.delete(key);
      return undefined;
    }

    return record.response;
  }

  set(key: string, response: any): void {
    this.store.set(key, {
      response,
      createdAt: Date.now()
    });
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [key, record] of this.store.entries()) {
      if (now - record.createdAt > this.ttlMs) {
        this.store.delete(key);
      }
    }
  }
}

const idempotencyStore = new IdempotencyStore();

export function checkIdempotency(req: Request, res: Response, next: NextFunction) {
  const idempotencyKey = req.headers['idempotency-key'] as string;

  if (!idempotencyKey) {
    return next();
  }

  const key = `${req.userId}:${idempotencyKey}`;
  const cachedResponse = idempotencyStore.get(key);

  if (cachedResponse) {
    logger.info('Idempotent request detected', {
      userId: req.userId,
      idempotencyKey,
      requestId: req.id
    });
    return res.status(200).json(cachedResponse);
  }

  // Store original res.json
  const originalJson = res.json.bind(res);

  // Override res.json to cache successful responses
  res.json = function(body: any) {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      idempotencyStore.set(key, body);
    }
    return originalJson(body);
  };

  next();
}
```

**Usage**: Apply to POST /v1/chat/execute endpoint:
```typescript
router.post('/execute', authenticate, checkIdempotency, validateRequest(ExecuteRequestSchema), executeHandler);
```

## Frontend Changes Required

### 1. Update `useChatStream.ts` Interface

**File**: `src/frontend/canvas-chat/excalidraw-app/hooks/useChatStream.ts`

Add `getToken` to props interface:
```typescript
export interface UseChatStreamProps {
  excalidrawAPI: ExcalidrawImperativeAPI;
  onMessagesUpdate: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  onError: (error: string | null) => void;
  generateSnapshots: (needsSnapshot?: boolean) => Promise<{
    fullCanvas?: string;
    selection?: string;
    thumbnail?: string;
    thumbnailHash?: string;
  }>;
  getToken: () => Promise<string | null>;  // NEW
}
```

### 2. Update Fetch Calls to Include Auth Headers

Update all fetch calls in `useChatStream.ts`:

**Lines to update**:
- Line 88: `/v1/chat/plan` (was `/api/chat/plan`)
- Line 258: `/v1/chat/exec/stream/init` (was `/api/chat/exec/stream/init`)
- Line 661: `/v1/chat/execute` (was `/api/chat/execute`)

**Pattern**:
```typescript
const token = await getToken();
const headers: HeadersInit = {
  'Content-Type': 'application/json'
};

if (token) {
  headers['Authorization'] = `Bearer ${token}`;
}

const response = await fetch(`${LLM_BASE_URL}/v1/chat/plan`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ message, sessionId: 'default' })
});
```

### 3. Update `ChatPanel.tsx` to Pass `getToken`

**File**: `src/frontend/canvas-chat/excalidraw-app/components/ChatPanel.tsx`

```typescript
import { useAuth } from '@clerk/clerk-react';

export const ChatPanel = ({ ... }) => {
  const { getToken } = useAuth();

  const {
    sendMessage,
    isLoading,
    loadingPhase,
    streamingState,
    cleanupStreaming
  } = useChatStream({
    excalidrawAPI,
    onMessagesUpdate: setMessages,
    onError: setError,
    generateSnapshots,
    getToken  // NEW: Pass getToken function
  });

  // ... rest of component
};
```

## Backend Implementation Structure

```
src/llm-service/
├── server.ts                    # Express server entry point
├── middleware/
│   ├── auth.ts                  # Clerk JWT verification
│   ├── stream-auth.ts           # SSE token verification
│   ├── request-id.ts            # Request ID middleware
│   ├── rate-limit.ts            # Rate limiting
│   └── cors.ts                  # CORS configuration
├── routes/
│   ├── health.ts                # GET /health, /ready
│   └── chat.ts                  # All /v1/chat/* endpoints
├── services/
│   ├── openai.service.ts        # OpenAI Responses API integration
│   ├── planning.service.ts      # Message planning (Responses API)
│   ├── streaming.service.ts     # SSE streaming management (Responses API)
│   └── session-manager.ts       # In-memory session storage
├── utils/
│   ├── logger.ts                # Structured logging
│   └── validation.ts            # Zod schema validation
├── types/
│   ├── index.ts                 # TypeScript types
│   ├── schemas.ts               # Zod schemas
│   └── express.d.ts             # Express type augmentation
├── .env                         # Environment variables (gitignored)
├── .env.example                 # Environment template
├── package.json                 # Dependencies
├── tsconfig.json                # TypeScript config
├── Procfile                     # Railway deployment
├── railway.json                 # Railway config
└── README.md                    # Service documentation
```

## In-Memory Storage (Simple Maps)

```typescript
// services/session-manager.ts
export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  metadata?: Record<string, any>;
}

export interface StreamContext {
  streamId: string;
  userId: string;
  plan: any;
  message: string;
  canvasContext: any;
  snapshots: any;
  roomId?: string;
  roomKey?: string;
  createdAt: string;
  expiresAt: string;
}

class SessionManager {
  // User sessions: userId -> sessionId -> messages[]
  private sessions = new Map<string, Map<string, Message[]>>();

  // Stream contexts: streamId -> context
  private streamContexts = new Map<string, StreamContext>();

  // Cleanup expired streams every 60 seconds
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpiredStreams();
    }, 60000);
  }

  // Session methods
  getMessages(userId: string, sessionId: string): Message[] {
    return this.sessions.get(userId)?.get(sessionId) || [];
  }

  addMessage(userId: string, sessionId: string, message: Message): void {
    if (!this.sessions.has(userId)) {
      this.sessions.set(userId, new Map());
    }

    const userSessions = this.sessions.get(userId)!;
    if (!userSessions.has(sessionId)) {
      userSessions.set(sessionId, []);
    }

    const messages = userSessions.get(sessionId)!;
    messages.push(message);

    // Enforce message cap
    const MAX_MESSAGES_PER_SESSION = parseInt(
      process.env.MAX_MESSAGES_PER_SESSION || '100',
      10
    );
    while (messages.length > MAX_MESSAGES_PER_SESSION) {
      messages.shift(); // Remove oldest message
    }
  }

  clearSession(userId: string, sessionId: string): void {
    this.sessions.get(userId)?.delete(sessionId);
  }

  // Stream context methods
  createStreamContext(context: Omit<StreamContext, 'expiresAt'>): void {
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString(); // 5 min TTL
    this.streamContexts.set(context.streamId, { ...context, expiresAt });
  }

  getStreamContext(streamId: string): StreamContext | undefined {
    const context = this.streamContexts.get(streamId);
    if (context && new Date(context.expiresAt) < new Date()) {
      this.streamContexts.delete(streamId);
      return undefined;
    }
    return context;
  }

  deleteStreamContext(streamId: string): void {
    this.streamContexts.delete(streamId);
  }

  private cleanupExpiredStreams(): void {
    const now = new Date();
    for (const [streamId, context] of this.streamContexts.entries()) {
      if (new Date(context.expiresAt) < now) {
        this.streamContexts.delete(streamId);
      }
    }
  }

  shutdown(): void {
    clearInterval(this.cleanupInterval);
  }
}

export const sessionManager = new SessionManager();
```

## Service Management Scripts

### Root-Level Scripts (`./scripts/`)

**New Scripts to Create**:
- `llm-service-start.sh` - Start LLM service
- `llm-service-stop.sh` - Stop LLM service
- `llm-service-restart.sh` - Restart LLM service
- `llm-service-dev.sh` - Dev mode with auto-reload
- `llm-service-status.sh` - Check service status
- `llm-service-logs.sh` - View/follow logs
- `llm-service-clean.sh` - Clean build artifacts

**Updated Scripts**:
- `canvas-stack-start.sh` - Start ALL services (canvas-server + llm-service)
- `canvas-stack-stop.sh` - Stop ALL services
- `canvas-stack-restart.sh` - Restart ALL services
- `canvas-stack-status.sh` - Status of ALL services

### Script Examples

#### `./scripts/llm-service-start.sh`
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVICE_DIR="$PROJECT_ROOT/src/llm-service"
LOG_DIR="$PROJECT_ROOT/logs"
PID_FILE="$LOG_DIR/llm-service.pid"
LOG_FILE="$LOG_DIR/llm-service.log"

# Create logs directory
mkdir -p "$LOG_DIR"

# Check if already running
if [ -f "$PID_FILE" ]; then
  PID=$(cat "$PID_FILE")
  if ps -p "$PID" > /dev/null 2>&1; then
    echo "⚠️  LLM service is already running (PID: $PID)"
    exit 1
  else
    rm -f "$PID_FILE"
  fi
fi

# Build if needed
cd "$SERVICE_DIR"
if [ ! -d "dist" ]; then
  echo "📦 Building llm-service..."
  yarn build
fi

# Start server
echo "🚀 Starting llm-service..."
nohup node dist/server.js > "$LOG_FILE" 2>&1 &
echo $! > "$PID_FILE"

# Wait a moment and check if it's running
sleep 2
if ps -p $(cat "$PID_FILE") > /dev/null 2>&1; then
  echo "✅ LLM service started successfully (PID: $(cat "$PID_FILE"))"
  echo "   Port: 3001"
  echo "   Logs: tail -f $LOG_FILE"
else
  echo "❌ LLM service failed to start. Check logs: $LOG_FILE"
  rm -f "$PID_FILE"
  exit 1
fi
```

#### `./scripts/llm-service-stop.sh`
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="$PROJECT_ROOT/logs"
PID_FILE="$LOG_DIR/llm-service.pid"

if [ ! -f "$PID_FILE" ]; then
  echo "⚠️  LLM service is not running (no PID file)"
  exit 0
fi

PID=$(cat "$PID_FILE")

if ! ps -p "$PID" > /dev/null 2>&1; then
  echo "⚠️  LLM service is not running (stale PID file)"
  rm -f "$PID_FILE"
  exit 0
fi

echo "🛑 Stopping llm-service (PID: $PID)..."
kill "$PID"

# Wait for graceful shutdown (max 10 seconds)
for i in {1..10}; do
  if ! ps -p "$PID" > /dev/null 2>&1; then
    echo "✅ LLM service stopped"
    rm -f "$PID_FILE"
    exit 0
  fi
  sleep 1
done

# Force kill if still running
if ps -p "$PID" > /dev/null 2>&1; then
  echo "⚠️  Force killing llm-service..."
  kill -9 "$PID"
  sleep 1
fi

rm -f "$PID_FILE"
echo "✅ LLM service stopped"
```

#### `./scripts/llm-service-status.sh`
```bash
#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="$PROJECT_ROOT/logs"
PID_FILE="$LOG_DIR/llm-service.pid"

echo "LLM Service Status"
echo "=================="

if [ ! -f "$PID_FILE" ]; then
  echo "Status: ❌ Not running"
  exit 1
fi

PID=$(cat "$PID_FILE")

if ! ps -p "$PID" > /dev/null 2>&1; then
  echo "Status: ❌ Not running (stale PID file)"
  rm -f "$PID_FILE"
  exit 1
fi

# Get process info
UPTIME=$(ps -o etime= -p "$PID" | tr -d ' ')
MEM=$(ps -o rss= -p "$PID" | awk '{printf "%.1f MB", $1/1024}')

echo "Status: ✅ Running"
echo "PID: $PID"
echo "Uptime: $UPTIME"
echo "Memory: $MEM"
echo "Port: 3001"
echo "Logs: $LOG_DIR/llm-service.log"
```

#### `./scripts/canvas-stack-start.sh`
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🚀 Starting EmbraceBoard Stack"
echo "=============================="
echo ""

# Start canvas-server
echo "Starting canvas-server..."
"$SCRIPT_DIR/canvas-server-start.sh"
echo ""

# Start llm-service
echo "Starting llm-service..."
"$SCRIPT_DIR/llm-service-start.sh"
echo ""

echo "✅ EmbraceBoard Stack started"
echo ""
echo "Run './scripts/canvas-stack-status.sh' to check service status"
```

#### `./scripts/canvas-stack-status.sh`
```bash
#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "EmbraceBoard Stack Status"
echo "========================="
echo ""

"$SCRIPT_DIR/canvas-server-status.sh"
echo ""
"$SCRIPT_DIR/llm-service-status.sh"
```

## Request ID & Observability

### Request ID Middleware
```typescript
// middleware/request-id.ts
import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';

export function requestId(req: Request, res: Response, next: NextFunction) {
  req.id = req.headers['x-request-id'] as string || randomUUID();
  res.setHeader('X-Request-ID', req.id);
  next();
}
```

### Express Type Augmentation

```typescript
// types/express.d.ts
declare global {
  namespace Express {
    interface Request {
      id: string;
      userId?: string;
      streamId?: string;
      auth?: {
        userId?: string;
        sessionId?: string;
      };
    }
  }
}

export {};
```

### Structured Logger
```typescript
// utils/logger.ts
type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  requestId?: string;
  userId?: string;
  [key: string]: any;
}

class Logger {
  private logLevel: LogLevel = (process.env.LOG_LEVEL as LogLevel) || 'info';

  private log(level: LogLevel, message: string, meta?: Record<string, any>) {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...meta
    };
    console.log(JSON.stringify(entry));
  }

  info(message: string, meta?: Record<string, any>) {
    this.log('info', message, meta);
  }

  warn(message: string, meta?: Record<string, any>) {
    this.log('warn', message, meta);
  }

  error(message: string, meta?: Record<string, any>) {
    this.log('error', message, meta);
  }
}

export const logger = new Logger();
```

## Rate Limiting (In-Memory)

```typescript
// middleware/rate-limit.ts
import { Request, Response, NextFunction } from 'express';

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

class RateLimiter {
  private limits = new Map<string, RateLimitEntry>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests?: number, windowMs?: number) {
    this.maxRequests = maxRequests ?? 20;
    this.windowMs = windowMs ?? 60 * 1000;
    setInterval(() => this.cleanup(), 60 * 1000);
  }

  check(userId: string): { allowed: boolean; retryAfter?: number } {
    const now = Date.now();
    const entry = this.limits.get(userId);

    if (!entry || now > entry.resetAt) {
      this.limits.set(userId, {
        count: 1,
        resetAt: now + this.windowMs
      });
      return { allowed: true };
    }

    if (entry.count >= this.maxRequests) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      return { allowed: false, retryAfter };
    }

    entry.count++;
    return { allowed: true };
  }

  private cleanup() {
    const now = Date.now();
    for (const [userId, entry] of this.limits.entries()) {
      if (now > entry.resetAt) {
        this.limits.delete(userId);
      }
    }
  }
}

// Create rate limiters with env-driven config
const chatRateLimiter = new RateLimiter(
  parseInt(process.env.RATE_LIMIT_CHAT_PER_MIN || '20', 10),
  60 * 1000
);

const streamRateLimiter = new RateLimiter(
  parseInt(process.env.RATE_LIMIT_STREAM_PER_MIN || '10', 10),
  60 * 1000
);

export function rateLimitChat(req: Request, res: Response, next: NextFunction) {
  const userId = req.userId!;
  const { allowed, retryAfter } = chatRateLimiter.check(userId);

  if (!allowed) {
    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      error: 'Too many requests',
      requestId: req.id,
      details: { retryAfter }
    });
  }

  next();
}

export function rateLimitStream(req: Request, res: Response, next: NextFunction) {
  const userId = req.userId!;
  const { allowed, retryAfter } = streamRateLimiter.check(userId);

  if (!allowed) {
    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      error: 'Too many stream requests',
      requestId: req.id,
      details: { retryAfter }
    });
  }

  next();
}
```

### SSE Event Contract

- `connected`: initial connection acknowledgement
- `token`: incremental output text `{ content }`
- `refusal`: incremental refusal text `{ content }` (optional)
- `toolCallStart`: tool call start `{ id, name }`
- `toolCallDelta`: tool call arguments delta `{ id, argumentsDelta }`
- `toolCallEnd`: tool call result `{ id, result }`
- `done`: model finished (end-of-stream)
- `error`: error with `{ error }`

### CORS Notes (SSE)

```typescript
// middleware/cors.ts
import cors from 'cors';

export const corsMiddleware = cors({
  origin: process.env.FRONTEND_URL,
  credentials: false,
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-ID']
});

// Ensure corsMiddleware applies to the SSE route too (before route handlers)
app.use(corsMiddleware);
```

## Concurrency Guard (Active Streams Per User)

```typescript
// middleware/concurrency.ts
import { Request, Response, NextFunction } from 'express';

class ConcurrencyCounter {
  private counts = new Map<string, number>();
  private readonly max: number;

  constructor(max = 1) {
    this.max = max;
  }

  tryAcquire(userId: string): boolean {
    const cur = this.counts.get(userId) || 0;
    if (cur >= this.max) return false;
    this.counts.set(userId, cur + 1);
    return true;
  }

  release(userId: string) {
    const cur = this.counts.get(userId) || 0;
    if (cur <= 1) this.counts.delete(userId);
    else this.counts.set(userId, cur - 1);
  }
}

const maxConcurrent = parseInt(process.env.MAX_CONCURRENT_STREAMS_PER_USER || '1', 10);
export const streamConcurrency = new ConcurrencyCounter(maxConcurrent);

export function acquireStreamSlot(req: Request, res: Response, next: NextFunction) {
  const userId = req.userId!;
  if (!streamConcurrency.tryAcquire(userId)) {
    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      error: 'Too many concurrent streams',
      requestId: req.id
    });
  }

  // Release on response close/end
  const release = () => streamConcurrency.release(userId);
  res.on('close', release);
  res.on('finish', release);
  next();
}
```

Apply `acquireStreamSlot` to the SSE route before starting the stream.

## Request/Response Schemas (Zod)

```typescript
// types/schemas.ts
import { z } from 'zod';

// Error codes
export const ErrorCode = z.enum([
  'MISSING_TOKEN',
  'INVALID_TOKEN',
  'MISSING_STREAM_TOKEN',
  'INVALID_STREAM_TOKEN',
  'FORBIDDEN',
  'RATE_LIMITED',
  'PROVIDER_ERROR',
  'BAD_REQUEST',
  'STREAM_NOT_FOUND',
  'STREAM_EXPIRED',
  'VALIDATION_ERROR',
  'INTERNAL_ERROR',
  'SNAPSHOT_TOO_LARGE',
  'MESSAGE_TOO_LONG',
  'TOO_MANY_ELEMENTS'
]);

// Input limits
const MAX_MESSAGE_LENGTH = 10000;
const MAX_SNAPSHOT_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_CANVAS_ELEMENTS = 50;

// Plan request schema
export const PlanRequestSchema = z.object({
  message: z.string().min(1).max(MAX_MESSAGE_LENGTH),
  sessionId: z.string().default('default')
});

// Execute request schema
export const ExecuteRequestSchema = z.object({
  plan: z.object({
    useRAG: z.boolean(),
    needsSnapshot: z.boolean(),
    tools: z.array(z.string()).optional()
  }),
  message: z.string().min(1).max(MAX_MESSAGE_LENGTH),
  sessionId: z.string().default('default'),
  canvasContext: z.object({
    elements: z.array(z.any()).max(MAX_CANVAS_ELEMENTS),
    selection: z.object({
      selectedElementIds: z.record(z.boolean()),
      count: z.number()
    })
  }),
  snapshots: z.object({
    fullCanvas: z.string().refine(
      (val) => {
        // Calculate actual byte size of base64 string
        const padding = val.endsWith('==') ? 2 : val.endsWith('=') ? 1 : 0;
        const bytes = Math.ceil((val.length * 3) / 4) - padding;
        return bytes <= MAX_SNAPSHOT_SIZE;
      },
      { message: `Snapshot must be less than ${MAX_SNAPSHOT_SIZE} bytes` }
    ).optional(),
    selection: z.string().refine(
      (val) => {
        const padding = val.endsWith('==') ? 2 : val.endsWith('=') ? 1 : 0;
        const bytes = Math.ceil((val.length * 3) / 4) - padding;
        return bytes <= MAX_SNAPSHOT_SIZE;
      },
      { message: `Selection snapshot must be less than ${MAX_SNAPSHOT_SIZE} bytes` }
    ).optional(),
    thumbnail: z.string().refine(
      (val) => {
        const padding = val.endsWith('==') ? 2 : val.endsWith('=') ? 1 : 0;
        const bytes = Math.ceil((val.length * 3) / 4) - padding;
        return bytes <= MAX_SNAPSHOT_SIZE;
      },
      { message: `Thumbnail must be less than ${MAX_SNAPSHOT_SIZE} bytes` }
    ).optional(),
    thumbnailHash: z.string().optional()
  }).optional(),
  roomId: z.string().optional(),
  roomKey: z.string().optional()
});

// Validation middleware
export function validateRequest(schema: z.ZodSchema) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          error: 'Request validation failed',
          requestId: req.id,
          details: {
            issues: err.errors.map(e => ({
              path: e.path.join('.'),
              message: e.message
            }))
          }
        });
      }
      next(err);
    }
  };
}
```

## Missing Scripts

### `./scripts/llm-service-logs.sh`
```bash
#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_FILE="$PROJECT_ROOT/logs/llm-service.log"

if [ ! -f "$LOG_FILE" ]; then
  echo "⚠️  No log file found: $LOG_FILE"
  exit 1
fi

if [ "$1" == "-f" ] || [ "$1" == "--follow" ]; then
  echo "📋 Following llm-service logs (Ctrl+C to stop)..."
  tail -f "$LOG_FILE"
elif [ "$1" == "-n" ] && [ -n "$2" ]; then
  tail -n "$2" "$LOG_FILE"
else
  echo "📋 Last 50 lines of llm-service logs:"
  tail -n 50 "$LOG_FILE"
fi
```

### `./scripts/llm-service-clean.sh`
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVICE_DIR="$PROJECT_ROOT/src/llm-service"

cd "$SERVICE_DIR"

echo "🧹 Cleaning llm-service build artifacts..."

if [ -d "dist" ]; then
  rm -rf dist
  echo "  ✓ Removed dist/"
fi

if [ "$1" == "--all" ] || [ "$1" == "-a" ]; then
  if [ -d "node_modules" ]; then
    rm -rf node_modules
    echo "  ✓ Removed node_modules/"
  fi
fi

echo "✅ Clean complete"
```

### `./scripts/llm-service-restart.sh`
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🔄 Restarting llm-service..."

# Stop service
"$SCRIPT_DIR/llm-service-stop.sh"

# Rebuild (always)
cd "$SCRIPT_DIR/../src/llm-service"
echo "📦 Rebuilding..."
yarn build

# Start service
"$SCRIPT_DIR/llm-service-start.sh"

echo "✅ llm-service restarted"
```

### `./scripts/llm-service-dev.sh`
```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVICE_DIR="$PROJECT_ROOT/src/llm-service"

cd "$SERVICE_DIR"

echo "🚀 Starting llm-service in development mode..."
echo "📝 Auto-reload enabled (nodemon)"
echo ""

yarn dev
```

## Environment Variables (Updated)

### LLM Service (.env.example)
```bash
# Server Configuration
PORT=3001
NODE_ENV=development

# Clerk Authentication
CLERK_SECRET_KEY=sk_test_...
# CLERK_PUBLISHABLE_KEY not needed server-side

# Stream Token Secret (generate with: openssl rand -hex 32)
STREAM_TOKEN_SECRET=your-secret-key-here

# OpenAI Configuration (Responses API)
OPENAI_API_KEY=sk-...
# Default models: choose 4.1/4.1-mini or 4o/4o-mini
OPENAI_RESPONSES_MODEL_EXEC=gpt-4o
OPENAI_RESPONSES_MODEL_PLAN=gpt-4o-mini
OPENAI_MAX_OUTPUT_TOKENS=4096

# CORS Configuration
FRONTEND_URL=http://localhost:5173

# Logging
LOG_LEVEL=info

# Stream Configuration
STREAM_TTL_MINUTES=5

# Rate Limiting (per user)
RATE_LIMIT_CHAT_PER_MIN=20
RATE_LIMIT_STREAM_PER_MIN=10

# Session Limits
MAX_MESSAGES_PER_SESSION=100

# Concurrency (active streams per user)
MAX_CONCURRENT_STREAMS_PER_USER=1
```

### Frontend Updates (.env.development)
```bash
# Existing variables...
VITE_LLM_BASE_URL=http://localhost:3001
```

## Dependencies

### package.json
```json
{
  "name": "llm-service",
  "version": "1.0.0",
  "description": "EmbraceBoard LLM Service with OpenAI Integration",
  "main": "dist/server.js",
  "scripts": {
    "dev": "nodemon --exec ts-node server.ts",
    "build": "tsc",
    "start": "node dist/server.js",
    "lint": "tsc --noEmit",
    "postinstall": "yarn build"
  },
  "engines": {
    "node": ">=18.0.0"
  },
  "keywords": [
    "llm",
    "openai",
    "clerk",
    "authentication"
  ],
  "author": "",
  "license": "MIT",
  "dependencies": {
    "@clerk/express": "^1.0.0",
    "express": "^5.1.0",
    "openai": ">=4.30.0",
    "dotenv": "^17.2.3",
    "cors": "^2.8.5",
    "zod": "^3.23.0",
    "jsonwebtoken": "^9.0.2"
  },
  "devDependencies": {
    "@types/express": "^5.0.3",
    "@types/cors": "^2.8.19",
    "@types/node": "^24.7.1",
    "@types/jsonwebtoken": "^9.0.5",
    "typescript": "^5.9.3",
    "ts-node": "^10.9.2",
    "nodemon": "^3.1.10"
  }
}
```

### tsconfig.json
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "lib": ["ES2022"],
    "outDir": "./dist",
    "rootDir": "./",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "moduleResolution": "node"
  },
  "include": ["**/*.ts"],
  "exclude": ["node_modules", "dist"]
}
```

## Implementation Steps

### Phase 1: Project Setup & Scripting ⏱️ 1-2 hours
1. Create `src/llm-service/` directory structure
2. Initialize `package.json` with dependencies
3. Configure `tsconfig.json`
4. Create `.env.example` file
5. **Create service scripts** (`llm-service-*.sh`)
6. **Update stack scripts** (`canvas-stack-*.sh`)
7. Make all scripts executable (`chmod +x`)
8. Test script execution (start, stop, status)

### Phase 2: Basic Server & Auth ⏱️ 2-3 hours
1. Create Express server (`server.ts`)
2. Install and configure `@clerk/express`
3. Implement auth middleware (`middleware/auth.ts`)
4. Implement CORS middleware (`middleware/cors.ts`)
5. Implement `/health` and `/ready` endpoints (public)
6. Test server startup with scripts
7. Test auth with Clerk tokens (Postman/curl)

### Phase 3: In-Memory Storage ⏱️ 1-2 hours
1. Implement `SessionManager` class (`services/session-manager.ts`)
2. Add session storage (userId → sessionId → messages)
3. Add stream context storage (streamId → context)
4. Implement TTL cleanup for stream contexts
5. Add graceful shutdown handling
6. Unit test storage operations

### Phase 4: Planning Endpoint ⏱️ 2-3 hours
1. Implement planning service (`services/planning.service.ts`)
2. Configure OpenAI SDK (Responses API) for planning model
3. Create planning prompt template
4. Implement `POST /v1/chat/plan` endpoint (protected)
5. Validate request body
6. Test planning with sample messages

### Phase 5: Non-Streaming Execution (Responses API) ⏱️ 3-4 hours
1. Implement OpenAI service (`services/openai.service.ts`)
2. Configure OpenAI SDK (Responses API) for execution model
3. Define canvas manipulation tools (Responses API tools)
4. Implement `POST /v1/chat/execute` endpoint (protected)
5. Integrate with session manager
6. Handle OpenAI tool calls
7. Test with canvas context

### Phase 6: Frontend Integration ⏱️ 2-3 hours
1. Update `useChatStream.ts` interface to accept `getToken`
2. Add Authorization headers to all fetch calls:
   - `/v1/chat/plan`
   - `/v1/chat/exec/stream/init`
   - `/v1/chat/execute`
3. Update `ChatPanel.tsx` to use `useAuth()` and pass `getToken`
4. Test end-to-end with authenticated requests
5. Handle auth errors gracefully

### Phase 7: Streaming Support (Responses API) ⏱️ 4-5 hours
1. Implement streaming service (`services/streaming.service.ts`)
2. Implement `POST /v1/chat/exec/stream/init` endpoint
3. Implement SSE endpoint `GET /v1/chat/exec/stream/:streamId`
4. Stream context creation and retrieval
5. OpenAI Responses streaming handling
6. SSE event formatting (phase, message, token, toolCallStart, toolCallEnd, final, close)
7. Test streaming with frontend EventSource

### Phase 8: Error Handling & Validation ⏱️ 2-3 hours
1. Input validation utility (`utils/validation.ts`)
2. Consistent error response format
3. Auth error handling (401)
4. OpenAI API error handling
5. Stream timeout handling
6. Logging system (`utils/logger.ts`)

### Phase 9: Testing & Documentation ⏱️ 2-3 hours
1. Manual testing with all endpoints
2. Test auth flow (valid token, expired token, no token)
3. Test planning + execution + streaming
4. Test session history and clearing
5. Test graceful shutdown
6. Write service README.md
7. Document API endpoints

### Phase 10: Railway Deployment ⏱️ 1-2 hours
1. Create `Procfile` for Railway
2. Create `railway.json` config
3. Set environment variables in Railway dashboard
4. Deploy to Railway
5. Test production endpoints
6. Monitor logs

**Total Estimated Time**: 20-30 hours

## Service Management Usage

### Development Workflow
```bash
# Install dependencies
cd src/llm-service
yarn install

# Start all services
./scripts/canvas-stack-start.sh

# Check status
./scripts/canvas-stack-status.sh

# View LLM service logs
./scripts/llm-service-logs.sh -f

# Restart just LLM service
./scripts/llm-service-restart.sh

# Stop all services
./scripts/canvas-stack-stop.sh
```

### Production Workflow (Railway)
```bash
# Automatic start via Procfile
# Manual operations via Railway CLI or dashboard
```

## Known Limitations (Phase 2)

⚠️ **In-Memory Storage**:
- Conversation history lost on restart
- No persistence between sessions
- Single-server only (no horizontal scaling)
- Stream contexts expire after 5 minutes (auto-cleanup)
- No conversation backup/export

⚠️ **Authentication**:
- Relies on Clerk service availability
- No offline mode
- Token expiration requires frontend refresh

⚠️ **Rate Limiting**:
- Simple in-memory counter (resets on restart)
- No distributed rate limiting

**Solution**: Add Redis + PostgreSQL in Phase 3 for:
- Persistent conversation history
- Distributed stream state
- Persistent rate limiting
- Multi-server deployment support

## Success Criteria (Revised)

### Critical Fixes
- ✅ SSE auth via query-string access token (EventSource limitation solved)
- ✅ `@clerk/express` middleware (not direct SDK)
- ✅ Stream cancellation endpoint (DELETE /v1/chat/exec/stream/:streamId)
- ✅ Request/response schemas validated with Zod
- ✅ OpenAI Responses API used for planning + execution
- ✅ All scripts present (logs, clean, restart, dev)
- ✅ Always rebuild on restart
- ✅ Input size limits enforced (413 for oversize)

### Core Functionality
- ✅ All endpoints versioned (/v1)
- ✅ Frontend can authenticate and send messages
- ✅ OpenAI integration working with planning + execution (Responses API)
- ✅ SSE streaming with heartbeat
- ✅ In-memory session storage with message cap
- ✅ Rate limiting (20 req/min, 10 streams/min)

### Observability
- ✅ Request IDs on all responses (X-Request-ID header)
- ✅ Structured JSON logging
- ✅ Error code taxonomy
- ✅ Audit trails (userId, requestId in logs)

### Operations
- ✅ Service management scripts functional
- ✅ Stack scripts manage all services
- ✅ Graceful shutdown handling
- ✅ Ready for Railway deployment
- ✅ Documentation complete

### Security
- ✅ Short-lived stream tokens (2-min TTL)
- ✅ Token scoped to streamId
- ✅ CORS restricted to FRONTEND_URL
- ✅ No PII/snapshots in logs (hash only)

## Next Phase Preview (Phase 3)

When ready to add persistence and scale:
- **Redis** for distributed stream state and rate limiting
- **PostgreSQL** for persistent conversation history
- **RAG Service** integration for document Q&A
- **AI Bot Service** for canvas manipulation as collaborator
- **Vector Database** for document embeddings
- Multi-server deployment support
- Advanced rate limiting (per-user, per-endpoint)
- Webhook integration for Clerk user lifecycle
- Conversation export/import
- Analytics and usage tracking
