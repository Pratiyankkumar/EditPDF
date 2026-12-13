// The parts of making a signature that need no screen: where the ink is in a
// picture, and how large a signature goes onto a page.

/** A point of a pen stroke, in CSS pixels from the top-left corner of the pad it was drawn on. */
export interface Point {
  x: number;
  y: number;
}

/** One stroke of the pen: where it went, from being put down to being lifted. */
export type Stroke = Point[];

/** A box of whole pixels inside a picture. */
export interface PixelBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Inks a signature can be made in. */
export const SIGNATURE_COLORS: ReadonlyArray<{ name: string; value: string }> = [
  { name: 'Black', value: '#111111' },
  { name: 'Blue', value: '#1a3fb0' },
];

/** The font a typed signature is written in. */
export const SIGNATURE_FONT_ID = 'caveat';

/** How wide and how tall a new signature may be on the page, in PDF points: about what a signing line leaves room for. */
const MAX_WIDTH = 180;
const MAX_HEIGHT = 64;

/**
 * Finds the smallest box that holds every pixel with anything in it.
 * `rgba` has four bytes a pixel, the last of them how solid the pixel is.
 * Returns undefined for a picture that is see-through all over.
 */
export function inkBounds(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): PixelBox | undefined {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (rgba[row + x * 4 + 3] === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < 0) return undefined;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** Cuts a box out of a picture. `rgba` has four bytes a pixel, and `width` is the picture's. */
export function cropPixels(rgba: Uint8Array | Uint8ClampedArray, width: number, box: PixelBox): Uint8ClampedArray {
  const cropped = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y += 1) {
    const from = ((box.top + y) * width + box.left) * 4;
    cropped.set(rgba.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return cropped;
}

/** The part of the pad a set of strokes covers, or undefined if there are none. */
export function strokesBounds(
  strokes: readonly Stroke[],
): { left: number; top: number; right: number; bottom: number } | undefined {
  const points = strokes.flat();
  if (points.length === 0) return undefined;
  return {
    left: Math.min(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    right: Math.max(...points.map((point) => point.x)),
    bottom: Math.max(...points.map((point) => point.y)),
  };
}

/**
 * The size a new signature is given on a page, in PDF points. It is as large
 * as fits a signing line, in the proportions of the picture it is made from,
 * whatever size it was drawn or typed at. It can be resized once it is there.
 */
export function signatureSize(width: number, height: number): { width: number; height: number } {
  // Whichever side reaches its limit first is given exactly that, and the other follows from it.
  if (width * MAX_HEIGHT >= height * MAX_WIDTH) return { width: MAX_WIDTH, height: (height * MAX_WIDTH) / width };
  return { width: (width * MAX_HEIGHT) / height, height: MAX_HEIGHT };
}
