import { z } from 'zod';
import type { Viewport } from './excalidraw-types';

export const SNAPSHOT_TOOL_VIEW = 'get_view_snapshot';
export const SNAPSHOT_TOOL_CANVAS = 'get_canvas_snapshot';
export const SNAPSHOT_TOOL_SELECTION = 'get_selection_snapshot';

export const SnapshotTypeSchema = z.enum(['viewport', 'canvas', 'selection']);
export type SnapshotType = z.infer<typeof SnapshotTypeSchema>;

export const SnapshotResolutionSchema = z.enum(['low', 'high']);
export type SnapshotResolution = z.infer<typeof SnapshotResolutionSchema>;

export const SnapshotBoundsSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  zoom: z.number().optional(),
}).strict();
export type SnapshotBounds = z.infer<typeof SnapshotBoundsSchema>;

export const SnapshotHashStatusSchema = z.enum(['new', 'unchanged', 'skipped']);
export type SnapshotHashStatus = z.infer<typeof SnapshotHashStatusSchema>;

export const SnapshotResponseSchema = z.object({
  hash: z.string(),
  capturedAt: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  dataUrl: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  bounds: SnapshotBoundsSchema.optional(),
  hashStatus: SnapshotHashStatusSchema.optional(),
  message: z.string().optional(),
});
export type SnapshotResponse = z.infer<typeof SnapshotResponseSchema>;

const baseSnapshotParams = {
  resolution: SnapshotResolutionSchema.default('low').optional(),
};

export const GetCanvasSnapshotParamsSchema = z.object(baseSnapshotParams).strict();
export type GetCanvasSnapshotParams = z.infer<typeof GetCanvasSnapshotParamsSchema>;

export const GetSelectionSnapshotParamsSchema = z.object(baseSnapshotParams).strict();
export type GetSelectionSnapshotParams = z.infer<typeof GetSelectionSnapshotParamsSchema>;

export const GetViewSnapshotParamsSchema = z.object({}).strict();
export type GetViewSnapshotParams = z.infer<typeof GetViewSnapshotParamsSchema>;

export enum SnapshotToolErrorCode {
  NO_SNAPSHOT_AVAILABLE = 'NO_SNAPSHOT_AVAILABLE',
  SNAPSHOT_STALE = 'SNAPSHOT_STALE',
  ROOM_NOT_READY = 'ROOM_NOT_READY',
  INVALID_PARAMS = 'INVALID_PARAMS',
  FORBIDDEN = 'FORBIDDEN',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

export interface SnapshotToolError {
  code: SnapshotToolErrorCode;
  message: string;
  details?: unknown;
}

export const GET_VIEW_SNAPSHOT_JSON_SCHEMA = {
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
} as const;

export const GET_CANVAS_SNAPSHOT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    resolution: {
      type: ['string', 'null'],
      enum: ['low', 'high', null],
      description: 'Default: low. Use high when text is unreadable.',
    },
  },
  required: [],
  additionalProperties: false,
} as const;

export const GET_SELECTION_SNAPSHOT_JSON_SCHEMA = {
  ...GET_CANVAS_SNAPSHOT_JSON_SCHEMA,
} as const;

export interface SnapshotMetadata {
  hash: string;
  capturedAt: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  bounds?: SnapshotBounds;
  hashStatus?: SnapshotHashStatus;
}

export interface SnapshotToolSuccess {
  snapshot: SnapshotResponse;
  usedViewport?: Viewport & { sourceUserId?: string };
}

