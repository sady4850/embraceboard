/**
 * Kanban Layout Service
 *
 * Converts a parsed Kanban board into positioned rectangles suitable for Excalidraw.
 */

import { KanbanBoard } from './mermaid-kanban-parser.service';
import { getCharWidthFactor } from './mermaid-utils';

export interface KanbanLayoutTitle {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface KanbanLayoutColumn {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface KanbanLayoutCard {
  id: string;
  columnId: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface KanbanLayoutResult {
  title?: KanbanLayoutTitle;
  columns: KanbanLayoutColumn[];
  cards: KanbanLayoutCard[];
  boundingBox: { minX: number; minY: number; maxX: number; maxY: number };
}

const COLUMN_WIDTH = 250;
const COLUMN_GAP = 20;
const COLUMN_INNER_PADDING = 20;
const HEADER_HEIGHT = 60;
const CARD_GAP = 10;

const TITLE_GAP = 24;
const MIN_COLUMN_HEIGHT = 200;

const TITLE_FONT_SIZE = 28;
const HEADER_FONT_SIZE = 20;
const CARD_FONT_SIZE = 18;
const LINE_HEIGHT = 1.25;

export class KanbanLayoutService {
  layout(board: KanbanBoard, viewportCenter?: { x: number; y: number }): KanbanLayoutResult {
    const columns: KanbanLayoutColumn[] = [];
    const cards: KanbanLayoutCard[] = [];

    const boardWidth =
      board.columns.length * COLUMN_WIDTH + Math.max(0, board.columns.length - 1) * COLUMN_GAP;

    // Title (optional)
    let title: KanbanLayoutTitle | undefined;
    let titleHeight = 0;
    if (board.title) {
      const wrappedTitle = this.wrapText(
        board.title,
        this.maxCharsForWidth(boardWidth, TITLE_FONT_SIZE, board.title)
      );
      titleHeight = this.textHeight(wrappedTitle, TITLE_FONT_SIZE);
      title = {
        text: wrappedTitle,
        x: boardWidth / 2,
        y: titleHeight / 2,
        width: boardWidth,
        height: titleHeight,
      };
    }

    const columnsTopY = (title ? titleHeight + TITLE_GAP : 0);

    // Determine a uniform column height so columns align
    const perColumnHeights = board.columns.map(column => {
      const cardHeights = column.cards.map(card => {
        return this.cardHeight(card.label);
      });
      const cardsTotal =
        cardHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, cardHeights.length - 1) * CARD_GAP;
      return Math.max(MIN_COLUMN_HEIGHT, HEADER_HEIGHT + COLUMN_INNER_PADDING * 2 + cardsTotal);
    });
    const columnHeight = perColumnHeights.length > 0 ? Math.max(...perColumnHeights) : MIN_COLUMN_HEIGHT;

    // Place columns and cards
    for (let columnIndex = 0; columnIndex < board.columns.length; columnIndex++) {
      const column = board.columns[columnIndex];
      const columnLeft = columnIndex * (COLUMN_WIDTH + COLUMN_GAP);
      const columnX = columnLeft + COLUMN_WIDTH / 2;
      const columnY = columnsTopY + columnHeight / 2;

      columns.push({
        id: column.id,
        label: this.wrapText(
          column.label,
          this.maxCharsForWidth(COLUMN_WIDTH - COLUMN_INNER_PADDING * 2, HEADER_FONT_SIZE, column.label)
        ),
        x: columnX,
        y: columnY,
        width: COLUMN_WIDTH,
        height: columnHeight,
      });

      const cardWidth = COLUMN_WIDTH - COLUMN_INNER_PADDING * 2;
      let currentCardTopY = columnsTopY + HEADER_HEIGHT + COLUMN_INNER_PADDING;

      for (const card of column.cards) {
        const wrapped = this.wrapText(
          card.label,
          this.maxCharsForWidth(cardWidth, CARD_FONT_SIZE, card.label)
        );
        const height = this.cardHeight(wrapped, true);
        const cardCenterY = currentCardTopY + height / 2;

        cards.push({
          id: card.id,
          columnId: column.id,
          label: wrapped,
          x: columnX,
          y: cardCenterY,
          width: cardWidth,
          height,
        });

        currentCardTopY += height + CARD_GAP;
      }
    }

    // Compute bounding box
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const updateBounds = (x: number, y: number, width: number, height: number): void => {
      minX = Math.min(minX, x - width / 2);
      minY = Math.min(minY, y - height / 2);
      maxX = Math.max(maxX, x + width / 2);
      maxY = Math.max(maxY, y + height / 2);
    };

    if (title) {
      updateBounds(title.x, title.y, title.width, title.height);
    }
    for (const column of columns) {
      updateBounds(column.x, column.y, column.width, column.height);
    }
    for (const card of cards) {
      updateBounds(card.x, card.y, card.width, card.height);
    }

    // Fallback if somehow empty
    if (!isFinite(minX) || !isFinite(minY) || !isFinite(maxX) || !isFinite(maxY)) {
      minX = 0;
      minY = 0;
      maxX = 0;
      maxY = 0;
    }

    const boundingBox = { minX, minY, maxX, maxY };

    // Translate to viewport center if provided
    if (viewportCenter) {
      const centerX = (boundingBox.minX + boundingBox.maxX) / 2;
      const centerY = (boundingBox.minY + boundingBox.maxY) / 2;
      const offsetX = viewportCenter.x - centerX;
      const offsetY = viewportCenter.y - centerY;

      if (title) {
        title.x += offsetX;
        title.y += offsetY;
      }

      for (const column of columns) {
        column.x += offsetX;
        column.y += offsetY;
      }
      for (const card of cards) {
        card.x += offsetX;
        card.y += offsetY;
      }

      boundingBox.minX += offsetX;
      boundingBox.minY += offsetY;
      boundingBox.maxX += offsetX;
      boundingBox.maxY += offsetY;
    }

    return { title, columns, cards, boundingBox };
  }

  private maxCharsForWidth(width: number, fontSize: number, sampleText: string): number {
    const approxCharWidth = fontSize * getCharWidthFactor(sampleText, 0.6, 0.7);
    return Math.max(6, Math.floor(width / approxCharWidth));
  }

  private textHeight(text: string, fontSize: number): number {
    const lines = text.split('\n').length;
    const linePx = fontSize * LINE_HEIGHT;
    // Add some padding to avoid tight bounding
    return lines * linePx + 20;
  }

  private cardHeight(label: string, alreadyWrapped?: boolean): number {
    const wrapped = alreadyWrapped
      ? label
      : this.wrapText(
          label,
          this.maxCharsForWidth(COLUMN_WIDTH - COLUMN_INNER_PADDING * 2, CARD_FONT_SIZE, label)
        );
    const contentHeight = this.textHeight(wrapped, CARD_FONT_SIZE);
    return Math.max(50, contentHeight);
  }

  private wrapText(text: string, maxCharsPerLine: number): string {
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) return '';
    if (cleaned.length <= maxCharsPerLine) return cleaned;

    const words = cleaned.split(' ');
    const lines: string[] = [];
    let current = '';

    const pushCurrent = () => {
      if (current.trim()) lines.push(current.trim());
      current = '';
    };

    for (const word of words) {
      if (!word) continue;

      if (current.length === 0) {
        if (word.length <= maxCharsPerLine) {
          current = word;
        } else {
          // Hard-wrap long tokens
          for (let i = 0; i < word.length; i += maxCharsPerLine) {
            lines.push(word.slice(i, i + maxCharsPerLine));
          }
        }
        continue;
      }

      const next = `${current} ${word}`;
      if (next.length <= maxCharsPerLine) {
        current = next;
        continue;
      }

      pushCurrent();

      if (word.length <= maxCharsPerLine) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxCharsPerLine) {
          lines.push(word.slice(i, i + maxCharsPerLine));
        }
      }
    }

    pushCurrent();
    return lines.join('\n');
  }
}

export const kanbanLayoutService = new KanbanLayoutService();
