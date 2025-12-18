/**
 * Mermaid Kanban Parser Service
 *
 * Parses Mermaid kanban syntax into a board representation.
 * Reference: https://mermaid.js.org/syntax/kanban.html
 */

import { extractIcon, isIgnorableMermaidLine, normalizeMermaidLines } from './mermaid-utils';

export interface KanbanCard {
  id: string;
  label: string;
  icon?: string;
}

export interface KanbanColumn {
  id: string;
  label: string;
  icon?: string;
  cards: KanbanCard[];
}

export interface KanbanBoard {
  title?: string;
  titleIcon?: string;
  columns: KanbanColumn[];
}

export class KanbanParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KanbanParseError';
  }
}

export class MermaidKanbanParserService {
  parse(mermaid: string): { board: KanbanBoard; columnCount: number; cardCount: number } {
    const { lines, firstMeaningfulLineIndex: firstLineIndex } = normalizeMermaidLines(mermaid);
    if (firstLineIndex === -1) {
      throw new KanbanParseError('Kanban definition is empty');
    }

    const firstLine = lines[firstLineIndex].trim();
    if (!/^kanban\b/i.test(firstLine)) {
      throw new KanbanParseError(`Invalid declaration "${firstLine}". First non-comment line must be "kanban".`);
    }

    const board: KanbanBoard = { columns: [] };

    let columnCounter = 0;
    let cardCounter = 0;

    let currentColumn: KanbanColumn | null = null;

    for (let i = firstLineIndex + 1; i < lines.length; i++) {
      const rawLine = lines[i];
      if (isIgnorableMermaidLine(rawLine)) continue;

      const trimmed = rawLine.trim();

      // Directives are recognized regardless of indentation (v1 strict subset).
      if (/^title\b/i.test(trimmed)) {
        if (board.title) {
          throw new KanbanParseError(`Duplicate title at line ${i + 1}. Only one "title" is allowed.`);
        }
        const titleText = trimmed.replace(/^title\s+/i, '').trim();
        if (!titleText) {
          throw new KanbanParseError(`Empty title at line ${i + 1}.`);
        }
        const { label, icon } = extractIcon(titleText);
        const normalizedLabel = this.normalizeLabel(label);
        if (!normalizedLabel) {
          throw new KanbanParseError(`Empty title at line ${i + 1}.`);
        }
        board.title = normalizedLabel;
        board.titleIcon = icon;
        continue;
      }

      if (/^section\b/i.test(trimmed)) {
        const sectionText = trimmed.replace(/^section\s+/i, '').trim();
        if (!sectionText) {
          throw new KanbanParseError(`Empty section title at line ${i + 1}.`);
        }
        const { label, icon } = extractIcon(sectionText);
        const normalizedLabel = this.normalizeLabel(label);
        if (!normalizedLabel) {
          throw new KanbanParseError(`Empty section title at line ${i + 1}.`);
        }
        currentColumn = {
          id: `column_${columnCounter++}`,
          label: normalizedLabel,
          icon,
          cards: [],
        };
        board.columns.push(currentColumn);
        continue;
      }

      // Card line (must be within a section)
      if (!currentColumn) {
        throw new KanbanParseError(`Card found before any section at line ${i + 1}. Add "section <title>" first.`);
      }

      let cardText = trimmed;
      if (cardText.startsWith('- ')) {
        cardText = cardText.slice(2).trim();
      }

      const { label, icon } = extractIcon(cardText);
      const normalizedLabel = this.normalizeLabel(label);

      if (!normalizedLabel) {
        throw new KanbanParseError(`Empty card label at line ${i + 1}.`);
      }

      currentColumn.cards.push({
        id: `card_${cardCounter++}`,
        label: normalizedLabel,
        icon,
      });
    }

    if (board.columns.length === 0) {
      throw new KanbanParseError('Kanban must contain at least one "section <title>".');
    }

    const cardCount = board.columns.reduce((acc, c) => acc + c.cards.length, 0);
    if (cardCount === 0) {
      throw new KanbanParseError('Kanban must contain at least one card under a section.');
    }

    return {
      board,
      columnCount: board.columns.length,
      cardCount,
    };
  }

  private normalizeLabel(label: string): string {
    const trimmed = label.trim();
    const bracketWrapped = trimmed.match(/^\[(.*)\]$/);
    if (bracketWrapped) {
      return bracketWrapped[1].trim();
    }
    return trimmed;
  }
}

export const mermaidKanbanParserService = new MermaidKanbanParserService();
