import { z } from 'zod';

/**
 * Tool version - bump on breaking changes
 */
export const CREATE_MINDMAP_TOOL_VERSION = '1.0.0';

/**
 * Tool name constant
 */
export const CREATE_MINDMAP_TOOL = 'create_mindmap';

/**
 * Zod schema for create_mindmap parameters
 */
export const CreateMindmapParamsSchema = z.object({
  mermaid: z.string().min(1).describe('Mermaid mindmap syntax (e.g., "mindmap\\n  root\\n    child")'),
}).strict();

export type CreateMindmapParams = z.infer<typeof CreateMindmapParamsSchema>;

/**
 * Zod schema for create_mindmap response
 */
export const CreateMindmapResponseSchema = z.object({
  success: z.boolean(),
  elementIds: z.array(z.string()),
  nodeCount: z.number(),
  edgeCount: z.number(),
  error: z.object({
    code: z.string(),
    message: z.string(),
  }).optional(),
});

export type CreateMindmapResponse = z.infer<typeof CreateMindmapResponseSchema>;

/**
 * Error codes for create_mindmap tool
 */
export enum CreateMindmapErrorCode {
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
export const CREATE_MINDMAP_TOOL_DESCRIPTION =
  'Create a single mindmap on the canvas from Mermaid mindmap syntax. ' +
  'CRITICAL: Call this tool EXACTLY ONCE per mindmap you want to create. ' +
  'Only call it multiple times if the user explicitly asked for multiple mindmaps/outputs. ' +
  'Do NOT retry after success. The mindmap appears immediately on the canvas. ' +
  'By default, use simple, relevant emoji for main branches to improve scanability (e.g., "💡 Ideas", "📁 Projects"), unless the user asked for no emoji. ' +
  'Use emoji directly in labels; do NOT use "::icon(...)" (it will be ignored). ' +
  'Supports indentation-based Mermaid mindmaps. Root required, children defined with "*", "**", "-" or indentation.';

/**
 * JSON Schema for tool registration
 */
export const CREATE_MINDMAP_JSON_SCHEMA = {
  type: 'object',
  properties: {
    mermaid: {
      type: 'string',
      description: `Mermaid mindmap syntax. Must start with "mindmap" on the first non-comment line.

SYNTAX RULES:
- First non-comment line MUST be: "mindmap"
- Root node required (single root)
- Children can be declared with "*"/"**"/"-" prefixes or indentation (tabs treated as 2 spaces)
- Optional icons via "::icon(...)" after the label (text-only rendering)
- Lines starting with "%%" are comments

EXAMPLE:
mindmap
  🌱 Root
    💡 Child One
    📁 Child Two
      ⭐ Grandchild

REQUIREMENTS:
- At least one node under the mindmap declaration
- No skipping levels (cannot jump from level 1 to level 3 without a level 2 parent)
- Labels must be non-empty after removing markers/icons
- Emoji: by default, use a few simple emoji on key branches; keep them consistent and avoid overuse
- Icons: use emoji directly in text; "::icon(...)" is ignored`,
      minLength: 1,
      // Allow optional leading blank lines and Mermaid comments (%% ...) before the mindmap declaration.
      // Note: JSON Schema patterns don't support flags; use a character class for case-insensitive "mindmap".
      pattern: '^(?:\\s*(?:%%.*)?\\n)*\\s*[Mm]indmap\\b',
    },
  },
  required: ['mermaid'],
  additionalProperties: false,
} as const;
