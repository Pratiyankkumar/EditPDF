import { describe, expect, it } from 'vitest';
import {
  CORNER_SLACK,
  drawingPath,
  endsOf,
  fitPath,
  inkRect,
  MAX_PEN_POINTS,
  minLength,
  movePath,
  pathBounds,
  rubOut,
  svgPath,
  thinOut,
  type Step,
} from '../src/pdf/drawing.ts';

const ops = (path: Step[]) => path.map((step) => step.op).join('');

describe('the path of a drawing', () => {
  it('draws a dot where the pen was only pressed', () => {
    const path = drawingPath('pen', [50, 60], 2);
    expect(ops(path)).toBe('ML');
    const box = pathBounds(path);
    expect(box.x).toBe(50);
    expect(box.y).toBe(60);
    expect(box.width).toBeLessThan(0.1);
    expect(box.width).toBeGreaterThan(0);
  });

  it('makes one smooth curve of a run of short steps that bend gently', () => {
    // Steps of ten points, each turning a few degrees from the last.
    const points = Array.from({ length: 6 }, (_, index) => [index * 10, index * index * 0.3]).flat();
    const path = drawingPath('pen', points, 2);
    // A line to the middle of the first step, a curve round each point in between, and a line to the end.
    expect(ops(path)).toBe('MLCCCCL');
    expect(path[0]).toEqual({ op: 'M', x: 0, y: 0 });
    expect(path[1]).toMatchObject({ op: 'L', x: 5 });
    // Each curve ends halfway to the next point, where the next begins.
    expect(path[2]).toMatchObject({ op: 'C', x: 15 });
    expect(path[3]).toMatchObject({ op: 'C', x: 25 });
    expect(path[path.length - 1]).toEqual({ op: 'L', x: 50, y: 7.5 });
  });

  it('keeps a sharp corner sharp: the curve round it starts and ends a hair from it', () => {
    const path = drawingPath('pen', [0, 0, 100, 0, 100, 100], 2);
    expect(ops(path)).toBe('MLCL');
    const [, into, round] = path as Array<{ x: number; y: number }>;
    // A right angle is rounded over about a point either side.
    expect(100 - into.x).toBeGreaterThan(0.5);
    expect(100 - into.x).toBeLessThan(1.5);
    expect(into.y).toBe(0);
    expect(round.x).toBe(100);
    expect(round.y).toBeCloseTo(100 - into.x, 9);
    // The middle of the curve is as far from the corner as a corner may be cut, and no further.
    const middle = { x: (into.x + 2 * 100 + round.x) / 4, y: (into.y + round.y) / 4 };
    expect(Math.hypot(middle.x - 100, middle.y)).toBeCloseTo(CORNER_SLACK, 9);
    expect(pathBounds(path)).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });

  it('draws straight through a point that is on the way, and skips one given twice', () => {
    expect(drawingPath('pen', [0, 0, 50, 0, 50, 0, 100, 0], 2)).toEqual([
      { op: 'M', x: 0, y: 0 },
      { op: 'L', x: 25, y: 0 },
      { op: 'C', x1: 25 + 50 / 3, y1: 0, x2: 75 - 50 / 3, y2: 0, x: 75, y: 0 },
      { op: 'L', x: 100, y: 0 },
    ]);
    expect(ops(drawingPath('pen', [5, 5, 5, 5, 5, 5], 2))).toBe('ML');
  });

  it('draws a box and a circle in the same box, whichever corners are given', () => {
    for (const kind of ['rect', 'ellipse'] as const) {
      const box = pathBounds(drawingPath(kind, [120, 80, 20, 30], 3));
      expect(box.x).toBeCloseTo(20, 9);
      expect(box.y).toBeCloseTo(30, 9);
      expect(box.width).toBeCloseTo(100, 9);
      expect(box.height).toBeCloseTo(50, 9);
    }
    expect(ops(drawingPath('rect', [0, 0, 10, 10], 1))).toBe('MLLLZ');
    expect(ops(drawingPath('ellipse', [0, 0, 10, 10], 1))).toBe('MCCCCZ');
  });

  it('gives back the ends a line and an arrow were drawn with', () => {
    const ends = [30, 40, 130, 90];
    for (const kind of ['line', 'arrow'] as const) {
      for (const width of [1, 4, 12]) {
        const read = endsOf(kind, drawingPath(kind, ends, width), width);
        read!.forEach((value, index) => expect(value).toBeCloseTo(ends[index], 6));
      }
    }
  });

  it('points an arrow where it was asked to: the ink of its head ends at that point', () => {
    const width = 4;
    const path = drawingPath('arrow', [10, 50, 110, 50], width);
    expect(ops(path)).toBe('MLMLLZ');
    // The tip of the head is half the pen short of the point, and the pen's round corner makes up the rest.
    expect(path[2]).toMatchObject({ op: 'M', x: 108, y: 50 });
    const ink = inkRect(path, width);
    expect(ink.x + ink.width).toBeCloseTo(110, 9);
    expect(ink.x).toBeCloseTo(8, 9);
    // The head is as wide either side of the shaft.
    const [left, right] = [path[3], path[4]] as Array<{ x: number; y: number }>;
    expect(left.x).toBeCloseTo(right.x, 9);
    expect(left.y - 50).toBeCloseTo(50 - right.y, 9);
  });

  it('keeps the head of a short arrow within its length', () => {
    const width = 12;
    const length = minLength(width);
    const path = drawingPath('arrow', [100, 100, 100 + length, 100], width);
    const box = pathBounds(path);
    expect(box.x).toBeGreaterThanOrEqual(100 - 1e-9);
    expect(box.x + box.width).toBeLessThanOrEqual(100 + length);
  });

  it('turns away what cannot be drawn', () => {
    expect(() => drawingPath('line', [10, 10, 11, 10], 2)).toThrow('too short');
    expect(() => drawingPath('arrow', [10, 10, 12, 12], 2)).toThrow('too short');
    expect(() => drawingPath('line', [10, 10, 60, 10], 0)).toThrow('points thick');
    expect(() => drawingPath('line', [10, 10, 60, 10], 100)).toThrow('points thick');
    expect(() => drawingPath('rect', [10, 10, 60], 2)).toThrow('points to go through');
    expect(() => drawingPath('rect', [10, 10, 60, Number.NaN], 2)).toThrow('points to go through');
    expect(() => drawingPath('rect', [10, 10, 60, 60, 80, 80], 2)).toThrow('one point to another');
    expect(() => drawingPath('pen', [], 2)).toThrow('points to go through');
    expect(() => drawingPath('pen', new Array((MAX_PEN_POINTS + 1) * 2).fill(5), 2)).toThrow('too many points');
  });
});

describe('changing a path', () => {
  it('moves every point, the control points of a curve too', () => {
    const moved = movePath(drawingPath('ellipse', [0, 0, 40, 20], 2), 100, 50);
    expect(pathBounds(moved)).toEqual({ x: 100, y: 50, width: 40, height: 20 });
    expect(ops(moved)).toBe('MCCCCZ');
  });

  it('stretches a path to another box', () => {
    const fitted = fitPath(drawingPath('pen', [0, 0, 10, 20, 30, 10], 2), { x: 100, y: 200, width: 60, height: 10 });
    const box = pathBounds(fitted);
    expect(box.x).toBeCloseTo(100, 9);
    expect(box.y).toBeCloseTo(200, 9);
    expect(box.width).toBeCloseTo(60, 9);
    expect(box.height).toBeCloseTo(10, 9);
    expect(fitted[0]).toEqual({ op: 'M', x: 100, y: 200 });
  });

  it('centres a level line in a box with height, having no height of its own to stretch', () => {
    const fitted = fitPath(drawingPath('pen', [0, 5, 50, 5], 2), { x: 10, y: 100, width: 100, height: 30 });
    expect(fitted).toEqual([
      { op: 'M', x: 10, y: 115 },
      { op: 'L', x: 110, y: 115 },
    ]);
  });

  it('gives the ink half the pen all round', () => {
    expect(inkRect(drawingPath('rect', [10, 20, 110, 70], 6), 6)).toEqual({ x: 7, y: 17, width: 106, height: 56 });
  });

  it('writes a path for SVG, at any scale', () => {
    expect(svgPath(drawingPath('rect', [1, 2, 11, 7], 1))).toBe('M1 2L11 2L11 7L1 7Z');
    expect(svgPath(drawingPath('line', [1, 2, 11.126, 7], 1), 2)).toBe('M2 4L22.25 14');
    expect(svgPath([{ op: 'M', x: 0, y: 0 }, { op: 'C', x1: 1, y1: 2, x2: 3, y2: 4, x: 5, y: 6 }])).toBe('M0 0C1 2 3 4 5 6');
  });
});

describe('thinning out a freehand line', () => {
  it('drops the points of a straight stretch and keeps its ends', () => {
    const straight = Array.from({ length: 50 }, (_, index) => [index * 2, 10 + (index % 2) * 0.05]).flat();
    expect(thinOut(straight, 0.3)).toEqual([0, 10, 98, 10.05]);
  });

  it('keeps the corners', () => {
    const corner = [0, 0, 5, 0, 10, 0, 10, 5, 10, 10];
    expect(thinOut(corner, 0.3)).toEqual([0, 0, 10, 0, 10, 10]);
  });

  it('keeps a curve close to where it was drawn', () => {
    // A quarter of a circle of radius 100, in 200 steps.
    const arc = Array.from({ length: 201 }, (_, index) => {
      const angle = (index / 200) * (Math.PI / 2);
      return [100 * Math.cos(angle), 100 * Math.sin(angle)];
    }).flat();
    const thinned = thinOut(arc, 0.3);
    expect(thinned.length).toBeLessThan(arc.length / 4);
    for (let index = 0; index < thinned.length; index += 2) {
      expect(Math.hypot(thinned[index], thinned[index + 1])).toBeCloseTo(100, 6);
    }
    expect(thinned.slice(0, 2)).toEqual([100, 0]);
    expect(thinned[thinned.length - 1]).toBeCloseTo(100, 9);
  });

  it('leaves a single point and a pair of points as they are', () => {
    expect(thinOut([5, 6], 0.3)).toEqual([5, 6]);
    expect(thinOut([5, 6, 7, 8], 0.3)).toEqual([5, 6, 7, 8]);
  });

  it('never hands back more points than a line may have', () => {
    // A zigzag too sharp for any point to be dropped.
    const zigzag = Array.from({ length: MAX_PEN_POINTS * 3 }, (_, index) => [index, index % 2 === 0 ? 0 : 50]).flat();
    const thinned = thinOut(zigzag, 0.3);
    expect(thinned.length / 2).toBeLessThanOrEqual(MAX_PEN_POINTS);
    expect(thinned.slice(0, 2)).toEqual([0, 0]);
    expect(thinned.slice(-2)).toEqual(zigzag.slice(-2));
  });
});

describe('rubbing out part of a path', () => {
  const LINE: Step[] = [
    { op: 'M', x: 0, y: 0 },
    { op: 'L', x: 100, y: 0 },
  ];
  const endOf = (piece: Step[]) => piece[piece.length - 1] as { x: number; y: number };

  it('leaves alone a path the rubber never came near', () => {
    expect(rubOut(LINE, 5, [50, 20])).toBeUndefined();
    expect(rubOut(LINE, 5, [200, 0, 300, 0])).toBeUndefined();
  });

  it('cuts a line where the edge of the rubber crosses it', () => {
    // A rubber pressed on the middle, reaching 5 points each way.
    const pieces = rubOut(LINE, 5, [50, 0]);
    expect(pieces).toHaveLength(2);
    const [before, after] = pieces!;
    expect(ops(before)).toBe('ML');
    expect(before[0]).toMatchObject({ x: 0, y: 0 });
    expect(endOf(before).x).toBeCloseTo(45, 1);
    expect((after[0] as { x: number }).x).toBeCloseTo(55, 1);
    expect(endOf(after)).toMatchObject({ x: 100, y: 0 });
  });

  it('follows the rubber along its way, and not only where it was pressed', () => {
    // Dragged straight down across the line at 30, and again at 70.
    const pieces = rubOut(LINE, 4, [30, -20, 30, 20, 70, 20, 70, -20])!;
    expect(pieces.map((piece) => [Math.round((piece[0] as { x: number }).x), Math.round(endOf(piece).x)])).toEqual([
      [0, 26],
      [34, 66],
      [74, 100],
    ]);
  });

  it('takes an end off, and leaves nothing of a line rubbed from end to end', () => {
    const shortened = rubOut(LINE, 5, [100, 0])!;
    expect(shortened).toHaveLength(1);
    expect(endOf(shortened[0]).x).toBeCloseTo(95, 1);
    expect(rubOut(LINE, 5, [0, 0, 100, 0])).toEqual([]);
  });

  it('drops a crumb too short to be worth keeping', () => {
    // The rubber stops a hair short of the far end.
    const pieces = rubOut(LINE, 5, [94.8, 0])!;
    expect(pieces).toHaveLength(1);
    expect(endOf(pieces[0]).x).toBeCloseTo(89.8, 1);
  });

  it('keeps the curves of a freehand line as they were, cut where the rubber went', () => {
    const points = Array.from({ length: 41 }, (_, index) => [index * 5, 30 * Math.sin(index / 4)]).flat();
    const path = drawingPath('pen', points, 2);
    const pieces = rubOut(path, 6, [100, -60, 100, 60])!;
    expect(pieces).toHaveLength(2);
    const [before, after] = pieces;
    // Each piece starts with a move and is still made of the line's own curves.
    expect(before[0].op).toBe('M');
    expect(ops(before)).toContain('C');
    expect(ops(after)).toContain('C');
    // Nothing is left within reach of the rubber, and the gap is no wider than it rubbed.
    expect(endOf(before).x).toBeLessThanOrEqual(94.05);
    expect(endOf(before).x).toBeGreaterThan(90);
    expect((after[0] as { x: number }).x).toBeGreaterThanOrEqual(105.95);
    expect((after[0] as { x: number }).x).toBeLessThan(110);
    // The ends that were not rubbed are where they were.
    expect(before[0]).toMatchObject({ x: 0, y: 0 });
    expect(endOf(after).x).toBeCloseTo(200, 6);
    // Away from the cut, the steps are the very ones the line had.
    expect(before.slice(0, 5)).toEqual(path.slice(0, 5));
    expect(after.slice(-5)).toEqual(path.slice(-5));
  });

  it('cuts a curve so that the part kept lies where the curve lay', () => {
    const circle = drawingPath('ellipse', [0, 0, 100, 100], 2);
    // Rubbed at the far right, where the circle starts and ends.
    const pieces = rubOut(circle, 5, [100, 50])!;
    expect(pieces.length).toBeGreaterThanOrEqual(1);
    for (const piece of pieces) {
      for (const step of piece) {
        if (step.op === 'Z') continue;
        // Every point named on a kept piece is still on the circle: 50 from its middle.
        expect(Math.hypot(step.x - 50, step.y - 50)).toBeCloseTo(50, 1);
        // And clear of the rubber.
        expect(Math.hypot(step.x - 100, step.y - 50)).toBeGreaterThanOrEqual(4.99);
      }
    }
  });

  it('counts the side that closes a shape as part of it', () => {
    const box = drawingPath('rect', [0, 0, 100, 60], 2);
    // The left side is the one drawn by closing the shape.
    expect(rubOut(box, 3, [0, 30])).toBeDefined();
    // Its inside is not its line.
    expect(rubOut(box, 3, [50, 30])).toBeUndefined();
  });

  it('rubs out a dot whole', () => {
    expect(rubOut(drawingPath('pen', [10, 10], 2), 3, [11, 10])).toEqual([]);
  });
});
