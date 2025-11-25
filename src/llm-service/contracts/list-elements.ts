import { z } from 'zod';
import type { ExcalidrawElement, Viewport } from './excalidraw-types';

/**
 * Tool version - bump on breaking changes
 */
export const TOOL_VERSION = '1.0.0';

/**
 * Tool name constant
 */
export const TOOL_NAME = 'list_elements';

/**
 * Zod schema for filter parameters
 */
export const FilterParamsSchema = z.object({
  ids: z.array(z.string()).optional(),
  type: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  textContains: z.string().optional(),
}).strict();

export type FilterParams = z.infer<typeof FilterParamsSchema>;

/**
 * Zod schema for viewport parameter
 */
export const ViewportSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  zoom: z.number().optional(),
}).strict();

/**
 * Zod schema for list_elements parameters (tool call)
 * Note: roomId is NOT included - it's provided via configuration or context
 * Scope removed: tool always returns elements with isInViewport flag when a viewport is available.
 */
export const ListElementsParamsSchema = z.object({
  filter: FilterParamsSchema.optional(),
}).strict();

export type ListElementsParams = z.infer<typeof ListElementsParamsSchema>;

/**
 * Zod schema for viewport in response (includes sourceUserId)
 */
export const UsedViewportSchema = ViewportSchema.extend({
  sourceUserId: z.string().optional(),
});

export type UsedViewport = z.infer<typeof UsedViewportSchema>;

/**
 * Zod schema for list_elements response
 */
export const ListElementsResponseSchema = z.object({
  elements: z.array(
    z
      .any()
      .transform((el) => el as ExcalidrawElement & { isInViewport: boolean })
  ),
  count: z.number(),
  usedViewport: UsedViewportSchema.optional(),
});

export type ListElementsResponse = {
  elements: Array<ExcalidrawElement & { isInViewport: boolean }>;
  count: number;
  usedViewport?: UsedViewport;
};

/**
 * Internal API request body (includes roomId in path, not body)
 */
export type InternalListElementsRequest = ListElementsParams;

/**
 * Error codes for list_elements tool
 */
export enum ListElementsErrorCode {
  NO_VIEWPORT_AVAILABLE = 'NO_VIEWPORT_AVAILABLE',
  ROOM_NOT_READY = 'ROOM_NOT_READY',
  INVALID_PARAMS = 'INVALID_PARAMS',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  FORBIDDEN = 'FORBIDDEN',
}

/**
 * Error response structure
 */
export interface ListElementsError {
  code: ListElementsErrorCode;
  message: string;
  details?: any;
}

/**
 * Tool description for MCP/OpenAI registration
 */
export const TOOL_DESCRIPTION =
  'List canvas elements; apply filters (ids, type, tags, textContains). ' +
  'Each element is annotated with isInViewport.';

/**
 * JSON Schema for MCP tool registration
 * Note: This matches the Zod schema but in JSON Schema format for MCP protocol
 */
export const TOOL_JSON_SCHEMA = {
  type: 'object',
  properties: {
    filter: {
      type: 'object',
      properties: {
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Filter by specific element IDs',
        },
        type: {
          type: 'array',
          items: { type: 'string' },
          description: 'Filter by element types (e.g., "rectangle", "text", "diamond")',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Filter by element tags (case-insensitive)',
        },
        textContains: {
          type: 'string',
          description: 'Filter elements containing this text (case-insensitive)',
        },
      },
      required: ['ids', 'type', 'tags', 'textContains'],
      additionalProperties: false,
      description: 'Optional filters object. All properties are optional.',
    },
  },
  additionalProperties: false,
} as const;


