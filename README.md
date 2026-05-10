# EmbraceBoard

AI-powered collaborative whiteboard built on top of Excalidraw, with an LLM that can read and manipulate the canvas.

## Features

- **Real-time collaboration** — multi-user canvas editing over WebSocket
- **Context-aware AI chat** — the LLM sees what's on the canvas and can manipulate elements
- **Native tools** — flowcharts, mindmaps, kanban boards, canvas/viewport/selection snapshots, element listing
- **Document RAG** — upload PDFs/text, get cited Q&A on the canvas

## Quickstart

Requirements: Node.js 18+, Yarn, Docker (for Postgres), an OpenAI API key. macOS or Linux — the helper scripts in `scripts/` are bash and need WSL on Windows.

```bash
git clone --recurse-submodules https://github.com/sady4850/embraceboard.git
cd embraceboard

# 1. Start Postgres + pgvector
docker compose up -d

# 2. Configure env files (only OPENAI_API_KEY needs a real value)
cp src/app-api/.env.example       src/app-api/.env
cp src/llm-service/.env.example   src/llm-service/.env
cp src/canvas-server/.env.example src/canvas-server/.env
# edit src/llm-service/.env and set OPENAI_API_KEY=...

# 3. Install deps and migrate the database
( cd src/app-api       && yarn install && yarn db:migrate --name init && yarn db:seed )
( cd src/llm-service   && yarn install )
( cd src/canvas-server && yarn install )
( cd src/frontend/canvas-chat && yarn install )

# 4. Start the whole stack (canvas-server + llm-service + app-api + frontend)
./scripts/canvas-stack-start.sh
```

Open `http://localhost:5173` and start drawing. The build runs as a single local user with no auth — bring your own auth in front if you deploy this.

Each service runs in the background and logs to `logs/`. Useful follow-up commands:

```bash
./scripts/canvas-stack-status.sh   # who's up
./scripts/canvas-stack-stop.sh     # stop everything
./scripts/canvas-stack-restart.sh  # full restart
```

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│                       Frontend                            │
│                (Excalidraw + Chat Panel)                  │
│                     localhost:5173                        │
└────────┬──────────────────┬──────────────────┬───────────┘
         │ WebSocket        │ REST/SSE         │ REST
         ▼                  ▼                  ▼
┌────────────────┐  ┌────────────────┐  ┌────────────────┐
│ Canvas Server  │  │  LLM Service   │  │    App API     │
│   Port 3002    │  │   Port 3001    │  │   Port 8787    │
└────────────────┘  └────────────────┘  └────────────────┘
```

Plus these internal edges, not shown above to keep the diagram readable:

- **LLM Service → Canvas Server (Socket.io)** — the LLM joins canvas rooms as a bot participant to apply tool results (create flowchart, etc.).
- **LLM Service → OpenAI** — chat completions, embeddings, and vision input from canvas snapshots.
- **LLM Service → PostgreSQL (Prisma)** — RAG ingestion writes chunks and embeddings directly.
- **App API → PostgreSQL (Prisma)** — owns the schema (users, RAG docs, RAG chunks). LLM Service shares the schema by copying it at install time.

PostgreSQL runs the `pgvector` extension (via the `pgvector/pgvector:pg16` image in `docker-compose.yml`).

| Service | Port | Source |
|---------|------|--------|
| Frontend | 5173 | `src/frontend/canvas-chat/` (git submodule) |
| LLM Service | 3001 | `src/llm-service/` |
| Canvas Server | 3002 | `src/canvas-server/` |
| App API | 8787 | `src/app-api/` |

See [docs/architecture-v2.md](docs/architecture-v2.md) for the deep dive.

## Project Structure

```
embraceboard/
├── docker-compose.yml         # Postgres + pgvector
├── src/
│   ├── frontend/canvas-chat/  # Excalidraw fork with chat panel (submodule)
│   ├── llm-service/           # LLM chat, streaming, tools, RAG
│   ├── app-api/               # User + RAG document persistence
│   └── canvas-server/         # Real-time collaboration
├── scripts/                   # Operational scripts
└── docs/                      # Architecture & API docs
```

## Services

### Canvas Server (`src/canvas-server`)
Real-time collaboration over Socket.io. In-memory rooms, end-to-end encryption passthrough, health/metrics endpoints.

### LLM Service (`src/llm-service`)
Streaming LLM chat with a planning + execution architecture. Native function tools: `list_elements`, `create_flowchart`, `create_mindmap`, `create_kanban`, three snapshot tools (view / canvas / selection), and `search_documents` for RAG over uploaded files. Joins canvas rooms as a Socket.io bot to apply tool results.

### App API (`src/app-api`)
User and RAG document persistence (Prisma + PostgreSQL with pgvector).

### Frontend (`src/frontend/canvas-chat`)
Excalidraw fork with the chat panel integration. Lives in its own repo as a submodule.

## Configuration

Each service has its own `.env.example`. The only value you must set is `OPENAI_API_KEY` in `src/llm-service/.env`. Everything else has a sensible default that matches `docker-compose.yml`.

`STREAM_TOKEN_SECRET` in `src/llm-service/.env` is required and used to sign short-lived JWTs for SSE streams. Generate it once:

```bash
openssl rand -hex 32   # paste into src/llm-service/.env STREAM_TOKEN_SECRET=
```

The two backend services share state through the same Postgres database (Prisma schema lives in `src/app-api/prisma/`); there is no service-to-service HTTP between them.

Per-service detail:

- [src/llm-service/README.md](src/llm-service/README.md)
- [src/app-api/README.md](src/app-api/README.md)
- [src/canvas-server/README.md](src/canvas-server/README.md)

## Scripts

```bash
# Whole stack
./scripts/canvas-stack-start.sh    # Start everything (canvas-server, llm-service, app-api, frontend)
./scripts/canvas-stack-stop.sh     # Stop everything
./scripts/canvas-stack-restart.sh  # Restart everything
./scripts/canvas-stack-status.sh   # Show what's running

# Individual services
./scripts/app-api-start.sh         ./scripts/app-api-stop.sh
./scripts/llm-service-start.sh     ./scripts/llm-service-stop.sh
./scripts/canvas-server-start.sh   ./scripts/canvas-server-stop.sh
./scripts/canvas-chat-dev-start.sh ./scripts/canvas-chat-dev-stop.sh   # frontend dev server
```

## Auth

This repo ships **without** an auth layer — every request runs as a single `local-user`. Suitable for local self-hosting and single-user deployments. If you deploy publicly, put a reverse proxy with auth (Cloudflare Access, Authelia, oauth2-proxy, your own Clerk integration, etc.) in front of the services.

## Documentation

- [docs/architecture-v2.md](docs/architecture-v2.md) — system design
- [docs/api-endpoints.md](docs/api-endpoints.md) — API specifications
- [docs/canvas-server-protocol.md](docs/canvas-server-protocol.md) — WebSocket protocol

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, branching, testing, and PR guidelines. By participating, you agree to the [Code of Conduct](./CODE_OF_CONDUCT.md). Security issues should be reported privately per [SECURITY.md](./SECURITY.md).

## License

MIT
