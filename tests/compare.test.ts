import { describe, expect, it } from 'vitest';
import { countChangedPixels, type PixelRect } from '../src/pdf/compare.ts';

const WIDTH = 60;
const HEIGHT = 40;
const NOTHING: PixelRect = { left: 0, top: 0, right: 0, bottom: 0 };

type Colour = [number, number, number];
const BLACK: Colour = [0, 0, 0];

/** A white image with rectangles painted on it, each given as [left, top, width, height, colour]. */
function image(...shapes: [number, number, number, number, Colour][]): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
  for (const [left, top, width, height, colour] of shapes) {
    for (let y = top; y < top + height; y++) {
      for (let x = left; x < left + width; x++) pixels.set(colour, (y * WIDTH + x) * 4);
    }
  }
  return pixels;
}

const changed = (before: Uint8ClampedArray, after: Uint8ClampedArray, ignore = NOTHING) =>
  countChangedPixels(before, after, WIDTH, HEIGHT, ignore);

describe('comparing two renders of a page', () => {
  it('finds no difference between identical images', () => {
    const page = image([10, 10, 30, 2, BLACK]);
    expect(changed(page, page.slice())).toBe(0);
  });

  it('does not count a shift of one pixel', () => {
    const before = image([10, 10, 30, 2, BLACK], [20, 20, 1, 15, BLACK]);
    expect(changed(before, image([11, 11, 30, 2, BLACK], [21, 20, 1, 15, BLACK]))).toBe(0);
    expect(changed(before, image([9, 9, 30, 2, BLACK], [19, 20, 1, 15, BLACK]))).toBe(0);
  });

  it('does not count a slightly different shade', () => {
    expect(changed(image([10, 10, 30, 10, [200, 200, 200]]), image([10, 10, 30, 10, [180, 215, 200]]))).toBe(0);
  });

  it('counts something that moved further than a pixel', () => {
    const before = image([10, 10, 30, 2, BLACK]);
    expect(changed(before, image([10, 14, 30, 2, BLACK]))).toBe(2 * 30 * 2);
  });

  it('counts something that vanished or appeared', () => {
    const line = image([10, 10, 30, 1, BLACK]);
    expect(changed(line, image())).toBe(30);
    expect(changed(image(), line)).toBe(30);
  });

  it('counts an area that changed colour', () => {
    const before = image([10, 10, 20, 20, [255, 128, 128]]);
    const after = image([10, 10, 20, 20, [255, 0, 0]]);
    expect(changed(before, after)).toBe(20 * 20);
  });

  it('leaves out the ignored rectangle and nothing else', () => {
    const before = image();
    const after = image([10, 10, 20, 5, BLACK]);
    expect(changed(before, after, { left: 10, top: 10, right: 30, bottom: 15 })).toBe(0);
    // One column and one row short of covering the new shape.
    expect(changed(before, after, { left: 10, top: 10, right: 29, bottom: 14 })).toBe(5 + 20 - 1);
    // A rectangle reaching past the image is fine.
    expect(changed(before, after, { left: -5, top: -5, right: WIDTH + 5, bottom: HEIGHT + 5 })).toBe(0);
  });

  it('leaves out each of several ignored rectangles', () => {
    // Something moved: it vanished from one place and appeared in another.
    const before = image([5, 5, 10, 4, BLACK]);
    const after = image([40, 30, 10, 4, BLACK]);
    const was: PixelRect = { left: 4, top: 4, right: 16, bottom: 10 };
    const is: PixelRect = { left: 39, top: 29, right: 51, bottom: 35 };
    expect(countChangedPixels(before, after, WIDTH, HEIGHT, [was, is])).toBe(0);
    expect(countChangedPixels(before, after, WIDTH, HEIGHT, [was])).toBeGreaterThan(0);
    expect(countChangedPixels(before, after, WIDTH, HEIGHT, [is])).toBeGreaterThan(0);
    expect(countChangedPixels(before, after, WIDTH, HEIGHT, [])).toBeGreaterThan(0);
  });
});
