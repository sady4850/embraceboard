/**
 * Flowchart Layout Service
 * 
 * Uses dagre for automatic positioning of flowchart nodes and edges.
 */

import dagre from 'dagre';
import { FlowchartAST } from './mermaid-parser.service';
import { estimateTextWidth, getTextLineMetrics } from './mermaid-utils';

export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  shape: string;
}

export interface LayoutEdge {
  from: string;
  to: string;
  type: 'arrow' | 'line';
  points: Array<{ x: number; y: number }>;
  label?: {
    x: number;
    y: number;
    text: string;
  };
}

export interface LayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  boundingBox: { minX: number; minY: number; maxX: number; maxY: number };
}

/**
 * Dagre layout configuration
 */
const DAGRE_CONFIG = {
  nodesep: 50,    // Horizontal separation between nodes in same rank
  ranksep: 120,   // Vertical separation between ranks (increased for better loop spacing)
  marginx: 20,    // Horizontal margin around graph
  marginy: 20,    // Vertical margin around graph
  edgesep: 20,    // Separation between edges (increased to prevent loop arrows from overlapping)
};

export class FlowchartLayoutService {
  /**
   * Layout flowchart AST using dagre
   */
  layout(ast: FlowchartAST, viewportCenter?: { x: number; y: number }): LayoutResult {
    // Create dagre graph
    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setGraph({
      rankdir: this.directionToRankdir(ast.direction),
      nodesep: DAGRE_CONFIG.nodesep,
      ranksep: DAGRE_CONFIG.ranksep,
      marginx: DAGRE_CONFIG.marginx,
      marginy: DAGRE_CONFIG.marginy,
      edgesep: DAGRE_CONFIG.edgesep,
    });
    g.setDefaultEdgeLabel(() => ({}));

    // Add nodes with estimated sizes
    for (const [nodeId, node] of ast.nodes.entries()) {
      const size = this.estimateNodeSize(node.label, node.shape);
      g.setNode(nodeId, {
        width: size.width,
        height: size.height,
        label: node.label,
      });
    }

    // Add edges
    for (const [index, edge] of ast.edges.entries()) {
      g.setEdge(edge.from, edge.to, {
        label: edge.label || '',
        type: edge.type,
      }, index.toString());
    }

    // Run dagre layout
    dagre.layout(g);

    // Extract node positions
    const layoutNodes: LayoutNode[] = [];
    for (const nodeId of g.nodes()) {
      const dagreNode = g.node(nodeId);
      const astNode = ast.nodes.get(nodeId)!;
      
      layoutNodes.push({
        id: nodeId,
        x: dagreNode.x,
        y: dagreNode.y,
        width: dagreNode.width,
        height: dagreNode.height,
        label: astNode.label,
        shape: astNode.shape,
      });
    }

    // Extract edge positions
    const layoutEdges: LayoutEdge[] = [];
    for (const [index, edge] of ast.edges.entries()) {
      const dagreEdge = g.edge(edge.from, edge.to, index.toString());
      const fromNode = layoutNodes.find(n => n.id === edge.from)!;
      const toNode = layoutNodes.find(n => n.id === edge.to)!;

      // Convert dagre points to absolute coordinates
      const points = dagreEdge.points.map((p: { x: number; y: number }) => ({
        x: p.x,
        y: p.y,
      }));

      // Calculate label position (midpoint of edge, offset perpendicular)
      let label: { x: number; y: number; text: string } | undefined;
      if (edge.label) {
        const midX = (fromNode.x + toNode.x) / 2;
        const midY = (fromNode.y + toNode.y) / 2;
        
        // Calculate perpendicular offset
        const dx = toNode.x - fromNode.x;
        const dy = toNode.y - fromNode.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length > 0) {
          const perpX = -dy / length;
          const perpY = dx / length;
          const offset = 20; // Offset distance
          
          label = {
            x: midX + offset * perpX,
            y: midY + offset * perpY,
            text: edge.label,
          };
        } else {
          // Fallback if nodes overlap
          label = {
            x: midX,
            y: midY - 20,
            text: edge.label,
          };
        }
      }

      layoutEdges.push({
        from: edge.from,
        to: edge.to,
        type: edge.type,
        points,
        label,
      });
    }

    // Calculate bounding box
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const node of layoutNodes) {
      const nodeMinX = node.x - node.width / 2;
      const nodeMinY = node.y - node.height / 2;
      const nodeMaxX = node.x + node.width / 2;
      const nodeMaxY = node.y + node.height / 2;

      minX = Math.min(minX, nodeMinX);
      minY = Math.min(minY, nodeMinY);
      maxX = Math.max(maxX, nodeMaxX);
      maxY = Math.max(maxY, nodeMaxY);
    }

    const boundingBox = { minX, minY, maxX, maxY };

    // Translate to viewport center if provided
    if (viewportCenter) {
      const centerX = (boundingBox.minX + boundingBox.maxX) / 2;
      const centerY = (boundingBox.minY + boundingBox.maxY) / 2;
      const offsetX = viewportCenter.x - centerX;
      const offsetY = viewportCenter.y - centerY;

      // Translate all nodes
      for (const node of layoutNodes) {
        node.x += offsetX;
        node.y += offsetY;
      }

      // Translate all edge points
      for (const edge of layoutEdges) {
        for (const point of edge.points) {
          point.x += offsetX;
          point.y += offsetY;
        }
        if (edge.label) {
          edge.label.x += offsetX;
          edge.label.y += offsetY;
        }
      }

      // Update bounding box
      boundingBox.minX += offsetX;
      boundingBox.minY += offsetY;
      boundingBox.maxX += offsetX;
      boundingBox.maxY += offsetY;
    }

    return {
      nodes: layoutNodes,
      edges: layoutEdges,
      boundingBox,
    };
  }

  /**
   * Convert flowchart direction to dagre rankdir
   */
  private directionToRankdir(direction: FlowchartAST['direction']): string {
    // TD/TB -> TB, LR -> LR, BT -> BT, RL -> RL
    return direction === 'TD' ? 'TB' : direction;
  }

  /**
   * Estimate node size based on label length and shape type
   */
  private estimateNodeSize(label: string, shape: string): { width: number; height: number } {
    const { lineCount } = getTextLineMetrics(label);
    const horizontalPadding = 40;
    const verticalPadding = 30;
    const minWidth = 80;
    const minHeight = 40;
    const fontSize = 20;
    const lineHeight = fontSize * 1.25;
    const textHeight = lineCount * lineHeight;
    let width = Math.max(minWidth, estimateTextWidth(label, fontSize) + horizontalPadding);
    let height = Math.max(minHeight, textHeight + verticalPadding);

    // Diamonds need more space for text
    if (shape === 'diamond') {
      // Excalidraw enforces text-fit for bound text inside diamonds and can resize/reflow
      // on edit. Overestimate diamond size so entering edit mode doesn't cause large shifts.
      width = Math.max(width * 1.9, 140);
      height = Math.max(height * 1.7, 90);
    }

    // Circles should be square
    if (shape === 'circle') {
      const size = Math.max(width, height);
      width = size;
      height = size;
    }

    return { width, height };
  }
}

// Singleton instance
export const flowchartLayoutService = new FlowchartLayoutService();
