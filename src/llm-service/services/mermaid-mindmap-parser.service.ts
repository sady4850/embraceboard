/**
 * Mermaid Mindmap Parser Service
 *
 * Parses Mermaid mindmap syntax into a tree representation.
 */

export interface MindmapNode {
  id: string;
  label: string;
  icon?: string;
  children: MindmapNode[];
  level: number;
}

export class MindmapParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MindmapParseError';
  }
}

export class MermaidMindmapParserService {
  parse(mermaid: string): { root: MindmapNode; nodeCount: number } {
    const lines = mermaid
      .split('\n')
      .map(line => line.replace(/\r$/, ''))
      .map(line => line.replace(/\t/g, '  ')); // normalize tabs to two spaces

    const isIgnorable = (raw: string): boolean => {
      const t = raw.trim();
      if (t.length === 0) return true;
      // Mermaid comment lines
      if (t.startsWith('%%')) return true;
      // LLMs sometimes wrap Mermaid in code fences; ignore them.
      if (t.startsWith('```')) return true;
      return false;
    };

    const meaningfulLines = lines
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.startsWith('%%') && !line.startsWith('```'));

    if (meaningfulLines.length === 0) {
      throw new MindmapParseError('Mindmap definition is empty');
    }

    const firstLineIndex = lines.findIndex(line => {
      const trimmed = line.trim();
      return !isIgnorable(trimmed);
    });

    if (firstLineIndex === -1) {
      throw new MindmapParseError('Mindmap definition is empty');
    }

    const firstLine = lines[firstLineIndex].trim();
    if (!/^mindmap\b/i.test(firstLine)) {
      throw new MindmapParseError(`Invalid declaration "${firstLine}". First non-comment line must be "mindmap".`);
    }

    let root: MindmapNode | undefined;
    const stack: MindmapNode[] = [];
    let nodeCounter = 0;
    let nodeCount = 0;
    let baseIndent: number | null = null;

    for (let i = firstLineIndex + 1; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();
      if (isIgnorable(trimmed)) continue;

      const { level, label, icon, resolvedBaseIndent } = this.parseContentLine(rawLine, i + 1, baseIndent);
      if (resolvedBaseIndent !== null && baseIndent === null) {
        baseIndent = resolvedBaseIndent;
      }

      if (level === 1 && root) {
        throw new MindmapParseError(`Multiple root nodes detected at line ${i + 1}. Only one root is allowed.`);
      }
      if (level > stack.length + 1) {
        throw new MindmapParseError(`Invalid indentation at line ${i + 1}: cannot jump from level ${stack.length || 0} to ${level}.`);
      }

      const parent = level === 1 ? undefined : stack[level - 2];
      if (level > 1 && !parent) {
        throw new MindmapParseError(`Orphan node at line ${i + 1}: no parent found for level ${level}.`);
      }

      const node: MindmapNode = {
        id: `node_${nodeCounter++}`,
        label,
        icon,
        children: [],
        level,
      };
      nodeCount += 1;

      if (parent) {
        parent.children.push(node);
      } else {
        root = node;
      }

      stack[level - 1] = node;
      stack.length = level; // truncate deeper levels
    }

    if (!root) {
      throw new MindmapParseError('Mindmap must contain at least one node below the "mindmap" declaration.');
    }

    return { root, nodeCount };
  }

  private parseContentLine(
    line: string,
    lineNumber: number,
    baseIndent: number | null
  ): { level: number; label: string; icon?: string; resolvedBaseIndent: number | null } {
    const normalized = line.replace(/\t/g, '  ');
    const leadingSpacesMatch = normalized.match(/^ */);
    const leadingSpaces = leadingSpacesMatch ? leadingSpacesMatch[0].length : 0;
    let content = normalized.slice(leadingSpaces);

    let levelFromMarkers: number | null = null;
    const starMatch = content.match(/^(\*+)\s+/);
    if (starMatch) {
      levelFromMarkers = starMatch[1].length;
      content = content.slice(starMatch[0].length);
    } else if (content.startsWith('- ')) {
      // Treat "-" as a list-item marker only; depth comes from indentation (Mermaid mindmap style).
      // This allows:
      // mindmap
      //   - Root
      //     - Child
      content = content.slice(2);
    }

    let level: number;
    let resolvedBaseIndent: number | null = null;

    if (levelFromMarkers !== null) {
      level = levelFromMarkers;
    } else {
      resolvedBaseIndent = baseIndent ?? leadingSpaces;
      const indentDepth = leadingSpaces - resolvedBaseIndent;
      if (indentDepth < 0) {
        throw new MindmapParseError(`Invalid indentation at line ${lineNumber}: indentation is less than the root.`);
      }
      if (indentDepth % 2 !== 0) {
        throw new MindmapParseError(
          `Invalid indentation at line ${lineNumber}: indentation must use multiples of 2 spaces (tabs are treated as 2 spaces).`
        );
      }
      const depthSteps = Math.floor(indentDepth / 2);
      level = depthSteps + 1;
    }

    if (level < 1) {
      throw new MindmapParseError(`Invalid level at line ${lineNumber}.`);
    }

    // Extract icon segment if present (e.g., "::icon(fa fa-book)")
    let icon: string | undefined;
    const iconMatch = content.match(/::icon\(([^)]+)\)/i);
    if (iconMatch && iconMatch.index !== undefined) {
      icon = iconMatch[1].trim();
      content = (content.slice(0, iconMatch.index) + content.slice(iconMatch.index + iconMatch[0].length)).trim();
    }

    const label = content.trim();
    if (!label) {
      throw new MindmapParseError(`Empty node label at line ${lineNumber}.`);
    }

    return { level, label, icon, resolvedBaseIndent };
  }
}

export const mermaidMindmapParserService = new MermaidMindmapParserService();
