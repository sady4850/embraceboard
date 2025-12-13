/**
 * Mermaid Flowchart Parser Service
 * 
 * Parses Mermaid flowchart syntax into an AST representation.
 * Supports basic flowchart syntax: directions, shapes, and edges.
 */

export interface FlowchartAST {
  direction: 'TD' | 'LR' | 'BT' | 'RL';
  nodes: Map<
    string,
    {
      id: string;
      label: string;
      shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle';
      icon?: string;
    }
  >;
  edges: Array<{ from: string; to: string; type: 'arrow' | 'line'; label?: string }>;
}

export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParseError';
  }
}

export class MermaidParserService {
  private static readonly SHAPE_PATTERN = '\\[\\]|\\[[^\\]]+\\]|\\{\\}|\\{[^\\}]+\\}|\\(\\[\\]\\)|\\(\\[[^\\]]+\\]\\)|\\(\\(\\)\\)|\\(\\([^)]+\\)\\)|\\(\\[\\[\\]\\]\\)|\\(\\[\\[[^\\]]+\\]\\]|\\[\\[\\]\\]|\\[\\[[^\\]]+\\]\\]|\\(\\)|\\([^)]+\\)';
  
  // Regex patterns
  private static readonly ARROW_REGEX = new RegExp(`^(\\w+)(${MermaidParserService.SHAPE_PATTERN})?\\s*-->\\s*\\|([^|]+)\\|\\s*(\\w+)(${MermaidParserService.SHAPE_PATTERN})?$`);
  private static readonly ARROW_ALT_LABEL_REGEX = new RegExp(`^(\\w+)(${MermaidParserService.SHAPE_PATTERN})?\\s*--\\s+([^-][^>]*?)\\s*-->\\s*(\\w+)(${MermaidParserService.SHAPE_PATTERN})?$`);
  private static readonly ARROW_NO_LABEL_REGEX = new RegExp(`^(\\w+)(${MermaidParserService.SHAPE_PATTERN})?\\s*-->\\s*(\\w+)(${MermaidParserService.SHAPE_PATTERN})?$`);
  private static readonly LINE_ALT_LABEL_REGEX = new RegExp(`^(\\w+)(${MermaidParserService.SHAPE_PATTERN})?\\s*--\\s+([^-][^>]*?)\\s*---\\s*(\\w+)(${MermaidParserService.SHAPE_PATTERN})?$`);
  private static readonly LINE_LABEL_REGEX = new RegExp(`^(\\w+)(${MermaidParserService.SHAPE_PATTERN})?\\s*---\\s*\\|([^|]+)\\|\\s*(\\w+)(${MermaidParserService.SHAPE_PATTERN})?$`);
  private static readonly LINE_NO_LABEL_REGEX = new RegExp(`^(\\w+)(${MermaidParserService.SHAPE_PATTERN})?\\s*---\\s*(\\w+)(${MermaidParserService.SHAPE_PATTERN})?$`);
  private static readonly NODE_DEF_REGEX = new RegExp(`^(\\w+)(${MermaidParserService.SHAPE_PATTERN})$`);

  /**
   * Pre-process Mermaid string to normalize multiline labels
   * LLMs sometimes generate \n inside node labels which breaks line-by-line parsing
   */
  private preprocessMermaid(mermaid: string): string {
    // Replace newlines inside brackets/shapes with spaces
    // Handles: [text], {text}, (text), ((text)), [[text]], ([text])
    return mermaid.replace(
      /(\[[^\]]*)\n([^\]]*\])|(\{[^\}]*)\n([^\}]*\})|(\([^\)]*)\n([^\)]*\))/g,
      (match, p1, p2, p3, p4, p5, p6) => {
        if (p1 && p2) return `${p1} ${p2}`;
        if (p3 && p4) return `${p3} ${p4}`;
        if (p5 && p6) return `${p5} ${p6}`;
        return match;
      }
    );
  }

  /**
   * Parse Mermaid flowchart syntax into AST
   */
  parse(mermaid: string): FlowchartAST {
    // Pre-process to handle multiline labels
    const normalized = this.preprocessMermaid(mermaid);
    
    const lines = normalized
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.startsWith('%%')); // Remove empty lines and comments

    if (lines.length === 0) {
      throw new ParseError('Empty flowchart');
    }

    // Parse direction from first line
    const firstLine = lines[0];
    const direction = this.parseDirection(firstLine);
    if (!direction) {
      throw new ParseError(`Invalid flowchart declaration: ${firstLine}. Expected "flowchart TD/LR/BT/RL" or "graph TD/LR"`);
    }

    const nodes = new Map<
      string,
      { id: string; label: string; shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle'; icon?: string }
    >();
    const edges: Array<{ from: string; to: string; type: 'arrow' | 'line'; label?: string }> = [];

    // Parse remaining lines
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      this.parseLine(line, nodes, edges);
    }

    // Validate at least one node exists
    if (nodes.size === 0) {
      throw new ParseError('Flowchart must contain at least one node');
    }

    // Validate all edge references exist
    for (const edge of edges) {
      if (!nodes.has(edge.from)) {
        throw new ParseError(`Edge references undefined node: ${edge.from}`);
      }
      if (!nodes.has(edge.to)) {
        throw new ParseError(`Edge references undefined node: ${edge.to}`);
      }
    }

    return { direction, nodes, edges };
  }

  /**
   * Parse direction from flowchart declaration
   */
  private parseDirection(line: string): FlowchartAST['direction'] | null {
    // Match: flowchart TD, flowchart LR, flowchart BT, flowchart RL
    // Or: graph TD, graph LR
    const match = line.match(/^(flowchart|graph)\s+(TD|LR|BT|RL)$/i);
    if (!match) {
      return null;
    }
    return match[2].toUpperCase() as FlowchartAST['direction'];
  }

  /**
   * Parse a single line (node definition or edge)
   */
  private parseLine(
    line: string,
    nodes: Map<string, { id: string; label: string; shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle'; icon?: string }>,
    edges: Array<{ from: string; to: string; type: 'arrow' | 'line'; label?: string }>
  ): void {
    // Try to parse as edge first (most common)
    const edgeMatch = this.parseEdge(line);
    if (edgeMatch) {
      edges.push(edgeMatch);
      
      // Extract nodes from edge (inline definitions)
      if (edgeMatch.fromNode) {
        this.addNode(edgeMatch.fromNode.id, edgeMatch.fromNode.label, edgeMatch.fromNode.shape, nodes, edgeMatch.fromNode.icon);
      } else {
        // If node not defined inline, create it with id as label
        this.addNode(edgeMatch.from, edgeMatch.from, 'rectangle', nodes);
      }
      
      if (edgeMatch.toNode) {
        this.addNode(edgeMatch.toNode.id, edgeMatch.toNode.label, edgeMatch.toNode.shape, nodes, edgeMatch.toNode.icon);
      } else {
        // If node not defined inline, create it with id as label
        this.addNode(edgeMatch.to, edgeMatch.to, 'rectangle', nodes);
      }
      
      return;
    }

    // Try to parse as standalone node definition
    const nodeMatch = this.parseNodeDefinition(line);
    if (nodeMatch) {
      this.addNode(nodeMatch.id, nodeMatch.label, nodeMatch.shape, nodes, nodeMatch.icon);
      return;
    }

    // If neither matches, it's invalid syntax
    throw new ParseError(`Invalid syntax: ${line}`);
  }

  /**
   * Helper to extract edge data from a regex match
   */
  private createEdgeFromMatch(
    match: RegExpMatchArray,
    type: 'arrow' | 'line',
    hasLabel: boolean
  ): {
    from: string;
    to: string;
    type: 'arrow' | 'line';
    label?: string;
    fromNode?: {
      id: string;
      label: string;
      shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle';
      icon?: string;
    };
    toNode?: {
      id: string;
      label: string;
      shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle';
      icon?: string;
    };
  } {
    const fromId = match[1];
    const fromShape = match[2];
    // If there is a label, it's at index 3, and destination is at 4.
    // If no label, destination is at 3 (and index 4 is destination shape).
    const label = hasLabel ? match[3].trim() : undefined;
    const toId = hasLabel ? match[4] : match[3];
    const toShape = hasLabel ? match[5] : match[4];
    
    return {
      from: fromId,
      to: toId,
      type,
      label,
      fromNode: fromShape ? this.parseInlineNode(fromId, fromShape) : undefined,
      toNode: toShape ? this.parseInlineNode(toId, toShape) : undefined,
    };
  }

  /**
   * Parse edge: A --> B, A -->|label| B, A -- label --> B, A --- B, A ---|label| B, A -- label --- B
   * Also handles inline definitions: A[Start] --> B[End]
   */
  private parseEdge(line: string): {
    from: string;
    to: string;
    type: 'arrow' | 'line';
    label?: string;
    fromNode?: { id: string; label: string; shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle'; icon?: string };
    toNode?: { id: string; label: string; shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle'; icon?: string };
  } | null {
    // Match arrow: --> or ==>
    const arrowMatch = line.match(MermaidParserService.ARROW_REGEX);
    if (arrowMatch) return this.createEdgeFromMatch(arrowMatch, 'arrow', true);

    const arrowAltLabelMatch = line.match(MermaidParserService.ARROW_ALT_LABEL_REGEX);
    if (arrowAltLabelMatch) return this.createEdgeFromMatch(arrowAltLabelMatch, 'arrow', true);

    const arrowNoLabelMatch = line.match(MermaidParserService.ARROW_NO_LABEL_REGEX);
    if (arrowNoLabelMatch) return this.createEdgeFromMatch(arrowNoLabelMatch, 'arrow', false);

    // Match line: ---
    const lineAltLabelMatch = line.match(MermaidParserService.LINE_ALT_LABEL_REGEX);
    if (lineAltLabelMatch) return this.createEdgeFromMatch(lineAltLabelMatch, 'line', true);

    const lineLabelMatch = line.match(MermaidParserService.LINE_LABEL_REGEX);
    if (lineLabelMatch) return this.createEdgeFromMatch(lineLabelMatch, 'line', true);

    const lineNoLabelMatch = line.match(MermaidParserService.LINE_NO_LABEL_REGEX);
    if (lineNoLabelMatch) return this.createEdgeFromMatch(lineNoLabelMatch, 'line', false);

    return null;
  }

  /**
   * Parse inline node definition from shape syntax
   */
  private parseInlineNode(
    id: string,
    shapeSyntax: string
  ): { id: string; label: string; shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle'; icon?: string } {
    // Extract label from shape syntax
    let label = '';
    let shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle' = 'rectangle';

    // Check more specific patterns first to avoid false matches
    // Stadium (official Mermaid): ([text]) or ([empty])
    if (shapeSyntax.startsWith('([') && shapeSyntax.endsWith('])')) {
      label = shapeSyntax.slice(2, -2);
      shape = 'stadium';
    }
    // Stadium (alternative): [[text]] or [[empty]]
    else if (shapeSyntax.startsWith('[[') && shapeSyntax.endsWith(']]')) {
      label = shapeSyntax.slice(2, -2);
      shape = 'stadium';
    }
    // Circle: ((text)) or ((empty))
    else if (shapeSyntax.startsWith('((') && shapeSyntax.endsWith('))')) {
      label = shapeSyntax.slice(2, -2);
      shape = 'circle';
    }
    // Rectangle: [text] or [] (empty) - must check after stadium to avoid false match
    else if (shapeSyntax.startsWith('[') && shapeSyntax.endsWith(']')) {
      label = shapeSyntax.slice(1, -1);
      shape = 'rectangle';
    }
    // Diamond: {text} or {} (empty)
    else if (shapeSyntax.startsWith('{') && shapeSyntax.endsWith('}')) {
      label = shapeSyntax.slice(1, -1);
      shape = 'diamond';
    }
    // Rounded/Ellipse: (text) or () (empty)
    else if (shapeSyntax.startsWith('(') && shapeSyntax.endsWith(')')) {
      label = shapeSyntax.slice(1, -1);
      shape = 'ellipse';
    }
    else {
      throw new ParseError(`Invalid shape syntax: ${shapeSyntax}`);
    }

    // Strip surrounding quotes if present (Mermaid uses "text" for labels with special chars)
    if ((label.startsWith('"') && label.endsWith('"')) || 
        (label.startsWith("'") && label.endsWith("'"))) {
      label = label.slice(1, -1);
    }

    // If label is empty, fall back to node ID (matches Mermaid behavior)
    if (label === '') {
      label = id;
    }

    const { label: cleanLabel, icon } = this.extractIcon(label);

    return { id, label: cleanLabel, shape, icon };
  }

  /**
   * Parse standalone node definition: A[text], A{text}, etc.
   */
  private parseNodeDefinition(line: string): {
    id: string;
    label: string;
    shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle';
    icon?: string;
  } | null {
    // Match: ID[text], ID[] (empty), ID{text}, ID{} (empty), ID(text), ID() (empty), ID((text)), ID((empty)), ID[[text]], ID[[empty]], ID([text]), ID([empty])
    // Note: Order matters - more specific patterns first (([text]) before (text), empty patterns before non-empty)
    const match = line.match(MermaidParserService.NODE_DEF_REGEX);
    if (!match) {
      return null;
    }

    const id = match[1];
    const shapeSyntax = match[2];
    const node = this.parseInlineNode(id, shapeSyntax);
    return node;
  }

  /**
   * Add node to map (avoid duplicates)
   */
  private addNode(
    id: string,
    label: string,
    shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle',
    nodes: Map<string, { id: string; label: string; shape: 'rectangle' | 'diamond' | 'ellipse' | 'stadium' | 'circle'; icon?: string }>,
    icon?: string
  ): void {
    // If node already exists, update label if new label is different from id
    // This handles cases where node is first created with id as label, then redefined with inline definition
    if (nodes.has(id)) {
      const existing = nodes.get(id)!;
      // Update label if:
      // 1. New label is different from id (inline definition)
      // 2. Or existing label equals id (was auto-created, should be updated)
      if (label !== id || existing.label === existing.id) {
        existing.label = label;
        existing.shape = shape;
        existing.icon = icon ?? existing.icon;
      }
      if (icon && !existing.icon) {
        existing.icon = icon;
      }
      return;
    }

    nodes.set(id, { id, label, shape, icon });
  }

  /**
   * Extract "::icon(...)" suffix from a label, returning clean label + icon.
   */
  private extractIcon(label: string): { label: string; icon?: string } {
    const iconMatch = label.match(/::icon\(([^)]+)\)/i);
    if (!iconMatch || iconMatch.index === undefined) {
      return { label };
    }
    const icon = iconMatch[1].trim();
    const cleanLabel = (label.slice(0, iconMatch.index) + label.slice(iconMatch.index + iconMatch[0].length)).trim();
    return { label: cleanLabel, icon: icon || undefined };
  }
}

// Singleton instance
export const mermaidParserService = new MermaidParserService();
