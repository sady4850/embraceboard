# RAG Citations Implementation Plan

## Goal

Enable citations in chat responses when PDF content is used. Citations should appear as clickable `[1]`, `[2]` markers that link back to the source PDFs.

## Current State

✅ **Citation infrastructure exists:**
- `ChatCitation` interface with `index`, `documentId`, `chunkId`, `page`, `snippet`
- `ChatMessage.citations` array field
- `InlineRefs` component parses `〖R:1〗` markers and renders clickable buttons
- `MessageContentWithRefs` renders citations in messages

❌ **Missing:**
- Citations not extracted from `search_documents` tool results
- Citations not attached to assistant messages
- LLM not instructed to include citation markers

## Implementation Strategy

### Approach: Track Citations from Tool Results

When `search_documents` tool is called:
1. Extract chunk metadata from tool result
2. Convert chunks to `ChatCitation[]` format
3. Attach citations to the assistant message
4. Instruct LLM to include citation markers when referencing search results

## Implementation Steps

### Phase 1: Backend - Include Citation Metadata in Tool Results

**File: `src/llm-service/services/rag.service.ts`**

Update `search()` function to return chunk IDs:

```typescript
// Current return type includes documentId, documentTitle, content, page, similarity
// Add chunkId to the return type
export interface SearchResultChunk {
  chunkId: string;  // ADD THIS
  documentId: string;
  documentTitle: string;
  content: string;
  page: number | null;
  similarity: number;
}
```

Update the SQL query to include chunk ID:
```typescript
const results: any[] = await prismaClient.$queryRaw`
  SELECT
    c.id as "chunkId",  // ADD THIS
    c.id,
    c."documentId",
    c.content,
    c.page,
    d.title as "documentTitle",
    1 - (c.embedding <=> ${embeddingVector}::vector) as similarity
  FROM "RagChunk" c
  ...
`;
```

**File: `src/llm-service/services/function-tools.service.ts`**

Update `SEARCH_DOCUMENTS_TOOL` case to include citation metadata in result:

```typescript
case SEARCH_DOCUMENTS_TOOL: {
  const params = SearchDocumentsParamsSchema.parse(args ?? {});
  if (!context.userId) {
    throw new ToolExecutionError('userId required for document search', 'USER_REQUIRED');
  }
  const { chunks, totalFound } = await ragSearch(context.userId, params.query, params.limit ?? 5);
  
  // Convert chunks to citation format
  const citations = chunks.map((chunk, index) => ({
    index: index + 1,  // 1-based index for citations
    chunkId: chunk.chunkId,
    documentId: chunk.documentId,
    page: chunk.page ?? undefined,
    snippet: chunk.content.substring(0, 200), // First 200 chars as snippet
  }));
  
  return {
    result: { 
      chunks, 
      totalFound,
      citations,  // ADD THIS - frontend will extract
    },
    blocks: [
      { type: 'input_text', text: `search_documents returned ${totalFound} chunk(s)` },
      { type: 'input_text', text: JSON.stringify({ chunks, totalFound, citations }) },
    ],
  };
}
```

### Phase 2: Backend - Send Citations via SSE

**Option A: Include in `toolCallResult` event (Recommended)**

The `toolCallResult` event already includes the full result. We just need to ensure citations are in the result object (done in Phase 1).

**Option B: Add dedicated `citations` SSE event**

If we want to send citations separately, add to `src/llm-service/types/sse.ts`:

```typescript
type CitationsData = {
  citations: Array<{
    index: number;
    chunkId: string;
    documentId: string;
    page?: number;
    snippet?: string;
  }>;
};

export type SSEEvent =
  | { event: 'citations'; data: CitationsData }
  | ...existing events;
```

**Recommendation:** Use Option A (include in `toolCallResult`) since it's simpler and citations are directly tied to the tool call.

### Phase 3: Frontend - Extract Citations from Tool Results

**File: `src/frontend/canvas-chat/excalidraw-app/hooks/useChatStream.ts`**

Update `toolCallResult` event handler to extract citations:

```typescript
eventSource.addEventListener('toolCallResult', (event) => {
  if (streamClosedRef.current) return;
  try {
    const data = JSON.parse((event as MessageEvent).data);
    const now = Date.now();
    
    // Extract citations if this is a search_documents tool call
    let citations: ChatCitation[] | undefined;
    if (data.toolName === 'search_documents' && data.result?.citations) {
      citations = data.result.citations.map((c: any) => ({
        index: c.index,
        chunkId: c.chunkId,
        documentId: c.documentId,
        page: c.page,
        snippet: c.snippet,
      }));
    }
    
    // ... existing tool run tracking code ...
    
    // Attach citations to assistant message
    if (citations && citations.length > 0) {
      const targetId = assistantMessageId || activeAssistantMessageIdRef.current;
      if (targetId) {
        onMessagesUpdate(prev =>
          prev.map(msg =>
            msg.id === targetId
              ? {
                  ...msg,
                  citations: [...(msg.citations || []), ...citations!],
                }
              : msg
          )
        );
      }
    }
    
    syncToolRunsToAssistantMessage();
  } catch (err) {
    if (isDev()) console.warn('Failed to parse toolCallResult:', err);
  }
});
```

**Note:** We need to deduplicate citations if `search_documents` is called multiple times. Use a Set or Map keyed by `chunkId`.

### Phase 4: Backend - Update LLM Instructions

**File: `src/llm-service/routes/chat.ts`**

Add citation instruction to `DEFAULT_STREAM_INSTRUCTIONS`:

```typescript
const DEFAULT_STREAM_INSTRUCTIONS =
  [
    'You are the EmbraceBoard canvas assistant. Respond concisely and reference the live canvas when possible.',
    'Always use available tools to inspect the current canvas before answering questions about counts, elements, or the live board state; do not rely on prior messages for canvas facts.',
    'Snapshot tools: prefer low resolution first; if details are unreadable, request high once. If hashStatus is "unchanged", mention that you are reusing the previous image and avoid reattaching the payload.',
    'CRITICAL: When a tool returns success=true or "TASK COMPLETE", STOP calling that tool. Do NOT retry successful tool calls. Each tool should be called at most once per user request unless explicitly needed for verification.',
    'When using search_documents tool results, include citation markers in your response using full-width brackets: 〖R:1〗 for the first result, 〖R:2〗 for the second, etc. Place citations immediately after the information you\'re referencing from the documents.',
  ].join(' ');
```

### Phase 5: Frontend - Citation Deduplication

**File: `src/frontend/canvas-chat/excalidraw-app/hooks/useChatStream.ts`**

Add citation deduplication logic:

```typescript
// Track citations by chunkId to avoid duplicates
const citationsRef = useRef<Map<string, ChatCitation>>(new Map());

// In toolCallResult handler:
if (citations && citations.length > 0) {
  citations.forEach(citation => {
    citationsRef.current.set(citation.chunkId, citation);
  });
  
  // Convert map to array, sorted by index
  const allCitations = Array.from(citationsRef.current.values())
    .sort((a, b) => a.index - b.index);
  
  const targetId = assistantMessageId || activeAssistantMessageIdRef.current;
  if (targetId) {
    onMessagesUpdate(prev =>
      prev.map(msg =>
        msg.id === targetId
          ? { ...msg, citations: allCitations }
          : msg
      )
    );
  }
}

// Reset citations when starting new message
const sendStreamingMessage = useCallback(async (userMessage: ChatMessage) => {
  citationsRef.current.clear();
  // ... rest of function
});
```

### Phase 6: Testing & Edge Cases

1. **Multiple tool calls**: Ensure citations accumulate correctly
2. **Citation numbering**: Ensure indices match what LLM outputs (1-based)
3. **Missing citations**: Handle case where LLM references citations but tool wasn't called
4. **Citation click handler**: Verify `onCitationClick` works with new citation format

## File Changes Summary

### Backend
1. `src/llm-service/services/rag.service.ts` - Add `chunkId` to search results
2. `src/llm-service/services/function-tools.service.ts` - Include citations in tool result
3. `src/llm-service/routes/chat.ts` - Add citation instruction

### Frontend
1. `src/frontend/canvas-chat/excalidraw-app/hooks/useChatStream.ts` - Extract citations from tool results
2. `src/frontend/canvas-chat/excalidraw-app/lib/chat/types.ts` - Verify `ChatCitation` interface matches

## Alternative Approach: Automatic Citation Injection

Instead of relying on LLM to include markers, we could:
1. Track which chunks were provided to LLM
2. Use semantic similarity to detect which chunks are referenced in the response
3. Automatically inject citation markers

**Pros:** More reliable, doesn't depend on LLM following instructions
**Cons:** More complex, may inject incorrect citations

**Recommendation:** Start with LLM instruction approach (simpler), add automatic injection later if needed.

## Future Enhancements

1. **Citation preview**: Show chunk content in tooltip/popover on hover
2. **Citation navigation**: Jump to PDF page when citation clicked
3. **Citation analytics**: Track which documents are most cited
4. **Multi-document citations**: Support citations spanning multiple documents
5. **Citation confidence**: Show similarity score in citation tooltip





