import { DEFAULT_FONT_ID } from './pdf/catalogue.ts';
import type { TextStyle } from './pdf/protocol.ts';
import type { ShapeKind } from './pdf/shapeKinds.ts';

/**
 * What a click on a page does: edits or moves what is there, starts a line of
 * new text, or puts down a whiteout, a highlight, a tick or a cross.
 */
export type Tool = 'edit-text' | 'add-text' | ShapeKind;

/** Sizes offered for new text, in points. */
export const TEXT_SIZES: readonly number[] = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72];

/** Colours offered for new text. Any other can be picked from the colour field beside them. */
export const TEXT_COLORS: ReadonlyArray<{ name: string; value: string }> = [
  { name: 'Black', value: '#000000' },
  { name: 'Blue', value: '#1d4ed8' },
  { name: 'Red', value: '#dc2626' },
  { name: 'Green', value: '#15803d' },
];

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontId: DEFAULT_FONT_ID,
  bold: false,
  italic: false,
  size: 12,
  color: TEXT_COLORS[0].value,
};
