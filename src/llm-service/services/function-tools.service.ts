import {
  TOOL_NAME,
  ListElementsParamsSchema,
  SNAPSHOT_TOOL_VIEW,
  SNAPSHOT_TOOL_CANVAS,
  SNAPSHOT_TOOL_SELECTION,
  GetCanvasSnapshotParamsSchema,
  GetSelectionSnapshotParamsSchema,
  GetViewSnapshotParamsSchema,
  CREATE_FLOWCHART_TOOL,
  CreateFlowchartParamsSchema,
  CreateFlowchartResponse,
  CreateFlowchartErrorCode,
  CREATE_MINDMAP_TOOL,
  CreateMindmapParamsSchema,
  CreateMindmapResponse,
  CreateMindmapErrorCode,
  SEARCH_DOCUMENTS_TOOL,
  SearchDocumentsParamsSchema,
} from '../contracts';
import { elementFilterService } from './element-filter.service';
import {
  sceneMirrorService,
  RoomNotReadyError,
  SnapshotNotFoundError,
  SnapshotStaleError,
} from './scene-mirror.service';
import { mermaidParserService } from './mermaid-parser.service';
import { flowchartLayoutService } from './flowchart-layout.service';
import { excalidrawElementBuilderService } from './excalidraw-element-builder.service';
import { mermaidMindmapParserService } from './mermaid-mindmap-parser.service';
import { mindmapLayoutService } from './mindmap-layout.service';
import { mindmapElementBuilderService } from './mindmap-element-builder.service';
import { canvasBotClient } from './canvas-bot-client.service';
import { search as ragSearch } from './rag.service';

export type FunctionCallResultBlock =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; image_url: string };

export interface FunctionCallResult {
  blocks: FunctionCallResultBlock[];
  result: unknown;
}

export interface FunctionCallContext {
  roomId?: string;
  viewerUserId?: string;
  userId?: string;
}

export class ToolExecutionError extends Error {
  code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

function ensureRoomId(roomId?: string): string {
  if (!roomId) {
    throw new ToolExecutionError('Room context is required for this tool', 'ROOM_REQUIRED');
  }
  return roomId;
}

function toDataUrl(snapshot: { dataUrl?: string; mimeType?: string }): string | null {
  if (!snapshot.dataUrl) return null;
  if (snapshot.dataUrl.startsWith('data:')) return snapshot.dataUrl;
  const mime = snapshot.mimeType || 'image/jpeg';
  return `data:${mime};base64,${snapshot.dataUrl}`;
}

// Get configured max size for snapshot images in function tool responses
// This should match SNAPSHOT_MAX_SIZE_BYTES but is used specifically for deciding
// whether to include images in function call continuation requests
function getMaxSnapshotSizeBytes(): number {
  return parseInt(process.env.SNAPSHOT_MAX_SIZE_BYTES || `${150 * 1024}`, 10);
}

function isDataUrlTooLarge(url: string, maxBytes?: number): boolean {
  const limit = maxBytes ?? getMaxSnapshotSizeBytes();
  const commaIndex = url.indexOf(',');
  const base64 = commaIndex >= 0 ? url.slice(commaIndex + 1) : url;
  const approximateBytes = Math.floor((base64.length * 3) / 4);
  return approximateBytes > limit;
}

function makeSnapshotBlocks(
  toolName: string,
  snapshot: { hash?: string; capturedAt?: string; dataUrl?: string; mimeType?: string },
): FunctionCallResultBlock[] {
  const url = toDataUrl(snapshot);
  const blocks: FunctionCallResultBlock[] = [
    {
      type: 'input_text',
      text: `${toolName} hash ${snapshot.hash || 'unknown'}, captured ${snapshot.capturedAt || 'unknown'}`,
    },
  ];
  if (url) {
    if (isDataUrlTooLarge(url)) {
      blocks.push({
        type: 'input_text',
        text: `${toolName} image omitted (too large for request)`,
      });
      try {
        console.log(
          JSON.stringify({
            metric: 'snapshot.omitted_due_to_size',
            tool: toolName,
            hash: snapshot.hash,
            capturedAt: snapshot.capturedAt,
            approxBytes: Math.floor(((url.indexOf(',') >= 0 ? url.slice(url.indexOf(',') + 1) : url).length * 3) / 4),
          })
        );
      } catch {
        // ignore logging errors
      }
    } else {
      blocks.push({ type: 'input_image', image_url: url });
      try {
        console.log(
          JSON.stringify({
            metric: 'snapshot.attach_image',
            tool: toolName,
            hash: snapshot.hash,
            capturedAt: snapshot.capturedAt,
            approxBytes: Math.floor(((url.indexOf(',') >= 0 ? url.slice(url.indexOf(',') + 1) : url).length * 3) / 4),
          })
        );
      } catch {
        // ignore logging errors
      }
    }
  }
  return blocks;
}

export async function executeFunctionCall(
  name: string,
  args: unknown,
  context: FunctionCallContext,
): Promise<FunctionCallResult> {
  switch (name) {
    case TOOL_NAME: {
      const roomId = ensureRoomId(context.roomId);
      const params = ListElementsParamsSchema.parse(args ?? {});
      const elements = (() => {
        try {
          return sceneMirrorService.getElements(roomId);
        } catch (error) {
          throw mapSnapshotError(error);
        }
      })();

      // best-effort viewport resolution
      const trackedViewport = sceneMirrorService.getViewport(roomId);
      const result = elementFilterService.filterElements(elements, params.filter, trackedViewport);

      const summary = `list_elements returned ${result.count} elements${
        result.usedViewport ? ` (viewport from ${result.usedViewport.sourceUserId || 'viewer'})` : ''
      }`;
      return {
        result,
        blocks: [
          { type: 'input_text', text: summary },
          { type: 'input_text', text: JSON.stringify(result) },
        ],
      };
    }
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
    case SNAPSHOT_TOOL_CANVAS: {
      const roomId = ensureRoomId(context.roomId);
      const params = GetCanvasSnapshotParamsSchema.parse(args ?? {});
      const resolution = params.resolution || 'low';
      const snapshot = (() => {
        try {
          return sceneMirrorService.getSnapshot(roomId, 'canvas', resolution);
        } catch (error) {
          throw mapSnapshotError(error);
        }
      })();
      return {
        result: snapshot,
        blocks: makeSnapshotBlocks(`get_canvas_snapshot ${resolution}`, snapshot),
      };
    }
    case SNAPSHOT_TOOL_SELECTION: {
      const roomId = ensureRoomId(context.roomId);
      const params = GetSelectionSnapshotParamsSchema.parse(args ?? {});
      const resolution = params.resolution || 'low';
      const snapshot = (() => {
        try {
          return sceneMirrorService.getSnapshot(roomId, 'selection', resolution);
        } catch (error) {
          throw mapSnapshotError(error);
        }
      })();
      return {
        result: snapshot,
        blocks: makeSnapshotBlocks(`get_selection_snapshot ${resolution}`, snapshot),
      };
    }
    case CREATE_FLOWCHART_TOOL: {
      return handleCreateFlowchart(args, context);
    }
    case CREATE_MINDMAP_TOOL: {
      return handleCreateMindmap(args, context);
    }
    case SEARCH_DOCUMENTS_TOOL: {
      const params = SearchDocumentsParamsSchema.parse(args ?? {});
      if (!context.userId) {
        throw new ToolExecutionError('userId required for document search', 'USER_REQUIRED');
      }
      const { chunks, totalFound } = await ragSearch(context.userId, params.query, params.limit ?? 5);
      
      // Convert chunks to citation format for frontend
      const citations = chunks.map((chunk, index) => ({
        index: index + 1, // 1-based index for citations
        chunkId: chunk.chunkId,
        documentId: chunk.documentId,
        page: chunk.page ?? undefined,
        snippet: chunk.content.substring(0, 200), // First 200 chars as snippet
      }));
      
      return {
        result: { 
          chunks, 
          totalFound,
          citations, // Include citations for frontend extraction
        },
        blocks: [
          { type: 'input_text', text: `search_documents returned ${totalFound} chunk(s)` },
          { type: 'input_text', text: JSON.stringify({ chunks, totalFound, citations }) },
        ],
      };
    }
    default:
      throw new ToolExecutionError(`Unknown function call "${name}"`, 'UNKNOWN_TOOL');
  }
}

export function mapToolError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(String(error));
}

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
  return mapToolError(error);
}

async function handleCreateFlowchart(
  args: unknown,
  context: FunctionCallContext
): Promise<FunctionCallResult> {
  const roomId = ensureRoomId(context.roomId);

  try {
    // Validate parameters
    let params;
    try {
      params = CreateFlowchartParamsSchema.parse(args ?? {});
    } catch (error: any) {
      throw new ToolExecutionError(
        `Invalid parameters: ${error.message}`,
        CreateFlowchartErrorCode.INVALID_PARAMS
      );
    }

    console.log('[CreateFlowchart] Parsing Mermaid syntax', { mermaidLength: params.mermaid.length });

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
      console.log('[CreateFlowchart] Parsed AST', { nodeCount: ast.nodes.size, edgeCount: ast.edges.length });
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
      console.log('[CreateFlowchart] Layout complete', {
        nodeCount: layout.nodes.length,
        boundingBox: layout.boundingBox,
      });
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to layout flowchart: ${error.message}`,
        CreateFlowchartErrorCode.LAYOUT_ERROR
      );
    }

    // Get existing element IDs to avoid collisions
    let existingElements;
    try {
      existingElements = sceneMirrorService.getElements(roomId);
    } catch (error) {
      throw mapSnapshotError(error);
    }
    const existingIds = new Set(existingElements.map(e => e.id));

    // Build Excalidraw elements
    let elements;
    try {
      const startAfterIndex =
        existingElements.length > 0
          ? ((existingElements[existingElements.length - 1] as unknown as { index?: string }).index ?? null)
          : null;
      elements = excalidrawElementBuilderService.build(layout, existingIds, startAfterIndex);
      console.log('[CreateFlowchart] Built elements', { elementCount: elements.length });
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to build elements: ${error.message}`,
        CreateFlowchartErrorCode.BUILD_ERROR
      );
    }

    // Broadcast elements (merge with existing to create full scene update)
    // Excalidraw expects SCENE_UPDATE to contain ALL elements, not just additions
    try {
      const allElements = [...existingElements, ...elements];
      await canvasBotClient.broadcastElements(roomId, allElements);
      console.log(`[CreateFlowchart] Broadcasting to room ${roomId}: ${elements.length} new elements, ${allElements.length} total elements`);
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
          text: `✅ TASK COMPLETE: Flowchart created successfully. Result: success=true, nodes=${result.nodeCount}, edges=${result.edgeCount}, elements=${result.elementIds.length}. The flowchart is visible on the canvas. STOP - Do NOT call create_flowchart again. The user's request is fully satisfied.`,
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

      // Add guidance for parse errors
      const guidance = error.code === CreateFlowchartErrorCode.PARSE_ERROR
        ? ' Fix the syntax and try again with simpler labels (avoid special characters, keep labels short).'
        : '';
      
      return {
        result: errorResult,
        blocks: [
          {
            type: 'input_text',
            text: `FAILED: ${error.message}${guidance}`,
          },
        ],
      };
    }

    // Handle unexpected errors
    throw error;
  }
}

async function handleCreateMindmap(
  args: unknown,
  context: FunctionCallContext
): Promise<FunctionCallResult> {
  const roomId = ensureRoomId(context.roomId);

  try {
    let params;
    try {
      params = CreateMindmapParamsSchema.parse(args ?? {});
    } catch (error: any) {
      throw new ToolExecutionError(
        `Invalid parameters: ${error.message}`,
        CreateMindmapErrorCode.INVALID_PARAMS
      );
    }

    console.log('[CreateMindmap] Parsing Mermaid syntax', { mermaidLength: params.mermaid.length });

    const botStatus = canvasBotClient.getStatus(roomId);
    if (botStatus !== 'connected') {
      throw new ToolExecutionError(
        `Bot not connected to room (status: ${botStatus})`,
        CreateMindmapErrorCode.BOT_NOT_CONNECTED
      );
    }

    let parseResult;
    try {
      parseResult = mermaidMindmapParserService.parse(params.mermaid);
      console.log('[CreateMindmap] Parsed AST', { nodeCount: parseResult.nodeCount });
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to parse Mermaid syntax: ${error.message}`,
        CreateMindmapErrorCode.PARSE_ERROR
      );
    }

    const viewport = sceneMirrorService.getViewport(roomId);
    const viewportCenter = viewport
      ? { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 }
      : { x: 0, y: 0 };

    let layout;
    try {
      layout = mindmapLayoutService.layout(parseResult.root, viewportCenter);
      console.log('[CreateMindmap] Layout complete', {
        nodeCount: layout.nodes.length,
        boundingBox: layout.boundingBox,
      });
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to layout mindmap: ${error.message}`,
        CreateMindmapErrorCode.LAYOUT_ERROR
      );
    }

    let existingElements;
    try {
      existingElements = sceneMirrorService.getElements(roomId);
    } catch (error) {
      throw mapSnapshotError(error);
    }
    const existingIds = new Set(existingElements.map(e => e.id));

    let elements;
    try {
      const startAfterIndex =
        existingElements.length > 0
          ? ((existingElements[existingElements.length - 1] as unknown as { index?: string }).index ?? null)
          : null;
      elements = mindmapElementBuilderService.build(layout, existingIds, startAfterIndex);
      console.log('[CreateMindmap] Built elements', { elementCount: elements.length });
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to build elements: ${error.message}`,
        CreateMindmapErrorCode.BUILD_ERROR
      );
    }

    try {
      const allElements = [...existingElements, ...elements];
      await canvasBotClient.broadcastElements(roomId, allElements);
      console.log(`[CreateMindmap] Broadcasting to room ${roomId}: ${elements.length} new elements, ${allElements.length} total elements`);
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to broadcast elements: ${error.message}`,
        CreateMindmapErrorCode.BROADCAST_ERROR
      );
    }

    const result: CreateMindmapResponse = {
      success: true,
      elementIds: elements.map(e => e.id),
      nodeCount: layout.nodes.length,
      edgeCount: layout.edges.length,
    };

    return {
      result,
      blocks: [
        {
          type: 'input_text',
          text: `✅ Mindmap created successfully. Result: success=true, nodes=${result.nodeCount}, edges=${result.edgeCount}, elements=${result.elementIds.length}. The mindmap is visible on the canvas. If the user requested multiple mindmaps, you may call create_mindmap again for the next one; otherwise, proceed to answer/confirm completion.`,
        },
      ],
    };
  } catch (error: any) {
    if (error instanceof ToolExecutionError) {
      const errorResult: CreateMindmapResponse = {
        success: false,
        elementIds: [],
        nodeCount: 0,
        edgeCount: 0,
        error: {
          code: error.code || CreateMindmapErrorCode.INTERNAL_ERROR,
          message: error.message,
        },
      };

      const guidance = error.code === CreateMindmapErrorCode.PARSE_ERROR
        ? ' Fix the syntax and try again (ensure "mindmap" is the first line, single root, no skipped levels).'
        : '';

      return {
        result: errorResult,
        blocks: [
          {
            type: 'input_text',
            text: `FAILED: ${error.message}${guidance}`,
          },
        ],
      };
    }

    throw error;
  }
}
