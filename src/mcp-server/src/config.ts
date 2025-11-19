import 'dotenv/config';

/**
 * MCP Server Configuration
 *
 * Configuration is loaded from:
 * 1. Environment variables
 * 2. CLI arguments (--room-id)
 */

export interface McpServerConfig {
  roomId?: string;
  llmInternalBaseUrl: string;
  llmInternalToken: string;
  llmInternalTimeoutMs: number;
  logLevel: string;
  httpPort?: number;
}

/**
 * Parse roomId from CLI arguments
 * Supports full URL fragment: "90af65367ee9ffcfadad,jSmqkew7B5YufU2RsGwjlQ" → "90af65367ee9ffcfadad"
 * Or just roomId: "90af65367ee9ffcfadad"
 */
export function parseRoomIdArg(args: string[]): string | undefined {
  const roomIdIndex = args.indexOf('--room-id');
  if (roomIdIndex === -1 || roomIdIndex === args.length - 1) {
    return undefined;
  }

  const roomIdArg = args[roomIdIndex + 1];

  // If it contains a comma, extract the portion before it (roomId part)
  // Format: roomId,roomKey
  if (roomIdArg.includes(',')) {
    return roomIdArg.split(',')[0];
  }

  return roomIdArg;
}

/**
 * Load and validate configuration
 */
export function loadConfig(): McpServerConfig {
  // Parse CLI arguments
  const roomId = parseRoomIdArg(process.argv);

  // Load environment variables
  const llmInternalBaseUrl = process.env.LLM_INTERNAL_BASE_URL;
  const llmInternalToken = process.env.LLM_INTERNAL_TOKEN;

  if (!llmInternalBaseUrl) {
    console.error('Error: LLM_INTERNAL_BASE_URL environment variable is required');
    process.exit(1);
  }

  if (!llmInternalToken) {
    console.error('Error: LLM_INTERNAL_TOKEN environment variable is required');
    process.exit(1);
  }

  const config: McpServerConfig = {
    roomId,
    llmInternalBaseUrl,
    llmInternalToken,
    llmInternalTimeoutMs: parseInt(process.env.LLM_INTERNAL_TIMEOUT_MS || '2000', 10),
    logLevel: process.env.LOG_LEVEL || 'info',
    httpPort: process.env.MCP_HTTP_PORT ? parseInt(process.env.MCP_HTTP_PORT, 10) : undefined,
  };

  return config;
}
