// What is done to the sample invoice in the pictures, a step at a time. The recording plays the
// steps in the order a person would. The still picture uses the same steps to set its scene.

import { boxOf, line, SITE, sleep } from './kit.mjs';

/** The date the invoice is given. Its letters and digits are all in the invoice's own font. */
const NEW_DATE = '12 April 2026';

export function story(page, mouse) {
  const tool = (name) => page.locator('.toolbar').getByRole('button', { name, exact: true });
  /** Waits for the page to be redrawn after a change. */
  const settle = (ms = 750) => sleep(ms);
  /** Where the lines of text used below are. Read with `find()` while Edit text is the tool. */
  let at;
  /** Where the pen stopped after ringing the total. */
  let stray;

  return {
    settle,

    /** Shows the editor's first screen. */
    async start() {
      await page.goto(`${SITE}/editor/`);
      await page.getByRole('button', { name: 'Invoice' }).waitFor();
      await mouse.rest();
    },

    async openSample() {
      await mouse.click(page.getByRole('button', { name: 'Invoice' }));
      await page.locator('.run').first().waitFor();
      await settle(1100);
    },

    /** A drawing tool covers the lines of text, so their places are read before one is picked. */
    async find() {
      at = {
        due: await boxOf(page.getByRole('button', { name: /^Edit text: Payment due/ })),
        thanks: await boxOf(page.getByRole('button', { name: /^Edit text: Thank you for your business/ })),
        last: await boxOf(page.getByRole('button', { name: /^Edit text: interest at two percent/ })),
        total: await boxOf(line(page, '$5,410.00')),
      };
    },

    /** Retypes the date at the end of a line. With `keep` off, the line is left open, as it is while typing. */
    async retypeDate({ keep = true } = {}) {
      const due = await boxOf(line(page, 'Payment due 28 March 2026'));
      await mouse.to(due.x + due.width - 6, due.cy);
      await mouse.click();
      await page.getByRole('textbox', { name: 'Edit text' }).waitFor();
      await sleep(450);
      // The line opens with all of it chosen. The right arrow puts the caret at its end.
      await page.keyboard.press('ArrowRight');
      await sleep(300);
      for (let i = 0; i < '28 March 2026'.length; i++) {
        await page.keyboard.press('Backspace');
        await sleep(45);
      }
      await sleep(250);
      await page.keyboard.type(NEW_DATE, { delay: 85 });
      if (!keep) return;
      await sleep(450);
      await page.keyboard.press('Enter');
      await settle(1200);
      const told = await page.locator('.notice').textContent({ timeout: 200 }).catch(() => null);
      if (told) throw new Error(`The editor had something to say about the edit, which would be in the picture: ${told}`);
    },

    /** Drags the highlighter over the second sentence of the note. */
    async highlight() {
      await mouse.click(tool('Highlight'), 450);
      const { thanks } = at;
      await mouse.drag(
        [
          [thanks.x + thanks.width * 0.282, thanks.y - 1],
          [thanks.x + thanks.width * 0.752, thanks.y + thanks.height + 1],
        ],
        { pace: 330 },
      );
      await settle();
    },

    /** Draws an arrow, in red, pointing at the date. */
    async arrow() {
      await mouse.click(tool('Shapes'), 400);
      await mouse.click(page.getByRole('menuitemradio', { name: 'Arrow' }), 350);
      await mouse.click(tool('Red'), 300);
      const { due } = at;
      await mouse.drag(
        [
          [due.x - due.width * 0.62, due.cy + 1],
          [due.x - 14, due.cy + 1],
        ],
        { pace: 300 },
      );
      await settle();
    },

    /**
     * Rings the total by hand, with the pen. With `runsOn`, the pen goes a little too far at the end,
     * as a hand does, which leaves something for the eraser.
     */
    async ring({ runsOn = false } = {}) {
      await mouse.click(tool('Draw'), 400);
      const { total } = at;
      const wide = total.width * 0.72;
      const high = total.height * 1.2;
      const way = [];
      for (let step = 0; step <= 40; step++) {
        const turn = -0.62 * Math.PI - (step / 40) * 2.1 * Math.PI;
        way.push([total.cx + Math.cos(turn) * wide, total.cy + 1 + Math.sin(turn) * high]);
      }
      const [x, y] = way[way.length - 1];
      stray = { x, y, by: total.height / 16 };
      const on = (dx, dy) => [x + dx * stray.by, y + dy * stray.by];
      if (runsOn) way.push(on(-20, -11), on(-44, -19), on(-66, -20));
      // Slowly, so that the pen is given enough points to make a round ring.
      await mouse.drag(way, { pace: 150 });
      await settle();
    },

    /** Rubs out what the pen left past the ring. */
    async rubOut() {
      await mouse.click(tool('Eraser'), 400);
      const on = (dx, dy) => [stray.x + dx * stray.by, stray.y + dy * stray.by];
      await mouse.drag([on(-80, -30), on(-62, -20), on(-40, -18), on(-16, -9)], { pace: 110 });
      await settle();
    },

    /** Signs with a typed name, and puts the signature under the last line, at the right. */
    async sign(name) {
      await mouse.click(tool('Sign'), 400);
      await mouse.click(page.getByRole('button', { name: 'Type', exact: true }), 350);
      await sleep(300);
      await page.keyboard.type(name, { delay: 95 });
      await sleep(600);
      await mouse.click(page.getByRole('button', { name: 'Add to page' }), 350);
      const signature = page.locator('.item.is-selected');
      await signature.waitFor();
      await settle(650);
      const signed = await boxOf(signature);
      const { total, last } = at;
      await mouse.drag(
        [
          [signed.cx, signed.cy],
          [total.x + total.width - signed.width / 2 + 6, last.y + last.height + 18 + signed.height / 2],
        ],
        { pace: 520, hold: 200 },
      );
      await settle();
    },

    /** Lets go of whatever is chosen, by clicking the grey beside the page. */
    async letGo() {
      await mouse.to(40, 400);
      await mouse.click();
      await settle(300);
    },

    /** Downloads. The file goes to a folder of the browser's own, and is thrown away. */
    async download() {
      const download = page.waitForEvent('download');
      await mouse.click(page.getByRole('button', { name: 'Download PDF' }), 450);
      await (await download).cancel().catch(() => {});
      await settle(600);
    },
  };
}
