import type { FontFamily } from '../pdf/catalogue.ts';

const FAMILIES: Record<FontFamily, string> = {
  sans: '"Helvetica Neue", Helvetica, Arial, sans-serif',
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
};

/** A system font stack that resembles a PDF font of the given kind while it is being edited. */
export function cssFontFamily(family: FontFamily): string {
  return FAMILIES[family];
}
