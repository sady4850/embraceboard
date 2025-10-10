# EmbraceBoard - Architecture v2 (Clarified Design)

## Overview

EmbraceBoard is an AI-powered collaborative whiteboard combining Excalidraw with LLM intelligence. The AI participates as a **collaborator** in the canvas room, enabling bi-directional interaction where canvas content informs AI responses, and AI can manipulate canvas elements through standard collaboration protocols.

## Core Insight

**The AI Bot is a collaborator, not an external service**. It connects to the Canvas Server using the same Socket.io collaboration protocol as human users, making its actions appear natural and real-time.

## System Architecture

```
┌────────────────────────────────────────────────────────────────┐
│                          Frontend                              │
│                                                                 │
│  ┌──────────────────────┐         ┌────────────────────────┐  │
│  │  Excalidraw Canvas   │         │    ChatPanel           │  │
│  │  (Human Collaborator)│         │    - Chat UI           │  │
│  │                      │         │    - "Invite AI"       │  │
│  └──────────┬───────────┘         └───────────┬────────────┘  │
│             │                                  │                │
└─────────────┼──────────────────────────────────┼────────────────┘
              │                                  │
              │ Socket.io                        │ HTTP + SSE
              │ (Collaboration Protocol)         │
              │                                  │
┌─────────────▼──────────────────────────────────▼────────────────┐
│                      Backend Services                           │
│                                                                  │
│  ┌────────────────────────────────────────────────────────┐    │
│  │           Canvas Server (Collaboration Server)         │    │
│  │                                                         │    │
│  │  - Socket.io WebSocket server                          │    │
│  │  - Room management (multi-user + AI Bot)               │    │
│  │  - Real-time state synchronization                     │    │
│  │  - Broadcasts updates to all participants              │    │
│  │  - Persists canvas state (PostgreSQL)                  │    │
│  │  - Caches room state (Redis)                           │    │
│  └─────────────▲──────────────────────────────────────────┘    │
│                │                                                 │
│                │ Socket.io (as collaborator)                    │
│                │                                                 │
│  ┌─────────────┴──────────────────────────────────────────┐    │
│  │          AI Bot Service                                │    │
│  │                                                         │    │
│  │  - One bot instance per active room                    │    │
│  │  - Connects to Canvas Server as special collaborator  │    │
│  │  - Receives commands from LLM Service                  │    │
│  │  - Executes canvas operations via collab protocol     │    │
│  │  - Lifecycle: Created on invite, destroyed on remove   │    │
│  └────────────▲───────────────────────────────────────────┘    │
│               │                                                  │
│               │ HTTP/WebSocket commands                         │
│               │                                                  │
│  ┌────────────┴───────────────────────────────────────────┐    │
│  │          LLM Service                                    │    │
│  │                                                         │    │
│  │  - Handles chat messages from ChatPanel                │    │
│  │  - Planning: Uses GPT-4o-mini                          │    │
│  │  - Execution: Calls OpenAI with tool definitions       │    │
│  │  - Orchestrates AI Bot to execute tool calls           │    │
│  │  - Manages conversation history                        │    │
│  │  - Integrates with RAG Service                         │    │
│  └────────────┬───────────────────────────────────────────┘    │
│               │                                                  │
│               │                                                  │
│  ┌────────────▼───────────────────────────────────────────┐    │
│  │          RAG Service (Python)                           │    │
│  │                                                         │    │
│  │  - Document upload & parsing                           │    │
│  │  - Embedding generation (OpenAI)                       │    │
│  │  - Vector database (Pinecone/Weaviate/Qdrant)          │    │
│  │  - Semantic search                                     │    │
│  └────────────────────────────────────────────────────────┘    │
│                                                                  │
│  ┌────────────────────────────────────────────────────────┐    │
│  │          Data Layer                                     │    │
│  │                                                         │    │
│  │  - PostgreSQL: Canvas state, users, conversations      │    │
│  │  - Redis: Room state cache, sessions, stream context   │    │
│  │  - Vector DB: Document embeddings                      │    │
│  └────────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────┘
```

## Component Breakdown

### 1. Canvas Server (Collaboration Server)

**Purpose**: Real-time collaboration hub for all participants (humans + AI Bot)

**Key Responsibilities**:
- WebSocket server using Socket.io
- Room management and participant tracking
- Canvas state synchronization across all clients
- Broadcasting element updates, cursor movements, selections
- Persisting canvas state to PostgreSQL
- Caching active room state in Redis
- Generating canvas snapshots for LLM context

**Tech Stack**:
- Node.js + TypeScript
- Socket.io for WebSocket
- Express for HTTP API
- PostgreSQL for persistence
- Redis for caching

**Collaboration Protocol** (Socket.io events):

**Inbound events** (from collaborators):
```typescript
// Join room
socket.on('join-room', ({ roomId, roomKey, user }) => {
  // Add user to room
  // Send current canvas state
  // Broadcast user joined
});

// Canvas updates
socket.on('client-broadcast', (payload) => {
  // payload: { type: 'SCENE_UPDATE', elements: [...] }
  // Broadcast to all other participants in room
  socket.to(roomId).emit('client-broadcast', payload);
});

// Cursor movement
socket.on('cursor-update', ({ x, y }) => {
  socket.to(roomId).emit('cursor-update', { userId, x, y });
});

// Selection
socket.on('selection-update', ({ elementIds }) => {
  socket.to(roomId).emit('selection-update', { userId, elementIds });
});
```

**Outbound events** (to collaborators):
```typescript
// Initial state when joining
socket.emit('room-joined', {
  elements: [...],
  participants: [...],
  roomId,
  roomKey
});

// Updates from other collaborators
socket.emit('client-broadcast', {
  type: 'SCENE_UPDATE',
  payload: { elements: [...] }
});

// User joined/left
socket.emit('user-joined', { userId, username, color });
socket.emit('user-left', { userId });
```

**HTTP API Endpoints**:
```
POST   /api/rooms                          # Create new room
GET    /api/rooms/:roomId                  # Get room info (requires key)
GET    /api/rooms/:roomId/state            # Get canvas state
POST   /api/rooms/:roomId/snapshot         # Generate snapshot (for LLM)
GET    /api/rooms/:roomId/participants     # List participants
```

**Database Schema**:
```sql
-- Rooms
CREATE TABLE rooms (
  id UUID PRIMARY KEY,
  room_key VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  owner_id UUID REFERENCES users(id)
);

-- Canvas state
CREATE TABLE canvas_elements (
  id UUID PRIMARY KEY,
  room_id UUID REFERENCES rooms(id),
  element_id VARCHAR(255) NOT NULL,
  element_data JSONB NOT NULL,
  version INTEGER DEFAULT 1,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Participants
CREATE TABLE room_participants (
  room_id UUID REFERENCES rooms(id),
  user_id UUID REFERENCES users(id),
  is_ai_bot BOOLEAN DEFAULT FALSE,
  joined_at TIMESTAMP DEFAULT NOW(),
  last_active TIMESTAMP DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);
```

**Redis Structure**:
```typescript
// Active room state
key: `room:${roomId}:state`
value: {
  elements: [...],
  participants: [{userId, username, isAIBot, socketId}],
  lastUpdate: timestamp
}
TTL: 24 hours

// Room session
key: `room:${roomId}:session:${sessionId}`
value: { userId, socketId, joinedAt }
TTL: 2 hours
```

---

### 2. AI Bot Service

**Purpose**: AI collaborator that connects to Canvas Server and executes canvas operations

**Key Responsibilities**:
- Create one bot instance per room when invited
- Connect to Canvas Server as a special collaborator
- Receive commands from LLM Service
- Translate commands into Excalidraw collaboration events
- Maintain bot lifecycle (create, active, destroy)

**Tech Stack**:
- Node.js + TypeScript
- Socket.io client
- Express for control API

**Bot Instance Lifecycle**:

```typescript
class AIBot {
  roomId: string;
  roomKey: string;
  socket: Socket;
  status: 'connecting' | 'active' | 'disconnected';

  constructor(roomId: string, roomKey: string) {
    this.roomId = roomId;
    this.roomKey = roomKey;
    this.connect();
  }

  async connect() {
    // Connect to Canvas Server as collaborator
    this.socket = io(CANVAS_SERVER_URL, {
      auth: {
        roomId: this.roomId,
        roomKey: this.roomKey,
        userId: `ai-bot-${this.roomId}`,
        username: 'AI Assistant',
        isAIBot: true
      }
    });

    this.socket.on('room-joined', (data) => {
      this.status = 'active';
      console.log(`AI Bot joined room ${this.roomId}`);
    });

    this.socket.on('disconnect', () => {
      this.status = 'disconnected';
    });
  }

  // Execute tool call from LLM
  async executeToolCall(toolCall: ToolCall) {
    const { name, arguments: args } = toolCall;

    switch (name) {
      case 'create_rectangle':
        await this.createRectangle(args);
        break;
      case 'create_ellipse':
        await this.createEllipse(args);
        break;
      case 'create_arrow':
        await this.createArrow(args);
        break;
      case 'update_element':
        await this.updateElement(args);
        break;
      case 'delete_element':
        await this.deleteElement(args);
        break;
      case 'arrange_horizontal':
        await this.arrangeHorizontal(args);
        break;
      // ... more tool implementations
    }
  }

  private async createRectangle(args: {
    x: number;
    y: number;
    width: number;
    height: number;
    text?: string;
    style?: Style;
  }) {
    const element = {
      id: generateId(),
      type: 'rectangle',
      x: args.x,
      y: args.y,
      width: args.width,
      height: args.height,
      angle: 0,
      strokeColor: args.style?.strokeColor || '#000000',
      backgroundColor: args.style?.backgroundColor || '#ffffff',
      fillStyle: args.style?.fillStyle || 'hachure',
      strokeWidth: args.style?.strokeWidth || 1,
      roughness: args.style?.roughness || 1,
      opacity: args.style?.opacity || 100,
      ...(args.text && {
        text: args.text,
        fontSize: 20,
        fontFamily: 1,
        textAlign: 'center',
        verticalAlign: 'middle'
      }),
      isDeleted: false,
      groupIds: [],
      boundElements: null,
      updated: Date.now(),
      link: null,
      locked: false
    };

    // Send via collaboration protocol
    this.socket.emit('client-broadcast', {
      type: 'SCENE_UPDATE',
      payload: {
        elements: [element],
        appState: {}
      }
    });

    return element.id;
  }

  private async arrangeHorizontal(args: {
    elementIds: string[];
    spacing?: number;
  }) {
    // 1. Get current elements from room state
    const elements = await this.getElements(args.elementIds);

    // 2. Calculate new positions
    const spacing = args.spacing || 20;
    let currentX = elements[0].x;

    const updates = elements.map((el, index) => {
      const newX = index === 0 ? el.x : currentX;
      currentX = newX + el.width + spacing;
      return { ...el, x: newX };
    });

    // 3. Send updates via collaboration protocol
    this.socket.emit('client-broadcast', {
      type: 'SCENE_UPDATE',
      payload: {
        elements: updates,
        appState: {}
      }
    });
  }

  disconnect() {
    this.socket.disconnect();
  }
}
```

**Bot Manager** (manages bot instances):
```typescript
class AIBotManager {
  private bots: Map<string, AIBot> = new Map();

  async inviteAIToRoom(roomId: string, roomKey: string): Promise<AIBot> {
    if (this.bots.has(roomId)) {
      return this.bots.get(roomId)!;
    }

    const bot = new AIBot(roomId, roomKey);
    this.bots.set(roomId, bot);

    return bot;
  }

  getBot(roomId: string): AIBot | undefined {
    return this.bots.get(roomId);
  }

  async removeAIFromRoom(roomId: string) {
    const bot = this.bots.get(roomId);
    if (bot) {
      bot.disconnect();
      this.bots.delete(roomId);
    }
  }

  // Cleanup inactive bots
  async cleanupInactiveBots() {
    for (const [roomId, bot] of this.bots.entries()) {
      if (bot.status === 'disconnected') {
        this.bots.delete(roomId);
      }
    }
  }
}
```

**Control API** (for LLM Service):
```
POST   /api/bot/invite               # Invite AI to room
POST   /api/bot/:roomId/execute      # Execute tool call
DELETE /api/bot/:roomId              # Remove AI from room
GET    /api/bot/:roomId/status       # Get bot status
```

---

### 3. LLM Service

**Purpose**: Orchestrate AI interactions, handle chat messages, and command AI Bot

**Key Responsibilities**:
- Receive chat messages from ChatPanel
- Two-phase execution: Planning → Execution
- Call OpenAI API with canvas context and tool definitions
- Translate OpenAI tool calls → AI Bot commands
- Stream responses back to frontend
- Manage conversation history
- Integrate with RAG Service

**Tech Stack**:
- Node.js + TypeScript
- OpenAI SDK
- Express for HTTP API + SSE
- PostgreSQL for conversation storage
- Redis for stream state

**Tool Definitions** (passed to OpenAI):
```typescript
const tools = [
  {
    type: "function",
    function: {
      name: "create_rectangle",
      description: "Create a rectangle element on the canvas",
      parameters: {
        type: "object",
        properties: {
          x: { type: "number", description: "X coordinate" },
          y: { type: "number", description: "Y coordinate" },
          width: { type: "number", description: "Width in pixels" },
          height: { type: "number", description: "Height in pixels" },
          text: { type: "string", description: "Optional text content" },
          style: {
            type: "object",
            properties: {
              strokeColor: { type: "string" },
              backgroundColor: { type: "string" },
              fillStyle: { type: "string", enum: ["hachure", "cross-hatch", "solid"] }
            }
          }
        },
        required: ["x", "y", "width", "height"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "create_ellipse",
      description: "Create an ellipse/circle element on the canvas",
      parameters: { /* similar to rectangle */ }
    }
  },
  {
    type: "function",
    function: {
      name: "create_arrow",
      description: "Create an arrow connecting two elements",
      parameters: {
        type: "object",
        properties: {
          startElementId: { type: "string", description: "ID of start element" },
          endElementId: { type: "string", description: "ID of end element" },
          text: { type: "string", description: "Optional label" }
        },
        required: ["startElementId", "endElementId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "arrange_horizontal",
      description: "Arrange elements horizontally with even spacing",
      parameters: {
        type: "object",
        properties: {
          elementIds: { type: "array", items: { type: "string" } },
          spacing: { type: "number", description: "Space between elements (default: 20)" }
        },
        required: ["elementIds"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "query_elements",
      description: "Query elements on the canvas by text content or type",
      parameters: {
        type: "object",
        properties: {
          searchText: { type: "string", description: "Text to search for" },
          elementType: { type: "string", enum: ["rectangle", "ellipse", "diamond", "arrow", "text"] }
        }
      }
    }
  }
  // ... 10-15 more tool definitions
];
```

**Execution Flow**:
```typescript
// POST /api/chat/execute
async function executeChatMessage(req, res) {
  const { message, roomId, roomKey, sessionId, canvasContext, snapshots } = req.body;

  // Phase 1: Planning (fast, cheap model)
  const plan = await planExecution(message);
  // plan = { useRAG: true, needsSnapshot: false, tools: ['create_rectangle'] }

  // Phase 2: RAG retrieval (if needed)
  let ragContext = '';
  if (plan.useRAG) {
    ragContext = await ragService.search(message, sessionId);
  }

  // Phase 3: Construct prompt with canvas context
  const systemPrompt = `You are an AI assistant that can view and manipulate a collaborative whiteboard canvas.

Current canvas state:
${JSON.stringify(canvasContext.elements.slice(0, 20), null, 2)}

${ragContext ? `Relevant documents:\n${ragContext}` : ''}

You have access to tools to create and manipulate canvas elements. Use them to help the user visualize concepts, organize information, or create diagrams.`;

  // Phase 4: Call OpenAI with tools
  const completion = await openai.chat.completions.create({
    model: 'gpt-4-turbo',
    messages: [
      { role: 'system', content: systemPrompt },
      ...conversationHistory,
      { role: 'user', content: message }
    ],
    tools: tools,
    tool_choice: 'auto'
  });

  const responseMessage = completion.choices[0].message;

  // Phase 5: Execute tool calls via AI Bot
  if (responseMessage.tool_calls) {
    const bot = await botManager.getBot(roomId);

    if (!bot) {
      throw new Error('AI Bot not found. Please invite AI to the room first.');
    }

    for (const toolCall of responseMessage.tool_calls) {
      await bot.executeToolCall({
        name: toolCall.function.name,
        arguments: JSON.parse(toolCall.function.arguments)
      });
    }
  }

  // Phase 6: Return response
  res.json({
    success: true,
    response: responseMessage.content || 'Actions completed.',
    toolCalls: responseMessage.tool_calls?.map(tc => ({
      name: tc.function.name,
      summary: `Executed ${tc.function.name}`
    }))
  });
}
```

**API Endpoints** (from existing ChatPanel):
```
GET    /api/health                           # Health check
POST   /api/chat/plan                        # Plan execution
POST   /api/chat/execute                     # Execute (non-streaming)
POST   /api/chat/exec/stream/init            # Initialize streaming
GET    /api/chat/exec/stream/:streamId       # SSE stream
DELETE /api/chat/history/:sessionId          # Clear history
POST   /api/chat/invite                      # Invite AI to room (NEW)
DELETE /api/chat/uninvite                    # Remove AI from room (NEW)
```

---

### 4. RAG Service

**Purpose**: Document intelligence with vector search

**Key Responsibilities**:
- Upload and parse documents (PDF, DOCX, TXT, MD)
- Extract text and generate embeddings
- Store in vector database
- Semantic search for relevant chunks
- Return context for LLM prompts

**Tech Stack**:
- Python + FastAPI
- OpenAI Embeddings API
- Vector DB (Pinecone / Weaviate / Qdrant)
- Document parsers: PyPDF2, python-docx, unstructured
- LangChain for chunking

**API Endpoints**:
```
POST   /api/documents/upload              # Upload document
GET    /api/documents                     # List documents
DELETE /api/documents/:id                 # Delete document
POST   /api/search                        # Semantic search
```

---

## Complete Flow: "Create a Flowchart"

### Step-by-Step Execution

1. **User Action**: Types "create a sample flowchart diagram" in ChatPanel

2. **ChatPanel** → **LLM Service**: `POST /api/chat/plan`
   ```json
   {
     "message": "create a sample flowchart diagram",
     "sessionId": "default"
   }
   ```

3. **LLM Service**: Calls GPT-4o-mini for planning
   - Response: `{ useRAG: false, needsSnapshot: false, tools: ['create_rectangle', 'create_arrow'] }`

4. **ChatPanel** → **LLM Service**: `POST /api/chat/execute`
   ```json
   {
     "plan": {...},
     "message": "create a sample flowchart diagram",
     "roomId": "room_abc123",
     "roomKey": "key_xyz789",
     "canvasContext": { elements: [...], selection: {...} }
   }
   ```

5. **LLM Service**: Calls OpenAI GPT-4 with tool definitions
   ```typescript
   const completion = await openai.chat.completions.create({
     model: 'gpt-4-turbo',
     messages: [
       {
         role: 'system',
         content: 'You can create canvas elements. Make a simple flowchart.'
       },
       { role: 'user', content: 'create a sample flowchart diagram' }
     ],
     tools: [/* tool definitions */]
   });
   ```

6. **OpenAI Response**: Returns tool calls
   ```json
   {
     "choices": [{
       "message": {
         "role": "assistant",
         "content": "I'll create a simple flowchart for you.",
         "tool_calls": [
           {
             "id": "call_1",
             "type": "function",
             "function": {
               "name": "create_rectangle",
               "arguments": "{\"x\":100,\"y\":100,\"width\":120,\"height\":60,\"text\":\"Start\"}"
             }
           },
           {
             "id": "call_2",
             "type": "function",
             "function": {
               "name": "create_rectangle",
               "arguments": "{\"x\":100,\"y\":200,\"width\":120,\"height\":60,\"text\":\"Process\"}"
             }
           },
           {
             "id": "call_3",
             "type": "function",
             "function": {
               "name": "create_arrow",
               "arguments": "{\"startElementId\":\"<id1>\",\"endElementId\":\"<id2>\"}"
             }
           }
         ]
       }
     }]
   }
   ```

7. **LLM Service** → **AI Bot Service**: `POST /api/bot/room_abc123/execute`
   - Executes each tool call sequentially

8. **AI Bot**: Connects to Canvas Server and sends collaboration events
   ```typescript
   // For each tool call
   socket.emit('client-broadcast', {
     type: 'SCENE_UPDATE',
     payload: {
       elements: [newRectangle],
       appState: {}
     }
   });
   ```

9. **Canvas Server**: Broadcasts to all participants
   ```typescript
   // To all other sockets in room (humans + frontend)
   socket.to(roomId).emit('client-broadcast', {
     type: 'SCENE_UPDATE',
     payload: { elements: [newRectangle] }
   });
   ```

10. **Frontend**: Receives updates via Socket.io
    - Excalidraw renders new elements in real-time
    - User sees flowchart appearing as if drawn by collaborator

11. **LLM Service** → **ChatPanel**: HTTP Response
    ```json
    {
      "success": true,
      "response": "I'll create a simple flowchart for you.",
      "toolCalls": [
        { "name": "create_rectangle", "summary": "Created Start box" },
        { "name": "create_rectangle", "summary": "Created Process box" },
        { "name": "create_arrow", "summary": "Connected boxes" }
      ]
    }
    ```

12. **ChatPanel**: Displays assistant message with execution summary

---

## "Invite AI" Flow

### Step-by-Step

1. **User Action**: Clicks "Invite AI" button in ChatPanel

2. **ChatPanel** → **LLM Service**: `POST /api/chat/invite`
   ```json
   {
     "roomId": "room_abc123",
     "roomKey": "key_xyz789"
   }
   ```

3. **LLM Service** → **AI Bot Service**: `POST /api/bot/invite`
   ```json
   {
     "roomId": "room_abc123",
     "roomKey": "key_xyz789"
   }
   ```

4. **AI Bot Service**:
   - Creates new `AIBot` instance for room
   - Bot connects to Canvas Server via Socket.io
   ```typescript
   const bot = new AIBot(roomId, roomKey);
   await bot.connect();
   ```

5. **AI Bot** → **Canvas Server**: Socket.io connection
   ```typescript
   socket.emit('join-room', {
     roomId: 'room_abc123',
     roomKey: 'key_xyz789',
     user: {
       id: 'ai-bot-room_abc123',
       username: 'AI Assistant',
       isAIBot: true
     }
   });
   ```

6. **Canvas Server**:
   - Adds AI Bot to room participants
   - Sends current canvas state to AI Bot
   - Broadcasts to all humans: "AI Assistant joined"
   ```typescript
   socket.to(roomId).emit('user-joined', {
     userId: 'ai-bot-room_abc123',
     username: 'AI Assistant',
     isAIBot: true,
     color: '#6366f1' // Special color for AI
   });
   ```

7. **Frontend**: Shows "AI Assistant joined the room" notification

8. **LLM Service** → **ChatPanel**: Response
   ```json
   {
     "success": true,
     "message": "AI Assistant has joined the room"
   }
   ```

9. **ChatPanel**: Updates UI
   - "Invite AI" button becomes "Remove AI"
   - Shows AI presence indicator

---

## Technology Stack

### All Services in Node.js + TypeScript

| Service | Framework | Key Libraries |
|---------|-----------|---------------|
| Canvas Server | Express + Socket.io | socket.io, pg, redis |
| AI Bot Service | Express + Socket.io | socket.io-client |
| LLM Service | Express | openai, ioredis, pg |
| RAG Service | FastAPI (Python) | langchain, pinecone, openai |

### Databases
- PostgreSQL: Canvas state, users, conversations
- Redis: Room cache, sessions, stream state
- Vector DB: Document embeddings (Pinecone/Weaviate/Qdrant)

---

## Key Advantages of This Architecture

1. **Natural Collaboration**: AI actions appear as regular collaborator actions
2. **Standard Protocol**: Reuses Excalidraw collaboration protocol
3. **Real-time**: Changes are instant via WebSocket broadcasts
4. **Scalable**: One AI Bot per room, only when needed
5. **Simple Integration**: No custom canvas manipulation API needed
6. **Code Reuse**: Leverage existing Excalidraw types and logic

---

## Next Steps

1. Implement Canvas Server (collaboration hub)
2. Implement AI Bot Service (collaborator client)
3. Implement LLM Service with OpenAI integration
4. Update ChatPanel to add "Invite AI" functionality
5. Test full flow: Invite → Chat → Tool execution → Canvas update

---

## References

- Excalidraw Collab: https://github.com/excalidraw/excalidraw/tree/master/excalidraw-app/collab
- Socket.io: https://socket.io/docs/v4/
- OpenAI Function Calling: https://platform.openai.com/docs/guides/function-calling
