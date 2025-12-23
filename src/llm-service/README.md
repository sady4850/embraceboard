# EmbraceBoard LLM Service (Responses API)

A lightweight Node/TypeScript Express service that fronts the OpenAI Responses API with Clerk auth, SSE streaming, and in‑memory session/stream state.

## Scripts

- Dev: `yarn dev` (auto‑reload)
- Build: `yarn build`
- Start: `yarn start`

## Env

Copy `.env.example` to `.env` and fill required keys.

### Environment Variables

**OpenAI Configuration:**
- `OPENAI_API_KEY` - OpenAI API key (required)
- `OPENAI_RESPONSES_MODEL_EXEC` - Model for execution (default: gpt-5.1)
- `OPENAI_RESPONSES_MODEL_PLAN` - Model for planning (default: gpt-4o-mini)
- `OPENAI_MAX_OUTPUT_TOKENS` - Maximum output tokens (default: 4096)
- `EXECUTOR_DEFAULT_REASONING_MODE` - Override executor reasoning effort (`none`/`low`/`medium`/`high`, default: `none`)
- `OPENAI_PROMPT_CACHE_RETENTION` (optional) - Prompt cache retention for Responses API (`short` | `long` | `24h`)

**Planning Configuration:**
- `PLANNER_ENABLED` (default: `true`) - Enable/disable planning step
- `PLANNER_USE_HISTORY` (default: `true`) - Include conversation history in planning
- `PLANNER_MAX_HISTORY_MESSAGES` (default: `20`) - Maximum history messages to include

**Authentication:**
- `CLERK_SECRET_KEY` - Clerk secret key (required)
- `STREAM_TOKEN_SECRET` - JWT secret for stream tokens (required)

**Server:**
- `PORT` (default: `3001`) - Server port
- `NODE_ENV` (default: `development`) - Environment
- `FRONTEND_URL` - CORS origin URL

**Snapshots / Scene Mirror:**
- `SNAPSHOT_TTL_SECONDS` (default: `300`) - How long cached snapshots stay fresh
- `SNAPSHOT_MAX_PER_ROOM_BYTES` (default: `10485760`) - Per-room memory cap for all snapshots
- `SNAPSHOT_MAX_SIZE_BYTES` (default: `153600`) - Max allowed single snapshot payload (150KB)
- `SNAPSHOT_DUMP_ENABLED` (default: `false`) - If `true`, dump snapshots to `./logs/snapshots` at repo root (dev only; includes base64 payloads)
- `SNAPSHOT_DUMP_DIR` (optional) - Override dump directory (default: repo-root `logs/snapshots`)

## Routes

- Public: `GET /health`, `GET /ready`
- Protected: `/v1/chat/plan`, `/v1/chat/exec/stream/init`, `/v1/chat/history/:sessionId`
- Stream: `GET /v1/chat/exec/stream/:streamId?access_token=...`, `DELETE /v1/chat/exec/stream/:streamId`

## Notes

- This service uses in‑memory storage and is not horizontally scalable.
- SSE endpoint uses a short‑lived query token (`aud=llm-sse`).
