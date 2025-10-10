# EmbraceBoard

> AI-powered collaborative whiteboard combining Excalidraw with LLM intelligence

[![Status](https://img.shields.io/badge/Status-Phase%201%20Complete-success)]()
[![License](https://img.shields.io/badge/License-MIT-blue)]()

## Overview

EmbraceBoard is an AI-powered collaborative whiteboard that combines the visual power of Excalidraw with LLM intelligence, featuring bi-directional integration where canvas content serves as extended context for AI conversations, and AI can manipulate canvas elements programmatically.

**Current Status**: ✅ Phase 1 Canvas Server implementation complete with real-time collaboration support.

## Quick Start

### Prerequisites
- Node.js 18+
- Yarn package manager

### Running the Application

```bash
# Start both Canvas Server and Frontend
./scripts/canvas-stack-start.sh

# The application will open at http://localhost:5173
# Canvas Server runs on http://localhost:3002
```

### Development Commands

```bash
# Start in development mode (with auto-reload)
./scripts/canvas-server-dev.sh        # Canvas Server only
cd src/canvas-chat && yarn dev         # Frontend only

# Stop services
./scripts/canvas-stack-stop.sh

# Restart services
./scripts/canvas-stack-restart.sh

# Check Canvas Server status
./scripts/canvas-server-status.sh

# View logs
./scripts/canvas-server-logs.sh -f    # Follow logs
tail -f logs/canvas-server.log         # Direct log access
```

## What's Been Built (Phase 1) ✅

### Canvas Server (Collaboration Backend)
Complete real-time collaboration server with:
- ✅ **WebSocket Communication**: Socket.io-based real-time sync
- ✅ **Room Management**: Multi-user rooms with participant tracking
- ✅ **In-Memory Storage**: Fast, development-ready storage (Map-based)
- ✅ **HTTP Endpoints**: `/health` and `/metrics` for monitoring
- ✅ **Event System**: `join-room`, `broadcast`, `user-follow`, etc.
- ✅ **Validation & Security**: Input validation, message size limits
- ✅ **Graceful Shutdown**: Proper cleanup and signal handling
- ✅ **Centralized Logging**: Structured logs in `logs/canvas-server.log`

**Technology**: Node.js, Express, Socket.io, TypeScript

### Frontend Integration
- ✅ **Canvas Chat**: Excalidraw with chat panel (submodule)
- ✅ **WebSocket Client**: Real-time collaboration support
- ✅ **Error Handling**: Join error feedback to users
- ✅ **Clean Development**: Suppressed upstream TypeScript errors

### Operational Tools
Complete set of bash scripts for managing services:
- ✅ Start/stop/restart scripts for both services
- ✅ Development mode with auto-reload
- ✅ Log viewing and following
- ✅ Status checking with metrics
- ✅ Build and cleanup utilities

### Documentation
- ✅ Complete implementation guide
- ✅ Architecture documentation
- ✅ API endpoint specifications
- ✅ Bug fix documentation
- ✅ Session context tracking

## Project Structure

```
embraceboard/
├── src/
│   ├── canvas-chat/              # Frontend (Excalidraw fork)
│   │   ├── excalidraw-app/       # Main application
│   │   │   ├── components/
│   │   │   │   └── ChatPanel.tsx # Chat UI (pre-implemented)
│   │   │   ├── collab/
│   │   │   │   └── Portal.tsx    # WebSocket client (modified)
│   │   │   └── vite.config.mts   # Vite configuration (modified)
│   │   ├── .env.development      # Frontend config (modified)
│   │   └── packages/excalidraw/  # Core library
│   │
│   └── canvas-server/            # Backend collaboration server ✅ NEW
│       ├── server.ts             # Main Express + Socket.io server
│       ├── socket-handler.ts     # WebSocket event handlers
│       ├── room-manager.ts       # Room and participant management
│       ├── types/
│       │   └── socket.types.ts   # TypeScript definitions
│       ├── utils/
│       │   ├── logger.ts         # Centralized logging
│       │   └── validation.ts     # Input validation
│       ├── dist/                 # Compiled JavaScript
│       ├── package.json
│       ├── tsconfig.json
│       ├── .env                  # Server configuration
│       └── README.md             # Server documentation
│
├── scripts/                      # Operational scripts ✅ NEW
│   ├── canvas-server-*.sh        # Server management (7 scripts)
│   ├── canvas-chat-dev-*.sh      # Frontend management (3 scripts)
│   └── canvas-stack-*.sh         # Combined management (3 scripts)
│
├── logs/                         # Centralized logs ✅ NEW
│   ├── canvas-server.log         # Server logs
│   ├── canvas-chat-dev.log       # Frontend dev logs
│   ├── canvas-server.pid         # Server process ID
│   └── canvas-chat-dev.pid       # Frontend process ID
│
├── docs/                         # Documentation
│   ├── architecture-plan.md      # System architecture
│   ├── architecture-v2.md        # Updated architecture
│   ├── api-endpoints.md          # API specifications
│   ├── canvas-server-protocol.md # WebSocket protocol
│   ├── implementation-phase1-canvas-server.md              # Phase 1 guide
│   └── implementation-phase1-canvas-server-persistent.md   # Persistent version
│
├── CLAUDE.md                     # AI assistant instructions
├── CLAUDE-activeContext.md       # Current session state
├── CLAUDE-*.md                   # Bug fixes and decisions documentation
├── .gitignore                    # Git ignore patterns
└── README.md                     # This file
```

## Key Features

### 1. Real-Time Collaboration ✅ IMPLEMENTED
- WebSocket-based synchronization
- Multi-user canvas editing
- Participant presence tracking
- User follow mode
- Room-based isolation (up to 50 users per room)

### 2. Context-Aware AI (Planned - Phase 2+)
- Canvas content as extended prompt
- Seamless visual and text context integration
- Multi-modal support (text + images)

### 3. RAG-Powered Document Intelligence (Planned - Phase 4)
- Upload and parse documents (PDF, DOCX, etc.)
- Vector embeddings with semantic search
- Q&A over project documents
- Citation tracking

### 4. Bi-Directional Canvas Control (Planned - Phase 3)
- AI can create, modify, arrange canvas elements
- MCP server integration for programmatic manipulation
- Smart layout algorithms
- Element organization by criteria

## Technology Stack

### Implemented (Phase 1)
| Component | Technology | Status |
|-----------|-----------|--------|
| Canvas Server | Node.js + Express + Socket.io | ✅ Complete |
| Frontend | Excalidraw (React + TypeScript) | ✅ Integrated |
| Storage | In-Memory (Map-based) | ✅ Complete |
| WebSocket | Socket.io | ✅ Complete |
| Build | TypeScript, esbuild, Vite | ✅ Complete |

### Planned (Phase 2+)
| Component | Technology | Status |
|-----------|-----------|--------|
| LLM Service | Node.js or Python (FastAPI) | 📋 Planned |
| RAG Service | Python + FastAPI | 📋 Planned |
| MCP Server | TypeScript + MCP SDK | 📋 Planned |
| Database | PostgreSQL | 📋 Planned |
| Cache | Redis | 📋 Planned |
| Vector DB | Pinecone / Weaviate / Qdrant | 📋 Planned |

## Configuration

### Canvas Server (Backend)
Located in `src/canvas-server/.env`:
```env
PORT=3002
NODE_ENV=development
FRONTEND_URL=http://localhost:5173
MAX_ROOM_SIZE=50
MESSAGE_SIZE_LIMIT=5242880  # 5MB
```

### Canvas Chat (Frontend)
Located in `src/canvas-chat/.env.development`:
```env
VITE_APP_WS_SERVER_URL=http://localhost:3002
VITE_APP_PORT=3000
VITE_APP_ENABLE_TYPESCRIPT=false  # Suppress overlay errors
VITE_APP_ENABLE_ESLINT=false      # Suppress overlay errors
```

## API Endpoints

### Canvas Server (Port 3002)

#### HTTP Endpoints
- `GET /health` - Health check
  ```json
  {"status":"healthy","timestamp":"...","uptime":123.45}
  ```
- `GET /metrics` - Server metrics
  ```json
  {"connectedSockets":5,"activeRooms":2,"timestamp":"..."}
  ```

#### WebSocket Events (Client → Server)
- `join-room` - Join a collaboration room
- `server-broadcast` - Broadcast scene updates
- `server-volatile-broadcast` - Broadcast cursors/selections (not persisted)
- `user-follow` - Follow another user

#### WebSocket Events (Server → Client)
- `init-room` - Initialize room connection
- `join-error` - Room join failed (invalid ID, room full, etc.)
- `first-in-room` - User is first in the room
- `new-user` - New user joined
- `room-user-change` - Participant list updated
- `client-broadcast` - Receive broadcast from other users

See [docs/canvas-server-protocol.md](docs/canvas-server-protocol.md) for detailed protocol specification.

## Implementation Roadmap

### ✅ Phase 1: Canvas Server Foundation (COMPLETE)
- [x] Canvas Server with WebSocket support
- [x] In-memory room and participant management
- [x] Real-time collaboration events
- [x] HTTP health and metrics endpoints
- [x] Operational scripts for dev/prod
- [x] Complete documentation
- [x] Bug fixes and cleanup

**Duration**: 2 weeks (October 9-10, 2025)

### 📋 Phase 1b: Persistent Storage (Optional)
- [ ] PostgreSQL database integration
- [ ] Redis for caching and pub/sub
- [ ] Room state persistence
- [ ] Horizontal scaling support

**Duration**: 1 week | **Status**: Available when needed

### 📋 Phase 2: LLM Service (Next)
- [ ] LLM Service implementation
- [ ] OpenAI API integration
- [ ] Chat endpoints with streaming (SSE)
- [ ] Canvas-aware prompts
- [ ] Conversation history management

**Duration**: 2 weeks | **Status**: Ready to start

### 📋 Phase 3: AI Bot Service
- [ ] MCP Server setup
- [ ] Canvas manipulation tools
- [ ] AI as collaborative participant
- [ ] Function calling integration
- [ ] Smart layout algorithms

**Duration**: 2 weeks

### 📋 Phase 4: RAG Service
- [ ] Document processing pipeline
- [ ] Vector embeddings (OpenAI)
- [ ] Semantic search
- [ ] Document-canvas linking
- [ ] Citation tracking

**Duration**: 2 weeks

### 📋 Phase 5: Advanced Features
- [ ] Multi-modal support (vision)
- [ ] Performance optimization
- [ ] UI/UX refinement
- [ ] Security hardening

**Duration**: 2 weeks

### 📋 Phase 6: Deployment
- [ ] Production environment setup
- [ ] CI/CD pipeline
- [ ] Monitoring and alerting
- [ ] Documentation finalization

**Duration**: 1 week

## Known Limitations (Phase 1)

⚠️ **In-Memory Storage**:
- Rooms are lost on server restart
- No persistence between sessions
- Single-server only (no horizontal scaling)
- Suitable for development/testing, not production

⚠️ **Submodule Modifications**:
The canvas-chat submodule has been modified (3 files):
1. `.env.development` - Overlay suppression flags
2. `excalidraw-app/collab/Portal.tsx` - Join error handler
3. `excalidraw-app/vite.config.mts` - Checker plugin config

**Recommendation**: Consider forking canvas-chat for long-term maintenance.

## Testing

### Manual Testing
```bash
# Health check
curl http://localhost:3002/health

# Metrics
curl http://localhost:3002/metrics

# End-to-end collaboration
# 1. Open http://localhost:5173 in two browser tabs
# 2. Create/join a room in both tabs
# 3. Draw on canvas - should sync in real-time
```

### Logs
```bash
# View server logs
tail -f logs/canvas-server.log

# View frontend logs
tail -f logs/canvas-chat-dev.log

# Use log helper script
./scripts/canvas-server-logs.sh -f
```

## Deployment

### Railway.app (Recommended for Phase 1)
The Canvas Server is ready for deployment to Railway.app:

1. Create Railway project
2. Connect GitHub repository
3. Set root directory: `src/canvas-server`
4. Set environment variables (from `.env`)
5. Deploy

Configuration files included:
- `src/canvas-server/railway.json` - Railway deployment config
- `src/canvas-server/Procfile` - Process definition

### Production Considerations
For production deployment, consider upgrading to Phase 1b (persistent storage):
- PostgreSQL for room state
- Redis for pub/sub and caching
- Multiple server instances
- Load balancing

See [docs/implementation-phase1-canvas-server-persistent.md](docs/implementation-phase1-canvas-server-persistent.md) for details.

## Bug Fixes Applied

All Phase 1 issues have been resolved:

1. ✅ **Issue #1**: `/metrics` endpoint inflating room count (excluded private socket rooms)
2. ✅ **Issue #2**: Join errors not surfaced to client (implemented `join-error` event)
3. ✅ **Issue #3**: Multiple browser tabs at wrong ports (fixed Vite port configuration)
4. ✅ **Issue #4**: TypeScript error overlay from upstream (suppressed via config)
5. ✅ **Issue #5**: PID files in wrong locations (centralized to `logs/` directory)

See `CLAUDE-bugfixes.md`, `CLAUDE-fixes-port-issue.md`, `CLAUDE-eslint-suppression.md`, and `CLAUDE-cleanup.md` for details.

## Documentation

### For Developers
- [Architecture Plan](docs/architecture-plan.md) - Complete system architecture
- [API Endpoints](docs/api-endpoints.md) - API specifications
- [Canvas Server Protocol](docs/canvas-server-protocol.md) - WebSocket protocol
- [Phase 1 Implementation Guide](docs/implementation-phase1-canvas-server.md) - Step-by-step guide

### For AI Assistants
- [CLAUDE.md](CLAUDE.md) - Project instructions and guidelines
- [CLAUDE-activeContext.md](CLAUDE-activeContext.md) - Current session state

### Session Documentation
- `CLAUDE-bugfixes.md` - Bug fixes applied
- `CLAUDE-fixes-port-issue.md` - Port configuration fix
- `CLAUDE-eslint-suppression.md` - Error overlay suppression
- `CLAUDE-cleanup.md` - PID file cleanup

## Contributing

When contributing:
1. Follow existing code patterns
2. Update documentation for changes
3. Test thoroughly before committing
4. Document bug fixes in CLAUDE-*.md files
5. Use operational scripts for consistency

## Resources

### External Documentation
- [Excalidraw Docs](https://docs.excalidraw.com)
- [Socket.io Docs](https://socket.io/docs/v4/)
- [MCP Protocol](https://modelcontextprotocol.io)
- [OpenAI API](https://platform.openai.com/docs)

### Reference Implementations
- [MCP Excalidraw](https://github.com/yctimlin/mcp_excalidraw)
- [Excalidraw Repository](https://github.com/excalidraw/excalidraw)

## License

MIT License - See LICENSE file for details

## Support

For questions or issues:
1. Check documentation in `docs/` directory
2. Review session documentation in `CLAUDE-*.md` files
3. Check Canvas Server logs: `logs/canvas-server.log`
4. Run health check: `curl http://localhost:3002/health`

---

**Last Updated**: 2025-10-10
**Version**: 1.0.0 - Phase 1 Complete
**Status**: ✅ Canvas Server operational, ready for Phase 2 (LLM Service)
