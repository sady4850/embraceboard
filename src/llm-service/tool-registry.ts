import {
  TOOL_DESCRIPTION,
  TOOL_NAME,
  TOOL_JSON_SCHEMA,
  SNAPSHOT_TOOL_VIEW,
  SNAPSHOT_TOOL_CANVAS,
  SNAPSHOT_TOOL_SELECTION,
  GET_VIEW_SNAPSHOT_JSON_SCHEMA,
  GET_CANVAS_SNAPSHOT_JSON_SCHEMA,
  GET_SELECTION_SNAPSHOT_JSON_SCHEMA,
  CREATE_FLOWCHART_TOOL,
  CREATE_FLOWCHART_JSON_SCHEMA,
  CREATE_FLOWCHART_TOOL_DESCRIPTION,
  CREATE_MINDMAP_TOOL,
  CREATE_MINDMAP_JSON_SCHEMA,
  CREATE_MINDMAP_TOOL_DESCRIPTION,
  CREATE_KANBAN_TOOL,
  CREATE_KANBAN_JSON_SCHEMA,
  CREATE_KANBAN_TOOL_DESCRIPTION,
  SEARCH_DOCUMENTS_TOOL,
  SEARCH_DOCUMENTS_JSON_SCHEMA,
  SEARCH_DOCUMENTS_TOOL_DESCRIPTION,
} from './contracts';

export type RegisteredToolName =
  | typeof TOOL_NAME
  | typeof SNAPSHOT_TOOL_VIEW
  | typeof SNAPSHOT_TOOL_CANVAS
  | typeof SNAPSHOT_TOOL_SELECTION
  | typeof CREATE_FLOWCHART_TOOL
  | typeof CREATE_MINDMAP_TOOL
  | typeof CREATE_KANBAN_TOOL
  | typeof SEARCH_DOCUMENTS_TOOL;

export interface RegisteredTool {
  name: RegisteredToolName;
  description: string;
  requiresRoomContext: boolean;
  schema: Record<string, unknown>;
}

const TOOL_REGISTRY: Record<RegisteredToolName, RegisteredTool> = {
  [TOOL_NAME]: {
    name: TOOL_NAME,
    description: TOOL_DESCRIPTION,
    requiresRoomContext: true,
    schema: TOOL_JSON_SCHEMA as Record<string, unknown>,
  },
  [SNAPSHOT_TOOL_VIEW]: {
    name: SNAPSHOT_TOOL_VIEW,
    description:
      'Return the latest viewport JPEG that mirrors what the user currently sees. Use when the request references "this/that" without clear scope or when you need spatial context of the visible region; skip if the hash is unchanged.',
    requiresRoomContext: true,
    schema: GET_VIEW_SNAPSHOT_JSON_SCHEMA as Record<string, unknown>,
  },
  [SNAPSHOT_TOOL_CANVAS]: {
    name: SNAPSHOT_TOOL_CANVAS,
    description:
      'Return a low- or high-resolution snapshot of the entire canvas. Use for whole-board opinions or when ambiguity suggests the request might apply beyond the current viewport; start with low and use high only when fine detail is unreadable.',
    requiresRoomContext: true,
    schema: GET_CANVAS_SNAPSHOT_JSON_SCHEMA as Record<string, unknown>,
  },
  [SNAPSHOT_TOOL_SELECTION]: {
    name: SNAPSHOT_TOOL_SELECTION,
    description:
      'Return a transparent snapshot of the currently selected elements. Use when the user references the selection (selected/highlighted items), e.g. “without the selected element” or “remove the selected node”; start with low and escalate to high only if text or details are unreadable.',
    requiresRoomContext: true,
    schema: GET_SELECTION_SNAPSHOT_JSON_SCHEMA as Record<string, unknown>,
  },
  [CREATE_FLOWCHART_TOOL]: {
    name: CREATE_FLOWCHART_TOOL,
    description: CREATE_FLOWCHART_TOOL_DESCRIPTION,
    requiresRoomContext: true,
    schema: CREATE_FLOWCHART_JSON_SCHEMA as Record<string, unknown>,
  },
  [CREATE_MINDMAP_TOOL]: {
    name: CREATE_MINDMAP_TOOL,
    description: CREATE_MINDMAP_TOOL_DESCRIPTION,
    requiresRoomContext: true,
    schema: CREATE_MINDMAP_JSON_SCHEMA as Record<string, unknown>,
  },
  [CREATE_KANBAN_TOOL]: {
    name: CREATE_KANBAN_TOOL,
    description: CREATE_KANBAN_TOOL_DESCRIPTION,
    requiresRoomContext: true,
    schema: CREATE_KANBAN_JSON_SCHEMA as Record<string, unknown>,
  },
  [SEARCH_DOCUMENTS_TOOL]: {
    name: SEARCH_DOCUMENTS_TOOL,
    description: SEARCH_DOCUMENTS_TOOL_DESCRIPTION,
    requiresRoomContext: false,
    schema: SEARCH_DOCUMENTS_JSON_SCHEMA as Record<string, unknown>,
  },
};

export function isValidTool(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(TOOL_REGISTRY, name);
}

export function getAllToolNames(): RegisteredToolName[] {
  return Object.keys(TOOL_REGISTRY) as RegisteredToolName[];
}

export function getToolMetadata(name: RegisteredToolName): RegisteredTool | undefined {
  return TOOL_REGISTRY[name];
}
