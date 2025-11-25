# Plan: Replace MCP Server With Native Functions

## Goal
Drop the MCP server layer and register our canvas tools as native OpenAI functions so we can stream tool calls, attach snapshot imagery directly to the model, and simplify deployment.

## Current State (Baseline)
- Executor registers tools as `type: "mcp"` in `src/llm-service/routes/chat.ts`; fails hard without `MCP_SERVER_URL`.
- `responses-runner` only understands MCP-specific streaming events (`response.mcp_call_arguments.*`, `response.output_item.done` with `type: "mcp_call"`).
- Snapshot tools live behind MCP (`get_view_snapshot`, `get_canvas_snapshot`, `get_selection_snapshot`) even though the data already sits in `llm-service` via scene mirror/internal routes.
- Tests (`src/llm-service/tests/responses-runner.test.ts`) only cover MCP event flows.

## Target End State
- Tools are registered as `type: "function"` in the Responses API payload with JSON schema pulled from existing contracts (list elements + snapshot variants).
- Streaming loop handles native function-call events, executes handlers inside `llm-service`, and re-enters the while-loop with function results/materialized images.
- Snapshot outputs become standard `input_image_url` blocks (data URLs) in the next request so the model actually sees the pixels.
- No dependency on `src/mcp-server` for OpenAI execution; drop MCP server from executor path entirely (cleanup startup scripts/configs).

## Plan
1) **Inventory and schema reuse**
   - Identify the exact tools to keep (list elements, viewport/canvas/selection snapshots, any others in `tool-registry.ts`).
   - Reuse existing Zod schemas from `@sady4850/mcp-contracts` (or lift them into a shared `contracts` module) to generate JSON schema for function parameters/responses.

2) **Add native function registrations**
   - In `routes/chat.ts`, build `tools` entries with `type: "function"` and `{ name, description, parameters }` for each tool; remove the MCP server block entirely.
   - Keep room-scoped guards (`requiresRoomContext`) and delete `MCP_SERVER_*` env requirements from executor path.

3) **Stream-loop support for function calls**
   - Consult OpenAI Responses streaming docs for function-calling events (e.g., `response.output_item.added` with `type: "function_call"`, `response.function_call_arguments.delta/done`, `response.output_item.done`).
   - Extend `responses-runner.consumeStream` to:
     - Buffer function call arguments, emit `onToolCallStart`, execute the matching handler, and capture structured results (including snapshot hashes/metadata).
     - Push a continuation input message that includes text + `input_image_url` blocks for snapshot outputs, then let the existing `while (true)` loop issue the follow-up request.
     - Preserve error handling and usage reporting parity with the current MCP flow.
   - Update/add tests to cover function-call streaming (arguments delta/done → handler → continuation → completion).

4) **Implement function handlers inside llm-service**
   - Wire handlers to existing services: scene mirror for list-elements, snapshot storage for viewport/canvas/selection, and any other internal APIs formerly called by MCP.
   - Normalize return shape so `responses-runner` can render both text summaries and data URLs (use `input_image_url` with `data:<mime>;base64,<payload>`; include hashes to enable dedupe).

5) **Planner/executor prompt and configuration cleanup**
   - Remove MCP-specific planner hints; add concise tool descriptions for native functions and keep the snapshot dedupe guidance (hash-aware, low→high escalation).
   - Delete `MCP_SERVER_URL`, `MCP_SERVER_LABEL`, `MCP_SERVER_TOKEN` from `.env.example` for executor; remove related startup scripts/configs.
   - Update docs (`api-endpoints.md`, snapshot docs) to reflect the native path; no backward compatibility layer needed.

6) **Verification & rollout**
   - Unit: extend `responses-runner` tests for function call flows; add handler unit tests.
   - Integration: run SSE exec end-to-end to confirm tokens stream, tool calls execute, and a second request is issued with inlined images when snapshots are returned.
   - Manual: “Describe what you see” / “What’s selected?” should attach real snapshots; ensure MCP server is not running and executor works.
   - Cleanup: remove or archive `src/mcp-server` boot scripts from default startup; strip unused configs, scripts, and docs references.

## Executor Streaming Loop (Native Functions)
- Keep the existing `while (true)` in `responses-runner.stream` but pivot to function-call events instead of MCP.
- Primary events to handle (from Responses API streaming):
  - `response.output_text.delta` → stream tokens.
  - `response.output_item.added` (type: `function_call`) → register pending call.
  - `response.function_call_arguments.delta|done` → buffer args JSON.
  - `response.output_item.done` (function_call) → trigger local handler.
  - `response.completed` → finish only when no continuation is needed.
- Data structures:
  - `pendingCalls: Map<item_id, { name, argsBuffer, parsedArgs }>`
  - `continuationMessages: ResponseInput[]` to feed the next request.

Pseudo-flow inside `consumeStream`:
```ts
for await (const event of stream) {
  switch (event.type) {
    case 'response.output_text.delta':
      onToken(event.delta);
      break;
    case 'response.output_item.added':
      if (event.item?.type === 'function_call') {
        pendingCalls.set(event.item.id, { name: event.item.name, argsBuffer: '' });
      }
      break;
    case 'response.function_call_arguments.delta':
      pendingCalls.get(event.item_id)?.argsBuffer += event.delta || '';
      break;
    case 'response.function_call_arguments.done': {
      const call = pendingCalls.get(event.item_id);
      if (call) {
        call.argsBuffer = event.arguments ?? call.argsBuffer;
        call.parsedArgs = safeParse(call.argsBuffer); // emit onToolCallStart(call.parsedArgs)
      }
      break;
    }
    case 'response.output_item.done':
      if (event.item?.type === 'function_call') {
        const call = pendingCalls.get(event.item.id);
        if (!call) break;
        const result = await runHandler(call.name, call.parsedArgs ?? {});
        onToolCallResult?.({ toolName: call.name, result });
        // Map result (including snapshots) into continuation input
        continuationMessages.push({
          role: 'user',
          content: [
            { type: 'input_text', text: `Function ${call.name} result` },
            ...(result.dataUrl
              ? [{ type: 'input_image_url', image_url: toDataUrl(result) }]
              : []),
            ...(result.summaryText ? [{ type: 'input_text', text: result.summaryText }] : []),
          ],
        } as any);
        pendingCalls.delete(event.item.id);
      }
      break;
    case 'response.completed':
      if (continuationMessages.length === 0) {
        onDone(...); return undefined; // stop loop
      }
      return continuationMessages; // tell runner to issue next request
    case 'error':
      throw new Error(event.message || 'OpenAI response error');
  }
}
```

Continuation request (same as MCP pattern):
- `currentInput = [...currentInput, ...continuationMessages];`
- Re-enter the `while (true)` loop to call `openai.responses.stream(...)` again, streaming the post-tool answer.

Snapshot-specific mapping:
- If handler returns `{ dataUrl, mimeType, hash, text }`, attach:
  - `{ type: 'input_text', text: text || \`Snapshot (${hash || 'no hash'})\` }`
  - `{ type: 'input_image_url', image_url: \`data:${mimeType || 'image/jpeg'};base64,${dataUrlWithoutPrefix}\` }`
- Keep hashes in text to let the model reason about freshness and avoid redundant calls.

Doc references (OpenAI Responses API, streaming function calls):
- Event flow: `response.output_item.added` (item.type === `function_call`) → `response.function_call_arguments.delta` → `response.function_call_arguments.done` → `response.output_item.done` → `response.completed` (see https://platform.openai.com/docs/api-reference/responses-streaming/response/output_item/added and related pages).
- Function-call argument events: https://platform.openai.com/docs/api-reference/responses-streaming/response/function_call_arguments/delta and https://platform.openai.com/docs/api-reference/responses-streaming/response/function_call_arguments/done.

### Multi-tool Handling (multiple function calls in one turn)
- OpenAI can emit multiple `function_call` items in one response (parallel tool calls are enabled by default). Events may interleave across calls.
- Execution order: process calls in the order their `response.output_item.added` arrives; keep a `pendingCalls` map keyed by `item_id` and preserve `output_index` for deterministic ordering.
- Handler concurrency: prefer **sequential execution** to keep ordering simple and avoid shared-state races. (If we need throughput later, we can run handlers in parallel with `Promise.all` while still ordering the continuation payloads by `output_index`.)
- Batching continuation: hoist results from all completed calls into a **single continuation message** to minimize extra turns, e.g.:
  - One `user` message with a content array containing blocks per tool in `output_index` order:
    - `{type: 'input_text', text: `Function ${name} result (hash …)`}`
    - optional `{type: 'input_image_url', image_url: dataUrl}`
    - optional extra text/JSON summaries
  - If a result is large, we can also emit multiple continuation messages (one per call), but start with a single message for simplicity and fewer tokens.
- Completion gating: wait for `response.completed`; if `continuationMessages.length > 0`, return them to the outer loop (do **not** call `onDone` yet). The next request will include all tool results together, then the stream continues to the final assistant turn.
