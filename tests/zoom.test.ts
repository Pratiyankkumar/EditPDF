import { describe, expect, it } from 'vitest';
import { fitZoom, pixelRatioFor, zoomIn, zoomLimits, zoomOut, zoomPercent } from '../src/zoom.ts';

// A4 and US Letter pages, in PDF points.
const A4 = { width: 595, height: 842 };
const LETTER = { width: 612, height: 792 };

// Zoom is CSS pixels per PDF point, and 96/72 shows a page at its real size.
const ACTUAL_SIZE = 96 / 72;

describe('fitZoom', () => {
  it('fits the page to the window, leaving a margin on each side', () => {
    // 595 points across 659 - 64 pixels is exactly one pixel per point.
    expect(fitZoom([A4], 659)).toBeCloseTo(1);
  });

  it('fits the widest page of the document', () => {
    expect(fitZoom([A4, LETTER], 676)).toBeCloseTo(1);
  });

  it('does not enlarge a page past the limit on a wide screen', () => {
    expect(fitZoom([A4], 3000)).toBe(1.5);
  });

  it('does not shrink a page past the limit on a narrow screen', () => {
    expect(fitZoom([A4], 200)).toBe(0.4);
  });

  it('leaves a smaller margin on a phone, where there is little room to spare', () => {
    // 390 - 32 pixels across 595 points.
    expect(fitZoom([A4], 390)).toBeCloseTo(358 / 595);
  });
});

describe('zoomLimits', () => {
  it('lets two fingers go from the smallest level to the largest', () => {
    const limits = zoomLimits([A4], 1280);
    expect(zoomPercent(limits.smallest)).toBe(50);
    expect(zoomPercent(limits.largest)).toBe(200);
  });

  it('goes out as far as the fitted page on a phone, where that is smaller than the smallest level', () => {
    expect(zoomLimits([A4], 390).smallest).toBeCloseTo(358 / 595);
  });
});

describe('pixelRatioFor', () => {
  it('draws as finely as the screen shows, up to three pixels in one', () => {
    expect(pixelRatioFor([A4], 1, 2)).toBe(2);
    expect(pixelRatioFor([A4], 1, 4)).toBe(3);
    expect(pixelRatioFor([A4], 1, 0.5)).toBe(1);
  });

  it('draws a page less finely when it would take more pixels than allowed', () => {
    // An A4 page at twice its points is 1190 by 1684 CSS pixels, about two million.
    const ratio = pixelRatioFor([A4], 2, 3, 8_000_000);
    expect(ratio).toBeLessThan(3);
    expect(595 * 2 * ratio * 842 * 2 * ratio).toBeCloseTo(8_000_000, -2);
  });

  it('goes by the largest page of the document', () => {
    const poster = { width: 2000, height: 3000 };
    expect(pixelRatioFor([A4, poster], 1, 3, 8_000_000)).toBeCloseTo(Math.sqrt(8_000_000 / 6_000_000));
  });

  it('never draws fewer pixels than the page has CSS pixels', () => {
    expect(pixelRatioFor([{ width: 5000, height: 5000 }], 2, 3, 8_000_000)).toBe(1);
  });
});

describe('zoomIn and zoomOut', () => {
  it('moves from real size to the next level up and down', () => {
    expect(zoomPercent(zoomIn(ACTUAL_SIZE))).toBe(110);
    expect(zoomPercent(zoomOut(ACTUAL_SIZE))).toBe(90);
  });

  it('moves a fitted zoom, which sits between levels, to the nearest level in that direction', () => {
    const fitted = 0.97 * ACTUAL_SIZE;
    expect(zoomPercent(zoomIn(fitted))).toBe(100);
    expect(zoomPercent(zoomOut(fitted))).toBe(90);
  });

  it('stops at the largest and smallest levels', () => {
    const largest = 2 * ACTUAL_SIZE;
    const smallest = 0.5 * ACTUAL_SIZE;
    expect(zoomIn(largest)).toBe(largest);
    expect(zoomOut(smallest)).toBe(smallest);
  });

  it('reaches the largest and smallest levels by repeated steps', () => {
    let zoom = ACTUAL_SIZE;
    for (let i = 0; i < 20; i += 1) zoom = zoomIn(zoom);
    expect(zoomPercent(zoom)).toBe(200);
    for (let i = 0; i < 20; i += 1) zoom = zoomOut(zoom);
    expect(zoomPercent(zoom)).toBe(50);
  });

  it('can still zoom in from a fitted zoom below the smallest level', () => {
    expect(zoomPercent(zoomIn(0.4))).toBe(50);
    expect(zoomOut(0.4)).toBe(0.4);
  });
});

describe('zoomPercent', () => {
  it('shows the real size as 100', () => {
    expect(zoomPercent(ACTUAL_SIZE)).toBe(100);
  });
});
