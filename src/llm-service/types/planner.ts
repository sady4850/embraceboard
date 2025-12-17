import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

export const REASONING_MODES = ['none', 'low', 'medium', 'high'] as const;
export const ReasoningModeEnum = z.enum(REASONING_MODES);
export type ReasoningMode = z.infer<typeof ReasoningModeEnum>;
export const DEFAULT_REASONING_MODE: ReasoningMode = 'none';

export function normalizeReasoningMode(value?: string | null): ReasoningMode | undefined {
  if (!value) return undefined;
  const normalized = value.trim().toLowerCase();
  return (REASONING_MODES as readonly string[]).includes(normalized)
    ? (normalized as ReasoningMode)
    : undefined;
}

export const PlannerResponseSchema = z.object({
  summary: z.string(),
  tools: z.array(z.string()),
  confidence: z.enum(['low', 'medium', 'high']).optional().nullable(),
  reasoningMode: ReasoningModeEnum.optional().nullable(),
  needsSnapshot: z.boolean().optional().nullable(),
  snapshotResolution: z.enum(['low', 'high']).optional().nullable(),
});

export type PlannerResponse = z.infer<typeof PlannerResponseSchema>;

// JSON schema for use with OpenAI Responses `response_format: { type: 'json_schema', json_schema: { ... } }`
const fullPlannerSchema = zodToJsonSchema(PlannerResponseSchema as any, {
  name: 'PlannerResponse',
}) as unknown;

const extractPlannerDefinition = () => {
  if (
    typeof fullPlannerSchema === 'object' &&
    fullPlannerSchema !== null &&
    'definitions' in fullPlannerSchema &&
    fullPlannerSchema.definitions &&
    typeof fullPlannerSchema.definitions === 'object' &&
    'PlannerResponse' in fullPlannerSchema.definitions
  ) {
    return fullPlannerSchema.definitions.PlannerResponse as Record<string, unknown>;
  }
  return fullPlannerSchema as Record<string, unknown>;
};

export const PlannerResponseJson = extractPlannerDefinition();
