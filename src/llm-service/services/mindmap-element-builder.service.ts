/**
 * Mindmap Element Builder Service
 *
 * Converts mindmap layout to Excalidraw elements with shared styling.
 */

import { ExcalidrawElement } from '../contracts';
import {
  ExcalidrawBaseBuilderService,
  IndexGenerator,
  formatLabelWithIcon,
} from './excalidraw-base-builder.service';
import { MindmapLayoutResult } from './mindmap-layout.service';

export class MindmapElementBuilderService {
  private readonly baseBuilder = new ExcalidrawBaseBuilderService('mindmap_');

  build(
    layout: MindmapLayoutResult,
    existingElementIds?: Set<string>,
    startAfterIndex?: string | null
  ): ExcalidrawElement[] {
    const elements: ExcalidrawElement[] = [];
    const nodeElementMap = new Map<string, ExcalidrawElement>();
    const indexGenerator = new IndexGenerator(startAfterIndex);
    const generateId = () => this.baseBuilder.generateId(existingElementIds);

    const groupId = generateId();

    for (const node of layout.nodes) {
      const labelText = formatLabelWithIcon(node.label, node.icon);

      const shapeElement = this.baseBuilder.createShapeElement(
        { ...node, shape: 'rectangle' },
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId,
        }
      );
      nodeElementMap.set(node.id, shapeElement);
      elements.push(shapeElement);

      const textElement = this.baseBuilder.createLabelTextElement(
        { ...node, shape: 'rectangle' },
        labelText,
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId,
          fontSize: 20,
          lineHeight: 1.25,
          boundToId: shapeElement.id,
        }
      );
      elements.push(textElement);

      shapeElement.boundElements = [
        { id: textElement.id, type: 'text' },
      ];
    }

    for (const edge of layout.edges) {
      const fromElement = nodeElementMap.get(edge.from);
      const toElement = nodeElementMap.get(edge.to);
      if (!fromElement || !toElement) continue;

      const lineElement = this.baseBuilder.createArrowElement(
        edge,
        fromElement.id,
        toElement.id,
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId,
          type: 'line',
        }
      );
      elements.push(lineElement);

      fromElement.boundElements = [
        ...(fromElement.boundElements || []),
        { id: lineElement.id, type: 'arrow' },
      ];
      toElement.boundElements = [
        ...(toElement.boundElements || []),
        { id: lineElement.id, type: 'arrow' },
      ];
    }

    return elements;
  }
}

export const mindmapElementBuilderService = new MindmapElementBuilderService();
