# EmbraceBoard LLM Service

LLM chat service with streaming, planning, native tools, and RAG integration.

## Features

- **Two-Phase Chat**: Planning step selects tools, execution step streams response
- **SSE Streaming**: Real-time token streaming via Server-Sent Events
- **Native Tools**: Flowcharts, mindmaps, element listing, canvas snapshots
- **RAG Pipeline**: Document ingestion, embeddings, semantic search
- **Session Management**: In-memory conversation history
- **Bot Client**: Socket.io connection to canvas-server for live element data

## Quick Start

```bash
# Install dependencies
yarn install

# Configure environment
cp .env.example .env
# Edit .env with your API keys

# Development (auto-reload)
yarn dev

# Production
yarn build && yarn start
```

## API Endpoints

### Health
- `GET /health` - Service health check
- `GET /ready` - Readiness check

### Chat
- `POST /v1/chat/plan` - Generate execution plan with tool selection
- `POST /v1/chat/exec/stream/init` - Initialize streaming execution
- `GET /v1/chat/exec/stream/:streamId` - SSE stream (query param auth)
- `DELETE /v1/chat/exec/stream/:streamId` - Cancel stream
- `GET /v1/chat/history/:sessionId` - Get conversation history

### AI Bot
- `POST /v1/ai/register` - Register AI bot for a room
- `GET /v1/ai/status` - Get bot status

### RAG
- `POST /v1/rag/ingest` - Ingest document chunks
- `POST /v1/rag/embed-missing` - Start embedding job
- `GET /v1/rag/embed-status/:jobId` - Check job status
- `GET /v1/rag/embed-events/:jobId` - SSE for job progress
- `POST /v1/rag/search` - Semantic search
- `GET /v1/rag/doc/:id/status` - Document status

### Internal (Token Auth)
- `POST /internal/bot/:roomId/list-elements` - List canvas elements
- `POST /internal/bot/:roomId/snapshot` - Get canvas snapshot

## Environment Variables

### Required
```bash
OPENAI_API_KEY=           # OpenAI API key
STREAM_TOKEN_SECRET=      # JWT secret for stream tokens (openssl rand -hex 32)
INTERNAL_API_TOKEN=       # Service-to-service auth (must match app-api INTERNAL_API_KEY)
```

> The OSS build ships with no-op auth — every request runs as `local-user`. Put your own auth proxy (Clerk, Authelia, oauth2-proxy, Cloudflare Access, …) in front of the service for multi-user deployments.

### OpenAI Configuration
```bash
OPENAI_RESPONSES_MODEL_EXEC=gpt-4o      # Execution model
OPENAI_RESPONSES_MODEL_PLAN=gpt-4o-mini # Planning model
OPENAI_MAX_OUTPUT_TOKENS=4096           # Max output tokens
EXECUTOR_DEFAULT_REASONING_MODE=none    # Reasoning effort (none/low/medium/high)
```

### Planning
```bash
PLANNER_ENABLED=true                    # Enable planning step
PLANNER_USE_HISTORY=true                # Include conversation history
PLANNER_MAX_HISTORY_MESSAGES=20         # History truncation limit
```

### Server
```bash
PORT=3001                               # Server port
NODE_ENV=development                    # Environment
FRONTEND_URL=http://localhost:5173      # CORS origin
LOG_LEVEL=info                          # Logging level
```

### Canvas Integration
```bash
CANVAS_SERVER_URL=http://localhost:3002 # Canvas server URL
INTERNAL_API_TOKEN=                     # Token for internal API calls
```

### RAG (Optional)
```bash
DATABASE_URL=postgresql://...           # PostgreSQL with pgvector
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
RAG_EMBEDDING_BATCH_SIZE=20
```

### Snapshots
```bash
SNAPSHOT_TTL_SECONDS=300                # Snapshot cache TTL
SNAPSHOT_MAX_SIZE_BYTES=5242880         # Max snapshot size (5MB)
SNAPSHOT_DUMP_ENABLED=false             # Debug: dump snapshots to disk
```

## Architecture

### Chat Flow

```
1. POST /v1/chat/plan
   └─> Select tools based on message + history
   └─> Returns: { tools: [...], explanation: "..." }

2. POST /v1/chat/exec/stream/init
   └─> Initialize stream with plan
   └─> Returns: { streamId: "...", accessToken: "..." }

3. GET /v1/chat/exec/stream/:streamId?access_token=...
   └─> SSE stream with tokens and tool executions
   └─> Events: token, tool_call, tool_result, done, error
```

### Native Tools

| Tool | Description |
|------|-------------|
| `list_elements` | List canvas elements with filtering |
| `get_viewport_snapshot` | Capture current viewport |
| `get_canvas_snapshot` | Capture entire canvas |
| `get_selection_snapshot` | Capture selected elements |
| `create_flowchart` | Create flowchart from description |
| `create_mindmap` | Create mindmap from description |
| `search_documents` | RAG search over uploaded documents |

### Bot Client

The service connects to canvas-server via Socket.io to receive live element updates:

```
Frontend → POST /v1/ai/register → Bot joins room via Socket.io
                                 └─> Receives encrypted scene updates
                                 └─> Maintains element mirror for tools
```

## Development

### Scripts
```bash
yarn dev          # Development with auto-reload
yarn build        # Build TypeScript
yarn start        # Start production server
yarn lint         # Run linter
yarn typecheck    # TypeScript check
```

### Testing
```bash
# Health check
curl http://localhost:3001/health

# Chat (OSS build runs as local-user; no auth header needed)
curl -X POST http://localhost:3001/v1/chat/plan \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"test","message":"Hello"}'
```

