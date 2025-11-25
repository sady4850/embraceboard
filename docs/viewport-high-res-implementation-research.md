# High-Resolution Viewport Snapshot Implementation Research

**Date:** 2025-01-27  
**Status:** Research Complete - Implementation Plan Ready

## Current State Analysis

### What Works Today

1. **Backend Storage** ✅
   - `scene-mirror.service.ts` already supports storing high-res viewport snapshots
   - Uses same `applyUpdate('viewport', 'high', ...)` pattern as canvas/selection
   - `getSnapshot(roomId, 'viewport', 'high')` would work if data existed

2. **Backend API** ⚠️ Partially Ready
   - HTTP route accepts `resolution` parameter but forces it to 'low' for viewport
   - Function tools hardcode `'low'` resolution
   - Contracts don't allow `resolution` parameter for viewport tool

3. **Frontend Generation** ❌ Not Implemented
   - Only generates single viewport snapshot (low-res)
   - No `viewportHigh` field in payload
   - Uses configurable quality/dimensions but single resolution

### Current Viewport Snapshot Generation

**Frontend (`useSnapshots.ts`):**
```typescript
const captureViewportSnapshot = async (...) => {
  const maxDim = getMaxViewportDim(); // Default: 900px
  const baseScale = Math.min(1, maxDim / Math.max(viewportWidth, viewportHeight));
  const renderScale = baseScale * (appState.exportScale || 1);
  
  // Single snapshot generation
  const dataUrl = canvas.toDataURL('image/jpeg', getViewportQuality()); // Default: 0.8
  // Returns single viewport snapshot
}
```

**Configuration (`config.ts`):**
- `VITE_LLM_VIEWPORT_MAX_DIM` (default: 900px)
- `VITE_LLM_VIEWPORT_JPEG_QUALITY` (default: 0.8)
- `VITE_LLM_VIEWPORT_MAX_BYTES` (default: 900KB)

### Comparison: Canvas/Selection High-Res Pattern

**Note:** Canvas and selection high-res snapshots are **defined in schemas but NOT actually generated** by the frontend. The infrastructure exists but isn't used.

**Schema Support:**
- `fullCanvasHigh`, `fullCanvasHighHash`, `fullCanvasHighCapturedAt`
- `selectionHigh`, `selectionHighHash`, `selectionHighCapturedAt`
- Backend storage supports both resolutions

**Missing:** Frontend generation of high-res versions

## Implementation Requirements

### 1. Frontend Changes (`src/frontend/canvas-chat/excalidraw-app/hooks/useSnapshots.ts`)

**Current:**
```typescript
const viewportSnapshot = await captureViewportSnapshot(...);
snapshots.viewport = viewportSnapshot;
snapshots.viewportHash = viewportSnapshot.hash;
snapshots.viewportCapturedAt = viewportSnapshot.capturedAt;
```

**Required:**
```typescript
// Generate low-res viewport (existing)
const viewportSnapshot = await captureViewportSnapshot(elements, appState, files, 'low');
if (viewportSnapshot) {
  snapshots.viewport = viewportSnapshot;
  snapshots.viewportHash = viewportSnapshot.hash;
  snapshots.viewportCapturedAt = viewportSnapshot.capturedAt;
}

// Generate high-res viewport (new)
const viewportHighSnapshot = await captureViewportSnapshot(elements, appState, files, 'high');
if (viewportHighSnapshot) {
  snapshots.viewportHigh = viewportHighSnapshot.dataUrl;
  snapshots.viewportHighHash = viewportHighSnapshot.hash;
  snapshots.viewportHighCapturedAt = viewportHighSnapshot.capturedAt;
}
```

**Changes Needed:**
1. Modify `captureViewportSnapshot()` to accept optional `resolution: 'low' | 'high'` parameter
2. Add high-res configuration:
   - `VITE_LLM_VIEWPORT_HIGH_MAX_DIM` (default: 1600px or 2x low-res)
   - `VITE_LLM_VIEWPORT_HIGH_JPEG_QUALITY` (default: 0.9)
   - `VITE_LLM_VIEWPORT_HIGH_MAX_BYTES` (default: 2MB)
3. Generate both low and high-res snapshots when `needsSnapshot !== false`
4. Add `viewportHigh`, `viewportHighHash`, `viewportHighCapturedAt` to payload

**Estimated Effort:** Medium (2-3 hours)
- Modify capture function
- Add configuration
- Update payload structure
- Test both resolutions

### 2. Backend Schema Changes (`src/llm-service/types/schemas.ts`)

**Current:**
```typescript
viewport: snapshotPayloadSchema.optional(),
viewportHash: z.string().optional(),
viewportCapturedAt: z.string().optional(),
viewportHashStatus: SNAPSHOT_HASH_STATUS.optional(),
```

**Required:**
```typescript
viewport: snapshotPayloadSchema.optional(),
viewportHash: z.string().optional(),
viewportCapturedAt: z.string().optional(),
viewportHashStatus: SNAPSHOT_HASH_STATUS.optional(),
viewportHigh: z.string()
  .refine((v) => base64SizeUnder(v, MAX_SNAPSHOT_SIZE), {
    message: `Viewport high-res snapshot must be less than ${MAX_SNAPSHOT_SIZE} bytes`,
  })
  .optional(),
viewportHighHash: z.string().optional(),
viewportHighCapturedAt: z.string().optional(),
viewportHighHashStatus: SNAPSHOT_HASH_STATUS.optional(),
```

**Estimated Effort:** Low (15 minutes)

### 3. Backend Storage Changes (`src/llm-service/services/scene-mirror.service.ts`)

**Current:**
```typescript
applyUpdate('viewport', 'low', {
  dataUrl: payload.viewport?.dataUrl,
  hash: payload.viewport?.hash || payload.viewportHash,
  capturedAt: payload.viewport?.capturedAt || payload.viewportCapturedAt,
  hashStatus: payload.viewport?.hashStatus || payload.viewportHashStatus,
  width: payload.viewport?.width,
  height: payload.viewport?.height,
  bounds: payload.viewport?.bounds,
});
```

**Required:**
```typescript
// Low-res (existing)
applyUpdate('viewport', 'low', {
  dataUrl: payload.viewport?.dataUrl,
  hash: payload.viewport?.hash || payload.viewportHash,
  capturedAt: payload.viewport?.capturedAt || payload.viewportCapturedAt,
  hashStatus: payload.viewport?.hashStatus || payload.viewportHashStatus,
  width: payload.viewport?.width,
  height: payload.viewport?.height,
  bounds: payload.viewport?.bounds,
});

// High-res (new)
applyUpdate('viewport', 'high', {
  dataUrl: payload.viewportHigh,
  hash: payload.viewportHighHash,
  capturedAt: payload.viewportHighCapturedAt,
  hashStatus: payload.viewportHighHashStatus,
  width: payload.viewport?.width, // Same dimensions, higher resolution
  height: payload.viewport?.height,
  bounds: payload.viewport?.bounds,
});
```

**Estimated Effort:** Low (15 minutes) - Infrastructure already exists

### 4. Backend Contract Changes (`src/llm-service/contracts/snapshot-tools.ts`)

**Current:**
```typescript
export const GetViewSnapshotParamsSchema = z.object({}).strict();
```

**Required:**
```typescript
export const GetViewSnapshotParamsSchema = z.object({
  resolution: SnapshotResolutionSchema.default('low').optional(),
}).strict();
```

**Also update JSON schema:**
```typescript
export const GET_VIEW_SNAPSHOT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    resolution: {
      type: ['string', 'null'],
      enum: ['low', 'high', null],
      description: 'Default: low. Use high when text or fine details are unreadable.',
    },
  },
  required: [],
  additionalProperties: false,
} as const;
```

**Estimated Effort:** Low (15 minutes)

### 5. Backend Function Tools Changes (`src/llm-service/services/function-tools.service.ts`)

**Current:**
```typescript
case SNAPSHOT_TOOL_VIEW: {
  const roomId = ensureRoomId(context.roomId);
  GetViewSnapshotParamsSchema.parse(args ?? {});
  const snapshot = (() => {
    try {
      return sceneMirrorService.getSnapshot(roomId, 'viewport', 'low'); // ❌ Hardcoded
    } catch (error) {
      throw mapSnapshotError(error);
    }
  })();
  return {
    result: snapshot,
    blocks: makeSnapshotBlocks('get_view_snapshot', snapshot),
  };
}
```

**Required:**
```typescript
case SNAPSHOT_TOOL_VIEW: {
  const roomId = ensureRoomId(context.roomId);
  const params = GetViewSnapshotParamsSchema.parse(args ?? {});
  const resolution = params.resolution || 'low'; // ✅ Use parameter
  const snapshot = (() => {
    try {
      return sceneMirrorService.getSnapshot(roomId, 'viewport', resolution);
    } catch (error) {
      throw mapSnapshotError(error);
    }
  })();
  return {
    result: snapshot,
    blocks: makeSnapshotBlocks(`get_view_snapshot ${resolution}`, snapshot),
  };
}
```

**Estimated Effort:** Low (10 minutes)

### 6. Backend HTTP API Changes (`src/llm-service/routes/internal/snapshots.ts`)

**Current:**
```typescript
const effectiveResolution: 'low' | 'high' = snapshotType === 'viewport' ? 'low' : (resolution as 'low' | 'high');
```

**Required:**
```typescript
const effectiveResolution: 'low' | 'high' = resolution as 'low' | 'high' || 'low';
// Remove viewport-specific override
```

**Estimated Effort:** Low (5 minutes)

### 7. Tool Registry Description Update (`src/llm-service/tool-registry.ts`)

**Current:**
```typescript
[SNAPSHOT_TOOL_VIEW]: {
  name: SNAPSHOT_TOOL_VIEW,
  description:
    'Return the latest viewport JPEG that mirrors what the user currently sees. Use when the request references "this/that" without clear scope or when you need spatial context of the visible region; skip if the hash is unchanged.',
  requiresRoomContext: true,
  schema: GET_VIEW_SNAPSHOT_JSON_SCHEMA as Record<string, unknown>,
},
```

**Required:**
```typescript
[SNAPSHOT_TOOL_VIEW]: {
  name: SNAPSHOT_TOOL_VIEW,
  description:
    'Return the latest viewport JPEG that mirrors what the user currently sees. Use when the request references "this/that" without clear scope or when you need spatial context of the visible region. Default to low resolution; use high resolution when text or fine details are unreadable. Skip if the hash is unchanged.',
  requiresRoomContext: true,
  schema: GET_VIEW_SNAPSHOT_JSON_SCHEMA as Record<string, unknown>,
},
```

**Estimated Effort:** Low (5 minutes)

## Implementation Summary

### Total Estimated Effort: **3-4 hours**

### Files to Modify:

1. **Frontend:**
   - `src/frontend/canvas-chat/excalidraw-app/hooks/useSnapshots.ts` (main changes)
   - `src/frontend/canvas-chat/excalidraw-app/lib/chat/config.ts` (add high-res config)

2. **Backend:**
   - `src/llm-service/types/schemas.ts` (add viewportHigh fields)
   - `src/llm-service/services/scene-mirror.service.ts` (add high-res storage)
   - `src/llm-service/contracts/snapshot-tools.ts` (add resolution parameter)
   - `src/llm-service/services/function-tools.service.ts` (use resolution parameter)
   - `src/llm-service/routes/internal/snapshots.ts` (remove viewport override)
   - `src/llm-service/tool-registry.ts` (update description)

### Configuration Variables to Add:

**Frontend:**
- `VITE_LLM_VIEWPORT_HIGH_MAX_DIM` (default: 1600)
- `VITE_LLM_VIEWPORT_HIGH_JPEG_QUALITY` (default: 0.9)
- `VITE_LLM_VIEWPORT_HIGH_MAX_BYTES` (default: 2000000)

### Testing Requirements:

1. **Frontend:**
   - Verify both low and high-res viewport snapshots are generated
   - Verify payload includes both `viewport` and `viewportHigh` fields
   - Test size limits for both resolutions
   - Test hash generation for both

2. **Backend:**
   - Verify storage accepts and stores high-res viewport
   - Test `getSnapshot(roomId, 'viewport', 'high')` retrieval
   - Test function tool with `resolution: 'high'` parameter
   - Test HTTP API with `?resolution=high` parameter
   - Verify fallback to low-res when high-res unavailable

## Design Decisions

### Why Two Snapshots?

**Current Approach (Recommended):**
- Generate both low and high-res snapshots upfront
- Store both in backend
- Model chooses resolution at request time
- **Pros:** Faster response, consistent with canvas/selection pattern
- **Cons:** More storage/memory, more frontend work

**Alternative Approach (Not Recommended):**
- Generate only low-res upfront
- Generate high-res on-demand when requested
- **Pros:** Less storage, simpler frontend
- **Cons:** Slower response, inconsistent with design principle ("never render on demand")

### Resolution Defaults

**Low-Res Viewport:**
- Max dimension: 900px (current)
- JPEG quality: 0.8 (current)
- Max bytes: 900KB (current)

**High-Res Viewport:**
- Max dimension: 1600px (recommended - ~1.78x low-res)
- JPEG quality: 0.9 (recommended - higher quality)
- Max bytes: 2MB (recommended - ~2.2x low-res)

**Rationale:**
- High-res should be noticeably better but not excessive
- 1600px provides good detail without being too large
- 0.9 quality balances file size vs quality
- 2MB limit prevents token waste while allowing higher detail

## Risks & Considerations

1. **Storage Impact:**
   - Each room will store 2x viewport snapshots (low + high)
   - Estimate: ~900KB + ~2MB = ~2.9MB per room for viewport snapshots
   - With `SNAPSHOT_MAX_PER_ROOM_BYTES` = 10MB, this is acceptable

2. **Frontend Performance:**
   - Generating two snapshots will take ~2x time
   - Should be acceptable since snapshots are generated asynchronously
   - Consider generating high-res only when `needsSnapshot === true`

3. **Backward Compatibility:**
   - Old clients won't send `viewportHigh` - backend handles gracefully
   - Old function calls without `resolution` parameter default to 'low'
   - No breaking changes

4. **Token Usage:**
   - High-res snapshots will use more tokens when attached
   - Model should default to low-res unless explicitly needed
   - Tool description should emphasize starting with low-res

## Recommendation

**Implement high-res viewport support** because:

1. ✅ Backend infrastructure already exists (minimal changes needed)
2. ✅ Consistent with canvas/selection pattern (even if not fully implemented)
3. ✅ Provides flexibility for models to request higher detail when needed
4. ✅ Low risk - backward compatible, can be feature-flagged
5. ✅ Addresses the API inconsistency identified in review

**Implementation Priority:** Medium
- Not critical for MVP
- Improves API consistency
- Enhances model capabilities for reading fine details

## Next Steps

1. **Decision:** Approve implementation plan
2. **Frontend:** Implement dual-resolution viewport snapshot generation
3. **Backend:** Update schemas, storage, and API endpoints
4. **Testing:** Verify both resolutions work end-to-end
5. **Documentation:** Update API docs and tool descriptions

