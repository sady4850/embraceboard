# Create Flowchart Tool Implementation

## Overview

Add a `create_flowchart` tool that accepts Mermaid flowchart syntax and creates properly laid-out Excalidraw elements on the canvas. Uses a custom parser + dagre for layout (no DOM required).

## Architecture

```
LLM → Mermaid string → Parse AST → Dagre layout → Excalidraw elements → Encrypt → Broadcast → Canvas
```

## Example Usage

**Prompt**: "Create a flowchart of boiling water"

**LLM generates**:
```
flowchart TD
    A[Fill pot with water] --> B[Place on stove]
    B --> C{Water boiling?}
    C -->|Yes| D[Done]
    C -->|No| E[Wait]
    E --> C
```

**Result**: Properly positioned shapes with bound arrows, centered at viewport.

---

## Files to Create/Modify

### 1. Mermaid Flowchart Parser (new)
**File**: `src/llm-service/services/mermaid-parser.service.ts`

Parse Mermaid flowchart syntax into AST:

```typescript
interface FlowchartAST {
  direction: 'TD' | 'LR' | 'BT' | 'RL';
  nodes: Map<string, { id: string; label: string; shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle' }>;
  edges: Array<{ from: string; to: string; type: 'arrow' | 'line'; label?: string }>;
}

class MermaidParserService {
  parse(mermaid: string): FlowchartAST {
    // Parse flowchart syntax
    // Handle: flowchart TD/LR/BT/RL, graph TD/LR
    // Extract nodes with shapes: A[rect], A{diamond}, A(rounded), A((circle)), A([stadium])
    // Extract edges: A --> B, A -->|label| B, A --- B
    // Handle inline definitions: A[Start] --> B[End]
    // Throw ParseError on invalid syntax
  }
}
```

**Supported syntax**:
- Direction: `flowchart TD/LR/BT/RL`, `graph TD/LR`
- Shapes: `A[rect]`, `A{diamond}`, `A(rounded)`, `A((circle))`, `A([stadium])`
- Arrows: `A --> B`, `A -->|label| B`
- Lines: `A --- B`, `A ---|label| B`
- Inline: `A[Start] --> B[End]`

**Edge type in AST**:
```typescript
interface FlowchartAST {
  direction: 'TD' | 'LR' | 'BT' | 'RL';
  nodes: Map<string, { id: string; label: string; shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle' }>;
  edges: Array<{ 
    from: string; 
    to: string; 
    type: 'arrow' | 'line';  // arrow: -->, line: ---
    label?: string 
  }>;
}
```

**Error handling**:
- Throw `ParseError` for invalid syntax
- Validate at least one node exists
- Validate edge references exist

### 2. Flowchart Layout Service (new)
**File**: `src/llm-service/services/flowchart-layout.service.ts`

Use dagre for automatic positioning:

```typescript
import dagre from 'dagre';

interface LayoutNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  shape: string;
}

interface LayoutEdge {
  from: string;
  to: string;
  type: 'arrow' | 'line'; // Arrow has arrowhead, line does not
  points: Array<{ x: number; y: number }>; // Arrow path points (absolute coordinates)
  label?: {
    x: number;
    y: number;
    text: string;
  };
}

interface LayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  boundingBox: { minX: number; minY: number; maxX: number; maxY: number };
}

/**
 * Dagre layout configuration
 */
const DAGRE_CONFIG = {
  nodesep: 50,    // Horizontal separation between nodes in same rank
  ranksep: 80,    // Vertical separation between ranks
  marginx: 20,    // Horizontal margin around graph
  marginy: 20,    // Vertical margin around graph
  edgesep: 10,    // Separation between edges
};

class FlowchartLayoutService {
  layout(ast: FlowchartAST, viewportCenter?: { x: number; y: number }): LayoutResult {
    // Create dagre graph with configuration
    const g = new dagre.graphlib.Graph();
    g.setGraph({
      rankdir: this.directionToRankdir(ast.direction),
      nodesep: DAGRE_CONFIG.nodesep,
      ranksep: DAGRE_CONFIG.ranksep,
      marginx: DAGRE_CONFIG.marginx,
      marginy: DAGRE_CONFIG.marginy,
      edgesep: DAGRE_CONFIG.edgesep,
    });
    g.setDefaultEdgeLabel(() => ({}));
    
    // Add nodes with estimated sizes (based on label length)
    // Add edges
    // Run dagre.layout(g)
    // Extract positions and calculate bounding box
    // If viewportCenter provided, translate to center bounding box at viewport center
    // Return LayoutResult
  }
  
  private directionToRankdir(direction: FlowchartAST['direction']): string {
    // TD/TB -> TB, LR -> LR, BT -> BT, RL -> RL
    return direction === 'TD' ? 'TB' : direction;
  }
  
  private estimateNodeSize(label: string, shape: string): { width: number; height: number } {
    // Estimate based on text length and shape type
    // Base: 10px per character + padding
    const charWidth = 10;
    const padding = 40;
    const minWidth = 80;
    const minHeight = 40;
    
    let width = Math.max(minWidth, label.length * charWidth + padding);
    let height = minHeight;
    
    // Diamonds need more space for text
    if (shape === 'diamond') {
      width = Math.max(width * 1.4, 100);
      height = Math.max(height * 1.4, 60);
    }
    
    // Circles should be square
    if (shape === 'circle') {
      const size = Math.max(width, height);
      width = size;
      height = size;
    }
    
    return { width, height };
  }
}
```

**Viewport centering**:
- If viewport center provided: translate all nodes so bounding box center aligns with viewport center
- If no viewport: use (0, 0) as default center
- Add padding (e.g., 50px) around flowchart

### 3. Excalidraw Element Builder (new)
**File**: `src/llm-service/services/excalidraw-element-builder.service.ts`

Convert layout to Excalidraw elements with proper bindings:

```typescript
import { nanoid } from 'nanoid';
import { ExcalidrawElement } from '../contracts';

/**
 * Font family constants for Excalidraw
 * 1 = Hand-drawn (Virgil)
 * 2 = Normal (Helvetica)
 * 3 = Code (Cascadia)
 * 4 = Emoji
 */
const FONT_FAMILY = {
  HAND_DRAWN: 1,
  NORMAL: 2,
  CODE: 3,
  EMOJI: 4,
} as const;

/**
 * Generate fractional index for z-ordering
 * Uses simple incrementing pattern: "a0", "a1", "a2", etc.
 */
class IndexGenerator {
  private counter = 0;
  
  next(): string {
    return `a${this.counter++}`;
  }
}

class ExcalidrawElementBuilderService {
  build(layout: LayoutResult, existingElementIds?: Set<string>): ExcalidrawElement[] {
    const elements: ExcalidrawElement[] = [];
    const nodeElementMap = new Map<string, ExcalidrawElement>();
    const indexGenerator = new IndexGenerator();
    
    // Generate unique IDs (check against existingElementIds if provided)
    const generateId = () => {
      let id = `flowchart_${nanoid()}`;
      while (existingElementIds?.has(id)) {
        id = `flowchart_${nanoid()}`;
      }
      return id;
    };
    
    // Generate group ID for entire flowchart (so users can move/delete as unit)
    const flowchartGroupId = generateId();
    
    // Create shape elements for each node
    for (const node of layout.nodes) {
      const shapeElement = this.createShapeElement(node, generateId(), indexGenerator.next(), flowchartGroupId);
      nodeElementMap.set(node.id, shapeElement);
      elements.push(shapeElement);
      
      // Create bound text element for label
      const textElement = this.createLabelTextElement(node, shapeElement.id, generateId(), indexGenerator.next(), flowchartGroupId);
      elements.push(textElement);
      
      // Update shape's boundElements
      shapeElement.boundElements = [
        { id: textElement.id, type: 'text' }
      ];
    }
    
    // Create arrow/line elements for edges
    for (const edge of layout.edges) {
      const fromElement = nodeElementMap.get(edge.from);
      const toElement = nodeElementMap.get(edge.to);
      if (!fromElement || !toElement) continue;
      
      const arrowElement = this.createArrowElement(
        edge,
        fromElement.id,
        toElement.id,
        generateId(),
        indexGenerator.next(),
        flowchartGroupId
      );
      elements.push(arrowElement);
      
      // Update boundElements on shape elements
      fromElement.boundElements = [
        ...(fromElement.boundElements || []),
        { id: arrowElement.id, type: 'arrow' }
      ];
      toElement.boundElements = [
        ...(toElement.boundElements || []),
        { id: arrowElement.id, type: 'arrow' }
      ];
      
      // Create label text for edge if present
      // NOTE: Arrow-bound text uses coordinates, NOT containerId
      if (edge.label) {
        const labelText = this.createEdgeLabelElement(edge, arrowElement.id, generateId(), indexGenerator.next(), flowchartGroupId);
        elements.push(labelText);
        arrowElement.boundElements = [
          { id: labelText.id, type: 'text' }
        ];
      }
    }
    
    return elements;
  }
  
  private createShapeElement(node: LayoutNode, id: string, index: string, groupId: string): ExcalidrawElement {
    const now = Date.now();
    const baseElement = {
      id,
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      seed: Math.floor(Math.random() * 2 ** 31),
      index,
      updated: now,
      x: node.x - node.width / 2,
      y: node.y - node.height / 2,
      width: node.width,
      height: node.height,
      angle: 0,
      strokeColor: '#1e1e1e',
      backgroundColor: '#ffffff',
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: 'solid',
      roundness: this.getRoundnessForShape(node.shape),
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: null as any,
      isDeleted: false,
      locked: false,
      link: null,
    };
    
    switch (node.shape) {
      case 'rectangle':
        return { ...baseElement, type: 'rectangle' };
      case 'diamond':
        return { ...baseElement, type: 'diamond' };
      case 'ellipse':
      case 'circle':
        return { ...baseElement, type: 'ellipse' };
      case 'stadium':
        return { ...baseElement, type: 'rectangle', roundness: { type: 3, value: 0.5 } };
      default:
        return { ...baseElement, type: 'rectangle' };
    }
  }
  
  private getRoundnessForShape(shape: string): any {
    switch (shape) {
      case 'rectangle':
        return null;
      case 'diamond':
        return null;
      case 'ellipse':
      case 'circle':
        return null; // Ellipse doesn't use roundness
      case 'stadium':
        return { type: 3, value: 0.5 };
      default:
        return null;
    }
  }
  
  private createLabelTextElement(node: LayoutNode, boundToId: string, id: string, index: string, groupId: string): ExcalidrawElement {
    const fontSize = 20;
    const lineHeight = 1.25;
    // Estimate text dimensions based on content
    const textWidth = Math.min(node.width - 10, node.label.length * (fontSize * 0.6));
    const textHeight = fontSize * lineHeight;
    
    return {
      id,
      type: 'text',
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      seed: Math.floor(Math.random() * 2 ** 31),
      index,
      updated: Date.now(),
      // Text position is relative to container when containerId is set
      x: node.x - textWidth / 2,
      y: node.y - textHeight / 2,
      width: textWidth,
      height: textHeight,
      angle: 0,
      text: node.label,
      originalText: node.label,  // Required by Excalidraw
      fontSize,
      fontFamily: FONT_FAMILY.HAND_DRAWN,
      textAlign: 'center',
      verticalAlign: 'middle',
      lineHeight,
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 1,
      strokeStyle: 'solid',
      roundness: null,
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: null,
      containerId: boundToId,  // Binds text to shape container
      isDeleted: false,
      locked: false,
      link: null,
    };
  }
  
  /**
   * Create arrow or line element from edge
   * 
   * IMPORTANT: Excalidraw arrows use RELATIVE points from the element's (x, y) position.
   * - First point is always [0, 0]
   * - Subsequent points are relative offsets from (x, y)
   * - width/height are computed from points bounding box
   */
  private createArrowElement(
    edge: LayoutEdge,
    startBindingId: string,
    endBindingId: string,
    id: string,
    index: string,
    groupId: string
  ): ExcalidrawElement {
    // Convert absolute points to relative points
    // Element x,y is the first point's absolute position
    const originX = edge.points[0].x;
    const originY = edge.points[0].y;
    
    // Points are relative to origin (first point is [0,0])
    const relativePoints = edge.points.map(p => [p.x - originX, p.y - originY]);
    
    // Calculate bounding box for width/height
    const xs = relativePoints.map(p => p[0]);
    const ys = relativePoints.map(p => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const width = maxX - minX;
    const height = maxY - minY;
    
    // Determine if this is an arrow or line based on edge type
    const isLine = edge.type === 'line';
    
    return {
      id,
      type: 'arrow',
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      seed: Math.floor(Math.random() * 2 ** 31),
      index,
      updated: Date.now(),
      x: originX,
      y: originY,
      width,
      height,
      angle: 0,
      points: relativePoints,
      lastCommittedPoint: null,
      startBinding: {
        elementId: startBindingId,
        focus: 0,
        gap: 8,  // Gap between arrow and shape
      },
      endBinding: {
        elementId: endBindingId,
        focus: 0,
        gap: 8,
      },
      startArrowhead: null,  // No arrowhead at start
      endArrowhead: isLine ? null : 'arrow',  // Arrow at end (or null for lines)
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: 'solid',
      roundness: { type: 2 },  // Rounded corners on arrow bends
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: null,
      isDeleted: false,
      locked: false,
      link: null,
    };
  }
  
  /**
   * Create edge label text element
   * 
   * NOTE: Arrow-bound text does NOT use containerId like shape-bound text.
   * Instead, it uses absolute coordinates and the arrow references it via boundElements.
   */
  private createEdgeLabelElement(edge: LayoutEdge, arrowId: string, id: string, index: string, groupId: string): ExcalidrawElement {
    if (!edge.label) throw new Error('Edge label required');
    
    const fontSize = 16;
    const lineHeight = 1.25;
    const labelWidth = edge.label.text.length * (fontSize * 0.6) + 10;
    const labelHeight = fontSize * lineHeight;
    
    return {
      id,
      type: 'text',
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      seed: Math.floor(Math.random() * 2 ** 31),
      index,
      updated: Date.now(),
      x: edge.label.x - labelWidth / 2,
      y: edge.label.y - labelHeight / 2,
      width: labelWidth,
      height: labelHeight,
      angle: 0,
      text: edge.label.text,
      originalText: edge.label.text,  // Required by Excalidraw
      fontSize,
      fontFamily: FONT_FAMILY.HAND_DRAWN,
      textAlign: 'center',
      verticalAlign: 'middle',
      lineHeight,
      strokeColor: '#1e1e1e',
      backgroundColor: '#ffffff',
      fillStyle: 'solid',
      strokeWidth: 1,
      strokeStyle: 'solid',
      roundness: null,
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: null,
      containerId: null,  // Arrow text does NOT use containerId
      isDeleted: false,
      locked: false,
      link: null,
    };
  }
}
```

**Key requirements**:
- Use `nanoid()` for element IDs with `flowchart_` prefix to avoid collisions
- Check against existing element IDs from `sceneMirrorService.getElements(roomId)`
- Generate all required Excalidraw fields (version, versionNonce, seed, updated, index, originalText, lineHeight, etc.)
- Set proper `boundElements` arrays for bidirectional bindings
- Position edge labels at midpoint of arrow, offset perpendicular to arrow direction
- For circles: ensure width === height
- **Arrow points must be RELATIVE to element (x, y)** - first point is always `[0, 0]`
- **Arrow width/height** must be computed from points bounding box
- **Edge labels do NOT use containerId** - they use absolute coordinates
- **Group all elements** with a shared groupId so users can move/delete flowchart as a unit
- Use **fractional indexing** for z-ordering (e.g., "a0", "a1", "a2")

### 4. Encryption Function
**File**: `src/llm-service/utils/crypto.ts`

Add `encryptMessage()` for AES-128-GCM (mirror of existing decrypt):

```typescript
/**
 * Encrypt message using AES-128-GCM
 * 
 * @param data - Data to encrypt (Buffer or string)
 * @param roomKey - Room encryption key (22-char base64url JWK string)
 * @param iv - 12-byte initialization vector (generate new one for each message)
 * @returns Encrypted buffer with auth tag appended (last 16 bytes)
 */
export function encryptMessage(
  data: Buffer | string,
  roomKey: string,
  iv: Uint8Array
): Buffer {
  try {
    // Convert roomKey from base64url JWK format to 16-byte buffer
    const key = roomKeyToBuffer(roomKey);
    
    // Convert data to Buffer if string
    const dataBuffer = typeof data === 'string' 
      ? Buffer.from(data, 'utf8') 
      : data;
    
    // Create cipher for AES-128-GCM
    const cipher = crypto.createCipheriv('aes-128-gcm', key, Buffer.from(iv));
    
    // Encrypt
    const encrypted = Buffer.concat([
      cipher.update(dataBuffer),
      cipher.final()
    ]);
    
    // Get auth tag (GCM mode includes authentication tag)
    const authTag = cipher.getAuthTag();
    
    // Append auth tag to encrypted data (last 16 bytes)
    return Buffer.concat([encrypted, authTag]);
  } catch (error: any) {
    throw new Error(`Encryption failed: ${error.message}`);
  }
}

/**
 * Generate random IV for encryption
 */
export function generateIV(): Uint8Array {
  return crypto.randomBytes(12);
}
```

### 5. Bot Broadcast Capability
**File**: `src/llm-service/services/canvas-bot-client.service.ts`

Add `broadcastElements()` method:

```typescript
/**
 * Broadcast elements to canvas as SCENE_UPDATE message
 * 
 * @param roomId - Room ID to broadcast to
 * @param elements - Excalidraw elements to broadcast
 * @throws Error if bot not connected or room not found
 */
async broadcastElements(roomId: string, elements: ExcalidrawElement[]): Promise<void> {
  const connection = this.connections.get(roomId);
  
  if (!connection) {
    throw new Error(`Bot not connected to room ${roomId}`);
  }
  
  if (connection.status !== 'connected') {
    throw new Error(`Bot connection status is ${connection.status}, not connected`);
  }
  
  if (!connection.socket.connected) {
    throw new Error(`Socket not connected for room ${roomId}`);
  }
  
  try {
    // Create SCENE_UPDATE message
    const message = {
      type: 'SCENE_UPDATE',
      payload: {
        elements: elements
      }
    };
    
    // Serialize to JSON
    const jsonString = JSON.stringify(message);
    const dataBuffer = Buffer.from(jsonString, 'utf8');
    
    // Encrypt message
    const iv = generateIV();
    const encryptedBuffer = encryptMessage(dataBuffer, connection.roomKey, iv);
    
    // Broadcast via socket
    connection.socket.emit('server-broadcast', roomId, encryptedBuffer.buffer, iv);
    
    console.log(`[CanvasBot] Broadcasted ${elements.length} elements to room ${roomId}`);
  } catch (error: any) {
    console.error(`[CanvasBot] Failed to broadcast elements to room ${roomId}`, {
      error: error.message,
    });
    throw error;
  }
}
```

### 6. Tool Contract (new)
**File**: `src/llm-service/contracts/create-flowchart.ts`

```typescript
import { z } from 'zod';

/**
 * Tool version - bump on breaking changes
 */
export const TOOL_VERSION = '1.0.0';

/**
 * Tool name constant
 */
export const CREATE_FLOWCHART_TOOL = 'create_flowchart';

/**
 * Zod schema for create_flowchart parameters
 */
export const CreateFlowchartParamsSchema = z.object({
  mermaid: z.string().min(1).describe('Mermaid flowchart syntax (e.g., "flowchart TD\nA[Start] --> B[End]")'),
}).strict();

export type CreateFlowchartParams = z.infer<typeof CreateFlowchartParamsSchema>;

/**
 * Zod schema for create_flowchart response
 */
export const CreateFlowchartResponseSchema = z.object({
  success: z.boolean(),
  elementIds: z.array(z.string()),
  nodeCount: z.number(),
  edgeCount: z.number(),
  error: z.object({
    code: z.string(),
    message: z.string(),
  }).optional(),
});

export type CreateFlowchartResponse = z.infer<typeof CreateFlowchartResponseSchema>;

/**
 * Error codes for create_flowchart tool
 */
export enum CreateFlowchartErrorCode {
  PARSE_ERROR = 'PARSE_ERROR',
  LAYOUT_ERROR = 'LAYOUT_ERROR',
  BUILD_ERROR = 'BUILD_ERROR',
  BROADCAST_ERROR = 'BROADCAST_ERROR',
  BOT_NOT_CONNECTED = 'BOT_NOT_CONNECTED',
  ROOM_NOT_READY = 'ROOM_NOT_READY',
  INVALID_PARAMS = 'INVALID_PARAMS',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

/**
 * Tool description for LLM registration
 */
export const TOOL_DESCRIPTION =
  'Create a flowchart on the canvas from Mermaid syntax. ' +
  'Supports flowchart directions (TD, LR, BT, RL), shapes (rectangles, diamonds, ellipses, circles, stadiums), ' +
  'and labeled edges. Elements are automatically laid out and centered at the current viewport.';

/**
 * JSON Schema for tool registration
 */
export const CREATE_FLOWCHART_JSON_SCHEMA = {
  type: 'object',
  properties: {
    mermaid: {
      type: 'string',
      description: 'Mermaid flowchart syntax. Example: "flowchart TD\nA[Start] --> B[End]"',
      minLength: 1,
    },
  },
  required: ['mermaid'],
  additionalProperties: false,
} as const;
```

### 7. Tool Registration
**File**: `src/llm-service/tool-registry.ts`

Add to `RegisteredToolName` type and `TOOL_REGISTRY`:

```typescript
import { CREATE_FLOWCHART_TOOL, CREATE_FLOWCHART_JSON_SCHEMA, TOOL_DESCRIPTION } from './contracts/create-flowchart';

export type RegisteredToolName =
  | typeof TOOL_NAME
  | typeof SNAPSHOT_TOOL_VIEW
  | typeof SNAPSHOT_TOOL_CANVAS
  | typeof SNAPSHOT_TOOL_SELECTION
  | typeof CREATE_FLOWCHART_TOOL; // Add this

const TOOL_REGISTRY: Record<RegisteredToolName, RegisteredTool> = {
  // ... existing tools ...
  [CREATE_FLOWCHART_TOOL]: {
    name: CREATE_FLOWCHART_TOOL,
    description: TOOL_DESCRIPTION,
    requiresRoomContext: true,
    schema: CREATE_FLOWCHART_JSON_SCHEMA as Record<string, unknown>,
  },
};
```

### 8. Tool Execution
**File**: `src/llm-service/services/function-tools.service.ts`

```typescript
import {
  CREATE_FLOWCHART_TOOL,
  CreateFlowchartParamsSchema,
  CreateFlowchartErrorCode,
} from '../contracts/create-flowchart';
import { mermaidParserService } from './mermaid-parser.service';
import { flowchartLayoutService } from './flowchart-layout.service';
import { excalidrawElementBuilderService } from './excalidraw-element-builder.service';
import { canvasBotClient } from './canvas-bot-client.service';
import { sceneMirrorService } from './scene-mirror.service';

case CREATE_FLOWCHART_TOOL: {
  const roomId = ensureRoomId(context.roomId);
  
  try {
    // Validate parameters
    const params = CreateFlowchartParamsSchema.parse(args ?? {});
    
    // Check bot connection status
    const botStatus = canvasBotClient.getStatus(roomId);
    if (botStatus !== 'connected') {
      throw new ToolExecutionError(
        `Bot not connected to room (status: ${botStatus})`,
        CreateFlowchartErrorCode.BOT_NOT_CONNECTED
      );
    }
    
    // Parse Mermaid syntax
    let ast;
    try {
      ast = mermaidParserService.parse(params.mermaid);
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to parse Mermaid syntax: ${error.message}`,
        CreateFlowchartErrorCode.PARSE_ERROR
      );
    }
    
    // Get viewport (with fallback)
    const viewport = sceneMirrorService.getViewport(roomId);
    const viewportCenter = viewport
      ? { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 }
      : { x: 0, y: 0 }; // Default center if no viewport
    
    // Layout flowchart
    let layout;
    try {
      layout = flowchartLayoutService.layout(ast, viewportCenter);
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to layout flowchart: ${error.message}`,
        CreateFlowchartErrorCode.LAYOUT_ERROR
      );
    }
    
    // Get existing element IDs to avoid collisions
    const existingElements = sceneMirrorService.getElements(roomId);
    const existingIds = new Set(existingElements.map(e => e.id));
    
    // Build Excalidraw elements
    let elements;
    try {
      elements = excalidrawElementBuilderService.build(layout, existingIds);
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to build elements: ${error.message}`,
        CreateFlowchartErrorCode.BUILD_ERROR
      );
    }
    
    // Broadcast elements
    try {
      await canvasBotClient.broadcastElements(roomId, elements);
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to broadcast elements: ${error.message}`,
        CreateFlowchartErrorCode.BROADCAST_ERROR
      );
    }
    
    // Return success response
    const result: CreateFlowchartResponse = {
      success: true,
      elementIds: elements.map(e => e.id),
      nodeCount: ast.nodes.size,
      edgeCount: ast.edges.length,
    };
    
    return {
      result,
      blocks: [
        {
          type: 'input_text',
          text: `Created flowchart with ${result.nodeCount} nodes and ${result.edgeCount} edges. Generated ${result.elementIds.length} elements.`,
        },
      ],
    };
  } catch (error: any) {
    // Handle ToolExecutionError
    if (error instanceof ToolExecutionError) {
      const errorResult: CreateFlowchartResponse = {
        success: false,
        elementIds: [],
        nodeCount: 0,
        edgeCount: 0,
        error: {
          code: error.code || CreateFlowchartErrorCode.INTERNAL_ERROR,
          message: error.message,
        },
      };
      
      return {
        result: errorResult,
        blocks: [
          {
            type: 'input_text',
            text: `Failed to create flowchart: ${error.message}`,
          },
        ],
      };
    }
    
    // Handle unexpected errors
    throw error;
  }
}
```

### 9. Dependencies
**File**: `src/llm-service/package.json`

```json
{
  "dependencies": {
    "dagre": "^0.8.5",
    "nanoid": "^3.3.7"
  },
  "devDependencies": {
    "@types/dagre": "^0.7.52"
  }
}
```

**Important**: Use `nanoid@3.x` (not v5) because:
- nanoid v5+ is ESM-only
- llm-service uses CommonJS
- v3.x provides full CJS compatibility with the same API

---

## Mermaid Syntax Support (Phase 1)

### Shapes

| Syntax | Shape | Excalidraw Type | Roundness |
|--------|-------|-----------------|-----------|
| `A[text]` | Rectangle | rectangle | `null` |
| `A{text}` | Diamond | diamond | `null` |
| `A(text)` | Rounded | ellipse | N/A (ellipse) |
| `A((text))` | Circle | ellipse (width === height) | N/A (ellipse) |
| `A([text])` | Stadium | rectangle | `{ type: 3, value: 0.5 }` |

### Edges

| Syntax | Type | Excalidraw Type | Arrowhead |
|--------|------|-----------------|-----------|
| `A-->B` | Arrow | arrow | `endArrowhead: 'arrow'` |
| `A-->|label|B` | Labeled arrow | arrow + text | `endArrowhead: 'arrow'` |
| `A---B` | Line (no arrow) | arrow | `endArrowhead: null` |
| `A---|label|B` | Labeled line | arrow + text | `endArrowhead: null` |

**Shape mapping details**:
- Rectangle: Standard rectangle with no rounding
- Diamond: Use diamond type if available, otherwise rotated rectangle
- Rounded: Ellipse shape (not rectangle with roundness)
- Circle: Ellipse with equal width and height
- Stadium: Rectangle with high roundness value (0.5)

**Edge notes**:
- Both arrows and lines use Excalidraw `arrow` type
- Lines are arrows with `startArrowhead: null` and `endArrowhead: null`
- Labels are separate text elements referenced via `boundElements` on the arrow
- Label text does NOT use `containerId` (unlike shape-bound text)

---

## Viewport Positioning

1. Get viewport from `sceneMirrorService.getViewport(roomId)` (may return `undefined`)
2. **Fallback strategy**:
   - If viewport available: use center `(viewport.x + viewport.width/2, viewport.y + viewport.height/2)`
   - If no viewport: use default center `(0, 0)`
   - If viewport is stale (older than TTL): treat as unavailable
3. Calculate bounding box of all laid-out elements from dagre
4. Translate all elements so bounding box center aligns with viewport center
5. Add padding (50px) around flowchart for readability

**Edge cases**:
- If flowchart is larger than viewport: still center it (user can zoom out)
- If no elements exist on canvas: use (0, 0) as reference
- If viewport exists but is very small: use it anyway

---

## Error Handling

All errors should be caught and returned as structured error responses:

```typescript
{
  success: false,
  error: {
    code: 'PARSE_ERROR' | 'LAYOUT_ERROR' | 'BUILD_ERROR' | 'BROADCAST_ERROR' | 'BOT_NOT_CONNECTED' | 'ROOM_NOT_READY',
    message: string
  }
}
```

**Error scenarios**:
1. **Parse errors**: Invalid Mermaid syntax, empty flowchart, missing nodes
2. **Layout errors**: Dagre fails, invalid graph structure
3. **Build errors**: Element creation fails, ID collision (shouldn't happen with nanoid)
4. **Broadcast errors**: Bot not connected, socket error, encryption failure
5. **Room errors**: Room not ready, bot not registered

---

## Element ID Collision Prevention

- Use `nanoid()` for all element IDs with `flowchart_` prefix
- Before building elements, fetch existing elements: `sceneMirrorService.getElements(roomId)`
- Create Set of existing IDs: `new Set(existingElements.map(e => e.id))`
- Pass to builder: `excalidrawElementBuilderService.build(layout, existingIds)`
- In builder, regenerate ID if collision detected (should be extremely rare with nanoid)

---

## Arrow Label Positioning

For labeled edges (`A -->|label| B`):
1. Calculate arrow midpoint: `midX = (startX + endX) / 2`, `midY = (startY + endY) / 2`
2. Calculate arrow direction vector: `dx = endX - startX`, `dy = endY - startY`
3. Calculate perpendicular vector: `perpendicularX = -dy`, `perpendicularY = dx`
4. Normalize perpendicular vector
5. Offset label position: `labelX = midX + offset * normalizedPerpendicularX`, `labelY = midY + offset * normalizedPerpendicularY`
6. Create text element at label position, bound to arrow element

---

## Logging

Add comprehensive logging at each step:

```typescript
console.log('[CreateFlowchart] Parsing Mermaid syntax', { mermaidLength: mermaid.length });
console.log('[CreateFlowchart] Parsed AST', { nodeCount: ast.nodes.size, edgeCount: ast.edges.length });
console.log('[CreateFlowchart] Layout complete', { nodeCount: layout.nodes.length, boundingBox });
console.log('[CreateFlowchart] Built elements', { elementCount: elements.length });
console.log('[CreateFlowchart] Broadcasting to room', { roomId, elementCount: elements.length });
```

---

## Service Dependencies & Assumptions

This implementation relies on existing services. Verify these before implementing:

### SceneMirrorService

**Required methods**:
```typescript
// Get current elements in room (for ID collision detection)
sceneMirrorService.getElements(roomId: string): ExcalidrawElement[]

// Get viewport for centering (may return undefined)
sceneMirrorService.getViewport(roomId: string): { x: number; y: number; width: number; height: number } | undefined
```

### CanvasBotClient

**Required methods/properties**:
```typescript
// Check bot connection status
canvasBotClient.getStatus(roomId: string): 'connected' | 'connecting' | 'disconnected' | 'error'

// Get connection for room (has socket and roomKey)
interface BotConnection {
  socket: Socket;
  roomKey: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'error';
}
canvasBotClient.connections: Map<string, BotConnection>
```

### Canvas Server Protocol

**Broadcasting format** - verify this matches canvas-server expectations:
```typescript
// Emit format for server-broadcast
socket.emit('server-broadcast', roomId, encryptedBuffer.buffer, iv);

// Message format (before encryption)
{
  type: 'SCENE_UPDATE',
  payload: {
    elements: ExcalidrawElement[]
  }
}
```

### Sync Considerations

After broadcasting, the scene mirror may not immediately reflect the new elements. Consider:
1. Whether to wait for scene mirror to sync before returning success
2. Whether the scene mirror updates from broadcast or needs explicit update
3. Race conditions if user queries scene immediately after flowchart creation

---

## Testing Strategy

### Unit Tests

1. **Mermaid Parser Tests** (`mermaid-parser.service.test.ts`):
   - Valid syntax parsing
   - Invalid syntax errors
   - Empty flowchart error
   - All shape types
   - All edge types
   - Inline definitions

2. **Layout Service Tests** (`flowchart-layout.service.test.ts`):
   - Simple 2-node layout
   - Complex multi-node layout
   - Different directions (TD, LR, BT, RL)
   - Viewport centering
   - No viewport fallback

3. **Element Builder Tests** (`excalidraw-element-builder.service.test.ts`):
   - Element field completeness
   - ID uniqueness
   - Bound elements correctness
   - Shape type mapping
   - Arrow binding

### Integration Tests

1. **End-to-end flow** (`create-flowchart.integration.test.ts`):
   - Full tool execution
   - Error handling
   - Bot connection check
   - Broadcast verification

### Edge Cases

- Empty flowchart (should error)
- Single node (no edges)
- Self-looping edge
- Disconnected nodes
- Very long labels
- Special characters in labels
- Large flowcharts (100+ nodes)

---

## Implementation Todos

1. ⬜ Create `mermaid-parser.service.ts` - parse flowchart syntax to AST with error handling
2. ⬜ Create `flowchart-layout.service.ts` - dagre-based automatic positioning with viewport centering
3. ⬜ Create `excalidraw-element-builder.service.ts` - convert to elements with all required fields and bindings
4. ⬜ Add `encryptMessage()` and `generateIV()` to `crypto.ts`
5. ⬜ Add `broadcastElements()` to `CanvasBotClient` with connection checks
6. ⬜ Create `create-flowchart.ts` contract with Zod schemas and error codes
7. ⬜ Register `create_flowchart` in `tool-registry.ts` with proper metadata
8. ⬜ Implement execution in `function-tools.service.ts` with comprehensive error handling
9. ⬜ Add `dagre` and `nanoid@3` dependencies to `package.json`
10. ⬜ Verify `sceneMirrorService.getElements()` and `getViewport()` exist
11. ⬜ Verify canvas-server broadcast protocol compatibility
12. ⬜ Add unit tests for parser, layout, and builder
13. ⬜ Add integration tests for full flow
14. ⬜ Add logging throughout execution path

---

## Future Enhancements (Phase 2)

Features not included in Phase 1 but worth considering:

### Subgraph Support
```mermaid
flowchart TD
    subgraph Backend
        A[API] --> B[Database]
    end
    subgraph Frontend
        C[React] --> D[Redux]
    end
    C --> A
```
- Would create Excalidraw frames for subgraphs
- Nodes inside subgraph would have `frameId` set

### Styling Options
```typescript
interface CreateFlowchartParams {
  mermaid: string;
  style?: {
    strokeColor?: string;      // Default: '#1e1e1e'
    backgroundColor?: string;  // Default: '#ffffff'
    fontFamily?: 1 | 2 | 3;    // 1=Hand-drawn, 2=Normal, 3=Code
    roughness?: 0 | 1 | 2;     // 0=Architect, 1=Artist, 2=Cartoonist
  };
}
```

### Additional Mermaid Syntax
- `A ==> B` (thick arrow)
- `A -.-> B` (dotted arrow)
- `A <--> B` (bidirectional)
- Click handlers / hyperlinks

### Animation/Reveal Mode
- Create elements but initially hidden
- Reveal nodes one-by-one with animation
- Useful for presentations

