# EmbraceBoard Documentation

This directory contains the complete technical documentation and planning materials for the EmbraceBoard project.

> 📖 **Looking for the main README?** See [../README.md](../README.md) for project overview, quick start, and current status.

## Overview

EmbraceBoard is an AI-powered collaborative whiteboard that combines the visual power of Excalidraw with LLM intelligence, featuring bi-directional integration where canvas content serves as extended context for AI conversations, and AI can manipulate canvas elements programmatically.

**Current Status**: ✅ Phase 1 Canvas Server implementation complete.

## What's Implemented vs Planned

### ✅ Implemented (Phase 1 - Complete)
- **Canvas Server**: Real-time collaboration backend with Socket.io
- **WebSocket Protocol**: Room management, broadcasting, user follow
- **HTTP Endpoints**: Health check and metrics
- **Operational Scripts**: Start, stop, restart, logs, status
- **Development Tools**: Auto-reload, log viewing, process management
- **Documentation**: Complete implementation guides and API specs

### 📋 Planned (Future Phases)
- **Phase 2**: LLM Service with OpenAI integration
- **Phase 3**: MCP Server for AI canvas manipulation
- **Phase 4**: RAG Service for document intelligence
- **Phase 5+**: Advanced features and deployment

See [Implementation Phases](#implementation-phases) below for detailed roadmap.

## Documentation Structure

### 📋 [Architecture Plan](./architecture-plan.md)
**Complete system architecture and design**

- System architecture overview with diagrams
- Component breakdown for all services
- Data flow examples and use cases
- Technology stack recommendations
- Implementation phases (14-week roadmap)
- Security, monitoring, and cost optimization strategies
- Open questions and decision points

**Use this when**: You need to understand the overall system design, component interactions, or plan the implementation.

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
- MCP server integration for programmatic canvas manipulation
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
- **LLM Service**: Node.js or Python (FastAPI)
- **RAG Service**: Python + FastAPI
- **MCP Server**: TypeScript + MCP SDK
- **Database**: PostgreSQL
- **Cache**: Redis
- **Vector DB**: Pinecone / Weaviate / Qdrant

### AI/ML
- **LLM**: OpenAI GPT-4 / GPT-4 Turbo
- **Embeddings**: OpenAI text-embedding-3-large
- **Vision**: GPT-4 Vision (for canvas snapshots)

## Quick Start Guide

### 1. Review Architecture
Start by reading the [Architecture Plan](./architecture-plan.md) to understand the overall system design.

### 2. Understand Existing Frontend
The canvas-chat submodule (`./src/frontend/canvas-chat`) already includes:
- Complete ChatPanel UI component
- Streaming message support
- Canvas integration hooks
- Citation handling
- Tool execution tracking

Located at: `./src/frontend/canvas-chat/excalidraw-app/components/ChatPanel.tsx`

### 3. Implement Backend APIs
Follow the [API Endpoints Guide](./api-endpoints.md) to implement:
1. Health check endpoint
2. Planning endpoint
3. Chat execution endpoint
4. Streaming (SSE) endpoint
5. History management

### 4. Set Up MCP Server
Refer to [MCP Excalidraw](https://github.com/yctimlin/mcp_excalidraw) for canvas manipulation tools.

### 5. Integrate RAG System
- Set up vector database
- Implement document parsing
- Create embedding pipeline
- Build semantic search

## Implementation Phases

### Phase 1: Foundation (Weeks 1-2)
- Project structure setup
- Canvas Server with WebSocket
- Basic frontend integration
- Database schema

### Phase 2: Canvas Integration (Weeks 3-4)
- Complete Canvas Server API
- Element CRUD operations
- Real-time collaboration
- Canvas snapshot generation

### Phase 3: LLM Integration (Weeks 5-6)
- LLM Service implementation
- OpenAI API integration
- Canvas-aware prompts
- Streaming responses

### Phase 4: MCP Server (Weeks 7-8)
- MCP Server setup
- Tool definitions
- Canvas manipulation
- Function calling integration

### Phase 5: RAG System (Weeks 9-10)
- Document processing pipeline
- Vector embeddings
- Semantic search
- RAG query endpoint

### Phase 6: Advanced Features (Weeks 11-12)
- Smart layout algorithms
- Document-canvas linking
- Multi-modal support
- Performance optimization

### Phase 7: Polish & Deploy (Weeks 13-14)
- UI/UX refinement
- Error handling
- Security hardening
- Deployment

## Project Structure

```
embraceboard/
├── src/
│   ├── canvas-chat/          # Excalidraw submodule (frontend)
│   │   ├── excalidraw-app/   # Main app
│   │   │   ├── components/
│   │   │   │   └── ChatPanel.tsx       # Chat UI (already implemented)
│   │   │   ├── hooks/
│   │   │   │   ├── useChatStream.ts    # Streaming logic
│   │   │   │   ├── useSnapshots.ts     # Canvas snapshots
│   │   │   │   └── useInviteAI.ts      # Collab integration
│   │   │   └── lib/
│   │   │       └── chat/               # Chat utilities
│   │   └── packages/
│   │       └── excalidraw/   # Core library
│   │
│   └── canvas-server/        # ✅ Canvas Server (IMPLEMENTED)
│       ├── server.ts         # Main Express + Socket.io server
│       ├── socket-handler.ts # WebSocket event handlers
│       ├── room-manager.ts   # Room management
│       ├── types/            # TypeScript definitions
│       ├── utils/            # Utilities (logger, validation)
│       └── dist/             # Compiled JavaScript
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
│   ├── architecture-plan.md  # System architecture
│   ├── api-endpoints.md      # API specifications
│   └── implementation-phase1-canvas-server.md  # Phase 1 guide
│
├── README.md                 # Main project README
└── CLAUDE.md                 # Project instructions for AI
```

**Future Services** (to be implemented):
```
src/
├── llm-service/              # 📋 LLM integration (Phase 2)
├── rag-service/              # 📋 Document & RAG (Phase 4)
└── mcp-server/               # 📋 Canvas manipulation tools (Phase 3)
```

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

### Future Services (to be implemented)
```bash
# LLM Service (Phase 2)
cd src/llm-service
npm run dev

# RAG Service (Phase 4)
cd src/rag-service
python -m uvicorn main:app --reload

# MCP Server (Phase 3)
cd src/mcp-server
npm run dev
```

## Key Integration Points

### Frontend → Backend
- **Chat Messages**: REST API + SSE streaming
- **Canvas Context**: Sent with each message
- **Snapshots**: Base64-encoded PNG images
- **Citations**: Displayed in chat bubbles

### Backend → MCP Server
- **Tool Calls**: MCP protocol
- **Element CRUD**: Via MCP tools
- **Layout Operations**: Smart arrangement functions

### Backend → Vector DB
- **Document Upload**: Parse → Chunk → Embed
- **Semantic Search**: Query embeddings
- **Context Retrieval**: For RAG

### Backend → OpenAI
- **Planning**: GPT-4o-mini for fast planning
- **Execution**: GPT-4 Turbo for main responses
- **Vision**: GPT-4 Vision for canvas understanding
- **Embeddings**: text-embedding-3-large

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
- **Vector DB**: Query latency
- **System Health**: CPU, memory, disk

## Resources

### External Documentation
- [Excalidraw Docs](https://docs.excalidraw.com)
- [MCP Protocol](https://modelcontextprotocol.io)
- [OpenAI API](https://platform.openai.com/docs)
- [Socket.io](https://socket.io/docs/v4/)

### Reference Implementations
- [MCP Excalidraw](https://github.com/yctimlin/mcp_excalidraw)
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
5. Update implementation phases

## Questions or Issues?

- Check existing documentation first
- Review the architecture plan for design decisions
- Look at API specs for endpoint details
- Consult CLAUDE.md for project-specific guidelines

---

**Last Updated**: 2025-10-10
**Version**: 1.0.0
**Status**: Phase 1 Complete - Canvas Server Operational
