import type { Run } from './analysis.ts';
import { readBounds, readMatrix, readViewMatrix, writeMatrix, type Bounds, type Engine } from './engine.ts';

export interface MoveContext {
  engine: Engine;
  page: number;
  /** Size of the page as shown, in PDF points. */
  viewWidth: number;
  viewHeight: number;
}

/** How far to move text, in PDF points as the reader sees the page: right and down are positive. */
export interface MoveDistance {
  dx: number;
  dy: number;
}

function boundsOf(engine: Engine, objects: number[]): Bounds {
  const area: Bounds = { left: Infinity, bottom: Infinity, right: -Infinity, top: -Infinity };
  for (const object of objects) {
    const bounds = readBounds(engine, object);
    if (!bounds) throw new Error('The text could not be measured');
    area.left = Math.min(area.left, bounds.left);
    area.bottom = Math.min(area.bottom, bounds.bottom);
    area.right = Math.max(area.right, bounds.right);
    area.top = Math.max(area.top, bounds.top);
  }
  return area;
}

/**
 * Moves a run to another place on its page. Nothing about the text itself
 * changes. Returns the two parts of the page that now look different: where
 * the text was, and where it is.
 */
export function applyRunMove(context: MoveContext, run: Run, by: MoveDistance): Bounds[] {
  const { engine, page, viewWidth, viewHeight } = context;
  if (!run.whole) throw new Error('This text cannot be moved on its own');
  if (!Number.isFinite(by.dx) || !Number.isFinite(by.dy)) throw new Error('The text has nowhere to go');

  // The distance is turned from the page as shown into the page's own units, which differ on a page stored sideways.
  const [a, b, c, d] = readViewMatrix(engine, page, viewWidth, viewHeight);
  const pageDx = a * by.dx + c * by.dy;
  const pageDy = b * by.dx + d * by.dy;

  const objects = [...new Set(run.segments.map((segment) => segment.object.handle))];
  const from = boundsOf(engine, objects);
  for (const object of objects) {
    const matrix = readMatrix(engine, object);
    matrix[4] += pageDx;
    matrix[5] += pageDy;
    if (!writeMatrix(engine, object, matrix)) throw new Error('The text could not be moved');
  }
  return [from, boundsOf(engine, objects)];
}
