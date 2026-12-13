import { isDrawn, type DrawKind, type ItemKind, type ShapeKind } from './pdf/shapeKinds.ts';
import type { Tool } from './textTools.ts';

/** The colours of highlighter on offer. Each is pale enough for black text to read clearly through it. */
export const HIGHLIGHT_COLORS: ReadonlyArray<{ name: string; value: string }> = [
  { name: 'Yellow', value: '#fde047' },
  { name: 'Green', value: '#86efac' },
  { name: 'Pink', value: '#f9a8d4' },
  { name: 'Blue', value: '#93c5fd' },
];

export const DEFAULT_HIGHLIGHT_COLOR = HIGHLIGHT_COLORS[0].value;

/** The side of a new tick or cross, in PDF points: a little larger than the boxes forms leave for them. */
export const STAMP_SIDE = 14;

/** The shortest side a whiteout or a highlight is drawn with, in PDF points. */
export const MIN_DRAWN_SIDE = 4;

const SHAPE_TOOLS: readonly Tool[] = ['whiteout', 'highlight', 'tick', 'cross'];

/** True for the tools that put a shape on the page. */
export function isShapeTool(tool: Tool): tool is ShapeKind {
  return SHAPE_TOOLS.includes(tool);
}

/** True for the tools that draw with a pen of a chosen thickness. */
export function isDrawTool(tool: Tool): tool is DrawKind {
  return isDrawn(tool);
}

/** The shortest side a box or a circle is drawn with, in PDF points. */
export const MIN_OUTLINE_SIDE = 6;

/** How far a freehand line may stray from where the pointer went when its points are thinned out, in CSS pixels. */
export const PEN_TOLERANCE = 0.75;

/** What each kind of thing on a page is called, in a label or a message. */
export const ITEM_NAMES: Record<ItemKind, string> = {
  image: 'image',
  whiteout: 'whiteout',
  highlight: 'highlight',
  tick: 'tick',
  cross: 'cross',
  pen: 'drawing',
  line: 'line',
  arrow: 'arrow',
  rect: 'box',
  ellipse: 'circle',
};

const hex = (value: number) => Math.round(value).toString(16).padStart(2, '0');

/**
 * The colour most of a set of pixels has, written as #rrggbb. `pixels` holds
 * four bytes each: red, green, blue and alpha. Colours that differ by a hair,
 * as the grain of a scan does, are counted together, and the answer is the
 * average of the largest such group. With no pixels to go by it is white.
 */
export function commonestColor(pixels: Uint8ClampedArray | Uint8Array): string {
  // Each of red, green and blue is sorted into one of 32 bands.
  const groups = new Map<number, { count: number; red: number; green: number; blue: number }>();
  let largest: { count: number; red: number; green: number; blue: number } | undefined;
  for (let offset = 0; offset + 3 < pixels.length; offset += 4) {
    const red = pixels[offset];
    const green = pixels[offset + 1];
    const blue = pixels[offset + 2];
    const key = ((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3);
    let group = groups.get(key);
    if (!group) {
      group = { count: 0, red: 0, green: 0, blue: 0 };
      groups.set(key, group);
    }
    group.count += 1;
    group.red += red;
    group.green += green;
    group.blue += blue;
    if (!largest || group.count > largest.count) largest = group;
  }
  if (!largest) return '#ffffff';
  const { count, red, green, blue } = largest;
  return `#${hex(red / count)}${hex(green / count)}${hex(blue / count)}`;
}
