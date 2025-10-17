# Plan: AI Register Endpoint (/v1/ai/register)

## Overview

Add an endpoint for registering an AI bot as a collaboration participant in a Canvas collaboration room. The bot represents an automated collaborator that will later perform actions via an MCP server. Until the MCP server is implemented, registration will be a lightweight operation that records intent and basic presence metadata so the frontend can proceed with chat UX and assume a bot is available.

## Goals

- Provide a stable endpoint the frontend can call (`/v1/ai/register`) to invite/register an AI participant to a given room.
- Validate input, authenticate the caller, and make registration idempotent per `roomId`.
- Store a minimal in-memory record for the registered bot (subject to TTL / cleanup).
- Prepare clear seams to integrate a real bot connection (Socket.io to Canvas Server + MCP execution) later.

## Service & Routing

- Implement in LLM Service (`src/llm-service`).
- Protected route (Clerk): mounted under `/v1/ai/register` in the service.
- Clients must use `/v1/ai/register` (no `/api/*` alias maintained).

## Endpoint Contract

- Method: `POST`
- Path: `/v1/ai/register`

Request body (JSON):
```json
{
  "roomId": "string",
  "roomKey": "string",
  "username": "AI Assistant"
}
```

Response (200):
```json
{
  "success": true,
  "bot": {
    "botId": "bot_<generated>",
    "roomId": "room_...",
    "username": "AI Assistant",
    "status": "registered"
  },
  "requestId": "req_..."
}
```

Common error responses:
- 400 `BAD_REQUEST` – missing/invalid `roomId` or `roomKey`
- 409 `ALREADY_REGISTERED` – bot already registered for this `roomId`
- 500 `INTERNAL_ERROR` – unexpected failure

## Auth & Security

- Requires valid Clerk session (same as other `/v1` routes).
- Attaches `userId` via `attachUserId` middleware.
- For Phase 1, we do not verify `roomKey` with Canvas Server; we simply store it for later use by the bot connector. We will tighten this once bot connectivity is implemented.
- Consider basic rate-limiting at the gateway/proxy layer.

## Validation

Add a Zod schema (mirroring existing pattern) under `src/llm-service/types/schemas.ts`:
```ts
export const RegisterAIRequestSchema = z.object({
  roomId: z.string().min(1),
  roomKey: z.string().min(1),
  username: z.string().min(1).default('AI Assistant').optional(),
});
```
Use `validateRequest(RegisterAIRequestSchema)` middleware in the route.

## Internal Behavior (Phase 1)

1. Validate request and ensure `userId` is attached.
2. Check in-memory registry for existing bot for `roomId`.
   - If exists, return `200` with existing bot info (`status: "registered"`).
3. Create a bot record:
   - `botId`: `bot_${Date.now()}_${random}`
   - `roomId`, `roomKey`, `username`, `userId`, `createdAt`
   - `status: "registered"`
4. Store in a lightweight in-memory map (`botRegistry` service module).
5. Return success response with the bot record (excluding the raw roomKey in response for safety).

Notes:
- The registry lives in memory; not horizontally scalable. Acceptable for Phase 1, consistent with the current service model.
- Optionally set a TTL (e.g., 1 hour) and periodic cleanup.

## Future Behavior (Phase 2, with MCP)

When the MCP server is implemented:
- Introduce a `botManager` that can:
  - Establish a Socket.io client connection to the Canvas Server using `roomId`/`roomKey`.
  - Maintain presence as a participant (username shown as "AI Assistant").
  - Receive and execute tool calls routed from the LLM Service via MCP tools.
- Update `/v1/ai/register` to trigger the bot connection/handshake and return `status: "connected"` when ready.
- Add complementary endpoints:
  - `DELETE /v1/ai/unregister` – disconnect bot from a room and remove registry entry.
  - `GET /v1/ai/status?roomId=...` – report connection + health.

## Data Model (In-Memory)

```ts
type BotRecord = {
  botId: string;
  roomId: string;
  roomKey: string; // stored only server-side
  username: string;
  userId: string; // inviter/requester
  status: 'registered' | 'connecting' | 'connected' | 'error';
  createdAt: string;
};

// botRegistry: Map<string /* roomId */, BotRecord>
```

## Implementation Steps

1. Add Zod schema: `RegisterAIRequestSchema` in `src/llm-service/types/schemas.ts`.
2. Add `bot-registry` service module for in-memory storage + TTL cleanup.
3. Add route file `src/llm-service/routes/ai.ts` with `POST /v1/ai/register` using `validateRequest`.
4. Mount router in `src/llm-service/server.ts` under `/v1/ai`.
5. Ensure frontend uses the LLM base URL and calls `/v1/ai/register` directly.
6. Return idempotent success if bot already registered for the room.
7. Log registration and basic metrics (count/room).

## Test Plan (Manual)

- Pre-req: LLM Service running with Clerk dev session or mocked auth.
- Request:
  ```bash
  curl -X POST http://localhost:3001/v1/ai/register \
    -H "Authorization: Bearer <clerk_session_jwt>" \
    -H "Content-Type: application/json" \
    -d '{"roomId":"room_abc","roomKey":"key_xyz","username":"AI Assistant"}'
  ```
- Expect `200` with `success: true` and `bot.status: "registered"`.
- Re-send same payload and expect idempotent `200` with same `botId`.

## Open Questions / Config

- Do we need per-user quotas for bot registrations? (Out of scope for Phase 1.)
- Should we verify `roomKey` against Canvas Server at registration time? (Planned for Phase 2.)
- TTL duration for in-memory registry (default 60 minutes?).

## Acceptance Criteria

- Frontend `useInviteAI` hook receives `200 OK` and treats bot as invited.
- Repeated invocations are idempotent.
- No crashes when LLM Service is scaled to a single instance; behavior documented as in-memory.
