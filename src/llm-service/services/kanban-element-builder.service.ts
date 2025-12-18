/**
 * Kanban Element Builder Service
 *
 * Converts kanban layout to Excalidraw elements with consistent styling and bindings.
 */

import { ExcalidrawElement } from '../contracts';
import { KanbanLayoutResult } from './kanban-layout.service';
import { ExcalidrawBaseBuilderService, IndexGenerator } from './excalidraw-base-builder.service';

const HEADER_HEIGHT = 60;
const TEXT_PADDING = 12;

export class KanbanElementBuilderService {
  private readonly baseBuilder = new ExcalidrawBaseBuilderService('kanban_');

  build(
    layout: KanbanLayoutResult,
    existingElementIds?: Set<string>,
    startAfterIndex?: string | null
  ): ExcalidrawElement[] {
    const elements: ExcalidrawElement[] = [];
    const indexGenerator = new IndexGenerator(startAfterIndex);
    const generateId = () => this.baseBuilder.generateId(existingElementIds);

    const boardGroupId = generateId();

    // Title (optional)
    if (layout.title) {
      const titleNode = {
        id: 'title',
        x: layout.title.x,
        y: layout.title.y,
        width: layout.title.width,
        height: layout.title.height,
        label: layout.title.text,
        shape: 'rectangle',
      } as const;

      const titleText = this.baseBuilder.createLabelTextElement(titleNode, layout.title.text, {
        id: generateId(),
        index: indexGenerator.next(),
        groupId: boardGroupId,
        fontSize: 28,
        lineHeight: 1.25,
        width: Math.max(40, layout.title.width - TEXT_PADDING * 2),
        height: Math.max(30, layout.title.height),
        x: layout.title.x - (layout.title.width - TEXT_PADDING * 2) / 2,
        y: layout.title.y - layout.title.height / 2,
        textAlign: 'center',
        verticalAlign: 'top',
      });
      elements.push(titleText);
    }

    // Columns + headers
    for (const column of layout.columns) {
      const columnRect = this.baseBuilder.createShapeElement(
        { ...column, shape: 'rectangle' },
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId: boardGroupId,
          backgroundColor: '#f3f3f3',
        }
      );
      elements.push(columnRect);

      const headerCenterY = column.y - column.height / 2 + HEADER_HEIGHT / 2;
      const headerTopY = headerCenterY - HEADER_HEIGHT / 2;
      const headerRect = this.baseBuilder.createShapeElement(
        {
          id: `${column.id}_header`,
          x: column.x,
          y: headerCenterY,
          width: column.width,
          height: HEADER_HEIGHT,
          label: column.label,
          shape: 'rectangle',
        },
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId: boardGroupId,
          backgroundColor: '#e9e9e9',
        }
      );
      elements.push(headerRect);

      const headerTextWidth = Math.max(40, column.width - TEXT_PADDING * 2);
      const headerTextHeight = Math.max(24, HEADER_HEIGHT - TEXT_PADDING * 2);
      const headerText = this.baseBuilder.createLabelTextElement(
        {
          id: `${column.id}_header_text`,
          x: column.x,
          y: headerCenterY,
          width: column.width,
          height: HEADER_HEIGHT,
          label: column.label,
          shape: 'rectangle',
        },
        column.label,
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId: boardGroupId,
          fontSize: 20,
          lineHeight: 1.25,
          boundToId: headerRect.id,
          width: headerTextWidth,
          height: headerTextHeight,
          textAlign: 'center',
          verticalAlign: 'middle',
        }
      );
      elements.push(headerText);

      headerRect.boundElements = [{ id: headerText.id, type: 'text' }];
    }

    // Cards
    for (const card of layout.cards) {
      const cardRect = this.baseBuilder.createShapeElement(
        { ...card, shape: 'rectangle' },
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId: boardGroupId,
          backgroundColor: '#ffffff',
        }
      );
      elements.push(cardRect);

      const cardText = this.baseBuilder.createLabelTextElement(
        { ...card, shape: 'rectangle' },
        card.label,
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId: boardGroupId,
          fontSize: 18,
          lineHeight: 1.25,
          boundToId: cardRect.id,
          textAlign: 'left',
          // Avoid clipping for multiline labels by giving the text box most of the card height.
          height: Math.max(20, card.height - TEXT_PADDING * 2),
          verticalAlign: 'top',
        }
      );
      elements.push(cardText);

      cardRect.boundElements = [{ id: cardText.id, type: 'text' }];
    }

    return elements;
  }
}

export const kanbanElementBuilderService = new KanbanElementBuilderService();
