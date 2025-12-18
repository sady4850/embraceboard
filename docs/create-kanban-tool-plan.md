# Create Kanban Tool Plan (`create_kanban`)

Create a new LLM tool `create_kanban` that is similar to `create_mindmap` and `create_flowchart`, but accepts Mermaid Kanban syntax and renders it as Excalidraw elements on the canvas.

Reference syntax: https://mermaid.js.org/syntax/kanban.html

## 1. Supported Syntax (v1)

We will support a strict, spec-aligned subset of Mermaid Kanban. Prefer parse errors over “guessing” based on arbitrary indentation.

**Supported Structure:**
- Header: `kanban` (case-insensitive) as the first non-comment/non-fence line.
- Optional board title: `title <text>` (after `kanban`).
- Columns: `section <column title>` (after `kanban`).
- Cards: indented lines under the most recent `section` (optional leading `-` list marker ignored).
- Comments: lines starting with `%%`.
- Code fences: ignore surrounding ``` fences (LLMs often wrap Mermaid).

**Strictness (v1):**
- Any non-empty, non-comment line after `kanban` must be either `title ...`, `section ...`, or a card line under a `section`.
- Cards cannot appear before the first `section`.
- Indentation deeper than the “card level” is treated as a parse error (avoid ambiguous “card continuation” semantics in v1).

**Ignored/Not Supported in v1:**
- Explicit IDs (e.g., `id1[Label]`) - we will auto-generate IDs.
- Shapes/Styles - standard rectangles will be used.
- Tags/Metadata - will be treated as part of the label or ignored if complex.

**Example Input:**
```mermaid
kanban
  title Project Board
  section Todo
    Research API
    Draft schema
  section In Progress
    - Implement parser
  section Done
    Setup project
```

## 2. Implementation Steps

### Step 1: Tool Contract
Create `src/llm-service/contracts/create-kanban.ts`.

- **Constants**:
  - `CREATE_KANBAN_TOOL_VERSION = '1.0.0'`
  - `CREATE_KANBAN_TOOL = 'create_kanban'`
- **Schema**:
  - `CreateKanbanParamsSchema`: 
    ```typescript
    z.object({
      mermaid: z.string().min(1).describe('Mermaid kanban syntax...')
    }).strict()
    ```
  - `CreateKanbanResponseSchema`: 
    - `success`: boolean
    - `elementIds`: string[]
    - `nodeCount`: number (columns + cards)
    - `edgeCount`: number (always 0)
    - `error`: optional object
- **Error Codes**:
  - `PARSE_ERROR`, `LAYOUT_ERROR`, `BUILD_ERROR`, etc.
- **JSON Schema**:
  - Description including strict syntax rules.
  - Pattern should allow leading blank lines, `%%` comments, and ``` fences before `kanban`:
    - `^(?:\\s*(?:(?:%%.*)|(?:```.*))?\\s*\\n)*\\s*[Kk]anban\\b`

### Step 2: Parser Service
Create `src/llm-service/services/mermaid-kanban-parser.service.ts`.

- **AST Interfaces**:
  ```typescript
  export interface KanbanCard {
    id: string;
    label: string;
  }

  export interface KanbanColumn {
    id: string;
    label: string;
    cards: KanbanCard[];
  }

  export interface KanbanBoard {
    title?: string;
    columns: KanbanColumn[];
  }
  ```
- **Logic**:
  - Strip `%%` comments and surrounding ``` code fences.
  - Validate `kanban` header.
  - Parse directives/structure:
    - `title <text>` sets `board.title` (v1: allow only once; duplicates are a parse error).
    - `section <text>` starts a new column.
    - Card lines under a `section` create `KanbanCard` entries (optional leading `-` removed).
    - **Error on**: cards before the first `section`, unknown directives, or deeper indentation than card level.
  - Normalize labels (remove `[` `]` wrappers if present).

### Step 3: Layout Service
Create `src/llm-service/services/kanban-layout.service.ts`.

- **Constants**:
  - `COLUMN_WIDTH = 250`
  - `CARD_HEIGHT_BASE = 60`
  - `COLUMN_GAP = 20`
  - `CARD_GAP = 10`
  - `PADDING = 20`
- **Output**:
  ```typescript
  export interface KanbanLayoutResult {
    title?: {
      text: string;
      x: number; y: number; width: number; height: number;
    };
    columns: Array<{
      id: string;
      label: string;
      x: number; y: number; width: number; height: number;
    }>;
    cards: Array<{
      id: string;
      label: string;
      columnId: string;
      x: number; y: number; width: number; height: number;
    }>;
    boundingBox: { minX: number; minY: number; maxX: number; maxY: number };
  }
  ```
- **Logic**:
  - If `board.title` exists:
    - Add a title box above the columns and include it in the bounding box.
  - Iterate columns:
    - Calculate X position based on index * (WIDTH + GAP).
    - Iterate cards in column:
      - Calculate card height based on text length (wrapping).
      - Stack vertically.
  - Center result around provided viewport center.

### Step 4: Element Builder (Refactor + Implement)
1. **Refactor `ExcalidrawBaseBuilderService`**:
   - Update `createLabelTextElement` to accept an optional `textAlign` parameter (default: 'center').
   - Pass this down to the Excalidraw element properties.

2. **Create `src/llm-service/services/kanban-element-builder.service.ts`**:
   - **Dependencies**: `ExcalidrawBaseBuilderService`.
   - **Logic**:
     - **Title** (optional): text element above the board (unbound).
     - **Column Headers**: Text element (centered) + Rectangle (header background).
     - **Cards**: Rectangle (white fill) + Text (**left-aligned**).
     - **Container**: Optional large rectangle behind the whole column.
     - Assign unique IDs.
     - Return `ExcalidrawElement[]`.

### Step 5: Tool Registration & wiring
- Update `src/llm-service/contracts/index.ts` to export new types.
- Update `src/llm-service/tool-registry.ts` to register the tool.
- Update `src/llm-service/services/function-tools.service.ts` to handle the `create_kanban` case.
  - Call Parser -> Layout -> Builder.
  - Broadcast to canvas.

## 3. Verification

- **Manual Verification**: Test with the Example Input.
- **Unit Tests (optional)**: Add `src/llm-service/tests/mermaid-kanban.test.ts` only if consistent with existing test patterns/harness to verify parser edge cases.
