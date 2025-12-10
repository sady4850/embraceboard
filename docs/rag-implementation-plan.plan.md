# RAG Implementation Plan (v7)

This plan implements RAG using PostgreSQL with `pgvector` on Railway. It now follows a phased rollout so we can land ingest → embed → search before layering UX niceties, and it replaces the earlier schema-copy approach with a shared Prisma package consumed by every service.

## Phased Delivery

1. **Phase 1 – Database Foundations (app-api)**
   - Extend `schema.prisma` with `RagDocument`/`RagChunk` referencing `User.id`.
   - Enable `pgvector` + HNSW index in the same migration and validate via `prisma migrate dev`.
   - Add smoke scripts/tests in `app-api` to verify chunk ingestion/search locally.
2. **Phase 2 – Shared Prisma Package**
   - Publish a private GitHub package (e.g., `@embraceboard/prisma-client`) built directly from the `app-api` schema.
   - Update all services to consume the package so they share one schema and generated client.
3. **Phase 3 – Minimal RAG API (llm-service)**
   - Wire the shared client into `llm-service`.
   - Ship `POST /v1/rag/ingest`, `POST /v1/rag/embed-missing`, `POST /v1/rag/search` with synchronous embedding.
4. **Phase 4 – Job Persistence & Background Work**
   - Add `RagJob` table and background worker so progress survives restarts.
   - Expose `/embed-status`, `/embed-jobs/:id`, `/embed-events/:id` once persistence exists.
5. **Phase 5 – Frontend Auth & UX**
   - Reuse the existing `authFetch` + `getToken` plumbing in `pdf-drop-handler`.
   - Show ingest/embedding state via polling, then switch to SSE once backend streaming is stable.
6. **Phase 6 – Tooling Integration**
   - Add `SEARCH_DOCUMENTS_TOOL`, thread `userId` through planner/executor so the assistant can call search.
7. **Phase 7 – Enhancements**
   - Cancellation UI, retries/backoff, analytics, documentation polish.

## 1. Database Schema & Migrations (app-api)
- **Ownership**: `app-api` owns the schema and migrations. `llm-service` consumes the schema.
- **File**: `src/app-api/prisma/schema.prisma`
- **Changes**:
  - **Preview Feature**: Add `previewFeatures = ["postgresqlExtensions"]` to generator.
  - **Extension**: Add `extensions = [vector]` to datasource.
  - **Models**:
    ```prisma
    enum RagStatus {
      PENDING
      PROCESSING
      COMPLETED
      FAILED
    }

    model RagDocument {
      id           String    @id @default(uuid())
      userId       String
      source       String    // Source identifier (e.g., "pdf:abc123")
      kind         String    // Document kind (e.g., "pdf")
      title        String
      status       RagStatus @default(PENDING)
      errorMessage String?
      chunkCount   Int       @default(0) // Total expected chunks
      chunks       RagChunk[]
      createdAt    DateTime  @default(now())
      updatedAt    DateTime  @updatedAt
      user         User      @relation(fields: [userId], references: [id], onDelete: Cascade)

      @@unique([userId, source]) // Prevent duplicate ingests per user
      @@index([userId])
    }

    model RagChunk {
      id         String      @id @default(uuid())
      documentId String
      content    String
      chunkIndex Int
      page       Int?        // Source page number (for PDFs)
      metadata   Json?       // Additional chunk metadata
      embedding  Unsupported("vector(1536)")? // Optional until embedded

      document   RagDocument @relation(fields: [documentId], references: [id], onDelete: Cascade)

      @@index([documentId])
    }
    ```
- **Migration Strategy**:
  - Run `yarn prisma migrate dev --create-only --name add_rag_tables`.
  - Edit the migration SQL file to add HNSW index:
    ```sql
    CREATE EXTENSION IF NOT EXISTS vector;
    CREATE INDEX "RagChunk_embedding_idx" ON "RagChunk" USING hnsw (embedding vector_cosine_ops);
    ```
  - Run `yarn prisma migrate dev` to apply.
  - Deploy flow: apply migration to staging/prod via CI once verified.

**Note on userId**: `RagDocument.userId` references `User.id` just like `UsageQuota`, `Subscription`, etc. Clerk IDs continue to live on the `User` row, so we preserve relations, cascades, and consistency with the rest of the schema.

## 2. Schema Sharing Strategy
- **Goal**: Keep a single Prisma schema (owned by `app-api`) while giving other services a zero-drift client.
- **Strategy**: `app-api` continues to run migrations and own `schema.prisma`. During its build we also publish a private `@embraceboard/prisma-client` package (see appendix) so `llm-service` imports `getPrismaClient()` rather than instantiating `PrismaClient` itself.
- **Setup**:
  - `packages/prisma-client` runs `prisma generate --schema src/app-api/prisma/schema.prisma` during `build`.
  - `app-api` and `llm-service` both depend on `@embraceboard/prisma-client`. Remove direct `@prisma/client` from `llm-service` once the package exists to avoid duplicate generators.
- **Environment**:
  - Services continue to read `DATABASE_URL` from `.env`.
  - `.npmrc` / `.yarnrc.yml` in each service plus CI must include GitHub Packages auth so the private client installs cleanly.

## 3. Backend Implementation (llm-service)

Phase 3 ships the minimal ingest/embed/search endpoints with synchronous embedding work performed inside the HTTP handler. Everything under “JobManager”, SSE routes, and tool registry integration is scoped to Phase 4+; leave those pieces behind a feature flag until the persistent `RagJob` table exists.

### 3.1 Configuration
- **Embedding Model**: `text-embedding-3-small` (1536 dim).
- **Embedding Batch Size**: 20 chunks per OpenAI API call (configurable via `RAG_EMBEDDING_BATCH_SIZE`).
- **Express JSON Limit**: bump `express.json({ limit: '2mb' })` to `10mb` (or expose `JSON_BODY_LIMIT`) so large chunk payloads ingest successfully.
- **Job Manager**: In-memory `JobManager` class to track async embedding jobs, progress, and SSE clients (Phase 4+); ensure it prunes stale entries on an interval.
- **Environment Variables** (add to README):
  - `DATABASE_URL` - PostgreSQL connection string (required for RAG)
  - `OPENAI_EMBEDDING_MODEL` - Embedding model (default: `text-embedding-3-small`)
  - `RAG_EMBEDDING_BATCH_SIZE` - Chunks per embedding batch (default: `20`)
  - `STREAM_TOKEN_SECRET` - **Already exists** - Reuse for RAG SSE token signing (shared with chat streaming)

### 3.2 Prisma Client Initialization
- **File**: `src/llm-service/services/prisma.service.ts`
  ```typescript
  import { getPrismaClient } from '@embraceboard/prisma-client';

  export const prisma = getPrismaClient();
  ```
- Import this singleton anywhere in `llm-service` that needs DB access; migrations remain `app-api` only.

### 3.3 User Mapping Helper

`req.userId` inside `llm-service` is the Clerk user ID, whereas `RagDocument.userId` references `User.id`. Add a helper (e.g., `ensureUserRecord(clerkUserId)`) that:

1. Looks up `User` by `clerkUserId`.
2. Creates the row if missing (mirroring what `app-api` does when provisioning subscriptions).
3. Returns `user.id` for use as `RagDocument.userId`.

Call this helper before any insert/update so foreign keys stay valid even when a user’s first interaction is PDF ingestion.

### 3.3 Types & Service: `src/llm-service/services/rag.service.ts`

**Type Definitions**:
```typescript
import type { TextChunk } from '../types/rag';

// Request payload for ingest endpoint (matches frontend buildIngestPayload)
export interface IngestPayload {
  title: string;
  source: string;  // e.g., "pdf:abc123"
  kind: string;    // e.g., "pdf"
  chunks: Array<{
    chunk_index: number;  // Frontend uses snake_case
    page: number;
    text: string;         // Frontend uses 'text', backend stores as 'content'
    metadata: Record<string, any>;
  }>;
}

// Response from ingest endpoint
export interface IngestResponse {
  document_id: string;  // snake_case for frontend compatibility
  is_new: boolean;
}

// Search result structure
export interface SearchResult {
  chunks: Array<{
    documentId: string;
    documentTitle: string;
    content: string;
    page: number | null;
    similarity: number;
  }>;
  totalFound: number;
}

// Job status for embedding tracking
export interface EmbeddingJob {
  id: string;
  documentId: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  total: number;
  embedded: number;
  failed: number;
  lastError?: string;
  sseClients: Set<Response>;  // For SSE streaming
}
```

**Job/SSE Coordinator (Phase 4+)**: Job state (status, counts, errors) lives in the `RagJob` table; the in-memory map only tracks active SSE clients so we can broadcast without hammering the DB. Add a cleanup interval (similar to `sessionManager`) so stale `Response` objects are evicted if clients disconnect unexpectedly. Example helper:
```typescript
class JobManager {
  private jobs = new Map<string, EmbeddingJob>();
  
  create(documentId: string, total: number): EmbeddingJob {
    const job: EmbeddingJob = {
      id: crypto.randomUUID(),
      documentId,
      status: 'running',
      total,
      embedded: 0,
      failed: 0,
      sseClients: new Set(),
    };
    this.jobs.set(job.id, job);
    return job;
  }
  
  get(jobId: string): EmbeddingJob | undefined {
    return this.jobs.get(jobId);
  }
  
  update(jobId: string, update: Partial<EmbeddingJob>): void {
    const job = this.jobs.get(jobId);
    if (job) {
      Object.assign(job, update);
      this.broadcastStatus(job);
    }
  }
  
  broadcastStatus(job: EmbeddingJob): void {
    const data = JSON.stringify({
      status: job.status,
      embedded: job.embedded,
      failed: job.failed,
      total: job.total,
      progress: job.total > 0 ? Math.round(((job.embedded + job.failed) / job.total) * 100) : 0,
      lastError: job.lastError,
    });
    for (const client of job.sseClients) {
      client.write(`event: status\ndata: ${data}\n\n`);
    }
  }
  
  delete(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (job) {
      job.status = 'cancelled';
      this.broadcastStatus(job);
      for (const client of job.sseClients) {
        client.end();
      }
      this.jobs.delete(jobId);
    }
  }
}

export const jobManager = new JobManager();
```

**Ingest Logic**:
- `ingest(userId: string, payload: IngestPayload)`:
  - Payload shape (matches frontend): `{ title, source, kind, chunks }`
  - Check if doc exists by `userId + source` (unique constraint).
  - If exists, return existing `documentId`.
  - If not, create `RagDocument` (status: PENDING) and `RagChunk` records.
  - Map frontend chunk fields: `chunk_index` → `chunkIndex`, `text` → `content`, `page` → `page`.
  - Return `{ document_id, is_new }` (snake_case for frontend).

**Job Logic**:
- `startEmbeddingJob(documentId: string)`:
  - Find doc. Count chunks with null embeddings.
  - If count is 0, return `{ jobId: null, total: 0 }` (no-op).
  - Create Job via JobManager.
  - Start async processing (batch OpenAI calls, batch size from `RAG_EMBEDDING_BATCH_SIZE`).
  - Update Job progress via JobManager.
  - Update `RagDocument` status to PROCESSING.
  - On completion: Update `RagDocument` status to COMPLETED.
  - On error: Update `RagDocument` status to FAILED with errorMessage.

**Search Logic**:
- `search(userId: string, query: string, limit: number = 5)`:
  - Embed query using OpenAI embeddings API.
  - **Authorization**: SQL query MUST filter by userId to prevent cross-user access.
  - Use `vector_cosine_ops` for similarity.
  - Return top results with document context.

### 3.4 API Routes: `src/llm-service/routes/rag.ts`
- **Prefix**: `/v1/rag` (consistent with existing `/v1/chat`, `/v1/ai`)
- **Authentication**: All non-SSE routes stay under `/v1`, so they automatically go through `requireAuth()` + `attachUserId` just like `/v1/chat`. On the frontend we simply reuse the existing llm-service pattern—await `authShell?.getToken()` and include `Authorization: Bearer <token>` on every request—rather than introducing a bespoke helper.
- **userId**: Extracted from `req.userId` (set by `attachUserId` middleware). This is the **Clerk user ID**.

**Endpoints**:

| Method | Path | Body/Query | Response |
|--------|------|------------|----------|
| `POST` | `/ingest` | `{ title, source, kind, chunks }` | `{ document_id, is_new }` |
| `POST` | `/embed-missing` | `{ documentId }` | `{ success, jobId, total, batchSize, accessToken }` |
| `GET` | `/embed-status/:jobId` | - | `{ job: { status, embedded, total, failed, lastError } }` |
| `GET` | `/embed-events/:jobId` | `?access_token=<jwt>` | SSE stream with `status` events |
| `DELETE` | `/embed-jobs/:jobId` | - | `{ success: true }` |
| `GET` | `/doc/:id/status` | - | See response format below |
| `POST` | `/search` | `{ query, limit? }` | `{ chunks: [...], totalFound }` |

**Note**: `/embed-events/:jobId` is mounted on a separate router after `clerkMiddleware()` but before the `/v1` `requireAuth()` block—exactly the same positioning as `/v1/chat/exec/stream`—so Clerk still validates the session while access is controlled by the short-lived stream token (see Section 3.6).

**Document Status Response** (matches frontend expectations):
```typescript
{
  title: string;
  chunks: number;           // Total chunk count
  embedded: number;         // Chunks with embeddings
  embeddingPending: number; // Chunks without embeddings
  progress: number;         // Percentage (0-100)
  isComplete: boolean;      // All chunks embedded
}
```

### 3.5 SSE Authentication (Following Existing Pattern)

The `/embed-events/:jobId` endpoint uses Server-Sent Events (SSE). Since `EventSource` doesn't support custom headers, authentication follows the **same pattern as `/v1/chat/exec/stream`**:

**3.5.1 Token Generation in `/embed-missing` Endpoint**:

When `/embed-missing` creates a job, it also generates a short-lived JWT for SSE access:

```typescript
// In routes/rag.ts - POST /embed-missing handler
import jwt from 'jsonwebtoken';

// After creating the job...
const secret = process.env.STREAM_TOKEN_SECRET;
if (!secret) {
  return res.status(500).json({ 
    success: false, 
    code: 'INTERNAL_ERROR', 
    error: 'STREAM_TOKEN_SECRET not configured' 
  });
}

const accessToken = jwt.sign(
  { 
    jobId: job.id, 
    userId, 
    type: 'embed_access', 
    aud: 'llm-sse',
    iat: Math.floor(Date.now() / 1000) 
  }, 
  secret, 
  { expiresIn: '30m' }  // Longer than chat's 2m since embedding can take time
);

return res.json({ 
  success: true,
  jobId: job.id, 
  total: job.total, 
  batchSize: RAG_EMBEDDING_BATCH_SIZE,
  accessToken  // Frontend uses this for SSE connection
});
```

**3.5.2 SSE Auth Middleware**: `src/llm-service/middleware/rag-stream-auth.ts`

```typescript
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export function requireEmbedToken(req: Request, res: Response, next: NextFunction) {
  const token = req.query.access_token as string;
  const { jobId } = req.params as { jobId: string };

  if (!token) {
    return res.status(401).json({
      success: false,
      code: 'MISSING_EMBED_TOKEN',
      error: 'Access token required',
      requestId: (req as any).id
    });
  }

  try {
    const secret = process.env.STREAM_TOKEN_SECRET;
    if (!secret) throw new Error('STREAM_TOKEN_SECRET not configured');

    const payload = jwt.verify(token, secret, { audience: 'llm-sse' }) as any;
    if (payload.jobId !== jobId) {
      throw new Error('Token jobId mismatch');
    }

    (req as any).userId = payload.userId;
    (req as any).jobId = jobId;
    return next();
  } catch (err: any) {
    return res.status(401).json({
      success: false,
      code: 'INVALID_EMBED_TOKEN',
      error: 'Invalid or expired embed token',
      requestId: (req as any).id
    });
  }
}
```

**3.5.3 Route Structure**: `src/llm-service/routes/rag.ts`

```typescript
import { Router } from 'express';
import { requireEmbedToken } from '../middleware/rag-stream-auth';

// Main router for authenticated routes (mounted under /v1/rag with Clerk auth)
const ragRouter = Router();

// Separate router for SSE endpoint (mounted between clerkMiddleware and /v1 requireAuth, like chat stream)
const ragStreamRouter = Router();

// SSE endpoint with custom token auth
ragStreamRouter.get('/:jobId', requireEmbedToken, async (req, res) => {
  const { jobId } = req.params;
  const userId = (req as any).userId;
  
  // Verify user owns the job
  const job = jobManager.get(jobId);
  if (!job) {
    return res.status(404).json({ success: false, error: 'Job not found' });
  }
  
  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  
  // Register client for updates
  job.sseClients.add(res);
  
  // Send initial status
  jobManager.broadcastStatus(job);
  
  // Heartbeat
  const heartbeat = setInterval(() => { res.write(': ping\n\n'); }, 15000);
  
  // Cleanup on disconnect
  req.on('close', () => {
    clearInterval(heartbeat);
    job.sseClients.delete(res);
    if (!res.writableEnded) res.end();
  });
});

export { ragRouter, ragStreamRouter };
export default ragRouter;
```

### 3.6 Server Registration

**File**: `src/llm-service/server.ts`

`clerkMiddleware()` already runs before any router, so just mirror the existing chat stream placement—mount the new SSE router alongside `/v1/chat/exec/stream`, then keep the authenticated `/v1` tree intact:

```typescript
import ragRouter, { ragStreamRouter } from './routes/rag';

app.use('/', healthRouter);
app.use('/v1/chat/exec/stream', chatStreamRouter);
app.use('/v1/rag/embed-events', ragStreamRouter); // custom stream token auth

app.use('/v1', requireAuth(), attachUserId);
app.use('/v1/chat', chatRouter);
app.use('/v1/ai', aiRouter);
app.use('/v1/rag', ragRouter);
```

## 4. Tool Integration

### 4.1 Contract: `src/llm-service/contracts/rag-tools.ts`
```typescript
import { z } from 'zod';

export const SEARCH_DOCUMENTS_TOOL = 'search_documents';

export const SearchDocumentsSchema = z.object({
  query: z.string().describe('The semantic search query to find relevant document chunks'),
});

export const SEARCH_DOCUMENTS_DESCRIPTION = 
  'Search through user-uploaded documents (PDFs) to find relevant information. ' +
  'Returns text chunks that semantically match the query. Use when the user asks about content from their uploaded files.';

export const SEARCH_DOCUMENTS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'The semantic search query to find relevant document chunks',
    },
  },
  required: ['query'],
  additionalProperties: false,
};
```

### 4.2 Update `src/llm-service/contracts/index.ts`
- Add export: `export * from './rag-tools';`

### 4.3 Update Registry: `src/llm-service/tool-registry.ts`
```typescript
import {
  // ... existing imports
  SEARCH_DOCUMENTS_TOOL,
  SEARCH_DOCUMENTS_DESCRIPTION,
  SEARCH_DOCUMENTS_JSON_SCHEMA,
} from './contracts';

export type RegisteredToolName =
  | typeof TOOL_NAME
  | typeof SNAPSHOT_TOOL_VIEW
  | typeof SNAPSHOT_TOOL_CANVAS
  | typeof SNAPSHOT_TOOL_SELECTION
  | typeof CREATE_FLOWCHART_TOOL
  | typeof SEARCH_DOCUMENTS_TOOL;  // Add this

// Add to TOOL_REGISTRY:
[SEARCH_DOCUMENTS_TOOL]: {
  name: SEARCH_DOCUMENTS_TOOL,
  description: SEARCH_DOCUMENTS_DESCRIPTION,
  requiresRoomContext: false,  // User-scoped, not room-scoped
  schema: SEARCH_DOCUMENTS_JSON_SCHEMA as Record<string, unknown>,
},
```

### 4.4 Update Context: `src/llm-service/services/function-tools.service.ts`
```typescript
export interface FunctionCallContext {
  roomId?: string;
  viewerUserId?: string;
  userId?: string;  // Add: Clerk user ID for RAG operations
}
```

### 4.5 Update Executor: `src/llm-service/services/function-tools.service.ts`
Add case in `executeFunctionCall`:
```typescript
case SEARCH_DOCUMENTS_TOOL: {
  if (!context.userId) {
    throw new ToolExecutionError('User context required for document search', 'USER_REQUIRED');
  }
  const params = SearchDocumentsSchema.parse(args ?? {});
  const result = await ragService.search(context.userId, params.query);
  
  const summary = result.chunks.length > 0
    ? `Found ${result.chunks.length} relevant chunks from uploaded documents`
    : 'No relevant content found in uploaded documents';
  
  return {
    result,
    blocks: [
      { type: 'input_text', text: summary },
      { type: 'input_text', text: JSON.stringify(result) },
    ],
  };
}
```

### 4.6 Thread userId Through Runner

**Update `src/llm-service/services/responses-runner.ts`**:

1. Add `userId` to `StreamOptions` interface:
```typescript
interface StreamOptions {
  // ... existing fields
  roomId?: string;
  viewerUserId?: string;
  userId?: string;  // Add this
  // ...
}
```

2. Pass `userId` when calling `runFunctionCall` (around line 166):
```typescript
const result = await runFunctionCall(call.name, parsedArgs ?? {}, {
  roomId: options.roomId,
  viewerUserId: options.viewerUserId,
  userId: options.userId,  // Add this
});
```

**Update `src/llm-service/routes/chat.ts`**:

Pass `userId` from context when calling `responsesRunner.stream()`:
```typescript
responsesRunner.stream({
  // ... existing options
  roomId: context.roomId,
  viewerUserId: context.viewerUserId,
  userId: context.userId,  // Add this line (context.userId comes from sessionManager)
  // ...
})
```

**Update `sessionManager.createStreamContext()`** to include userId (already available from `req.userId`).

## 5. Frontend Integration

### 5.1 Current State
- Logic exists in `src/frontend/canvas-chat/excalidraw-app/pdf/pdf-drop-handler.ts`
- Uses `buildIngestPayload()` which produces `{ title, source, kind, chunks }`
- **Problem**: Current fetch calls have NO authentication headers

### 5.2 Required Changes

**5.2.1 Add Authentication to RAG Fetch Calls**

`usePDFDropHandler` currently calls `fetch()` with no headers, so Clerk-authenticated users look anonymous. Pass `authShell?.getToken` into the hook (via `usePDFHandlers`) or read it inside the hook with `useAuthShell()`, then mirror the existing `/v1/chat/plan` flow: await the token, and if it exists set `Authorization: Bearer ${token}` alongside the usual `Content-Type` headers. If a response returns `401`, show a “Please sign in” toast and bail early.

**5.2.2 Update All RAG Endpoint Calls**

Replace every `fetch()` to `/api/rag/*` with `/v1/rag/*`, injecting the bearer token header described above:

| Line | Current | Update to |
|------|---------|-----------|
| ~253 | `fetch(\`${LLM_SERVICE_URL}/api/rag/ingest\`, ...)` | `fetch(\`${LLM_SERVICE_URL}/v1/rag/ingest\`, { headers: { ..., Authorization }})` |
| ~307 | `fetch(\`${LLM_SERVICE_URL}/api/rag/embed-missing\`, ...)` | `fetch(\`${LLM_SERVICE_URL}/v1/rag/embed-missing\`, { headers: { ..., Authorization }})` |
| ~476 | `fetch(\`${llmServiceUrl}/api/rag/embed-jobs/${jobId}\`, ...)` | `fetch(\`${llmServiceUrl}/v1/rag/embed-jobs/${jobId}\`, { headers: { ..., Authorization }})` |
| ~623 | `fetch(\`${llmServiceUrl}/api/rag/embed-jobs/${jobId}\`, ...)` | `fetch(\`${llmServiceUrl}/v1/rag/embed-jobs/${jobId}\`, { headers: { ..., Authorization }})` |
| ~652 | `fetch(\`${llmServiceUrl}/api/rag/embed-status/${jobId}\`)` | `fetch(\`${llmServiceUrl}/v1/rag/embed-status/${jobId}\`, { headers: { Authorization }})` |
| ~787 | `fetch(\`${LLM_SERVICE_URL}/api/rag/doc/${documentId}/status\`)` | `fetch(\`${LLM_SERVICE_URL}/v1/rag/doc/${documentId}/status\`, { headers: { Authorization }})` |
| ~816 | `fetch(\`${LLM_SERVICE_URL}/api/rag/embed-missing\`, ...)` | `fetch(\`${LLM_SERVICE_URL}/v1/rag/embed-missing\`, { headers: { ..., Authorization }})` |

**5.2.3 Update SSE EventSource**

EventSource can't send headers, so once `/embed-missing` returns `{ accessToken }`, append it as a query param (mirrors `/v1/chat/exec/stream`):
```typescript
const { jobId, accessToken } = await response.json();
const eventSource = new EventSource(
  `${llmServiceUrl}/v1/rag/embed-events/${jobId}?access_token=${accessToken}`
);
```

**5.2.4 Handle 401 Responses**

Add error handling for authentication failures:
```typescript
if (response.status === 401) {
  console.warn('RAG endpoint requires authentication - user may need to sign in');
  excalidrawAPI.setToast({
    message: 'Please sign in to enable PDF search indexing',
    duration: 4000
  });
  return;
}
```

### 5.3 Files to Update
- `src/frontend/canvas-chat/excalidraw-app/pdf/pdf-drop-handler.ts`
- Potentially `src/frontend/canvas-chat/excalidraw-app/hooks/usePDFHandlers.ts` (verify no RAG calls)

## 6. Testing
- **Integration Test**: `src/llm-service/tests/rag-integration.test.ts`
- **Flow**:
  1. Ingest Doc (check DB for chunks with correct field mapping).
  2. Start Job (check Job ID returned, or null if no-op).
  3. Poll Status (check progress).
  4. Search (check results include correct chunks, verify userId filtering).
  5. Cross-user test: Verify user A cannot search user B's documents.
  6. Auth test: Verify 401 returned without valid token.

## 7. Phase Checklist

### Phase 1 – app-api Foundations
- [ ] Add pgvector preview feature to schema generator.
- [ ] Add `RagDocument`/`RagChunk` models (with `userId` referencing `User`).
- [ ] Create migration that adds tables plus HNSW index.
- [ ] Apply migration locally + staging/prod via existing pipeline.
- [ ] Add smoke test or script to verify ingest/search round-trip.

### Phase 2 – Shared Prisma Client Package
- [ ] Create `packages/prisma-client` scaffold (see section below).
- [ ] Wire build scripts (`generate`, `build`, `prepublishOnly`) to use `src/app-api/prisma/schema.prisma`.
- [ ] Publish v0.1.0 to GitHub Packages; document auth token setup.
- [ ] Update `app-api` and `llm-service` to depend on the package, removing local Prisma deps.

### Phase 3 – Minimal llm-service Endpoints
- [ ] Add `RAG_EMBEDDING_MODEL`/`RAG_EMBEDDING_BATCH_SIZE` env vars + docs and raise `express.json` limit (or add `JSON_BODY_LIMIT` env).
- [ ] Create `services/prisma.service.ts` that imports `getPrismaClient`.
- [ ] Implement `rag.service.ts` with synchronous embedding + search helpers.
- [ ] Add `ensureUserRecord(clerkUserId)` helper so `RagDocument.userId` always references the `User` table.
- [ ] Add `/v1/rag/ingest`, `/v1/rag/embed-missing`, `/v1/rag/search` routes (auth via Clerk).
- [ ] Write integration test covering ingest → embed → search for a single user.

### Phase 4 – Job Persistence & Streaming
- [ ] Add `RagJob` model/migration (status, counters, timestamps, `userId`).
- [ ] Build background worker that reads pending jobs and batches embeddings.
- [ ] Add `/v1/rag/embed-status/:jobId`, `/v1/rag/embed-jobs/:jobId`, and `/v1/rag/embed-events/:jobId`.
- [ ] Implement `middleware/rag-stream-auth.ts` + SSE router (same placement as `/v1/chat/exec/stream`).
- [ ] Update `rag.service.ts` to enqueue jobs instead of embedding inline and ensure JobManager cleans up stale SSE clients.

### Phase 5 – Frontend Integration
- [ ] Pass `authShell?.getToken` into `usePDFDropHandler` and attach the `Authorization` header on each RAG call.
- [ ] Switch all `/api/rag/*` calls to `/v1/rag/*`.
- [ ] Handle 401s with “sign in” toast + early return.
- [ ] Consume `/doc/:id/status`, `/embed-status/:jobId`, and SSE progress (once backend exposes it).

### Phase 6 – Tooling & Planner
- [ ] Create `contracts/rag-tools.ts` with `SEARCH_DOCUMENTS_TOOL`.
- [ ] Export via `contracts/index.ts` and register in `tool-registry.ts`.
- [ ] Update `function-tools.service.ts` to accept `userId` in context + handle search execution.
- [ ] Thread `userId` through `responses-runner`, `routes/chat.ts`, and `sessionManager`.
- [ ] Update README/docs with new env vars + planner behavior.

## Appendix A: Field Mapping Reference

| Frontend (rag-utils.ts) | Backend (Prisma) | Notes |
|-------------------------|------------------|-------|
| `chunk_index` | `chunkIndex` | Map on ingest |
| `page` | `page` | Direct |
| `text` | `content` | Rename on ingest |
| `metadata` | `metadata` | Direct (JSON) |
| `source` | `source` | Direct |
| `kind` | `kind` | Direct |

## Appendix B: Response Format Reference

Response field naming follows existing patterns in the codebase:

| Endpoint | Response Fields | Notes |
|----------|-----------------|-------|
| `/ingest` | `document_id`, `is_new` | snake_case for frontend compat |
| `/embed-missing` | `success`, `jobId`, `total`, `batchSize`, `accessToken` | camelCase (matches chat stream pattern) |
| `/embed-status/:jobId` | `job.status`, `job.embedded`, `job.total`, `job.failed`, `job.lastError` | camelCase |
| `/doc/:id/status` | `title`, `chunks`, `embedded`, `embeddingPending`, `progress`, `isComplete` | camelCase |
| `/search` | `chunks[]`, `totalFound` | camelCase |

**Note**: The `/ingest` endpoint uses snake_case to match the existing frontend `buildIngestPayload()` function. Other endpoints use camelCase to match standard JS conventions.

## Shared Prisma Client Package

**Package Name**: `@embraceboard/prisma-client` (private, GitHub Packages)

**Workspace Location**: `packages/prisma-client/`

**Directory Layout**:
```
packages/prisma-client/
  package.json
  README.md
  tsconfig.json
  src/
    index.ts          # exports getPrismaClient + Prisma types
  dist/
    index.js
    index.d.ts
    .prisma/
      schema.prisma   # copied during build (source of truth lives in app-api)
      client/**       # generated by prisma generate
```

**package.json Highlights**:
```json
{
  "name": "@embraceboard/prisma-client",
  "version": "0.1.0",
  "private": false,
  "publishConfig": { "registry": "https://npm.pkg.github.com/" },
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "scripts": {
    "generate": "prisma generate --schema ../../src/app-api/prisma/schema.prisma --generator client --datasource-provider postgresql",
    "build": "rimraf dist && yarn generate && tsup src/index.ts --dts --format cjs",
    "prepublishOnly": "yarn build"
  },
  "dependencies": { "@prisma/client": "5.22.0" },
  "devDependencies": {
    "prisma": "5.22.0",
    "tsup": "^8.0.0",
    "typescript": "^5.4.5",
    "rimraf": "^5.0.5"
  }
}
```

**`src/index.ts`**:
```ts
import { PrismaClient } from '@prisma/client';

export type { Prisma } from '@prisma/client';

let prisma: PrismaClient | undefined;

export function getPrismaClient() {
  if (!prisma) {
    prisma = new PrismaClient();
  }
  return prisma;
}
```

**Publishing Flow**:
1. Run/verify migrations in `app-api`.
2. `yarn workspace prisma-client version patch` (or minor/major).
3. `yarn workspace prisma-client publish --access restricted`.
4. Update `app-api` and `llm-service` to the new version and run `yarn install`.
5. Commit lockfiles + changes.

**Consumer Setup**:
```ts
import { getPrismaClient } from '@embraceboard/prisma-client';

export const prisma = getPrismaClient();
```

Add to `.npmrc`/`.yarnrc.yml`:
```
@embraceboard:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

This keeps the schema authoritative in `app-api`, avoids drift, and guarantees every service uses the same generated client + types.
