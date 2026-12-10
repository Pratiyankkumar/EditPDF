/** A rectangle of pixels. `right` and `bottom` are one past the last pixel inside. */
export interface PixelRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// How far one colour channel may differ before two pixels count as different.
const CHANNEL_SLACK = 32;

/** True if the pixel at `index` in `image` could be any of the pixels around the same spot in `other`. */
function explainedByNeighbours(
  image: Uint8ClampedArray,
  index: number,
  other: Uint8ClampedArray,
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  const fromX = Math.max(0, x - 1);
  const toX = Math.min(width - 1, x + 1);
  const fromY = Math.max(0, y - 1);
  const toY = Math.min(height - 1, y + 1);
  for (let channel = 0; channel < 3; channel++) {
    let low = 255;
    let high = 0;
    for (let row = fromY; row <= toY; row++) {
      for (let column = fromX; column <= toX; column++) {
        const value = other[(row * width + column) * 4 + channel];
        if (value < low) low = value;
        if (value > high) high = value;
      }
    }
    const value = image[index + channel];
    if (value < low - CHANNEL_SLACK || value > high + CHANNEL_SLACK) return false;
  }
  return true;
}

/**
 * Counts the pixels where two renders of a page really differ, leaving out
 * the `ignore` rectangle or rectangles. Both images are RGBA and the same size.
 *
 * Saving a page nudges its contents by a fraction of a pixel, which changes
 * the soft edges of letters and lines without changing what the page shows.
 * So a pixel only counts when its colour is unlike every pixel around the same
 * spot in the other image: a shift of up to one pixel is not a difference, but
 * something that appeared, vanished or changed colour is.
 */
export function countChangedPixels(
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
  width: number,
  height: number,
  ignore: PixelRect | readonly PixelRect[],
): number {
  const ignored = 'left' in ignore ? [ignore] : ignore;
  let changed = 0;
  for (let y = 0; y < height; y++) {
    const inRow = ignored.filter((rect) => y >= rect.top && y < rect.bottom);
    for (let x = 0; x < width; x++) {
      const skip = inRow.find((rect) => x >= rect.left && x < rect.right);
      if (skip) {
        x = skip.right - 1;
        continue;
      }
      const index = (y * width + x) * 4;
      if (
        Math.abs(before[index] - after[index]) <= CHANNEL_SLACK &&
        Math.abs(before[index + 1] - after[index + 1]) <= CHANNEL_SLACK &&
        Math.abs(before[index + 2] - after[index + 2]) <= CHANNEL_SLACK
      ) {
        continue;
      }
      if (
        !explainedByNeighbours(after, index, before, x, y, width, height) ||
        !explainedByNeighbours(before, index, after, x, y, width, height)
      ) {
        changed++;
      }
    }
  }
  return changed;
}
