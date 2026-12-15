import type { PageSize } from './pdf/protocol.ts';

// Zoom is measured in CSS pixels per PDF point. A point is 1/72 of an inch and a
// CSS pixel 1/96 of an inch, so at this zoom a page is shown at its real size.
const ACTUAL_SIZE = 96 / 72;

/** The zoom levels the buttons move between, as shares of the real size. */
const STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((share) => share * ACTUAL_SIZE);

// A page fitted to the window is never shown smaller or larger than this. The smallest still fits the narrowest phone.
const MIN_FIT = 0.4;
const MAX_FIT = 1.5;
/** Space kept clear on each side of a fitted page, in CSS pixels. */
const PAGE_MARGIN = 32;
/** A window no wider than this is a phone held upright. Its pages are given less room at their sides, as in `App.css`. */
const NARROW_WINDOW = 600;
const NARROW_PAGE_MARGIN = 16;

// Two zoom levels closer than this are the same level.
const TOLERANCE = 0.001;

/** The zoom at which the widest page fits the window, within sensible limits. */
export function fitZoom(pages: PageSize[], windowWidth: number): number {
  const widest = Math.max(...pages.map((page) => page.width));
  const available = windowWidth - (windowWidth <= NARROW_WINDOW ? NARROW_PAGE_MARGIN : PAGE_MARGIN) * 2;
  return Math.min(MAX_FIT, Math.max(MIN_FIT, available / widest));
}

/** The next larger zoom level, or the same zoom when there is none. */
export function zoomIn(zoom: number): number {
  return STEPS.find((step) => step > zoom + TOLERANCE) ?? zoom;
}

/** The next smaller zoom level, or the same zoom when there is none. */
export function zoomOut(zoom: number): number {
  return STEPS.findLast((step) => step < zoom - TOLERANCE) ?? zoom;
}

/** The zoom as a percentage of the page's real size, for display. */
export function zoomPercent(zoom: number): number {
  return Math.round((zoom / ACTUAL_SIZE) * 100);
}

/**
 * How far two fingers can take the zoom: out to the smallest level, or to the
 * page fitted to the window where that is smaller still, and in to the largest level.
 */
export function zoomLimits(pages: PageSize[], windowWidth: number): { smallest: number; largest: number } {
  return { smallest: Math.min(STEPS[0], fitZoom(pages, windowWidth)), largest: STEPS[STEPS.length - 1] };
}

/**
 * The most pixels a page is drawn with on a phone or a tablet. Their screens
 * pack three pixels into one, and they have little memory for pictures, so a
 * page zoomed far in is drawn a little less finely than the screen could show.
 */
export const TOUCH_PAGE_PIXELS = 8_000_000;

/**
 * How many pixels a page is drawn with for each CSS pixel: as many as the
 * screen has, up to three, for as long as the largest page stays within
 * `mostPixels`. It is never fewer than one.
 */
export function pixelRatioFor(pages: PageSize[], zoom: number, screenRatio: number, mostPixels = Infinity): number {
  const sharpest = Math.min(3, Math.max(1, screenRatio || 1));
  const largest = Math.max(...pages.map((page) => page.width * page.height)) * zoom * zoom;
  return Math.max(1, Math.min(sharpest, Math.sqrt(mostPixels / largest)));
}
