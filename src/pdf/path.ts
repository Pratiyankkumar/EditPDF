import type { Step } from './drawing.ts';
import { heap, withBuffer, type Color, type Engine } from './engine.ts';

// PDFium's names for the steps of a path, and for how it is painted.
const SEGMENT_LINE = 0;
const SEGMENT_CURVE = 1;
const SEGMENT_MOVE = 2;
const FILL_NONE = 0;
const FILL_ALTERNATE = 1;
const JOIN_MITER = 0;
const ROUND = 1;

export interface Pen {
  color: { red: number; green: number; blue: number };
  /** Thickness, in the units the path is measured in. */
  width: number;
  corners: 'miter' | 'round';
  /** True when the shapes the path closes are filled with the pen's colour too. */
  filled: boolean;
}

/**
 * Makes a path object drawn with a pen. The path must begin with a move. The
 * object belongs to no page yet: it is the caller's to place and insert, or
 * to destroy.
 */
export function makePath(engine: Engine, path: readonly Step[], pen: Pen): number {
  const first = path[0];
  if (!first || first.op !== 'M') throw new Error('A path begins by moving the pen');
  const object = engine.FPDFPageObj_CreateNewPath(first.x, first.y);
  if (!object) throw new Error('The drawing could not be created');

  let drawn = true;
  for (const step of path.slice(1)) {
    if (step.op === 'M') drawn &&= engine.FPDFPath_MoveTo(object, step.x, step.y);
    else if (step.op === 'L') drawn &&= engine.FPDFPath_LineTo(object, step.x, step.y);
    else if (step.op === 'C') {
      drawn &&= engine.FPDFPath_BezierTo(object, step.x1, step.y1, step.x2, step.y2, step.x, step.y);
    } else drawn &&= engine.FPDFPath_Close(object);
  }
  const { red, green, blue } = pen.color;
  drawn &&=
    engine.FPDFPageObj_SetStrokeColor(object, red, green, blue, 255) &&
    engine.FPDFPageObj_SetStrokeWidth(object, pen.width) &&
    engine.FPDFPageObj_SetLineCap(object, ROUND) &&
    engine.FPDFPageObj_SetLineJoin(object, pen.corners === 'miter' ? JOIN_MITER : ROUND) &&
    (!pen.filled || engine.FPDFPageObj_SetFillColor(object, red, green, blue, 255)) &&
    engine.FPDFPath_SetDrawMode(object, pen.filled ? FILL_ALTERNATE : FILL_NONE, true);
  if (!drawn) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('The drawing could not be created');
  }
  return object;
}

/** The steps of a path object, in its own units, or undefined if they cannot be read. */
export function readPath(engine: Engine, object: number): Step[] | undefined {
  const count = engine.FPDFPath_CountSegments(object);
  if (count <= 0) return undefined;
  const steps: Step[] = [];
  // A curve is stored as three points in a row: its two control points, then where it ends.
  let curve: Array<{ x: number; y: number }> = [];
  for (let index = 0; index < count; index++) {
    const segment = engine.FPDFPath_GetPathSegment(object, index);
    if (!segment) return undefined;
    const point = withBuffer(engine, 8, (buffer) => {
      if (!engine.FPDFPathSegment_GetPoint(segment, buffer, buffer + 4)) return undefined;
      const floats = heap(engine).HEAPF32;
      return { x: floats[buffer >> 2], y: floats[(buffer >> 2) + 1] };
    });
    if (!point) return undefined;
    const type = engine.FPDFPathSegment_GetType(segment);
    if (type === SEGMENT_CURVE) {
      curve.push(point);
      if (curve.length === 3) {
        steps.push({ op: 'C', x1: curve[0].x, y1: curve[0].y, x2: curve[1].x, y2: curve[1].y, ...point });
        curve = [];
      }
    } else if (curve.length > 0) {
      return undefined;
    } else if (type === SEGMENT_MOVE || type === SEGMENT_LINE) {
      steps.push({ op: type === SEGMENT_MOVE ? 'M' : 'L', ...point });
    } else {
      return undefined;
    }
    if (curve.length === 0 && engine.FPDFPathSegment_GetClose(segment)) steps.push({ op: 'Z' });
  }
  return curve.length === 0 ? steps : undefined;
}

/** How thick the pen of a path object is, in its own units. */
export function readStrokeWidth(engine: Engine, object: number): number | undefined {
  return withBuffer(engine, 4, (buffer) =>
    engine.FPDFPageObj_GetStrokeWidth(object, buffer) ? heap(engine).HEAPF32[buffer >> 2] : undefined,
  );
}

export function readStrokeColor(engine: Engine, object: number): Color | undefined {
  return withBuffer(engine, 16, (buffer) => {
    if (!engine.FPDFPageObj_GetStrokeColor(object, buffer, buffer + 4, buffer + 8, buffer + 12)) return undefined;
    const values = heap(engine).HEAPU32;
    const base = buffer >> 2;
    return { red: values[base], green: values[base + 1], blue: values[base + 2], alpha: values[base + 3] };
  });
}
