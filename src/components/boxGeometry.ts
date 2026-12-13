/** A rectangle on a page, measured from the page's top-left corner. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A corner of a box, named by compass point: north is the top of the page. */
export type Corner = 'nw' | 'ne' | 'sw' | 'se';

export const CORNERS: readonly Corner[] = ['nw', 'ne', 'sw', 'se'];

/** The shortest side an image can be dragged down to, in CSS pixels: small, and still easy to take hold of. */
export const MIN_SIDE = 16;

/** How much of a page's width and height a picture may take up when it is first put there. */
const FIRST_SHARE = 0.5;

/** Moves a box by a distance, stopping at the edges of its page. */
export function moveWithin(box: Box, dx: number, dy: number, page: Size): Box {
  return {
    ...box,
    x: Math.min(Math.max(box.x + dx, 0), Math.max(0, page.width - box.width)),
    y: Math.min(Math.max(box.y + dy, 0), Math.max(0, page.height - box.height)),
  };
}

/**
 * Resizes a box by dragging one of its corners a distance. The opposite
 * corner stays where it is and the box keeps its proportions. It follows
 * whichever of the two directions the corner was dragged further in, never
 * gets a side shorter than `minSide`, and never leaves its page.
 */
export function resizeFromCorner(box: Box, corner: Corner, dx: number, dy: number, page: Size, minSide: number): Box {
  const east = corner.endsWith('e');
  const south = corner.startsWith('s');
  // The corner that stays put.
  const anchorX = east ? box.x : box.x + box.width;
  const anchorY = south ? box.y : box.y + box.height;

  const across = (box.width + (east ? dx : -dx)) / box.width;
  const down = (box.height + (south ? dy : -dy)) / box.height;
  const wanted = Math.abs(across - 1) >= Math.abs(down - 1) ? across : down;

  const least = minSide / Math.min(box.width, box.height);
  const roomAcross = east ? page.width - anchorX : anchorX;
  const roomDown = south ? page.height - anchorY : anchorY;
  const most = Math.min(roomAcross / box.width, roomDown / box.height);
  // Staying on the page matters more than the least size.
  const scale = Math.min(Math.max(wanted, least), most);

  const width = box.width * scale;
  const height = box.height * scale;
  return { x: east ? anchorX : anchorX - width, y: south ? anchorY : anchorY - height, width, height };
}

/**
 * Works out where a new picture goes: at its own size if that takes up no
 * more than half the page each way, and smaller, in proportion, if not. It is
 * centred on `centre`, or on the middle of the page, and kept on the page.
 */
export function placeOnPage(natural: Size, page: Size, centre?: { x: number; y: number }): Box {
  const scale = Math.min(
    1,
    (page.width * FIRST_SHARE) / natural.width,
    (page.height * FIRST_SHARE) / natural.height,
  );
  const width = natural.width * scale;
  const height = natural.height * scale;
  const middle = centre ?? { x: page.width / 2, y: page.height / 2 };
  return moveWithin({ x: middle.x - width / 2, y: middle.y - height / 2, width, height }, 0, 0, page);
}

/** How far a new image is set from one already lying where it was to go, each way. */
const STAGGER = 12;

/**
 * Moves a new image off any that already lies in the same place. Put squarely
 * on top, it would hide the other and look as if nothing had been added, as
 * when the same signature is added twice. It steps down and to the right
 * until its corner is its own, or the page runs out.
 */
export function clearOf(box: Box, others: readonly Box[], page: Size): Box {
  const taken = (candidate: Box) =>
    others.some((other) => Math.abs(other.x - candidate.x) < 1 && Math.abs(other.y - candidate.y) < 1);
  let placed = box;
  while (taken(placed)) {
    const next = moveWithin(placed, STAGGER, STAGGER, page);
    // Up against the corner of the page there is nowhere further to go.
    if (next.x === placed.x && next.y === placed.y) break;
    placed = next;
  }
  return placed;
}

/**
 * Resizes a box by dragging one of its corners a distance, to any
 * proportions. The opposite corner stays where it is. No side gets shorter
 * than `minSide`, and the box never leaves its page.
 */
export function resizeFreely(box: Box, corner: Corner, dx: number, dy: number, page: Size, minSide: number): Box {
  const east = corner.endsWith('e');
  const south = corner.startsWith('s');
  // The corner that stays put.
  const anchorX = east ? box.x : box.x + box.width;
  const anchorY = south ? box.y : box.y + box.height;

  // Staying on the page matters more than the least size.
  const side = (wanted: number, room: number) => Math.min(Math.max(wanted, minSide), room);
  const width = side(box.width + (east ? dx : -dx), east ? page.width - anchorX : anchorX);
  const height = side(box.height + (south ? dy : -dy), south ? page.height - anchorY : anchorY);
  return { x: east ? anchorX : anchorX - width, y: south ? anchorY : anchorY - height, width, height };
}

/**
 * The box drawn by dragging from one point of a page to another, in either
 * direction. The part of it that falls off the page is cut away. A drag too
 * straight to make a box of `minSide` is widened evenly about its own line.
 */
export function boxBetween(
  from: { x: number; y: number },
  to: { x: number; y: number },
  page: Size,
  minSide: number,
): Box {
  const span = (a: number, b: number, limit: number) => {
    const low = Math.min(Math.max(Math.min(a, b), 0), limit);
    const high = Math.min(Math.max(Math.max(a, b), 0), limit);
    if (high - low >= minSide) return { start: low, length: high - low };
    const length = Math.min(minSide, limit);
    const start = (low + high) / 2 - length / 2;
    return { start: Math.min(Math.max(start, 0), limit - length), length };
  };
  const across = span(from.x, to.x, page.width);
  const down = span(from.y, to.y, page.height);
  return { x: across.start, y: down.start, width: across.length, height: down.length };
}
