import { resolveFace } from '../pdf/catalogue.ts';
import type { TextStyle } from '../pdf/protocol.ts';
import { webFontFamily } from '../webFonts.ts';

let measuringContext: CanvasRenderingContext2D | null | undefined;

export function measure(text: string, font: string): TextMetrics | undefined {
  if (measuringContext === undefined) {
    measuringContext = document.createElement('canvas').getContext('2d');
    // Measured the way the field shows it and the PDF draws it: one letter after
    // another, with no adjustments between pairs and no joined letters.
    if (measuringContext && 'fontKerning' in measuringContext) measuringContext.fontKerning = 'none';
    if (measuringContext && 'textRendering' in measuringContext) measuringContext.textRendering = 'optimizeSpeed';
  }
  if (!measuringContext) return undefined;
  measuringContext.font = font;
  return measuringContext.measureText(text);
}

/** The CSS that shows text the way a style will draw it in the PDF, at a zoom in CSS pixels per point. */
export function fontCss(style: TextStyle, zoom: number) {
  const face = resolveFace(style.fontId, style.bold, style.italic);
  return {
    fontFamily: webFontFamily(style.fontId),
    // The family's own bold and italic are used, never the browser's imitation of them.
    fontWeight: face.bold ? 700 : 400,
    fontStyle: face.italic ? 'italic' : 'normal',
    fontSize: style.size * zoom,
  };
}

/**
 * How far below its vertical middle a line's baseline sits, in points. A click
 * marks the middle of the new line, which is turned into a baseline with this.
 */
export function baselineBelowMiddle(style: TextStyle): number {
  const css = fontCss(style, 1);
  const metrics = measure('x', `${css.fontStyle} ${css.fontWeight} 100px ${css.fontFamily}`);
  if (!metrics) return style.size * 0.3;
  return ((metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2 / 100) * style.size;
}

/** How wide a line of text will be in a style, in points. */
export function textWidth(text: string, style: TextStyle): number {
  const css = fontCss(style, 1);
  const metrics = measure(text, `${css.fontStyle} ${css.fontWeight} 100px ${css.fontFamily}`);
  return ((metrics?.width ?? text.length * 60) / 100) * style.size;
}
