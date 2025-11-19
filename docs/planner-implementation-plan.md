# Planner & Executor Upgrade Plan

Goal: add a structured planning phase that explicitly lists the tools required for each user prompt, then feed that plan into the execution (chat) phase. The planner must use OpenAI Responses structured outputs so the executor always receives machine-readable tool lists. The execution phase must respect per-turn tool availability and optional model overrides.

## Phase 0 – Foundations (0.5d)
- **Tool registry** (`src/llm-service/tool-registry.ts`)
  - Enumerate all callable tools (currently `list_elements`) with `name`, `description`, JSON schema reference, and `requiresRoomContext` flag.
  - Registry loaded at startup from static definitions (no hot reload in Phase 1; changes require service restart).
  - Export helpers:
    - `getFunctionTools(allowedToolNames: string[])` → returns OpenAI Responses function-tool definitions for the given subset of tools (maps directly to the `FunctionTool` type described in the [OpenAI Node Responses streaming docs](context7:/openai/openai-node)).
    - `isValidTool(name)` to validate tool names against the registry.
  - Keep this registry source-of-truth for both planner prompts and executor tool registration.
- **Env / config**
  - Add `OPENAI_RESPONSES_MODEL_PLAN` (default `gpt-4o-mini`) and `OPENAI_RESPONSES_MODEL_EXEC` (default `gpt-4o`).
  - Validate models at startup:
    - Planner model must support structured outputs (GPT-4o family)
    - Executor model must support function calling + streaming (GPT-4o, GPT-4-turbo)
  - Extend `.env.example`, `README`, and deployment manifests.
  - Authentication (for `/v1/chat/*` endpoints):
    - All planner/executor routes are protected by Clerk (`clerkMiddleware` + `requireAuth()`).
    - `attachUserId` middleware extracts `userId` from the Clerk auth context and attaches it to `req.userId`.
    - Optionally, restrict access further via `ALLOWED_USER_IDS` environment variable (comma-separated list of whitelisted user IDs).
- **Session manager**
  - Use the existing in-memory `sessionManager` (`services/session-manager.ts`) as the source of truth for conversation history and stream contexts:
    - Conversation history is stored in `Map<userId, Map<sessionId, Message[]>>`.
    - If no history exists for a given `(userId, sessionId)` pair, `getMessages` returns an empty array (the session starts “fresh”).
    - History size is bounded by `MAX_MESSAGES_PER_SESSION` (oldest messages are dropped when the limit is exceeded).
    - Streaming contexts are stored in-memory with a TTL controlled by `STREAM_TTL_MINUTES`; expired contexts are cleaned up periodically.
  - Long-term persistence (e.g., Redis/database-backed sessions) can be added later but is not required for this phase.

## Phase 1 – Planner Schema & Prompt (0.5d)
- **Schema definitions**
  - Create `src/llm-service/types/planner.ts` with:
    - Zod schema for `PlannerResponse`:
      ```ts
      {
        summary: string;
        steps: Array<{ id: string; text: string }>;
        tools: string[];
        confidence?: 'low' | 'medium' | 'high';
      }
      ```
    - JSON schema equivalent (use `zod-to-json-schema`) for structured outputs.
  - Update `PlanRequestSchema`/`ExecuteRequestSchema` to make the request bodies explicit:
    - `/v1/chat/plan` (`PlanRequestSchema`):
      ```ts
      type PlanRequest = {
        message: string;        // current user turn to plan for
        sessionId?: string;     // logical chat session, used for server-side history
        plannerModel?: string;  // optional override of OPENAI_RESPONSES_MODEL_PLAN
      };
      ```
    - `/v1/chat/exec/stream/init` (`ExecuteRequestSchema`):
      ```ts
      type ExecStreamInitRequest = {
        // Either reference an existing plan or provide it inline
        planId?: string;
        plan?: PlannerResponse;

        // Conversation context
        message: string;        // current user turn to execute
        sessionId?: string;     // same sessionId used at planning time
        executorModel?: string; // optional override of OPENAI_RESPONSES_MODEL_EXEC

        // Canvas-related fields
        roomId?: string;
        roomKey?: string;
        canvasContext?: unknown;
        snapshots?: unknown;
      };
      // Validation: require exactly one of planId or plan
      ```
  - Define SSE event types for streaming execution (planner runs separately via `/v1/chat/plan`, and its HTTP response drives planning UI in the chat panel):
    ```ts
    type SSEEvent =
      | { event: 'executionStart' }
      | { event: 'toolCallStart', data: { toolName: string; args: unknown } }
      | { event: 'toolCallResult', data: { toolName: string; result: unknown } }
      | { event: 'token', data: { content: string } }
      | { event: 'done' }
      | { event: 'error', data: { code: string; message: string } }
      | { event: 'warning', data: { message: string } }
    ```
- **Prompt template**
  - Add `src/llm-service/prompts/planner-system.md` describing:
    - Purpose ("analyze the user request and decide which tools are required").
    - Tool catalog (rendered from `tool-registry`).
    - Output contract (link to JSON schema; mention `tools` must only include names from the catalog).
  - Include guard rails ("If no tool helps, return an empty array").
- **Context enrichment (optional / future refinement)**
  - For v1, pass the full tool catalog from `tool-registry` to the planner; the planner is responsible for selecting which tools are relevant for the current request.
  - We may later use additional request context (e.g., user identity, permissions, room membership from JWT claims) to influence how we prompt the planner, but this is not required for the initial implementation.

## Phase 2 – Planner Service (1d)
- **Implementation (`planning.service.ts`)**
  - Replace the stub with a Responses API call using structured outputs. The planner operates on the **current user message** from `PlanRequest.message`; `sessionId` is used only to append that turn to server-side history via the `sessionManager` so that the executor can later reconstruct the conversation. Past conversation history is not required as input to the planner for v1:
    - `openai.responses.create({ model, instructions, input, response_format: { type: 'json_schema', json_schema: { name: 'planner_response', schema: PlannerResponseJson, strict: true } } })`.
    - Parse via `response.output_parsed` (per [Context7 OpenAI Node examples](context7:/openai/openai-node, "Generate Text with OpenAI Responses API")).
  - Use `plannerModel` from `PlanRequest` if provided; otherwise default to `OPENAI_RESPONSES_MODEL_PLAN`.
  - Filter the returned tool list through `tool-registry` to drop unknown names.
  - Store the planner result in memory:
    - Use `Map<planId, { plan: PlannerResponse, expiresAt: number }>`.
    - Generate `planId` with `nanoid()` or similar.
    - TTL of 5 minutes (plans auto-expire to prevent memory leaks).
    - Cleanup runs on access (lazy deletion) or via periodic interval (every 60s).
- **API surface**
  - `/v1/chat/plan` returns `{ planId: string, plan: PlannerResponse }`.
  - Add telemetry logs: requestId, selected tools, planner latency.
- **Error handling**
  - OpenAI API errors (429, 500, network, timeout) → return HTTP 500 with `{ error: 'Planner failed', code: 'PLANNER_API_ERROR', details: string }`.
  - No retries - client can retry the request if desired.
  - Invalid tool names are filtered silently (logged but not returned to client).

## Phase 3 – Executor Integration (1.5d)
- **Plan retrieval**
  - When `/v1/chat/exec/stream/init` is called with `planId`:
    - Retrieve plan from in-memory `Map<planId, PlannerResponse>`.
    - If plan not found or expired → return HTTP 404 with `{ error: 'Plan not found', code: 'PLAN_NOT_FOUND' }`.
    - Store `plan.tools` (and optionally the full `plan`) in the `StreamContext`.
  - Alternatively, accept `plan` payload directly in the request body (skip plan storage lookup). The request **must** provide exactly one of `planId` or `plan`.
- **SSE route**
  - The executor stream does not perform planning; it assumes a plan already exists (either referenced by `planId` or provided inline in the request body) and only emits execution-related SSE events defined in `SSEEvent`.
  - Build the Responses executor call as:
    - `instructions`: a general system prompt describing the assistant's role and capabilities (e.g., `DEFAULT_STREAM_INSTRUCTIONS` in `chat.ts`).
    - `input`: an array of conversation messages built from conversation history + current user turn, retrieved from the `sessionManager` using `userId` + `sessionId`. Here:
      - `userId` comes from the authenticated request context (JWT / auth middleware attaches `req.userId`).
      - `sessionId` comes from the request body (`PlanRequest.sessionId` / `ExecuteRequest.sessionId`), defaulting to `'default'` when omitted.
  - The planner's `summary` and `steps` are **not** injected into the executor conversation; only `plan.tools` is used to constrain which tools are registered.
  - Before streaming starts, append the current user turn to session history so it appears in subsequent requests as part of the conversation.
  - When invoking `client.responses.create({ stream: true })`:
    - Pass `tools: getFunctionTools(plan.tools)` to register only planner-approved tools.
    - If `plan.tools` is empty → pass `tools: []` (executor runs in pure chat mode, no tool calls).
    - Use `executorModel` override if provided.
- **Context validation**
  - The planner prompt and tool catalog must not mention room-specific requirements; the LLM only sees tool names/descriptions plus the user conversation.
  - If planner requested a tool that needs room context and the stream context lacks `roomId`/`roomKey`:
    - Drop that tool from the tools array.
    - Emit SSE warning event: `{ event: 'warning', data: { message: 'Tool X requires room context but none available' } }`.
- **Error handling**
  - OpenAI API errors during execution → emit `{ event: 'error', data: { code: 'EXECUTOR_API_ERROR', message: string } }` and close stream.
  - Tool execution errors → handled in Phase 4.

## Phase 4 – Runner Enhancements (0.5d)
- **Tool calling loop**
  - Stream the initial response and buffer function call events.
  - When `response.output_item.done` arrives with `type: 'function_call'`, extract `call_id` and `arguments`.
  - Execute the matching tool handler (now always the MCP server endpoint; no in-process list_elements implementation remains).
  - Create a NEW response to continue the conversation:
    ```ts
    const nextResponse = client.responses.create({
      model: executorModel,
      input: [
        functionCallItem,  // Original function call from previous response
        {
          type: 'function_call_output',
          call_id: functionCallItem.call_id,
          output: JSON.stringify(result)
        }
      ],
      tools: getFunctionTools(plan.tools),
      previous_response_id: previousResponse.id,  // Link responses
      stream: true
    });
    ```
  - Loop until response contains no more function calls (final text output).
  - Surface tool-call lifecycle events to SSE clients (`toolCallStart`, `toolCallResult`).
- **Error handling**
  - If tool execution fails, emit `event: error` with `code: 'TOOL_EXECUTION_FAILED'` and force-stop the stream.
  - If creating the continuation response fails, emit `event: error` with `code: 'RESPONSE_CONTINUATION_FAILED'`.

## Phase 5 – Testing & Telemetry (0.5d)
- **Unit / integration**
  - Planner unit tests:
    - Mock OpenAI client to return valid structured outputs and assert they are surfaced via `output_parsed` according to the `PlannerResponse` schema (`strict: true` guarantees structural validity).
    - Mock OpenAI API errors (429, 500, network timeout) and verify they are mapped to `PLANNER_API_ERROR` responses with appropriate error details.
    - Verify that unknown tool names in the planner response are filtered out by the tool registry (and logged) before being returned to the client.
  - Runner integration test: seed planner result `tools: ['list_elements']`, confirm executor registers the MCP tool definition and that the MCP call events flow through when the model issues a tool call.
  - Add smoke test script that runs planner + executor end-to-end using a mock OpenAI client.
  - Coverage target: >80% for planner/executor services.
  - Load test: 100 concurrent requests with mocked OpenAI responses.
  - Stream test: Verify SSE events arrive in correct order.
- **Observability**
  - Log planner vs. executor model usage, selected tools, and upstream errors to console in structured JSON format.
  - Add metric counters (logged to console, structured for future aggregation):
    - `planner.tool_selected` - which tools planner chose
    - `executor.tool_called` - which tools executor actually invoked
    - `executor.tool_failed` - tool execution failures
    - `planner.latency_ms` - planning duration
    - `executor.latency_ms` - execution duration
  - Log format: `{ metric: 'planner.tool_selected', tool: 'list_elements', timestamp: ISO8601 }`

## Phase 6 – Rollout (0.25d)
- **Planner always enabled and respected**
  - The planner runs for every chat turn and the executor always uses `plan.tools` to constrain which tools are registered.
  - Use metrics and logs from Phase 5 (`planner.tool_selected`, `executor.tool_called`, error rates, latencies) to monitor behavior.
  - If planner-related issues cause >5% executor failures or unacceptable latency, temporarily fall back to the legacy path where the executor uses all tools (i.e., disable the planner entirely until fixed).
- **Runbook**: `docs/planner-troubleshooting.md`
  ```markdown
  ## Symptoms of Planner Failure
  - 500 errors on `/v1/chat/plan` endpoint (code: 'PLANNER_API_ERROR')
  - High error rate in planner latency logs
  - OpenAI API errors in logs (429 rate limit, 503 service unavailable, timeouts)

  Note: Empty tools array (`tools: []`) is VALID for conversational queries like "hi" or "explain recursion". Only investigate if tools are ALWAYS empty even for canvas-related queries.

  ## Recovery Steps
  1. Check OpenAI API status: https://status.openai.com
  2. Review recent logs for API errors and latency spikes
  3. If widespread API failure:
     - Temporarily disable the planner (e.g., switch executor to legacy tool selection that uses all available tools)
     - Restart service: `./scripts/llm-service-restart.sh` after applying the configuration change
     - Monitor until error rates decrease and successful plan responses resume
  4. Monitor recovery via error rate decrease and successful plan responses

  ## Model Override Testing
  - To test different planner model: POST to `/v1/chat/plan` with `{ plannerModel: 'gpt-4o' }`
  - To test different executor model: POST to `/v1/chat/exec/stream/init` with `{ executorModel: 'gpt-4-turbo' }`
  - Monitor logs for model usage confirmation

  ## Zero Tools Behavior
  - `tools: []` → Executor runs in pure chat mode (no function calls)
  - Use cases: greetings, explanations, general conversation
  - This is expected and correct behavior
  ```

Deliverable: deterministic planner outputs backed by OpenAI Responses structured JSON, plus an executor path that only advertises planner-approved tools for each turn.
