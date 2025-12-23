import fs from 'fs';
import path from 'path';
import { zodTextFormat } from 'openai/helpers/zod';
import { openai } from './openai.service';
import type { PlannerResponse } from '../types/planner';
import { PlannerResponseSchema } from '../types/planner';
import { planStore } from './plan-store';
import { getAllToolNames, getToolMetadata, isValidTool } from '../tool-registry';
import { SNAPSHOT_TOOL_VIEW } from '../contracts';

const plannerPromptTemplate = readPlannerPrompt();

function readPlannerPrompt(): string {
  const candidatePaths = [
    path.resolve(__dirname, '../prompts/planner-system.md'),
    path.resolve(__dirname, '../../prompts/planner-system.md'),
    path.resolve(process.cwd(), 'src/llm-service/prompts/planner-system.md'),
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, 'utf-8');
    }
  }

  throw new Error('planner-system.md prompt file not found');
}

export interface PlanMessageOptions {
  plannerModel?: string;
  history?: Array<{ role: 'user' | 'assistant' | 'system' | 'tool'; content: string; name?: string }>;
}

export class PlannerServiceError extends Error {
  constructor(message: string, public details?: unknown) {
    super(message);
    this.name = 'PlannerServiceError';
  }
}

export interface PlanMessageResult {
  planId: string;
  plan: PlannerResponse;
  modelUsed: string;
  rawTools: string[];
  droppedTools: string[];
  usage?: {
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
  };
}

export async function planMessage(message: string, options?: PlanMessageOptions): Promise<PlanMessageResult> {
  const instructions = buildPlannerInstructions();
  const model = options?.plannerModel || process.env.OPENAI_RESPONSES_MODEL_PLAN || 'gpt-4o-mini';

  // Build input messages: history + current message
  // Convert tool turns into assistant content so tool outputs still inform planning.
  // Responses API supports: user | assistant | system.
  const history = options?.history || [];
  const normalizedHistory: Array<{ role: 'user' | 'assistant' | 'system'; content: string }> = history.flatMap((m) => {
    if (m.role === 'tool') {
      const name = m.name ? ` "${m.name}"` : '';
      return [{ role: 'assistant' as const, content: `Tool${name} result: ${m.content}` }];
    }
    if (m.role === 'user' || m.role === 'assistant' || m.role === 'system') {
      return [{ role: m.role, content: m.content }];
    }
    return [];
  });

  const inputMessages = [
    ...normalizedHistory,
    { role: 'user' as const, content: message }
  ];

  try {
    const response = await openai.responses.parse({
      model,
      instructions,
      input: inputMessages,
      text: {
        format: zodTextFormat(PlannerResponseSchema as any, 'planner_response'),
      },
    });

    const parsed = response.output_parsed;
    if (!parsed) {
      throw new PlannerServiceError('Planner returned no structured output');
    }

    const rawTools = Array.isArray(parsed.tools) ? parsed.tools : [];
    const { validTools, droppedTools } = filterValidTools(rawTools);

    const normalizedPlan: PlannerResponse = {
      ...parsed,
      reasoningMode: parsed.reasoningMode ?? undefined,
      tools: validTools,
    };

    const finalPlan = applyAlwaysIncludeViewSnapshot(normalizedPlan);
    const { planId } = planStore.create(finalPlan);
    return {
      planId,
      plan: finalPlan,
      modelUsed: model,
      rawTools,
      droppedTools,
      usage: response.usage ? {
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        total_tokens: response.usage.total_tokens,
      } : undefined,
    };
  } catch (error: any) {
    if (error instanceof PlannerServiceError) throw error;
    throw new PlannerServiceError(error?.message || 'Planner API error', {
      status: error?.status,
      stack: error?.stack,
    });
  }
}

function buildPlannerInstructions(): string {
  const toolCatalog = renderToolCatalog();
  return plannerPromptTemplate.replace('{{TOOL_CATALOG}}', toolCatalog);
}

function renderToolCatalog(): string {
  const toolNames = getAllToolNames();
  if (!toolNames.length) {
    return '- No tools available.';
  }

  return toolNames
    .map((toolName) => {
      const metadata = getToolMetadata(toolName);
      if (!metadata) return `- ${toolName}`;
      return `- ${metadata.name}: ${metadata.description}`;
    })
    .join('\n');
}

interface FilteredTools {
  validTools: string[];
  droppedTools: string[];
}

function filterValidTools(tools: string[] | undefined): FilteredTools {
  if (!Array.isArray(tools) || !tools.length) {
    return { validTools: [], droppedTools: [] };
  }

  return tools.reduce<FilteredTools>(
    (acc, toolName) => {
      if (isValidTool(toolName)) {
        acc.validTools.push(toolName);
      } else {
        acc.droppedTools.push(toolName);
        console.warn(`[planner] Dropping unknown tool "${toolName}" from planner response`);
      }
      return acc;
    },
    { validTools: [], droppedTools: [] },
  );
}

function applyAlwaysIncludeViewSnapshot(plan: PlannerResponse): PlannerResponse {
  if (!isValidTool(SNAPSHOT_TOOL_VIEW)) return plan;

  const tools = Array.isArray(plan.tools) ? plan.tools : [];
  const nextTools = tools.includes(SNAPSHOT_TOOL_VIEW) ? tools : [...tools, SNAPSHOT_TOOL_VIEW];

  return {
    ...plan,
    tools: nextTools,
    needsSnapshot: true,
    snapshotResolution: plan.snapshotResolution ?? 'low',
  };
}
