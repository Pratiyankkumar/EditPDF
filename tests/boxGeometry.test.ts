import { describe, expect, it } from 'vitest';
import {
  boxBetween,
  clearOf,
  moveWithin,
  placeOnPage,
  resizeFreely,
  resizeFromCorner,
} from '../src/components/boxGeometry.ts';

const PAGE = { width: 600, height: 800 };
const BOX = { x: 100, y: 200, width: 200, height: 100 };

describe('moving an image', () => {
  it('goes where it is dragged, and stops at the edges of its page', () => {
    expect(moveWithin(BOX, 30, -40, PAGE)).toEqual({ x: 130, y: 160, width: 200, height: 100 });
    expect(moveWithin(BOX, -500, -500, PAGE)).toMatchObject({ x: 0, y: 0 });
    expect(moveWithin(BOX, 900, 900, PAGE)).toMatchObject({ x: 400, y: 700 });
  });
});

describe('resizing an image from a corner', () => {
  it('keeps the opposite corner where it is, and the proportions as they were', () => {
    // Each corner dragged outwards by a quarter of the width.
    expect(resizeFromCorner(BOX, 'se', 50, 0, PAGE, 16)).toEqual({ x: 100, y: 200, width: 250, height: 125 });
    expect(resizeFromCorner(BOX, 'nw', -50, 0, PAGE, 16)).toEqual({ x: 50, y: 175, width: 250, height: 125 });
    expect(resizeFromCorner(BOX, 'ne', 50, 0, PAGE, 16)).toEqual({ x: 100, y: 175, width: 250, height: 125 });
    expect(resizeFromCorner(BOX, 'sw', -50, 0, PAGE, 16)).toEqual({ x: 50, y: 200, width: 250, height: 125 });
  });

  it('follows whichever way the corner was dragged further', () => {
    // Down by half the height counts for more than across by a tenth of the width.
    expect(resizeFromCorner(BOX, 'se', 20, 50, PAGE, 16)).toEqual({ x: 100, y: 200, width: 300, height: 150 });
    // Dragged inwards along one side only, it still shrinks.
    expect(resizeFromCorner(BOX, 'se', -100, 0, PAGE, 16)).toEqual({ x: 100, y: 200, width: 100, height: 50 });
    expect(resizeFromCorner(BOX, 'nw', 0, 50, PAGE, 16)).toEqual({ x: 200, y: 250, width: 100, height: 50 });
  });

  it('never gets smaller than the least size, nor turns inside out', () => {
    expect(resizeFromCorner(BOX, 'se', -900, -900, PAGE, 16)).toEqual({ x: 100, y: 200, width: 32, height: 16 });
    expect(resizeFromCorner(BOX, 'nw', 900, 900, PAGE, 16)).toEqual({ x: 268, y: 284, width: 32, height: 16 });
  });

  it('never leaves its page', () => {
    // There are 300 points to the right of the fixed corner, and 600 below it: the width runs out first.
    expect(resizeFromCorner(BOX, 'se', 5000, 0, PAGE, 16)).toEqual({ x: 100, y: 200, width: 500, height: 250 });
    // Up and to the left there are 300 by 300: the height runs out first.
    const grown = resizeFromCorner(BOX, 'nw', -5000, 0, PAGE, 16);
    expect(grown).toEqual({ x: 0, y: 150, width: 300, height: 150 });
  });
});

describe('placing a new image', () => {
  it('keeps a small image at its own size, in the middle of the page', () => {
    expect(placeOnPage({ width: 120, height: 60 }, PAGE)).toEqual({ x: 240, y: 370, width: 120, height: 60 });
  });

  it('scales a large image down to half the page, in proportion', () => {
    expect(placeOnPage({ width: 3000, height: 1500 }, PAGE)).toEqual({ x: 150, y: 325, width: 300, height: 150 });
    expect(placeOnPage({ width: 1000, height: 4000 }, PAGE)).toEqual({ x: 250, y: 200, width: 100, height: 400 });
  });

  it('centres on the spot asked for, and stays on the page', () => {
    expect(placeOnPage({ width: 120, height: 60 }, PAGE, { x: 200, y: 300 })).toEqual({
      x: 140,
      y: 270,
      width: 120,
      height: 60,
    });
    expect(placeOnPage({ width: 120, height: 60 }, PAGE, { x: 590, y: 5 })).toMatchObject({ x: 480, y: 0 });
  });
});

describe('keeping a new image off one already there', () => {
  const NEW = { x: 240, y: 370, width: 120, height: 60 };

  it('leaves it where it was put when the place is free', () => {
    expect(clearOf(NEW, [], PAGE)).toEqual(NEW);
    expect(clearOf(NEW, [{ ...NEW, x: 300 }], PAGE)).toEqual(NEW);
  });

  it('steps it down and to the right of an image in the same place', () => {
    expect(clearOf(NEW, [NEW], PAGE)).toEqual({ ...NEW, x: 252, y: 382 });
    // The same signature added three times makes a little stair.
    const second = clearOf(NEW, [NEW], PAGE);
    expect(clearOf(NEW, [NEW, second], PAGE)).toEqual({ ...NEW, x: 264, y: 394 });
  });

  it('stops at the corner of the page', () => {
    const corner = { x: 480, y: 740, width: 120, height: 60 };
    expect(clearOf(corner, [corner], PAGE)).toEqual(corner);
  });
});

describe('resizing a box to any proportions', () => {
  it('moves the dragged corner and keeps the opposite one where it is', () => {
    expect(resizeFreely(BOX, 'se', 50, -20, PAGE, 4)).toEqual({ x: 100, y: 200, width: 250, height: 80 });
    expect(resizeFreely(BOX, 'nw', -50, 20, PAGE, 4)).toEqual({ x: 50, y: 220, width: 250, height: 80 });
    expect(resizeFreely(BOX, 'ne', 10, -10, PAGE, 4)).toEqual({ x: 100, y: 190, width: 210, height: 110 });
    expect(resizeFreely(BOX, 'sw', 10, 10, PAGE, 4)).toEqual({ x: 110, y: 200, width: 190, height: 110 });
  });

  it('stops at the least size and at the edges of the page', () => {
    // Dragged right through the opposite corner, it does not turn inside out.
    expect(resizeFreely(BOX, 'se', -900, -900, PAGE, 4)).toEqual({ x: 100, y: 200, width: 4, height: 4 });
    expect(resizeFreely(BOX, 'nw', 900, 900, PAGE, 4)).toEqual({ x: 296, y: 296, width: 4, height: 4 });
    expect(resizeFreely(BOX, 'se', 900, 900, PAGE, 4)).toEqual({ x: 100, y: 200, width: 500, height: 600 });
    expect(resizeFreely(BOX, 'nw', -900, -900, PAGE, 4)).toEqual({ x: 0, y: 0, width: 300, height: 300 });
  });
});

describe('drawing a box by dragging', () => {
  it('lies between where the drag began and where it ended, whichever way it went', () => {
    const box = { x: 100, y: 200, width: 150, height: 40 };
    expect(boxBetween({ x: 100, y: 200 }, { x: 250, y: 240 }, PAGE, 2)).toEqual(box);
    expect(boxBetween({ x: 250, y: 240 }, { x: 100, y: 200 }, PAGE, 2)).toEqual(box);
    expect(boxBetween({ x: 250, y: 200 }, { x: 100, y: 240 }, PAGE, 2)).toEqual(box);
  });

  it('is cut off at the edges of the page', () => {
    expect(boxBetween({ x: 500, y: 700 }, { x: 900, y: 950 }, PAGE, 2)).toEqual({ x: 500, y: 700, width: 100, height: 100 });
    expect(boxBetween({ x: 50, y: 60 }, { x: -40, y: -70 }, PAGE, 2)).toEqual({ x: 0, y: 0, width: 50, height: 60 });
  });

  it('widens a drag that is too straight, about its own line', () => {
    // Dragged dead level across a line of text.
    expect(boxBetween({ x: 100, y: 300 }, { x: 250, y: 300 }, PAGE, 10)).toEqual({ x: 100, y: 295, width: 150, height: 10 });
    expect(boxBetween({ x: 100, y: 300 }, { x: 103, y: 500 }, PAGE, 10)).toEqual({ x: 96.5, y: 300, width: 10, height: 200 });
    // At the very edge of the page it is moved in to fit.
    expect(boxBetween({ x: 100, y: 799 }, { x: 250, y: 800 }, PAGE, 10)).toEqual({ x: 100, y: 790, width: 150, height: 10 });
    expect(boxBetween({ x: 0, y: 300 }, { x: 0, y: 400 }, PAGE, 10)).toEqual({ x: 0, y: 300, width: 10, height: 100 });
  });
});
