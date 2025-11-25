# Snapshot Tools Implementation - Remaining Items

**Date:** 2025-01-27  
**Status:** Summary of pending items from review

## ✅ Completed Items

### P0 - Critical (All Fixed)
1. ✅ **Size limit inconsistency** - Fixed (removed hardcoded 150KB, using config with 150KB default)

### P1 - High Priority (Mostly Complete)
2. ✅ **Debug logging inconsistency** - Fixed (`input_image_url` → `input_image`)
3. ✅ **Unused `maxWidth`/`preferJpeg` parameters** - Removed from API and contracts
4. ⚠️ **Viewport resolution** - Research completed, implementation plan ready

---

## ⚠️ Remaining Items

### P1 - High Priority

#### 4. Viewport Resolution Behavior ⚠️ **PLANNED BUT NOT IMPLEMENTED**

**Status:** Research complete, implementation plan ready

**What's Done:**
- ✅ Research document created: `docs/viewport-high-res-implementation-research.md`
- ✅ Detailed implementation plan: `docs/viewport-high-res-implementation-plan.md`
- ✅ Estimated effort: 3-4 hours
- ✅ Backend infrastructure analysis complete

**What's Left:**
- ⚠️ **Implementation** - Follow the plan in `docs/viewport-high-res-implementation-plan.md`
- ⚠️ **Testing** - Verify both resolutions work end-to-end
- ⚠️ **Documentation** - Update API docs with resolution parameter

**Decision Needed:**
- Implement high-res support now? (3-4 hours)
- Or document current behavior as "by design"? (15 minutes)

**Recommendation:** Implement high-res support for API consistency

---

### P2 - Medium Priority (Nice to Have)

#### 5. Standardize Error Response Format 📝

**Location:**
- `src/llm-service/routes/internal/snapshots.ts` (wraps in `{ success: true, snapshot: {...} }`)
- `src/llm-service/routes/internal/list-elements.ts` (returns result directly)

**Current State:**
- Snapshot endpoint: `{ success: true, snapshot: {...}, requested: {...}, requestId, durationMs }`
- List-elements endpoint: Direct result object

**Options:**
1. **Standardize on wrapped format** (recommended for consistency)
   - Update `list-elements.ts` to wrap response
   - Pros: Consistent API, includes metadata (requestId, durationMs)
   - Cons: Breaking change for existing consumers

2. **Standardize on direct format**
   - Update `snapshots.ts` to return direct result
   - Pros: Simpler, matches some REST conventions
   - Cons: Lose metadata, inconsistent with current snapshot endpoint

3. **Document the difference**
   - Keep both formats, document why
   - Pros: No breaking changes
   - Cons: Inconsistent API

**Estimated Effort:** 30 minutes (if standardizing)

**Recommendation:** Standardize on wrapped format for consistency and metadata

---

#### 6. Add Missing Error Mapping 📝

**Location:** `src/llm-service/services/function-tools.service.ts`

**Current Code:**
```typescript
export function mapSnapshotError(error: unknown): Error {
  if (error instanceof RoomNotReadyError) {
    return new ToolExecutionError(error.message, 'ROOM_NOT_READY');
  }
  if (error instanceof SnapshotNotFoundError) {
    return new ToolExecutionError(error.message, 'NO_SNAPSHOT_AVAILABLE');
  }
  if (error instanceof SnapshotStaleError) {
    return new ToolExecutionError(error.message, 'SNAPSHOT_STALE');
  }
  // ❌ Missing: SnapshotTooLargeError
  return mapToolError(error);
}
```

**Required:**
```typescript
export function mapSnapshotError(error: unknown): Error {
  if (error instanceof RoomNotReadyError) {
    return new ToolExecutionError(error.message, 'ROOM_NOT_READY');
  }
  if (error instanceof SnapshotNotFoundError) {
    return new ToolExecutionError(error.message, 'NO_SNAPSHOT_AVAILABLE');
  }
  if (error instanceof SnapshotStaleError) {
    return new ToolExecutionError(error.message, 'SNAPSHOT_STALE');
  }
  if (error instanceof SnapshotTooLargeError) {
    return new ToolExecutionError(error.message, 'SNAPSHOT_TOO_LARGE');
  }
  return mapToolError(error);
}
```

**Impact:** Low - unlikely to occur (size checks happen during storage)

**Estimated Effort:** 5 minutes

**Recommendation:** Add for completeness

---

### P3 - Low Priority (Future)

#### 7. Consider API Consistency 🔮

**Scope:** Review all internal endpoints for consistent patterns

**Areas to Review:**
- Error response formats
- Request/response structures
- Authentication patterns
- Logging patterns
- Metrics patterns

**Estimated Effort:** 2-3 hours (full review)

**Recommendation:** Defer to future refactoring

---

#### 8. Add Runtime Validation 🔮

**Location:** `src/llm-service/services/function-tools.service.ts`

**Current:** Zod schemas provide validation, but could add explicit type assertions

**Example:**
```typescript
const resolution = params.resolution || 'low';
// Could add: const validatedResolution: 'low' | 'high' = resolution as 'low' | 'high';
```

**Impact:** Very low - Zod already validates

**Estimated Effort:** 15 minutes

**Recommendation:** Defer - current approach is fine

---

## Summary

### Must Do Before Production:
- ✅ All P0 items - **COMPLETED**
- ⚠️ P1 #4 (Viewport resolution) - **PLANNED, NEEDS DECISION**

### Should Do Soon:
- 📝 P2 #5 (Error response format) - **30 minutes**
- 📝 P2 #6 (Error mapping) - **5 minutes**

### Can Defer:
- 🔮 P3 items - **Future refactoring**

---

## Recommended Next Steps

### Option A: Complete All P1/P2 Items (Recommended)
1. **Implement viewport high-res support** (3-4 hours)
   - Follow plan in `docs/viewport-high-res-implementation-plan.md`
2. **Add missing error mapping** (5 minutes)
   - Quick win, improves completeness
3. **Standardize error response format** (30 minutes)
   - Improves API consistency
4. **Test everything** (1 hour)
   - End-to-end verification

**Total:** ~5 hours

### Option B: Minimal Changes (Quick Path)
1. **Document viewport resolution** (15 minutes)
   - Add comment explaining why it's always low-res
2. **Add missing error mapping** (5 minutes)
   - Quick completeness fix

**Total:** ~20 minutes

### Option C: Defer Everything
- Current implementation is functional
- All critical issues are fixed
- Remaining items are nice-to-haves

---

## Decision Matrix

| Item | Priority | Effort | Impact | Recommendation |
|------|----------|--------|--------|----------------|
| Viewport high-res | P1 | 3-4h | High (API consistency) | Implement |
| Error mapping | P2 | 5min | Low (completeness) | Quick fix |
| Error format | P2 | 30min | Medium (consistency) | Consider |
| API consistency | P3 | 2-3h | Low (future) | Defer |
| Runtime validation | P3 | 15min | Very Low | Defer |

---

## Files That Need Updates

### If Implementing Viewport High-Res:
- `src/frontend/canvas-chat/excalidraw-app/lib/chat/config.ts`
- `src/frontend/canvas-chat/excalidraw-app/hooks/useSnapshots.ts`
- `src/llm-service/types/schemas.ts`
- `src/llm-service/services/scene-mirror.service.ts`
- `src/llm-service/contracts/snapshot-tools.ts`
- `src/llm-service/services/function-tools.service.ts`
- `src/llm-service/routes/internal/snapshots.ts`
- `src/llm-service/tool-registry.ts`

### If Adding Error Mapping:
- `src/llm-service/services/function-tools.service.ts` (1 line change)

### If Standardizing Error Format:
- `src/llm-service/routes/internal/list-elements.ts` (wrap response)

---

## Current Status Summary

**Overall:** ✅ **Production Ready** (with minor improvements recommended)

**Critical Issues:** ✅ All fixed
**High Priority:** ⚠️ 1 item planned, needs decision
**Medium Priority:** 📝 2 items identified, low effort
**Low Priority:** 🔮 2 items identified, can defer

**Recommendation:** Implement viewport high-res support + add error mapping = ~4 hours total


