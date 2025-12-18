import { z } from 'zod';

/**
 * Tool version - bump on breaking changes
 */
export const CREATE_KANBAN_TOOL_VERSION = '1.0.0';

/**
 * Tool name constant
 */
export const CREATE_KANBAN_TOOL = 'create_kanban';

/**
 * Zod schema for create_kanban parameters
 */
export const CreateKanbanParamsSchema = z
  .object({
    mermaid: z
      .string()
      .min(1)
      .describe('Mermaid kanban syntax (e.g., "kanban\\n  section Todo\\n    Task 1")'),
  })
  .strict();

export type CreateKanbanParams = z.infer<typeof CreateKanbanParamsSchema>;

/**
 * Zod schema for create_kanban response
 */
export const CreateKanbanResponseSchema = z.object({
  success: z.boolean(),
  elementIds: z.array(z.string()),
  nodeCount: z.number(),
  edgeCount: z.number(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
    })
    .optional(),
});

export type CreateKanbanResponse = z.infer<typeof CreateKanbanResponseSchema>;

/**
 * Error codes for create_kanban tool
 */
export enum CreateKanbanErrorCode {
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
export const CREATE_KANBAN_TOOL_DESCRIPTION =
  'Create a single kanban board on the canvas from Mermaid syntax. ' +
  'CRITICAL: Call this tool EXACTLY ONCE per kanban board you want to create. ' +
  'Only call it multiple times if the user explicitly asked for multiple boards/outputs. ' +
  'Do NOT retry after success. The kanban board appears immediately on the canvas. ' +
  'Supports Mermaid kanban with "kanban", optional "title ...", "section ..." columns, and card lines under sections. ' +
  'By default, use simple, relevant emoji in the title and column headers (and optionally key cards) to improve scanability, unless the user asked for no emoji. ' +
  'Use emoji directly in labels; do NOT use "::icon(...)" (it will be ignored).';

/**
 * JSON Schema for tool registration
 */
export const CREATE_KANBAN_JSON_SCHEMA = {
  type: 'object',
  properties: {
    mermaid: {
      type: 'string',
      description: `Mermaid kanban syntax. Must start with "kanban" on the first non-comment/non-fence line.

SYNTAX RULES (v1):
- First meaningful line MUST be: "kanban"
- Optional: "title <text>" (only once)
- Columns MUST be declared as: "section <column title>"
- Cards are lines under the most recent section (indentation optional; optional leading "-" ignored)
- Lines starting with "%%" are comments
- Lines starting with "\`\`\`" are treated as code fences and ignored
- Icons: use emoji directly in text; "::icon(...)" is ignored

EXAMPLE:
kanban
  title 🚀 Project Board
  section 📥 Todo
    🔎 Research API
    - 🧩 Draft schema
  section ✅ Done
    🎉 Ship

REQUIREMENTS:
- At least one section required
- Cards cannot appear before the first section
- Unknown directives are not supported in v1`,
      minLength: 1,
      // Allow leading blank lines, Mermaid comments (%% ...), and code fences (``` ...) before the kanban declaration.
      pattern: '^(?:\\s*(?:(?:%%.*)|(?:```.*))?\\s*\\n)*\\s*[Kk]anban\\b',
    },
  },
  required: ['mermaid'],
  additionalProperties: false,
} as const;
