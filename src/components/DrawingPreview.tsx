import { cornersOf, drawingPath, isFilled, svgPath } from '../pdf/drawing.ts';
import type { DrawKind } from '../pdf/shapeKinds.ts';

interface Props {
  kind: DrawKind;
  /** Written as #rrggbb. */
  color: string;
  /** The thickness of the pen, in PDF points. */
  width: number;
  /** x and y in turn, in PDF points from the page's top-left corner, as a drawing is given to the PDF. */
  points: readonly number[];
  /** CSS pixels per PDF point. */
  zoom: number;
  /** True once it has been drawn and is being added to the PDF. */
  pending?: boolean;
}

/** The path of a drawing as SVG reads one, in CSS pixels, or undefined while it is too short to be one yet. */
function pathFor(kind: DrawKind, points: readonly number[], width: number, zoom: number): string | undefined {
  try {
    return svgPath(drawingPath(kind, points, width), zoom);
  } catch {
    return undefined;
  }
}

/**
 * Something being drawn, as it will look on the page, shown while the pointer
 * is down and until the PDF has it. Its path is worked out by the same code
 * that writes it into the PDF.
 */
export function DrawingPreview({ kind, color, width, points, zoom, pending = false }: Props) {
  const path = pathFor(kind, points, width, zoom);
  if (!path) return null;
  return (
    <svg className={pending ? 'drawing-preview is-pending' : 'drawing-preview'} aria-hidden="true">
      <path
        d={path}
        fill={isFilled(kind) ? color : 'none'}
        stroke={color}
        strokeWidth={width * zoom}
        strokeLinecap="round"
        strokeLinejoin={cornersOf(kind)}
      />
    </svg>
  );
}
