import { ERASER_SIZE } from '../shapeTools.ts';

interface Props {
  /** Where the middle of the eraser went: x and y in turn, in PDF points from the page's top-left corner. */
  points: readonly number[];
  /** CSS pixels per PDF point. */
  zoom: number;
}

const written = (value: number) => String(Math.round(value * 100) / 100);

/**
 * Where the eraser has been rubbed, shown as a pale band while the pointer
 * is down and until the PDF has caught up. It marks the way the eraser went
 * and no more: what it takes away is seen when the page is drawn again.
 */
export function RubberTrail({ points, zoom }: Props) {
  if (points.length < 2) return null;
  const steps: string[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    steps.push(`${index === 0 ? 'M' : 'L'}${written(points[index] * zoom)} ${written(points[index + 1] * zoom)}`);
  }
  // A press with no movement still has somewhere it was: a line back to where it started is drawn as a dot.
  if (steps.length === 1) steps.push(steps[0].replace('M', 'L'));
  return (
    <svg className="drawing-preview rubber-trail" aria-hidden="true">
      <path d={steps.join('')} strokeWidth={ERASER_SIZE} />
    </svg>
  );
}
