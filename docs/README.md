# EmbraceBoard Documentation

Technical documentation and planning materials for the EmbraceBoard project.

## Project Overview

EmbraceBoard is an AI-powered collaborative whiteboard that combines Excalidraw with LLM intelligence. Features bi-directional integration where canvas content serves as context for AI conversations, and AI can manipulate canvas elements programmatically.

## Core Services

| Service | Port | Description |
|---------|------|-------------|
| **canvas-server** | 3002 | Real-time collaboration (Socket.io) |
| **llm-service** | 3001 | LLM chat with streaming, planning, tools, RAG |
| **app-api** | 8787 | Subscriptions, usage tracking, billing |
| **frontend** | 5173 | Excalidraw-based canvas application |

## Documentation Index

### Architecture & Reference

| Document | Description |
|----------|-------------|
| [architecture-v2.md](./architecture-v2.md) | System architecture and component design |
| [api-endpoints.md](./api-endpoints.md) | API endpoint specifications |
| [canvas-server-protocol.md](./canvas-server-protocol.md) | WebSocket collaboration protocol |

### Implementation Status

| Document | Description |
|----------|-------------|
| [rag-implementation-status.md](./rag-implementation-status.md) | RAG pipeline status (~85% complete) |
| [snapshot-tools-remaining-items.md](./snapshot-tools-remaining-items.md) | Snapshot tools remaining work |

### Pending Features

| Document | Description |
|----------|-------------|
| [viewport-high-res-implementation-plan.md](./viewport-high-res-implementation-plan.md) | High-resolution viewport snapshots |
| [add-markdown-chat-plan.md](./add-markdown-chat-plan.md) | Markdown rendering for chat messages |
| [premium-mode-flag-plan.md](./premium-mode-flag-plan.md) | Premium mode gating via cookie |
| [welcome-message-streaming-plan.md](./welcome-message-streaming-plan.md) | Context-aware welcome message |
| [implementation-phase1-canvas-server-persistent.md](./implementation-phase1-canvas-server-persistent.md) | Canvas server persistence upgrade |

### Deployment

| Document | Description |
|----------|-------------|
| [railway-deployment-guide.md](./railway-deployment-guide.md) | Railway.app deployment guide |
| [railway-private-repo-guide.md](./railway-private-repo-guide.md) | Private repository setup |

### Testing

| Document | Description |
|----------|-------------|
| [create-flowchart-test-prompts.md](./create-flowchart-test-prompts.md) | Flowchart tool test prompts |
| [create-mindmap-test-prompts.md](./create-mindmap-test-prompts.md) | Mindmap tool test prompts |

## Quick Start

```bash
# Start all services
./scripts/canvas-stack-start.sh   # Canvas server + frontend
cd src/llm-service && yarn dev    # LLM service
cd src/app-api && yarn dev        # App API

# Frontend: http://localhost:5173
# LLM Service: http://localhost:3001
# Canvas Server: http://localhost:3002
# App API: http://localhost:8787
```

## Service READMEs

Each service has its own README with setup and configuration details:

- [src/llm-service/README.md](../src/llm-service/README.md) - LLM service setup
- [src/app-api/README.md](../src/app-api/README.md) - App API setup
- [src/canvas-server/README.md](../src/canvas-server/README.md) - Canvas server setup

---

**Last Updated**: 2024-12-24
