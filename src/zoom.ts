import type { PageSize } from './pdf/protocol.ts';

// Zoom is measured in CSS pixels per PDF point. A point is 1/72 of an inch and a
// CSS pixel 1/96 of an inch, so at this zoom a page is shown at its real size.
const ACTUAL_SIZE = 96 / 72;

/** The zoom levels the buttons move between, as shares of the real size. */
const STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((share) => share * ACTUAL_SIZE);

// A page fitted to the window is never shown smaller or larger than this.
const MIN_FIT = 0.5;
const MAX_FIT = 1.5;
/** Space kept clear on each side of a fitted page, in CSS pixels. */
const PAGE_MARGIN = 32;

// Two zoom levels closer than this are the same level.
const TOLERANCE = 0.001;

/** The zoom at which the widest page fits the window, within sensible limits. */
export function fitZoom(pages: PageSize[], windowWidth: number): number {
  const widest = Math.max(...pages.map((page) => page.width));
  const available = windowWidth - PAGE_MARGIN * 2;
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
