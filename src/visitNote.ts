// What the site says to its counter, and how the counter's answer is read.
// Kept apart from the sending, which is in visits.ts, so it can be checked
// without a browser.

/** The site's counter at GoatCounter. */
export const COUNTER_URL = 'https://pratiyank.goatcounter.com';

/** The pages whose visits are counted, by the name the counter knows them by. */
export type CountedPage = '/' | '/editor/';

/** What is told to the counter about one visit. */
export interface Visit {
  page: CountedPage;
  /** The address of the page the visitor came from, or '' when the browser does not say. */
  referrer: string;
  /** What follows the page in the address, with its `?`. A shared link says there which post it was in. */
  search: string;
  /** The width of the screen in CSS pixels. It tells a phone from a computer. */
  screenWidth: number;
}

/** The address that counts one visit. */
export function visitAddress(visit: Visit): string {
  const note = new URLSearchParams({ p: visit.page });
  if (visit.referrer) note.set('r', visit.referrer);
  if (visit.search) note.set('q', visit.search);
  if (visit.screenWidth > 0) note.set('s', String(Math.round(visit.screenWidth)));
  return `${COUNTER_URL}/count?${note}`;
}

/** Whether the site is being run on the computer of someone working on it. */
export function isOwnMachine(hostname: string): boolean {
  return /(^|\.)localhost$|^127\.|^10\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\.|^0\.0\.0\.0$|^\[::1\]$/.test(hostname);
}

/**
 * The number in the counter's answer, or null when there is none. The counter
 * writes it for reading, as `1,234` or `1 234`, so only the digits are kept.
 */
export function readCount(answer: string): number | null {
  let count: unknown;
  try {
    count = (JSON.parse(answer) as { count?: unknown } | null)?.count;
  } catch {
    return null;
  }
  if (typeof count !== 'string') return null;
  const digits = count.replace(/\D/g, '');
  return digits ? Number(digits) : null;
}
