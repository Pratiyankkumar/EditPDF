import { isStroked, STROKE_WIDTH, STROKES, type ShapeKind } from '../pdf/shapeKinds.ts';
import type { Box } from './boxGeometry.ts';

interface Props {
  kind: ShapeKind;
  /** Written as #rrggbb. */
  color: string;
  /** Where the shape is on the page, in CSS pixels. */
  box: Box;
  /** True once the shape has been drawn and is being added to the PDF. */
  pending?: boolean;
}

/**
 * A shape as it will look on the page, shown while it is being drawn and
 * until the PDF has it. It is drawn from the same numbers as the real one.
 */
export function ShapePreview({ kind, color, box, pending = false }: Props) {
  const className = ['shape-preview', `is-${kind}`, pending && 'is-pending'].filter(Boolean).join(' ');
  const style = { left: box.x, top: box.y, width: box.width, height: box.height };

  if (!isStroked(kind)) return <div className={className} style={{ ...style, background: color }} />;
  return (
    <svg className={className} style={style} viewBox="0 0 1 1" aria-hidden="true">
      {STROKES[kind].map((line, index) => (
        <polyline
          key={index}
          points={line.map(([x, y]) => `${x},${y}`).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
