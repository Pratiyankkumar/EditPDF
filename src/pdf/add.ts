import { ADDED_TEXT_MARK } from './analysis.ts';
import { resolveFace } from './catalogue.ts';
import { UnsupportedCharactersError } from './edit.ts';
import {
  addMark,
  readBounds,
  readViewMatrix,
  setObjectText,
  writeMatrix,
  type Bounds,
  type Engine,
  type Matrix,
} from './engine.ts';
import type { EmbeddedFonts, LoadedFont } from './fonts.ts';
import type { TextStyle } from './protocol.ts';

/** The smallest and largest text the editor will add, in points. */
export const MIN_TEXT_SIZE = 4;
export const MAX_TEXT_SIZE = 400;

const FILL = 0;

export interface AddContext {
  engine: Engine;
  doc: number;
  page: number;
  /** Size of the page as shown, in PDF points. */
  viewWidth: number;
  viewHeight: number;
}

/** Where new text starts: the left end of its baseline, in PDF points from the top-left corner of the page as shown. */
export interface TextPosition {
  x: number;
  y: number;
}

/** Reads a colour written as #rrggbb. */
export function parseColor(color: string): {
  red: number;
  green: number;
  blue: number;
} {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!match) throw new Error(`"${color}" is not a colour`);
  return {
    red: parseInt(match[1], 16),
    green: parseInt(match[2], 16),
    blue: parseInt(match[3], 16),
  };
}

/** Tidies text typed for a single line. */
export function cleanLine(text: string): string {
  // A letter typed as a base and a separate accent is joined into the one accented letter fonts carry.
  return text.normalize('NFC').replace(/[\t\r\n]+/g, ' ').trim();
}

/** New text that has been checked and is ready to go on a page. */
export interface PreparedText {
  text: string;
  font: LoadedFont;
  size: number;
  color: { red: number; green: number; blue: number };
}

/**
 * Checks a line of new text and its style, and gets its font ready.
 * Nothing on any page is changed. Throws if the text cannot be drawn.
 */
export async function prepareText(fonts: EmbeddedFonts, rawText: string, style: TextStyle): Promise<PreparedText> {
  const text = cleanLine(rawText);
  if (text === '') throw new Error('There is no text to add');
  if (!Number.isFinite(style.size) || style.size < MIN_TEXT_SIZE || style.size > MAX_TEXT_SIZE) {
    throw new Error(`Text can be from ${MIN_TEXT_SIZE} to ${MAX_TEXT_SIZE} points in size`);
  }
  const color = parseColor(style.color);
  const face = resolveFace(style.fontId, style.bold, style.italic);

  const font = await fonts.load(face);
  const unsupported = [...new Set(text)].filter((char) => !font.canDraw(char));
  if (unsupported.length > 0) throw new UnsupportedCharactersError(unsupported);
  return { text, font, size: style.size, color };
}

/**
 * Puts prepared text on a page, on top of what is already there.
 * Returns the part of the page the text covers.
 */
export function placeText(context: AddContext, prepared: PreparedText, at: TextPosition): Bounds {
  const { engine, doc, page, viewWidth, viewHeight } = context;
  const { text, font, size, color } = prepared;
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) throw new Error('The text has no position');

  const [a, b, c, d, e, f] = readViewMatrix(engine, page, viewWidth, viewHeight);
  const object = engine.FPDFPageObj_CreateTextObj(doc, font.font, size);
  if (!object) throw new Error('The new text could not be created');
  // The view's y axis points down and text's points up, hence the changed signs.
  const placed: Matrix = [a, b, -c, -d, a * at.x + c * at.y + e, b * at.x + d * at.y + f];
  if (
    !setObjectText(engine, object, text) ||
    !writeMatrix(engine, object, placed) ||
    !engine.FPDFPageObj_SetFillColor(object, color.red, color.green, color.blue, 255) ||
    !engine.FPDFTextObj_SetTextRenderMode(object, FILL) ||
    // Labelled as the editor's own, so it can be told from the text the PDF came with.
    !addMark(engine, object, ADDED_TEXT_MARK)
  ) {
    engine.FPDFPageObj_Destroy(object);
    throw new Error('The new text could not be created');
  }
  engine.FPDFPage_InsertObject(page, object);

  const bounds = readBounds(engine, object);
  if (!bounds) throw new Error('The new text could not be measured');
  return bounds;
}
