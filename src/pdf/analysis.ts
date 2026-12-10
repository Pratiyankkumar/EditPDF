import {
  glyphAdvance,
  hasMark,
  heap,
  readEmbeddedFontSize,
  readFillColor,
  readFontName,
  readFontSize,
  readMatrix,
  withBuffer,
  type Color,
  type Engine,
  type Matrix,
} from './engine.ts';

const PAGE_OBJECT_TEXT = 1;

/** The mark the editor puts on text it adds, so the text is known as its own when the file is opened again. */
export const ADDED_TEXT_MARK = 'EditPDFText';

/** A gap wider than this inside one text object means two separate pieces of text. */
const SPLIT_GAP_EM = 0.8;
/** Neighbouring pieces closer than this are read as one line of text. */
const MERGE_GAP_EM = 0.8;
/** How far a piece may overlap the one before it and still continue the same line. */
const OVERLAP_EM = 0.5;
const BASELINE_TOLERANCE_EM = 0.15;
/** A gap wider than this between two pieces is read as a space. */
const IMPLIED_SPACE_EM = 0.15;
/** Edges closer than this count as lined up when working out alignment. */
const ALIGNMENT_TOLERANCE_EM = 0.08;
/** How far above or below a line counts as a neighbour when working out alignment. */
const NEIGHBOUR_DISTANCE_EM = 3.5;
/** Text narrower than this is not used as evidence of how other text is aligned. */
const MIN_EVIDENCE_WIDTH_EM = 1.5;
/** A run starting within this distance of the end of another on its line is a continuation of it. */
const CONTINUATION_GAP_EM = 1;
/** Lines no further apart than this are neighbours in the same paragraph. */
const ADJACENT_LINE_EM = 2.2;
/** Lines narrower than this are not taken for justified text, however well their edges match. */
const JUSTIFIED_MIN_WIDTH_EM = 10;

/** One drawn character, positioned in page units. */
export interface Glyph {
  char: string;
  left: number;
  right: number;
  bottom: number;
  top: number;
  originX: number;
  originY: number;
  /** PDFium found a gap before this character that reads as a space. */
  spaceBefore: boolean;
}

/** One text object on the page, with everything needed to rebuild it. */
export interface TextObjectInfo {
  handle: number;
  /** Position in the page's drawing order. */
  index: number;
  font: number;
  fontKey: string;
  fontSize: number;
  matrix: Matrix;
  color: Color | undefined;
  renderMode: number;
  glyphs: Glyph[];
  segments: Segment[];
  /** False when some characters have no reliable Unicode value. */
  readable: boolean;
  /** False for rotated, skewed or mirrored text. */
  upright: boolean;
  /** True for text the editor added to the page, as opposed to text the PDF came with. */
  added: boolean;
}

/** A stretch of one text object with no large gap inside it. */
export interface Segment {
  object: TextObjectInfo;
  glyphs: Glyph[];
  text: string;
  originX: number;
  originY: number;
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** Which part of a run stays put when its text gets longer or shorter. */
export type Anchor = 'left' | 'right' | 'center';

/** A piece of text the user edits as one unit: neighbouring segments in one style. */
export interface Run {
  id: number;
  segments: Segment[];
  text: string;
  anchor: Anchor;
  originX: number;
  originY: number;
  left: number;
  right: number;
  bottom: number;
  top: number;
  editable: boolean;
  /** True when the run is all there is in the objects it is drawn from, so they can be moved without taking other text along. */
  whole: boolean;
  /** True for text the editor added to the page. */
  added: boolean;
}

export interface PageAnalysis {
  runs: Run[];
  objects: TextObjectInfo[];
}

/** Characters a font is known to draw, gathered from the document itself. */
export interface FontCoverage {
  characters: Set<string>;
}

export type CoverageMap = Map<string, FontCoverage>;

/**
 * Identifies a font across pages. PDFium handles are only stable while a page
 * is loaded, so the name and the size of the embedded font program are used.
 */
export function fontKeyOf(engine: Engine, font: number): string {
  return `${readFontName(engine, font)}|${readEmbeddedFontSize(engine, font)}|${engine.FPDFFont_GetFlags(font)}`;
}

function isUnreadable(code: number): boolean {
  return code < 32 || code === 0xfffd || code === 0xfffe || code === 0xffff || code > 0x10ffff;
}

function toChar(code: number): string {
  return isUnreadable(code) ? '\ufffd' : String.fromCodePoint(code);
}

interface DrawnCharacter {
  object: number;
  code: number;
  left: number;
  right: number;
  bottom: number;
  top: number;
  originX: number;
  originY: number;
  spaceBefore: boolean;
  mapError: boolean;
}

/** Reads every character PDFium found on the page that has a glyph of its own. */
function readDrawnCharacters(engine: Engine, textPage: number): DrawnCharacter[] {
  const count = engine.FPDFText_CountChars(textPage);
  const drawn: DrawnCharacter[] = [];
  withBuffer(engine, 48, (buffer) => {
    let pendingSpace = false;
    let previousObject = 0;
    for (let i = 0; i < count; i++) {
      const code = engine.FPDFText_GetUnicode(textPage, i);
      if (engine.FPDFText_IsGenerated(textPage, i) === 1) {
        // PDFium invents spaces and line breaks; they have no glyph.
        pendingSpace = code === 32;
        continue;
      }
      const object = engine.FPDFText_GetTextObject(textPage, i);
      if (!object) {
        pendingSpace = false;
        previousObject = 0;
        continue;
      }
      engine.FPDFText_GetCharBox(textPage, i, buffer, buffer + 8, buffer + 16, buffer + 24);
      engine.FPDFText_GetCharOrigin(textPage, i, buffer + 32, buffer + 40);
      const doubles = heap(engine).HEAPF64;
      const base = buffer >> 3;
      drawn.push({
        object,
        code,
        left: doubles[base],
        right: doubles[base + 1],
        bottom: doubles[base + 2],
        top: doubles[base + 3],
        originX: doubles[base + 4],
        originY: doubles[base + 5],
        spaceBefore: pendingSpace && previousObject === object,
        mapError: engine.FPDFText_HasUnicodeMapError(textPage, i) === 1,
      });
      pendingSpace = false;
      previousObject = object;
    }
  });
  return drawn;
}

/**
 * Adds the characters each font draws on one page to the coverage map.
 * Characters that share a glyph with a neighbour (ligatures such as "fi") are
 * left out, because they do not prove the font can draw either one alone.
 */
export function addPageCoverage(engine: Engine, textPage: number, coverage: CoverageMap): void {
  const drawn = readDrawnCharacters(engine, textPage);
  const keyByObject = new Map<number, string>();
  const keyByFont = new Map<number, string>();

  const sharesGlyph = (a: DrawnCharacter | undefined, b: DrawnCharacter) =>
    a !== undefined &&
    a.object === b.object &&
    a.left === b.left &&
    a.right === b.right &&
    a.bottom === b.bottom &&
    a.top === b.top;

  drawn.forEach((entry, i) => {
    if (entry.mapError || isUnreadable(entry.code)) return;
    if (sharesGlyph(drawn[i - 1], entry) || sharesGlyph(drawn[i + 1], entry)) return;

    let key = keyByObject.get(entry.object);
    if (key === undefined) {
      const font = engine.FPDFTextObj_GetFont(entry.object);
      if (!font) return;
      key = keyByFont.get(font);
      if (key === undefined) {
        key = fontKeyOf(engine, font);
        keyByFont.set(font, key);
      }
      keyByObject.set(entry.object, key);
    }

    let fontCoverage = coverage.get(key);
    if (!fontCoverage) {
      fontCoverage = { characters: new Set() };
      coverage.set(key, fontCoverage);
    }
    fontCoverage.characters.add(toChar(entry.code));
  });
}

function readTextObjects(engine: Engine, page: number): Map<number, TextObjectInfo> {
  const objects = new Map<number, TextObjectInfo>();
  const keyByFont = new Map<number, string>();
  const count = engine.FPDFPage_CountObjects(page);
  for (let index = 0; index < count; index++) {
    const handle = engine.FPDFPage_GetObject(page, index);
    // Text nested inside form objects is not listed here, so it is never offered for editing.
    if (engine.FPDFPageObj_GetType(handle) !== PAGE_OBJECT_TEXT) continue;
    const font = engine.FPDFTextObj_GetFont(handle);
    if (!font) continue;
    let fontKey = keyByFont.get(font);
    if (fontKey === undefined) {
      fontKey = fontKeyOf(engine, font);
      keyByFont.set(font, fontKey);
    }
    const matrix = readMatrix(engine, handle);
    const [a, b, c, d] = matrix;
    const scale = Math.max(Math.abs(a), Math.abs(d), 1e-6);
    objects.set(handle, {
      handle,
      index,
      font,
      fontKey,
      fontSize: readFontSize(engine, handle),
      matrix,
      color: readFillColor(engine, handle),
      renderMode: engine.FPDFTextObj_GetTextRenderMode(handle),
      glyphs: [],
      segments: [],
      readable: true,
      upright: a > 0 && d > 0 && Math.abs(b) / scale < 1e-3 && Math.abs(c) / scale < 1e-3,
      added: hasMark(engine, handle, ADDED_TEXT_MARK),
    });
  }
  return objects;
}

/** Height of the font on the page, in page units. */
export function emSize(object: TextObjectInfo): number {
  return object.fontSize * Math.hypot(object.matrix[2], object.matrix[3]);
}

function buildSegment(object: TextObjectInfo, glyphs: Glyph[]): Segment | undefined {
  // Spaces at either end carry no ink and are not part of the piece.
  let start = 0;
  let end = glyphs.length;
  while (start < end && glyphs[start].char === ' ') start++;
  while (end > start && glyphs[end - 1].char === ' ') end--;
  const kept = glyphs.slice(start, end);
  if (kept.length === 0) return undefined;

  let text = '';
  kept.forEach((glyph, i) => {
    if (i > 0 && glyph.spaceBefore && !text.endsWith(' ') && glyph.char !== ' ') text += ' ';
    text += glyph.char;
  });

  const inked = kept.filter((glyph) => glyph.char !== ' ');
  return {
    object,
    glyphs: kept,
    text,
    originX: kept[0].originX,
    originY: kept[0].originY,
    left: Math.min(...inked.map((glyph) => glyph.left)),
    right: Math.max(...inked.map((glyph) => glyph.right)),
    bottom: Math.min(...inked.map((glyph) => glyph.bottom)),
    top: Math.max(...inked.map((glyph) => glyph.top)),
  };
}

function splitIntoSegments(engine: Engine, object: TextObjectInfo): Segment[] {
  const em = emSize(object);
  const horizontalScale = Math.hypot(object.matrix[0], object.matrix[1]);
  const segments: Segment[] = [];
  let current: Glyph[] = [];
  let previousInked: Glyph | undefined;

  const close = () => {
    const segment = buildSegment(object, current);
    if (segment) segments.push(segment);
    current = [];
  };

  for (const glyph of object.glyphs) {
    if (glyph.char !== ' ') {
      if (previousInked) {
        let gap = glyph.left - previousInked.right;
        if (gap > SPLIT_GAP_EM * em) {
          // A narrow letter sits in a wide cell in some fonts, typewriter ones above all, so
          // the ink can be far apart across an ordinary space. Measured from where the
          // letter before ends its cell, such a gap is no wider than the space itself.
          const advance = glyphAdvance(engine, object.font, previousInked.char, object.fontSize) * horizontalScale;
          if (advance > 0) gap = Math.min(gap, glyph.originX - previousInked.originX - advance);
        }
        const movedBack = glyph.left < previousInked.left - OVERLAP_EM * em;
        const movedLine = Math.abs(glyph.originY - previousInked.originY) > BASELINE_TOLERANCE_EM * em;
        if (gap > SPLIT_GAP_EM * em || movedBack || movedLine) close();
      }
      previousInked = glyph;
    }
    current.push(glyph);
  }
  close();
  return segments;
}

function sameStyle(a: TextObjectInfo, b: TextObjectInfo): boolean {
  const close = (x: number, y: number) => Math.abs(x - y) <= 0.01 * Math.max(Math.abs(x), Math.abs(y), 1e-6);
  const sameColor =
    a.color?.red === b.color?.red &&
    a.color?.green === b.color?.green &&
    a.color?.blue === b.color?.blue &&
    a.color?.alpha === b.color?.alpha;
  return (
    a.font === b.font &&
    a.renderMode === b.renderMode &&
    sameColor &&
    close(a.fontSize, b.fontSize) &&
    close(a.matrix[0], b.matrix[0]) &&
    close(a.matrix[3], b.matrix[3])
  );
}

function buildRuns(segments: Segment[]): Run[] {
  const ordered = [...segments].sort((a, b) => a.left - b.left);
  const groups: Segment[][] = [];

  for (const segment of ordered) {
    const em = emSize(segment.object);
    let best: Segment[] | undefined;
    let bestGap = Infinity;
    for (const group of groups) {
      const last = group[group.length - 1];
      if (!sameStyle(last.object, segment.object)) continue;
      if (Math.abs(last.originY - segment.originY) > BASELINE_TOLERANCE_EM * em) continue;
      const gap = segment.left - last.right;
      if (gap < -OVERLAP_EM * em || gap > MERGE_GAP_EM * em) continue;
      if (Math.abs(gap) < bestGap) {
        best = group;
        bestGap = Math.abs(gap);
      }
    }
    if (best) best.push(segment);
    else groups.push([segment]);
  }

  const runs = groups.map((group): Run => {
    let text = '';
    group.forEach((segment, i) => {
      if (i > 0) {
        const gap = segment.left - group[i - 1].right;
        if (gap > IMPLIED_SPACE_EM * emSize(segment.object)) text += ' ';
      }
      text += segment.text;
    });
    const owners = new Set(group.map((segment) => segment.object));
    return {
      id: 0,
      segments: group,
      text,
      anchor: 'left',
      originX: group[0].originX,
      originY: group[0].originY,
      left: Math.min(...group.map((segment) => segment.left)),
      right: Math.max(...group.map((segment) => segment.right)),
      bottom: Math.min(...group.map((segment) => segment.bottom)),
      top: Math.max(...group.map((segment) => segment.top)),
      editable: [...owners].every((object) => object.readable),
      whole: [...owners].every((object) => object.segments.every((segment) => group.includes(segment))),
      added: [...owners].every((object) => object.added),
    };
  });

  // Reading order: top of the page first, then left to right.
  runs.sort((a, b) => b.originY - a.originY || a.left - b.left);
  runs.forEach((run, i) => {
    run.id = i;
  });
  inferAnchors(runs);
  return runs;
}

interface EdgeMatch {
  left: boolean;
  right: boolean;
  center: boolean;
  /** True when the other run is within a few lines of this one. */
  near: boolean;
  /** True when the other run is on the line directly above or below. */
  adjacent: boolean;
}

/** How the edges of two runs line up, or undefined when `other` says nothing about `run`. */
function matchEdges(run: Run, other: Run): EdgeMatch | undefined {
  if (other === run) return undefined;
  const em = emSize(run.segments[0].object);
  const distance = Math.abs(other.originY - run.originY);
  // Text on the same line says nothing about how this line is aligned.
  if (distance < 0.5 * em) return undefined;
  // A full stop or a lone digit lines up with something by chance far too easily.
  const otherEm = emSize(other.segments[0].object);
  if (other.right - other.left < MIN_EVIDENCE_WIDTH_EM * otherEm) return undefined;
  const tolerance = Math.max(0.75, ALIGNMENT_TOLERANCE_EM * Math.min(em, otherEm));
  return {
    left: Math.abs(other.left - run.left) <= tolerance,
    right: Math.abs(other.right - run.right) <= tolerance,
    center: Math.abs((other.left + other.right) / 2 - (run.left + run.right) / 2) <= tolerance,
    near: distance <= NEIGHBOUR_DISTANCE_EM * em,
    adjacent: distance <= ADJACENT_LINE_EM * em,
  };
}

/**
 * Guesses how each run is aligned from the lines around it. A PDF does not
 * record alignment, so the only evidence is which edges line up with other
 * text: a run whose right edge lines up while its left edge does not is almost
 * certainly right-aligned, like a column of prices.
 *
 * A wrong guess of "right" or "center" makes text grow in a direction the user
 * does not expect, so anything short of clear evidence is treated as left.
 */
function inferAnchors(runs: Run[]): void {
  // A run that carries on from other text on its line (after a link or a change of
  // font, say) is part of that line: where it starts and ends is not alignment.
  const standalone = runs.filter((run) => !continuesLine(run, runs));

  // Paragraph text: runs that begin at a left edge shared with other lines, and
  // wide lines that match the line above or below on both edges (justified text).
  const paragraphText = new Set<Run>();
  for (const run of standalone) {
    const wide = run.right - run.left >= JUSTIFIED_MIN_WIDTH_EM * emSize(run.segments[0].object);
    for (const other of standalone) {
      const match = matchEdges(run, other);
      if (!match || !match.left) continue;
      if (!match.right || (wide && match.adjacent)) {
        paragraphText.add(run);
        break;
      }
    }
  }
  for (const run of standalone) {
    if (!paragraphText.has(run)) run.anchor = inferAnchor(run, standalone, paragraphText);
  }
}

/** True when a run starts right after another run on the same line. */
function continuesLine(run: Run, runs: Run[]): boolean {
  const em = emSize(run.segments[0].object);
  return runs.some(
    (other) =>
      other !== run &&
      Math.abs(other.originY - run.originY) < 0.5 * em &&
      other.left < run.left &&
      run.left - other.right < CONTINUATION_GAP_EM * em,
  );
}

function inferAnchor(run: Run, runs: Run[], paragraphText: Set<Run>): Anchor {
  const em = emSize(run.segments[0].object);
  // The edges of very short text prove nothing, for the same reason they are not used as evidence.
  if (run.right - run.left < MIN_EVIDENCE_WIDTH_EM * em) return 'left';
  const near = { left: 0, right: 0, center: 0 };
  const anywhere = { left: 0, right: 0 };

  for (const other of runs) {
    const match = matchEdges(run, other);
    if (!match) continue;
    // Text of the same width lines up on both edges under any alignment.
    if (match.left && match.right) continue;
    if (match.left) {
      anywhere.left += 1;
      if (match.near) near.left += 1;
    } else if (match.right) {
      // Paragraph text ends wherever its lines happen to break, or at the margin when
      // justified. An indented first line that ends there too is not right-aligned.
      if (paragraphText.has(other)) continue;
      anywhere.right += 1;
      if (match.near) near.right += 1;
    } else if (match.near && match.center) {
      near.center += 1;
    }
  }

  // The lines directly above and below are the strongest evidence.
  if (near.right > near.left) return 'right';
  if (near.left > near.right) return 'left';
  if (anywhere.left > 0) return 'left';
  if (near.center > 0) return 'center';
  // Further away, one matching edge is easily a coincidence; two are not.
  if (anywhere.right >= 2) return 'right';
  return 'left';
}

/** Works out the editable pieces of text on a page. */
export function analysePage(engine: Engine, page: number, textPage: number): PageAnalysis {
  const objects = readTextObjects(engine, page);

  for (const drawn of readDrawnCharacters(engine, textPage)) {
    const object = objects.get(drawn.object);
    if (!object) continue;
    if (drawn.mapError || isUnreadable(drawn.code)) object.readable = false;
    object.glyphs.push({
      char: toChar(drawn.code),
      left: drawn.left,
      right: drawn.right,
      bottom: drawn.bottom,
      top: drawn.top,
      originX: drawn.originX,
      originY: drawn.originY,
      spaceBefore: drawn.spaceBefore,
    });
  }

  const segments: Segment[] = [];
  for (const object of objects.values()) {
    // Rotated, skewed and mirrored text is left alone: it is not offered for editing.
    if (!object.upright) continue;
    object.segments = splitIntoSegments(engine, object);
    segments.push(...object.segments);
  }

  return { runs: buildRuns(segments), objects: [...objects.values()] };
}
