# Contributing to EmbraceBoard

Thanks for your interest. This guide covers the basics; the [README](./README.md) and per-service READMEs cover deeper setup.

## Code of Conduct

This project adheres to the [Contributor Covenant](./CODE_OF_CONDUCT.md). By participating, you agree to uphold it.

## Reporting issues

- **Bugs and feature requests**: open a GitHub issue using the templates in `.github/ISSUE_TEMPLATE/`.
- **Security vulnerabilities**: please **do not** open a public issue. See [SECURITY.md](./SECURITY.md).

When filing a bug, include the affected service (frontend / llm-service / canvas-server / app-api), Node version, OS, and a minimal reproduction.

## Local setup

### Requirements

- Node.js 18+
- Yarn 1.x (classic)
- Docker (for the Postgres + pgvector container)
- An OpenAI API key (only needed to actually exercise the LLM service)
- macOS or Linux. The `scripts/*.sh` helpers are bash and require WSL on Windows.

### One-time clone

The frontend (`src/frontend/canvas-chat/`) is a git submodule, so clone with `--recurse-submodules`:

```bash
git clone --recurse-submodules https://github.com/sady4850/embraceboard.git
cd embraceboard
```

If you forgot the flag:

```bash
git submodule update --init --recursive
```

### Bring up the stack

```bash
# 1. Start Postgres + pgvector
docker compose up -d

# 2. Configure env files (only OPENAI_API_KEY needs a real value)
cp src/app-api/.env.example       src/app-api/.env
cp src/llm-service/.env.example   src/llm-service/.env
cp src/canvas-server/.env.example src/canvas-server/.env
# edit src/llm-service/.env and set OPENAI_API_KEY=...

# 3. Install + migrate
( cd src/app-api       && yarn install && yarn db:migrate --name init && yarn db:seed )
( cd src/llm-service   && yarn install )
( cd src/canvas-server && yarn install )
( cd src/frontend/canvas-chat && yarn install )

# 4. Run the stack
./scripts/canvas-stack-start.sh
```

The frontend serves at <http://localhost:5173>. Use `./scripts/canvas-stack-{status,stop,restart}.sh` to manage it.

## Development workflow

### Branching

- Branch from `main`. We don't use long-lived feature branches.
- Use a short, descriptive prefix:
  - `fix/<thing>` for bug fixes
  - `feat/<thing>` for features
  - `docs/<thing>` for doc-only changes
  - `oss/<thing>` for OSS-readiness or repo-meta changes
- One concern per branch. Two concerns → two branches.

### Commits

- Imperative mood: "Fix scene mirror race", not "fixed" or "fixes".
- Body wrapped at ~72 cols. Explain the **why** when it isn't obvious from the diff.
- No `Co-Authored-By: Claude` or `Generated with Claude Code` footers — keep history clean.

### Pulling submodule updates

If `src/frontend/canvas-chat/` is ahead of the pinned commit on `main`, the working tree will show the submodule as modified. Don't accidentally bump it in a PR that isn't *about* bumping it — `git checkout HEAD -- src/frontend/canvas-chat` resets the pointer.

## Type-check, lint, and tests

Each backend service is independent. Type-check the one you touched:

```bash
( cd src/app-api       && yarn lint )
( cd src/llm-service   && yarn lint )
( cd src/canvas-server && yarn lint )
```

`llm-service` has the only meaningful test suite right now:

```bash
cd src/llm-service
yarn test:planner
yarn test:runner
```

> Test coverage is light — `app-api` and `canvas-server` have no tests, and `llm-service` only covers the planner and the SSE runner. Adding tests around the area you're changing is welcome.

### CI

`.github/workflows/ci.yml` runs `yarn lint` for every service and the two `llm-service` test scripts on every PR. PRs must be green before merge.

## Pull requests

1. Push your branch and open a PR using the [PR template](./.github/PULL_REQUEST_TEMPLATE.md).
2. Title: short, imperative, ≤70 chars.
3. Body: what changed, why, and how you tested.
4. Link related issues.
5. Keep PRs focused. A pure refactor + a behavior change in one PR is harder to review and harder to revert.
6. If you added env vars, update the relevant `.env.example`.
7. If you changed user-visible behavior or setup, update the README(s).

## Code style

- TypeScript everywhere. No `any` outside test scaffolding or unavoidable third-party seams.
- Match the existing style of the file you're editing — formatting follows the surrounding code rather than a project-wide formatter config.
- Don't add comments to explain *what* the code does; identifiers should do that. Add comments only when the *why* is non-obvious.

## Architecture quick reference

| Service | Port | Source |
|---------|------|--------|
| Frontend | 5173 | `src/frontend/canvas-chat/` (submodule) |
| LLM Service | 3001 | `src/llm-service/` |
| Canvas Server | 3002 | `src/canvas-server/` |
| App API | 8787 | `src/app-api/` |

Postgres on `localhost:5432` (via `docker-compose.yml`).

See [docs/architecture-v2.md](./docs/architecture-v2.md) for the deep dive.
