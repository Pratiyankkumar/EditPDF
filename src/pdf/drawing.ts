import type { DrawKind } from './shapeKinds.ts';

/**
 * The geometry of what the pen and the shape tools draw. It is worked out
 * here once, for the page on screen and for the PDF alike, so that what is
 * shown while drawing is what gets saved.
 *
 * Everything is measured in PDF points from the top-left corner of the page
 * as shown, with y pointing down.
 */

/** One step of a path: move the pen, draw a straight line, draw a curve, or close the shape. */
export type Step =
  | { op: 'M' | 'L'; x: number; y: number }
  | { op: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { op: 'Z' };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Point = { x: number; y: number };

/** The thicknesses of pen on offer, in points. */
export const STROKE_WIDTHS: readonly number[] = [1, 2, 3, 4, 6, 8, 12];
export const DEFAULT_STROKE_WIDTH = 2;
export const MIN_STROKE_WIDTH = 0.25;
export const MAX_STROKE_WIDTH = 40;

/** The most points one freehand line may have. A longer one is thinned out before it is saved. */
export const MAX_PEN_POINTS = 4000;

/** How long a dot is drawn. A line of no length at all is not painted by every PDF reader. */
const DOT_LENGTH = 0.05;

/** How far the curve that rounds off a corner of a freehand line may stray from the lines that meet there, in points. */
export const CORNER_SLACK = 0.35;

/** How far a quarter circle's control points stand from its ends, as a share of its radius. */
const ARC = 0.5522847498;

/** The shortest line or arrow of a thickness: long enough to be seen as one. */
export function minLength(width: number): number {
  return 4 + width;
}

function toPoints(numbers: readonly number[]): Point[] {
  if (numbers.length < 2 || numbers.length % 2 !== 0 || !numbers.every(Number.isFinite)) {
    throw new Error('A drawing needs points to go through');
  }
  const points: Point[] = [];
  for (let index = 0; index < numbers.length; index += 2) points.push({ x: numbers[index], y: numbers[index + 1] });
  return points;
}

/**
 * A freehand line through points. Each point in between is a corner, and is
 * rounded off with a curve that starts and ends a little way along the
 * lines that meet there. How far along is settled corner by corner: as far
 * as halfway to the next point where the line bends gently, which makes one
 * smooth curve of a run of short steps, and only a hair where it turns
 * sharply, so that a corner drawn as a corner stays one. Either way the
 * curve stays within `CORNER_SLACK` of the straight lines between the points.
 */
function penPath(given: Point[]): Step[] {
  // A point on top of the one before it adds nothing, and has no direction to round a corner by.
  const points = given.filter(
    (point, index) => index === 0 || Math.hypot(point.x - given[index - 1].x, point.y - given[index - 1].y) > 1e-6,
  );
  const first = points[0];
  if (points.length === 1) {
    return [
      { op: 'M', ...first },
      { op: 'L', x: first.x + DOT_LENGTH, y: first.y },
    ];
  }
  const steps: Step[] = [{ op: 'M', ...first }];
  let at = first;
  const lineTo = (to: Point) => {
    if (Math.hypot(to.x - at.x, to.y - at.y) > 1e-6) steps.push({ op: 'L', ...to });
    at = to;
  };
  for (let index = 1; index < points.length - 1; index++) {
    const corner = points[index];
    const before = points[index - 1];
    const after = points[index + 1];
    const back = Math.hypot(before.x - corner.x, before.y - corner.y);
    const on = Math.hypot(after.x - corner.x, after.y - corner.y);
    // Unit steps from the corner towards the points either side of it. They cancel out where the line runs straight on.
    const towardsBefore = { x: (before.x - corner.x) / back, y: (before.y - corner.y) / back };
    const towardsAfter = { x: (after.x - corner.x) / on, y: (after.y - corner.y) / on };
    const sharpness = Math.hypot(towardsBefore.x + towardsAfter.x, towardsBefore.y + towardsAfter.y);
    const furthest = sharpness < 1e-9 ? Infinity : (4 * CORNER_SLACK) / sharpness;
    const reachBack = Math.min(back / 2, furthest);
    const reachOn = Math.min(on / 2, furthest);
    const from = { x: corner.x + towardsBefore.x * reachBack, y: corner.y + towardsBefore.y * reachBack };
    const to = { x: corner.x + towardsAfter.x * reachOn, y: corner.y + towardsAfter.y * reachOn };
    lineTo(from);
    steps.push({
      op: 'C',
      x1: from.x + ((corner.x - from.x) * 2) / 3,
      y1: from.y + ((corner.y - from.y) * 2) / 3,
      x2: to.x + ((corner.x - to.x) * 2) / 3,
      y2: to.y + ((corner.y - to.y) * 2) / 3,
      ...to,
    });
    at = to;
  }
  lineTo(points[points.length - 1]);
  return steps;
}

function checkLength(from: Point, to: Point, width: number): number {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < minLength(width) - 1e-6) throw new Error('That is too short to draw');
  return length;
}

/**
 * An arrow from one point to another: a shaft, and a head filled in at the
 * far end. The head is set back by half the pen's thickness, so that the
 * point of the arrow as drawn is where the arrow was asked to point.
 */
function arrowPath(from: Point, to: Point, width: number): Step[] {
  const length = checkLength(from, to, width);
  const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const tip = { x: to.x - (along.x * width) / 2, y: to.y - (along.y * width) / 2 };
  const headLength = Math.min(3 * width + 6, length - width / 2);
  const half = headLength * 0.42;
  const base = { x: tip.x - along.x * headLength, y: tip.y - along.y * headLength };
  return [
    { op: 'M', ...from },
    { op: 'L', ...base },
    { op: 'M', ...tip },
    { op: 'L', x: base.x - along.y * half, y: base.y + along.x * half },
    { op: 'L', x: base.x + along.y * half, y: base.y - along.x * half },
    { op: 'Z' },
  ];
}

function boxBetween(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

function rectPath({ x, y, width, height }: Rect): Step[] {
  return [
    { op: 'M', x, y },
    { op: 'L', x: x + width, y },
    { op: 'L', x: x + width, y: y + height },
    { op: 'L', x, y: y + height },
    { op: 'Z' },
  ];
}

function ellipsePath({ x, y, width, height }: Rect): Step[] {
  const rx = width / 2;
  const ry = height / 2;
  const cx = x + rx;
  const cy = y + ry;
  const arc = (x1: number, y1: number, x2: number, y2: number, toX: number, toY: number): Step => ({
    op: 'C',
    x1,
    y1,
    x2,
    y2,
    x: toX,
    y: toY,
  });
  return [
    { op: 'M', x: cx + rx, y: cy },
    arc(cx + rx, cy + ARC * ry, cx + ARC * rx, cy + ry, cx, cy + ry),
    arc(cx - ARC * rx, cy + ry, cx - rx, cy + ARC * ry, cx - rx, cy),
    arc(cx - rx, cy - ARC * ry, cx - ARC * rx, cy - ry, cx, cy - ry),
    arc(cx + ARC * rx, cy - ry, cx + rx, cy - ARC * ry, cx + rx, cy),
    { op: 'Z' },
  ];
}

/**
 * The path of a drawing. `points` are x and y in turn: every point of a
 * freehand line, the two ends of a line or an arrow (an arrow points at the
 * second), or two opposite corners of a box or of the box a circle fills.
 * `width` is the thickness of the pen.
 */
export function drawingPath(kind: DrawKind, points: readonly number[], width: number): Step[] {
  if (!Number.isFinite(width) || width < MIN_STROKE_WIDTH || width > MAX_STROKE_WIDTH) {
    throw new Error(`A pen can be from ${MIN_STROKE_WIDTH} to ${MAX_STROKE_WIDTH} points thick`);
  }
  const all = toPoints(points);
  if (kind === 'pen') {
    if (all.length > MAX_PEN_POINTS) throw new Error('That line has too many points');
    return penPath(all);
  }
  if (all.length !== 2) throw new Error('This shape is drawn from one point to another');
  const [from, to] = all;
  switch (kind) {
    case 'line':
      checkLength(from, to, width);
      return [
        { op: 'M', ...from },
        { op: 'L', ...to },
      ];
    case 'arrow':
      return arrowPath(from, to, width);
    case 'rect':
      return rectPath(boxBetween(from, to));
    case 'ellipse':
      return ellipsePath(boxBetween(from, to));
  }
}

/** Every point a path names, the control points of its curves among them. */
function pointsOf(path: readonly Step[]): Point[] {
  const points: Point[] = [];
  for (const step of path) {
    if (step.op === 'Z') continue;
    if (step.op === 'C') points.push({ x: step.x1, y: step.y1 }, { x: step.x2, y: step.y2 });
    points.push({ x: step.x, y: step.y });
  }
  return points;
}

/**
 * The box a path lies in. A curve never leaves the box of its ends and its
 * control points, so the box is never too small, and for the shapes here it
 * is exact.
 */
export function pathBounds(path: readonly Step[]): Rect {
  const points = pointsOf(path);
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The box the ink of a path falls in, drawn with a pen of this thickness: the path's own, and half the pen all round. */
export function inkRect(path: readonly Step[], width: number): Rect {
  const box = pathBounds(path);
  return { x: box.x - width / 2, y: box.y - width / 2, width: box.width + width, height: box.height + width };
}

/** A path with each of its points put through a change. */
function mapPath(path: readonly Step[], change: (x: number, y: number) => Point): Step[] {
  return path.map((step): Step => {
    if (step.op === 'Z') return step;
    const to = change(step.x, step.y);
    if (step.op !== 'C') return { op: step.op, ...to };
    const first = change(step.x1, step.y1);
    const second = change(step.x2, step.y2);
    return { op: 'C', x1: first.x, y1: first.y, x2: second.x, y2: second.y, ...to };
  });
}

/** A path moved by a distance. */
export function movePath(path: readonly Step[], dx: number, dy: number): Step[] {
  return mapPath(path, (x, y) => ({ x: x + dx, y: y + dy }));
}

/**
 * A path stretched from the box it lies in to another. A path with no width
 * or no height to stretch, as a level line has none, is centred in the new box.
 */
export function fitPath(path: readonly Step[], to: Rect): Step[] {
  const from = pathBounds(path);
  const fit = (value: number, start: number, length: number, toStart: number, toLength: number) =>
    length > 1e-6 ? toStart + ((value - start) * toLength) / length : toStart + toLength / 2;
  return mapPath(path, (x, y) => ({
    x: fit(x, from.x, from.width, to.x, to.width),
    y: fit(y, from.y, from.height, to.y, to.height),
  }));
}

/**
 * The two ends of a line or an arrow, as they were given when it was drawn:
 * x and y of where it starts, then of where it ends or points.
 */
export function endsOf(kind: 'line' | 'arrow', path: readonly Step[], width: number): [number, number, number, number] | undefined {
  const from = path[0];
  if (!from || from.op !== 'M') return undefined;
  if (kind === 'line') {
    const to = path[1];
    return to && to.op === 'L' ? [from.x, from.y, to.x, to.y] : undefined;
  }
  // The head starts at its tip, which was set back from the point by half the pen.
  const tip = path[2];
  if (!tip || tip.op !== 'M') return undefined;
  const length = Math.hypot(tip.x - from.x, tip.y - from.y);
  if (length < 1e-6) return undefined;
  const reach = width / 2 / length;
  return [from.x, from.y, tip.x + (tip.x - from.x) * reach, tip.y + (tip.y - from.y) * reach];
}

const written = (value: number) => String(Math.round(value * 100) / 100);

/** A path written the way SVG reads one, with every distance multiplied by `scale`. */
export function svgPath(path: readonly Step[], scale = 1): string {
  return path
    .map((step) => {
      if (step.op === 'Z') return 'Z';
      const to = `${written(step.x * scale)} ${written(step.y * scale)}`;
      if (step.op !== 'C') return `${step.op}${to}`;
      return `C${written(step.x1 * scale)} ${written(step.y1 * scale)} ${written(step.x2 * scale)} ${written(step.y2 * scale)} ${to}`;
    })
    .join('');
}

/** How far a point is from the straight line between two others. */
function distanceFromLine(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-9) return Math.hypot(point.x - from.x, point.y - from.y);
  return Math.abs(dy * (point.x - from.x) - dx * (point.y - from.y)) / length;
}

/**
 * Thins out the points of a freehand line: a point is dropped when the line
 * would pass within `tolerance` of it anyway. The pointer reports far more
 * points than a line needs, and each one saved makes the file larger. The
 * ends are always kept. `points` and the answer are x and y in turn.
 */
export function thinOut(points: readonly number[], tolerance: number): number[] {
  const all = toPoints(points);
  const keep = new Array<boolean>(all.length).fill(false);
  keep[0] = true;
  keep[all.length - 1] = true;
  // Each stretch is split at the point furthest from its straight line, for as long as that point is too far to drop.
  const stretches: Array<[number, number]> = [[0, all.length - 1]];
  while (stretches.length > 0) {
    const [start, end] = stretches.pop() as [number, number];
    let furthest = -1;
    let most = tolerance;
    for (let index = start + 1; index < end; index++) {
      const distance = distanceFromLine(all[index], all[start], all[end]);
      if (distance > most) {
        most = distance;
        furthest = index;
      }
    }
    if (furthest < 0) continue;
    keep[furthest] = true;
    stretches.push([start, furthest], [furthest, end]);
  }
  let kept = all.filter((_, index) => keep[index]);
  // A line still too long to save loses every second point until it is not.
  while (kept.length > MAX_PEN_POINTS) {
    kept = kept.filter((_, index) => index % 2 === 0 || index === kept.length - 1);
  }
  return kept.flatMap((point) => [point.x, point.y]);
}

/** How the corners of a drawing are finished: a box has sharp ones, and everything else round ones. */
export function cornersOf(kind: DrawKind): 'miter' | 'round' {
  return kind === 'rect' ? 'miter' : 'round';
}

/** True for the kind that is filled in as well as drawn round: an arrow, for its head. */
export function isFilled(kind: DrawKind): boolean {
  return kind === 'arrow';
}

/** How far apart the places are at which a path is tried against the rubber, in points, at most. */
const RUB_STEP = 1;
/** How many times the place of a cut is halved in on. Each halving doubles how closely it is found. */
const CUT_HALVINGS = 12;
/** A piece of a rubbed line shorter than this, in points, is a crumb, and goes with what was rubbed. */
const CRUMB = 0.6;

/** One stretch of a path, from the end of the step before it to its own: a straight line or a curve. */
interface Stretch {
  length: number;
  /** The points that fence it in: its ends, and for a curve its control points. */
  fence: Point[];
  /** The point a share of the way along it, from 0 at its start to 1 at its end. */
  at(share: number): Point;
  /** The step that draws the part of it between two shares, starting from `at(from)`. */
  part(from: number, to: number): Step;
}

const between = (a: Point, b: Point, share: number): Point => ({
  x: a.x + (b.x - a.x) * share,
  y: a.y + (b.y - a.y) * share,
});

function lineStretch(from: Point, to: Point): Stretch {
  return {
    length: Math.hypot(to.x - from.x, to.y - from.y),
    fence: [from, to],
    at: (share) => between(from, to, share),
    part: (_, until) => ({ op: 'L', ...between(from, to, until) }),
  };
}

/** A curve cut in two at a share of the way along it. Each half is a curve of the same kind. */
function splitCurve(curve: Point[], share: number): [Point[], Point[]] {
  const [a, b, c, d] = curve;
  const ab = between(a, b, share);
  const bc = between(b, c, share);
  const cd = between(c, d, share);
  const abc = between(ab, bc, share);
  const bcd = between(bc, cd, share);
  const middle = between(abc, bcd, share);
  return [
    [a, ab, abc, middle],
    [middle, bcd, cd, d],
  ];
}

function curveStretch(curve: Point[]): Stretch {
  const [a, b, c, d] = curve;
  return {
    // The curve is never longer than the lines through its control points, and seldom much shorter.
    length: Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y) + Math.hypot(d.x - c.x, d.y - c.y),
    fence: curve,
    at: (share) => splitCurve(curve, share)[0][3],
    part: (from, until) => {
      const rest = from > 0 ? splitCurve(curve, from)[1] : curve;
      const [, first, second, end] =
        until < 1 && from < 1 ? splitCurve(rest, (until - from) / (1 - from))[0] : rest;
      return { op: 'C', x1: first.x, y1: first.y, x2: second.x, y2: second.y, x: end.x, y: end.y };
    },
  };
}

/** How far a point is from the nearest part of the line between two others. */
function distanceFromStretch(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const squared = dx * dx + dy * dy;
  const share = squared < 1e-12 ? 0 : Math.min(1, Math.max(0, ((point.x - from.x) * dx + (point.y - from.y) * dy) / squared));
  return Math.hypot(point.x - from.x - dx * share, point.y - from.y - dy * share);
}

/**
 * Rubs out the parts of a path that come within `reach` of where a rubber
 * went. `rubber` is x and y in turn, the points it passed through. Returns
 * what is left as paths of its own, one for each piece, which may be none at
 * all, or undefined if the rubber never came near the path.
 *
 * A piece keeps the very lines and curves it had, cut where the rubber's
 * edge crossed them. A closed shape is not closed again round the gap.
 */
export function rubOut(path: readonly Step[], reach: number, rubber: readonly number[]): Step[][] | undefined {
  const trail = toPoints(rubber);
  const left = Math.min(...trail.map((point) => point.x)) - reach;
  const right = Math.max(...trail.map((point) => point.x)) + reach;
  const top = Math.min(...trail.map((point) => point.y)) - reach;
  const bottom = Math.max(...trail.map((point) => point.y)) + reach;
  const rubbed = (point: Point): boolean => {
    if (point.x < left || point.x > right || point.y < top || point.y > bottom) return false;
    if (trail.length === 1) return Math.hypot(point.x - trail[0].x, point.y - trail[0].y) <= reach;
    for (let index = 1; index < trail.length; index++) {
      if (distanceFromStretch(point, trail[index - 1], trail[index]) <= reach) return true;
    }
    return false;
  };
  // A stretch whose fence stands clear of everywhere the rubber went was not touched, and need not be walked.
  const clear = (fence: Point[]) =>
    fence.every((point) => point.x < left) ||
    fence.every((point) => point.x > right) ||
    fence.every((point) => point.y < top) ||
    fence.every((point) => point.y > bottom);

  const pieces: Array<{ steps: Step[]; length: number }> = [];
  let piece: { steps: Step[]; length: number } | null = null;
  let touched = false;
  const finish = () => {
    if (piece && piece.length >= CRUMB) pieces.push(piece);
    piece = null;
  };
  /** Keeps the part of a stretch between two shares, joined to the piece before it if that reached this far. */
  const keep = (stretch: Stretch, from: number, until: number) => {
    if (!piece || from > 0) {
      finish();
      piece = { steps: [{ op: 'M', ...stretch.at(from) }], length: 0 };
    }
    piece.steps.push(stretch.part(from, until));
    piece.length += stretch.length * (until - from);
    if (until < 1) finish();
  };

  const walk = (stretch: Stretch) => {
    if (clear(stretch.fence)) {
      keep(stretch, 0, 1);
      return;
    }
    const count = Math.max(1, Math.ceil(stretch.length / Math.min(RUB_STEP, reach / 2)));
    const hit: boolean[] = [];
    for (let index = 0; index <= count; index++) hit.push(rubbed(stretch.at(index / count)));
    if (!hit.includes(true)) {
      keep(stretch, 0, 1);
      return;
    }
    touched = true;
    /** The share at which the rubber's edge crosses, between a share that is clear of it and one that is not. */
    const edge = (clearAt: number, rubbedAt: number) => {
      for (let turn = 0; turn < CUT_HALVINGS; turn++) {
        const middle = (clearAt + rubbedAt) / 2;
        if (rubbed(stretch.at(middle))) rubbedAt = middle;
        else clearAt = middle;
      }
      return clearAt;
    };
    let kept = false;
    for (let index = 0; index <= count; index++) {
      if (hit[index]) continue;
      // A run of places the rubber missed, from this one to the last before the next it touched.
      let last = index;
      while (last < count && !hit[last + 1]) last++;
      const from = index === 0 ? 0 : edge(index / count, (index - 1) / count);
      const until = last === count ? 1 : edge(last / count, (last + 1) / count);
      if (until > from) {
        keep(stretch, from, until);
        kept = true;
      }
      index = last;
    }
    // What follows a stretch that was rubbed out whole starts a piece of its own.
    if (!kept) finish();
  };

  let at: Point | undefined;
  let start: Point | undefined;
  for (const step of path) {
    if (step.op === 'M') {
      finish();
      at = { x: step.x, y: step.y };
      start = at;
      continue;
    }
    if (!at || !start) continue;
    if (step.op === 'Z') {
      if (Math.hypot(start.x - at.x, start.y - at.y) > 1e-9) walk(lineStretch(at, start));
      finish();
      at = start;
      continue;
    }
    const to = { x: step.x, y: step.y };
    walk(
      step.op === 'C'
        ? curveStretch([at, { x: step.x1, y: step.y1 }, { x: step.x2, y: step.y2 }, to])
        : lineStretch(at, to),
    );
    at = to;
  }
  finish();
  return touched ? pieces.map((kept) => kept.steps) : undefined;
}
