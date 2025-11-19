# MCP HTTP Transport Authentication Plan

## Goal
Add strict authentication in front of the MCP server HTTP transport so only trusted callers (llm-service or approved clients) can issue tool calls.

## Current State
- `src/mcp-server/src/index.ts` sets up `StreamableHTTPServerTransport` when `MCP_HTTP_PORT` is provided.
- Incoming requests can optionally include `X-Room-Id`, but no authentication/authorization is enforced.
- MCP server then forwards requests to llm-service using the internal token, so any unauthenticated caller could access live canvas data.

## Proposed Approach
1. **Introduce MCP HTTP auth token**
   - Add environment variable `MCP_HTTP_AUTH_TOKEN` (for the MCP server process).
   - Document this in `src/mcp-server/.env.example` and `docs/mcp-canvas-list-elements.md`.

2. **Validate token in MCP HTTP handler**
   - In the HTTP server callback (`src/mcp-server/src/index.ts`, around lines 120-180):
     - Before calling `httpTransport.handleRequest`, verify the header `Authorization: Bearer <token>` or a custom header (e.g., `X-MCP-Auth`).
     - If the header is missing or mismatched, return HTTP 401 with a JSON error (`{"error":"Unauthorized"}`) and log the attempt.
     - Ensure this check runs whether the server is room-scoped or multi-room.

3. **Optional: support multiple tokens / mTLS**
   - For future proofing, consider allowing a comma-separated list (e.g., `MCP_HTTP_AUTH_TOKENS`) or pluggable validation to prepare for multi-client use.

4. **llm-service configuration**
   - Add `MCP_SERVER_TOKEN` to `/openai/` tool registration: already present, but clarify that it sets the `Authorization` header when calling the MCP HTTP transport.
   - Ensure `.env.example` and docs emphasize that OpenAI integration requires matching MCP tokens on both sides.

5. **Testing**
   - Unit/integration tests: start MCP server with HTTP port and auth token, then hit `http://localhost:$MCP_HTTP_PORT` with/without credentials to verify 200 vs 401.
   - Add documentation steps for verifying authentication (curl examples in `docs/mcp-phase1-setup.md`).

6. **Rollout**
   - Require `MCP_HTTP_AUTH_TOKEN` whenever `MCP_HTTP_PORT` is set; fail fast at startup if one is missing.
   - Coordinate with llm-service deployment to provide `MCP_SERVER_TOKEN` so the executor path keeps working.

## Deliverables
- Code changes in `src/mcp-server/src/index.ts` (HTTP handler) + supporting config files.
- Updated docs (`docs/mcp-canvas-list-elements.md`, `docs/mcp-phase1-setup.md`) and `.env` templates.
- Tests demonstrating 401 enforcement.
