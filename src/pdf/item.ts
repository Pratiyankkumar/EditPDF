import {
  hasMark,
  readBounds,
  readMatrix,
  readViewMatrix,
  writeMatrix,
  type Bounds,
  type Engine,
  type Matrix,
} from './engine.ts';
import type { ItemKind } from './shapeKinds.ts';

const PAGE_OBJECT_PATH = 2;
const PAGE_OBJECT_IMAGE = 3;

/**
 * The mark the editor puts on each kind of thing it adds, so that the thing
 * is known as its own, and for what it is, when the file is opened again.
 */
export const ITEM_MARKS: Record<ItemKind, string> = {
  image: 'EditPDFImage',
  whiteout: 'EditPDFWhiteout',
  highlight: 'EditPDFHighlight',
  tick: 'EditPDFTick',
  cross: 'EditPDFCross',
};

const KINDS = Object.keys(ITEM_MARKS) as ItemKind[];

/** The shortest side each kind may have on the page, in PDF points. A patch or a highlight may be a thin strip. */
export const MIN_ITEM_SIDE: Record<ItemKind, number> = { image: 4, whiteout: 2, highlight: 2, tick: 4, cross: 4 };

/** What each kind is called in a message. */
const NAMES: Record<ItemKind, string> = {
  image: 'An image',
  whiteout: 'A whiteout',
  highlight: 'A highlight',
  tick: 'A tick',
  cross: 'A cross',
};

/** How far an item may reach past the edge of its page and still count as on it, in PDF points. */
const EDGE_TOLERANCE = 0.5;

/** A rectangle in PDF points from the top-left corner of the page as shown, with y pointing down. */
export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ItemContext {
  engine: Engine;
  doc: number;
  page: number;
  /** Size of the page as shown, in PDF points. */
  viewWidth: number;
  viewHeight: number;
}

/** Something the editor added to a page that fills a box: an image, or one of the shapes. */
export interface AddedItem {
  handle: number;
  /** Position in the page's drawing order. */
  order: number;
  kind: ItemKind;
  rect: ViewRect;
}

/**
 * The matrix that draws an item upright in a rectangle of the page as shown.
 * An item fills the square from (0, 0) to (1, 1), with its bottom edge along
 * the x axis, and the matrix carries that square onto the page.
 */
export function matrixFor(view: Matrix, rect: ViewRect): Matrix {
  const [a, b, c, d, e, f] = view;
  const bottom = rect.y + rect.height;
  return [
    a * rect.width,
    b * rect.width,
    // The view's y axis points down and the item's points up, hence the changed signs.
    -c * rect.height,
    -d * rect.height,
    a * rect.x + c * bottom + e,
    b * rect.x + d * bottom + f,
  ];
}

/** The rectangle of the page as shown that an item fills, or undefined if it is turned, skewed or mirrored there. */
function rectOf(view: Matrix, matrix: Matrix): ViewRect | undefined {
  const [a, b, c, d, e, f] = view;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-9) return undefined;
  // From the page's own units back to the page as shown.
  const toView = (x: number, y: number) => ({
    x: (d * x - c * y) / determinant,
    y: (a * y - b * x) / determinant,
  });
  const across = toView(matrix[0], matrix[1]);
  const up = toView(matrix[2], matrix[3]);
  const corner = toView(matrix[4] - e, matrix[5] - f);

  const width = across.x;
  const height = -up.y;
  if (!(width > 0) || !(height > 0)) return undefined;
  const slack = 1e-3 * Math.max(width, height);
  if (Math.abs(across.y) > slack || Math.abs(up.x) > slack) return undefined;
  return { x: corner.x, y: corner.y - height, width, height };
}

/** The part of the page an item with this matrix covers, in the page's own units. */
export function boundsOf(matrix: Matrix): Bounds {
  const [a, b, c, d, e, f] = matrix;
  const xs = [e, e + a, e + c, e + a + c];
  const ys = [f, f + b, f + d, f + b + d];
  return { left: Math.min(...xs), bottom: Math.min(...ys), right: Math.max(...xs), top: Math.max(...ys) };
}

/** Turns away a rectangle that is too small for an item of this kind, or not wholly on the page. */
export function checkRect(context: ItemContext, kind: ItemKind, rect: ViewRect): void {
  const { x, y, width, height } = rect;
  if (![x, y, width, height].every(Number.isFinite)) throw new Error(`${NAMES[kind]} has no place on the page`);
  const least = MIN_ITEM_SIDE[kind];
  if (width < least || height < least) {
    throw new Error(`${NAMES[kind]} cannot be smaller than ${least} points across`);
  }
  if (
    x < -EDGE_TOLERANCE ||
    y < -EDGE_TOLERANCE ||
    x + width > context.viewWidth + EDGE_TOLERANCE ||
    y + height > context.viewHeight + EDGE_TOLERANCE
  ) {
    throw new Error(`${NAMES[kind]} must stay on its page`);
  }
}

/** Which kind of item a page object is, or undefined if it is not one of the editor's. */
function kindOf(engine: Engine, handle: number): ItemKind | undefined {
  const type = engine.FPDFPageObj_GetType(handle);
  if (type !== PAGE_OBJECT_IMAGE && type !== PAGE_OBJECT_PATH) return undefined;
  if (engine.FPDFPageObj_CountMarks(handle) === 0) return undefined;
  // An image is only ever an image, and a shape is always a path.
  return KINDS.find(
    (kind) => (kind === 'image') === (type === PAGE_OBJECT_IMAGE) && hasMark(engine, handle, ITEM_MARKS[kind]),
  );
}

/**
 * True if a shape's ink lies where its matrix says its box is. A shape is
 * drawn inside the unit square, which only the editor does. Other software
 * may save the same shape with its place worked into its points instead, and
 * such a shape is no longer one the editor can move.
 */
function fillsItsBox(engine: Engine, handle: number, box: Bounds): boolean {
  const ink = readBounds(engine, handle);
  if (!ink) return false;
  // A pen line may be reported a little wider than it is drawn.
  const slack = 1 + 0.25 * Math.max(box.right - box.left, box.top - box.bottom);
  return (
    ink.left >= box.left - slack &&
    ink.right <= box.right + slack &&
    ink.bottom >= box.bottom - slack &&
    ink.top <= box.top + slack
  );
}

/** Lists the items the editor added to a page, in the order they are drawn. */
export function readAddedItems(engine: Engine, page: number, viewWidth: number, viewHeight: number): AddedItem[] {
  const items: AddedItem[] = [];
  let view: Matrix | undefined;
  const count = engine.FPDFPage_CountObjects(page);
  for (let order = 0; order < count; order++) {
    const handle = engine.FPDFPage_GetObject(page, order);
    const kind = kindOf(engine, handle);
    if (!kind) continue;
    view ??= readViewMatrix(engine, page, viewWidth, viewHeight);
    const matrix = readMatrix(engine, handle);
    const rect = rectOf(view, matrix);
    // An item that has since been turned or redrawn by other software is left alone.
    if (!rect) continue;
    if (kind !== 'image' && !fillsItsBox(engine, handle, boundsOf(matrix))) continue;
    items.push({ handle, order, kind, rect });
  }
  return items;
}

/**
 * Moves an item, or changes its size, so that it fills another rectangle of
 * its page. Returns the two parts of the page that now look different: where
 * the item was, and where it is.
 */
export function moveItem(context: ItemContext, item: AddedItem, rect: ViewRect): Bounds[] {
  const { engine, page, viewWidth, viewHeight } = context;
  checkRect(context, item.kind, rect);
  const from = boundsOf(readMatrix(engine, item.handle));
  const matrix = matrixFor(readViewMatrix(engine, page, viewWidth, viewHeight), rect);
  if (!writeMatrix(engine, item.handle, matrix)) throw new Error('That could not be moved');
  return [from, boundsOf(matrix)];
}

/** Takes an item off its page. Returns the part of the page it covered. */
export function removeItem(context: ItemContext, item: AddedItem): Bounds {
  const { engine, page } = context;
  const from = boundsOf(readMatrix(engine, item.handle));
  if (!engine.FPDFPage_RemoveObject(page, item.handle)) throw new Error('That could not be removed');
  engine.FPDFPageObj_Destroy(item.handle);
  return from;
}
