# EmbraceBoard App API

User and RAG-document persistence for EmbraceBoard. A small Express + Prisma service that owns the PostgreSQL schema; the LLM service reads through it via a shared Prisma client and an internal API key.

## Quick Start

```bash
# Install dependencies
yarn install

# Configure environment
cp .env.example .env
# Edit .env — set DATABASE_URL

# Generate Prisma client
yarn db:generate

# Create and run migrations
yarn db:migrate --name init

# Seed the local user
yarn db:seed

# Development (auto-reload)
yarn dev

# Production
yarn build && yarn start
```

Server runs on http://localhost:8787.

## API Endpoints

### Health
- `GET /health` — service liveness

### Session
- `GET /api/session` — returns the current user; auto-provisions on first access. In the OSS build this is the fixed `local-user`.

### Account
- `DELETE /api/account` — permanently deletes the user and cascades to RAG documents/chunks.

> **Auth note:** the OSS build ships with a no-op auth middleware that injects a fixed `local-user`. Bring your own auth (Clerk, Authelia, oauth2-proxy, …) in front of the service if you deploy it publicly.

## Environment Variables

See [`.env.example`](./.env.example) for the full list. Required:

```bash
DATABASE_URL=postgresql://embraceboard:embraceboard@localhost:5432/embraceboard
```

Optional:

```bash
PORT=8787
NODE_ENV=development
FRONTEND_URL=http://localhost:5173
FRONTEND_URLS=http://localhost:5173,http://localhost:4173,http://localhost:5172
```

> The two backend services (`app-api` and `llm-service`) currently share state through the same Postgres database via Prisma — there's no service-to-service HTTP. Both services run the same schema; `llm-service` copies it from this directory at install time.

## Database

### Commands
```bash
yarn db:generate         # Generate Prisma client
yarn db:migrate          # Create/run dev migrations
yarn db:migrate:deploy   # Apply migrations (production)
yarn db:seed             # Seed the local user
yarn db:reset            # WARNING: drops and recreates the DB
yarn db:studio           # Open Prisma Studio
```

### Schema

```
User (1) ──→ (0..*) RagDocument (1) ──→ (0..*) RagChunk
```

**Models:**
- **User** — id, externalUserId (unique), email, displayName
- **RagDocument** — uploaded source document (PDF/text); status PENDING / PROCESSING / COMPLETED / FAILED
- **RagChunk** — chunked text with a 1536-dim pgvector embedding

The schema requires the `vector` PostgreSQL extension. The `pgvector/pgvector:pg16` image used in the repo's `docker-compose.yml` ships it preinstalled.

The schema file is the single source of truth; `src/llm-service` copies it at install time via its `postinstall` hook.

## Development

```bash
yarn dev          # Development with auto-reload
yarn build        # Build TypeScript
yarn start        # Start production server
yarn lint         # Type-check (tsc --noEmit)
```

Smoke-test the running server:

```bash
curl http://localhost:8787/health
curl http://localhost:8787/api/session
```

## Troubleshooting

**Database connection fails**
- Verify `DATABASE_URL` and that Postgres is reachable
- For managed databases, append `?sslmode=require`

**`type "vector" does not exist`**
- The `vector` extension is missing. Use the `pgvector/pgvector` image (already wired in `docker-compose.yml`) or run `CREATE EXTENSION vector;` in your database.

**Prisma client out of sync**
```bash
yarn db:generate
```

**Migration conflicts in development**
```bash
yarn db:reset    # WARNING: deletes all local data
```
