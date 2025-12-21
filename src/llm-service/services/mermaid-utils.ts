/**
 * Shared Mermaid utilities
 */

export interface MermaidNormalizedLines {
  lines: string[];
  firstMeaningfulLineIndex: number;
}

export interface TextLineMetrics {
  lines: string[];
  maxLineLength: number;
  lineCount: number;
  hasNonAscii: boolean;
}

export function isIgnorableMermaidLine(raw: string): boolean {
  const t = raw.trim();
  if (t.length === 0) return true;
  if (t.startsWith('%%')) return true;
  if (t.startsWith('```')) return true;
  return false;
}

/**
 * Normalize Mermaid source into consistent line format:
 * - strips trailing CR
 * - converts tabs to two spaces
 * - preserves original indentation
 */
export function normalizeMermaidLines(mermaid: string): MermaidNormalizedLines {
  const lines = mermaid
    .split('\n')
    .map(line => line.replace(/\r$/, ''))
    .map(line => line.replace(/\t/g, '  '));

  const firstMeaningfulLineIndex = lines.findIndex(line => !isIgnorableMermaidLine(line));

  return { lines, firstMeaningfulLineIndex };
}

export function normalizeMermaidLabel(
  label: string,
  options?: { stripWrappingBrackets?: boolean }
): string {
  let normalized = label.trim();

  if (options?.stripWrappingBrackets) {
    const bracketWrapped = normalized.match(/^\[(.*)\]$/);
    if (bracketWrapped) {
      normalized = bracketWrapped[1].trim();
    }
  }

  normalized = normalized
    .replace(/\\\\r\\\\n/g, '\n')
    .replace(/\\\\n/g, '\n')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'");

  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1);
  }

  return normalized.trim();
}

export function getTextLineMetrics(text: string): TextLineMetrics {
  const lines = text.split('\n');
  const maxLineLength = Math.max(...lines.map(line => line.length));
  const hasNonAscii = /[^\u0000-\u007F]/.test(text);
  return {
    lines,
    maxLineLength,
    lineCount: lines.length,
    hasNonAscii,
  };
}

export function getCharWidthFactor(
  text: string,
  asciiFactor = 0.6,
  nonAsciiFactor = 0.7
): number {
  return /[^\u0000-\u007F]/.test(text) ? nonAsciiFactor : asciiFactor;
}

export function estimateTextWidth(
  text: string,
  fontSize: number,
  asciiFactor = 0.6,
  nonAsciiFactor = 0.7
): number {
  const { maxLineLength } = getTextLineMetrics(text);
  const charWidthFactor = getCharWidthFactor(text, asciiFactor, nonAsciiFactor);
  return maxLineLength * (fontSize * charWidthFactor);
}

/**
 * Extract "::icon(...)" suffix from a label, returning clean label + icon.
 * Example: "My Label ::icon(fa-star)" -> { label: "My Label", icon: "fa-star" }
 */
export function extractIcon(text: string): { label: string; icon?: string } {
  const iconMatch = text.match(/::icon\(([^)]+)\)/i);
  if (!iconMatch || iconMatch.index === undefined) {
    return { label: text };
  }
  
  const icon = iconMatch[1].trim();
  // Remove the icon definition from the string and trim whitespace
  const cleanLabel = (
    text.slice(0, iconMatch.index) + 
    text.slice(iconMatch.index + iconMatch[0].length)
  ).trim();
  
  return { label: cleanLabel, icon: icon || undefined };
}
