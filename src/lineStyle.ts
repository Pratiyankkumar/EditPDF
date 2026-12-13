import type { RunView, TextRestyle } from './pdf/protocol.ts';

/** How a line of text already on a page looks, or is to look once its edit is kept. */
export interface LineStyle {
  /** The id of a font family in the catalogue, or null while the line is in a font the PDF brought with it. */
  fontId: string | null;
  bold: boolean;
  italic: boolean;
  /** Size in PDF points. */
  size: number;
  /** Written as #rrggbb. */
  color: string;
}

/** A line that is being edited, and the look chosen for it so far. */
export interface LineEdit {
  /** Tells this edit from any other, on this page or another. */
  id: number;
  /** How the line looked when the edit began. */
  original: LineStyle;
  /** How it is to look. */
  style: LineStyle;
  /** The editor's own font that most resembles the line's, for when it is to be bold or slanted. */
  closestFontId: string;
}

const twoDigits = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0');

/** Writes a CSS colour of the form rgb(…) or rgba(…) as #rrggbb. How see-through it is, is left out. */
export function hexColor(cssColor: string): string {
  const parts = cssColor.match(/-?\d+(\.\d+)?/g);
  if (!parts || parts.length < 3) return '#000000';
  return `#${parts.slice(0, 3).map((part) => twoDigits(Number(part))).join('')}`;
}

/** How a line looks now. `zoom` is the CSS pixels per PDF point its snapshot was made at. */
export function lineStyleOf(run: RunView, zoom: number): LineStyle {
  return {
    fontId: run.fontId ?? null,
    bold: run.bold,
    italic: run.italic,
    // To a tenth of a point, which is as fine as a size is ever worth showing.
    size: Math.round((run.fontSize / zoom) * 10) / 10,
    color: hexColor(run.color),
  };
}

/** The editor's own font that most resembles a line's: the plain sans, serif or typewriter one. */
export function closestFontId(run: RunView): string {
  return run.fontId ?? `liberation-${run.family}`;
}

/**
 * What has to change in the PDF for a line to go from one look to another:
 * only the parts that differ. Undefined when the two are the same.
 */
export function restyleBetween(original: LineStyle, style: LineStyle): TextRestyle | undefined {
  const restyle: TextRestyle = {};
  const fontChanged =
    style.fontId !== original.fontId || style.bold !== original.bold || style.italic !== original.italic;
  // A line that keeps the PDF's font keeps the weight and slant that font has.
  if (style.fontId !== null && fontChanged) {
    restyle.font = { fontId: style.fontId, bold: style.bold, italic: style.italic };
  }
  if (style.size !== original.size) restyle.size = style.size;
  if (style.color !== original.color) restyle.color = style.color;
  return restyle.font || restyle.size !== undefined || restyle.color !== undefined ? restyle : undefined;
}
