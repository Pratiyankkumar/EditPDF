import { parseColor } from './add.ts';
import { addMark, readViewMatrix, writeMatrix, type Bounds } from './engine.ts';
import { boundsOf, checkRect, ITEM_MARKS, matrixFor, type ItemContext, type ViewRect } from './item.ts';
import { isStroked, STROKE_WIDTH, STROKES, type ShapeKind } from './shapeKinds.ts';

// PDFium's names for how a path is painted.
const FILL_NONE = 0;
const FILL_ALTERNATE = 1;
const ROUND = 1;

/** Makes a filled square from (0, 0) to (1, 1). */
function makeBox(context: ItemContext, kind: 'whiteout' | 'highlight', color: string): number {
  const { engine } = context;
  const { red, green, blue } = parseColor(color);
  const object = engine.FPDFPageObj_CreateNewRect(0, 0, 1, 1);
  if (!object) throw new Error('The shape could not be created');
  const painted =
    engine.FPDFPageObj_SetFillColor(object, red, green, blue, 255) &&
    engine.FPDFPath_SetDrawMode(object, FILL_ALTERNATE, false);
  if (!painted) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('The shape could not be created');
  }
  // A highlighter darkens the paper and leaves the ink on it as dark as it was.
  if (kind === 'highlight') engine.FPDFPageObj_SetBlendMode(object, 'Multiply');
  return object;
}

/** Makes the pen lines of a tick or a cross, inside the square from (0, 0) to (1, 1). */
function makeStrokes(context: ItemContext, kind: 'tick' | 'cross', color: string): number {
  const { engine } = context;
  const { red, green, blue } = parseColor(color);
  // The lines are written down from the top of the box, and a path is measured up from its bottom.
  const lines = STROKES[kind].map((line) => line.map(([x, y]) => [x, 1 - y] as const));
  const object = engine.FPDFPageObj_CreateNewPath(lines[0][0][0], lines[0][0][1]);
  if (!object) throw new Error('The shape could not be created');

  let drawn = true;
  lines.forEach((line, index) => {
    line.forEach(([x, y], point) => {
      // The first point of the first line is where the path was begun.
      if (index === 0 && point === 0) return;
      drawn &&= point === 0 ? engine.FPDFPath_MoveTo(object, x, y) : engine.FPDFPath_LineTo(object, x, y);
    });
  });
  drawn &&=
    engine.FPDFPageObj_SetStrokeColor(object, red, green, blue, 255) &&
    engine.FPDFPageObj_SetStrokeWidth(object, STROKE_WIDTH) &&
    engine.FPDFPageObj_SetLineCap(object, ROUND) &&
    engine.FPDFPageObj_SetLineJoin(object, ROUND) &&
    engine.FPDFPath_SetDrawMode(object, FILL_NONE, true);
  if (!drawn) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('The shape could not be created');
  }
  return object;
}

/**
 * Puts a shape on a page, on top of what is already there, filling the
 * rectangle given. `color` is written as #rrggbb. Like an image it is drawn
 * upright as the reader sees the page, even on a page stored sideways.
 * Returns the part of the page the shape covers.
 *
 * A whiteout hides what is under it and no more: the text it covers is still
 * in the file, where it can be searched for and copied.
 */
export function placeShape(context: ItemContext, kind: ShapeKind, color: string, rect: ViewRect): Bounds {
  const { engine, page, viewWidth, viewHeight } = context;
  checkRect(context, kind, rect);

  const object = isStroked(kind) ? makeStrokes(context, kind, color) : makeBox(context, kind, color);
  const matrix = matrixFor(readViewMatrix(engine, page, viewWidth, viewHeight), rect);
  // Labelled as the editor's own, and with what it is, so it can be taken hold of again later.
  if (!writeMatrix(engine, object, matrix) || !addMark(engine, object, ITEM_MARKS[kind])) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('The shape could not be created');
  }
  engine.FPDFPage_InsertObject(page, object);
  return boundsOf(matrix);
}
