# Plan: Ensure Snapshot Images Reach the Model

## Goal
Stop hallucinated canvas descriptions by forwarding MCP snapshot images (viewport/canvas/selection) from the executor to the OpenAI Responses API as real image inputs.

## Current State (Broken)
- MCP `get_view_snapshot` now returns both text and `image` content parts (base64) — confirmed in `logs/mcp-server.log` with `contentTypes:["text","image"]`.
- In `llm-service` executor logs, the MCP call output is recorded only as JSON text (`output: '{"hash":...}'`), with *no* image payload reaching the model.
- The model hallucinates because it never sees the pixels.

## Fix Plan

1) **Capture MCP tool output content parts in executor stream**
   - File: `src/llm-service/services/responses-runner.ts`
   - Extend `consumeStream` handling of `response.output_item.done` (type `mcp_call`) to retain the full `item` payload (including `content` array) instead of only `item.output` string.
   - Store parsed `content` for later injection into a continuation input block.

2) **Map MCP image/text parts into OpenAI input messages**
   - When a tool call completes with `content` entries:
     - For `type: "image"` (base64 + mimeType): create Responses API input items using `image_url` with a `data:` URL (`data:<mime>;base64,<payload>`).
     - For `type: "text"`: create `input_text` entries.
   - Associate these with an assistant turn that mirrors tool usage (e.g., “(snapshot attached)”) before the next assistant generation.

3) **Feed mapped content into the next Responses API request**
   - Update the executor’s `currentInput` assembly in `responses-runner.stream` to append the mapped tool outputs as a synthetic assistant message (or as tool output items if supported) so the model sees the images on the next turn.
   - Ensure ordering: user → assistant (tool-call summary) → image payloads → model completion.

4) **Guardrails and logging**
   - Log when image parts are attached to the Responses API request (hash, sizeBytes, mimeType, content count).
   - Fail gracefully if decode/parsing fails but keep text metadata.

5) **Testing**
   - Manual: run “describe what you see” and verify the model mentions the two blue circles (no hallucinated text boxes).
   - Log check: `contentTypes` in `mcp-server.log` already shows images; add executor log entry confirming `input` includes `image_url`.
   - Regression: ensure non-image tools remain unaffected.

## Out of Scope (for this fix)
- High-resolution escalation rules.
- Changes to snapshot generation/scaling (already improved).
- Planner behavior. 

## OpenAI Responses API Multimodal Input (Reference)
- The Responses API accepts input as an array of messages. For multimodal, use message `content` as a list of blocks.
- Text blocks: `{ "type": "input_text", "text": "..." }`
- Image blocks: 
  - With URL: `{ "type": "input_image_url", "image_url": "<https-or-data-url>" }`
  - (Alternately) `{ "type": "input_image", "image_url": "<...>" }` depending on SDK; safest is `input_image_url` with a string `image_url`.
- The `image_url` field itself is a string, not an object. Use `data:` URLs for base64 inline images when no fetchable HTTPS URL is available.
- Messages should be shaped like:
  ```json
  {
    "role": "user",
    "content": [
      { "type": "input_text", "text": "Tool get_view_snapshot snapshot (hash ...)" },
      { "type": "input_image_url", "image_url": "data:image/jpeg;base64,..." }
    ]
  }
  ```
