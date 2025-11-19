# MCP Server Phase 1 - Setup & Testing Guide

This guide covers Phase 1 implementation: MCP server + Internal API (no OpenAI integration).

## What Was Implemented

Phase 1 includes:

1. **Shared Contracts Package** (`packages/mcp-contracts`)
   - Zod schemas for validation
   - TypeScript types for Excalidraw elements
   - Tool contracts (single source of truth)

2. **MCP Server** (`src/mcp-server`)
   - CLI tool that connects via MCP protocol (stdio)
   - Registers `list_elements` tool
   - Forwards requests to llm-service internal API
   - Room-scoped (configured with `--room-id` at startup)

3. **LLM Service Extensions** (`src/llm-service`)
   - Scene mirror service (in-memory element/viewport storage)
   - Element filter service (filtering pipeline)
   - Internal HTTP API (`/internal/bot/:roomId/list-elements`)
   - Authentication middleware (X-Internal-Token)

## Architecture

```
External MCP Clients (Claude Desktop/Code)
  ↓
mcp-server (stdio, room-scoped)
  ↓ HTTP POST /internal/bot/:roomId/list-elements
  ↓ X-Internal-Token: <secret>
llm-service
  ↓
scene-mirror-service (in-memory)
element-filter-service (filtering logic)
```

## Prerequisites

- Node.js >= 18
- Canvas application running
- Room ID from canvas URL

## Setup Steps

### 1. Install Dependencies

```bash
# Install contracts package
cd packages/mcp-contracts
npm install
npm run build

# Install mcp-server
cd ../../src/mcp-server
npm install
npm run build

# Install/update llm-service
cd ../llm-service
npm install
```

### 2. Configure llm-service

Edit `src/llm-service/.env`:

```bash
# Add these new variables
INTERNAL_API_TOKEN=your-secure-token-here

# MCP tool integration (planner/executor)
# MCP_SERVER_URL is required once the planner can select MCP tools.
MCP_SERVER_URL=http://localhost:4000
MCP_SERVER_LABEL=embraceboard
MCP_SERVER_TOKEN=

# Scene mirror configuration (optional, defaults shown)
MAX_ELEMENTS_PER_ROOM=10000
MAX_VIEWPORTS_PER_ROOM=100
VIEWPORT_TTL_SECONDS=30
ROOM_INACTIVITY_TIMEOUT_MINUTES=60
```

**Generate a secure token:**
```bash
openssl rand -hex 32
```

### 3. Configure mcp-server

Create `src/mcp-server/.env`:

```bash
LLM_INTERNAL_BASE_URL=http://localhost:3001
LLM_INTERNAL_TOKEN=<same-token-as-llm-service>
LLM_INTERNAL_TIMEOUT_MS=2000
LOG_LEVEL=info
```

### 4. Start Services

```bash
# Terminal 1: Start llm-service
cd src/llm-service
npm run dev

# Terminal 2: Test mcp-server
cd src/mcp-server
node dist/index.js --room-id <your-room-id>
```

## Testing Phase 1

### Getting a Room ID

1. Open canvas in browser: `http://localhost:5173`
2. Observe URL: `http://localhost:5173/#room=90af65367ee9ffcfadad,jSmqkew7B5YufU2RsGwjlQ`
3. Extract room ID (portion before comma): `90af65367ee9ffcfadad`

### Option 1: Manual Testing (HTTP API)

You can test the internal API directly using curl:

```bash
# Set variables
ROOM_ID="90af65367ee9ffcfadad"
TOKEN="your-internal-token"

# Test with empty room (should return 404 - room not ready)
curl -X POST http://localhost:3001/internal/bot/$ROOM_ID/list-elements \
  -H "Content-Type: application/json" \
  -H "X-Internal-Token: $TOKEN" \
  -d '{}'

# Initialize room with test data (see "Populating Test Data" section)

# Test without filters (returns all known elements)
curl -X POST http://localhost:3001/internal/bot/$ROOM_ID/list-elements \
  -H "Content-Type: application/json" \
  -H "X-Internal-Token: $TOKEN" \
  -d '{}' | jq

# Test with filters
curl -X POST http://localhost:3001/internal/bot/$ROOM_ID/list-elements \
  -H "Content-Type: application/json" \
  -H "X-Internal-Token: $TOKEN" \
  -d '{
    "filter": {
      "type": ["rectangle", "text"]
    }
  }' | jq

# Viewport tagging:
# Keep the canvas open and move/pan shortly before re-running the request;
# response.usedViewport + elements[].isInViewport will reflect the last viewer bounds.
```

### Option 2: MCP Client Testing (Claude Desktop/Code)

Configure MCP client to connect to mcp-server:

**Claude Desktop** (`~/Library/Application Support/Claude/claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "canvas": {
      "command": "node",
      "args": [
        "/absolute/path/to/embraceboard/src/mcp-server/dist/index.js",
        "--room-id",
        "90af65367ee9ffcfadad"
      ],
      "env": {
        "LLM_INTERNAL_BASE_URL": "http://localhost:3001",
        "LLM_INTERNAL_TOKEN": "your-internal-token"
      }
    }
  }
}
```

**Claude Code** (`.claude/settings/mcp.json`):
```json
{
  "mcpServers": {
    "canvas": {
      "command": "node",
      "args": [
        "/absolute/path/to/embraceboard/src/mcp-server/dist/index.js",
        "--room-id",
        "90af65367ee9ffcfadad"
      ],
      "env": {
        "LLM_INTERNAL_BASE_URL": "http://localhost:3001",
        "LLM_INTERNAL_TOKEN": "your-internal-token"
      }
    }
  }
}
```

Restart Claude Desktop/Code and test:
```
User: "List all elements on my canvas"
Claude: [calls list_elements tool]
```

## Automatic Bot Connection (Live Canvas Data)

The bot client automatically connects to the canvas when invited, no manual setup required!

### How It Works

1. **User opens chat panel in canvas** → Frontend calls `/v1/ai/register`
2. **Backend registers bot** → Stores roomId and roomKey
3. **Bot connects via Socket.io** → Joins canvas-server
4. **Bot receives encrypted messages** → SCENE_INIT, SCENE_UPDATE, USER_VISIBLE_SCENE_BOUNDS
5. **Bot decrypts with roomKey** → AES-128-GCM decryption
6. **Scene mirror gets populated** → Real-time canvas data!
7. **MCP queries work** → Returns live elements!

### Configuration Required

Add these to `src/llm-service/.env`:

```bash
# Canvas Server URL (where bot connects via Socket.io)
CANVAS_SERVER_URL=http://localhost:3002

# Bot reconnection settings
BOT_RECONNECT_ATTEMPTS=5
BOT_RECONNECT_DELAY_MS=1000
```

### Testing the Bot Connection

1. **Start all services:**
   ```bash
   # Terminal 1: canvas-server
   cd /path/to/canvas-server && npm start

   # Terminal 2: llm-service
   cd src/llm-service && npm run dev

   # Terminal 3: frontend
   cd src/frontend/canvas-chat && npm run dev
   ```

2. **Open canvas and chat panel:**
   - Navigate to `http://localhost:5173`
   - Open chat panel (bot invitation happens automatically)

3. **Check logs for bot connection:**
   ```
   [AI] Registering bot for room { roomId: '...', username: 'AI Assistant' }
   [CanvasBot] Joining room ...
   [CanvasBot] Connected to canvas-server for room ...
   [CanvasBot] Sent join-room for ...
   [SceneMirror] Room ... initialized
   ```

4. **Draw elements on canvas:**
   ```
   [CanvasBot] Received SCENE_INIT for room ...
   [CanvasBot] SCENE_INIT for room ... { elementCount: N }
   [SceneMirror] Updated elements for room ... { count: N }
   ```

5. **Test MCP tool** (returns live data!):
   ```bash
   ROOM_ID="<from-canvas-url>"
   TOKEN="<your-internal-token>"

   curl -X POST http://localhost:3001/internal/bot/$ROOM_ID/list-elements \
     -H "Content-Type: application/json" \
     -H "X-Internal-Token: $TOKEN" \
     -d '{}' | jq
   ```

### Manual Test Data (Optional)

If you need to test without the frontend, you can still use `src/llm-service/test-populate.ts` to manually populate data. However, **this is no longer necessary** for normal operation - the bot populates data automatically!

## Expected Responses

### Success Response
```json
{
  "elements": [
    {
      "id": "rect1",
      "type": "rectangle",
      "x": 100,
      "y": 100,
      "width": 200,
      "height": 100,
      "text": "Hello World",
      "zIndex": 1,
      "groupIds": [],
      "isInViewport": true
    }
  ],
  "count": 1,
  "usedViewport": {
    "x": 0,
    "y": 0,
    "width": 1200,
    "height": 800,
    "zoom": 1,
    "sourceUserId": "user-123"
  }
}
```

### Error Responses

**Room Not Ready (404):**
```json
{
  "success": false,
  "code": "ROOM_NOT_READY",
  "error": "Room test-room not ready - bot not joined or scene not initialized"
}
```

**Invalid Token (403):**
```json
{
  "success": false,
  "code": "FORBIDDEN",
  "error": "Invalid authentication token"
}
```

## Troubleshooting

### mcp-server won't start
- Check `--room-id` argument is provided
- Verify `LLM_INTERNAL_BASE_URL` and `LLM_INTERNAL_TOKEN` are set
- Check logs in stderr (mcp-server logs to stderr)

### Authentication errors (403)
- Verify `INTERNAL_API_TOKEN` matches in both services
- Check `X-Internal-Token` header is being sent

### Room not ready (404)
- Room must be initialized first: `sceneMirrorService.initializeRoom(roomId)`
- Socket.io bot integration is pending (Phase 1 requires manual population)

## Next Steps (Phase 2)

Phase 2 will add:
- Socket.io bot client in llm-service
- Automatic scene mirroring from canvas-server
- OpenAI tool integration
- End-to-end workflow with live canvas data

## Logs & Monitoring

**llm-service logs:**
```
[SceneMirror] Service initialized
[SceneMirror] Room <roomId> initialized
[SceneMirror] Updated elements for room <roomId>
[InternalAPI] list-elements request
[InternalAPI] list-elements success
```

**mcp-server logs (stderr):**
```json
{"timestamp":"2025-11-13T...","level":"info","message":"Starting MCP server","roomId":"..."}
{"timestamp":"2025-11-13T...","level":"info","message":"MCP server started successfully"}
{"timestamp":"2025-11-13T...","level":"info","message":"Tool called","toolName":"list_elements"}
```

## Files Created

### New Packages
- `packages/mcp-contracts/` - Shared contracts

### New Services
- `src/mcp-server/` - MCP protocol adapter

### New Files in llm-service
- `services/scene-mirror.service.ts` - Scene state management
- `services/element-filter.service.ts` - Filtering logic
- `middleware/internal-auth.ts` - Internal token auth
- `routes/internal/list-elements.ts` - Internal API endpoint
- `routes/internal/index.ts` - Internal router

### Configuration Updates
- `src/llm-service/.env.example` - New env vars
- `src/llm-service/server.ts` - Register internal routes
- `src/llm-service/package.json` - Add mcp-contracts dependency
