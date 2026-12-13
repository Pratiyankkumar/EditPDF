import { parseColor } from './add.ts';
import {
  cornersOf,
  drawingPath,
  fitPath,
  inkRect,
  isFilled,
  MAX_STROKE_WIDTH,
  MIN_STROKE_WIDTH,
  movePath,
  pathBounds,
  rubOut,
  type Step,
} from './drawing.ts';
import { addMark, readMatrix, readViewMatrix, writeMatrix, type Bounds, type Matrix } from './engine.ts';
import { boundsOfRect, checkRect, ITEM_MARKS, type AddedItem, type ItemContext, type ViewRect } from './item.ts';
import { makePath } from './path.ts';
import { hasEnds, isDrawn, type DrawKind } from './shapeKinds.ts';

/** How little a drawing's size may change and still count as only having been moved, in PDF points. */
const SAME_SIZE = 0.01;

/**
 * Makes the page object for a drawing. Its path is written in PDF points
 * measured down from the top-left corner of the box it lies in, and its
 * matrix puts that corner in its place on the page as shown. So the pen keeps
 * its thickness wherever the drawing goes, and moving it changes the matrix alone.
 */
function makeDrawing(
  context: ItemContext,
  view: Matrix,
  kind: DrawKind,
  color: string,
  width: number,
  path: readonly Step[],
): number {
  const { engine } = context;
  const corner = pathBounds(path);
  const object = makePath(engine, movePath(path, -corner.x, -corner.y), {
    color: parseColor(color),
    width,
    corners: cornersOf(kind),
    filled: isFilled(kind),
  });
  const [a, b, c, d, e, f] = view;
  const matrix: Matrix = [a, b, c, d, a * corner.x + c * corner.y + e, b * corner.x + d * corner.y + f];
  // Labelled as the editor's own, and with what it is, so it can be taken hold of again later.
  if (!writeMatrix(engine, object, matrix) || !addMark(engine, object, ITEM_MARKS[kind])) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('The drawing could not be created');
  }
  return object;
}

/**
 * Draws on a page, on top of what is already there. `path` is measured in
 * PDF points from the top-left corner of the page as shown, `width` is the
 * thickness of the pen and `color` is written as #rrggbb. Returns the part
 * of the page the ink covers.
 */
export function placeDrawing(
  context: ItemContext,
  kind: DrawKind,
  color: string,
  width: number,
  path: readonly Step[],
): Bounds {
  const { engine, page, viewWidth, viewHeight } = context;
  const ink = inkRect(path, width);
  checkRect(context, kind, ink);
  const view = readViewMatrix(engine, page, viewWidth, viewHeight);
  engine.FPDFPage_InsertObject(page, makeDrawing(context, view, kind, color, width, path));
  return boundsOfRect(view, ink);
}

/** The colour and the thickness of the pen something is drawn with. */
export interface Look {
  /** Written as #rrggbb. */
  color: string;
  /** In PDF points. */
  width: number;
}

/**
 * Puts another path in the place of a drawing's own, at the same depth among
 * what else is on the page, and in the same colour and thickness unless
 * `look` gives others. A path cannot be changed once made, so the drawing is
 * made again. Returns the two parts of the page that now look different.
 */
function redraw(
  context: ItemContext,
  item: AddedItem & { kind: DrawKind },
  path: readonly Step[],
  look?: Look,
): Bounds[] {
  const { engine, page, viewWidth, viewHeight } = context;
  const { drawn } = item;
  if (!drawn) throw new Error('That is not a drawing');
  const { color, width } = look ?? drawn;
  const ink = inkRect(path, width);
  checkRect(context, item.kind, ink);
  const view = readViewMatrix(engine, page, viewWidth, viewHeight);
  const object = makeDrawing(context, view, item.kind, color, width, path);
  if (!engine.FPDFPage_RemoveObject(page, item.handle)) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('That could not be changed');
  }
  engine.FPDFPageObj_Destroy(item.handle);
  if (!engine.FPDFPage_InsertObjectAtIndex(page, object, item.order)) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('That could not be changed');
  }
  return [boundsOfRect(view, item.rect), boundsOfRect(view, ink)];
}

/**
 * Moves a drawing, or changes its size, so that its ink fills another
 * rectangle of its page. The pen stays as thick as it was. Returns the two
 * parts of the page that now look different.
 */
export function moveDrawing(context: ItemContext, item: AddedItem & { kind: DrawKind }, rect: ViewRect): Bounds[] {
  const { engine, page, viewWidth, viewHeight } = context;
  const { drawn } = item;
  if (!drawn) throw new Error('That is not a drawing');
  checkRect(context, item.kind, rect);

  const sameSize =
    Math.abs(rect.width - item.rect.width) < SAME_SIZE && Math.abs(rect.height - item.rect.height) < SAME_SIZE;
  // A line or an arrow is not stretched like a box: its ends are moved instead.
  if (sameSize || hasEnds(item.kind)) {
    const view = readViewMatrix(engine, page, viewWidth, viewHeight);
    const [a, b, c, d] = view;
    const dx = rect.x - item.rect.x;
    const dy = rect.y - item.rect.y;
    const matrix = readMatrix(engine, item.handle);
    matrix[4] += a * dx + c * dy;
    matrix[5] += b * dx + d * dy;
    if (!writeMatrix(engine, item.handle, matrix)) throw new Error('That could not be moved');
    return [boundsOfRect(view, item.rect), boundsOfRect(view, { ...item.rect, x: rect.x, y: rect.y })];
  }

  // The ink reaches half the pen past the path all round, in the new box as in the old.
  const half = drawn.width / 2;
  const to = {
    x: rect.x + half,
    y: rect.y + half,
    width: Math.max(0, rect.width - drawn.width),
    height: Math.max(0, rect.height - drawn.width),
  };
  return redraw(context, item, fitPath(drawn.path, to));
}

/**
 * Moves the ends of a line or an arrow. `ends` is x and y of where it is to
 * start, then of where it is to end or point, in PDF points from the
 * top-left corner of the page as shown.
 */
export function moveEnds(
  context: ItemContext,
  item: AddedItem & { kind: 'line' | 'arrow' },
  ends: readonly number[],
): Bounds[] {
  if (!item.drawn) throw new Error('That is not a drawing');
  return redraw(context, item, drawingPath(item.kind, ends, item.drawn.width));
}

/**
 * The path a drawing has when its pen is made thicker or thinner. Only an
 * arrow's changes: its head is sized by its pen. Throws if the pen is not
 * one that can be drawn with, or is too thick for so short a line.
 */
export function pathWithPen(item: AddedItem & { kind: DrawKind }, width: number): Step[] {
  if (!item.drawn) throw new Error('That is not a drawing');
  if (!Number.isFinite(width) || width < MIN_STROKE_WIDTH || width > MAX_STROKE_WIDTH) {
    throw new Error(`A pen can be from ${MIN_STROKE_WIDTH} to ${MAX_STROKE_WIDTH} points thick`);
  }
  if (hasEnds(item.kind) && item.drawn.ends) return drawingPath(item.kind, item.drawn.ends, width);
  return item.drawn.path;
}

/**
 * Gives a drawing another colour, another thickness of pen, or both. It
 * stays where it is: the middle of its line does not move, so a thicker pen
 * spreads the ink out on both sides. Returns the parts of the page that now
 * look different.
 */
export function restyleDrawing(context: ItemContext, item: AddedItem & { kind: DrawKind }, look: Look): Bounds[] {
  return redraw(context, item, pathWithPen(item, look.width), look);
}

/** A drawing the rubber touched, and the pieces of it that are left, each a path of its own. */
export interface Rubbed {
  item: AddedItem & { kind: DrawKind };
  pieces: Step[][];
}

/**
 * Finds what a rubber takes away. `rubber` is x and y in turn, the points
 * its middle passed through, in PDF points from the top-left corner of the
 * page as shown, and `radius` is how far it reaches from them. A freehand
 * line loses the part that was rubbed, and what is left of it is kept as
 * lines of their own. A line, an arrow, a box or a circle is a shape, which
 * half of would be none, so one that is touched goes whole. Nothing but
 * drawings is touched at all.
 */
export function rubbedBy(items: readonly AddedItem[], rubber: readonly number[], radius: number): Rubbed[] {
  const rubbed: Rubbed[] = [];
  for (const item of items) {
    const { kind, drawn } = item;
    if (!isDrawn(kind) || !drawn) continue;
    // The rubber's edge has only to meet the edge of the ink, which lies half a pen from the path.
    const left = rubOut(drawn.path, radius + drawn.width / 2, rubber);
    if (left) rubbed.push({ item: { ...item, kind }, pieces: kind === 'pen' ? left : [] });
  }
  return rubbed;
}

/**
 * Takes away what a rubber touched. Each piece left of a freehand line goes
 * back in at the depth the line had. Returns the parts of the page that now
 * look different.
 */
export function eraseDrawings(context: ItemContext, rubbed: readonly Rubbed[]): Bounds[] {
  const { engine, page, viewWidth, viewHeight } = context;
  const view = readViewMatrix(engine, page, viewWidth, viewHeight);
  const areas: Bounds[] = [];
  // From the top of the page's order down, so that the places of those still to come do not shift.
  for (const { item, pieces } of [...rubbed].sort((a, b) => b.item.order - a.item.order)) {
    const { drawn } = item;
    if (!drawn) continue;
    if (!engine.FPDFPage_RemoveObject(page, item.handle)) throw new Error('That could not be rubbed out');
    engine.FPDFPageObj_Destroy(item.handle);
    pieces.forEach((piece, index) => {
      const object = makeDrawing(context, view, item.kind, drawn.color, drawn.width, piece);
      if (!engine.FPDFPage_InsertObjectAtIndex(page, object, item.order + index)) {
        engine.FPDFPageObj_Destroy(object);
        throw new Error('That could not be rubbed out');
      }
    });
    // Every piece lies within where the whole line was.
    areas.push(boundsOfRect(view, item.rect));
  }
  return areas;
}
