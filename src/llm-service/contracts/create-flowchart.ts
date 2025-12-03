import { z } from 'zod';

/**
 * Tool version - bump on breaking changes
 */
export const CREATE_FLOWCHART_TOOL_VERSION = '1.0.0';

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
export const CREATE_FLOWCHART_TOOL_DESCRIPTION =
  'Create a single flowchart on the canvas from Mermaid syntax. ' +
  'CRITICAL: Call this tool EXACTLY ONCE per user request. When the tool returns success=true, the task is COMPLETE. ' +
  'Do NOT call this tool multiple times. Do NOT retry after success. The flowchart appears immediately on the canvas. ' +
  'Supports flowchart directions (TD, LR, BT, RL), shapes (rectangles, diamonds, ellipses, circles, stadiums), ' +
  'and labeled edges. Elements are automatically laid out and centered at the current viewport.';

/**
 * JSON Schema for tool registration
 * Enhanced with detailed description and pattern validation to ensure valid Mermaid syntax
 */
export const CREATE_FLOWCHART_JSON_SCHEMA = {
  type: 'object',
  properties: {
    mermaid: {
      type: 'string',
      description: `Mermaid flowchart syntax. Must start with "flowchart TD/LR/BT/RL" or "graph TD/LR".

SYNTAX RULES:
- First line MUST be: "flowchart TD" or "flowchart LR" or "flowchart BT" or "flowchart RL" (or "graph TD/LR")
- Each subsequent line defines a node or edge
- Node shapes: A[rectangle], A{diamond}, A(ellipse), A((circle)), A([stadium])
- Edges: A --> B (arrow), A -->|label| B (labeled arrow), A --- B (line)
- Inline definitions: A[Start] --> B[End]
- Node IDs must be alphanumeric (A-Z, 0-9, underscore only)
- Labels should be simple text (avoid special characters, newlines, quotes)

EXAMPLES:
Valid simple flowchart:
flowchart TD
  A[Start] --> B[End]

Valid with decision:
flowchart TD
  A[Start] --> B{Decision?}
  B -->|Yes| C[Action]
  B -->|No| D[End]

Valid with different shapes:
flowchart LR
  A[Process] --> B{Diamond}
  B --> C((Circle))
  C --> D([Stadium])

REQUIREMENTS:
- First line must be flowchart/graph declaration with direction
- At least one node required
- All edge references must point to defined nodes
- Keep labels concise and avoid special characters`,
      minLength: 1,
      // Pattern validates first line starts with valid flowchart declaration
      pattern: '^(flowchart|graph)\\s+(TD|LR|BT|RL)',
    },
  },
  required: ['mermaid'],
  additionalProperties: false,
} as const;

