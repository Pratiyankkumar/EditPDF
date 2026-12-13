/**
 * The marks that can be put on a page besides text and images: a patch that
 * covers what is under it, a band of highlighter, a tick and a cross.
 */
export type ShapeKind = 'whiteout' | 'highlight' | 'tick' | 'cross';

/**
 * What is drawn on a page with a pen of a chosen thickness: a freehand line,
 * a straight line, an arrow, and the outline of a box or of a circle.
 */
export type DrawKind = 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse';

export const DRAW_KINDS: readonly DrawKind[] = ['pen', 'line', 'arrow', 'rect', 'ellipse'];

/** Everything the editor puts on a page that can be moved, resized and removed. */
export type ItemKind = 'image' | ShapeKind | DrawKind;

/** The kinds drawn with a pen of a chosen thickness, which stays as it is when they are resized. */
export function isDrawn(kind: string): kind is DrawKind {
  return (DRAW_KINDS as readonly string[]).includes(kind);
}

/** The kinds that run from one point to another, and are changed by moving either end. */
export function hasEnds(kind: ItemKind): kind is 'line' | 'arrow' {
  return kind === 'line' || kind === 'arrow';
}

/** The kinds that are a plain filled box, and can be stretched to any proportions. */
export function isBox(kind: ItemKind): kind is 'whiteout' | 'highlight' {
  return kind === 'whiteout' || kind === 'highlight';
}

/** The kinds that are drawn with a pen, and keep their proportions. */
export function isStroked(kind: ItemKind): kind is 'tick' | 'cross' {
  return kind === 'tick' || kind === 'cross';
}

/** The thickness of the pen a tick or a cross is drawn with, as a share of the side of its box. */
export const STROKE_WIDTH = 0.13;

type Point = readonly [x: number, y: number];

/**
 * The lines of a tick and of a cross, in a box one unit wide and one high,
 * measured from its top-left corner. Each line keeps half a pen's width from
 * the edges, so its rounded ends stay inside the box.
 */
export const STROKES: Record<'tick' | 'cross', ReadonlyArray<readonly Point[]>> = {
  tick: [
    [
      [0.1, 0.54],
      [0.38, 0.86],
      [0.9, 0.14],
    ],
  ],
  cross: [
    [
      [0.14, 0.14],
      [0.86, 0.86],
    ],
    [
      [0.86, 0.14],
      [0.14, 0.86],
    ],
  ],
};
