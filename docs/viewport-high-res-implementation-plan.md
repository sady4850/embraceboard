# High-Resolution Viewport Snapshot Implementation Plan

**Date:** 2025-01-27  
**Status:** Planning  
**Estimated Effort:** 3-4 hours  
**Priority:** Medium

## Overview

This plan implements high-resolution viewport snapshot support to match the API design of canvas and selection snapshots. Currently, viewport snapshots are hardcoded to low resolution, creating an inconsistent API.

## Goals

1. ✅ Enable `get_view_snapshot` tool to accept `resolution: 'low' | 'high'` parameter
2. ✅ Generate both low and high-res viewport snapshots in frontend
3. ✅ Store both resolutions in backend
4. ✅ Maintain backward compatibility
5. ✅ Keep API consistent with canvas/selection snapshot tools

## Implementation Steps

### Phase 1: Frontend Configuration (15 minutes)

**File:** `src/frontend/canvas-chat/excalidraw-app/lib/chat/config.ts`

**Changes:**
```typescript
// Add after existing viewport configuration functions

export const getViewportHighMaxDim = (): number =>
  Number(import.meta.env.VITE_LLM_VIEWPORT_HIGH_MAX_DIM ?? 1600);

export const getViewportHighQuality = (): number =>
  Number(import.meta.env.VITE_LLM_VIEWPORT_HIGH_JPEG_QUALITY ?? 0.9);

export const getViewportHighMaxBytes = (): number =>
  Number(import.meta.env.VITE_LLM_VIEWPORT_HIGH_MAX_BYTES ?? 2000000);
```

**Environment Variables:**
- `VITE_LLM_VIEWPORT_HIGH_MAX_DIM` (default: 1600px)
- `VITE_LLM_VIEWPORT_HIGH_JPEG_QUALITY` (default: 0.9)
- `VITE_LLM_VIEWPORT_HIGH_MAX_BYTES` (default: 2000000 = 2MB)

**Testing:**
- Verify defaults are correct
- Test environment variable overrides

---

### Phase 2: Frontend Snapshot Generation (1.5-2 hours)

**File:** `src/frontend/canvas-chat/excalidraw-app/hooks/useSnapshots.ts`

#### Step 2.1: Modify `captureViewportSnapshot` Function

**Current Signature:**
```typescript
const captureViewportSnapshot = async (
  elements: readonly NonDeletedExcalidrawElement[],
  appState: ReturnType<ExcalidrawImperativeAPI['getAppState']>,
  files: ReturnType<ExcalidrawImperativeAPI['getFiles']>
): Promise<SnapshotsResult['viewport'] | null>
```

**New Signature:**
```typescript
const captureViewportSnapshot = async (
  elements: readonly NonDeletedExcalidrawElement[],
  appState: ReturnType<ExcalidrawImperativeAPI['getAppState']>,
  files: ReturnType<ExcalidrawImperativeAPI['getFiles']>,
  resolution: 'low' | 'high' = 'low'
): Promise<SnapshotsResult['viewport'] | null>
```

**Changes Required:**

1. **Add resolution-based configuration selection:**
```typescript
const captureViewportSnapshot = async (
  elements: readonly NonDeletedExcalidrawElement[],
  appState: ReturnType<ExcalidrawImperativeAPI['getAppState']>,
  files: ReturnType<ExcalidrawImperativeAPI['getFiles']>,
  resolution: 'low' | 'high' = 'low'
): Promise<SnapshotsResult['viewport'] | null> {
  const viewportWidth = appState.width;
  const viewportHeight = appState.height;

  if (!viewportWidth || !viewportHeight) return null;

  // Select configuration based on resolution
  const maxDim = resolution === 'high' 
    ? getViewportHighMaxDim() 
    : getMaxViewportDim();
  const quality = resolution === 'high'
    ? getViewportHighQuality()
    : getViewportQuality();
  const maxBytes = resolution === 'high'
    ? getViewportHighMaxBytes()
    : getMaxViewportBytes();

  // ... rest of function remains the same but uses selected config
  const baseScale = Math.min(1, maxDim / Math.max(viewportWidth, viewportHeight));
  const renderScale = baseScale * (appState.exportScale || 1);
  
  // ... canvas creation and rendering ...
  
  const dataUrl = canvas.toDataURL('image/jpeg', quality); // Use selected quality
  const byteSize = estimateDataUrlBytes(dataUrl);
  
  if (byteSize > maxBytes) { // Use selected maxBytes
    if (isDev()) {
      console.warn(
        `Viewport snapshot (${resolution}) skipped: ${(byteSize / 1000).toFixed(1)}KB exceeds ${(maxBytes / 1000).toFixed(1)}KB limit`
      );
    }
    return null;
  }

  // ... rest remains the same
}
```

2. **Update function calls to specify resolution:**
   - Keep existing calls with default 'low' for backward compatibility
   - Add explicit 'low' and 'high' calls in `generateSnapshots`

#### Step 2.2: Update `generateSnapshots` Function

**Current Code:**
```typescript
// Generate viewport snapshot (captures current visible area)
if (needsSnapshot !== false && elements.length > 0) {
  try {
    const viewportSnapshot = await captureViewportSnapshot(elements, refreshedAppState, excalidrawAPI.getFiles());
    if (viewportSnapshot) {
      snapshots.viewport = viewportSnapshot;
      snapshots.viewportHash = viewportSnapshot.hash;
      snapshots.viewportCapturedAt = viewportSnapshot.capturedAt;
    }
  } catch (viewportError) {
    if (isDev()) console.warn('Failed to generate viewport snapshot:', viewportError);
  }
}
```

**New Code:**
```typescript
// Generate viewport snapshots (low and high resolution)
if (needsSnapshot !== false && elements.length > 0) {
  try {
    // Generate low-res viewport snapshot
    const viewportSnapshot = await captureViewportSnapshot(
      elements, 
      refreshedAppState, 
      excalidrawAPI.getFiles(),
      'low'
    );
    if (viewportSnapshot) {
      snapshots.viewport = viewportSnapshot;
      snapshots.viewportHash = viewportSnapshot.hash;
      snapshots.viewportCapturedAt = viewportSnapshot.capturedAt;
    }

    // Generate high-res viewport snapshot
    const viewportHighSnapshot = await captureViewportSnapshot(
      elements,
      refreshedAppState,
      excalidrawAPI.getFiles(),
      'high'
    );
    if (viewportHighSnapshot) {
      snapshots.viewportHigh = viewportHighSnapshot.dataUrl;
      snapshots.viewportHighHash = viewportHighSnapshot.hash;
      snapshots.viewportHighCapturedAt = viewportHighSnapshot.capturedAt;
    }
  } catch (viewportError) {
    if (isDev()) console.warn('Failed to generate viewport snapshot:', viewportError);
  }
}
```

**Note:** The high-res snapshot payload structure differs slightly:
- Low-res: `snapshots.viewport` (object with dataUrl, hash, etc.)
- High-res: `snapshots.viewportHigh` (string dataUrl), `snapshots.viewportHighHash` (string), `snapshots.viewportHighCapturedAt` (string)

This matches the pattern used for `fullCanvasHigh` and `selectionHigh`.

#### Step 2.3: Update Type Definitions

**File:** `src/frontend/canvas-chat/excalidraw-app/hooks/useSnapshots.ts` (or wherever `SnapshotsResult` is defined)

**Add to `SnapshotsResult` interface:**
```typescript
export interface SnapshotsResult {
  // ... existing fields ...
  viewport?: {
    dataUrl: string;
    hash?: string;
    capturedAt: string;
    width: number;
    height: number;
    bounds: SnapshotBounds;
  };
  viewportHash?: string;
  viewportCapturedAt?: string;
  viewportHashStatus?: 'new' | 'unchanged' | 'skipped';
  // New high-res fields
  viewportHigh?: string;
  viewportHighHash?: string;
  viewportHighCapturedAt?: string;
  viewportHighHashStatus?: 'new' | 'unchanged' | 'skipped';
}
```

**Testing:**
- Verify both snapshots are generated
- Verify payload structure matches schema
- Test with different viewport sizes
- Test size limit enforcement for both resolutions
- Verify hash generation works correctly

---

### Phase 3: Backend Schema Updates (30 minutes)

#### Step 3.1: Update Request Schema

**File:** `src/llm-service/types/schemas.ts`

**Current Code (around line 151):**
```typescript
viewport: snapshotPayloadSchema.optional(),
viewportHash: z.string().optional(),
viewportCapturedAt: z.string().optional(),
viewportHashStatus: SNAPSHOT_HASH_STATUS.optional(),
```

**New Code:**
```typescript
viewport: snapshotPayloadSchema.optional(),
viewportHash: z.string().optional(),
viewportCapturedAt: z.string().optional(),
viewportHashStatus: SNAPSHOT_HASH_STATUS.optional(),
viewportHigh: z
  .string()
  .refine((v) => base64SizeUnder(v, MAX_SNAPSHOT_SIZE), {
    message: `Viewport high-res snapshot must be less than ${MAX_SNAPSHOT_SIZE} bytes`,
  })
  .optional(),
viewportHighHash: z.string().optional(),
viewportHighCapturedAt: z.string().optional(),
viewportHighHashStatus: SNAPSHOT_HASH_STATUS.optional(),
```

**Testing:**
- Verify schema validation accepts new fields
- Verify size validation works for high-res snapshots
- Test with missing fields (backward compatibility)

---

### Phase 4: Backend Storage Updates (15 minutes)

**File:** `src/llm-service/services/scene-mirror.service.ts`

#### Step 4.1: Update `updateSnapshots` Method

**Current Code (around line 445):**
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

**New Code:**
```typescript
// Low-res viewport (existing)
applyUpdate('viewport', 'low', {
  dataUrl: payload.viewport?.dataUrl,
  hash: payload.viewport?.hash || payload.viewportHash,
  capturedAt: payload.viewport?.capturedAt || payload.viewportCapturedAt,
  hashStatus: payload.viewport?.hashStatus || payload.viewportHashStatus,
  width: payload.viewport?.width,
  height: payload.viewport?.height,
  bounds: payload.viewport?.bounds,
});

// High-res viewport (new)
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

**Testing:**
- Verify both resolutions are stored correctly
- Verify retrieval works for both resolutions
- Test with missing high-res data (backward compatibility)
- Verify storage size limits are respected

---

### Phase 5: Backend Contract Updates (20 minutes)

**File:** `src/llm-service/contracts/snapshot-tools.ts`

#### Step 5.1: Update `GetViewSnapshotParamsSchema`

**Current Code (around line 50):**
```typescript
export const GetViewSnapshotParamsSchema = z.object({}).strict();
export type GetViewSnapshotParams = z.infer<typeof GetViewSnapshotParamsSchema>;
```

**New Code:**
```typescript
export const GetViewSnapshotParamsSchema = z.object({
  resolution: SnapshotResolutionSchema.default('low').optional(),
}).strict();
export type GetViewSnapshotParams = z.infer<typeof GetViewSnapshotParamsSchema>;
```

#### Step 5.2: Update JSON Schema

**Current Code (around line 70):**
```typescript
export const GET_VIEW_SNAPSHOT_JSON_SCHEMA = {
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
} as const;
```

**New Code:**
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

**Testing:**
- Verify schema validation works
- Test with missing parameter (defaults to 'low')
- Test with 'low' and 'high' values
- Verify invalid values are rejected

---

### Phase 6: Backend Function Tools Updates (15 minutes)

**File:** `src/llm-service/services/function-tools.service.ts`

#### Step 6.1: Update `SNAPSHOT_TOOL_VIEW` Case

**Current Code (around line 153):**
```typescript
case SNAPSHOT_TOOL_VIEW: {
  const roomId = ensureRoomId(context.roomId);
  GetViewSnapshotParamsSchema.parse(args ?? {});
  const snapshot = (() => {
    try {
      return sceneMirrorService.getSnapshot(roomId, 'viewport', 'low');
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

**New Code:**
```typescript
case SNAPSHOT_TOOL_VIEW: {
  const roomId = ensureRoomId(context.roomId);
  const params = GetViewSnapshotParamsSchema.parse(args ?? {});
  const resolution = params.resolution || 'low';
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

**Testing:**
- Verify function tool accepts resolution parameter
- Test with 'low' resolution (default)
- Test with 'high' resolution
- Verify error handling when high-res unavailable (should fallback or error appropriately)
- Test tool result blocks include correct resolution in text

---

### Phase 7: Backend HTTP API Updates (10 minutes)

**File:** `src/llm-service/routes/internal/snapshots.ts`

#### Step 7.1: Remove Viewport-Specific Override

**Current Code (around line 49):**
```typescript
const effectiveResolution: 'low' | 'high' = snapshotType === 'viewport' ? 'low' : (resolution as 'low' | 'high');
```

**New Code:**
```typescript
const effectiveResolution: 'low' | 'high' = (resolution as 'low' | 'high') || 'low';
```

**Note:** This removes the viewport-specific override, allowing viewport to use the resolution parameter like canvas and selection.

**Testing:**
- Verify HTTP API accepts `?resolution=high` for viewport
- Test with `?resolution=low` (default)
- Test with missing resolution parameter (defaults to 'low')
- Verify error handling when high-res unavailable

---

### Phase 8: Tool Registry Updates (10 minutes)

**File:** `src/llm-service/tool-registry.ts`

#### Step 8.1: Update Tool Description

**Current Code (around line 33):**
```typescript
[SNAPSHOT_TOOL_VIEW]: {
  name: SNAPSHOT_TOOL_VIEW,
  description:
    'Return the latest viewport JPEG that mirrors what the user currently sees. Use when the request references "this/that" without clear scope or when you need spatial context of the visible region; skip if the hash is unchanged.',
  requiresRoomContext: true,
  schema: GET_VIEW_SNAPSHOT_JSON_SCHEMA as Record<string, unknown>,
},
```

**New Code:**
```typescript
[SNAPSHOT_TOOL_VIEW]: {
  name: SNAPSHOT_TOOL_VIEW,
  description:
    'Return the latest viewport JPEG that mirrors what the user currently sees. Use when the request references "this/that" without clear scope or when you need spatial context of the visible region. Default to low resolution; use high resolution when text or fine details are unreadable. Skip if the hash is unchanged.',
  requiresRoomContext: true,
  schema: GET_VIEW_SNAPSHOT_JSON_SCHEMA as Record<string, unknown>,
},
```

**Testing:**
- Verify tool description is updated
- Verify schema is correctly referenced

---

## Testing Plan

### Unit Tests

1. **Frontend:**
   - Test `captureViewportSnapshot` with 'low' resolution
   - Test `captureViewportSnapshot` with 'high' resolution
   - Test configuration selection based on resolution
   - Test size limit enforcement for both resolutions
   - Test hash generation for both resolutions

2. **Backend:**
   - Test schema validation with new fields
   - Test storage of both resolutions
   - Test retrieval of both resolutions
   - Test fallback behavior when high-res unavailable
   - Test function tool parameter parsing

### Integration Tests

1. **End-to-End Flow:**
   - Frontend generates both snapshots → Backend stores both → Function tool retrieves requested resolution
   - Test with `resolution: 'low'` parameter
   - Test with `resolution: 'high'` parameter
   - Test with missing parameter (defaults to 'low')

2. **Backward Compatibility:**
   - Old frontend (no high-res) → Backend handles gracefully
   - Old function calls (no resolution param) → Defaults to 'low'
   - Missing high-res data → Appropriate error or fallback

3. **HTTP API:**
   - `GET /internal/bot/:roomId/snapshots/viewport?resolution=low`
   - `GET /internal/bot/:roomId/snapshots/viewport?resolution=high`
   - `GET /internal/bot/:roomId/snapshots/viewport` (defaults to low)

### Manual Testing

1. **Frontend:**
   - Open canvas with text elements
   - Trigger snapshot generation
   - Verify both snapshots are generated in network payload
   - Check browser console for any warnings

2. **Backend:**
   - Call function tool with `resolution: 'high'`
   - Verify high-res snapshot is returned
   - Verify image quality is noticeably better
   - Check storage metrics/logs

3. **Model Behavior:**
   - Ask model to describe viewport (should use low-res by default)
   - Ask model to read small text (should request high-res)
   - Verify model can see fine details with high-res

---

## Rollout Strategy

### Phase 1: Development
- Implement all changes in feature branch
- Run full test suite
- Manual testing with various canvas sizes

### Phase 2: Staging
- Deploy to staging environment
- Test with real canvas data
- Monitor storage usage
- Verify performance impact

### Phase 3: Production
- Deploy with feature flag (optional)
- Monitor error rates
- Monitor storage usage
- Monitor token usage (high-res uses more tokens)

### Rollback Plan
- Changes are backward compatible
- Old clients continue to work
- Can disable high-res generation via config if needed
- No database migrations required

---

## Configuration Summary

### Frontend Environment Variables

```bash
# Low-res viewport (existing)
VITE_LLM_VIEWPORT_MAX_DIM=900          # Max dimension in pixels
VITE_LLM_VIEWPORT_JPEG_QUALITY=0.8     # JPEG quality (0-1)
VITE_LLM_VIEWPORT_MAX_BYTES=900000     # Max size in bytes (900KB)

# High-res viewport (new)
VITE_LLM_VIEWPORT_HIGH_MAX_DIM=1600    # Max dimension in pixels
VITE_LLM_VIEWPORT_HIGH_JPEG_QUALITY=0.9 # JPEG quality (0-1)
VITE_LLM_VIEWPORT_HIGH_MAX_BYTES=2000000 # Max size in bytes (2MB)
```

### Backend Environment Variables

No new backend environment variables required. Uses existing:
- `SNAPSHOT_MAX_SIZE_BYTES` (default: 150KB) - applies to all snapshots
- `SNAPSHOT_MAX_PER_ROOM_BYTES` (default: 10MB) - total storage per room

---

## Risk Assessment

### Low Risk ✅
- **Backward Compatibility:** Old clients continue to work
- **No Breaking Changes:** API remains compatible
- **Gradual Rollout:** Can be feature-flagged if needed

### Medium Risk ⚠️
- **Storage Impact:** ~2.9MB per room for viewport snapshots (low + high)
  - Mitigation: Monitor storage usage, adjust limits if needed
- **Frontend Performance:** Generating two snapshots takes ~2x time
  - Mitigation: Snapshots generated asynchronously, acceptable delay
- **Token Usage:** High-res snapshots use more tokens
  - Mitigation: Model defaults to low-res, only uses high when needed

### Mitigation Strategies
1. Monitor storage usage after deployment
2. Monitor snapshot generation performance
3. Monitor token usage patterns
4. Consider generating high-res only when explicitly requested (future optimization)

---

## Success Criteria

1. ✅ Function tool accepts `resolution: 'high'` parameter
2. ✅ High-res viewport snapshots are generated and stored
3. ✅ High-res snapshots are retrievable via function tool and HTTP API
4. ✅ Backward compatibility maintained
5. ✅ API consistency achieved (viewport matches canvas/selection pattern)
6. ✅ No performance regressions
7. ✅ Storage usage within acceptable limits

---

## Future Enhancements

1. **On-Demand Generation:** Generate high-res only when requested (reduce storage)
2. **Adaptive Quality:** Adjust quality based on content complexity
3. **Progressive Enhancement:** Generate high-res only for specific use cases
4. **Caching Strategy:** Cache high-res snapshots with longer TTL

---

## References

- Research Document: `docs/viewport-high-res-implementation-research.md`
- Review Document: `docs/snapshot-tools-implementation-review.md`
- Original Plan: `docs/mcp-canvas-snapshots-plan.md`

---

## Implementation Checklist

### Frontend
- [ ] Add high-res configuration functions
- [ ] Modify `captureViewportSnapshot` to accept resolution parameter
- [ ] Update `generateSnapshots` to generate both resolutions
- [ ] Update type definitions
- [ ] Test snapshot generation
- [ ] Test payload structure

### Backend
- [ ] Update request schema with `viewportHigh` fields
- [ ] Update storage to handle high-res viewport
- [ ] Update contracts to allow resolution parameter
- [ ] Update function tools to use resolution parameter
- [ ] Update HTTP API to remove viewport override
- [ ] Update tool registry description
- [ ] Test all endpoints

### Testing
- [ ] Unit tests for frontend changes
- [ ] Unit tests for backend changes
- [ ] Integration tests for end-to-end flow
- [ ] Backward compatibility tests
- [ ] Manual testing with real data

### Documentation
- [ ] Update API documentation
- [ ] Update environment variable documentation
- [ ] Update tool descriptions
- [ ] Add changelog entry

---

**Next Steps:**
1. Review and approve this plan
2. Create feature branch
3. Implement changes phase by phase
4. Test thoroughly
5. Deploy to staging
6. Monitor and validate
7. Deploy to production


