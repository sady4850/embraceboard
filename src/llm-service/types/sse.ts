import type { Response } from 'express';

type ToolCallStartData = {
  toolName: string;
  args: unknown;
};

type ToolCallResultData = {
  toolName: string;
  result: unknown;
};

type TokenData = { content: string };
type ErrorData = { code: string; message: string };
type WarningData = { message: string };
type UsageData = { usage?: any; responseId?: string };

export type SSEEvent =
  | { event: 'executionStart' }
  | { event: 'toolCallStart'; data: ToolCallStartData }
  | { event: 'toolCallResult'; data: ToolCallResultData }
  | { event: 'token'; data: TokenData }
  | { event: 'usage'; data: UsageData }
  | { event: 'done' }
  | { event: 'error'; data: ErrorData }
  | { event: 'warning'; data: WarningData };

export function sendSSE(res: Response, event: SSEEvent): void {
  const payload = 'data' in event ? event.data ?? {} : {};
  res.write(`event: ${event.event}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}
