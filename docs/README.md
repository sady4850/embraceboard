# EmbraceBoard Documentation

This directory contains the complete technical documentation and planning materials for the EmbraceBoard project.

> 📖 **Looking for the main README?** See [../README.md](../README.md) for project overview, quick start, and current status.

## Overview

EmbraceBoard is an AI-powered collaborative whiteboard that combines the visual power of Excalidraw with LLM intelligence, featuring bi-directional integration where canvas content serves as extended context for AI conversations, and AI can manipulate canvas elements programmatically.

**Current Status**: ✅ Core services implemented (canvas-server, app-api, llm-service) with streaming chat, planning, native tools, and RAG pipeline.

## What's Implemented vs Planned

### ✅ Implemented
- **Canvas Server**: Real-time collaboration backend with Socket.io
- **App API**: Subscriptions, usage tracking, and billing webhooks
- **LLM Service**: Planning + streaming execution with native function tools
- **RAG Pipeline**: Document ingestion, embeddings, search, and citations
- **Chat UI**: Streaming chat panel with snapshot + tool tracking

### 🔜 Pending / Deferred
- **Viewport high-res snapshots**: See `docs/viewport-high-res-implementation-plan.md`
- **Premium mode gating**: See `docs/premium-mode-flag-plan.md`
- **Markdown chat rendering**: See `docs/add-markdown-chat-plan.md`
- **Welcome message streaming**: See `docs/welcome-message-streaming-plan.md`
- **Canvas server persistence**: See `docs/implementation-phase1-canvas-server-persistent.md`

## Documentation Structure

### 📋 [Architecture v2](./architecture-v2.md)
**Current system architecture and design**

- System architecture overview with diagrams
- Component breakdown for all services
- Data flow examples and use cases
- Technology stack recommendations
- Implementation phases (14-week roadmap)
- Security, monitoring, and cost optimization strategies
- Open questions and decision points

**Use this when**: You need to understand the overall system design, component interactions, or plan the next changes.

### 🔌 [API Endpoints Implementation Guide](./api-endpoints.md)
**Detailed specification of all backend API endpoints**

- Complete list of required API endpoints
- Request/response formats with examples
- SSE streaming protocol specification
- Canvas context and snapshot structures
- Error handling guidelines
- Testing examples with cURL commands
- Implementation priority and phases

**Use this when**: You're implementing the backend services or need to understand the API contract between frontend and backend.

## Key Features

### 1. Context-Aware AI
- Canvas content (viewport/full) as extended prompt
- Seamless integration between visual and text context
- Multi-modal support (text + images)

### 2. RAG-Powered Document Intelligence
- Upload and parse documents (PDF, DOCX, etc.)
- Vector embeddings with semantic search
- Q&A over project documents
- Citation tracking

### 3. Bi-Directional Canvas Control
- AI can create, modify, arrange canvas elements
- Native function tools for programmatic canvas manipulation
- Smart layout algorithms
- Element organization by criteria

### 4. Real-Time Collaboration
- WebSocket-based synchronization
- Multi-user canvas editing
- AI as collaborative participant
- Presence awareness

## Technology Stack

### Frontend
- **Base**: Excalidraw (React + TypeScript)
- **Chat UI**: Already implemented in canvas-chat submodule
- **State**: Jotai (from Excalidraw)
- **API**: Fetch + EventSource (SSE)

### Backend Services
- **Canvas Server**: Node.js + Express + Socket.io
- **App API**: Node.js + Express + Prisma
- **LLM Service**: Node.js + Express (OpenAI Responses API)
- **Database**: PostgreSQL (pgvector for RAG)

### AI/ML
- **LLM**: OpenAI gpt-5.1 (execution), gpt-4o-mini (planning)
- **Embeddings**: OpenAI text-embedding-3-small / text-embedding-3-large
- **Vision**: OpenAI Responses image inputs (snapshots)

## Quick Start Guide

### 1. Review Architecture
Start by reading the [Architecture v2](./architecture-v2.md) to understand the overall system design.

### 2. Understand Existing Frontend
The canvas-chat submodule (`./src/frontend/canvas-chat`) already includes:
- Complete ChatPanel UI component
- Streaming message support
- Canvas integration hooks
- Citation handling
- Tool execution tracking

Located at: `./src/frontend/canvas-chat/excalidraw-app/components/ChatPanel.tsx`

### 3. Backend Services (Implemented)
- **app-api**: subscriptions, usage tracking, billing webhooks
- **llm-service**: planning, streaming chat execution, native tool calls, RAG
See [API Endpoints Guide](./api-endpoints.md) for the current contracts.

## Open Work Items
- Viewport high-res snapshot support (`docs/viewport-high-res-implementation-plan.md`)
- Premium gating via cookie flag (`docs/premium-mode-flag-plan.md`)
- Markdown rendering for chat messages (`docs/add-markdown-chat-plan.md`)
- Welcome message streaming (`docs/welcome-message-streaming-plan.md`)
- Canvas server persistence upgrade (`docs/implementation-phase1-canvas-server-persistent.md`)

## Project Structure

```
embraceboard/
├── src/
│   ├── app-api/              # Subscriptions, usage tracking, billing
│   ├── llm-service/          # Planning + streaming chat, tools, RAG
│   ├── canvas-server/        # ✅ Canvas Server (IMPLEMENTED)
│       ├── server.ts         # Main Express + Socket.io server
│       ├── socket-handler.ts # WebSocket event handlers
│       ├── room-manager.ts   # Room management
│       ├── types/            # TypeScript definitions
│       ├── utils/            # Utilities (logger, validation)
│       └── dist/             # Compiled JavaScript
│   └── frontend/
│       └── canvas-chat/      # Excalidraw-based frontend
│           ├── excalidraw-app/
│           └── packages/
│
├── scripts/                  # ✅ Operational scripts (IMPLEMENTED)
│   ├── canvas-server-*.sh    # Server management
│   ├── canvas-chat-dev-*.sh  # Frontend management
│   └── canvas-stack-*.sh     # Combined management
│
├── logs/                     # ✅ Centralized logs (IMPLEMENTED)
│   ├── canvas-server.log     # Server logs
│   └── *.pid                 # Process IDs
│
├── docs/                     # This directory
│   ├── README.md             # This file
│   ├── architecture-v2.md    # System architecture
│   ├── api-endpoints.md      # API specifications
│
├── README.md                 # Main project README
└── CLAUDE.md                 # Project instructions for AI
```

Note: RAG and tool execution live inside `src/llm-service`; there is no separate `rag-service` or `mcp-server` directory.

## API Base URL Configuration

The frontend ChatPanel expects the LLM service base URL to be configured via:

1. **Environment Variable**: `VITE_LLM_BASE_URL`
2. **Runtime Window Variable**: `window.__LLM_BASE_URL__`
3. **Default**: `http://localhost:3001`

Example configuration:
```javascript
// In index.html
window.__LLM_BASE_URL__ = 'https://api.embraceboard.com';
```

## Development Workflow

### Quick Start (Both Services)
```bash
# Start Canvas Server + Frontend
./scripts/canvas-stack-start.sh

# Stop both services
./scripts/canvas-stack-stop.sh

# Restart both services
./scripts/canvas-stack-restart.sh
```

### Running Services Individually

**Canvas Server:**
```bash
# Production mode
./scripts/canvas-server-start.sh

# Development mode (auto-reload)
./scripts/canvas-server-dev.sh

# Check status
./scripts/canvas-server-status.sh

# View logs
./scripts/canvas-server-logs.sh -f
```

**Frontend:**
```bash
# Development mode
cd src/frontend/canvas-chat
yarn install
yarn dev
```

**App API:**
```bash
cd src/app-api
yarn dev
```

**LLM Service:**
```bash
cd src/llm-service
yarn dev
```

## Key Integration Points

### Frontend → Backend
- **Chat Messages**: REST API + SSE streaming
- **Canvas Context**: Sent with each message
- **Snapshots**: Base64-encoded PNG images
- **Citations**: Displayed in chat bubbles

### LLM Service → Native Tools
- **Tool Calls**: In-process function tools (list elements, snapshots, diagrams)
- **Layout Operations**: Smart arrangement functions

### Backend → PostgreSQL (pgvector)
- **Document Upload**: Parse → Chunk → Embed
- **Semantic Search**: Query embeddings
- **Context Retrieval**: For RAG

### Backend → OpenAI
- **Planning**: gpt-4o-mini for fast planning
- **Execution**: gpt-5.1 for main responses
- **Vision**: Responses image inputs for canvas snapshots
- **Embeddings**: text-embedding-3-small / text-embedding-3-large

## Security Considerations

- **Authentication**: JWT tokens
- **Rate Limiting**: 20 req/min per user
- **Input Validation**: Max 10K chars per message
- **API Keys**: Secure storage (env vars, secrets manager)
- **HTTPS**: All external communications
- **CORS**: Whitelist allowed origins

## Monitoring & Logging

- **API Metrics**: Response times, error rates
- **WebSocket**: Connection counts, message throughput
- **LLM Usage**: Token consumption, costs
- **RAG Search**: Query latency
- **System Health**: CPU, memory, disk

## Resources

### External Documentation
- [Excalidraw Docs](https://docs.excalidraw.com)
- [OpenAI API](https://platform.openai.com/docs)
- [Socket.io](https://socket.io/docs/v4/)

### Reference Implementations
- [Excalidraw Repository](https://github.com/excalidraw/excalidraw)

### Example Projects
- Obsidian Excalidraw Plugin
- Google Cloud Architecture Diagrams
- Notion Canvas

## Contributing

When updating documentation:
1. Keep diagrams up to date
2. Update API specs when endpoints change
3. Document breaking changes
4. Add examples for new features
5. Update open work items

## Questions or Issues?

- Check existing documentation first
- Review the architecture plan for design decisions
- Look at API specs for endpoint details
- Consult CLAUDE.md for project-specific guidelines

---

**Last Updated**: 2025-12-23
**Version**: 1.0.0
**Status**: Core services implemented - Canvas + App API + LLM
