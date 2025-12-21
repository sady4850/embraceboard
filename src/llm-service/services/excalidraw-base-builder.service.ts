/**
 * Excalidraw Base Builder Service
 *
 * Shared helpers for creating Excalidraw elements with consistent styling.
 */

import { nanoid } from 'nanoid';
import { generateKeyBetween } from 'fractional-indexing';
import { ExcalidrawElement } from '../contracts';
import { getCharWidthFactor, getTextLineMetrics } from './mermaid-utils';

/**
 * Font family constants for Excalidraw
 * 1 = Hand-drawn (Virgil)
 * 2 = Normal (Helvetica)
 * 3 = Code (Cascadia)
 * 4 = Emoji
 */
export const FONT_FAMILY = {
  HAND_DRAWN: 1,
} as const;

const ICON_EMOJI_MAP: Record<string, string> = {
  // Common generic icon tokens (LLMs may omit "fa-" prefix)
  play: '▶️',
  email: '✉️',
  mail: '✉️',
  send: '📤',
  question: '❓',
  help: '❓',
  alert: '⚠️',
  reload: '🔄',
  close: '❌',
  'user-plus': '👤➕',
  'mail-check': '✅✉️',
  'check-mail': '✅✉️',

  'fa-code': '💻',
  'fa-laptop': '💻',
  'fa-computer': '💻',
  'fa-terminal': '💻',
  'fa-pencil': '✏️',
  'fa-pen': '✏️',
  'fa-edit': '✏️',
  'fa-phone': '📞',
  'fa-mobile': '📱',
  'fa-comment': '💬',
  'fa-comments': '💬',
  'fa-star': '⭐',
  'fa-check': '✅',
  'fa-check-circle': '✅',
  'fa-envelope': '✉️',
  'fa-envelope-open': '✉️',
  'fa-paper-plane': '📤',
  'fa-paper-plane-top': '📤',
  'fa-circle-question': '❓',
  'fa-question-circle': '❓',
  'fa-play': '▶️',
  'fa-play-circle': '▶️',
  'fa-user-plus': '👤➕',
  'fa-rotate-right': '🔄',
  'fa-rotate': '🔄',
  'fa-arrows-rotate': '🔄',
  'fa-arrow-rotate-right': '🔄',
  'fa-triangle-exclamation': '⚠️',
  'fa-circle-xmark': '❌',
  'fa-xmark-circle': '❌',
  'fa-xmark': '❌',
  'fa-times': '❌',
  'fa-exclamation': '⚠️',
  'fa-info': 'ℹ️',
  'fa-lightbulb': '💡',
  'fa-book': '📘',
  'fa-bug': '🐞',
  'fa-database': '🗄️',
  'fa-cloud': '☁️',
  'fa-rocket': '🚀',
  'fa-folder': '📁',
  'fa-folder-open': '📂',
  'fa-gear': '⚙️',
  'fa-globe': '🌐',
  'fa-users': '👥',
  'fa-linkedin': 'in',
  'fa-heartbeat': '❤️',
  // Travel / checklist commons
  'fa-passport': '🛂',
  'fa-ticket': '🎫',
  'fa-ticket-simple': '🎫',
  'fa-plane': '✈️',
  'fa-plane-departure': '🛫',
  'fa-plane-arrival': '🛬',
  'fa-hotel': '🏨',
  'fa-bed': '🛏️',
  'fa-suitcase': '🧳',
  'fa-suitcase-rolling': '🧳',
  'fa-train': '🚆',
  'fa-bus': '🚌',
  'fa-taxi': '🚕',
  'fa-map': '🗺️',
  'fa-location-dot': '📍',
  'fa-location-pin': '📍',
  // Money / payments
  'fa-money-bill': '💵',
  'fa-money-bill-1': '💵',
  'fa-money-bill-wave': '💵',
  'fa-dollar-sign': '💲',
  'fa-credit-card': '💳',
  'fa-wallet': '👛',
  'fa-life-ring': '🛟',
  'fa-life-buoy': '🛟',
  'fa-lifesaver': '🛟',
};

/**
 * Normalize an icon token into an emoji/text that renders with bundled fonts.
 * Falls back to the provided text when no mapping is known.
 */
export const normalizeIcon = (icon?: string): string | undefined => {
  if (!icon) return undefined;
  const cleaned = icon.trim();
  if (!cleaned) return undefined;

  // If the user already passed emoji or non-ASCII glyphs, keep them.
  if (/[^\u0000-\u007F]/.test(cleaned)) {
    return cleaned;
  }

  const normalizedKey = cleaned
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/^fa-fa-/, 'fa-')
    .replace(/^fa-/, 'fa-');

  const mapped =
    ICON_EMOJI_MAP[normalizedKey] ||
    ICON_EMOJI_MAP[`fa-${normalizedKey.replace(/^fa-/, '')}`];

  return mapped ?? cleaned;
};

/**
 * Format label with optional icon (mapped to emoji when possible).
 */
export const formatLabelWithIcon = (label: string, icon?: string): string => {
  const resolvedIcon = normalizeIcon(icon);
  return resolvedIcon ? `${resolvedIcon} ${label}` : label;
};

/**
 * Generate fractional index for z-ordering
 * Uses the same fractional-indexing algorithm as the frontend.
 */
export class IndexGenerator {
  private lastKey: string | null;

  constructor(startAfter?: string | null) {
    this.lastKey = startAfter ?? null;
  }

  next(): string {
    try {
      const key = generateKeyBetween(this.lastKey, null);
      this.lastKey = key;
      return key;
    } catch {
      // If the existing scene contains invalid indices (e.g., from older tool versions),
      // fall back to a clean sequence so we can still render new elements.
      this.lastKey = null;
      const key = generateKeyBetween(null, null);
      this.lastKey = key;
      return key;
    }
  }
}

export type SupportedShape = 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle';

export interface BaseLayoutNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  shape: SupportedShape | string;
}

export interface BaseLayoutEdge {
  from: string;
  to: string;
  type: 'arrow' | 'line';
  points: Array<{ x: number; y: number }>;
  label?: {
    text: string;
  };
}

interface CreateShapeOptions {
  id: string;
  index: string;
  groupId: string;
  strokeColor?: string;
  backgroundColor?: string;
}

interface CreateTextOptions {
  id: string;
  index: string;
  groupId: string;
  fontSize: number;
  lineHeight: number;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  boundToId?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

interface CreateArrowOptions {
  id: string;
  index: string;
  groupId: string;
  type: 'arrow' | 'line';
  strokeColor?: string;
  gap?: number;
}

/**
 * Shared Excalidraw element builder
 */
export class ExcalidrawBaseBuilderService {
  constructor(private readonly idPrefix: string) {}

  /**
   * Generate a unique element ID with the configured prefix, avoiding collisions against existing IDs.
   */
  generateId(existingElementIds?: Set<string>): string {
    let id = `${this.idPrefix}${nanoid()}`;
    while (existingElementIds?.has(id)) {
      id = `${this.idPrefix}${nanoid()}`;
    }
    return id;
  }

  /**
   * Create shape element (rectangle, diamond, ellipse)
   */
  createShapeElement(
    node: BaseLayoutNode,
    options: CreateShapeOptions
  ): ExcalidrawElement {
    const { id, index, groupId, strokeColor = '#1e1e1e', backgroundColor = '#ffffff' } = options;
    const now = Date.now();
    const baseElement: any = {
      id,
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      seed: Math.floor(Math.random() * 2 ** 31),
      index,
      updated: now,
      x: node.x - node.width / 2,
      y: node.y - node.height / 2,
      width: node.width,
      height: node.height,
      angle: 0,
      strokeColor,
      backgroundColor,
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: 'solid',
      roundness: this.getRoundnessForShape(node.shape, node.height),
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: undefined,
      isDeleted: false,
      locked: false,
      link: null,
    };

    switch (node.shape) {
      case 'rectangle':
        return { ...baseElement, type: 'rectangle' };
      case 'diamond':
        return { ...baseElement, type: 'diamond' };
      case 'ellipse':
      case 'circle':
        return { ...baseElement, type: 'ellipse' };
      case 'stadium':
        // Roundness already calculated in getRoundnessForShape based on height
        return { ...baseElement, type: 'rectangle' };
      default:
        return { ...baseElement, type: 'rectangle' };
    }
  }

  /**
   * Create label text element, optionally bound to a container (shape or arrow)
   */
  createLabelTextElement(
    node: BaseLayoutNode,
    text: string,
    options: CreateTextOptions
  ): ExcalidrawElement {
    const { id, index, groupId, fontSize, lineHeight, boundToId, textAlign, verticalAlign } = options;
    const { maxLineLength, lineCount } = getTextLineMetrics(text);
    const charWidthFactor = getCharWidthFactor(text, 0.6, 0.7);
    // For bound text, prefer a box width close to the container width so Excalidraw doesn't
    // aggressively reflow/reposition (and resize containers) when entering edit mode.
    const defaultWidth = boundToId
      ? Math.max(20, node.width - 20)
      : Math.min(node.width - 10, maxLineLength * (fontSize * charWidthFactor));
    const resolvedWidth = options.width ?? defaultWidth;
    const resolvedHeight = options.height ?? fontSize * lineHeight * lineCount;
    const resolvedX = options.x ?? node.x - resolvedWidth / 2;
    const resolvedY = options.y ?? node.y - resolvedHeight / 2;

    return {
      id,
      type: 'text',
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      seed: Math.floor(Math.random() * 2 ** 31),
      index,
      updated: Date.now(),
      x: resolvedX,
      y: resolvedY,
      width: resolvedWidth,
      height: resolvedHeight,
      angle: 0,
      text,
      originalText: text,
      fontSize,
      fontFamily: FONT_FAMILY.HAND_DRAWN,
      textAlign: textAlign ?? 'center',
      verticalAlign: verticalAlign ?? 'middle',
      lineHeight,
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 1,
      strokeStyle: 'solid',
      roundness: null,
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: undefined,
      isDeleted: false,
      locked: false,
      link: null,
      ...(boundToId ? { containerId: boundToId } : {}),
    } as ExcalidrawElement;
  }

  /**
   * Create arrow or line element from edge
   */
  createArrowElement(
    edge: BaseLayoutEdge,
    startBindingId: string,
    endBindingId: string,
    options: CreateArrowOptions
  ): ExcalidrawElement {
    const { id, index, groupId, type, strokeColor = '#1e1e1e', gap = 8 } = options;

    // Calculate bounding box of absolute points
    const absXs = edge.points.map(p => p.x);
    const absYs = edge.points.map(p => p.y);
    const minX = Math.min(...absXs);
    const maxX = Math.max(...absXs);
    const minY = Math.min(...absYs);
    const maxY = Math.max(...absYs);

    const width = maxX - minX;
    const height = maxY - minY;

    // Normalize points so they are relative to the bounding box top-left (minX, minY)
    // This ensures all relative points are non-negative
    const normalizedPoints = edge.points.map(p => [p.x - minX, p.y - minY]);

    const isLine = type === 'line';

    return {
      id,
      type: 'arrow',
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      seed: Math.floor(Math.random() * 2 ** 31),
      index,
      updated: Date.now(),
      x: minX,
      y: minY,
      width,
      height,
      angle: 0,
      points: normalizedPoints,
      lastCommittedPoint: null,
      startBinding: {
        elementId: startBindingId,
        focus: 0,
        gap,
      },
      endBinding: {
        elementId: endBindingId,
        focus: 0,
        gap,
      },
      startArrowhead: null,
      endArrowhead: isLine ? null : 'arrow',
      strokeColor,
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: 'solid',
      roundness: { type: 2 },
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: undefined,
      isDeleted: false,
      locked: false,
      link: null,
    } as any; // Using 'as any' because arrow-specific fields may not be in simplified type
  }

  /**
   * Create label text element bound to arrow/edge
   */
  createEdgeLabelElement(
    edge: BaseLayoutEdge,
    boundToId: string,
    options: CreateTextOptions
  ): ExcalidrawElement {
    if (!edge.label) {
      throw new Error('Edge label is required for createEdgeLabelElement');
    }

    const { id, index, groupId, fontSize, lineHeight } = options;
    const text = edge.label.text;
    const { maxLineLength, lineCount } = getTextLineMetrics(text);
    const charWidthFactor = getCharWidthFactor(text, 0.6, 0.7);
    const textWidth = Math.max(maxLineLength * (fontSize * charWidthFactor), 40);
    const textHeight = fontSize * lineHeight * lineCount;

    // Calculate approximate midpoint of arrow for initial position
    // Excalidraw will reposition this when the text is bound to the arrow
    const midPointIndex = Math.floor(edge.points.length / 2);
    const midPoint = edge.points[midPointIndex] || edge.points[0];

    return this.createLabelTextElement(
      {
        ...edge,
        id: boundToId,
        x: midPoint.x,
        y: midPoint.y,
        width: textWidth,
        height: textHeight,
        label: text,
        shape: 'rectangle',
      },
      text,
      {
        id,
        index,
        groupId,
        fontSize,
        lineHeight,
        boundToId,
        width: textWidth,
        height: textHeight,
        x: midPoint.x - textWidth / 2,
        y: midPoint.y - textHeight / 2,
      }
    );
  }

  /**
   * Get roundness for shape type
   */
  private getRoundnessForShape(shape: string, height?: number): any {
    switch (shape) {
      case 'rectangle':
        return null;
      case 'diamond':
        return null;
      case 'ellipse':
      case 'circle':
        return null; // Ellipse doesn't use roundness
      case 'stadium':
        // For stadium shape, calculate radius based on height for proper pill shape
        // Use half the height (or minimum 20px) to create fully rounded ends
        const radius = height ? Math.max(height / 2, 20) : 20;
        return { type: 3, value: radius };
      default:
        return null;
    }
  }
}
