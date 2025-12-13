/**
 * Excalidraw Element Builder Service
 *
 * Converts flowchart layout to Excalidraw elements with proper bindings.
 */

import { ExcalidrawElement } from '../contracts';
import { LayoutNode, LayoutEdge, LayoutResult } from './flowchart-layout.service';
import {
  ExcalidrawBaseBuilderService,
  IndexGenerator,
  formatLabelWithIcon,
} from './excalidraw-base-builder.service';

export class ExcalidrawElementBuilderService {
  private readonly baseBuilder = new ExcalidrawBaseBuilderService('flowchart_');

  /**
   * Build Excalidraw elements from layout
   */
  build(
    layout: LayoutResult,
    existingElementIds?: Set<string>,
    startAfterIndex?: string | null
  ): ExcalidrawElement[] {
    const elements: ExcalidrawElement[] = [];
    const nodeElementMap = new Map<string, ExcalidrawElement>();
    const indexGenerator = new IndexGenerator(startAfterIndex);

    const generateId = () => this.baseBuilder.generateId(existingElementIds);

    // Generate group ID for entire flowchart (so users can move/delete as unit)
    const flowchartGroupId = generateId();

    // Create shape elements for each node
    for (const node of layout.nodes) {
      const shapeElement = this.baseBuilder.createShapeElement(
        node,
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId: flowchartGroupId,
        }
      );
      nodeElementMap.set(node.id, shapeElement);
      elements.push(shapeElement);

      // Create bound text element for label
      const textElement = this.baseBuilder.createLabelTextElement(
        node,
        formatLabelWithIcon(node.label, node.icon),
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId: flowchartGroupId,
          fontSize: 20,
          lineHeight: 1.25,
          boundToId: shapeElement.id,
        }
      );
      elements.push(textElement);

      // Update shape's boundElements
      shapeElement.boundElements = [
        { id: textElement.id, type: 'text' },
      ];
    }

    // Create arrow/line elements for edges
    for (const edge of layout.edges) {
      const fromElement = nodeElementMap.get(edge.from);
      const toElement = nodeElementMap.get(edge.to);
      if (!fromElement || !toElement) continue;

      const arrowElement = this.baseBuilder.createArrowElement(
        edge,
        fromElement.id,
        toElement.id,
        {
          id: generateId(),
          index: indexGenerator.next(),
          groupId: flowchartGroupId,
          type: edge.type,
        }
      );
      elements.push(arrowElement);

      // Update boundElements on shape elements
      fromElement.boundElements = [
        ...(fromElement.boundElements || []),
        { id: arrowElement.id, type: 'arrow' },
      ];
      toElement.boundElements = [
        ...(toElement.boundElements || []),
        { id: arrowElement.id, type: 'arrow' },
      ];

      // Create label text for edge if present
      // Position label at midpoint of arrow path to avoid overlap
      if (edge.label) {
        const labelText = this.baseBuilder.createEdgeLabelElement(
          edge,
          arrowElement.id,
          {
            id: generateId(),
            index: indexGenerator.next(),
            groupId: flowchartGroupId,
            fontSize: 16,
            lineHeight: 1.25,
          }
        );
        elements.push(labelText);
        arrowElement.boundElements = [
          ...(arrowElement.boundElements || []),
          { id: labelText.id, type: 'text' },
        ];
      }
    }

    return elements;
  }
}

// Singleton instance
export const excalidrawElementBuilderService = new ExcalidrawElementBuilderService();
