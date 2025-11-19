import { TOOL_DESCRIPTION, TOOL_NAME, TOOL_JSON_SCHEMA } from '@embraceboard/mcp-contracts';

export type RegisteredToolName = typeof TOOL_NAME;

export interface RegisteredTool {
  name: RegisteredToolName;
  description: string;
  requiresRoomContext: boolean;
  schema: Record<string, unknown>;
}

const TOOL_REGISTRY: Record<RegisteredToolName, RegisteredTool> = {
  [TOOL_NAME]: {
    name: TOOL_NAME,
    description: TOOL_DESCRIPTION,
    requiresRoomContext: true,
    schema: TOOL_JSON_SCHEMA as Record<string, unknown>,
  },
};

export function isValidTool(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(TOOL_REGISTRY, name);
}

export function getAllToolNames(): RegisteredToolName[] {
  return Object.keys(TOOL_REGISTRY) as RegisteredToolName[];
}

export function getToolMetadata(name: RegisteredToolName): RegisteredTool | undefined {
  return TOOL_REGISTRY[name];
}
