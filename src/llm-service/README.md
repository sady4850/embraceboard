# EmbraceBoard LLM Service (Responses API)

A lightweight Node/TypeScript Express service that fronts the OpenAI Responses API with Clerk auth, SSE streaming, and in‑memory session/stream state.

## Scripts

- Dev: `yarn dev` (auto‑reload)
- Build: `yarn build`
- Start: `yarn start`

## Env

Copy `.env.example` to `.env` and fill required keys.

## Routes

- Public: `GET /health`, `GET /ready`
- Protected: `/v1/chat/plan`, `/v1/chat/execute`, `/v1/chat/exec/stream/init`, `/v1/chat/history/:sessionId`
- Stream: `GET /v1/chat/exec/stream/:streamId?access_token=...`, `DELETE /v1/chat/exec/stream/:streamId`

## Notes

- This service uses in‑memory storage and is not horizontally scalable.
- SSE endpoint uses a short‑lived query token (`aud=llm-sse`).

