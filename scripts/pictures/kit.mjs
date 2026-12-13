// What the picture scripts share: a browser, a pointer that can be seen, and a recorder.
//
// The browser driver is not one of the project's packages, because nothing else needs it.
// Get it once with `npm install --no-save playwright-core`. Chrome and ffmpeg must be installed.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

/** The top folder of the project. */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Where the site is running. Start it with `npm run dev` and pass its address if it is not this one. */
export const SITE = (process.env.SITE ?? 'http://localhost:5173').replace(/\/$/, '');

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Opens a page of the given size. `scale` is how many pixels of picture each pixel of page gets. */
export async function openBrowser({ width, height, scale = 1 }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  const page = await context.newPage();
  return { browser, page };
}

/** The box of an element on screen, with its middle. */
export async function boxOf(locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Nothing on the page for ${locator}`);
  return { ...box, cx: box.x + box.width / 2, cy: box.y + box.height / 2 };
}

/** The line of text on the page that reads `text`. */
export const line = (page, text) => page.getByRole('button', { name: `Edit text: ${text}`, exact: true });

// A browser run by a script draws no pointer, so one is drawn for it. It follows the real
// pointer events, and shrinks a little while the button is held.
const POINTER = `
  (() => {
    const show = () => {
      const pointer = document.createElement('div');
      pointer.style.cssText =
        'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:22px;height:22px;' +
        'transform:translate(-100px,-100px);transition:scale 80ms ease-out;transform-origin:0 0;';
      pointer.innerHTML =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22" width="22" height="22">' +
        '<path d="M3 2v15.5l4.2-3.6 2.7 6.1 2.6-1.1-2.7-6h5.6z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      document.documentElement.append(pointer);
      const follow = (event) => { pointer.style.transform = 'translate(' + (event.clientX - 3) + 'px,' + (event.clientY - 2) + 'px)'; };
      addEventListener('pointermove', follow, true);
      addEventListener('pointerdown', (event) => { follow(event); pointer.style.scale = '0.82'; }, true);
      addEventListener('pointerup', () => { pointer.style.scale = '1'; }, true);
    };
    if (document.documentElement) show(); else addEventListener('DOMContentLoaded', show);
  })();
`;

/**
 * A hand on the mouse: it moves at a human pace instead of jumping, so a recording can be followed.
 * Every move is timed by the clock, so it lasts as long as asked however busy the browser is.
 * For a still picture the pointer is left out with `shown: false`.
 */
export async function hand(page, { start = { x: 600, y: 420 }, shown = true } = {}) {
  if (shown) await page.addInitScript(POINTER);
  let at = { ...start };
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

  /** Follows `where(share)` for `ms`, where share runs from 0 to 1. */
  const follow = async (where, ms) => {
    const began = performance.now();
    for (;;) {
      const share = Math.min(1, (performance.now() - began) / ms);
      at = where(share);
      await page.mouse.move(at.x, at.y);
      if (share >= 1) return;
      await sleep(8);
    }
  };

  const to = (x, y, ms) => {
    const from = { ...at };
    const far = Math.hypot(x - from.x, y - from.y);
    return follow(
      (share) => ({ x: from.x + (x - from.x) * ease(share), y: from.y + (y - from.y) * ease(share) }),
      ms ?? 220 + far * 0.75,
    );
  };

  return {
    /** Puts the pointer where it starts, so it is on the page from the first frame. */
    rest: () => page.mouse.move(at.x, at.y),
    to,
    async click(locator, pause = 220) {
      if (locator) {
        const box = await boxOf(locator);
        await to(box.cx, box.cy);
      }
      await sleep(pause);
      await page.mouse.down();
      await sleep(70);
      await page.mouse.up();
    },
    /** Presses, goes through each point at an even pace, and lets go. `pace` is pixels a second. */
    async drag(points, { pace = 420, hold = 120 } = {}) {
      await to(points[0][0], points[0][1]);
      await sleep(180);
      await page.mouse.down();
      await sleep(hold);
      // How far along the way each point is, so the pace is the same on short and long stretches.
      const along = [0];
      for (let i = 1; i < points.length; i++) {
        along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
      }
      const whole = along[along.length - 1];
      await follow(
        (share) => {
          const far = whole * share;
          let i = 1;
          while (i < points.length - 1 && along[i] < far) i++;
          const part = along[i] === along[i - 1] ? 1 : (far - along[i - 1]) / (along[i] - along[i - 1]);
          return {
            x: points[i - 1][0] + (points[i][0] - points[i - 1][0]) * part,
            y: points[i - 1][1] + (points[i][1] - points[i - 1][1]) * part,
          };
        },
        (whole / pace) * 1000,
      );
      await sleep(hold);
      await page.mouse.up();
    },
  };
}

/**
 * Records what the page shows. Chrome hands over a picture each time the page changes, with the
 * time it was taken, so a still moment costs one frame however long it lasts.
 */
export async function record(page) {
  const folder = mkdtempSync(join(tmpdir(), 'editpdf-frames-'));
  const frames = [];
  const cast = await page.context().newCDPSession(page);
  cast.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(folder, `${String(frames.length).padStart(5, '0')}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, at: metadata.timestamp });
    void cast.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cast.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });

  return {
    /**
     * Stops, and writes the recording as a GIF. `still` is how long the last frame is held, in seconds.
     */
    async saveGif(path, { width, rate = 12, still = 2.5 }) {
      await cast.send('Page.stopScreencast');
      const list = frames
        .map((frame, i) => {
          // ffmpeg takes no notice of how long the last frame of a list lasts. It is held further down.
          const lasts = i + 1 < frames.length ? Math.max(frames[i + 1].at - frame.at, 0.001) : 0.04;
          return `file '${frame.file}'\nduration ${lasts.toFixed(4)}`;
        })
        .join('\n');
      const listFile = join(folder, 'frames.txt');
      writeFileSync(listFile, list);
      mkdirSync(dirname(path), { recursive: true });
      // One palette for the whole recording, and only the part of each frame that changed is stored.
      const look =
        `fps=${rate},tpad=stop_mode=clone:stop_duration=${still},scale=${width}:-1:flags=lanczos,split[a][b];` +
        '[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-vf', look, path]);
      const seconds = frames[frames.length - 1].at - frames[0].at + still;
      rmSync(folder, { recursive: true, force: true });
      return { frames: frames.length, seconds };
    },
  };
}
