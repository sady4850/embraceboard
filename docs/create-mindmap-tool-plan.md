# Create Mindmap Tool Plan

## Goal
Implement a `create_mindmap` tool for the LLM service, allowing users to generate mindmaps on the canvas using Mermaid mindmap syntax. This should follow the pattern of the existing `create_flowchart` tool and share common code where possible.

## 1. Contracts & API
Create `src/llm-service/contracts/create-mindmap.ts`:
- Tool name: `create_mindmap`
- Tool version constant (mirror `CREATE_FLOWCHART_TOOL_VERSION`)
- Params schema: `{ mermaid: string }` with JSON schema (pattern must require `mindmap` on first line)
- Response schema + error codes (mirror flowchart: PARSE_ERROR, LAYOUT_ERROR, BUILD_ERROR, BROADCAST_ERROR, BOT_NOT_CONNECTED, ROOM_NOT_READY, INVALID_PARAMS, INTERNAL_ERROR)
- Description string should include “call this EXACTLY ONCE”, success-stops guidance, and brief syntax rules
- Export from `src/llm-service/contracts/index.ts`
- Update `RegisteredToolName` union and registry typing in `src/llm-service/tool-registry.ts` (schema + description)

## 2. Parsing (Mermaid Mindmap)
Create `src/llm-service/services/mermaid-mindmap-parser.service.ts`:
- Parse indentation-based Mermaid mindmap syntax.
- Output a tree structure:
  ```typescript
  interface MindmapNode {
    id: string;
    label: string;
    icon?: string;
    children: MindmapNode[];
    level: number;
  }
  ```
- Handle core Mermaid mindmap syntax: first non-comment line must be `mindmap`; children denoted by `*`, `**`, `-`, or indentation (treat tabs as 2 spaces); optional `::icon(...)` segments; ignore classes/styles for v1.
- Validation: at least one node; no orphan levels (e.g., cannot jump from level 1 to 3); trim empty lines/comments; provide clear ParseError messages.
- Keep labels non-empty after trimming markers; disallow empty nodes; normalize whitespace inside labels.
- Root rules: require exactly one root line immediately under `mindmap`; reject multiple roots.
- Icon handling: parse and carry `icon` as raw string (no rendering logic here); keep label text without icon segment.

## 3. Layout Strategy
Create `src/llm-service/services/mindmap-layout.service.ts`:
- Implement a standard mindmap layout (likely horizontal or radial).
- **Horizontal Tree Layout (single-sided for v1)**:
  - Root centered at viewport (or 0,0 fallback).
  - Children spread vertically to the right; respect padding between siblings.
  - Compute subtree heights to prevent overlap; add bounding-box padding (e.g., 50px).
  - Capture bounding box; translate to viewport center like flowchart layout.
  - Leave a note for future bi-directional (left/right) or radial layout.
- Output:
  ```typescript
  interface MindmapLayoutResult {
    nodes: Array<{ id: string; x: number; y: number; width: number; height: number; label: string; level: number }>;
    edges: Array<{ from: string; to: string; points: {x,y}[] }>;
    boundingBox: { minX, minY, maxX, maxY };
  }
  ```
- Node sizing rules: derive width/height from label length (plus icon if present) with shared minimums and padding (reuse flowchart sizing helpers).
- Spacing numbers: define sibling vertical gap, level horizontal gap, and bounding-box padding constants (document defaults, e.g., 40–60px sibling gap, 140px per depth step).

## 4. Shared Element Builder (Refactoring)
Extract common Excalidraw element creation logic from `src/llm-service/services/excalidraw-element-builder.service.ts` into a base service or helper `src/llm-service/services/excalidraw-base-builder.service.ts`.
- **Common Methods**:
  - `createShapeElement` (rect, diamond, ellipse, etc.)
  - `createTextElement`
  - `createArrowElement`
  - `generateId` / `IndexGenerator`
- **Updates**:
  - Refactor `ExcalidrawElementBuilderService` (flowchart) to use the base service.
  - Create `MindmapElementBuilderService` using the base service.
- Mindmap specifics:
  - Group all elements with shared groupId so they move/delete together.
  - Parent-child connectors: arrow or line style consistent with mindmap (likely simple lines with no arrowheads).
  - Bound text rules mirror flowchart (containerId for node text; absolute for edge labels if any).
  - Use existing canvas element IDs to avoid collisions (fetch via `sceneMirrorService.getElements`).
- Styling parity: both flowchart and mindmap should share the same stroke/fill colors, font sizes, line styles, and text positioning defaults via the base builder. Define per-tool ID prefixes (e.g., `flowchart_` vs `mindmap_`) to avoid collisions.
- Icon rendering: decide whether to render icons inline as text prefix (e.g., `🧠 Label`) using the same font; do so here if enabled, otherwise drop with a TODO.

## 5. Tool Implementation
- **Registry**: Update `src/llm-service/tool-registry.ts` to export `CREATE_MINDMAP_TOOL`.
- **Handler**: Update `src/llm-service/services/function-tools.service.ts` to handle `create_mindmap`.
  - Parse mermaid string.
  - Compute layout.
  - Build elements.
  - Broadcast/Return result.
  - Use `ToolExecutionError` with the new error codes; success block should include “STOP - Do NOT call create_mindmap again” message like flowchart.
- Enforce shared styling logic: both builders use the base service defaults for shapes/text/lines.

## 6. Implementation Steps
1.  **Refactor**: Extract `ExcalidrawBaseBuilderService`.
2.  **Contract**: Create `create-mindmap.ts` (name, params schema, response schema, error codes, JSON schema, description, export in `contracts/index.ts`).
3.  **Parser**: Implement `MermaidMindmapParserService` with strict validation.
4.  **Layout**: Implement `MindmapLayoutService` with viewport centering and spacing.
5.  **Builder**: Implement `MindmapElementBuilderService` using base builder + grouping + ID collision avoidance.
6.  **Integration**: Register tool and add handler in `function-tools.service.ts` (bot status check, viewport, build, broadcast full scene merge).
7.  **Testing/QA**: Add unit tests for parser/layout/builder and an integration test; create a small manual prompt checklist doc similar to `docs/create-flowchart-test-prompts.md`.
8.  **Docs/Prompting**: Update LLM-facing docs (`CLAUDE-activeContext.md`, README, planner prompt/tool catalog) to include the new tool and styling parity note.
9.  **Tests Coverage Detail**: Parser (empty, multiple roots, icon parsing, orphan levels), layout (spacing, centering), builder (ID prefix, grouping, icon rendering on/off), and handler error paths (bot not connected, room not ready, invalid params).
