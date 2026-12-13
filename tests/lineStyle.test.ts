import { describe, expect, it } from 'vitest';
import { closestFontId, hexColor, lineStyleOf, restyleBetween, type LineStyle } from '../src/lineStyle.ts';
import { findRun, openSample, SAMPLES } from './helpers.ts';

const ORIGINAL: LineStyle = { fontId: null, bold: false, italic: false, size: 10.5, color: '#1b1f24' };

describe('the look of a line', () => {
  it('writes a page colour the way the colour controls do', () => {
    expect(hexColor('rgba(11, 79, 108, 1.000)')).toBe('#0b4f6c');
    expect(hexColor('rgb(255, 255, 255)')).toBe('#ffffff');
    expect(hexColor('rgba(0, 0, 0, 0.500)')).toBe('#000000');
    expect(hexColor('nonsense')).toBe('#000000');
  });

  it('is read from the line itself', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const heading = findRun(invoice, 'Invoice').run;
    expect(lineStyleOf(heading, 1)).toMatchObject({ fontId: null, bold: true, italic: false, color: '#0b4f6c' });
    expect(closestFontId(heading)).toBe('liberation-serif');

    // The size is in points whatever the zoom the page is shown at.
    const zoomed = invoice.snapshot(0, 2, 1).runs.find((run) => run.text === 'Invoice');
    expect(zoomed && lineStyleOf(zoomed, 2).size).toBe(lineStyleOf(heading, 1).size);
    invoice.close();
  });

  it('asks for nothing when nothing was changed', () => {
    expect(restyleBetween(ORIGINAL, { ...ORIGINAL })).toBeUndefined();
  });

  it('asks only for what was changed', () => {
    expect(restyleBetween(ORIGINAL, { ...ORIGINAL, color: '#dc2626' })).toEqual({ color: '#dc2626' });
    expect(restyleBetween(ORIGINAL, { ...ORIGINAL, size: 14 })).toEqual({ size: 14 });
    expect(restyleBetween(ORIGINAL, { ...ORIGINAL, fontId: 'roboto' })).toEqual({
      font: { fontId: 'roboto', bold: false, italic: false },
    });
  });

  it('names the font again when only its weight or slant changed', () => {
    const roboto: LineStyle = { ...ORIGINAL, fontId: 'roboto' };
    expect(restyleBetween(roboto, { ...roboto, bold: true })).toEqual({
      font: { fontId: 'roboto', bold: true, italic: false },
    });
    expect(restyleBetween(roboto, { ...roboto, italic: true, size: 12 })).toEqual({
      font: { fontId: 'roboto', bold: false, italic: true },
      size: 12,
    });
  });

  it('leaves a font the PDF brought with it as it is', () => {
    // There is no bold of such a font to switch to, so a weight on its own asks for nothing.
    expect(restyleBetween(ORIGINAL, { ...ORIGINAL, bold: true })).toBeUndefined();
  });
});
