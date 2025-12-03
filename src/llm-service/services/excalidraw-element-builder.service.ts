/**
 * Excalidraw Element Builder Service
 * 
 * Converts flowchart layout to Excalidraw elements with proper bindings.
 */

import { nanoid } from 'nanoid';
import { ExcalidrawElement } from '../contracts';
import { LayoutNode, LayoutEdge, LayoutResult } from './flowchart-layout.service';

/**
 * Font family constants for Excalidraw
 * 1 = Hand-drawn (Virgil)
 * 2 = Normal (Helvetica)
 * 3 = Code (Cascadia)
 * 4 = Emoji
 */
const FONT_FAMILY = {
  HAND_DRAWN: 1,
} as const;

/**
 * Generate fractional index for z-ordering
 * Uses simple incrementing pattern: "a0", "a1", "a2", etc.
 */
class IndexGenerator {
  private counter = 0;

  next(): string {
    return `a${this.counter++}`;
  }
}

export class ExcalidrawElementBuilderService {
  /**
   * Build Excalidraw elements from layout
   */
  build(layout: LayoutResult, existingElementIds?: Set<string>): ExcalidrawElement[] {
    const elements: ExcalidrawElement[] = [];
    const nodeElementMap = new Map<string, ExcalidrawElement>();
    const indexGenerator = new IndexGenerator();

    // Generate unique IDs (check against existingElementIds if provided)
    const generateId = () => {
      let id = `flowchart_${nanoid()}`;
      while (existingElementIds?.has(id)) {
        id = `flowchart_${nanoid()}`;
      }
      return id;
    };

    // Generate group ID for entire flowchart (so users can move/delete as unit)
    const flowchartGroupId = generateId();

    // Create shape elements for each node
    for (const node of layout.nodes) {
      const shapeElement = this.createShapeElement(
        node,
        generateId(),
        indexGenerator.next(),
        flowchartGroupId
      );
      nodeElementMap.set(node.id, shapeElement);
      elements.push(shapeElement);

      // Create bound text element for label
      const textElement = this.createLabelTextElement(
        node,
        shapeElement.id,
        generateId(),
        indexGenerator.next(),
        flowchartGroupId
      );
      elements.push(textElement);

      // Update shape's boundElements
      shapeElement.boundElements = [
        { id: textElement.id, type: 'text' },
      ];
    }

    // Create arrow/line elements for edges
    for (const edge of layout.edges) {
      const fromElement = nodeElementMap.get(edge.from);
      const toElement = nodeElementMap.get(edge.to);
      if (!fromElement || !toElement) continue;

      const arrowElement = this.createArrowElement(
        edge,
        fromElement.id,
        toElement.id,
        generateId(),
        indexGenerator.next(),
        flowchartGroupId
      );
      elements.push(arrowElement);

      // Update boundElements on shape elements
      fromElement.boundElements = [
        ...(fromElement.boundElements || []),
        { id: arrowElement.id, type: 'arrow' },
      ];
      toElement.boundElements = [
        ...(toElement.boundElements || []),
        { id: arrowElement.id, type: 'arrow' },
      ];

      // Create label text for edge if present
      // Position label at midpoint of arrow path to avoid overlap
      if (edge.label) {
        const labelText = this.createEdgeLabelElement(
          edge,
          arrowElement.id,
          generateId(),
          indexGenerator.next(),
          flowchartGroupId
        );
        elements.push(labelText);
        arrowElement.boundElements = [
          ...(arrowElement.boundElements || []),
          { id: labelText.id, type: 'text' },
        ];
      }
    }

    return elements;
  }

  /**
   * Create shape element (rectangle, diamond, ellipse)
   */
  private createShapeElement(
    node: LayoutNode,
    id: string,
    index: string,
    groupId: string
  ): ExcalidrawElement {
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
      strokeColor: '#1e1e1e',
      backgroundColor: '#ffffff',
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: 'solid',
      roundness: this.getRoundnessForShape(node.shape, node.height),
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: null as any,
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

  /**
   * Base helper for creating text elements to avoid duplication
   */
  private createTextElementBase(
    id: string,
    index: string,
    x: number,
    y: number,
    width: number,
    height: number,
    text: string,
    groupId: string,
    fontSize: number,
    lineHeight: number
  ): any {
    return {
      id,
      type: 'text',
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      seed: Math.floor(Math.random() * 2 ** 31),
      index,
      updated: Date.now(),
      x,
      y,
      width,
      height,
      angle: 0,
      text,
      originalText: text,
      fontSize,
      fontFamily: FONT_FAMILY.HAND_DRAWN,
      textAlign: 'center',
      verticalAlign: 'middle',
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
      boundElements: null,
      isDeleted: false,
      locked: false,
      link: null,
    };
  }

  /**
   * Create label text element bound to shape
   */
  private createLabelTextElement(
    node: LayoutNode,
    boundToId: string,
    id: string,
    index: string,
    groupId: string
  ): ExcalidrawElement {
    const fontSize = 20;
    const lineHeight = 1.25;
    // Estimate text dimensions based on content
    const textWidth = Math.min(node.width - 10, node.label.length * (fontSize * 0.6));
    const textHeight = fontSize * lineHeight;

    const baseElement = this.createTextElementBase(
      id,
      index,
      node.x - textWidth / 2,
      node.y - textHeight / 2,
      textWidth,
      textHeight,
      node.label,
      groupId,
      fontSize,
      lineHeight
    );

    return {
      ...baseElement,
      containerId: boundToId,  // Binds text to shape container
    };
  }

  /**
   * Create arrow or line element from edge
   */
  private createArrowElement(
    edge: LayoutEdge,
    startBindingId: string,
    endBindingId: string,
    id: string,
    index: string,
    groupId: string
  ): ExcalidrawElement {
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

    // Determine if this is an arrow or line based on edge type
    const isLine = edge.type === 'line';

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
        gap: 8,  // Gap between arrow and shape
      },
      endBinding: {
        elementId: endBindingId,
        focus: 0,
        gap: 8,
      },
      startArrowhead: null,  // No arrowhead at start
      endArrowhead: isLine ? null : 'arrow',  // Arrow at end (or null for lines)
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: 'solid',
      roundness: { type: 2 },  // Rounded corners on arrow bends
      roughness: 1,
      opacity: 100,
      groupIds: [groupId],
      frameId: null,
      boundElements: null,
      isDeleted: false,
      locked: false,
      link: null,
    } as any; // Using 'as any' because arrow-specific fields may not be in simplified type
  }

  /**
   * Create label text element bound to arrow/edge
   */
  private createEdgeLabelElement(
    edge: LayoutEdge,
    boundToId: string,
    id: string,
    index: string,
    groupId: string
  ): ExcalidrawElement {
    if (!edge.label) {
      throw new Error('Edge label is required for createEdgeLabelElement');
    }

    const fontSize = 16;
    const lineHeight = 1.25;
    // Estimate text dimensions based on content
    const textWidth = Math.max(edge.label.text.length * (fontSize * 0.6), 40);
    const textHeight = fontSize * lineHeight;

    // Calculate approximate midpoint of arrow for initial position
    // Excalidraw will reposition this when the text is bound to the arrow
    const midPointIndex = Math.floor(edge.points.length / 2);
    const midPoint = edge.points[midPointIndex] || edge.points[0];

    const baseElement = this.createTextElementBase(
      id,
      index,
      midPoint.x - textWidth / 2,
      midPoint.y - textHeight / 2,
      textWidth,
      textHeight,
      edge.label.text,
      groupId,
      fontSize,
      lineHeight
    );

    return {
      ...baseElement,
      containerId: boundToId,  // Bind text to arrow
    };
  }
}

// Singleton instance
export const excalidrawElementBuilderService = new ExcalidrawElementBuilderService();
