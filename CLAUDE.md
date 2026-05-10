# CLAUDE.md

Guidance for Claude Code (and other AI assistants) when working in this repository.

## What this project is

EmbraceBoard is an AI-powered collaborative whiteboard built on a fork of Excalidraw. The LLM joins canvas rooms as a participant and can read the canvas (snapshots, element listings) and manipulate it (flowcharts, mindmaps, kanban, free-form elements). RAG runs over uploaded PDFs/text.

For the deep dive, see [ARCHITECTURE.md](./ARCHITECTURE.md). For setup, see [README.md](./README.md). For contributor workflow, see [CONTRIBUTING.md](./CONTRIBUTING.md).

## Service map

| Service | Port | Source | Stack |
|---------|------|--------|-------|
| Frontend | 5173 | `src/frontend/canvas-chat/` (git submodule) | Vite, React, Excalidraw fork |
| LLM Service | 3001 | `src/llm-service/` | Express, OpenAI Responses API, SSE |
| Canvas Server | 3002 | `src/canvas-server/` | Socket.io |
| App API | 8787 | `src/app-api/` | Express, Prisma |
| PostgreSQL | 5432 | `docker-compose.yml` | pgvector |

## Architecture invariants

- **Schema lives in `src/app-api/prisma/schema.prisma`.** `src/llm-service` copies it at install time via its `postinstall` hook. Treat `app-api` as the schema owner; don't edit the copy in `llm-service/prisma/`.
- **No service-to-service HTTP between `app-api` and `llm-service`.** They share state through the Postgres database via Prisma. Don't introduce internal HTTP without a clear reason.
- **`llm-service` connects to `canvas-server` as a Socket.io bot client** to apply tool results into rooms. The bot is not a separate service.
- **Canvas Server is in-memory only.** No persistence layer; rooms vanish on restart. Treat persistence as a non-goal unless the task explicitly asks for it.
- **Auth is a no-op.** Every request runs as a fixed `local-user` (`src/app-api/middleware/auth.ts` injects it). The OSS build assumes a deployer puts an auth proxy in front.

## Code conventions

- TypeScript everywhere. Avoid `any` outside test scaffolding or unavoidable third-party seams.
- Match the file's existing style — formatting follows surrounding code rather than a project-wide formatter config.
- No comments that explain *what* the code does; identifiers should do that. Add comments only when the *why* is non-obvious (a hidden constraint, a workaround, a subtle invariant).
- Prefer editing existing files over creating new ones. Don't add docs files (*.md, READMEs) unless asked.
- No `Co-Authored-By: Claude` or `Generated with Claude Code` footers in commits — keep history clean and professional.

## Test surface

Coverage is light; don't assume a comprehensive suite exists.

- `src/llm-service/` has two test files: `tests/planning.service.test.ts`, `tests/responses-runner.test.ts`. Run via `yarn test:planner` and `yarn test:runner`.
- `src/app-api/` and `src/canvas-server/` have no tests; CI runs `yarn lint` (which is `tsc --noEmit`) on each.
- The frontend submodule has its own test suite (vitest) that the main repo's CI does not run.

## Canvas-chat submodule

The frontend (`src/frontend/canvas-chat/`) is a git submodule that lives in its own repo. Changes there require:

1. A PR in `sady4850/canvas-chat` (`master` branch).
2. A separate PR in this repo bumping the submodule pointer.

Don't accidentally commit a submodule pointer bump in a PR that isn't about that. If the working tree shows the submodule as modified and the current PR is unrelated, run `git checkout HEAD -- src/frontend/canvas-chat`.

## Tools

The submodule has its own AI guidance in `src/frontend/canvas-chat/CLAUDE.md` (Excalidraw monorepo specifics). Don't conflate it with this file.
