import { cornersOf, drawingPath, isFilled, svgPath } from '../pdf/drawing.ts';
import type { ItemView } from '../pdf/protocol.ts';
import { hasEnds, isDrawn } from '../pdf/shapeKinds.ts';
import type { Box } from './boxGeometry.ts';

interface Props {
  /** The drawing as it is on the page. */
  item: ItemView;
  /** Where its box has been dragged to, and how large, in CSS pixels. */
  to: Box;
  /** For a line or an arrow whose end is being dragged: where its ends are now, in CSS pixels. */
  ends?: readonly number[];
  /** True once it has been let go and is being changed in the PDF. */
  dropped: boolean;
}

/**
 * A drawing while it is being moved or resized: a copy of it, drawn afresh,
 * that follows the pointer. The page's own picture cannot be copied for it,
 * as it is for an image, because whatever lies under a drawing shows through it.
 */
export function DrawnGhost({ item, to, ends, dropped }: Props) {
  const { draw, kind } = item;
  if (!draw || !isDrawn(kind)) return null;
  const className = dropped ? 'drawing-preview is-ghost is-pending' : 'drawing-preview is-ghost';
  const pen = {
    fill: isFilled(kind) ? draw.color : 'none',
    stroke: draw.color,
    strokeWidth: draw.width,
    strokeLinecap: 'round' as const,
    strokeLinejoin: cornersOf(kind),
  };

  if (ends && hasEnds(kind)) {
    // The line as it will be with its end where the pointer is. Too short a one is not drawn, as it would not be kept.
    let path: string | undefined;
    try {
      path = svgPath(drawingPath(kind, ends, draw.width));
    } catch {
      path = undefined;
    }
    return (
      <svg className={className} aria-hidden="true">
        {path && <path d={path} {...pen} />}
      </svg>
    );
  }

  // The drawing's own path, carried from the box it is in to the box it is going to. The pen stays as thick as it is.
  const across = item.width > 0 ? to.width / item.width : 1;
  const down = item.height > 0 ? to.height / item.height : 1;
  const transform = `translate(${to.x} ${to.y}) scale(${across} ${down}) translate(${-item.x} ${-item.y})`;
  return (
    <svg className={className} aria-hidden="true">
      <path d={draw.path} transform={transform} vectorEffect="non-scaling-stroke" {...pen} />
    </svg>
  );
}
