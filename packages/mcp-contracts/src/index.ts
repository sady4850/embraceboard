/**
 * @embraceboard/mcp-contracts
 *
 * Shared contracts for MCP tools - single source of truth
 * Imported by both mcp-server and llm-service
 */

// Re-export everything from list-elements contract
export * from './list-elements';

// Re-export Excalidraw types
export * from './excalidraw-types';

// Version info
export const CONTRACTS_VERSION = '1.0.0';
