## MCP Tool Spec: list_elements

### Purpose
- Provide the model with a reliable way to retrieve every known canvas element together with `isInViewport` annotations.
- Automatically flag which elements intersect the most recent viewport the bot has observed; callers do **not** choose a scope.

### Project Structure
This implementation assumes a monorepo structure with services at the same level:
```
project-root/
  src/
    frontend/
      canvas-chat/           ← Excalidraw-based frontend
    canvas-server/           ← Socket.io relay for collaboration
    llm-service/             ← Hosts bot, maintains scene mirror, OpenAI integration
    mcp-server/              ← MCP protocol adapter (new)
  packages/                  ← Optional: shared contracts/types
```

Key points:
- `mcp-server` and `llm-service` are sibling directories under `src/`
- Both services can import shared contracts via workspace packages or relative imports
- Services are independently deployable but share the same repository

### Architecture (end-to-end flow)
- Frontend (canvas-chat)
  - Opens chat panel, automatically invites the bot into the room (no manual user action required).
  - Continues to broadcast Excalidraw collaboration traffic and `USER_VISIBLE_SCENE_BOUNDS`.
- canvas-server
  - Socket.io relay; forwards encrypted collaboration payloads.
  - No persistence, no direct API for element listing.
- llm-service (hosts the bot)
  - Bot joins once per `roomId` and maintains an in-memory mirror of the scene (elements) by decrypting `SCENE_INIT`/`SCENE_UPDATE`.
  - Tracks last-known viewports per participant from `USER_VISIBLE_SCENE_BOUNDS`.
  - Exposes internal, authenticated endpoint for MCP to query:
    - POST /internal/bot/:roomId/list-elements
- mcp-server [new]
  - Registers tool `list_elements` to the model.
  - Fulfills calls by invoking llm-service internal endpoints (never holds roomKey, never opens sockets).

Rationale: Single authoritative bot per room avoids duplicate joins and crypto complexity. MCP remains stateless and tool-focused; llm-service is the trust boundary for secrets and scene state.

### Why a Separate MCP Server
- External integration: third-party developers and users can run MCP servers that interact with canvas via the authenticated internal API, enabling ecosystem extensions without direct access to canvas-server or room secrets.
- Testability without API keys: enables local testing via MCP-capable clients (e.g., Claude Desktop, Cline) without provisioning an OpenAI API key.
- Single tool surface: the same contract and behavior are exercised by both external MCP clients and the OpenAI path, reducing drift.
- Security boundary: llm-service keeps room keys and scene mirror; mcp-server only forwards validated queries and never handles secrets.
- Operational decoupling: mcp-server can be deployed, versioned, and rate-limited independently from llm-service.

Latency considerations and mitigations:
- Co-locate mcp-server and llm-service (same host/VPC) and use HTTP keep-alive; typical added p95 is a few milliseconds.
- Apply a strict timeout (2s) with clear error mapping.
- Instrument both sides (duration, error codes) to monitor the hop; fail closed (no partial data).

### External MCP Client Workflow (Phase 1: Development/Testing)

**Room Context Configuration:**
For Phase 1, MCP server is room-scoped: each server instance is configured with a specific roomId at startup.

**User Workflow:**
1. Open canvas in browser and observe the URL:
   ```
   http://localhost:5173/#room=90af65367ee9ffcfadad,jSmqkew7B5YufU2RsGwjlQ
                               └──────roomId──────┘  └────roomKey────┘
   ```

2. Extract roomId (the portion before the comma):
   ```
   90af65367ee9ffcfadad
   ```

3. Configure MCP client (Claude Desktop or Claude Code) with the roomId and llm-service connection:

   **Claude Desktop** (`~/Library/Application Support/Claude/claude_desktop_config.json`):
   ```json
   {
     "mcpServers": {
       "canvas": {
         "command": "node",
         "args": [
           "/path/to/mcp-server/dist/index.js",
           "--room-id", "90af65367ee9ffcfadad"
         ],
         "env": {
           "LLM_INTERNAL_BASE_URL": "http://localhost:3001",
           "LLM_INTERNAL_TOKEN": "your-shared-secret-token-here"
         }
       }
     }
   }
   ```

   **Claude Code** (`.claude/settings/mcp.json`):
   ```json
   {
     "mcpServers": {
       "canvas": {
         "command": "node",
         "args": [
           "/path/to/mcp-server/dist/index.js",
           "--room-id", "90af65367ee9ffcfadad"
         ],
         "env": {
           "LLM_INTERNAL_BASE_URL": "http://localhost:3001",
           "LLM_INTERNAL_TOKEN": "your-shared-secret-token-here"
         }
       }
     }
   }
   ```

   **Required configuration:**
   - `--room-id`: The room ID extracted from canvas URL (portion before comma)
   - `LLM_INTERNAL_BASE_URL`: Base URL of llm-service internal API (e.g., `http://localhost:3001`)
   - `LLM_INTERNAL_TOKEN`: Shared secret for authenticating to llm-service (must match llm-service's `INTERNAL_API_TOKEN`)

   **Optional configuration:**
   - `LLM_INTERNAL_TIMEOUT_MS`: Request timeout in milliseconds (default: 2000)

4. Restart Claude Desktop/Code to load the MCP server

5. User can now query canvas elements naturally:
   ```
   User: "List all rectangles on my canvas"
   Claude: [calls list_elements with configured roomId]
   ```

**Security Note:**
- MCP server only needs the roomId (first part before comma), NOT the roomKey
- The roomKey is only needed by clients that join the socket directly (frontend, llm-service bot)
- MCP server queries llm-service API, which already has an authenticated bot in the room
- For convenience, mcp-server should parse and extract roomId if given the full fragment

**Switching Rooms:**
To work with a different room, update the `--room-id` argument in the config and restart the MCP client. For dynamic room switching without restart, see Future Extensions.

**Testing Workflow:**
1. Start llm-service (with bot ready to join rooms)
2. Start mcp-server with `--room-id` flag
3. Open canvas in browser (bot is automatically invited when chat panel opens)
4. Connect Claude Desktop/Code to mcp-server
5. Use natural language to query canvas elements
6. Verify results match canvas state (no OpenAI API key needed)

### Tool Contract
- name: list_elements
- description: List canvas elements and annotate each with `isInViewport`; filters (ids, types, tags, text snippets) are optional.

**Note on roomId parameter:**
- **MCP tool schema**: Does NOT include `roomId` parameter (users don't provide it)
- **How roomId is provided (two separate paths):**
  - **External MCP clients**: mcp-server gets roomId from startup configuration (`--room-id` flag) and passes it to llm-service internal API
  - **OpenAI bot**: llm-service extracts roomId from conversation context and passes it directly to internal services (does NOT call mcp-server or MCP tool)

### Ownership & Contracts (Single Source of Truth)
- Source of truth: mcp-server owns this tool's contract and registration.
- Recommended layout:
  - `src/mcp-server/contracts/list_elements.ts` — Zod/TS schemas for Params/Response + `TOOL_VERSION`.
  - `src/mcp-server/tools/list_elements.ts` — tool registration that uses the contract.
- Sharing with llm-service:
  - Prefer a workspace package (e.g., `packages/contracts`) re-exporting these schemas/types.
  - Alternatively, publish/export `@embraceboard/mcp-contracts` from mcp-server and import in llm-service.
- Versioning:
  - Export `export const TOOL_VERSION = '1.0.0'` alongside schemas. Bump on breaking changes.
  - Log the version in both services on startup.

Parameters (JSON Schema shape)
```json
{
  "type": "object",
  "properties": {
    "filter": {
      "type": "object",
      "properties": {
        "ids": { "type": "array", "items": { "type": "string" } },
        "type": { "type": "array", "items": { "type": "string" } },
        "tags": { "type": "array", "items": { "type": "string" } },
        "textContains": { "type": "string" }
      },
      "additionalProperties": false,
      "description": "Optional filters object. All properties are optional."
    }
  },
  "additionalProperties": false
}
```

Note: `roomId` is NOT in the tool parameters—it's provided to mcp-server via configuration or injected by llm-service.

Returns
```json
{
  "elements": [
    {
      "id": "string",
      "type": "rectangle",
      "x": 0, "y": 0, "width": 100, "height": 50,
      "text": "optional",
      "style": { "fill": "string", "stroke": "string", "strokeWidth": 1, "opacity": 1 },
      "meta": { "tags": ["string"] },
      "zIndex": 0,
      "groupIds": [],
      "isInViewport": false
    }
  ],
  "count": 123,
  "usedViewport": { "x": 0, "y": 0, "width": 0, "height": 0, "zoom": 1, "sourceUserId": "string" }
}
```

**Field semantics:**
- `count`: The number of elements returned after filtering (length of elements array).
- `elements[].isInViewport`: Boolean flag indicating whether the element intersects the viewport that was last observed for the room. This flag is always present; it is `false` when no viewport is currently known.
- `usedViewport`: Optional object describing the viewport that was used to compute `isInViewport`. Includes:
  - `x`, `y`, `width`, `height`: Viewport bounds in world/canvas coordinates.
  - `zoom`: Zoom level (informational; filtering uses world-space coordinates).
  - `sourceUserId`: The user or socket whose viewport was used (helps trace which participant's camera supplied the bounds).

### Viewport Resolution

- There is no `scope` parameter and no explicit `viewport` argument in the tool contract.
- llm-service continuously tracks `USER_VISIBLE_SCENE_BOUNDS` events per participant and keeps the freshest viewport per room.
- When `list_elements` is called, the service attaches the most recent viewport (if any) to the response and tags every element with `isInViewport` accordingly.
- If no viewport has been observed recently, `usedViewport` is omitted and all `isInViewport` flags are `false`.
- Keeping the canvas open and moving (pan/zoom) ensures the bot has an up-to-date viewport to reference, but the tool never fails simply because a viewport is missing.

Coordinate space: world/canvas space. Zoom is informational for clients; intersection uses world-space axis-aligned bounding boxes. For rotated elements, the AABB is computed to encompass the rotated shape (i.e., the bounding box is recalculated after rotation to remain axis-aligned). The viewport is only used for tagging; the tool still returns every element after applying filters.

### Filtering Pipeline
Apply in the following order (short-circuit early where possible):
1) ids
2) type
3) tags (case-insensitive matching after trimming whitespace)
4) textContains (case-insensitive substring on element text where applicable)

Filter semantics:
- Across categories (`ids`, `type`, `tags`, `textContains`), filters combine with AND.
- Within arrays (`type`, `tags`), matching is ANY-of (OR).
- `tags`: matched case-insensitively after trimming whitespace from both filter values and element tag values.
- `textContains`: matched case-insensitively; only applies to elements that carry text; non-text elements do not match.

Ordering:
- Results are sorted by `zIndex` ascending, then by `id` ascending, for deterministic output.


### Errors
- ROOM_NOT_READY: bot not yet joined or mirror not initialized.
- INVALID_PARAMS: schema validation or impossible combinations.
- INTERNAL_ERROR: unexpected server error.

### Interaction Contract (mcp-server → llm-service)
**IMPORTANT**: This contract is ONLY for external MCP clients. llm-service NEVER calls mcp-server for OpenAI integration.

- Responsibility
  - **External MCP clients**: mcp-server uses `roomId` from startup configuration (`--room-id` flag).
  - mcp-server must pass `roomId` in the internal API path.
  - **OpenAI bot path**: llm-service extracts `roomId` from conversation context and calls services directly (NOT via mcp-server).
- AuthN/AuthZ
  - mcp-server includes `X-Internal-Token: <secret>` header on every internal request.
  - llm-service validates the token; reject with 401/403 on failure.
- Timeouts and retries
  - mcp-server sets a per-request timeout of 2s; do not retry on POST (idempotent in practice but treat as non-retry to avoid thundering herd).
- Error mapping
  - 401/403 → MCP error: FORBIDDEN
  - 404 (room/bot not ready) → MCP error: ROOM_NOT_READY
  - 422 (validation) → MCP error: INVALID_PARAMS
  - 500 → MCP error: INTERNAL_ERROR

### llm-service Internal API (consumed via mcp-server)
**This API is invoked by mcp-server for both external MCP clients and the OpenAI executor path (llm-service registers the MCP server as a remote tool).**

Security
- Internal-only, authenticated via `X-Internal-Token: <secret>` (or mTLS).
- Never returns roomKey or secrets. Logs only counts and filter metadata.

Endpoint
- POST `/internal/bot/:roomId/list-elements`
  - Body: `{ filter? }`
  - Returns: `{ elements[], count, usedViewport? }`

### OpenAI Integration

**Architecture Overview:**
```
External MCP Clients (Claude Desktop/Code)
  → mcp-server (protocol adapter, stateless)
    → llm-service internal HTTP API

OpenAI Bot (llm-service)
  → llm-service internal implementation (direct, in-process)
```

**Key principle:** Single execution path. The MCP server is the authoritative tool executor, and llm-service simply forwards OpenAI tool calls to it over HTTP (with `X-Room-Id` and optional bearer auth).

**Implementation:**
- **mcp-server** owns and exports the tool contract/schema as a shared package (`@embraceboard/mcp-server` or workspace package).
- **llm-service** imports the contract to ensure consistency across both integration paths.
- **llm-service** contains the canonical implementation:
  - Scene mirror service (bot maintains decrypted canvas state)
  - Element filtering service (filtering pipeline logic)
  - Internal HTTP API endpoints (for mcp-server to call)
  - OpenAI tool handlers (call filtering service directly, in-process)

**OpenAI Tool Registration:**
- llm-service registers an OpenAI tool named `list_elements` using the imported schema from mcp-server contracts.
- Call loop (high-level):
  1) Send chat completion with tools array (contains `list_elements`).
  2) On tool_calls, llm-service handler calls internal filtering service directly with validated params.
  3) Filtering service queries scene mirror, applies filters, returns elements.
  4) llm-service posts the tool result back to OpenAI; loop until final assistant message.

**Code Organization:**
```
llm-service/
  services/
    scene-mirror.service.ts      ← Bot maintains canvas state
    element-filter.service.ts    ← Core filtering logic (single implementation)
  routes/internal/
    list-elements.ts             ← HTTP endpoint (calls element-filter.service)
  openai/tools/
    list-elements.ts             ← OpenAI tool handler (calls element-filter.service)
```

**Benefits:**
- Single implementation: filtering logic in `element-filter.service.ts` used by both paths
- No HTTP overhead for OpenAI tool calls (direct in-process function call)
- Contract consistency: both paths use schema imported from mcp-server
- No circular dependency: llm-service never calls mcp-server

**Error Mapping (applies to both paths):**
- Scene mirror/filter service throws typed errors
- Internal HTTP API maps to HTTP status codes (401/403/404/422/500)
- OpenAI handler maps to error messages for model context
- mcp-server maps HTTP status codes to MCP errors

**Tool Naming:**
- Both OpenAI and MCP use the same name: `list_elements`

**Suggested tool description (OpenAI):**
- "List canvas elements, apply filters (ids, type, tags, textContains), and see which ones intersect the viewer's latest viewport via the `isInViewport` flag."

**Testing Strategy:**
- Unit tests: test `element-filter.service.ts` independently
- Integration tests (HTTP path): mcp-server → internal API → filter service
- Integration tests (OpenAI path): tool handler → filter service
- E2E tests: verify both paths return identical results for same inputs

**MCP client testing (no OpenAI key):**
- Start mcp-server and connect from an MCP-capable desktop/chat client.
- Invoke `list_elements` and inspect the returned `elements[].isInViewport` flags to understand what the most recent viewer can see.
- Expected parity: results must match those obtained via the OpenAI tool call, since both paths use the same contract and internal implementation.

Example Request
```http
POST /internal/bot/room-123/list-elements
X-Internal-Token: ********
Content-Type: application/json

{
  "filter": { "type": ["rectangle","diamond"], "textContains": "approve" }
}
```

Example Response
```json
{
  "elements": [
    {
      "id": "n1",
      "type": "rectangle",
      "x": 100,
      "y": 80,
      "width": 180,
      "height": 60,
      "text": "Approve",
      "style": { "fill": "#fff", "stroke": "#333", "strokeWidth": 1, "opacity": 1 },
      "meta": { "tags": [] },
      "zIndex": 1,
      "groupIds": [],
      "isInViewport": true
    }
  ],
  "count": 1,
  "usedViewport": { "x": 0, "y": 0, "width": 1200, "height": 800, "zoom": 1, "sourceUserId": "user-abc" }
}
```

Example Request (type filter)
```http
POST /internal/bot/room-123/list-elements
X-Internal-Token: ********
Content-Type: application/json

{
  "filter": { "type": ["text","rectangle"] }
}
```

### Implementation Phases

**Phase 1: MCP Server + Internal API** (First Implementation)
- **Goal**: Build and test the MCP tool via external clients (Claude Desktop/Code)
- **Scope**:
  - Implement mcp-server with `list_elements` tool
  - Implement llm-service internal API and scene mirror
  - Test end-to-end via Claude Desktop/Code (no OpenAI API key needed)
- **Components**:
  - ✓ Contracts and schemas
  - ✓ llm-service: scene mirror service, element filter service, internal HTTP API
  - ✓ mcp-server: tool registration, HTTP client to llm-service
  - ✓ Testing: external MCP client workflow
- **Success criteria**:
  - User can connect Claude Desktop/Code to mcp-server
  - Tool calls work end-to-end with live canvas data
  - Filtering and viewport resolution work correctly

**Phase 2: OpenAI Integration** (Second Implementation)
- **Goal**: Enable the tool for OpenAI-powered bot conversations
- **Scope**:
  - Add OpenAI tool registration in llm-service
  - Implement direct tool handler (bypasses mcp-server)
  - Test via OpenAI bot in canvas chat
- **Components**:
  - ✓ llm-service: OpenAI tool handler (reuses existing services)
  - ✓ Testing: verify parity between MCP and OpenAI paths
- **Success criteria**:
  - OpenAI bot can call the tool during conversations
  - Results match MCP client results for identical queries
  - No circular dependencies (llm-service never calls mcp-server)

**Why this phasing?**
- Phase 1 validates the core architecture without OpenAI complexity
- External MCP testing is faster (no API keys, no model costs)
- Phase 2 is additive and low-risk (reuses Phase 1 services)

### Implementation Status

**✅ Completed (as of current session):**
- Step 0: Contracts package (`packages/mcp-contracts`)
- Step 1: llm-service configuration (env vars)
- Step 2: llm-service imports contracts
- Step 3 Part A: Scene mirror service (data structures, query/update methods)
- Step 4: Element filter service
- Step 5: Internal HTTP API route
- Step 7: Logging (basic implementation)
- Step 8: mcp-server configuration
- Step 9: mcp-server tool registration

**✅ PHASE 1 COMPLETE (as of current session):**
- **Step 3 Part B: Socket.io bot client** ← ✅ IMPLEMENTED!
- **Step 3 Part C: Bot invitation flow integration** ← ✅ WIRED UP!
- **Step 3 Part D: Encryption utilities** ← ✅ IMPLEMENTED!
- Step 10: Frontend signals confirmation ← ✅ EXISTS (no changes needed)
- Step 11: Testing ← Ready for E2E testing
- Step 12: Rollout ← Ready for deployment

**Current State:**
- ✅ MCP tool and API contracts work correctly
- ✅ Internal API endpoint is functional
- ✅ Scene mirror service can store and query data
- ✅ **Socket.io bot client connects and populates scene mirror with live canvas data!**
- ✅ Encryption utilities decrypt messages from canvas-server
- ✅ Bot automatically connects when chat panel opens
- ✅ No manual test data population needed - uses live canvas!

**Phase 1 Status: COMPLETE! Ready for end-to-end testing.**

See `docs/bot-client-implementation-summary.md` for detailed implementation notes.

---

### Implementation Plan (Step-by-Step)

## PHASE 1: MCP Server + Internal API

0) **Contracts (single source of truth)** [Phase 1]
   - Create `src/mcp-server/contracts/list_elements.ts` with Zod schemas and TypeScript types
   - Export: `ListElementsParams`, `ListElementsResponse`, `TOOL_VERSION`
   - Set up as workspace package or publishable module for llm-service to import
   - Recommended: use workspace package (e.g., `packages/mcp-contracts`) or configure mcp-server as importable

1) **llm-service: configuration** [Phase 1]
   - Add env var `INTERNAL_API_TOKEN` (shared secret with mcp-server)

2) **llm-service: import contracts** [Phase 1]
   - Import schemas from mcp-server: `import { ListElementsParams, ListElementsResponse } from '@embraceboard/mcp-server/contracts'`
   - Use these schemas for validation in HTTP API (Phase 1) and OpenAI tool handler (Phase 2)
   - This ensures contract consistency without duplication

3) **llm-service: scene mirror service** [Phase 1] (bot integration)

   **Part A: Scene Mirror Service (data structures and query API)**
   - Create `src/llm-service/services/scene-mirror.service.ts`
   - Maintain in-memory state:
     - `elementsByRoomId: Map<RoomId, ExcalidrawElement[]>`
     - `viewportsByRoomId: Map<RoomId, Map<UserId, Viewport>>`
   - Provide query methods:
     - `getElements(roomId: string): ExcalidrawElement[] | undefined`
     - `getViewport(roomId: string, userId?: string): Viewport | undefined`
   - Provide update methods (called by bot client):
     - `initializeRoom(roomId: string): void`
     - `updateElements(roomId: string, elements: ExcalidrawElement[]): void`
     - `updateViewport(roomId: string, userId: string, viewport: Viewport): void`
     - `removeRoom(roomId: string): void`
   - Implement viewport staleness check (30s TTL)
   - Enforce size caps and cleanup on inactivity
   - Throw typed errors: `RoomNotReadyError`, `ViewportNotAvailableError`

   **Part B: Socket.io Bot Client (the "eyes" that feed the mirror)**
   - Create `src/llm-service/services/canvas-bot-client.service.ts`
   - Socket.io client that connects to canvas-server
   - Integration with bot-registry (get/store bot credentials per room)
   - Bot lifecycle management:
     ```typescript
     class CanvasBotClient {
       // Connect bot to a room (called when bot is invited)
       async joinRoom(roomId: string, roomKey: string, username: string, userId: string): Promise<void>

       // Disconnect bot from a room
       async leaveRoom(roomId: string): Promise<void>

       // Get connection status
       getStatus(roomId: string): 'disconnected' | 'connecting' | 'connected' | 'error'
     }
     ```
   - Message handling:
     - **SCENE_INIT**: Decrypt and call `sceneMirrorService.updateElements(roomId, elements)`
     - **SCENE_UPDATE**: Decrypt and merge into existing elements, call `sceneMirrorService.updateElements()`
     - **USER_VISIBLE_SCENE_BOUNDS**: Extract userId and viewport, call `sceneMirrorService.updateViewport()`
   - Encryption/decryption:
     - Import crypto utilities from frontend (or reimplement for Node.js)
     - Use roomKey to decrypt incoming messages
     - Decrypt `SCENE_INIT` and `SCENE_UPDATE` payloads
   - Error handling:
     - Connection failures → mark bot status as 'error' in registry
     - Decryption failures → log error, don't crash
     - Reconnection logic with exponential backoff
   - Configuration:
     - `CANVAS_SERVER_URL` (e.g., http://localhost:3002)
     - `BOT_RECONNECT_ATTEMPTS` (default: 5)
     - `BOT_RECONNECT_DELAY_MS` (default: 1000, with exponential backoff)

   **Part C: Bot Invitation Flow (integrate with existing routes)**
   - When frontend invites bot (via chat panel), it calls llm-service API
   - llm-service receives: `{ roomId, roomKey, username, userId }`
   - Register bot in bot-registry
   - Call `canvasBotClient.joinRoom(roomId, roomKey, username, userId)`
   - Bot connects, listens, and starts feeding scene-mirror-service

   **Part D: Dependencies and Encryption**
   - Add `socket.io-client` to llm-service package.json
   - Encryption implementation (based on frontend's usage):
     - Frontend uses `@excalidraw/excalidraw/data/encryption` package
     - Algorithm: **AES-128-GCM** (frontend sets `ENCRYPTION_KEY_BITS = 128` in constants.ts:340)
     - Key format: **Base64url JWK** (22-character string, NOT regular base64)
     - Key: roomKey (shared secret, part of room URL fragment after comma)
     - IV: Initialization vector (12 bytes), sent with each encrypted message
     - For bot client, options:
       1. **Option A (recommended)**: Use Node.js native crypto module
          - `crypto.createDecipheriv('aes-128-gcm', key, iv)` ← Note: AES-128, not AES-256!
          - Convert base64url roomKey to 16-byte buffer (see example below)
       2. **Option B**: Install `@excalidraw/excalidraw` server-side (if compatible)
       3. **Option C**: Implement decryption matching frontend's encryption.ts
     - Message format from canvas-server:
       ```typescript
       socket.on('client-broadcast', (encryptedData: ArrayBuffer, iv: Uint8Array) => {
         // encryptedData contains the encrypted payload
         // iv is the initialization vector for this message
       })
       ```
     - Decryption flow:
       ```typescript
       const decrypted = await decrypt(encryptedData, roomKey, iv);
       const payload = JSON.parse(decrypted); // { type: 'SCENE_INIT' | 'SCENE_UPDATE' | ..., payload: ... }
       ```

4) **llm-service: element filter service** [Phase 1] (core business logic)
   - Create `src/llm-service/services/element-filter.service.ts`
   - Implement filtering pipeline function:
     ```typescript
     function filterElements(
       elements: ExcalidrawElement[],
       filter?: FilterParams,
       viewport?: Viewport
     ): { elements: Array<ExcalidrawElement & { isInViewport: boolean }>, count: number, usedViewport?: Viewport }
     ```
   - Apply filters in order: ids → type → tags → textContains
   - If a viewport is provided, compute `isInViewport` by checking bbox intersections; otherwise default to `false`
   - Sort results: zIndex ascending, then id ascending
   - Implement world-space AABB intersection utility

5) **llm-service: internal HTTP API route** [Phase 1]
   - Create `src/llm-service/routes/internal/list-elements.ts`
   - Implement `POST /internal/bot/:roomId/list-elements`:
     - Middleware: verify `X-Internal-Token`
     - Validate body using imported `ListElementsParams` schema
     - Get elements from `sceneMirrorService.getElements(roomId)`
      - Resolve viewport best-effort from `sceneMirrorService.getViewport(roomId)` (most recent participant)
      - Call `elementFilterService.filterElements(elements, params.filter, viewport)`
     - Return `{ elements, count, usedViewport? }`
     - Error handling: map typed errors → HTTP status codes (401/403/404/422/500)

## PHASE 2: OpenAI Integration

The OpenAI integration reuses the same MCP server that Claude Desktop/Code call. Instead of executing tools locally, llm-service registers the MCP HTTP transport (`MCP_SERVER_URL`) as a remote tool in every OpenAI Responses request. When the model selects `list_elements`, OpenAI routes the call to the MCP server, which in turn invokes the internal API exactly like any external MCP client. This keeps a single source of truth for tool execution and eliminates the dual implementation problem.

6) **llm-service: MCP configuration for OpenAI path**
   - Expose the MCP server over HTTP (set `MCP_HTTP_PORT` when starting `src/mcp-server`).
   - Configure llm-service with:
     - `MCP_SERVER_URL` – e.g. `http://localhost:4000`
     - `MCP_SERVER_LABEL` (optional, default `embraceboard`)
     - `MCP_SERVER_TOKEN` (optional bearer token enforced by MCP HTTP middleware)
   - When `/v1/chat/exec/stream` detects tools from the plan, it builds a single MCP tool definition (see `chat.ts`) that includes:
     - `server_url`: `MCP_SERVER_URL`
     - `allowed_tools`: filtered list from planner
     - Headers: `Authorization: Bearer <token>` (optional) and `X-Room-Id: <roomId>`
   - There is no longer an in-process `list_elements` helper inside llm-service—the MCP server is the authoritative executor for both external clients and OpenAI sessions.

7) **Responses API runner + tool dispatcher**
   - Add `src/llm-service/services/responses-runner.ts` (or extend `openai.service.ts`) that wraps the OpenAI **Responses API** instead of `chat.completions`.
   - Responsibilities:
     - Build `input` for `client.responses.create` from the current conversation (system prompt + history + latest user turn). For JSON payload, use `instructions` for system text and `input` array for user/assistant turns as recommended by OpenAI.
     - Forward the MCP tool definitions produced in `/v1/chat/exec/stream` (`tools: [{ type: 'mcp', ... }]`).
     - Request streaming mode (`stream: true`). Iterate over events:
       - `response.output_text.delta` → push partial tokens to SSE.
       - `response.error`/`response.refusal` → stop stream, surface error to client.
       - `response.mcp_call_arguments.delta / done` → buffer tool-call arguments and emit `toolCallStart`.
       - `response.output_item.done` for `mcp_call` items → emit `toolCallResult` and continue consuming the stream (OpenAI handles execution by calling the MCP server directly).
     - Support multiple MCP calls per turn (track pending calls by `item_id`).
     - Normalize network errors so the SSE route can turn them into `{ success:false, code }` payloads.

8) **Wire the SSE/chat routes to the runner**
   - When `/v1/chat/exec/stream/init` stores a stream context (see `sessionManager.createStreamContext`), persist `roomId` (require it for canvas-aware sessions).
   - In `/v1/chat/exec/stream/:streamId`, replace the legacy `openai.chat.completions.create({ stream:true })` block with the new runner:
     1. Build the `responseInput` array as today (system plan + conversation history + user turn).
     2. Invoke `responsesRunner.stream({ model, instructions, input, tools: toolDefinitions, roomId, onToken, onError, onToolCallStart, onToolCallResult })`.
     3. Forward streamed tokens/errors to SSE clients, mirroring current behavior (events: `token`, `done`, `error`).
   - Ensure `roomId` is mandatory whenever the chat is in a canvas room; if missing, short-circuit with a 400 so we never call the tool without context or send an MCP request without `X-Room-Id`.

9) **Testing for Phase 2**
   - Add contract tests for `responses-runner` that stub the OpenAI client:
      - Mock `responses.create` to emit MCP call events (`response.mcp_call_arguments.*`, `response.output_item.done`) and assert we surface `toolCallStart`/`toolCallResult` in order.
      - Mock pure text runs to ensure we forward tokens unchanged.
   - End-to-end smoke test:
     1. Start llm-service, mcp-server (stdio + HTTP), and the canvas stack.
     2. Invite the bot, draw a few elements.
     3. Hit `/v1/chat/exec/stream` with a prompt like “List rectangles near my cursor.”
     4. Verify SSE output contains the tool result and matches the MCP internal API for the same room.

10) **Rollout & telemetry**
   - Feature flag the Responses API path (e.g., `USE_RESPONSES_API=true`) so we can fall back to Chat Completions if needed.
   - Log hashed `roomId`, tool latency, and tool result counts from the new runner (same format as Phase 1 HTTP logs) to compare parity between MCP and OpenAI.
   - Update runbooks: document how to rotate `INTERNAL_API_TOKEN`, `OPENAI_RESPONSES_MODEL_*`, `MCP_SERVER_*`, and the new feature flag.
   - Once verified in staging, enable Responses API + MCP tooling for production OpenAI sessions, then remove the fallback once stable.

> ✅ Deliverable for Phase 2 is an OpenAI Responses-based chat flow where the bot invokes `list_elements` through the same MCP server used by external clients, guaranteeing a single execution path and contract.

### Performance & Limits

**Scene Mirror Limits (per room):**
- Max elements per room: 10,000 elements (configurable via env var `MAX_ELEMENTS_PER_ROOM`)
- Max viewport tracking: 100 users per room (configurable via `MAX_VIEWPORTS_PER_ROOM`)
- Viewport TTL: 30 seconds (stale viewports are treated as unavailable)
- Room inactivity timeout: 1 hour (room data cleaned up after no activity)

**Response Limits:**
- Max elements in response: 10,000 (same as room limit; no pagination in v1)
- If a room exceeds element limit during mirroring, bot logs warning and stops accepting new elements until cleanup
- No silent truncation: responses include ALL matched elements after filtering, or return error if limits exceeded

**Performance Characteristics:**
- Filtering is O(n) over current element set in memory
- Viewport intersection uses AABB calculation (fast, constant time per element)
- Timeouts: 2s per internal API call (configured in mcp-server via `LLM_INTERNAL_TIMEOUT_MS`)
- Expected p95 latency: <100ms for typical canvas (100-500 elements)

### Telemetry & Privacy
- Do not log element content or text.
- Log: roomId (hashed), counts, filter keys, duration, error codes.

### Future Extensions
- **Dynamic room switching**: Add `set_active_room(roomId)` tool to allow MCP clients to switch rooms without restart. Requires stateful MCP server with session management.
- **idsOnly flag**: Return only element IDs for lightweight queries.
- **bboxOnly**: Return element bounding boxes and minimal metadata.
- **Additional filters**: createdBy, updatedSince, custom metadata queries.
- **Server-side layout helpers**: Follow-up tools for spatial queries and element manipulation.
- **Graceful fallback**: If bot mirror not ready, optionally accept `elements`/`viewport` from caller for a one-off response.
- **Multi-room MCP server**: Support multiple rooms in a single MCP server instance with room-scoped tool calls or automatic room resolution from user context.

### Notes
- Element `type` values commonly include: `text`, `rectangle`, `diamond`, `ellipse`, `arrow`, `image`. Future types may be added without breaking the response.
- `text` is present only for text-bearing elements; other element types omit it.
- Tags are matched case-insensitively after trimming.
- `style` is a minimal subset for now and may expand over time.

---

## APPENDIX: Detailed Implementation Checklist for Socket.io Bot Client

**This is the critical missing piece for Phase 1 end-to-end functionality.**

### Step-by-Step Implementation Guide

#### 1. Setup and Dependencies

```bash
# Add dependencies to llm-service
cd src/llm-service
npm install socket.io-client
```

**Environment variables to add to `.env.example`:**
```bash
# Canvas Server Configuration
CANVAS_SERVER_URL=http://localhost:3002
BOT_RECONNECT_ATTEMPTS=5
BOT_RECONNECT_DELAY_MS=1000
```

#### 2. Implement Encryption Utilities

**Create `src/llm-service/utils/crypto.ts`:**

```typescript
import crypto from 'crypto';

/**
 * Convert base64url roomKey (JWK format) to Buffer for crypto operations
 *
 * IMPORTANT: Frontend generates keys as 22-character base64url strings (JWK "k" property)
 * for AES-128-GCM (16 bytes), NOT AES-256 (32 bytes).
 *
 * Base64url uses '-' and '_' instead of '+' and '/', and omits padding '='.
 */
export function roomKeyToBuffer(roomKey: string): Buffer {
  try {
    // Convert base64url to base64: replace '-' with '+' and '_' with '/'
    const base64 = roomKey.replace(/-/g, '+').replace(/_/g, '/');

    // Decode to buffer
    const keyBuffer = Buffer.from(base64, 'base64');

    // Validate key length (must be 16 bytes for AES-128)
    if (keyBuffer.length !== 16) {
      throw new Error(
        `Invalid key length: expected 16 bytes for AES-128, got ${keyBuffer.length} bytes. ` +
        `Room key should be 22 characters in base64url format.`
      );
    }

    return keyBuffer;
  } catch (error: any) {
    throw new Error(`Invalid roomKey format: ${error.message}`);
  }
}

/**
 * Decrypt message using AES-128-GCM
 *
 * @param encryptedData - Encrypted payload (ciphertext + 16-byte auth tag)
 * @param roomKey - Room encryption key (22-char base64url JWK string from URL)
 * @param iv - Initialization vector (12 bytes for GCM)
 * @returns Decrypted buffer
 */
export function decryptMessage(
  encryptedData: Buffer,
  roomKey: string,
  iv: Uint8Array
): Buffer {
  try {
    // Convert base64url JWK to 16-byte buffer
    const key = roomKeyToBuffer(roomKey);

    // Create decipher for AES-128-GCM (NOT AES-256!)
    const decipher = crypto.createDecipheriv('aes-128-gcm', key, Buffer.from(iv));

    // Extract auth tag (last 16 bytes of encrypted data)
    const authTag = encryptedData.slice(-16);
    const ciphertext = encryptedData.slice(0, -16);

    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final()
    ]);

    return decrypted;
  } catch (error: any) {
    throw new Error(`Decryption failed: ${error.message}`);
  }
}

/**
 * Parse decrypted message payload
 */
export function parseDecryptedPayload(decryptedBuffer: Buffer): {
  type: string;
  payload: any;
} {
  const jsonString = decryptedBuffer.toString('utf8');
  return JSON.parse(jsonString);
}
```

**Test encryption utilities:**
- Create unit tests to verify decryption matches frontend encryption
- Test with known encrypted payloads from frontend

#### 3. Implement Canvas Bot Client Service

**Create `src/llm-service/services/canvas-bot-client.service.ts`:**

```typescript
import { io, Socket } from 'socket.io-client';
import { botRegistry } from './bot-registry';
import { sceneMirrorService } from './scene-mirror.service';
import { decryptMessage, parseDecryptedPayload } from '../utils/crypto';
import { ExcalidrawElement } from '@embraceboard/mcp-contracts';

interface BotConnection {
  socket: Socket;
  roomId: string;
  roomKey: string;
  status: 'connecting' | 'connected' | 'error' | 'disconnected';
  reconnectAttempts: number;
}

class CanvasBotClient {
  private connections = new Map<string, BotConnection>();
  private canvasServerUrl: string;
  private maxReconnectAttempts: number;
  private reconnectDelayMs: number;

  constructor() {
    this.canvasServerUrl = process.env.CANVAS_SERVER_URL || 'http://localhost:3002';
    this.maxReconnectAttempts = parseInt(process.env.BOT_RECONNECT_ATTEMPTS || '5', 10);
    this.reconnectDelayMs = parseInt(process.env.BOT_RECONNECT_DELAY_MS || '1000', 10);
  }

  /**
   * Join a room as a bot
   */
  async joinRoom(
    roomId: string,
    roomKey: string,
    username: string,
    userId: string
  ): Promise<void> {
    // Check if already connected
    if (this.connections.has(roomId)) {
      console.log(`[CanvasBot] Already connected to room ${roomId}`);
      return;
    }

    console.log(`[CanvasBot] Joining room ${roomId} as ${username}`);

    // Initialize scene mirror for this room
    sceneMirrorService.initializeRoom(roomId);

    // Create Socket.io connection
    const socket = io(this.canvasServerUrl, {
      transports: ['websocket'],
      reconnection: true,
      reconnectionAttempts: this.maxReconnectAttempts,
      reconnectionDelay: this.reconnectDelayMs,
    });

    const connection: BotConnection = {
      socket,
      roomId,
      roomKey,
      status: 'connecting',
      reconnectAttempts: 0,
    };

    this.connections.set(roomId, connection);

    // Setup event handlers
    this.setupSocketHandlers(connection, username);

    // Initiate connection
    socket.connect();
  }

  /**
   * Leave a room
   */
  async leaveRoom(roomId: string): Promise<void> {
    const connection = this.connections.get(roomId);
    if (!connection) {
      return;
    }

    console.log(`[CanvasBot] Leaving room ${roomId}`);

    connection.socket.disconnect();
    this.connections.delete(roomId);
    sceneMirrorService.removeRoom(roomId);
    botRegistry.remove(roomId);
  }

  /**
   * Get connection status
   */
  getStatus(roomId: string): 'disconnected' | 'connecting' | 'connected' | 'error' {
    const connection = this.connections.get(roomId);
    return connection?.status || 'disconnected';
  }

  /**
   * Setup Socket.io event handlers
   */
  private setupSocketHandlers(connection: BotConnection, username: string): void {
    const { socket, roomId, roomKey } = connection;

    // Connection events
    socket.on('connect', () => {
      console.log(`[CanvasBot] Connected to canvas-server for room ${roomId}`);
      connection.status = 'connected';
      connection.reconnectAttempts = 0;

      // Join the room
      socket.emit('join-room', roomId);
    });

    socket.on('init-room', () => {
      console.log(`[CanvasBot] Received init-room signal for ${roomId}`);
    });

    socket.on('disconnect', (reason) => {
      console.log(`[CanvasBot] Disconnected from room ${roomId}: ${reason}`);
      connection.status = 'disconnected';
    });

    socket.on('connect_error', (error) => {
      console.error(`[CanvasBot] Connection error for room ${roomId}:`, error.message);
      connection.status = 'error';
      connection.reconnectAttempts++;

      if (connection.reconnectAttempts >= this.maxReconnectAttempts) {
        console.error(`[CanvasBot] Max reconnection attempts reached for room ${roomId}`);
        this.leaveRoom(roomId);
      }
    });

    // Canvas messages
    socket.on('client-broadcast', async (encryptedData: ArrayBuffer, iv: Uint8Array) => {
      try {
        await this.handleEncryptedMessage(roomId, roomKey, encryptedData, iv);
      } catch (error) {
        console.error(`[CanvasBot] Failed to handle message for room ${roomId}:`, error);
      }
    });
  }

  /**
   * Handle encrypted message from canvas
   */
  private async handleEncryptedMessage(
    roomId: string,
    roomKey: string,
    encryptedData: ArrayBuffer,
    iv: Uint8Array
  ): Promise<void> {
    try {
      // Decrypt message
      const decrypted = decryptMessage(Buffer.from(encryptedData), roomKey, iv);
      const { type, payload } = parseDecryptedPayload(decrypted);

      console.log(`[CanvasBot] Received message type: ${type} for room ${roomId}`);

      // Handle different message types
      switch (type) {
        case 'SCENE_INIT':
          await this.handleSceneInit(roomId, payload);
          break;

        case 'SCENE_UPDATE':
          await this.handleSceneUpdate(roomId, payload);
          break;

        case 'USER_VISIBLE_SCENE_BOUNDS':
          await this.handleViewportUpdate(roomId, payload);
          break;

        default:
          // Ignore other message types (MOUSE_LOCATION, IDLE_STATUS, etc.)
          break;
      }
    } catch (error) {
      console.error(`[CanvasBot] Decryption/parsing failed for room ${roomId}:`, error);
    }
  }

  /**
   * Handle SCENE_INIT message (full element state)
   */
  private async handleSceneInit(roomId: string, payload: any): Promise<void> {
    const elements: ExcalidrawElement[] = payload.elements || [];
    console.log(`[CanvasBot] SCENE_INIT for room ${roomId}: ${elements.length} elements`);

    sceneMirrorService.updateElements(roomId, elements);
  }

  /**
   * Handle SCENE_UPDATE message (incremental updates)
   */
  private async handleSceneUpdate(roomId: string, payload: any): Promise<void> {
    const elements: ExcalidrawElement[] = payload.elements || [];
    console.log(`[CanvasBot] SCENE_UPDATE for room ${roomId}: ${elements.length} elements`);

    // For incremental updates, merge with existing elements
    const existingElements = sceneMirrorService.getElements(roomId);
    const elementMap = new Map(existingElements.map(el => [el.id, el]));

    // Update or add new elements
    for (const element of elements) {
      elementMap.set(element.id, element);
    }

    // Convert back to array and filter deleted
    const mergedElements = Array.from(elementMap.values()).filter(el => !el.isDeleted);
    sceneMirrorService.updateElements(roomId, mergedElements);
  }

  /**
   * Handle USER_VISIBLE_SCENE_BOUNDS message (viewport updates)
   */
  private async handleViewportUpdate(roomId: string, payload: any): Promise<void> {
    const { userId, bounds } = payload;

    if (!userId || !bounds) {
      return;
    }

    console.log(`[CanvasBot] Viewport update for user ${userId} in room ${roomId}`);

    sceneMirrorService.updateViewport(roomId, userId, {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      zoom: bounds.zoom,
    });
  }
}

// Singleton instance
export const canvasBotClient = new CanvasBotClient();
```

#### 4. Integrate with Bot Invitation Flow

**Update bot invitation endpoint** (if not already present):

```typescript
// In src/llm-service/routes/chat.ts or wherever bot invitation is handled

import { canvasBotClient } from '../services/canvas-bot-client.service';
import { botRegistry } from '../services/bot-registry';

// Example endpoint (adapt to your existing structure)
router.post('/bot/invite', async (req, res) => {
  const { roomId, roomKey, username, userId } = req.body;

  try {
    // Register bot
    const bot = botRegistry.register({ roomId, roomKey, username, userId });

    // Connect bot to canvas
    await canvasBotClient.joinRoom(roomId, roomKey, username, userId);

    res.json({ success: true, botId: bot.botId });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});
```

#### 5. Testing Checklist

**Unit Tests:**
- ✅ Test crypto utilities (encryption/decryption)
- ✅ Test message parsing
- ✅ Test SCENE_INIT handling
- ✅ Test SCENE_UPDATE merging logic
- ✅ Test viewport update handling

**Integration Tests:**
- ✅ Bot connects to canvas-server
- ✅ Bot receives and decrypts messages
- ✅ Scene mirror updates correctly
- ✅ Reconnection logic works
- ✅ Multiple rooms simultaneously

**End-to-End Test:**
1. Start canvas-server
2. Start llm-service with bot client
3. Open canvas in browser
4. Invite bot (via chat panel or API)
5. Draw elements on canvas
6. Query via MCP tool → should return live canvas data
7. Move viewport → query again; `usedViewport` should reflect the new bounds and `isInViewport` flags should update
8. Verify element filtering works (type, tags, text, ids)

#### 6. Deployment Notes

- Ensure `CANVAS_SERVER_URL` points to correct server in production
- Monitor bot connection status and reconnection attempts
- Add health check endpoint that reports bot connection status per room
- Consider bot lifecycle: auto-disconnect after inactivity period

### LLM Recipe: Counting Elements
- Aggregate by `type` over `elements` (all elements are always returned post-filter).
- Example labels: `text` → "labels", `rectangle` → "rects".
- Deterministic ordering ensures stable iteration; counts are exact (no truncation).
