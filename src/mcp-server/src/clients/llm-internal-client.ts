import {
  ListElementsParams,
  ListElementsResponse,
  ListElementsErrorCode,
} from '@embraceboard/mcp-contracts';
import { logger } from '../logger';

/**
 * HTTP client for llm-service internal API
 * Handles authentication, timeouts, and error mapping
 */
export class LlmInternalClient {
  constructor(
    private baseUrl: string,
    private token: string,
    private timeoutMs: number = 2000
  ) {}

  /**
   * Call list-elements internal API
   * POST /internal/bot/:roomId/list-elements
   */
  async listElements(
    roomId: string,
    params: ListElementsParams
  ): Promise<ListElementsResponse> {
    const url = `${this.baseUrl}/internal/bot/${roomId}/list-elements`;
    const startTime = Date.now();

    try {
      logger.debug('Calling llm-service internal API', {
        url,
        filterKeys: params.filter ? Object.keys(params.filter) : [],
      });

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': this.token,
        },
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const duration = Date.now() - startTime;

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        logger.error('llm-service internal API error', {
          status: response.status,
          statusText: response.statusText,
          body: errorBody,
          duration,
        });

        // Map HTTP status codes to error codes
        throw this.mapHttpError(response.status, errorBody);
      }

      const data = (await response.json()) as ListElementsResponse;

      logger.info('llm-service internal API success', {
        count: data.count,
        hasUsedViewport: !!data.usedViewport,
        duration,
      });

      return data;
    } catch (error: any) {
      const duration = Date.now() - startTime;

      if (error.name === 'AbortError') {
        logger.error('llm-service internal API timeout', { duration, timeoutMs: this.timeoutMs });
        throw new Error(`Request timeout after ${this.timeoutMs}ms`);
      }

      // If it's already our custom error, rethrow
      if (error.code && Object.values(ListElementsErrorCode).includes(error.code)) {
        throw error;
      }

      // Network or other errors
      logger.error('llm-service internal API request failed', {
        error: error.message,
        duration,
      });
      throw new Error(`Failed to connect to llm-service: ${error.message}`);
    }
  }

  /**
   * Map HTTP status codes to MCP error codes
   */
  private mapHttpError(status: number, body: string): Error & { code: ListElementsErrorCode } {
    let code: ListElementsErrorCode;
    let message: string;

    switch (status) {
      case 401:
      case 403:
        code = ListElementsErrorCode.FORBIDDEN;
        message = 'Authentication failed with llm-service';
        break;
      case 404:
        code = ListElementsErrorCode.ROOM_NOT_READY;
        message = 'Bot not ready or room not found';
        break;
      case 409:
        code = ListElementsErrorCode.NO_VIEWPORT_AVAILABLE;
        message = 'No viewport available for scope=viewport';
        break;
      case 422:
        code = ListElementsErrorCode.INVALID_PARAMS;
        message = 'Invalid parameters';
        break;
      case 500:
      default:
        code = ListElementsErrorCode.INTERNAL_ERROR;
        message = 'Internal server error';
        break;
    }

    // Try to extract more details from body
    try {
      const parsed = JSON.parse(body);
      if (parsed.error || parsed.message) {
        message = parsed.error || parsed.message;
      }
    } catch {
      // Body is not JSON, use default message
    }

    const error = new Error(message) as Error & { code: ListElementsErrorCode };
    error.code = code;
    return error;
  }
}
