# EmbraceBoard - Architecture Plan

## Overview

EmbraceBoard is an AI-powered collaborative whiteboard that combines the visual power of Excalidraw with LLM intelligence. The system provides bi-directional integration where canvas content serves as extended context for AI conversations, and AI can manipulate canvas elements programmatically.

## Core Objectives

1. **Context-Aware AI**: Feed canvas content (viewport/full canvas) as context to LLM
2. **Document Intelligence**: RAG-powered Q&A over uploaded documents with vector embeddings
3. **Bi-Directional Canvas Control**: AI can rearrange, organize, and manipulate canvas elements
4. **Seamless Integration**: Unified experience between whiteboard and chat interface

## System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                         Frontend                             │
│  ┌──────────────────┐              ┌───────────────────┐   │
│  │  Excalidraw      │              │   Chat Interface  │   │
│  │  Canvas          │◄────────────►│   (LLM UI)        │   │
│  └──────────────────┘              └───────────────────┘   │
│           │                                  │               │
└───────────┼──────────────────────────────────┼───────────────┘
            │                                  │
            ▼                                  ▼
┌───────────────────────────────────────────────────────────┐
│                      API Gateway / Backend                 │
├───────────────────────────────────────────────────────────┤
│                                                             │
│  ┌──────────────┐  ┌──────────────┐  ┌─────────────────┐│
│  │ Canvas       │  │ LLM Service  │  │  RAG Service    ││
│  │ Server       │  │              │  │                 ││
│  │              │  │ - OpenAI API │  │ - Vector DB     ││
│  │ - WebSocket  │  │ - Prompt Eng │  │ - Embeddings    ││
│  │ - State Mgmt │  │ - Responses  │  │ - Doc Parser    ││
│  └──────┬───────┘  └──────┬───────┘  └────────┬────────┘│
│         │                  │                    │          │
│         └─────────┬────────┴────────────────────┘          │
│                   │                                        │
│         ┌─────────▼──────────┐                            │
│         │   MCP Server       │                            │
│         │                    │                            │
│         │ - Canvas Tools     │                            │
│         │ - Element CRUD     │                            │
│         │ - Layout Control   │                            │
│         └────────────────────┘                            │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

## Component Breakdown

### 1. Canvas Server

**Purpose**: Manage Excalidraw canvas state and real-time synchronization

**Key Responsibilities**:
- WebSocket server for real-time collaboration
- Canvas state persistence
- Element CRUD operations
- Viewport management
- Canvas snapshot generation (for LLM context)

**Tech Stack**:
- Node.js / Express
- Socket.io for WebSocket
- Redis for session management
- PostgreSQL for canvas persistence

**API Endpoints**:
```
GET    /api/canvas/:id                    # Get canvas state
POST   /api/canvas                        # Create new canvas
PATCH  /api/canvas/:id                    # Update canvas
GET    /api/canvas/:id/snapshot           # Get canvas snapshot (for LLM)
GET    /api/canvas/:id/viewport           # Get viewport content
POST   /api/canvas/:id/elements           # Add elements
PATCH  /api/canvas/:id/elements/:elementId # Update element
DELETE /api/canvas/:id/elements/:elementId # Delete element
```

**WebSocket Events**:
```
canvas:update           # Canvas state changed
element:created         # New element added
element:updated         # Element modified
element:deleted         # Element removed
user:joined             # User connected
user:left               # User disconnected
```

### 2. LLM Service

**Purpose**: Integrate OpenAI API with canvas context

**Key Responsibilities**:
- Prompt engineering with canvas context
- OpenAI API integration (Chat Completions, Assistants API)
- Context window management
- Response streaming
- Conversation history management

**Tech Stack**:
- Node.js / Python (FastAPI)
- OpenAI SDK
- Redis for conversation cache
- PostgreSQL for conversation history

**Features**:
- **Canvas-Aware Prompts**: Include canvas snapshot in system/user messages
- **Streaming Responses**: Real-time response streaming
- **Multi-Modal**: Support images from canvas
- **Function Calling**: Integrate with MCP tools

**API Endpoints**:
```
POST   /api/chat/message                  # Send chat message
GET    /api/chat/:conversationId          # Get conversation history
POST   /api/chat/:conversationId/canvas   # Add canvas context to conversation
GET    /api/chat/:conversationId/stream   # SSE for streaming responses
```

**Prompt Structure**:
```
System Message:
- Role definition
- Canvas context (serialized elements)
- Available tools/capabilities

User Message:
- User query
- Optional: viewport/selected elements
- Document references

Assistant Message:
- Response
- Tool calls (if needed)
```

### 3. RAG Service

**Purpose**: Enable intelligent document search and Q&A

**Key Responsibilities**:
- Document ingestion (PDF, DOCX, TXT, etc.)
- Text extraction and chunking
- Embedding generation
- Vector similarity search
- Context retrieval for LLM

**Tech Stack**:
- Python / FastAPI
- OpenAI Embeddings API
- Vector Database: Pinecone / Weaviate / Qdrant / Chroma
- Document parsers: PyPDF2, python-docx, unstructured
- Chunking: LangChain / LlamaIndex

**API Endpoints**:
```
POST   /api/documents/upload              # Upload document
GET    /api/documents                     # List documents
GET    /api/documents/:id                 # Get document details
DELETE /api/documents/:id                 # Delete document
POST   /api/documents/:id/embed           # Generate embeddings
POST   /api/search/semantic               # Semantic search
POST   /api/rag/query                     # RAG query with context
```

**Document Processing Pipeline**:
```
1. Upload → Parse → Extract Text
2. Chunk Text (semantic chunking)
3. Generate Embeddings
4. Store in Vector DB with metadata
5. Index for search
```

**Metadata Storage**:
- Document ID
- Canvas ID (association)
- Element ID (if linked to canvas element)
- Chunk index
- Creation date
- File type
- User ID

### 4. MCP Server (Model Context Protocol)

**Purpose**: Bi-directional canvas manipulation tools for AI

**Key Responsibilities**:
- Expose canvas manipulation as MCP tools
- Element creation, update, deletion
- Layout and arrangement operations
- Grouping and organization
- Connection/arrow management

**Tech Stack**:
- TypeScript / Node.js
- MCP SDK
- Canvas Server client

**MCP Tools Definition**:

```typescript
// Element Creation
create_rectangle(x, y, width, height, text?, style?)
create_ellipse(x, y, width, height, text?, style?)
create_diamond(x, y, width, height, text?, style?)
create_text(x, y, text, style?)
create_arrow(startId, endId, text?, style?)

// Element Manipulation
update_element(elementId, properties)
delete_element(elementId)
move_element(elementId, x, y)
resize_element(elementId, width, height)

// Batch Operations
create_elements(elements[])
update_elements(updates[])
delete_elements(elementIds[])

// Layout & Organization
arrange_horizontal(elementIds[], spacing?)
arrange_vertical(elementIds[], spacing?)
arrange_grid(elementIds[], columns?, spacing?)
distribute_evenly(elementIds[], axis?)
align_elements(elementIds[], alignment: 'left'|'center'|'right'|'top'|'middle'|'bottom')

// Grouping
create_group(elementIds[])
ungroup(groupId)

// Connections
create_connection(sourceId, targetId, label?, style?)
update_connection(connectionId, properties)

// Query Operations
get_elements(filter?)
get_selected_elements()
get_viewport_elements()
find_elements_by_text(searchText)

// Smart Operations
organize_by_date(elementIds[])
organize_by_type(elementIds[])
cluster_related(elementIds[])
suggest_connections(elementIds[])
```

**Integration with LLM**:
- AI uses MCP tools through function calling
- Canvas Server validates and executes operations
- Real-time updates pushed to frontend via WebSocket

### 5. Frontend Integration

**Purpose**: Unified UI experience

**Components**:
- **Excalidraw Canvas**: Modified to integrate with backend
- **Chat Panel**: Side/bottom panel for LLM interaction
- **Document Manager**: Upload and manage documents
- **Context Selector**: Choose what to include in LLM context

**Tech Stack**:
- React (from Excalidraw)
- TypeScript
- Socket.io client
- TanStack Query for API calls

**Key Features**:
- Real-time collaboration
- Canvas selection → context injection
- AI responses → canvas updates (animated)
- Document viewer in sidebar
- Conversation history

## Data Flow Examples

### Example 1: User Asks Question About Documents

```
1. User uploads PDF → RAG Service
2. RAG extracts text, chunks, generates embeddings → Vector DB
3. User types: "What are the key findings in the uploaded report?"
4. Frontend sends message → LLM Service
5. LLM Service:
   a. Performs semantic search in Vector DB
   b. Retrieves relevant chunks
   c. Constructs prompt with context
   d. Calls OpenAI API
6. Response streamed back to user
7. User asks: "Create a diagram showing these findings"
8. LLM uses MCP tools to create elements on canvas
9. Canvas Server updates state → WebSocket → Frontend renders
```

### Example 2: AI Organizes Canvas

```
1. User types: "Organize these sticky notes by creation date"
2. Frontend sends message + selected element IDs → LLM Service
3. LLM Service:
   a. Retrieves element metadata from Canvas Server
   b. Determines organization strategy
   c. Calls MCP tool: organize_by_date(elementIds)
4. MCP Server:
   a. Fetches element positions/metadata
   b. Calculates new positions
   c. Calls Canvas Server API to update elements
5. Canvas Server updates state → WebSocket → Frontend animates changes
```

### Example 3: Canvas as Context

```
1. User selects viewport or specific elements
2. User asks: "Summarize this diagram"
3. Frontend captures canvas snapshot:
   - Element types, positions, text content
   - Connections/arrows
   - Optional: render as image
4. Sends to LLM Service with serialized canvas data
5. LLM Service constructs prompt:
   ```
   System: You are viewing a whiteboard canvas with the following elements:
   - Rectangle (x: 100, y: 100): "User Authentication"
   - Ellipse (x: 300, y: 100): "Database"
   - Arrow from "User Authentication" to "Database"

   User: Summarize this diagram
   ```
6. OpenAI processes and responds
7. Response returned to user
```

## Technology Stack Summary

### Backend Services
- **Language**: Node.js (Canvas/MCP) + Python (RAG)
- **Framework**: Express / FastAPI
- **WebSocket**: Socket.io
- **Database**: PostgreSQL (relational data)
- **Cache**: Redis (sessions, conversations)
- **Vector DB**: Pinecone / Weaviate / Qdrant
- **Message Queue**: (Optional) RabbitMQ / Kafka for async processing

### Frontend
- **Framework**: React (Excalidraw base)
- **Language**: TypeScript
- **State Management**: Zustand / Redux Toolkit
- **API Client**: Axios + TanStack Query
- **WebSocket**: Socket.io client

### AI/ML
- **LLM Provider**: OpenAI (GPT-4, GPT-4 Turbo)
- **Embeddings**: OpenAI text-embedding-3-large
- **Vector DB**: Pinecone (or alternatives)
- **Framework**: LangChain / LlamaIndex (optional)

### Infrastructure
- **Containerization**: Docker + Docker Compose
- **Orchestration**: (Optional) Kubernetes
- **API Gateway**: (Optional) Kong / nginx
- **Monitoring**: Prometheus + Grafana
- **Logging**: ELK Stack / Loki

## Implementation Phases

### Phase 1: Foundation (Weeks 1-2)
- [ ] Set up project structure and monorepo
- [ ] Configure Excalidraw submodule
- [ ] Basic Canvas Server with WebSocket
- [ ] Simple frontend integration
- [ ] PostgreSQL schema design

### Phase 2: Canvas Integration (Weeks 3-4)
- [ ] Complete Canvas Server API
- [ ] Element CRUD operations
- [ ] Canvas snapshot generation
- [ ] Real-time collaboration
- [ ] Frontend: Chat UI component

### Phase 3: LLM Integration (Weeks 5-6)
- [ ] LLM Service setup
- [ ] OpenAI API integration
- [ ] Canvas-aware prompt engineering
- [ ] Streaming responses
- [ ] Conversation management

### Phase 4: MCP Server (Weeks 7-8)
- [ ] MCP Server implementation
- [ ] Tool definitions
- [ ] Integration with Canvas Server
- [ ] Function calling from LLM
- [ ] Testing canvas manipulation

### Phase 5: RAG System (Weeks 9-10)
- [ ] Document upload and parsing
- [ ] Embedding generation
- [ ] Vector DB setup and integration
- [ ] Semantic search API
- [ ] RAG query endpoint

### Phase 6: Advanced Features (Weeks 11-12)
- [ ] Smart layout algorithms
- [ ] Document-canvas linking
- [ ] Multi-modal support (images)
- [ ] Context selection UI
- [ ] Performance optimization

### Phase 7: Polish & Deploy (Weeks 13-14)
- [ ] UI/UX refinement
- [ ] Error handling and validation
- [ ] Security hardening
- [ ] Documentation
- [ ] Deployment setup

## Security Considerations

1. **Authentication & Authorization**
   - JWT-based auth
   - Canvas access control
   - API rate limiting

2. **Data Privacy**
   - Encrypt documents at rest
   - Sanitize user input
   - Secure WebSocket connections (WSS)
   - HTTPS everywhere

3. **API Security**
   - OpenAI API key management (env vars)
   - Input validation
   - SQL injection prevention
   - XSS protection

4. **Vector DB Security**
   - Isolated namespaces per user/workspace
   - Access control for embeddings
   - Metadata sanitization

## Monitoring & Observability

1. **Metrics**
   - API response times
   - WebSocket connections
   - LLM token usage
   - Vector DB query latency
   - Error rates

2. **Logging**
   - Structured logging (JSON)
   - Request/response logging
   - Error stack traces
   - User actions audit log

3. **Alerting**
   - API downtime
   - High error rates
   - OpenAI API quota exceeded
   - Database connection issues

## Cost Optimization

1. **OpenAI API**
   - Use GPT-4 Turbo for cost efficiency
   - Implement response caching
   - Limit context window size
   - Prompt optimization

2. **Vector DB**
   - Choose cost-effective tier
   - Implement TTL for old embeddings
   - Batch operations

3. **Infrastructure**
   - Auto-scaling for backend services
   - CDN for static assets
   - Optimize WebSocket connections

## Open Questions & Decisions

1. **Vector DB Selection**
   - Pinecone: Managed, scalable, paid
   - Weaviate: Open source, self-hosted
   - Qdrant: High performance, Rust-based
   - Chroma: Simple, embedded option

2. **Deployment Strategy**
   - Monolith vs Microservices
   - Serverless components?
   - Edge deployment for latency?

3. **Collaboration Model**
   - Canvas-level permissions
   - Real-time cursor tracking?
   - Version control for canvas?

4. **LLM Provider Strategy**
   - OpenAI only or multi-provider?
   - Local LLM option (Ollama)?
   - Fallback strategy

## References

- Excalidraw: https://github.com/excalidraw/excalidraw
- MCP Excalidraw: https://github.com/yctimlin/mcp_excalidraw
- Model Context Protocol: https://modelcontextprotocol.io
- OpenAI API: https://platform.openai.com/docs
- LangChain: https://langchain.com
- Socket.io: https://socket.io

## Next Steps

1. Review and validate architecture with team
2. Set up development environment
3. Create detailed technical specifications for each component
4. Start Phase 1 implementation
5. Set up CI/CD pipeline
