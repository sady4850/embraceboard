#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import http from 'node:http';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { CONTRACTS_VERSION } from '@embraceboard/mcp-contracts';
import { loadConfig } from './config';
import { logger } from './logger';
import { LlmInternalClient } from './clients/llm-internal-client';
import { ListElementsTool } from './tools/list-elements-tool';
import { roomContext } from './room-context';

/**
 * MCP Server for EmbraceBoard Canvas
 *
 * Provides list_elements tool to query canvas elements via llm-service internal API
 * Phase 1: Room-scoped (single roomId configured at startup)
 */

async function main() {
  // Load configuration
  const config = loadConfig();
  logger.setLevel(config.logLevel as any);

  logger.info('Starting MCP server', {
    roomId: config.roomId || 'dynamic',
    llmBaseUrl: config.llmInternalBaseUrl,
    contractsVersion: CONTRACTS_VERSION,
  });

  // Initialize clients
  const llmClient = new LlmInternalClient(
    config.llmInternalBaseUrl,
    config.llmInternalToken,
    config.llmInternalTimeoutMs
  );

  // Initialize tools
  const listElementsTool = new ListElementsTool(config.roomId, llmClient);

  // Create MCP server
  const server = new Server(
    {
      name: '@embraceboard/mcp-server',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // Register tool list handler
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    logger.debug('Listing tools');
    return {
      tools: [listElementsTool.getDefinition()],
    };
  });

  // Register tool call handler
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const handleCall = async () => {
      const { name, arguments: args } = request.params;

      logger.info('Tool called', { toolName: name });

      if (name === 'list_elements') {
        const result = await listElementsTool.handle(args || {});

        // If it's an error response, return it as-is
        if (result.isError) {
          return result;
        }

        // Return successful result
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      // Unknown tool
      logger.warn('Unknown tool called', { toolName: name });
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Unknown tool: ${name}`,
          },
        ],
      };
    };

    if (config.roomId) {
      return roomContext.run({ roomId: config.roomId }, handleCall);
    }
    return handleCall();
  });

  // Start server with stdio transport
  const stdioTransport = new StdioServerTransport();
  await server.connect(stdioTransport);

  // Optionally start streamable HTTP transport if configured
  if (config.httpPort) {
    const httpTransport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    await server.connect(httpTransport);

    const httpServer = http.createServer((req, res) => {
      const processRequest = async () => {
        const headerRoomId = (req.headers['x-room-id'] as string | undefined)?.trim();

        if (!config.roomId) {
          if (!headerRoomId) {
            logger.warn('MCP HTTP request missing X-Room-Id header');
            res.statusCode = 400;
            res.end('X-Room-Id header is required');
            return;
          }
          logger.info('MCP HTTP request room detected', { roomId: headerRoomId });
        } else if (!req.headers['x-room-id']) {
          (req as any).headers['x-room-id'] = config.roomId;
        }

        const ctxRoomId = config.roomId ?? headerRoomId;
        const runHandler = () =>
          httpTransport.handleRequest(req as any, res as any).catch((error: any) => {
            logger.error('MCP HTTP request failed', { error: error.message });
            res.statusCode = 500;
            res.end('Internal MCP server error');
          });

        if (ctxRoomId) {
          await roomContext.run({ roomId: ctxRoomId }, runHandler);
        } else {
          await runHandler();
        }
      };

      processRequest().catch((error) => {
        logger.error('MCP HTTP handler error', { error: error.message });
        if (!res.headersSent) {
          res.statusCode = 500;
          res.end('Internal MCP server error');
        }
      });
    });

    httpServer.listen(config.httpPort, () => {
      logger.info('MCP HTTP transport started', {
        port: config.httpPort,
        roomId: config.roomId,
      });
    });
  }

  logger.info('MCP server started successfully', {
    roomId: config.roomId,
    transport: config.httpPort ? 'stdio+http' : 'stdio',
  });

  // Handle shutdown gracefully
  process.on('SIGINT', async () => {
    logger.info('Shutting down MCP server');
    await server.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.info('Shutting down MCP server');
    await server.close();
    process.exit(0);
  });
}

// Run server
main().catch((error) => {
  logger.error('Fatal error', { error: error.message, stack: error.stack });
  process.exit(1);
});
