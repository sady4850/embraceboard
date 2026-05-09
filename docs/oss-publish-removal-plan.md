# OSS Publish — Removal Plan

Plan for stripping payments / subscriptions / Clerk auth so the repo can be published as a self-hostable OSS project where a user can clone, start the services, open the app, and use the canvas + chat without any external account setup beyond an OpenAI API key.

**Goal state:** clone → `docker compose up` (Postgres) → set `OPENAI_API_KEY` → `yarn dev` → open `http://localhost:5173` → use it.

**Scope:** the parent repo and the `canvas-chat` submodule. The three-service architecture (`canvas-server`, `llm-service`, `app-api`) is **kept** — only payments and auth are removed.

---

## Phase 1 — Strip payments / subscriptions / quota

### 1.1 `app-api` — delete files

- `src/app-api/routes/subscription.ts`
- `src/app-api/routes/usage.ts`
- `src/app-api/routes/webhooks-dodopayments.ts`
- `src/app-api/routes/admin.ts` (admin-only subscription/usage management — review before deleting; keep skeleton if needed for non-billing admin actions)
- `src/app-api/services/dodopayments.service.ts`
- `src/app-api/services/subscription.service.ts`
- `src/app-api/services/usage.service.ts`
- `src/app-api/services/payment-health.service.ts`
- `src/app-api/services/webhook-idempotency.service.ts` (only used for payment webhooks — verify before delete)

### 1.2 `app-api/server.ts` — unmount routes

Remove these mounts:
- `app.use("/webhooks", webhooksDodoPaymentsRouter)` (line 114)
- `app.use("/webhooks/", webhookLimiter)` (line 111)
- `app.use("/api/subscription", subscriptionRouter)` (line 145)
- `app.use("/api/usage", usageRouter)` (line 147)
- `app.use("/api/admin", adminRouter)` (line 148) — only if `admin.ts` is fully removed
- `app.use("/api/admin/", adminLimiter)` (line 141)

Drop the corresponding imports.

### 1.3 `app-api` config + env

In `src/app-api/config/index.ts`:
- Remove all `paddle*`, `dodopayments*`, `paywallBypassUserIds`, and tier/quota config keys.
- Remove `tiers` config block.

In `src/app-api/.env.example`:
- Remove `PADDLE_*`, `DODOPAYMENTS_*`, `PAYWALL_BYPASS_USER_IDS`, `CHECKOUT_SUCCESS_URL`, `CHECKOUT_CANCEL_URL`.
- Keep: `DATABASE_URL`, `INTERNAL_API_KEY`, `FRONTEND_URL`, `PORT`, `LOG_LEVEL`.

### 1.4 `app-api` deps (`package.json`)

Remove:
- `dodopayments`

(There is no Paddle SDK currently installed, despite `PADDLE_*` env vars — confirm and clean up.)

### 1.5 `app-api` Prisma schema

Drop models:
- `Subscription`
- `UsageQuota`
- `UsageEvent`
- `WebhookEvent`

Keep models:
- `User` — but remove any fields that exist purely for billing (e.g., `paddleCustomerId`, `subscriptionId` FKs).
- `RagDocument`, `RagChunk` — unrelated to billing.

Generate a migration:
```bash
cd src/app-api
yarn prisma migrate dev --name remove_billing
```

For the OSS publish, a single squashed initial migration is cleaner than carrying the full migration history that includes billing tables — consider resetting the migrations folder before publish.

### 1.6 `llm-service` — strip quota checks

- `src/llm-service/services/usage-tracking.service.ts` — delete file.
- `src/llm-service/routes/chat.ts` — remove `checkQuota(userId)` calls (lines 53, 298) and `trackUsage(...)` calls. Drop the import.
- `src/llm-service/services/rag.service.ts` — remove `checkQuota(userId)` (line 319) and `trackUsage(...)` calls. Drop the import.

### 1.7 Frontend (canvas-chat submodule)

Delete:
- `excalidraw-app/auth-shell/dodopayments-utils.ts` (189 LOC)
- `excalidraw-app/auth-shell/premiumSession.ts` (104 LOC)
- `excalidraw-app/auth-shell/settings/ManageSubscriptionPage.tsx` (264 LOC)
- `excalidraw-app/auth-shell/settings/components/CancelSubscription.tsx` (132 LOC)
- `excalidraw-app/auth-shell/settings/components/PlanCard.tsx` (126 LOC)
- `excalidraw-app/auth-shell/settings/components/InvoiceTable.tsx` (197 LOC)

Edit:
- `excalidraw-app/auth-shell/settings/SettingsSidebar.tsx` — remove the "Subscription" link.
- `excalidraw-app/auth-shell/settings/SettingsPage.tsx` — remove subscription tab/route.
- `excalidraw-app/components/ChatPanel.tsx` — remove `canAccessPremiumFeatures` and any `if (!premium)` branches; treat all features as available.
- Search the submodule for `premium`, `subscription`, `paywall`, `dodopayments` and remove remaining gates.

### 1.8 Docs cleanup (Phase 1)

- Remove `PADDLE_*` and `DODOPAYMENTS_*` references from all README files (`README.md`, `src/app-api/README.md`, `src/llm-service/README.md`).
- Remove the "Subscriptions & Billing" feature bullet from the top-level README.
- Remove `docs/premium-mode-flag-plan.md` and any other internal billing docs.

---

## Phase 2 — Strip Clerk / make auth no-op

> Do this **after** Phase 1 — fewer call sites left to update once subscription/usage routes are gone.

### 2.1 Replace Clerk middleware with stub

**`src/app-api/middleware/auth.ts`** — replace `authenticateClerk = requireAuth()` with:

```ts
export const authenticateClerk: RequestHandler = (req, _res, next) => {
  (req as AuthenticatedRequest).auth = { userId: "local-user", sessionId: "local" };
  next();
};
```

Remove `import { requireAuth } from "@clerk/express"`. `authenticateInternal` stays as-is (still used for service-to-service via `INTERNAL_API_KEY`).

**`src/app-api/server.ts:122`** — drop the `clerkMiddleware({ ... })` mount and its import.

**`src/llm-service/server.ts:3,27,37`** — drop `clerkMiddleware()` and `requireAuth()`. In the `attachUserId` middleware, set `req.auth = { userId: "local-user" }` unconditionally instead of reading from Clerk.

### 2.2 Auto-provision the local user

Replace the Clerk `user.created` webhook flow (which previously created the `User` row in Postgres) with on-demand provisioning: in any code path that reads/writes a `User` row, do an upsert on `userId === "local-user"` so the row is created on first use.

Cleanest place: a small helper called from each route, or a Prisma middleware. Alternatively, seed the user once in `prisma/seed.ts`:

```ts
await prisma.user.upsert({
  where: { id: "local-user" },
  update: {},
  create: { id: "local-user", email: "local@local" },
});
```

…and document `yarn db:seed` in the quickstart.

### 2.3 `app-api/routes/session.ts`

For `local-user`, return `premium: true` (or, since premium gating is gone in Phase 1, drop the field entirely and have the frontend stop reading it).

### 2.4 Remove Clerk deps + env

- `src/app-api/package.json`: remove `@clerk/express`.
- `src/llm-service/package.json`: remove `@clerk/express`.
- `src/frontend/canvas-chat/excalidraw-app/package.json`: remove `@clerk/clerk-react`.
- `.env.example` (all services): remove `CLERK_*` env vars.

### 2.5 Frontend AuthShell removal

The frontend already has a kill switch (`VITE_CANVAS_AUTH_ENABLED=0`), but for the OSS build we should **remove the AuthShell entirely** rather than leave dead code.

Delete:
- `excalidraw-app/auth-shell/AuthGate.tsx` (1,026 LOC)
- `excalidraw-app/auth-shell/AuthShell.components.tsx`
- `excalidraw-app/auth-shell/AuthShellContext.tsx`
- `excalidraw-app/auth-shell/renderWithAuth.tsx`
- `excalidraw-app/auth-shell/api-utils.ts`
- `excalidraw-app/auth-shell/config.ts`
- `excalidraw-app/auth-shell/index.ts`
- `excalidraw-app/auth-shell/settings/SettingsPage.tsx`
- `excalidraw-app/auth-shell/settings/SettingsSidebar.tsx`
- `excalidraw-app/auth-shell/settings/ProfilePage.tsx`
- The whole `auth-shell/` directory once empty.

Edit:
- `excalidraw-app/index.tsx` — replace `renderWithAuth(...)` with a plain `root.render(...)`.
- `excalidraw-app/app_constants.ts` — remove `isAuthShellEnabled` and the auth/premium cookie helpers.
- `excalidraw-app/components/ChatPanel.tsx` — drop `useAuthShell()`, `getToken`, the `Authorization` header on fetch (line 248), and `canAccessPremiumFeatures`.
- `excalidraw-app/components/AppMainMenu.tsx` — drop `useAuthShell()`.
- `excalidraw-app/pdf/pdf-drop-handler.ts` — drop `useAuthShell()` / `authShell` parameter.
- Any other file pulled up by `grep -r "auth-shell\|@clerk" src/frontend/canvas-chat/excalidraw-app`.

### 2.6 Service-to-service identification

API calls from frontend → backends will no longer carry an `Authorization: Bearer <clerk-token>` header. Backends should:
- Not require it (already handled by stubbing `authenticateClerk`).
- Treat every request as `userId === "local-user"`.

`INTERNAL_API_KEY` for `llm-service → app-api` calls **stays in place** — it's a separate concern from end-user auth and protects the internal service boundary.

---

## Phase 3 — Delete the marketing landing page

Delete:
- `src/frontend/landing/` entirely (`index.html`, `pricing.html`, `terms-of-use.html`, `assets/`, `styles/`).

This is product/marketing copy with no code dependency — pure file removal.

---

## Phase 4 — Self-host quickstart infrastructure

### 4.1 `docker-compose.yml` (new file at repo root)

Boots Postgres with `pgvector` extension so `app-api` and `llm-service` can connect with zero setup:

```yaml
services:
  postgres:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_USER: embraceboard
      POSTGRES_PASSWORD: embraceboard
      POSTGRES_DB: embraceboard
    ports: ["5432:5432"]
    volumes: ["pgdata:/var/lib/postgresql/data"]
volumes:
  pgdata:
```

`.env.example` `DATABASE_URL` should match: `postgresql://embraceboard:embraceboard@localhost:5432/embraceboard`.

### 4.2 Top-level `package.json` with workspace scripts (optional but nice)

A single `yarn dev` that launches all four services concurrently (e.g., via `concurrently` or a Procfile-style runner). Otherwise the README documents 4 terminal windows.

### 4.3 README rewrite

Replace the current README quickstart with:

```bash
git clone --recurse-submodules <repo>
cd embraceboard
docker compose up -d
cp src/llm-service/.env.example src/llm-service/.env
# edit .env: set OPENAI_API_KEY
cp src/app-api/.env.example src/app-api/.env
cp src/canvas-server/.env.example src/canvas-server/.env
yarn install
yarn db:migrate && yarn db:seed
yarn dev
# open http://localhost:5173
```

Drop sections about Clerk setup, Paddle, DodoPayments, subscription tiers, paywall bypass.

### 4.4 `docs/` cleanup for public consumption

Move internal/in-progress docs out of public `docs/` (delete or move to a `docs/internal/` that's gitignored):
- `add-markdown-chat-plan.md`
- `welcome-message-streaming-plan.md`
- `snapshot-tools-remaining-items.md`
- `viewport-high-res-implementation-plan.md`
- `viewport-high-res-implementation-research.md`
- `rag-implementation-status.md`
- `create-flowchart-natural-language-tests.md`
- `create-flowchart-test-prompts.md`
- `create-mindmap-test-prompts.md`
- `implementation-phase1-canvas-server-persistent.md`
- `premium-mode-flag-plan.md`
- `railway-deployment-guide.md`, `railway-private-repo-guide.md`
- This file (`oss-publish-removal-plan.md`) once the work is done.

Keep public:
- `architecture-v2.md`
- `api-endpoints.md`
- `canvas-server-protocol.md`
- A new `self-hosting.md` (optional)

Also remove from repo root:
- `DEPLOYMENT-PLAN.md`
- `RAILWAY-DEPLOYMENT-CHECKLIST.md`
- `SESSION-HANDOFF.md`
- `frontends.md` (review first)

---

## Phase 5 — Final pre-publish hygiene

- Add `LICENSE` (MIT, per current README claim).
- Add `SECURITY.md` with disclosure email.
- Add `.github/ISSUE_TEMPLATE/` and `PULL_REQUEST_TEMPLATE.md`.
- Add a minimal CI workflow: lint + typecheck + tests on PR.
- Resolve the private `@sady4850/prisma-client` dependency in `llm-service` (publish publicly, vendor in, or inline schema).
- Decide on `.npmrc` strategy — currently references private GitHub Packages registry. Either remove or document.
- Decide on submodule pinning strategy (tag a clean release of `canvas-chat`).
- Re-run `gitleaks git --no-banner` on the final tree before flipping to public.
- Fix the 3 known gitleaks findings:
  - `src/llm-service/.env.example:52` — replace `INTERNAL_API_TOKEN=de7fff…` hex with placeholder.
  - `scripts/canvas-stack-start.sh:90` and `scripts/canvas-stack-restart.sh:70` — replace hardcoded `pk_test_…` Clerk publishable key with a `${VITE_CLERK_PUBLISHABLE_KEY:-}` reference (or just delete these lines once Clerk is removed in Phase 2).
- Run a fresh `git clone` in a clean directory and walk the README quickstart end-to-end as a new user would.

---

## Suggested execution order

1. **Phase 1** — Payments rip-out (biggest single diff, no deps on other phases). Reviewable as one PR.
2. **Phase 2** — Clerk removal (smaller diff once payments are gone).
3. **Phase 3** — Landing page removal (one-line `git rm -r`).
4. **Phase 4** — docker-compose + README + dev experience.
5. **Phase 5** — Final hygiene + publish.

## Estimated effort

| Phase | Estimate |
|---|---|
| 1 — Strip payments | 1 day |
| 2 — Strip Clerk auth | 4 hours |
| 3 — Delete landing | 5 minutes |
| 4 — Quickstart infra + README | 2 hours |
| 5 — Hygiene + publish | 2-3 hours |
| **Total** | **~2 working days** |

## Out of scope (for now)

- Folding `app-api` into `llm-service`. Keep three services.
- Replacing Clerk with a different auth provider (Lucia, BetterAuth, etc.). Not adding auth back.
- Migrating from Postgres+pgvector to SQLite. Postgres stays; docker-compose makes it painless.
- Removing Excalidraw fork — keep as submodule.
