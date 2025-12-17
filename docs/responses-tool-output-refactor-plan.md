# Responses Tool Output Refactor Plan (avoid `role: "user"` continuation)

## Goal

Stop appending tool results as `role: "user"` messages (which can be misinterpreted as new user instructions and cause repeated side-effect tool calls), and switch to the Responses API-native continuation format:

- `type: "function_call_output"` items keyed by `call_id`
- Preserve snapshot image context via non-user multimodal messages (`role: "developer"` + `input_image`)

Target models: `gpt-5.1-*` (current execution model).

## Current Implementation (as-is)

File: `src/llm-service/services/responses-runner.ts`

- Streams `openai.responses.stream(...)`
- Detects `response.output_item.added/done` for `type === "function_call"`
- Executes tools in-process
- Builds continuation input as a *single* `role: "user"` message:
  - `[{ type: "input_text", text: "Function <tool> result" }, ...blocks]`
  - Snapshot tools add `{ type: "input_image", image_url: "data:..." }` blocks
- Re-runs `responses.stream(...)` with the extended `input`

Observed issue: the continuation `role: "user"` message includes tool names and “task complete” text, which can retrigger additional tool calls (including side-effect tools like `create_mindmap`).

## Target Implementation (desired)

Use the Responses API function-calling loop shape:

1) Model emits `output` items of `type: "function_call"` with:
   - `call_id`
   - `name`
   - `arguments` (JSON string)

2) Server executes tool and appends input items for the next pass:
   - `type: "function_call_output"`
   - `call_id: <call_id from the corresponding function_call>`
   - `output: ...` (either a string, or a list of `input_text` / `input_image` / `input_file` items)

Important: **no tool results are injected as `role: "user"` messages**.

## Design Decisions

### A) How to represent tool output

- `function_call_output.output` supports:
  - a string, or
  - a list of content items (`input_text`, `input_image`, `input_file`) linked to the `call_id`.
- Recommended default: `output` as a stringified JSON payload `JSON.stringify({ ...toolResult, meta })`.

### B) Snapshot images

Prefer attaching snapshot pixels directly to the matching `call_id` via `function_call_output.output` as a content list:

- `output: [ { type: "input_text", text: "..." }, { type: "input_image", image_url: "data:..." } ]`

This gives an explicit link between the tool call and the image (via the shared `call_id`) without needing additional messages or relying on ordering.

Keep existing size guards; if the image is too large, omit the `input_image` item and include an `input_text` note instead.

### C) Tool re-execution prevention

Even after refactor, keep server-side dedupe for side-effect tools as defense-in-depth (already implemented):

- `create_mindmap`
- `create_flowchart`

### D) `previous_response_id` (optional)

Option 1 (minimal change): keep resending the entire `input` array every pass (current style), but with the new continuation item types.

Option 2 (better performance): pass `previous_response_id` on continuation calls and only send the incremental tool output items.

Start with Option 1, then consider Option 2.

## Implementation Steps (code-level)

### 1) Capture `call_id` for each pending function call

File: `src/llm-service/services/responses-runner.ts`

- Extend `PendingFunctionCall` with `callId?: string`.
- Populate it from events:
  - Prefer `response.function_call_arguments.done` (payload includes `call_id`).
  - Fallback: in `response.output_item.done` for `function_call`, read `(event.item as any).call_id`.

Hard requirement: do not emit `function_call_output` without a valid `call_id`. If missing, log and fail the request loudly in dev.

### 2) Change continuation builder to emit Responses-native items

Replace `buildContinuationInput(items)` behavior:

- Instead of returning a `role: "user"` message
- Return an array containing, for each tool call, a matching tool output item:
  - `{ type: "function_call_output", call_id: <callId>, output: <string|content_list> }`

Notes (per `openai-node` Responses types):
- `type: "function_call_output"`
- `call_id: string`
- `output: string | Array<{ type: "input_text" | "input_image" | "input_file", ... }>`

### 3) Preserve snapshot images via developer message

No separate message is required.

When a snapshot tool returns a usable `data:` URL:

- Set `function_call_output.output` to a list:
  - include one `input_text` item with metadata (kind, resolution, hash, capturedAt)
  - include one `input_image` item with `image_url`

When the image is omitted due to size:
- set `output` to either:
  - a list with only `input_text`, or
  - a JSON string payload (`imageOmitted: true`)

### 4) Update tool execution return type (if needed)

File: `src/llm-service/services/function-tools.service.ts`

Currently returns both `result` and `blocks`.

For the new loop:
- `result` becomes the canonical payload to stringify into `function_call_output.output`.
- `blocks` remain useful only for snapshot image extraction and any additional descriptive text.

No functional changes required; only how the runner consumes it.

### 5) Adjust SSE / observability (optional but recommended)

Files:
- `src/llm-service/routes/chat.ts`
- `src/llm-service/types/sse.ts`

Ensure we still stream tool start/result events to clients.
No need to expose internal `call_id` to UI unless debugging.

## Testing / Verification

### A) Repro / regression checks

1) A prompt that triggers `create_mindmap`:
   - Verify only one canvas mutation occurs.
   - Verify continuation does not trigger `create_mindmap` again.

2) Snapshot tools:
   - Verify selection/canvas/viewport images still appear in the model context (via logs showing `snapshot.attach_image`).
   - Verify the model responds using what’s in the snapshot.

3) Multi-tool parallel calls:
   - Verify multiple tool calls in one model output still work (each has its own `call_id` and output).

### B) Log signals

- `executor.tool_requested` vs `executor.tool_called` vs `executor.tool_reused`
- Presence of `function_call_output` in outgoing `responses.create` input (add debug logging behind a flag).

## Risks / Gotchas

- If `call_id` isn’t captured reliably, the model may ignore tool outputs.
- Snapshot images should be attached as `input_image` parts inside `function_call_output.output` for explicit linkage.
- Output size: images can inflate input tokens; keep max-bytes guards and prefer low-res.

## Error Handling (new format)

In the `function_call_output` approach, tool errors must be returned to the model as *structured tool outputs* tied to the original `call_id`.

### Principle: always respond for every `call_id`

Do **not** silently drop tool calls or throw in a way that skips sending an output item. For every model-emitted `type: "function_call"` item with `call_id`, append exactly one matching:

- `{ type: "function_call_output", call_id, output: "..." }`

even if the tool execution failed.

### Recommended output schema for failures

Set `output` to either:
- a JSON string (recommended default), or
- a content list with `input_text` (for human-readable diagnostics; avoid large payloads),

that clearly communicates:

- `success: false`
- `error: { code, message }` (stable machine-readable `code`)
- `retryable: boolean`
- `guidance: string` (one short instruction for the model)
- Optional: `details` for debugging (keep small; do not include huge payloads)

Example (conceptual):

```json
{
  "success": false,
  "tool": "get_selection_snapshot",
  "error": { "code": "SNAPSHOT_NOT_FOUND", "message": "No snapshot available for selection" },
  "retryable": true,
  "guidance": "Ask the user to reselect the item and call get_selection_snapshot again (low)."
}
```

### Snapshots: missing/stale/too-large cases

- Missing/stale snapshot (`SnapshotNotFoundError` / `SnapshotStaleError`):
  - `retryable: true`
  - `guidance`: request a fresh snapshot; if selection is empty ask user to select again; prefer `low` then `high`.

- Image omitted due to size:
  - This is not a tool failure; return `success: true` but include:
    - `imageOmitted: true`
    - `guidance`: suggest using low-res or selection snapshot, or reducing viewport.

### Side-effect tools: retries and dedupe

- Only cache/dedupe **successful** executions.
- If a side-effect tool returns `success: false`, do not cache it; allow a corrected retry within the same request if appropriate.
- Encode common failure categories with stable codes:
  - `INVALID_PARAMS`, `PARSE_ERROR` (not retryable without changing args)
  - `ROOM_NOT_READY`, `BOT_NOT_CONNECTED` (retryable after waiting/reconnecting)
  - `BROADCAST_ERROR` (retryable; may indicate transient socket issues)

### UX consistency

Even when a tool fails, the model should have enough information to:

- understand what went wrong,
- decide whether to retry,
- or ask the user for the missing input needed to proceed.

## Rollout Strategy

1) Implement behind an env flag, e.g. `RESPONSES_TOOL_OUTPUT_MODE=function_call_output|legacy_user_message`
2) Enable in dev, validate logs and behavior
3) Roll out to prod
