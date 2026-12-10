import { ADDED_TEXT_MARK, type CoverageMap, type Glyph, type Run, type Segment, type TextObjectInfo } from './analysis.ts';
import {
  addMark,
  glyphAdvance,
  readBounds,
  readFontTraits,
  readMatrix,
  setObjectText,
  writeMatrix,
  type Bounds,
  type Engine,
  type Matrix,
} from './engine.ts';
import { chooseSubstitute, type EmbeddedFonts, type LoadedFont } from './fonts.ts';

const MIN_SPACE_EM = 0.15;
const MAX_SPACE_EM = 0.6;
const DEFAULT_SPACE_EM = 0.3;

export interface EditOutcome {
  /** Which font the edited text is now drawn in. */
  font: 'original' | 'substitute';
  /** Characters the original font could not draw. */
  missingCharacters: string[];
  substituteName?: string;
}

export interface AppliedEdit {
  outcome: EditOutcome;
  /** The part of the page the edit redrew: where the old text was and where the new text is. */
  area: Bounds;
}

/** Thrown when the new text contains characters no available font can draw. */
export class UnsupportedCharactersError extends Error {
  readonly characters: string[];

  constructor(characters: string[]) {
    super(`No available font can draw: ${characters.join(' ')}`);
    this.name = 'UnsupportedCharactersError';
    this.characters = characters;
  }
}

export interface EditContext {
  engine: Engine;
  doc: number;
  page: number;
  coverage: CoverageMap;
  fonts: EmbeddedFonts;
}

function createTextObject(
  context: EditContext,
  like: TextObjectInfo,
  font: number,
  text: string,
  originX: number,
  originY: number,
): number {
  const { engine, doc } = context;
  const object = engine.FPDFPageObj_CreateTextObj(doc, font, like.fontSize);
  if (!object) throw new Error('The new text could not be created');
  const [a, b, c, d] = like.matrix;
  const placed: Matrix = [a, b, c, d, originX, originY];
  if (!setObjectText(engine, object, text) || !writeMatrix(engine, object, placed)) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('The new text could not be created');
  }
  if (like.color) {
    engine.FPDFPageObj_SetFillColor(object, like.color.red, like.color.green, like.color.blue, like.color.alpha);
  }
  if (like.renderMode >= 0) engine.FPDFTextObj_SetTextRenderMode(object, like.renderMode);
  // Text the editor added stays known as such when it is redrawn.
  if (like.added) addMark(engine, object, ADDED_TEXT_MARK);
  return object;
}

function textAdvance(engine: Engine, object: TextObjectInfo, text: string): number {
  let width = 0;
  for (const char of text) width += glyphAdvance(engine, object.font, char, object.fontSize);
  return width;
}

/**
 * Works out the gap to leave between words, in text-space units, for fonts
 * with no space glyph. Such fonts make gaps purely by positioning, so the
 * typical gap is measured from where the original words sit.
 */
function measureSpaceWidth(engine: Engine, object: TextObjectInfo, glyphs: Glyph[]): number {
  const em = object.fontSize;
  const horizontalScale = Math.hypot(object.matrix[0], object.matrix[1]);
  const gaps: number[] = [];
  let previous: Glyph | undefined;
  let spaceSeen = false;
  for (const glyph of glyphs) {
    if (glyph.char === ' ') {
      spaceSeen = true;
      continue;
    }
    if (previous && (spaceSeen || glyph.spaceBefore) && horizontalScale > 0) {
      const distance = (glyph.originX - previous.originX) / horizontalScale;
      gaps.push(distance - glyphAdvance(engine, object.font, previous.char, em));
    }
    previous = glyph;
    spaceSeen = false;
  }

  if (gaps.length > 0) {
    gaps.sort((x, y) => x - y);
    const median = gaps[gaps.length >> 1];
    return Math.min(MAX_SPACE_EM * em, Math.max(MIN_SPACE_EM * em, median));
  }
  const fontSpace = glyphAdvance(engine, object.font, ' ', em);
  return fontSpace >= MIN_SPACE_EM * em && fontSpace <= MAX_SPACE_EM * em ? fontSpace : DEFAULT_SPACE_EM * em;
}

/** Draws new text one word at a time, leaving measured gaps where the spaces go. */
function placeWordByWord(context: EditContext, run: Run, text: string): number[] {
  const { engine } = context;
  const like = run.segments[0].object;
  const spaceWidth = measureSpaceWidth(
    engine,
    like,
    run.segments.flatMap((segment) => segment.glyphs),
  );
  const created: number[] = [];
  let cursor = 0;
  for (const piece of text.split(/( +)/)) {
    if (piece.length === 0) continue;
    if (piece[0] === ' ') {
      cursor += spaceWidth * piece.length;
      continue;
    }
    const x = run.originX + like.matrix[0] * cursor;
    const y = run.originY + like.matrix[1] * cursor;
    created.push(createTextObject(context, like, like.font, piece, x, y));
    cursor += textAdvance(engine, like, piece);
  }
  return created;
}

/** Redraws untouched text exactly where it was, one word at a time. */
function placeOriginalWords(context: EditContext, segment: Segment): number[] {
  const created: number[] = [];
  let word: Glyph[] = [];
  const flush = () => {
    if (word.length === 0) return;
    const text = word.map((glyph) => glyph.char).join('');
    created.push(
      createTextObject(context, segment.object, segment.object.font, text, word[0].originX, word[0].originY),
    );
    word = [];
  };
  for (const glyph of segment.glyphs) {
    if (glyph.char === ' ') {
      flush();
      continue;
    }
    if (glyph.spaceBefore) flush();
    word.push(glyph);
  }
  flush();
  return created;
}

/**
 * Moves freshly drawn text sideways so that the edge the run is aligned on
 * stays where it was: right-aligned text grows to the left, centred text
 * grows both ways.
 */
function keepAnchor(engine: Engine, run: Run, objects: number[]): void {
  if (run.anchor === 'left' || objects.length === 0) return;
  let left = Infinity;
  let right = -Infinity;
  for (const object of objects) {
    const bounds = readBounds(engine, object);
    if (!bounds) return;
    left = Math.min(left, bounds.left);
    right = Math.max(right, bounds.right);
  }
  const shift = run.anchor === 'right' ? run.right - right : (run.left + run.right) / 2 - (left + right) / 2;
  if (Math.abs(shift) < 1e-3) return;
  for (const object of objects) {
    const matrix = readMatrix(engine, object);
    matrix[4] += shift;
    if (!writeMatrix(engine, object, matrix)) throw new Error('The new text could not be positioned');
  }
}

/**
 * Replaces the text of a run, choosing the least invasive method that still
 * draws every character correctly. Throws before changing anything if the new
 * text cannot be drawn.
 */
export async function applyRunEdit(context: EditContext, run: Run, rawText: string): Promise<AppliedEdit> {
  const { engine, page, coverage, fonts } = context;
  if (!run.editable) throw new Error('This text cannot be edited');

  const text = rawText.replace(/[\t\r\n]+/g, ' ').trim();
  const first = run.segments[0].object;
  const owners = [...new Set(run.segments.map((segment) => segment.object))];
  const edited = new Set(run.segments);
  const untouched = owners.flatMap((object) => object.segments.filter((segment) => !edited.has(segment)));

  // A font is known to draw the characters the document already uses it for.
  // A font the editor put in itself is a complete one, and draws all that its file can.
  const used = coverage.get(first.fontKey)?.characters ?? new Set<string>();
  const needed = [...new Set(text)].filter((char) => char !== ' ');
  let drawable = (char: string) => used.has(char);
  if (!needed.every(drawable) || (text.includes(' ') && !used.has(' '))) {
    const whole = await fonts.coverageOf(first.font);
    if (whole) drawable = (char) => used.has(char) || whole(char);
  }
  const missingCharacters = needed.filter((char) => !drawable(char));

  let substitute: LoadedFont | undefined;
  let substituteName: string | undefined;
  if (missingCharacters.length > 0) {
    const choice = chooseSubstitute(readFontTraits(engine, first.font));
    substitute = await fonts.load(choice);
    substituteName = choice.displayName;
    const loaded = substitute;
    const unsupported = needed.filter((char) => !loaded.canDraw(char));
    if (unsupported.length > 0) throw new UnsupportedCharactersError(unsupported);
  }

  // Everything below is synchronous, so the page is never left half-edited by a failed font load.
  const spacesAreDrawable = !text.includes(' ') || drawable(' ');
  const outcome: EditOutcome = {
    font: substitute ? 'substitute' : 'original',
    missingCharacters,
    substituteName,
  };

  const area: Bounds = { left: run.left, bottom: run.bottom, right: run.right, top: run.top };
  const include = (objects: number[]) => {
    for (const object of objects) {
      const bounds = readBounds(engine, object);
      if (!bounds) continue;
      area.left = Math.min(area.left, bounds.left);
      area.bottom = Math.min(area.bottom, bounds.bottom);
      area.right = Math.max(area.right, bounds.right);
      area.top = Math.max(area.top, bounds.top);
    }
  };
  // Every object the run draws from is rewritten, including any of its text outside the run.
  include(owners.map((object) => object.handle));

  const removeOriginals = (objects: TextObjectInfo[]) => {
    for (const object of objects) {
      if (!engine.FPDFPage_RemoveObject(page, object.handle)) {
        throw new Error('The original text could not be removed');
      }
      engine.FPDFPageObj_Destroy(object.handle);
    }
  };

  // Simplest case: the run is made of whole objects and the original font can draw
  // the new text. Rewriting the first object keeps its spacing settings intact.
  if (text !== '' && !substitute && untouched.length === 0 && spacesAreDrawable) {
    if (!setObjectText(engine, first.handle, text)) throw new Error('The new text was rejected');
    // The object may have begun with spaces, so its own origin can sit left of the
    // first visible letter. Pin the new text to where the visible text started.
    const [a, b, c, d] = first.matrix;
    if (!writeMatrix(engine, first.handle, [a, b, c, d, run.originX, run.originY])) {
      throw new Error('The new text could not be positioned');
    }
    keepAnchor(engine, run, [first.handle]);
    include([first.handle]);
    removeOriginals(owners.slice(1));
    return { outcome, area };
  }

  const created: number[] = [];
  if (text !== '') {
    if (substitute) {
      created.push(createTextObject(context, first, substitute.font, text, run.originX, run.originY));
    } else if (spacesAreDrawable) {
      created.push(createTextObject(context, first, first.font, text, run.originX, run.originY));
    } else {
      created.push(...placeWordByWord(context, run, text));
    }
    keepAnchor(engine, run, created);
  }
  for (const segment of untouched) created.push(...placeOriginalWords(context, segment));
  include(created);

  const insertAt = Math.min(...owners.map((object) => object.index));
  created.forEach((object, offset) => {
    if (!engine.FPDFPage_InsertObjectAtIndex(page, object, insertAt + offset)) {
      throw new Error('The new text could not be added to the page');
    }
  });
  removeOriginals(owners);
  return { outcome, area };
}
