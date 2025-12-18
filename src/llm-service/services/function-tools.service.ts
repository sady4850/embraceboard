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
  CREATE_KANBAN_TOOL,
  CreateKanbanParamsSchema,
  CreateKanbanResponse,
  CreateKanbanErrorCode,
  SEARCH_DOCUMENTS_TOOL,
  SearchDocumentsParamsSchema,
  ExcalidrawElement,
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
import { mermaidKanbanParserService } from './mermaid-kanban-parser.service';
import { kanbanLayoutService } from './kanban-layout.service';
import { kanbanElementBuilderService } from './kanban-element-builder.service';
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
    case CREATE_KANBAN_TOOL: {
      return handleCreateKanban(args, context);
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

// --------------------------------------------------------------------------------
// Generic Diagram Handler
// --------------------------------------------------------------------------------

interface DiagramHandlerConfig<TParams, TParseResult, TLayoutResult, TResponse extends { success: boolean; error?: any; elementIds: string[] }> {
  toolName: string;
  args: unknown;
  context: FunctionCallContext;
  paramsSchema: { parse: (args: unknown) => TParams };
  errorCodes: {
    INVALID_PARAMS: string;
    BOT_NOT_CONNECTED: string;
    PARSE_ERROR: string;
    LAYOUT_ERROR: string;
    BUILD_ERROR: string;
    BROADCAST_ERROR: string;
    INTERNAL_ERROR: string;
  };
  parse: (mermaid: string) => TParseResult;
  logParse?: (result: TParseResult) => void;
  layout: (parseResult: TParseResult, center: { x: number; y: number }) => TLayoutResult;
  logLayout?: (result: TLayoutResult) => void;
  build: (layout: TLayoutResult, existingIds: Set<string>, startAfterIndex: string | null) => ExcalidrawElement[];
  buildResponse: (parseResult: TParseResult, layout: TLayoutResult, elementIds: string[]) => Omit<TResponse, 'success' | 'error' | 'elementIds'>;
  buildSuccessMessage: (response: TResponse) => string;
  getParseErrorGuidance: () => string;
}

async function handleCreateDiagram<
  TParams extends { mermaid: string },
  TParseResult,
  TLayoutResult,
  TResponse extends { success: boolean; error?: any; elementIds: string[]; nodeCount: number; edgeCount: number }
>(
  config: DiagramHandlerConfig<TParams, TParseResult, TLayoutResult, TResponse>
): Promise<FunctionCallResult> {
  const roomId = ensureRoomId(config.context.roomId);

  try {
    // Validate parameters
    let params: TParams;
    try {
      params = config.paramsSchema.parse(config.args);
    } catch (error: any) {
      throw new ToolExecutionError(
        `Invalid parameters: ${error.message}`,
        config.errorCodes.INVALID_PARAMS
      );
    }

    console.log(`[${config.toolName}] Parsing Mermaid syntax`, { mermaidLength: params.mermaid.length });

    // Check bot connection status
    const botStatus = canvasBotClient.getStatus(roomId);
    if (botStatus !== 'connected') {
      throw new ToolExecutionError(
        `Bot not connected to room (status: ${botStatus})`,
        config.errorCodes.BOT_NOT_CONNECTED
      );
    }

    // Parse Mermaid syntax
    let parseResult: TParseResult;
    try {
      parseResult = config.parse(params.mermaid);
      if (config.logParse) config.logParse(parseResult);
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to parse Mermaid syntax: ${error.message}`,
        config.errorCodes.PARSE_ERROR
      );
    }

    // Get viewport (with fallback)
    const viewport = sceneMirrorService.getViewport(roomId);
    const viewportCenter = viewport
      ? { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 }
      : { x: 0, y: 0 };

    // Layout
    let layout: TLayoutResult;
    try {
      layout = config.layout(parseResult, viewportCenter);
      if (config.logLayout) config.logLayout(layout);
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to layout diagram: ${error.message}`,
        config.errorCodes.LAYOUT_ERROR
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
    let elements: ExcalidrawElement[];
    try {
      const startAfterIndex =
        existingElements.length > 0
          ? ((existingElements[existingElements.length - 1] as unknown as { index?: string }).index ?? null)
          : null;
      elements = config.build(layout, existingIds, startAfterIndex);
      console.log(`[${config.toolName}] Built elements`, { elementCount: elements.length });
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to build elements: ${error.message}`,
        config.errorCodes.BUILD_ERROR
      );
    }

    // Broadcast elements
    try {
      const allElements = [...existingElements, ...elements];
      await canvasBotClient.broadcastElements(roomId, allElements);
      console.log(
        `[${config.toolName}] Broadcasting to room ${roomId}: ${elements.length} new elements, ${allElements.length} total elements`
      );
    } catch (error: any) {
      throw new ToolExecutionError(
        `Failed to broadcast elements: ${error.message}`,
        config.errorCodes.BROADCAST_ERROR
      );
    }

    // Construct success response
    const partialResponse = config.buildResponse(parseResult, layout, elements.map(e => e.id));
    const result = {
      success: true,
      elementIds: elements.map(e => e.id),
      ...partialResponse,
    } as TResponse;

    return {
      result,
      blocks: [
        {
          type: 'input_text',
          text: config.buildSuccessMessage(result),
        },
      ],
    };
  } catch (error: any) {
    // Handle ToolExecutionError
    if (error instanceof ToolExecutionError) {
      const errorResult = {
        success: false,
        elementIds: [],
        nodeCount: 0,
        edgeCount: 0,
        error: {
          code: error.code || config.errorCodes.INTERNAL_ERROR,
          message: error.message,
        },
      } as unknown as TResponse;

      const guidance =
        error.code === config.errorCodes.PARSE_ERROR
          ? config.getParseErrorGuidance()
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

async function handleCreateFlowchart(
  args: unknown,
  context: FunctionCallContext
): Promise<FunctionCallResult> {
  return handleCreateDiagram({
    toolName: 'CreateFlowchart',
    args,
    context,
    paramsSchema: CreateFlowchartParamsSchema,
    errorCodes: CreateFlowchartErrorCode,
    parse: (mermaid) => mermaidParserService.parse(mermaid),
    logParse: (ast) =>
      console.log('[CreateFlowchart] Parsed AST', { nodeCount: ast.nodes.size, edgeCount: ast.edges.length }),
    layout: (ast, center) => flowchartLayoutService.layout(ast, center),
    logLayout: (layout) =>
      console.log('[CreateFlowchart] Layout complete', {
        nodeCount: layout.nodes.length,
        boundingBox: layout.boundingBox,
      }),
    build: (layout, existingIds, startAfterIndex) =>
      excalidrawElementBuilderService.build(layout, existingIds, startAfterIndex),
    buildResponse: (ast, layout) => ({
      nodeCount: ast.nodes.size,
      edgeCount: ast.edges.length,
    }),
    buildSuccessMessage: (result) =>
      `✅ TASK COMPLETE: Flowchart created successfully. Result: success=true, nodes=${result.nodeCount}, edges=${result.edgeCount}, elements=${result.elementIds.length}. The flowchart is visible on the canvas. STOP - Do NOT call create_flowchart again. The user's request is fully satisfied.`,
    getParseErrorGuidance: () =>
      ' Fix the syntax and try again with simpler labels (avoid special characters, keep labels short).',
  });
}

async function handleCreateMindmap(
  args: unknown,
  context: FunctionCallContext
): Promise<FunctionCallResult> {
  return handleCreateDiagram({
    toolName: 'CreateMindmap',
    args,
    context,
    paramsSchema: CreateMindmapParamsSchema,
    errorCodes: CreateMindmapErrorCode,
    parse: (mermaid) => mermaidMindmapParserService.parse(mermaid),
    logParse: (result) => console.log('[CreateMindmap] Parsed AST', { nodeCount: result.nodeCount }),
    layout: (parseResult, center) => mindmapLayoutService.layout(parseResult.root, center),
    logLayout: (layout) =>
      console.log('[CreateMindmap] Layout complete', {
        nodeCount: layout.nodes.length,
        boundingBox: layout.boundingBox,
      }),
    build: (layout, existingIds, startAfterIndex) =>
      mindmapElementBuilderService.build(layout, existingIds, startAfterIndex),
    buildResponse: (parseResult, layout) => ({
      nodeCount: layout.nodes.length,
      edgeCount: layout.edges.length,
    }),
    buildSuccessMessage: (result) =>
      `✅ TASK COMPLETE: Mindmap created successfully. Result: success=true, nodes=${result.nodeCount}, edges=${result.edgeCount}, elements=${result.elementIds.length}. The mindmap is visible on the canvas. If the user explicitly requested multiple mindmaps, you may call create_mindmap again for the next one; otherwise STOP - Do NOT call create_mindmap again.`,
    getParseErrorGuidance: () =>
      ' Fix the syntax and try again (ensure "mindmap" is the first line, single root, no skipped levels).',
  });
}

async function handleCreateKanban(
  args: unknown,
  context: FunctionCallContext
): Promise<FunctionCallResult> {
  return handleCreateDiagram({
    toolName: 'CreateKanban',
    args,
    context,
    paramsSchema: CreateKanbanParamsSchema,
    errorCodes: CreateKanbanErrorCode,
    parse: (mermaid) => mermaidKanbanParserService.parse(mermaid),
    logParse: (result) =>
      console.log('[CreateKanban] Parsed board', {
        columnCount: result.columnCount,
        cardCount: result.cardCount,
      }),
    layout: (result, center) => kanbanLayoutService.layout(result.board, center),
    logLayout: (layout) =>
      console.log('[CreateKanban] Layout complete', {
        columnCount: layout.columns.length,
        cardCount: layout.cards.length,
        boundingBox: layout.boundingBox,
      }),
    build: (layout, existingIds, startAfterIndex) =>
      kanbanElementBuilderService.build(layout, existingIds, startAfterIndex),
    buildResponse: (parseResult) => ({
      nodeCount: parseResult.columnCount + parseResult.cardCount,
      edgeCount: 0,
    }),
    buildSuccessMessage: (result) =>
      `✅ TASK COMPLETE: Kanban board created successfully. Result: success=true, nodes=${result.nodeCount}, edges=${result.edgeCount}, elements=${result.elementIds.length}. The board is visible on the canvas. If the user explicitly requested multiple boards, you may call create_kanban again for the next one; otherwise STOP - Do NOT call create_kanban again.`,
    getParseErrorGuidance: () =>
      ' Fix the syntax and try again (ensure "kanban" is the first line, use "section <title>" for columns, and list cards on the following lines under each section).',
  });
}
