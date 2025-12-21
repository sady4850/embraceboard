/**
 * Mindmap Layout Service
 *
 * Simple horizontal tree layout (single-sided) for mindmaps.
 */

import { MindmapNode } from './mermaid-mindmap-parser.service';
import {
  BaseLayoutEdge,
  BaseLayoutNode,
} from './excalidraw-base-builder.service';
import { estimateTextWidth, getTextLineMetrics } from './mermaid-utils';

export interface MindmapLayoutResult {
  nodes: Array<BaseLayoutNode & { level: number; label: string; icon?: string }>;
  edges: Array<BaseLayoutEdge>;
  boundingBox: { minX: number; minY: number; maxX: number; maxY: number };
}

const HORIZONTAL_GAP = 180;
const VERTICAL_GAP = 50;
const BOUNDING_PADDING = 50;

export class MindmapLayoutService {
  layout(root: MindmapNode, viewportCenter?: { x: number; y: number }): MindmapLayoutResult {
    // Estimate node sizes
    const sizes = new Map<string, { width: number; height: number }>();
    this.computeSizes(root, sizes);

    // Compute subtree heights for vertical placement
    const subtreeHeights = new Map<string, number>();
    this.computeSubtreeHeights(root, sizes, subtreeHeights);

    const nodes: MindmapLayoutResult['nodes'] = [];
    const edges: MindmapLayoutResult['edges'] = [];

    // Place nodes (root at origin; translate later)
    this.placeNodes(
      root,
      0,
      0,
      sizes,
      subtreeHeights,
      nodes,
      edges
    );

    // Compute bounding box
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const node of nodes) {
      const nodeMinX = node.x - node.width / 2;
      const nodeMinY = node.y - node.height / 2;
      const nodeMaxX = node.x + node.width / 2;
      const nodeMaxY = node.y + node.height / 2;

      minX = Math.min(minX, nodeMinX);
      minY = Math.min(minY, nodeMinY);
      maxX = Math.max(maxX, nodeMaxX);
      maxY = Math.max(maxY, nodeMaxY);
    }

    minX -= BOUNDING_PADDING;
    minY -= BOUNDING_PADDING;
    maxX += BOUNDING_PADDING;
    maxY += BOUNDING_PADDING;

    const boundingBox = { minX, minY, maxX, maxY };

    // Translate to viewport center if provided
    if (viewportCenter) {
      const centerX = (boundingBox.minX + boundingBox.maxX) / 2;
      const centerY = (boundingBox.minY + boundingBox.maxY) / 2;
      const offsetX = viewportCenter.x - centerX;
      const offsetY = viewportCenter.y - centerY;

      for (const node of nodes) {
        node.x += offsetX;
        node.y += offsetY;
      }

      for (const edge of edges) {
        for (const point of edge.points) {
          point.x += offsetX;
          point.y += offsetY;
        }
      }

      boundingBox.minX += offsetX;
      boundingBox.minY += offsetY;
      boundingBox.maxX += offsetX;
      boundingBox.maxY += offsetY;
    }

    return { nodes, edges, boundingBox };
  }

  private computeSizes(node: MindmapNode, sizes: Map<string, { width: number; height: number }>): void {
    const size = this.estimateNodeSize(node.label, node.icon);
    sizes.set(node.id, size);
    for (const child of node.children) {
      this.computeSizes(child, sizes);
    }
  }

  private computeSubtreeHeights(
    node: MindmapNode,
    sizes: Map<string, { width: number; height: number }>,
    subtreeHeights: Map<string, number>
  ): number {
    const size = sizes.get(node.id);
    const ownHeight = size?.height ?? 0;
    if (node.children.length === 0) {
      subtreeHeights.set(node.id, ownHeight);
      return ownHeight;
    }

    let totalChildrenHeight = 0;
    for (const child of node.children) {
      const childHeight = this.computeSubtreeHeights(child, sizes, subtreeHeights);
      totalChildrenHeight += childHeight;
    }
    totalChildrenHeight += VERTICAL_GAP * (node.children.length - 1);

    const subtreeHeight = Math.max(ownHeight, totalChildrenHeight);
    subtreeHeights.set(node.id, subtreeHeight);
    return subtreeHeight;
  }

  private placeNodes(
    node: MindmapNode,
    x: number,
    y: number,
    sizes: Map<string, { width: number; height: number }>,
    subtreeHeights: Map<string, number>,
    nodes: MindmapLayoutResult['nodes'],
    edges: MindmapLayoutResult['edges']
  ): void {
    const size = sizes.get(node.id)!;

    nodes.push({
      id: node.id,
      x,
      y,
      width: size.width,
      height: size.height,
      label: node.label,
      shape: 'rectangle',
      level: node.level,
      icon: node.icon,
    });

    if (node.children.length === 0) {
      return;
    }

    const childrenHeights = node.children.map(child => subtreeHeights.get(child.id) || 0);
    const totalChildrenHeight = childrenHeights.reduce((acc, h) => acc + h, 0) + VERTICAL_GAP * (node.children.length - 1);
    let currentY = y - totalChildrenHeight / 2;

    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      const childSubtreeHeight = childrenHeights[i];
      const childCenterY = currentY + childSubtreeHeight / 2;
      const childSize = sizes.get(child.id)!;

      const childX = x + size.width / 2 + HORIZONTAL_GAP + childSize.width / 2;
      this.placeNodes(child, childX, childCenterY, sizes, subtreeHeights, nodes, edges);

      edges.push({
        from: node.id,
        to: child.id,
        type: 'line',
        points: [
          { x: x + size.width / 2, y },
          { x: childX - childSize.width / 2, y: childCenterY },
        ],
      });

      currentY += childSubtreeHeight + VERTICAL_GAP;
    }
  }

  /**
   * Estimate node size based on label length and optional icon.
   * Mirrors flowchart sizing defaults for consistency.
   * Note: icon parameter is currently unused but kept for future icon-based sizing adjustments.
   */
  private estimateNodeSize(label: string, icon?: string): { width: number; height: number } {
    const { lineCount } = getTextLineMetrics(label);
    const horizontalPadding = 40;
    const verticalPadding = 30;
    const minWidth = 80;
    const minHeight = 40;

    const fontSize = 20;
    const lineHeight = fontSize * 1.25;
    const textHeight = lineCount * lineHeight;
    const width = Math.max(minWidth, estimateTextWidth(label, fontSize) + horizontalPadding);
    const height = Math.max(minHeight, textHeight + verticalPadding);

    return { width, height };
  }
}

export const mindmapLayoutService = new MindmapLayoutService();
