# EmbraceBoard

AI-powered collaborative whiteboard combining Excalidraw with LLM intelligence.

## Overview

EmbraceBoard is a collaborative whiteboard that integrates AI capabilities directly into the canvas experience. Features include:

- **Real-time Collaboration**: Multi-user canvas editing via WebSocket
- **Context-Aware AI Chat**: LLM sees canvas content and can manipulate elements
- **Native Tools**: Flowcharts, mindmaps, element listing, snapshots
- **RAG Integration**: Upload documents for AI-assisted Q&A with citations
- **Subscriptions & Billing**: Usage tracking and quota management

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Frontend                              │
│                  (Excalidraw + Chat Panel)                   │
│                      localhost:5173                          │
└─────────────────────────────────────────────────────────────┘
         │                    │                    │
         │ WebSocket          │ REST/SSE           │ REST
         ▼                    ▼                    ▼
┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
│  Canvas Server  │  │   LLM Service   │  │    App API      │
│   (Socket.io)   │  │   (Streaming)   │  │  (Prisma/PG)    │
│   Port 3002     │  │   Port 3001     │  │   Port 8787     │
└─────────────────┘  └─────────────────┘  └─────────────────┘
                              │                    │
                              │ OpenAI             │ PostgreSQL
                              ▼                    ▼
                     ┌─────────────────┐  ┌─────────────────┐
                     │   OpenAI API    │  │   PostgreSQL    │
                     │  (GPT, Vision)  │  │   (pgvector)    │
                     └─────────────────┘  └─────────────────┘
```

## Quick Start

### Prerequisites
- Node.js 18+
- Yarn
- PostgreSQL (for app-api)

### Development

```bash
# Clone and install
git clone <repo>
cd embraceboard

# Start Canvas Server + Frontend
./scripts/canvas-stack-start.sh

# Start LLM Service (separate terminal)
cd src/llm-service
cp .env.example .env  # Configure OPENAI_API_KEY, CLERK_SECRET_KEY
yarn install && yarn dev

# Start App API (separate terminal)
cd src/app-api
cp .env.example .env  # Configure DATABASE_URL, CLERK_SECRET_KEY
yarn install && yarn db:generate && yarn db:migrate && yarn dev
```

### URLs

| Service | URL |
|---------|-----|
| Frontend | http://localhost:5173 |
| LLM Service | http://localhost:3001 |
| Canvas Server | http://localhost:3002 |
| App API | http://localhost:8787 |

## Project Structure

```
embraceboard/
├── src/
│   ├── frontend/canvas-chat/   # Excalidraw-based frontend
│   ├── llm-service/            # LLM chat, streaming, tools, RAG
│   ├── app-api/                # Subscriptions, billing, usage
│   └── canvas-server/          # Real-time collaboration
├── scripts/                    # Operational scripts
├── docs/                       # Architecture & API docs
└── logs/                       # Centralized logs
```

## Services

### Canvas Server (`src/canvas-server`)
Real-time collaboration backend using Socket.io.
- Room management with in-memory storage
- End-to-end encryption passthrough
- Health/metrics endpoints

### LLM Service (`src/llm-service`)
LLM chat with streaming responses and native tools.
- Planning + execution architecture
- Native function tools (flowcharts, mindmaps, snapshots)
- RAG document search
- Session management

### App API (`src/app-api`)
Business logic and data persistence.
- User subscription management
- Usage quota tracking
- Billing webhooks (Paddle)
- Clerk authentication

### Frontend (`src/frontend/canvas-chat`)
Excalidraw fork with chat panel integration.
- Real-time canvas collaboration
- AI chat with streaming
- Document upload for RAG
- Tool execution visualization

## Configuration

Each service has its own `.env.example` with required variables:

- **llm-service**: `OPENAI_API_KEY`, `CLERK_SECRET_KEY`, planning/execution models
- **app-api**: `DATABASE_URL`, `CLERK_SECRET_KEY`, payment provider keys
- **canvas-server**: `FRONTEND_URL`, `PORT`

See individual service READMEs for details:
- [src/llm-service/README.md](src/llm-service/README.md)
- [src/app-api/README.md](src/app-api/README.md)
- [src/canvas-server/README.md](src/canvas-server/README.md)

## Scripts

```bash
# Canvas Server + Frontend
./scripts/canvas-stack-start.sh    # Start both
./scripts/canvas-stack-stop.sh     # Stop both
./scripts/canvas-stack-restart.sh  # Restart both

# Canvas Server only
./scripts/canvas-server-start.sh   # Production mode
./scripts/canvas-server-dev.sh     # Development (auto-reload)
./scripts/canvas-server-status.sh  # Check status
./scripts/canvas-server-logs.sh    # View logs
```

## Documentation

See the [docs/](docs/) directory for:
- [Architecture](docs/architecture-v2.md) - System design
- [API Endpoints](docs/api-endpoints.md) - API specifications
- [Canvas Protocol](docs/canvas-server-protocol.md) - WebSocket protocol

## Deployment

Services are configured for Railway.app deployment:
- Each service has `railway.json` configuration
- See [docs/railway-deployment-guide.md](docs/railway-deployment-guide.md)

## License

MIT
