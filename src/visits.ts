// Counting visits, so we can see whether anyone comes.
//
// Each time a page is opened, the site sends one short note to GoatCounter, an
// open source counter: which page it was, which page the visitor came from, and
// how wide the screen is. The site sets no cookie and keeps nothing in the
// browser. GoatCounter keeps no address and no name, so a visit is a number and
// nothing more. The PDF being edited has no part in this.
//
// No code of GoatCounter's runs on the site. The note is sent from here, so that
// what is sent can be read in the code of the site.

import { COUNTER_URL, isOwnMachine, readCount, visitAddress, type CountedPage } from './visitNote.ts';

/**
 * Counts this opening of a page. A copy of the site run while working on it is
 * not counted, and neither is a browser driven by a program. A page opened in a
 * tab that is never looked at is not counted either.
 */
export function countVisit(page: CountedPage): void {
  if (isOwnMachine(location.hostname) || navigator.webdriver) return;
  const send = () => {
    const address = visitAddress({
      page,
      referrer: document.referrer,
      search: location.search,
      screenWidth: window.screen.width,
    });
    // The picture is for a browser that will not send the short note.
    if (!navigator.sendBeacon?.(address)) new Image().src = address;
  };
  if (document.visibilityState === 'visible') {
    send();
    return;
  }
  const whenSeen = () => {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', whenSeen);
    send();
  };
  document.addEventListener('visibilitychange', whenSeen);
}

/**
 * How many times a page has been opened so far, or null when the counter does
 * not say. It says nothing until the page has been counted once, and a browser
 * that blocks counters never hears from it. The number can be a few hours old.
 */
export async function visitCount(page: CountedPage): Promise<number | null> {
  try {
    const answer = await fetch(`${COUNTER_URL}/counter/${encodeURIComponent(page)}.json`);
    return answer.ok ? readCount(await answer.text()) : null;
  } catch {
    return null;
  }
}
