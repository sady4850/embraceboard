# EmbraceBoard - Architecture v2

## Overview

EmbraceBoard is an AI-powered collaborative whiteboard built on Excalidraw. The AI participates as a collaborator in canvas rooms, enabling bi-directional interaction where canvas context informs responses and the AI can manipulate canvas elements.

## Core Objectives

1. Context-aware AI: incorporate viewport/canvas snapshots and element state.
2. Document intelligence: RAG over uploaded documents with citations.
3. Bi-directional canvas control: AI can create and arrange elements.
4. Seamless collaboration: AI behaves like another participant in the room.

## System Architecture

```
┌────────────────────────────────────────────────────────────────┐
│                          Frontend                              │
│                                                                 │
│  ┌──────────────────────┐         ┌────────────────────────┐  │
│  │  Excalidraw Canvas   │         │    ChatPanel           │  │
│  │  (Human Collaborator)│         │    - Chat UI           │  │
│  │                      │         │    - "Invite AI"       │  │
│  └──────────┬───────────┘         └───────────┬────────────┘  │
│             │                                  │                │
└─────────────┼──────────────────────────────────┼────────────────┘
              │ Socket.io                        │ HTTP + SSE
              │ (Collaboration Protocol)         │
┌─────────────▼──────────────────────────────────▼────────────────┐
│                      Backend Services                           │
│                                                                  │
│  ┌────────────────────────────────────────────────────────┐    │
│  │           Canvas Server (Collaboration Server)         │    │
│  │  - Socket.io WebSocket server                          │    │
│  │  - Room management (multi-user + AI bot)               │    │
│  │  - Real-time state synchronization                     │    │
│  └─────────────▲──────────────────────────────────────────┘    │
│                │ Socket.io (bot collaborator)                  │
│  ┌─────────────┴──────────────────────────────────────────┐    │
│  │          LLM Service                                   │    │
│  │  - Planner + executor (OpenAI Responses API)           │    │
│  │  - Native function tools (list, snapshots, diagrams)   │    │
│  │  - Canvas bot client (joins rooms)                     │    │
│  │  - RAG ingestion + search + citations                  │    │
│  └─────────────┬──────────────────────────────────────────┘    │
│                │ HTTP (usage/quota)                             │
│  ┌─────────────▼──────────────────────────────────────────┐    │
│  │          App API                                       │    │
│  │  - Subscriptions and billing webhooks                  │    │
│  │  - Usage tracking and quota checks                     │    │
│  └────────────────────────────────────────────────────────┘    │
│                                                                  │
│  ┌────────────────────────────────────────────────────────┐    │
│  │          Data Layer                                    │    │
│  │  - PostgreSQL (core data + pgvector for RAG)           │    │
│  └────────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────┘
```

Notes:
- Canvas Server persistence and Redis caching are planned upgrades (see `docs/implementation-phase1-canvas-server-persistent.md`).
- RAG runs inside `llm-service` using PostgreSQL with pgvector; there is no separate rag-service.

## Component Breakdown

### 1. Canvas Server

**Purpose**: Real-time collaboration hub for all participants (humans + AI bot).

**Key Responsibilities**:
- Socket.io WebSocket server for room collaboration.
- Room management and participant tracking.
- Canvas state synchronization across clients.
- Broadcasting element updates, cursor movements, selections.

### 2. LLM Service

**Purpose**: Chat planning/execution, tool orchestration, and bot control.

**Key Responsibilities**:
- Planning: gpt-4o-mini.
- Execution: gpt-5.1 with native function tools.
- Canvas bot client connects to Canvas Server and applies tool results.
- RAG ingestion/search with citations.
- Streaming responses over SSE.

### 3. App API

**Purpose**: Business logic and usage enforcement.

**Key Responsibilities**:
- Subscription state and billing webhook handling.
- Usage tracking and quota checks for the LLM service.
- Session metadata for the frontend.

## Data Stores

- PostgreSQL: users, subscriptions, usage, documents, embeddings.
- pgvector: vector similarity search for RAG.

## Core Flows

### Chat Request (Planner + Executor)
1. ChatPanel sends `/v1/chat/plan` to LLM service.
2. Planner selects tools and snapshot requirements.
3. ChatPanel starts `/v1/chat/exec/stream/init` and listens on SSE.
4. LLM service executes tools and streams responses.
5. Usage is tracked via App API.

### Tool Execution + Bot Actions
1. LLM service invokes a native tool (list elements, snapshots, diagram creation).
2. Tool results are applied through the canvas bot client.
3. Canvas Server broadcasts updates to all participants.

### RAG Search
1. User uploads documents via LLM service.
2. Text is chunked and embedded into PostgreSQL (pgvector).
3. Search results are returned with citations for the frontend.

## Security & Access

- Clerk auth for frontend and API access.
- Internal API key between LLM service and App API.
- SSE stream tokens for streaming endpoints.

## Open Work Items

- High-res viewport snapshots (`docs/viewport-high-res-implementation-plan.md`).
- Premium gating via cookie flag (`docs/premium-mode-flag-plan.md`).
- Markdown rendering in chat (`docs/add-markdown-chat-plan.md`).
- Welcome message streaming (`docs/welcome-message-streaming-plan.md`).
- Canvas server persistence (`docs/implementation-phase1-canvas-server-persistent.md`).
