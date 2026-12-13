import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countChangedPixels } from '../src/pdf/compare.ts';
import { addMark, openDocument, saveDocument } from '../src/pdf/engine.ts';
import { ITEM_MARKS } from '../src/pdf/item.ts';
import type { PageSnapshot } from '../src/pdf/protocol.ts';
import { DocumentSession, StalePageError } from '../src/pdf/session.ts';
import { findRun, loadEngine, loadFont, openSample, readTextIndependently, runsOf, SAMPLES } from './helpers.ts';

type Rect = { x: number; y: number; width: number; height: number };

const WHITE = [255, 255, 255];
const YELLOW = '#fde047';
const YELLOW_RGB = [253, 224, 71];
const RED = '#dc2626';
const RED_RGB = [220, 38, 38];

function sampleBytes(path: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`../${path}`, import.meta.url)));
}

async function reopen(session: DocumentSession): Promise<DocumentSession> {
  return DocumentSession.open(await loadEngine(), session.save().slice(), loadFont);
}

/** The colour of a page at a point, in PDF points from its top-left corner. The page is shown at one pixel a point. */
function colourAt(shot: PageSnapshot, x: number, y: number): number[] {
  const pixels = new Uint8ClampedArray(shot.pixels);
  const offset = (Math.round(y) * shot.pixelWidth + Math.round(x)) * 4;
  return [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
}

/** The colour at a spot inside a box, given as shares of its width and height from its top-left corner. */
const within = (shot: PageSnapshot, box: Rect, across: number, down: number) =>
  colourAt(shot, box.x + box.width * across, box.y + box.height * down);

/** How many pixels inside a box are darker than a middling grey. */
function darkPixels(shot: PageSnapshot, box: Rect): number {
  const pixels = new Uint8ClampedArray(shot.pixels);
  let count = 0;
  for (let y = Math.ceil(box.y); y < Math.floor(box.y + box.height); y++) {
    for (let x = Math.ceil(box.x); x < Math.floor(box.x + box.width); x++) {
      const offset = (y * shot.pixelWidth + x) * 4;
      if (pixels[offset] + pixels[offset + 1] + pixels[offset + 2] < 384) count++;
    }
  }
  return count;
}

/**
 * How many pixels inside a box are not what a highlighter of this colour
 * makes of the page as it was: each of red, green and blue as strong as it
 * was, times its share in the highlighter's colour.
 */
function notHighlighted(before: PageSnapshot, after: PageSnapshot, box: Rect, colour: number[]): number {
  const was = new Uint8ClampedArray(before.pixels);
  const is = new Uint8ClampedArray(after.pixels);
  let count = 0;
  for (let y = Math.ceil(box.y); y < Math.floor(box.y + box.height); y++) {
    for (let x = Math.ceil(box.x); x < Math.floor(box.x + box.width); x++) {
      const offset = (y * before.pixelWidth + x) * 4;
      const off = colour.some((share, channel) => Math.abs((was[offset + channel] * share) / 255 - is[offset + channel]) > 3);
      if (off) count++;
    }
  }
  return count;
}

/** How many pixels differ between two pictures of a page, outside the boxes given. */
function differenceOutside(a: PageSnapshot, b: PageSnapshot, boxes: Rect[]): number {
  return countChangedPixels(
    new Uint8ClampedArray(a.pixels),
    new Uint8ClampedArray(b.pixels),
    a.pixelWidth,
    a.pixelHeight,
    boxes.map((box) => ({
      left: Math.floor(box.x) - 1,
      top: Math.floor(box.y) - 1,
      right: Math.ceil(box.x + box.width) + 1,
      bottom: Math.ceil(box.y + box.height) + 1,
    })),
  );
}

function expectRect(item: Rect, rect: Rect): void {
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(item[key]).toBeCloseTo(rect[key], 2);
}

/** The box of a line of the page, with a little room around it. */
function boxAround(session: DocumentSession, text: string): Rect {
  const { run } = findRun(session, text);
  return { x: run.x - 3, y: run.y - 2, width: run.width + 6, height: run.height + 4 };
}

describe('whiteout', () => {
  it('covers what is under it, and nothing else', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = invoice.snapshot(0, 1, 1);
    const box = boxAround(invoice, 'Logo refresh');
    expect(darkPixels(before, box)).toBeGreaterThan(20);

    await invoice.addShape(0, 'whiteout', '#ffffff', box);

    const after = invoice.snapshot(0, 1, 1);
    expect(darkPixels(after, box)).toBe(0);
    expect(within(after, box, 0.5, 0.5)).toEqual(WHITE);
    expect(differenceOutside(before, after, [box])).toBe(0);
    expect(after.items).toHaveLength(1);
    expect(after.items[0].kind).toBe('whiteout');
    expectRect(after.items[0], box);
    expect(invoice.history.canUndo).toBe(true);
    invoice.close();
  });

  it('hides the text and does not delete it: the words are still in the file', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addShape(0, 'whiteout', '#ffffff', boxAround(invoice, 'Logo refresh'));

    // Said in the README and in the editor, because it matters to anyone covering something private.
    expect(runsOf(invoice).runs.map((run) => run.text)).toContain('Logo refresh');
    expect(await readTextIndependently(invoice.save())).toContain('Logo refresh');
    invoice.close();
  });

  it('takes the colour it is given, and is known again after a save', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const box = { x: 100, y: 420, width: 90, height: 14 };
    await invoice.addShape(0, 'whiteout', '#143f5c', box);

    const again = await reopen(invoice);
    const shot = again.snapshot(0, 2, 1);
    expect(shot.items).toHaveLength(1);
    expect(shot.items[0].kind).toBe('whiteout');
    // Positions come back in CSS pixels, so at twice the size every number doubles.
    expectRect(shot.items[0], { x: 200, y: 840, width: 180, height: 28 });
    expect(colourAt(shot, 290, 854)).toEqual([0x14, 0x3f, 0x5c]);
    again.close();
    invoice.close();
  });

  it('may be a thin strip, to cover a rule', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addShape(0, 'whiteout', '#ffffff', { x: 100, y: 420, width: 200, height: 2 });
    expect(invoice.snapshot(0, 1, 1).items).toHaveLength(1);
    invoice.close();
  });
});

describe('highlight', () => {
  it('colours the paper and leaves the ink on it dark', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = invoice.snapshot(0, 1, 1);
    const box = boxAround(invoice, 'Logo refresh');
    expect(darkPixels(before, box)).toBeGreaterThan(20);
    // The top-left corner of the box is bare paper.
    expect(within(before, box, 0.01, 0.1)).toEqual(WHITE);

    await invoice.addShape(0, 'highlight', YELLOW, box);

    const check = (shot: PageSnapshot) => {
      expect(within(shot, box, 0.01, 0.1)).toEqual(YELLOW_RGB);
      // Black ink stays black and white paper turns yellow, with every shade between in step.
      expect(notHighlighted(before, shot, box, YELLOW_RGB)).toBe(0);
      expect(darkPixels(shot, box)).toBeGreaterThan(20);
      expect(differenceOutside(before, shot, [box])).toBe(0);
      expect(shot.items.map((item) => item.kind)).toEqual(['highlight']);
    };
    check(invoice.snapshot(0, 1, 1));
    const again = await reopen(invoice);
    check(again.snapshot(0, 1, 1));
    expect(runsOf(again).runs.map((run) => run.text)).toContain('Logo refresh');
    again.close();
    invoice.close();
  });
});

describe('ticks and crosses', () => {
  it('draws a tick inside its box', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = invoice.snapshot(0, 1, 1);
    const box = { x: 100, y: 420, width: 40, height: 40 };
    await invoice.addShape(0, 'tick', RED, box);

    const check = (shot: PageSnapshot) => {
      // The elbow of the tick, low on the left, and the middle of its long arm.
      expect(within(shot, box, 0.38, 0.84)).toEqual(RED_RGB);
      expect(within(shot, box, 0.64, 0.5)).toEqual(RED_RGB);
      // The corners it does not reach.
      expect(within(shot, box, 0.1, 0.1)).toEqual(WHITE);
      expect(within(shot, box, 0.9, 0.9)).toEqual(WHITE);
      expect(differenceOutside(before, shot, [box])).toBe(0);
      expect(shot.items.map((item) => item.kind)).toEqual(['tick']);
      expectRect(shot.items[0], box);
    };
    check(invoice.snapshot(0, 1, 1));
    const again = await reopen(invoice);
    check(again.snapshot(0, 1, 1));
    again.close();
    invoice.close();
  });

  it('draws a cross inside its box', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = invoice.snapshot(0, 1, 1);
    const box = { x: 300, y: 420, width: 40, height: 40 };
    await invoice.addShape(0, 'cross', '#000000', box);

    const shot = (await reopen(invoice)).snapshot(0, 1, 1);
    expect(within(shot, box, 0.5, 0.5)).toEqual([0, 0, 0]);
    expect(within(shot, box, 0.25, 0.25)).toEqual([0, 0, 0]);
    expect(within(shot, box, 0.75, 0.25)).toEqual([0, 0, 0]);
    expect(within(shot, box, 0.5, 0.12)).toEqual(WHITE);
    expect(within(shot, box, 0.12, 0.5)).toEqual(WHITE);
    expect(differenceOutside(before, shot, [box])).toBe(0);
    expect(shot.items.map((item) => item.kind)).toEqual(['cross']);
    invoice.close();
  });

  it('keeps its pen in proportion when it is made larger', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const small = { x: 100, y: 420, width: 20, height: 20 };
    await invoice.addShape(0, 'cross', '#000000', small);
    const large = { x: 100, y: 420, width: 120, height: 120 };
    await invoice.moveItem(0, 0, invoice.snapshot(0, 1, 1).revision, large);

    const shot = invoice.snapshot(0, 1, 1);
    // The pen is 13 parts in 100 of the box across, so about 15 points here: black 5 points from the middle of a line.
    expect(colourAt(shot, 160 + 5, 480)).toEqual([0, 0, 0]);
    expect(colourAt(shot, 160 + 14, 480)).toEqual(WHITE);
    invoice.close();
  });

  it('stays upright on a page that is stored sideways', async () => {
    const engine = await loadEngine();
    for (const quarterTurns of [1, 2, 3]) {
      const source = openDocument(engine, sampleBytes(SAMPLES.invoice));
      const page = engine.FPDF_LoadPage(source.doc, 0);
      engine.FPDFPage_SetRotation(page, quarterTurns);
      engine.FPDF_ClosePage(page);
      const turned = saveDocument(engine, source.doc);
      source.close();

      const session = DocumentSession.open(engine, turned, loadFont);
      const check = (shot: PageSnapshot, box: Rect) => {
        expectRect(shot.items[0], box);
        // A tick is not the same any way up: its elbow is low on the left as the reader sees it.
        expect(within(shot, box, 0.38, 0.84)).toEqual(RED_RGB);
        expect(within(shot, box, 0.62, 0.16)).not.toEqual(RED_RGB);
        expect(within(shot, box, 0.16, 0.38)).not.toEqual(RED_RGB);
      };

      const placed = { x: 60, y: 300, width: 40, height: 40 };
      await session.addShape(0, 'tick', RED, placed);
      check(session.snapshot(0, 1, 1), placed);

      const moved = { x: 200, y: 120, width: 60, height: 60 };
      await session.moveItem(0, 0, session.snapshot(0, 1, 1).revision, moved);
      const reread = await reopen(session);
      check(reread.snapshot(0, 1, 1), moved);
      reread.close();
      session.close();
    }
  });
});

describe('shapes among the other things on a page', () => {
  it('lists images and shapes together, in the order they are drawn', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addShape(0, 'highlight', YELLOW, { x: 100, y: 420, width: 100, height: 16 });
    const rgba = new Uint8Array(4 * 4 * 4).fill(255);
    await invoice.addImage(0, { kind: 'pixels', rgba, width: 4, height: 4 }, { x: 100, y: 460, width: 40, height: 40 });
    await invoice.addShape(0, 'tick', RED, { x: 100, y: 520, width: 16, height: 16 });
    await invoice.addText(0, { x: 120, y: 600 }, 'After', {
      fontId: 'roboto',
      bold: false,
      italic: false,
      size: 12,
      color: '#000000',
    });

    const shot = (await reopen(invoice)).snapshot(0, 1, 1);
    expect(shot.items.map((item) => item.kind)).toEqual(['highlight', 'image', 'tick']);
    expect(shot.items.map((item) => item.id)).toEqual([0, 1, 2]);
    const orders = shot.items.map((item) => item.order);
    expect([...orders].sort((a, b) => a - b)).toEqual(orders);
    // Everything the page came with is under them, and the text added afterwards is over them.
    const after = shot.runs.find((run) => run.text === 'After');
    expect(after!.order).toBeGreaterThan(orders[2]);
    for (const run of shot.runs) {
      if (run !== after) expect(run.order).toBeLessThan(orders[0]);
    }
    invoice.close();
  });

  it('moves a patch, stretches it to any proportions, removes it, and undoes each step', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const blank = invoice.snapshot(0, 1, 1);
    const first = { x: 100, y: 420, width: 80, height: 20 };
    await invoice.addShape(0, 'whiteout', '#143f5c', first);
    await invoice.addShape(0, 'cross', RED, { x: 400, y: 600, width: 20, height: 20 });

    const stretched = { x: 60, y: 500, width: 300, height: 8 };
    await invoice.moveItem(0, 0, invoice.snapshot(0, 1, 1).revision, stretched);
    const moved = invoice.snapshot(0, 1, 1);
    expectRect(moved.items[0], stretched);
    expect(moved.items[1].kind).toBe('cross');
    expect(colourAt(moved, 140, 430)).toEqual(WHITE);
    expect(colourAt(moved, 200, 504)).toEqual([0x14, 0x3f, 0x5c]);

    await invoice.removeItem(0, 0, moved.revision);
    const removed = invoice.snapshot(0, 1, 1);
    expect(removed.items.map((item) => item.kind)).toEqual(['cross']);
    expect(colourAt(removed, 200, 504)).toEqual(WHITE);

    expect(invoice.undo()).toBe(0);
    expectRect(invoice.snapshot(0, 1, 1).items[0], stretched);
    expect(invoice.undo()).toBe(0);
    expectRect(invoice.snapshot(0, 1, 1).items[0], first);
    invoice.undo();
    invoice.undo();
    const undone = invoice.snapshot(0, 1, 1);
    expect(undone.items).toEqual([]);
    expect(differenceOutside(blank, undone, [])).toBe(0);
    expect(invoice.history.canUndo).toBe(false);
    invoice.close();
  });

  it('turns away a shape with no proper colour or place, and changes nothing', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = invoice.save();
    const box = { x: 100, y: 420, width: 40, height: 40 };

    await expect(invoice.addShape(0, 'tick', 'red', box)).rejects.toThrow(/not a colour/);
    await expect(invoice.addShape(0, 'highlight', YELLOW, { ...box, x: 590 })).rejects.toThrow(/stay on its page/);
    await expect(invoice.addShape(0, 'whiteout', '#ffffff', { ...box, height: 1 })).rejects.toThrow(/smaller/);
    await expect(invoice.addShape(0, 'tick', RED, { ...box, width: 3, height: 3 })).rejects.toThrow(/smaller/);
    await expect(invoice.addShape(0, 'cross', RED, { ...box, width: Number.NaN })).rejects.toThrow(/place/);

    expect(invoice.snapshot(0, 1, 1).items).toEqual([]);
    expect(invoice.history.canUndo).toBe(false);
    expect(Buffer.from(invoice.save()).equals(Buffer.from(original))).toBe(true);
    invoice.close();
  });

  it('turns away a change to a shape from an older version of the page', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const box = { x: 100, y: 420, width: 40, height: 40 };
    await invoice.addShape(0, 'tick', RED, box);
    const { revision } = invoice.snapshot(0, 1, 1);

    await expect(invoice.moveItem(0, 0, revision - 1, box)).rejects.toBeInstanceOf(StalePageError);
    await expect(invoice.removeItem(0, 1, revision)).rejects.toBeInstanceOf(StalePageError);
    expect(invoice.snapshot(0, 1, 1).items).toHaveLength(1);
    invoice.close();
  });

  it('leaves alone a shape that carries the label but was not drawn the way the editor draws', async () => {
    const engine = await loadEngine();
    const source = openDocument(engine, sampleBytes(SAMPLES.invoice));
    const page = engine.FPDF_LoadPage(source.doc, 0);
    // A rectangle whose place is in its own points, as other software might save it.
    const stray = engine.FPDFPageObj_CreateNewRect(100, 300, 80, 20);
    engine.FPDFPageObj_SetFillColor(stray, 255, 0, 0, 255);
    engine.FPDFPath_SetDrawMode(stray, 1, false);
    addMark(engine, stray, ITEM_MARKS.whiteout);
    engine.FPDFPage_InsertObject(page, stray);
    engine.FPDFPage_GenerateContent(page);
    engine.FPDF_ClosePage(page);
    const bytes = saveDocument(engine, source.doc);
    source.close();

    const session = DocumentSession.open(engine, bytes, loadFont);
    expect(session.snapshot(0, 1, 1).items).toEqual([]);
    session.close();
  });
});
