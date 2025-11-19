import {
  TOOL_NAME,
  TOOL_VERSION,
  TOOL_DESCRIPTION,
  TOOL_JSON_SCHEMA,
  ListElementsParamsSchema,
  ListElementsErrorCode,
} from '@embraceboard/mcp-contracts';
import { LlmInternalClient } from '../clients/llm-internal-client';
import { logger } from '../logger';
import { getCurrentRoomId } from '../room-context';

/**
 * List Elements MCP Tool Handler
 *
 * Registers the list_elements tool with MCP protocol and handles tool calls
 * by forwarding them to llm-service internal API
 */
export class ListElementsTool {
  constructor(
    private readonly defaultRoomId: string | undefined,
    private llmClient: LlmInternalClient
  ) {}

  /**
   * Get tool definition for MCP registration
   */
  getDefinition() {
    return {
      name: TOOL_NAME,
      description: TOOL_DESCRIPTION,
      inputSchema: TOOL_JSON_SCHEMA,
    };
  }

  /**
   * Handle tool call
   */
  async handle(args: unknown): Promise<any> {
    const currentContextRoomId = getCurrentRoomId();
    const effectiveRoomId = currentContextRoomId || this.defaultRoomId;

    logger.info('list_elements tool called', {
      toolVersion: TOOL_VERSION,
      roomId: effectiveRoomId,
    });

    try {
      // Validate parameters using Zod schema
      const params = ListElementsParamsSchema.parse(args);

      if (!effectiveRoomId) {
        return {
          isError: true,
          content: [{ type: 'text', text: 'roomId is required to call list_elements' }],
        };
      }

      logger.debug('list_elements params validated', {
        hasFilter: !!params.filter,
      });

      // Call llm-service internal API
      const response = await this.llmClient.listElements(effectiveRoomId, params);

      logger.info('list_elements tool success', {
        count: response.count,
        hasUsedViewport: !!response.usedViewport,
      });

      return response;
    } catch (error: any) {
      logger.error('list_elements tool error', {
        error: error.message,
        code: error.code,
      });

      // Return error in MCP format
      return this.formatError(error);
    }
  }

  /**
   * Format error for MCP response
   */
  private formatError(error: any): { isError: true; content: Array<{ type: 'text'; text: string }> } {
    let message: string;

    // Map error codes to user-friendly messages
    if (error.code) {
      switch (error.code as ListElementsErrorCode) {
        case ListElementsErrorCode.NO_VIEWPORT_AVAILABLE:
          message =
            'No viewport available. Open the canvas so your viewport can be captured, or provide one explicitly.';
          break;
        case ListElementsErrorCode.ROOM_NOT_READY:
          message =
            'Canvas room is not ready. The bot may not have joined yet, or the room does not exist. ' +
            'Please ensure the canvas is open and the bot has been invited.';
          break;
        case ListElementsErrorCode.INVALID_PARAMS:
          message = `Invalid parameters: ${error.message}`;
          break;
        case ListElementsErrorCode.FORBIDDEN:
          message = 'Authentication failed. Please check your configuration.';
          break;
        case ListElementsErrorCode.INTERNAL_ERROR:
        default:
          message = `Internal error: ${error.message}`;
          break;
      }
    } else {
      message = error.message || 'Unknown error occurred';
    }

    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: message,
        },
      ],
    };
  }
}
