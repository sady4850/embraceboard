# Plan: Surface Image Token Usage (No Approximations)

Goal: show image token consumption in the chat panel using the provider-reported `usage.input_tokens_details.image_tokens`, without estimating from bytes.

## Context
- OpenAI Responses returns `usage.input_tokens_details.image_tokens` alongside `text_tokens`; `input_tokens` and `total_tokens` already include image tokens.
- Our executor streams `usage` from `responsesRunner` → `/v1/chat/exec/stream` SSE `usage` event → frontend `useChatStream` normalizer → chat UI formatters. Currently we only display `total/input/output[/reasoning]` tokens.

## Implementation Steps
1) **Backend: capture image tokens**
   - In `src/llm-service/services/responses-runner.ts`, ensure the `usage` passed to `onDone` includes the raw `usage` object from OpenAI (it already does, but keep it intact) and, if present, expose `usage.input_tokens_details.image_tokens` (no calculations).
   - Optional: log a dev-only warning when snapshots were attached but `image_tokens` is missing, so we can detect provider gaps.

2) **Backend: emit image tokens in SSE**
   - In `src/llm-service/routes/chat.ts` `onDone` handler, before emitting `usage`, normalize the payload to include:
     - `image_tokens` from `usage.input_tokens_details?.image_tokens`
     - `text_tokens` from `usage.input_tokens_details?.text_tokens`
     - Leave `input_tokens`, `output_tokens`, `total_tokens` unchanged (they already include image tokens).
   - Do not derive or approximate when the field is absent; just omit the field.

3) **Frontend types & normalization**
   - Extend `ChatMessage['usage']` in `src/frontend/canvas-chat/excalidraw-app/lib/chat/types.ts` to include optional `image_tokens` and `text_tokens`.
   - Update `normalizeUsageForMessage` in `hooks/useChatStream.ts` to pass through `image_tokens` and `text_tokens` when present.

4) **Frontend display**
   - Update `getExecutionInfoLines` (`lib/chat/format.ts`) and `ChatMessageBubble` to render image token info when available, e.g. `tokens: total=..., in=..., images=..., out=...`. Keep concise and only show the image segment if `image_tokens` exists.

5) **Verification**
   - Manual: run a chat where planner selects a snapshot tool; confirm the SSE `usage` event contains `image_tokens` and the chat UI shows them.
   - Optional: add a small unit test for the usage formatter to ensure it includes `image_tokens` when present and omits when absent.
