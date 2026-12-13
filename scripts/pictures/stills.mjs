// Makes the two still pictures of the editor:
//
//   src/landing/editor-screenshot.webp   the screenshot on the landing page
//   public/share.png                     the picture shown when a link to the site is shared
//
//   npm run dev                                   (in another window)
//   node scripts/pictures/stills.mjs
//
// Both show the sample invoice part way through being edited: a sentence highlighted, the total
// ringed, a signature, and the date being retyped. `cwebp` must be installed.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boxOf, hand, openBrowser, ROOT, SITE, sleep } from './kit.mjs';
import { story } from './story.mjs';

// The landing page shows the screenshot up to 1040 pixels wide. Twice that many are kept, for sharp screens.
const WIDTH = 1200;
const HEIGHT = 750;
// What link previews ask for.
const CARD = { width: 1200, height: 630 };
// A window tall enough for the sheet to run off the bottom of the card.
const TALL = 1000;

const scratch = mkdtempSync(join(tmpdir(), 'editpdf-stills-'));
const { browser, page } = await openBrowser({ width: WIDTH, height: HEIGHT, scale: 2 });
const mouse = await hand(page, { shown: false });
const steps = story(page, mouse);

await steps.start();
await steps.openSample();
// A little smaller than the editor's own choice, so that the signature under the last line is in the picture.
const zoom = page.getByRole('button', { name: /^Zoom \d+%/ });
while (!(await zoom.getAttribute('aria-label')).startsWith('Zoom 100%')) {
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await steps.settle(500);
}
await steps.find();
await steps.highlight();
await steps.arrow();
await steps.ring();
await steps.sign('Maya Patel');
await steps.letGo();
await steps.retypeDate({ keep: false });
await mouse.to(WIDTH - 60, HEIGHT - 60);
await sleep(600);

const whole = join(scratch, 'editor.png');
await page.screenshot({ path: whole });
execFileSync('cwebp', ['-quiet', '-q', '82', whole, '-o', join(ROOT, 'src', 'landing', 'editor-screenshot.webp')]);

// The share picture shows the sheet of paper itself, and more of it than the window above does.
await page.setViewportSize({ width: WIDTH, height: TALL });
await sleep(400);
const sheet = await boxOf(page.locator('.page').first());
const detail = await page.screenshot({
  clip: { x: sheet.x, y: sheet.y, width: sheet.width, height: TALL - sheet.y },
});
await page.close();

// The card is drawn on the landing page, which brings the site's own font and colours with it.
const context = await browser.newContext({ viewport: CARD, deviceScaleFactor: 1 });
const card = await context.newPage();
await card.goto(`${SITE}/`);
await card.evaluate(async (picture) => {
  document.body.innerHTML = `
    <style>
      body { margin: 0; overflow: hidden; background: #fff; }
      .card { position: relative; width: 1200px; height: 630px; overflow: hidden; background: #fff; font-family: var(--font-sans); }
      .card-words { position: absolute; left: 72px; top: 0; bottom: 0; width: 440px; display: flex; flex-direction: column; justify-content: center; }
      .card-name { display: flex; align-items: center; gap: 12px; color: var(--ink); font-size: 30px; font-weight: 600; letter-spacing: -0.01em; }
      .card-title { margin: 44px 0 0; padding-bottom: 8px; background: linear-gradient(90deg, #000, #666); -webkit-background-clip: text; background-clip: text; color: transparent; font-size: 62px; font-weight: 700; line-height: 1.04; letter-spacing: -0.035em; }
      .card-lead { margin: 22px 0 0; color: var(--ink-muted); font-size: 27px; line-height: 1.3; letter-spacing: -0.01em; }
      .card-sheet { position: absolute; left: 556px; top: 60px; width: 584px; padding: 10px 10px 0; border: 1px solid var(--line); border-radius: 20px 20px 0 0; background: var(--surface); }
      .card-sheet img { display: block; width: 100%; border: 1px solid var(--line); border-radius: 10px 10px 0 0; }
    </style>
    <div class="card">
      <div class="card-words">
        <div class="card-name">
          <svg viewBox="0 0 32 32" width="44" height="44">
            <rect x="5" y="2" width="22" height="28" rx="3" fill="#1f5fd1" />
            <rect x="10" y="9" width="12" height="2.5" rx="1.25" fill="#fff" />
            <rect x="10" y="15" width="12" height="2.5" rx="1.25" fill="#fff" />
            <rect x="10" y="21" width="7" height="2.5" rx="1.25" fill="#fff" />
          </svg>
          EditPDF
        </div>
        <h1 class="card-title">Edit the text in a PDF without uploading it</h1>
        <p class="card-lead">Free and open source.<br />It runs in your browser.</p>
      </div>
      <div class="card-sheet"><img src="data:image/png;base64,${picture}" /></div>
    </div>`;
  await document.fonts.ready;
  await document.querySelector('.card-sheet img').decode();
}, detail.toString('base64'));
await card.screenshot({ path: join(ROOT, 'public', 'share.png') });

await browser.close();
rmSync(scratch, { recursive: true, force: true });
console.log('src/landing/editor-screenshot.webp and public/share.png are made');
