/**
 * Shared Mermaid utilities
 */

export interface MermaidNormalizedLines {
  lines: string[];
  firstMeaningfulLineIndex: number;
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
