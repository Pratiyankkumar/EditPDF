import { describe, expect, it } from 'vitest';
import type { PageSnapshot } from '../src/pdf/protocol.ts';
import { cropPixels, inkBounds, signatureSize, strokesBounds } from '../src/signature.ts';
import { openSample, SAMPLES } from './helpers.ts';

/** A see-through picture with some pixels inked in, each given as [x, y]. */
function picture(width: number, height: number, inked: Array<[number, number]>): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (const [x, y] of inked) rgba.set([17, 17, 17, 255], (y * width + x) * 4);
  return rgba;
}

describe('finding the ink in a picture', () => {
  it('gives the smallest box that holds all of it', () => {
    const rgba = picture(10, 8, [
      [3, 2],
      [7, 2],
      [5, 6],
    ]);
    expect(inkBounds(rgba, 10, 8)).toEqual({ left: 3, top: 2, width: 5, height: 5 });
  });

  it('counts a pixel that is only faintly there', () => {
    const rgba = picture(4, 4, [[1, 1]]);
    rgba[(3 * 4 + 3) * 4 + 3] = 1;
    expect(inkBounds(rgba, 4, 4)).toEqual({ left: 1, top: 1, width: 3, height: 3 });
  });

  it('finds nothing in a picture that is see-through all over', () => {
    expect(inkBounds(picture(6, 6, []), 6, 6)).toBeUndefined();
  });

  it('cuts that box out, pixel for pixel', () => {
    const rgba = picture(10, 8, [
      [3, 2],
      [7, 6],
    ]);
    const box = inkBounds(rgba, 10, 8)!;
    const cropped = cropPixels(rgba, 10, box);
    expect(cropped.length).toBe(box.width * box.height * 4);
    // The two inked pixels are now at opposite corners, and nothing else is inked.
    expect([...cropped.subarray(0, 4)]).toEqual([17, 17, 17, 255]);
    expect([...cropped.subarray(cropped.length - 4)]).toEqual([17, 17, 17, 255]);
    expect(cropped.filter((_, index) => index % 4 === 3 && cropped[index] !== 0).length).toBe(2);
  });
});

describe('measuring pen strokes', () => {
  it('covers every point of every stroke', () => {
    expect(
      strokesBounds([
        [
          { x: 40, y: 90 },
          { x: 120, y: 30 },
        ],
        [{ x: 10, y: 60 }],
      ]),
    ).toEqual({ left: 10, top: 30, right: 120, bottom: 90 });
  });

  it('has nothing to measure before the pen is put down', () => {
    expect(strokesBounds([])).toBeUndefined();
    expect(strokesBounds([[]])).toBeUndefined();
  });
});

describe('sizing a signature for the page', () => {
  it('makes a long signature as wide as a signing line, in proportion', () => {
    expect(signatureSize(1400, 350)).toEqual({ width: 180, height: 45 });
  });

  it('keeps a tall one, such as initials, from standing too high', () => {
    expect(signatureSize(600, 600)).toEqual({ width: 64, height: 64 });
  });

  it('gives a small drawing the same size as a large one of the same shape', () => {
    expect(signatureSize(140, 35)).toEqual(signatureSize(1400, 350));
  });
});

describe('putting a signature on a page', () => {
  it('goes on as see-through ink, and lets the page show around it', async () => {
    const session = await openSample(SAMPLES.oneLine);
    // A diagonal line of ink on nothing, as the signing window hands it over.
    const side = 40;
    const rgba = picture(
      side,
      side,
      Array.from({ length: side }, (_, index) => [index, index] as [number, number]),
    );
    const before = session.snapshot(0, 1, 1);
    const size = signatureSize(side, side);
    const rect = { x: 300, y: 500, ...size };
    await session.addImage(0, { kind: 'pixels', rgba, width: side, height: side }, rect);
    const after = session.snapshot(0, 1, 1);
    expect(after.images).toHaveLength(1);

    // Along the line the page has darkened; beside it, inside the same box, it is as it was.
    const colourAt = (shot: PageSnapshot, x: number, y: number) => {
      const offset = (Math.round(y) * shot.pixelWidth + Math.round(x)) * 4;
      return [...new Uint8ClampedArray(shot.pixels).subarray(offset, offset + 3)];
    };
    const middle = { x: rect.x + size.width / 2, y: rect.y + size.height / 2 };
    const corner = { x: rect.x + size.width - 6, y: rect.y + 6 };
    expect(colourAt(before, middle.x, middle.y)).toEqual([255, 255, 255]);
    expect(colourAt(after, middle.x, middle.y)[0]).toBeLessThan(120);
    expect(colourAt(after, corner.x, corner.y)).toEqual(colourAt(before, corner.x, corner.y));
  });
});
