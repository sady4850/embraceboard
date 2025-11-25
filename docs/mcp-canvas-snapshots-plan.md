# MCP Canvas Snapshot Tools Plan

## Overview
- Deliver MCP tools for sharing the latest imagery from the canvas with downstream models:
  - `get_view_snapshot` → JPEG snapshot of the most recently observed viewport.
  - `get_canvas_snapshot` → PNG/JPEG snapshot of the entire canvas scene.
  - `get_selection_snapshot` → PNG/JPEG snapshot of the user’s currently selected elements (transparent bg).
- Tools must **never** render new images on demand. They simply return the freshest snapshot already captured by the frontend + llm-service mirror.
- Reduce token burn by:
  - Only attaching snapshots to chat payloads when the canvas has changed.
  - Sending hashes + metadata so downstream components can skip re-ingesting unchanged frames.
  - Keeping default resolutions conservative and configurable.

## Configuration Variables
| Variable | Default | Description | Component |
|----------|---------|-------------|-----------|
| `VITE_VIEWPORT_SNAPSHOT_MAX_DIM` | 768 | Max viewport dimension (px) | Frontend |
| `VITE_VIEWPORT_SNAPSHOT_JPEG_QUALITY` | 0.6 | JPEG quality (0-1) | Frontend |
| `SNAPSHOT_TTL_SECONDS` | 300 | Cache lifetime | llm-service |
| `SNAPSHOT_MAX_PER_ROOM_BYTES` | 10485760 | Max storage per room (10MB) | llm-service |
| `SNAPSHOT_MAX_SIZE_BYTES` | 5242880 | Max single snapshot (5MB) | All |

## Requirements
1. Frontend should generate snapshots **only when**:
   - The planner/executor signals it needs imagery (`plan.needsSnapshot === true`), **and**
   - The scene changed since the last snapshot (see _Change Detection_ below).
2. `snapshots.viewport` carries an extra metadata block:
   ```ts
   {
     dataUrl: string;        // base64-encoded JPEG
     width: number;
     height: number;
     bounds: { x: number; y: number; width: number; height: number; zoom?: number };
     hash: string;           // e.g., sha256(base64WithoutPrefix)
     capturedAt: string;     // ISO timestamp
   }
   ```
3. llm-service stores the latest snapshot payload per room (full, viewport, selection, thumbnail) with TTL + hash so they can be fetched by MCP tools at any time.
4. Internal HTTP endpoints expose cached snapshots (`GET /internal/bot/:roomId/snapshots/{viewport|canvas|selection}`).
5. MCP server registers three tools backed by those endpoints and returns either `image` content or structured JSON (depending on MCP client capability). `get_canvas_snapshot` and `get_selection_snapshot` accept optional parameters so the model can request either a low-res or high-res variant without always paying for the larger payload.

## Implementation Phases
1. **Phase 1 – Frontend Capture**
   - Update `useSnapshots` / `useChatStream` hashing + viewport export.
   - Gate snapshot generation on change detection.
2. **Phase 2 – llm-service Storage & APIs**
   - Extend schemas, scene mirror storage, and add `/internal/bot/:roomId/snapshots/*` routes.
3. **Phase 3 – Shared Contracts**
   - Ship new `snapshot-tools` exports (`packages/mcp-contracts`) with parameter/response schemas.
4. **Phase 4 – MCP Server Tools**
   - Implement client calls + tool classes for view/canvas/selection snapshots; register them.
5. **Phase 5 – Planner/Executor Prompts**
   - Incorporate GPT-5.1 guidelines (tool descriptions, planner heuristics, executor instructions).
6. **Phase 6 – Monitoring & Observability**
   - Emit metrics/logs from llm-service + mcp-server; add alerts/dashboards.
## Change Detection (Attach Only on Scene Updates)
1. Frontend (`useSnapshots`):
   - Maintain refs to the last sent `fullCanvasHash`, `viewportHash`, and `selectionHash`.
   - After rendering each image, compute the hash. If it matches the previous value, omit that entry from the outgoing `snapshots` payload.
   - When omitted, include the hash (and timestamp) from the prior capture so the backend can keep reporting the “latest known hash” to tools.
2. llm-service:
   - `sceneMirrorService.updateSnapshots(roomId, payload)` compares incoming hashes; ignore writes if nothing changed and update `lastSeenAt`.
   - Expose hash + timestamp in tool responses so planner/executor can reason about staleness.
3. Planner/executor heuristics:
   - When the user keeps chatting without touching the canvas, `get_view_snapshot` calls can be dropped because the tool will report “hash unchanged since 12:03:45Z”.

## Component Changes
### Frontend (`src/frontend/canvas-chat/excalidraw-app`)
1. `useSnapshots.ts`
   - Add viewport export (cropped to current app state bounds). Config knobs:
     - `VITE_VIEWPORT_SNAPSHOT_MAX_DIM` (default 768)
     - `VITE_VIEWPORT_SNAPSHOT_JPEG_QUALITY` (default 0.6)
   - Hash every snapshot. Only include entries whose hash differs from the last sent hash.
2. `useChatStream.ts`
   - Persist last hashes between sends so subsequent messages skip redundant images.
   - Always send `thumbnailHash`/`viewportHash` when available, even if the actual dataUrl is omitted.
3. Ensure selection exports follow the same hashing/skip rules (they already exist in `useSnapshots.ts`) and document everything in `docs/api-endpoints.md`, `docs/mcp-canvas-list-elements.md`.

### llm-service
1. `types/schemas.ts`
   - Extend `ExecuteRequestSchema.snapshots` with viewport metadata + hashes.
2. `scene-mirror.service.ts`
   - Add `snapshots` store inside `RoomState`.
   - Methods: `updateSnapshots`, `getSnapshot(roomId, type)`.
   - TTL envs:
     - `SNAPSHOT_TTL_SECONDS` (default 300)
     - `SNAPSHOT_MAX_PER_ROOM_BYTES` guard to avoid unbounded memory.
3. `routes/internal/snapshots.ts` (new)
   - `GET /internal/bot/:roomId/snapshots/viewport`
   - `GET /internal/bot/:roomId/snapshots/canvas`
   - `GET /internal/bot/:roomId/snapshots/selection`
   - Error codes: `NO_SNAPSHOT_AVAILABLE`, `SNAPSHOT_STALE`, `ROOM_NOT_READY`, `FORBIDDEN`.
4. `tool-registry.ts`
   - Register all snapshot tools with `requiresRoomContext: true`.
5. SSE executor (`routes/chat.ts`)
   - When planner requests snapshot tools, include MCP server config as today.
   - Emit warnings if tool errors (e.g., no snapshot captured yet).

### MCP Contracts (`packages/mcp-contracts`)
1. New file `snapshot-tools.ts`
   - `SnapshotType = 'viewport' | 'canvas' | 'selection'`
   - `SnapshotResponseSchema` (hash, mimeType, bytes, capturedAt, dataUrl/string)
   - `GetCanvasSnapshotParamsSchema` and `GetSelectionSnapshotParamsSchema` (identical shapes) with optional fields:
     - `resolution`: `'low' | 'high'` (default `low`)
     - `maxWidth`: number (bounded to safe range, e.g., 256–1600px)
     - `preferJpeg`: boolean hint for compression
   - Export error enums + JSON schemas.
2. `index.ts`
   - Export new types and bump `CONTRACTS_VERSION`.

### MCP Server (`src/mcp-server`)
1. `clients/llm-internal-client.ts`
   - Add `getViewportSnapshot`, `getCanvasSnapshot`, `getSelectionSnapshot`.
2. New tool classes mirroring `ListElementsTool`.
   - `get_view_snapshot`: returns the cached viewport JPEG hash + data (no params).
   - `get_canvas_snapshot`: respects incoming params to decide whether to return the low-res or high-res version and logs resolution/size for observability.
   - `get_selection_snapshot`: same parameter handling as canvas but sourcing the transparent selection image.
   - When hash unchanged, reply with short message referencing the hash without embedding the image blob.
3. `index.ts`
   - Register + dispatch all tools (list elements + three snapshot tools).

## Token & Bandwidth Controls
- Default resolutions: viewport ≤ 768px (JPEG), canvas ≤ 1200px (PNG/JPEG), thumbnails ≤ existing 512px.
- `get_canvas_snapshot` and `get_selection_snapshot` default to `resolution: "low"` (e.g., ≤768px JPEG). Models opt into `high` explicitly; enforce upper bound even if `maxWidth` override is provided.
- Enforce `MAX_SNAPSHOT_SIZE` (currently 5 MB) at schema level for every slot.
- Never send binary twice in a row if the hash is unchanged:
  - Frontend skip attach.
  - MCP tool short-circuits by returning `{ hash, message: 'unchanged' }`.
- Consider optional request params for low-res vs high-res (future enhancement).

## Testing
1. Frontend unit tests for `useSnapshots` hash skipping (Vitest).
2. Scene mirror tests covering TTL, dedupe, and error states.
3. Internal route supertests returning 200/404/410.
4. mcp-server handler tests to ensure correct error translation and token-saving behavior.
5. End-to-end SSE test simulating a planner request that triggers `get_view_snapshot`.

## GPT-5.1 Prompting Integration
Leverage OpenAI’s GPT-5.1 prompting guidance to wire tool descriptions and execution rules that keep the agent persistent yet efficient.

### Tool Descriptions (for MCP/OpenAI registration)
- **get_view_snapshot**  
  _Purpose_: “Return the latest viewport JPEG that mirrors what the user currently sees. Use this when you need spatial context of the visible region. Only call after you have room context; skip if `viewportHash` from your previous call is unchanged.”  
  _Notes_: No parameters. Response includes `{ dataUrl, mimeType, width, height, hash, capturedAt }`.

- **get_canvas_snapshot**  
  _Purpose_: “Return a low- or high-resolution snapshot of the entire canvas. Use for whole-board summaries, layout analysis, or when you must inspect regions outside the current viewport.”  
  _Parameters_:  
    - `resolution` (`"low"` default): Choose `"high"` only when text legibility or pixel-precise inspection is required.  
    - `maxWidth` (optional): Clamp requests to 256–1600px; omit unless you have a strong reason.  
    - `preferJpeg` (optional boolean): Set `true` when size sensitivity outweighs transparency needs.  
  _Guidance_: Always read the returned `hash` and `capturedAt`; avoid re-calling unless these change.

- **get_selection_snapshot**  
  _Purpose_: “Return a transparent PNG/JPEG of the user’s currently selected shapes. Use this when instructions reference ‘these highlighted objects’ or the user asks about the active selection.”  
  _Parameters_: identical to `get_canvas_snapshot`. Prefer low-resolution unless selection text is unreadable.

Tool descriptions should explicitly mention when **not** to call them—one of the GPT-5.1 best practices is to reduce unnecessary tool invocations to keep latency low. Emphasize that hashes are authoritative indicators of freshness.

### Planner Guidelines (embed in system prompt / planning service)
1. **Plan before tool calls**: As advised in the GPT-5.1 guide, instruct the planner to reason about whether snapshots are actually needed. Example rule:  
   “Before calling any snapshot tool, check if your last tool result already contains a matching hash. Only call when the user explicitly references visuals or when prior hashes differ.”
2. **Map user intent to tools**:  
   - “Describe the whole board / summarize everything” → `get_canvas_snapshot` (low).  
   - “What do you currently see?” or “Zoom in on your view” → `get_view_snapshot`.  
   - “Explain these highlighted shapes / selected items” → `get_selection_snapshot`.  
3. **Escalation to high resolution**: In the planning prompt, add:  
   “Start with `resolution: "low"` for canvas/selection tools. If text is unreadable or geometry details remain unclear after inspection, escalate to `"high"` exactly once.”  
4. **Persistence & completeness**: Borrowing from `<solution_persistence>`, remind the planner to continue until the visual question is resolved instead of bouncing back to the user for permission after each tool call.

### Executor Guidelines (instructions injected before SSE execution)
- **Respect dedupe signals**: If the tool result reports `hashStatus: "unchanged"`, inform the user instead of reattaching the previous image.  
- **Summaries before images**: When streaming, send a short textual summary (“Viewport unchanged since 13:25Z; skipping new snapshot.”) before attaching the heavy payload, aligning with GPT-5.1’s recommendation to keep users updated.  
- **Verification cue**: After using a snapshot, remind the executor to verify it answered the user’s question (“Did this snapshot allow you to read the label? If not, escalate to high resolution once.”).  
- **Latency awareness**: Echoing the prompt guide’s “respect the user’s time,” instruct the executor to batch tool calls where possible (e.g., fetch canvas + selection snapshots back-to-back only if both are required).

## Open Questions / Next Steps
1. Planner heuristics: add explicit instructions for when to call snapshot tools (e.g., user says “show me what you see” or “describe the highlighted objects”).
2. Monitoring: instrument snapshot ingestion + tool usage (bytes per type, cache TTL age, hash change rate) to catch stale uploads or excessive payloads.  
   - **llm-service**: emit logs/metrics (`snapshot.store.bytes`, `snapshot.hash.changed`, `snapshot.ttl_age_ms`) to observability stack (StatsD/Prometheus). Add alerts when TTL exceeds threshold or per-room bytes approach `SNAPSHOT_MAX_PER_ROOM_BYTES`.  
   - **mcp-server**: log tool response sizes + hashes, expose metrics for `snapshot_tool.call.count`, `snapshot_tool.payload_bytes`, and dedupe hit rate to ensure MCP layer isn’t flooding OpenAI with unchanged images.
