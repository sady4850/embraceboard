/**
 * Excalidraw element types and interfaces
 * Subset of Excalidraw types needed for list_elements tool
 */

export type ExcalidrawElementType =
  | 'text'
  | 'rectangle'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'freedraw'
  | 'image'
  | 'frame'
  | 'magicframe'
  | 'iframe'
  | 'embeddable';

export interface ExcalidrawElementStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  roughness?: number;
  fillStyle?: 'solid' | 'hachure' | 'cross-hatch' | 'zigzag';
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
}

export interface ExcalidrawElementMeta {
  tags?: string[];
  [key: string]: any;
}

/**
 * Core Excalidraw element structure
 * This is a simplified representation focusing on properties needed for filtering
 */
export interface ExcalidrawElement {
  id: string;
  type: ExcalidrawElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: number;
  style?: ExcalidrawElementStyle;
  meta?: ExcalidrawElementMeta;
  zIndex?: number;
  groupIds?: string[];
  boundElements?: { id: string; type: string }[];
  locked?: boolean;
  isDeleted?: boolean;
  link?: string | null;
  updated?: number;
  version?: number;
  versionNonce?: number;
}

/**
 * Viewport representation in world/canvas coordinates
 */
export interface Viewport {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom?: number;
  sourceUserId?: string;
}

/**
 * User viewport tracking with timestamp
 */
export interface ViewportWithTimestamp extends Viewport {
  timestamp: number;
  userId: string;
}


