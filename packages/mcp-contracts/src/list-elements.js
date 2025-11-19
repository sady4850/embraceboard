"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOOL_JSON_SCHEMA = exports.TOOL_DESCRIPTION = exports.ListElementsErrorCode = exports.ListElementsResponseSchema = exports.UsedViewportSchema = exports.ListElementsParamsSchema = exports.ViewportSchema = exports.FilterParamsSchema = exports.TOOL_NAME = exports.TOOL_VERSION = void 0;
const zod_1 = require("zod");
/**
 * Tool version - bump on breaking changes
 */
exports.TOOL_VERSION = '1.0.0';
/**
 * Tool name constant
 */
exports.TOOL_NAME = 'list_elements';
/**
 * Zod schema for filter parameters
 */
exports.FilterParamsSchema = zod_1.z.object({
    ids: zod_1.z.array(zod_1.z.string()).optional(),
    type: zod_1.z.array(zod_1.z.string()).optional(),
    tags: zod_1.z.array(zod_1.z.string()).optional(),
    textContains: zod_1.z.string().optional(),
}).strict();
/**
 * Zod schema for viewport parameter
 */
exports.ViewportSchema = zod_1.z.object({
    x: zod_1.z.number(),
    y: zod_1.z.number(),
    width: zod_1.z.number(),
    height: zod_1.z.number(),
    zoom: zod_1.z.number().optional(),
}).strict();
/**
 * Zod schema for list_elements parameters (tool call)
 * Note: roomId is NOT included - it's provided via configuration or context
 * Scope removed: tool always returns elements with isInViewport flag when a viewport is available.
 */
exports.ListElementsParamsSchema = zod_1.z.object({
    filter: exports.FilterParamsSchema.optional(),
}).strict();
/**
 * Zod schema for viewport in response (includes sourceUserId)
 */
exports.UsedViewportSchema = exports.ViewportSchema.extend({
    sourceUserId: zod_1.z.string().optional(),
});
/**
 * Zod schema for list_elements response
 */
exports.ListElementsResponseSchema = zod_1.z.object({
    elements: zod_1.z.array(zod_1.z
        .any()
        .transform((el) => el)),
    count: zod_1.z.number(),
    usedViewport: exports.UsedViewportSchema.optional(),
});
/**
 * Error codes for list_elements tool
 */
var ListElementsErrorCode;
(function (ListElementsErrorCode) {
    ListElementsErrorCode["NO_VIEWPORT_AVAILABLE"] = "NO_VIEWPORT_AVAILABLE";
    ListElementsErrorCode["ROOM_NOT_READY"] = "ROOM_NOT_READY";
    ListElementsErrorCode["INVALID_PARAMS"] = "INVALID_PARAMS";
    ListElementsErrorCode["INTERNAL_ERROR"] = "INTERNAL_ERROR";
    ListElementsErrorCode["FORBIDDEN"] = "FORBIDDEN";
})(ListElementsErrorCode || (exports.ListElementsErrorCode = ListElementsErrorCode = {}));
/**
 * Tool description for MCP/OpenAI registration
 */
exports.TOOL_DESCRIPTION = 'List canvas elements; apply filters (ids, type, tags, textContains). ' +
    'Each element is annotated with isInViewport.';
/**
 * JSON Schema for MCP tool registration
 * Note: This matches the Zod schema but in JSON Schema format for MCP protocol
 */
exports.TOOL_JSON_SCHEMA = {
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
            required: [],
            additionalProperties: false,
            description: 'Optional filters object. All properties are optional.',
        },
    },
    additionalProperties: false,
};
