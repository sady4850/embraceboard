# EmbraceBoard - API Endpoints Implementation Guide

## Overview

This document describes all the API endpoints required by the existing ChatPanel frontend component. The canvas-chat (Excalidraw) submodule already includes a complete chat UI that expects these endpoints to be implemented in the backend.

## Existing Frontend Integration

The ChatPanel component (`src/frontend/canvas-chat/excalidraw-app/components/ChatPanel.tsx`) and its hook `useChatStream` already implement a sophisticated chat interface with:

- Real-time streaming responses via Server-Sent Events (SSE)
- Two-phase execution: Planning → Execution
- Canvas context integration
- RAG citation support
- Tool execution tracking
- Non-streaming fallback

## Required Backend Endpoints

### 1. Health Check

**Endpoint**: `GET /api/health`

**Purpose**: Check if the LLM service is operational

**Response**:
```json
{
  "status": "healthy"
}
```

**Status Codes**:
- `200 OK`: Service is healthy
- `503 Service Unavailable`: Service is down

**Implementation Notes**:
- Called on ChatPanel mount
- Should check OpenAI API connectivity
- Should verify database connections
- Should check MCP server status

---

### 2. Clear Chat History

**Endpoint**: `DELETE /api/chat/history/:sessionId`

**Purpose**: Clear conversation history for a session

**Parameters**:
- `sessionId` (path): Session identifier (default: "default")

**Response**:
```json
{
  "success": true,
  "message": "Chat history cleared"
}
```

**Status Codes**:
- `200 OK`: History cleared successfully
- `404 Not Found`: Session not found

**Implementation Notes**:
- Delete all messages for the session from database
- Clear any cached conversation context
- Do NOT delete documents or canvas data

---

### 3. Plan Message Execution

**Endpoint**: `POST /api/chat/plan`

**Purpose**: Analyze user message and determine execution strategy

**Request Body**:
```json
{
  "message": "User message text",
  "sessionId": "default"
}
```

**Response**:
```json
{
  "success": true,
  "plan": {
    "useRAG": true,
    "needsSnapshot": true,
    "tools": ["create_rectangle", "arrange_horizontal"],
    "reasoning": "Optional explanation of the plan"
  },
  "durationMs": 234,
  "useRAG": true,
  "needsSnapshot": true
}
```

**Status Codes**:
- `200 OK`: Planning successful
- `400 Bad Request`: Invalid input
- `500 Internal Server Error`: Planning failed

**Implementation Notes**:
- Use a lightweight model (GPT-4o-mini) for fast planning
- Determine if RAG is needed based on keywords like "document", "file", "uploaded"
- Determine if canvas snapshot is needed for visual context
- Identify which MCP tools might be needed
- Keep latency under 500ms for good UX

**Planning Prompt Template**:
```
Analyze this user message and determine:
1. Does it require document search? (useRAG: true/false)
2. Does it need to see the canvas? (needsSnapshot: true/false)
3. Which tools might be needed? (tools: string[])

User message: "{message}"

Respond with JSON only.
```

---

### 4. Initialize Streaming Execution

**Endpoint**: `POST /api/chat/exec/stream/init`

**Purpose**: Initialize streaming execution and get stream ID

**Request Body**:
```json
{
  "plan": {
    "useRAG": true,
    "needsSnapshot": true,
    "tools": ["create_rectangle"]
  },
  "message": "User message",
  "sessionId": "default",
  "canvasContext": {
    "elements": [...],  // First 50 canvas elements
    "selection": {
      "selectedElementIds": {...},
      "count": 2
    }
  },
  "snapshots": {
    "fullCanvas": "base64-encoded-png",
    "selection": "base64-encoded-png",
    "thumbnail": "base64-encoded-png",
    "thumbnailHash": "sha256-hash"
  },
  "roomId": "optional-collab-room-id",
  "roomKey": "optional-collab-room-key"
}
```

**Response**:
```json
{
  "success": true,
  "streamId": "stream_abc123xyz",
  "message": "Stream initialized"
}
```

**Status Codes**:
- `200 OK`: Stream initialized
- `400 Bad Request`: Invalid input
- `500 Internal Server Error`: Initialization failed

**Implementation Notes**:
- Generate unique stream ID (UUID or similar)
- Store request context in Redis with stream ID as key
- Set TTL (e.g., 5 minutes) to auto-cleanup abandoned streams
- Return immediately, don't start processing yet
- Processing begins when client connects to SSE endpoint

**Redis Structure**:
```json
{
  "streamId": "stream_abc123xyz",
  "plan": {...},
  "message": "...",
  "canvasContext": {...},
  "snapshots": {...},
  "roomId": "...",
  "roomKey": "...",
  "createdAt": "2025-10-09T14:30:00Z",
  "status": "initialized"
}
```

---

### 5. Streaming Execution (SSE)

**Endpoint**: `GET /api/chat/exec/stream/:streamId`

**Purpose**: Server-Sent Events stream for real-time execution updates

**Parameters**:
- `streamId` (path): Stream identifier from init endpoint

**SSE Events**:

#### Event: `phase`
Indicates current execution phase
```
event: phase
data: {"phase": "ragRetrieval", "message": "Searching documents...", "currentToolName": null}
```

**Phases**:
- `initializing`: Setting up execution
- `ragRetrieval`: Searching vector database
- `responseGeneration`: Generating AI response
- `toolExecution`: Executing canvas manipulation tools

#### Event: `message`
Main message updates

**Type: `assistant_message_start`**
```
event: message
data: {"type": "assistant_message_start", "messageId": "msg_123", "initialContent": ""}
```

**Type: `content_delta`**
```
event: message
data: {"type": "content_delta", "messageId": "msg_123", "delta": "Here is "}
```

**Type: `assistant_message_complete`**
```
event: message
data: {
  "type": "assistant_message_complete",
  "messageId": "msg_123",
  "planningDurationMs": 234,
  "executionDurationMs": 1567
}
```

#### Event: `token`
Incremental token updates (alternative to content_delta)
```
event: token
data: {"token": "the ", "fullText": "Here is the answer"}
```

#### Event: `toolCallStart`
Tool execution started
```
event: toolCallStart
data: {"toolName": "create_rectangle", "summary": "Creating rectangle element"}
```

#### Event: `toolCallEnd`
Tool execution completed
```
event: toolCallEnd
data: {"toolName": "create_rectangle", "summary": "Created rectangle at (100, 100)"}
```

#### Event: `final`
Final response with metadata
```
event: final
data: {
  "content": "Complete response text",
  "tool_summary": "Created 3 rectangles and arranged them horizontally",
  "usage": {
    "input_tokens": 1234,
    "output_tokens": 456,
    "total_tokens": 1690,
    "reasoning_tokens": 0
  },
  "toolCalls": [
    {
      "id": "call_123",
      "function": {"name": "create_rectangle"},
      "summary": "Created rectangle"
    }
  ],
  "response_id": "resp_123",
  "finish_reason": "stop",
  "duration": 1801,
  "executionInfo": {
    "planningDurationMs": 234,
    "executionDurationMs": 1567,
    "totalDurationMs": 1801,
    "tools": ["create_rectangle", "arrange_horizontal"],
    "useRAG": false,
    "needsSnapshot": true
  }
}
```

#### Event: `close`
Stream closed (client should cleanup)
```
event: close
data: {}
```

**Status Codes**:
- `200 OK`: Stream established
- `404 Not Found`: Stream ID not found
- `410 Gone`: Stream expired

**Implementation Notes**:
- Use SSE (Server-Sent Events) format
- Set headers:
  ```
  Content-Type: text/event-stream
  Cache-Control: no-cache
  Connection: keep-alive
  ```
- Send heartbeat comments every 30s: `: heartbeat\n\n`
- Handle client disconnect gracefully
- Clean up stream from Redis after completion or error
- If RAG is needed, emit `phase: ragRetrieval` before searching
- If tools are used, emit `toolCallStart` and `toolCallEnd`
- Always end with `final` event and `close` event

**Execution Flow**:
```
1. Client connects to SSE endpoint
2. Server retrieves context from Redis using streamId
3. Emit phase: initializing
4. If plan.useRAG:
   a. Emit phase: ragRetrieval
   b. Search vector DB
   c. Retrieve relevant chunks
5. Emit phase: responseGeneration
6. Construct prompt with canvas context + RAG results
7. Call OpenAI streaming API
8. For each token:
   a. Emit token or content_delta
9. If tools are called:
   a. Emit phase: toolExecution
   b. Emit toolCallStart for each tool
   c. Execute via MCP server
   d. Emit toolCallEnd
10. Emit final with complete response
11. Emit close
12. Close connection
13. Clean up Redis
```

---

### 6. Non-Streaming Execution (Fallback)

**Endpoint**: `POST /api/chat/execute`

**Purpose**: Execute chat request without streaming (fallback for older browsers)

**Request Body**:
```json
{
  "plan": {
    "useRAG": true,
    "needsSnapshot": true,
    "tools": ["create_rectangle"]
  },
  "message": "User message",
  "sessionId": "default",
  "canvasContext": {
    "elements": [...],
    "selection": {
      "selectedElementIds": {...},
      "count": 2
    }
  },
  "snapshots": {
    "fullCanvas": "base64-encoded-png",
    "selection": "base64-encoded-png",
    "thumbnail": "base64-encoded-png",
    "thumbnailHash": "sha256-hash"
  },
  "roomId": "optional-collab-room-id",
  "roomKey": "optional-collab-room-key"
}
```

**Response**:
```json
{
  "success": true,
  "response": "Complete AI response text",
  "durationMs": 1801,
  "citations": [
    {
      "index": 1,
      "documentId": "doc_123",
      "chunkId": "chunk_456",
      "page": 3,
      "snippet": "Relevant text snippet..."
    }
  ]
}
```

**Status Codes**:
- `200 OK`: Execution successful
- `400 Bad Request`: Invalid input
- `500 Internal Server Error`: Execution failed

**Implementation Notes**:
- Same logic as streaming, but return complete response at once
- Used when EventSource is not supported (old browsers)
- Should still execute tools via MCP
- Return all citations if RAG was used

---

## Canvas Context Structure

The `canvasContext` object provides information about the current canvas state:

```typescript
interface CanvasContext {
  elements: ExcalidrawElement[];  // Max 50 elements for token efficiency
  selection: {
    selectedElementIds: Record<string, boolean>;
    count: number;
  };
}
```

**ExcalidrawElement** (simplified):
```typescript
interface ExcalidrawElement {
  id: string;
  type: 'rectangle' | 'ellipse' | 'diamond' | 'arrow' | 'line' | 'text' | 'image' | 'freedraw';
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: 'solid' | 'hachure' | 'cross-hatch';
  strokeWidth: number;
  roughness: number;
  opacity: number;
  text?: string;  // For text elements
  fontSize?: number;
  fontFamily?: number;
  // ... many other properties
}
```

---

## Snapshots Structure

The `snapshots` object contains base64-encoded canvas images:

```typescript
interface Snapshots {
  fullCanvas?: string;      // Full canvas as PNG (base64)
  selection?: string;       // Selected elements as PNG (base64)
  thumbnail?: string;       // Thumbnail for preview (base64)
  thumbnailHash?: string;   // SHA256 hash of thumbnail for caching
}
```

**Usage**:
- `fullCanvas`: Send to vision model (GPT-4 Vision) for visual understanding
- `selection`: When user has specific elements selected
- `thumbnail`: For conversation history UI
- `thumbnailHash`: Cache key to avoid re-generating identical thumbnails

---

## Error Handling

All endpoints should return consistent error format:

```json
{
  "success": false,
  "error": "Human-readable error message",
  "code": "ERROR_CODE",
  "details": {
    "additional": "context"
  }
}
```

**Common Error Codes**:
- `INVALID_INPUT`: Request validation failed
- `OPENAI_API_ERROR`: OpenAI API call failed
- `RAG_ERROR`: Vector DB or embedding error
- `MCP_ERROR`: MCP server communication failed
- `STREAM_NOT_FOUND`: Stream ID not found or expired
- `SESSION_NOT_FOUND`: Session ID not found

---

## LLM Service Configuration

The frontend expects the LLM service base URL to be configurable:

1. **Environment Variable**: `VITE_LLM_BASE_URL` (build-time)
2. **Window Variable**: `window.__LLM_BASE_URL__` (runtime)
3. **Default**: `http://localhost:3001` (development)

Configure via:
```javascript
// In index.html or config script
window.__LLM_BASE_URL__ = 'https://api.embraceboard.com';
```

Or in `.env`:
```
VITE_LLM_BASE_URL=https://api.embraceboard.com
```

---

## Rate Limiting & Security

### Recommendations:

1. **Rate Limiting**:
   - Per-user: 20 requests/minute
   - Per-session: 100 requests/hour
   - Use Redis for tracking

2. **Authentication**:
   - JWT tokens in Authorization header
   - Validate session ownership
   - Check canvas access permissions

3. **Input Validation**:
   - Max message length: 10,000 characters
   - Max canvas elements: 50
   - Max snapshot size: 5 MB
   - Sanitize all user input

4. **Streaming Limits**:
   - Max stream duration: 5 minutes
   - Auto-cleanup expired streams
   - Limit concurrent streams per user: 3

---

## Implementation Priority

### Phase 1: Core Endpoints (Week 1)
1. ✓ Health check
2. ✓ Plan message execution
3. ✓ Non-streaming execution
4. ✓ Clear history

### Phase 2: Streaming (Week 2)
1. ✓ Stream initialization
2. ✓ SSE streaming endpoint
3. ✓ Phase transitions
4. ✓ Token streaming

### Phase 3: Advanced Features (Week 3)
1. ✓ RAG integration
2. ✓ Tool execution via MCP
3. ✓ Canvas snapshot handling
4. ✓ Citations and metadata

### Phase 4: Production Ready (Week 4)
1. ✓ Error handling
2. ✓ Rate limiting
3. ✓ Monitoring & logging
4. ✓ Load testing

---

## Testing Endpoints

### Example cURL Commands:

**Health Check**:
```bash
curl http://localhost:3001/api/health
```

**Plan Message**:
```bash
curl -X POST http://localhost:3001/api/chat/plan \
  -H "Content-Type: application/json" \
  -d '{
    "message": "Create a rectangle",
    "sessionId": "default"
  }'
```

**Initialize Stream**:
```bash
curl -X POST http://localhost:3001/api/chat/exec/stream/init \
  -H "Content-Type: application/json" \
  -d '{
    "plan": {"useRAG": false, "needsSnapshot": false, "tools": []},
    "message": "Hello",
    "sessionId": "default",
    "canvasContext": {"elements": [], "selection": {"selectedElementIds": {}, "count": 0}},
    "snapshots": {}
  }'
```

**Connect to Stream**:
```bash
curl -N http://localhost:3001/api/chat/exec/stream/stream_abc123
```

**Non-Streaming Execute**:
```bash
curl -X POST http://localhost:3001/api/chat/execute \
  -H "Content-Type: application/json" \
  -d '{
    "plan": {"useRAG": false, "needsSnapshot": false, "tools": []},
    "message": "Hello",
    "sessionId": "default",
    "canvasContext": {"elements": [], "selection": {"selectedElementIds": {}, "count": 0}},
    "snapshots": {}
  }'
```

---

## Next Steps

1. Set up Node.js/Express backend service
2. Implement health and planning endpoints first
3. Add OpenAI API integration
4. Implement non-streaming execution
5. Add SSE streaming support
6. Integrate with MCP server for tools
7. Add RAG capabilities
8. Test with frontend ChatPanel

## Related Documentation

- [Architecture Plan](./architecture-plan.md) - Overall system design
- [Component Breakdown](./component-breakdown.md) - Detailed component specs
- MCP Server Tools - Canvas manipulation API
- OpenAI API Docs - https://platform.openai.com/docs
