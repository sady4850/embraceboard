import {
  ExcalidrawElement,
  Viewport,
  FilterParams,
  ListElementsResponse,
} from '@sady4850/mcp-contracts';

/**
 * Element Filter Service
 *
 * Core filtering logic for canvas elements
 * Applies filters in order: ids → type → tags → textContains → viewport
 * Results sorted by zIndex (asc), then id (asc)
 */
export class ElementFilterService {
  /**
   * Filter elements based on params
   */
  filterElements(
    elements: ExcalidrawElement[],
    filter?: FilterParams,
    viewport?: Viewport
  ): ListElementsResponse {
    let filtered = [...elements];

    // Apply filters in order (short-circuit where possible)
    if (filter) {
      // 1. Filter by IDs
      if (filter.ids && filter.ids.length > 0) {
        const idSet = new Set(filter.ids);
        filtered = filtered.filter((el) => idSet.has(el.id));
      }

      // 2. Filter by type (ANY-of / OR)
      if (filter.type && filter.type.length > 0) {
        const typeSet = new Set(filter.type.map((t: string) => t.toLowerCase()));
        filtered = filtered.filter((el) => typeSet.has(el.type.toLowerCase()));
      }

      // 3. Filter by tags (ANY-of / OR, case-insensitive)
      if (filter.tags && filter.tags.length > 0) {
        const normalizedFilterTags = filter.tags.map((tag: string) =>
          tag.trim().toLowerCase()
        );
        filtered = filtered.filter((el) => {
          const elementTags = (el.meta?.tags || []).map((tag: string) =>
            tag.trim().toLowerCase()
          );
          return normalizedFilterTags.some((filterTag: string) =>
            elementTags.includes(filterTag)
          );
        });
      }

      // 4. Filter by text content (case-insensitive substring)
      if (filter.textContains) {
        const searchText = filter.textContains.toLowerCase();
        filtered = filtered.filter((el) => {
          return el.text && el.text.toLowerCase().includes(searchText);
        });
      }
    }

    // Determine viewport usage and annotate elements
    let usedViewport: Viewport | undefined = viewport;
    const viewportFlagged = viewport
      ? filtered.map((el) => ({ ...el, isInViewport: this.intersectsViewport(el, viewport!) }))
      : filtered.map((el) => ({ ...el, isInViewport: false }));

    // Sort by zIndex (ascending), then by id (ascending)
    viewportFlagged.sort((a, b) => {
      const zIndexA = a.zIndex ?? 0;
      const zIndexB = b.zIndex ?? 0;
      if (zIndexA !== zIndexB) {
        return zIndexA - zIndexB;
      }
      return a.id.localeCompare(b.id);
    });

    return {
      elements: viewportFlagged,
      count: viewportFlagged.length,
      usedViewport,
    };
  }

  /**
   * Check if element's AABB intersects viewport
   * For rotated elements, the AABB encompasses the rotated shape
   */
  private intersectsViewport(element: ExcalidrawElement, viewport: Viewport): boolean {
    // Calculate element's axis-aligned bounding box (after rotation)
    const bbox = this.getElementAABB(element);

    // Check if bboxes intersect
    return !(
      bbox.x + bbox.width < viewport.x ||
      bbox.x > viewport.x + viewport.width ||
      bbox.y + bbox.height < viewport.y ||
      bbox.y > viewport.y + viewport.height
    );
  }

  /**
   * Get axis-aligned bounding box for element
   * For rotated elements, calculate the AABB that encompasses the rotated shape
   */
  private getElementAABB(element: ExcalidrawElement): {
    x: number;
    y: number;
    width: number;
    height: number;
  } {
    // If no rotation or rotation is 0, return element bounds directly
    if (!element.angle || element.angle === 0) {
      return {
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
      };
    }

    // For rotated elements, calculate AABB that encompasses the rotated rectangle
    // Element center
    const cx = element.x + element.width / 2;
    const cy = element.y + element.height / 2;

    // Half-dimensions
    const hw = element.width / 2;
    const hh = element.height / 2;

    // Rotate the four corners around center
    const cos = Math.cos(element.angle);
    const sin = Math.sin(element.angle);

    const corners = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];

    const rotatedCorners = corners.map((corner) => ({
      x: cx + corner.x * cos - corner.y * sin,
      y: cy + corner.x * sin + corner.y * cos,
    }));

    // Find min/max to get AABB
    const xs = rotatedCorners.map((c) => c.x);
    const ys = rotatedCorners.map((c) => c.y);

    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }
}

// Singleton instance
export const elementFilterService = new ElementFilterService();
