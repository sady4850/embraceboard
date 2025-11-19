# Welcome Message Streaming Plan

Goal: Generate a single, context-aware greeting per room when the AI is invited, store it in session history, and stream that greeting to the user the first time they open the chat panel (without re-running the model).

## Requirements

- Greeting is generated once per room (during invite/register flow) and persisted.
- Greeting can leverage planner/executor + tools (e.g., `list_elements`) to describe current canvas state.
- When the chat panel opens, the UI sees a streaming experience even though the greeting is already generated.
- Subsequent chat opens reuse the stored assistant message (no extra OpenAI calls).

## Implementation Steps

1. **Generate on invite**
   - Extend `/v1/ai/register` handler to kick off a background “greeting” plan/exec run once the bot joins the room.
   - Use a fixed system/user prompt like “Please greet the user by name and summarize the current canvas. Call `list_elements` if needed.”
   - Create a dedicated session ID (e.g., `room-{roomId}`) and store the resulting assistant message via `sessionManager.addMessage(...)`.

2. **Persist greeting metadata**
   - Add storage (in-memory map or persistent store) keyed by `roomId` capturing:
     - `greetingMessageId` (session message ID),
     - `greetingContent`,
     - `generatedAt`,
     - optional chunk transcript for replay.
   - Mark the record as “ready” only after the plan/exec completes successfully; include errors for observability.

3. **Expose status API**
   - New endpoint `GET /v1/chat/welcome?roomId=...` returning:
     - `status`: `pending` | `ready` | `error`
     - `message` if ready (or a short error string).
     - optional `streamId` to attach to a replay stream.
   - Used by the frontend before opening chat so it knows whether to expect a live stream or cached content.

4. **Stream on first panel open**
   - When the greeting is `ready`:
     - Either (a) create a faux SSE stream that replays stored tokens at a controlled pace, or
       (b) reuse the stored chunk log and send it via the existing `/exec/stream` endpoint with a “replay” flag (no OpenAI call).
   - Ensure the replay also writes the assistant turn into `sessionManager` if it was not already inserted (safety check).
   - Once streamed, mark the record as “delivered” to avoid re-streaming unless user explicitly requests it.

5. **Handle pending/error states**
   - If the invite triggered greeting generation but it is still running when the user opens chat, surface a “Loading greeting...” placeholder and optionally attach to the live SSE stream.
   - If generation failed, respond with a fallback default greeting (no streaming) and log the error.

6. **Frontend adjustments**
   - On panel mount:
     - Call `/v1/chat/welcome?roomId=...`.
     - If status `ready` and not delivered, open the replay stream to show typing; else show stored assistant message.
   - Ensure the chat history component renders the greeting as the first assistant turn.

7. **Observability**
   - Log metrics for greeting generation start/completion, failures, and replay deliveries.
   - Track token cost for the greeting run (Planner+Executor) to ensure it remains acceptable.

## Notes

- Keep the greeting prompt deterministic to avoid repeated tool usage; favor a single `list_elements` call unless the room is huge.
- Consider TTL or cleanup for saved greetings if rooms are deleted.
