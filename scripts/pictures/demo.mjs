// Records the screen recording at the top of the README, docs/demo.gif.
//
//   npm run dev                                   (in another window)
//   node scripts/pictures/demo.mjs
//
// It uses the editor the way a person would, with the sample invoice: retypes a date, highlights
// a sentence, points at the date with an arrow, rings the total by hand and rubs out the stray
// end, signs, and downloads.

import { join } from 'node:path';
import { hand, openBrowser, record, ROOT, sleep } from './kit.mjs';
import { story } from './story.mjs';

const WIDTH = 1080;
const HEIGHT = 840;

const { browser, page } = await openBrowser({ width: WIDTH, height: HEIGHT });
const mouse = await hand(page, { start: { x: 700, y: 560 } });
const steps = story(page, mouse);

await steps.start();
await sleep(300);
const film = await record(page);
await sleep(800);

await steps.openSample();
await steps.retypeDate();
await steps.find();
await steps.highlight();
await steps.arrow();
await steps.ring({ runsOn: true });
await steps.rubOut();
await steps.sign('Maya Patel');
await steps.download();
await mouse.to(WIDTH - 200, 330, 700);
await sleep(300);

const result = await film.saveGif(join(ROOT, 'docs', 'demo.gif'), { width: WIDTH });
await browser.close();
console.log(`docs/demo.gif: ${result.seconds.toFixed(1)} seconds from ${result.frames} frames`);
