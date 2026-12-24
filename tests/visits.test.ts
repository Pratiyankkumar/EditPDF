import { describe, expect, it } from 'vitest';
import { COUNTER_URL, isOwnMachine, readCount, visitAddress } from '../src/visitNote.ts';

describe('visitAddress', () => {
  it('tells the counter the page, where the visitor came from, the link and the screen', () => {
    const address = new URL(
      visitAddress({
        page: '/',
        referrer: 'https://www.producthunt.com/',
        search: '?utm_source=instagram',
        screenWidth: 390,
      }),
    );
    expect(address.origin + address.pathname).toBe(`${COUNTER_URL}/count`);
    expect(Object.fromEntries(address.searchParams)).toEqual({
      p: '/',
      r: 'https://www.producthunt.com/',
      q: '?utm_source=instagram',
      s: '390',
    });
  });

  it('leaves out what the browser did not say', () => {
    const address = new URL(visitAddress({ page: '/editor/', referrer: '', search: '', screenWidth: 0 }));
    expect(Object.fromEntries(address.searchParams)).toEqual({ p: '/editor/' });
  });
});

describe('isOwnMachine', () => {
  it('knows a copy of the site run while working on it', () => {
    for (const hostname of ['localhost', 'editpdf.localhost', '127.0.0.1', '192.168.1.20', '10.0.0.5', '172.20.1.1']) {
      expect(isOwnMachine(hostname)).toBe(true);
    }
  });

  it('knows the site itself', () => {
    for (const hostname of ['editpdf.website', 'pratiyankkumar.github.io', '172.217.0.1', '11.0.0.1']) {
      expect(isOwnMachine(hostname)).toBe(false);
    }
  });
});

describe('readCount', () => {
  it('reads the number however its thousands are set apart', () => {
    expect(readCount('{"count_unique":"393,854", "count":"393,854"}')).toBe(393854);
    expect(readCount('{"count":"1 102 958"}')).toBe(1102958);
    expect(readCount('{"count":"7"}')).toBe(7);
    expect(readCount('{"count":"0"}')).toBe(0);
  });

  it('gives nothing when the answer holds no number', () => {
    expect(readCount('')).toBeNull();
    expect(readCount('<html>Not found</html>')).toBeNull();
    expect(readCount('null')).toBeNull();
    expect(readCount('{"count":""}')).toBeNull();
    expect(readCount('{"count":12}')).toBeNull();
    expect(readCount('{}')).toBeNull();
  });
});
