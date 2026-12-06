import { describe, expect, it } from 'vitest';
import { fitZoom, zoomIn, zoomOut, zoomPercent } from '../src/zoom.ts';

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
    expect(fitZoom([A4], 200)).toBe(0.5);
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
    expect(zoomPercent(zoomIn(0.5))).toBe(50);
    expect(zoomOut(0.5)).toBe(0.5);
  });
});

describe('zoomPercent', () => {
  it('shows the real size as 100', () => {
    expect(zoomPercent(ACTUAL_SIZE)).toBe(100);
  });
});
