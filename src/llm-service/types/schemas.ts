import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { PlannerResponseSchema } from './planner';

export const ErrorCode = z.enum([
  'MISSING_TOKEN',
  'INVALID_TOKEN',
  'MISSING_STREAM_TOKEN',
  'INVALID_STREAM_TOKEN',
  'FORBIDDEN',
  'ACCESS_RESTRICTED',
  'RATE_LIMITED',
  'PROVIDER_ERROR',
  'BAD_REQUEST',
  'STREAM_NOT_FOUND',
  'STREAM_EXPIRED',
  'VALIDATION_ERROR',
  'INTERNAL_ERROR',
  'SNAPSHOT_TOO_LARGE',
  'MESSAGE_TOO_LONG',
  'TOO_MANY_ELEMENTS'
]);

const MAX_MESSAGE_LENGTH = 10_000;
const MAX_SNAPSHOT_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_CANVAS_ELEMENTS = 50;

export const PlanRequestSchema = z.object({
  message: z.string().min(1).max(MAX_MESSAGE_LENGTH),
  sessionId: z.string().default('default'),
  plannerModel: z.string().optional(),
  history: z.array(z.object({
    role: z.enum(['user', 'assistant', 'system', 'tool']).default('user'),
    content: z.string(),
    name: z.string().optional(), // tool name if role === 'tool'
  })).optional(),
});

const base64SizeUnder = (val: string, maxBytes: number) => {
  const padding = val.endsWith('==') ? 2 : val.endsWith('=') ? 1 : 0;
  const bytes = Math.ceil((val.length * 3) / 4) - padding;
  return bytes <= maxBytes;
};

export const ExecuteRequestSchema = z
  .object({
    planId: z.string().optional(),
    plan: PlannerResponseSchema.optional(),
    message: z.string().min(1).max(MAX_MESSAGE_LENGTH),
    sessionId: z.string().default('default'),
    executorModel: z.string().optional(),
    viewerUserId: z.string().optional(),
    canvasContext: z
      .object({
        elements: z.array(z.any()).max(MAX_CANVAS_ELEMENTS),
        selection: z.object({
          selectedElementIds: z.record(z.boolean()),
          count: z.number(),
        }),
      })
      .optional(),
    snapshots: z
      .object({
        fullCanvas: z
          .string()
          .refine((v) => base64SizeUnder(v, MAX_SNAPSHOT_SIZE), {
            message: `Snapshot must be less than ${MAX_SNAPSHOT_SIZE} bytes`,
          })
          .optional(),
        selection: z
          .string()
          .refine((v) => base64SizeUnder(v, MAX_SNAPSHOT_SIZE), {
            message: `Selection snapshot must be less than ${MAX_SNAPSHOT_SIZE} bytes`,
          })
          .optional(),
        thumbnail: z
          .string()
          .refine((v) => base64SizeUnder(v, MAX_SNAPSHOT_SIZE), {
            message: `Thumbnail must be less than ${MAX_SNAPSHOT_SIZE} bytes`,
          })
          .optional(),
        thumbnailHash: z.string().optional(),
      })
      .optional(),
    roomId: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const hasPlanId = typeof data.planId === 'string' && data.planId.length > 0;
    const hasPlan = !!data.plan;

    if (hasPlanId === hasPlan) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['plan'],
        message: 'Provide exactly one of planId or plan',
      });
    }

    const hasCanvasPayload = !!data.canvasContext;
    const referencesRoom = !!data.roomId;
    if ((hasCanvasPayload || referencesRoom) && !data.roomId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['roomId'],
        message: 'roomId is required for canvas sessions',
      });
    }
  });

export const RegisterAIRequestSchema = z.object({
  roomId: z.string().min(1),
  roomKey: z.string().min(1),
  username: z.string().min(1).default('AI Assistant').optional()
});

export function validateRequest(schema: z.ZodSchema) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      (req as any).body = schema.parse(req.body);
      next();
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          error: 'Request validation failed',
          requestId: (req as any).id,
          details: { issues: err.errors.map((e) => ({ path: e.path.join('.'), message: e.message })) }
        });
      }
      next(err);
    }
  };
}
