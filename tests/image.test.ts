import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countChangedPixels } from '../src/pdf/compare.ts';
import { openDocument, saveDocument } from '../src/pdf/engine.ts';
import { readJpegSize, UnreadableImageError, type ImageSource } from '../src/pdf/image.ts';
import type { PageSnapshot } from '../src/pdf/protocol.ts';
import { DocumentSession, PageDamageError, StalePageError } from '../src/pdf/session.ts';
import { loadEngine, loadFont, openSample, runsOf, SAMPLES } from './helpers.ts';

const PHOTO = new Uint8Array(readFileSync(new URL('./fixtures/photo.jpg', import.meta.url)));
/** A stretch from the middle of the photo's file, to look for inside a saved PDF. */
const PHOTO_DATA = Buffer.from(PHOTO.subarray(200, 264));

const jpeg = (): ImageSource => ({ kind: 'jpeg', bytes: PHOTO });

type Colour = [number, number, number, number];
const RED: Colour = [255, 0, 0, 255];
const GREEN: Colour = [0, 160, 0, 255];
const BLUE: Colour = [0, 0, 255, 255];
const BLACK: Colour = [0, 0, 0, 255];

/** A picture of one colour. */
function flat(width: number, height: number, colour: Colour): ImageSource {
  const rgba = new Uint8Array(width * height * 4);
  for (let offset = 0; offset < rgba.length; offset += 4) rgba.set(colour, offset);
  return { kind: 'pixels', rgba, width, height };
}

/** A picture in four blocks: red and green on top, blue and black below. */
function quarters(width: number, height: number): ImageSource {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const top = y < height / 2;
      const left = x < width / 2;
      rgba.set(top ? (left ? RED : GREEN) : left ? BLUE : BLACK, (y * width + x) * 4);
    }
  }
  return { kind: 'pixels', rgba, width, height };
}

function sampleBytes(path: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`../${path}`, import.meta.url)));
}

async function reopen(session: DocumentSession): Promise<DocumentSession> {
  return DocumentSession.open(await loadEngine(), session.save().slice(), loadFont);
}

/** The colour of a page at a point, in PDF points from its top-left corner. The page is shown at one pixel a point. */
function colourAt(shot: PageSnapshot, x: number, y: number): [number, number, number] {
  const pixels = new Uint8ClampedArray(shot.pixels);
  const offset = (Math.round(y) * shot.pixelWidth + Math.round(x)) * 4;
  return [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
}

/** How many pixels differ between two pictures of a page. */
function difference(a: PageSnapshot, b: PageSnapshot): number {
  return countChangedPixels(
    new Uint8ClampedArray(a.pixels),
    new Uint8ClampedArray(b.pixels),
    a.pixelWidth,
    a.pixelHeight,
    [],
  );
}

function expectRect(image: { x: number; y: number; width: number; height: number }, rect: object): void {
  for (const [key, value] of Object.entries(rect)) {
    expect(image[key as 'x' | 'y' | 'width' | 'height']).toBeCloseTo(value as number, 2);
  }
}

describe('adding a picture', () => {
  it('reads the size of a JPEG from its file', () => {
    expect(readJpegSize(PHOTO)).toEqual({ width: 320, height: 240 });
    expect(readJpegSize(PHOTO.slice(0, PHOTO.length - 1))).toBeUndefined();
    expect(readJpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeUndefined();
  });

  it('puts a JPEG where asked, as the file it came as, and knows it again after a save', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = invoice.save();
    const before = invoice.snapshot(0, 1, 1);
    const text = runsOf(invoice).runs.map((run) => run.text);
    expect(before.images).toEqual([]);

    const rect = { x: 100, y: 420, width: 160, height: 120 };
    await invoice.addImage(0, jpeg(), rect);

    const after = invoice.snapshot(0, 1, 1);
    expect(after.images).toHaveLength(1);
    expectRect(after.images[0], rect);
    // The page looks different under the picture, and nowhere else.
    expect(colourAt(after, 180, 480)).not.toEqual(colourAt(before, 180, 480));
    expect(colourAt(after, 90, 480)).toEqual(colourAt(before, 90, 480));
    expect(colourAt(after, 180, 550)).toEqual(colourAt(before, 180, 550));
    expect(runsOf(invoice).runs.map((run) => run.text)).toEqual(text);
    expect(invoice.history.canUndo).toBe(true);

    // The photo is in the file byte for byte, not decoded and packed again.
    const saved = invoice.save();
    expect(Buffer.from(saved).includes(PHOTO_DATA)).toBe(true);
    expect(saved.length - original.length).toBeLessThan(PHOTO.length + 2000);

    const again = await reopen(invoice);
    const reread = again.snapshot(0, 2, 1);
    expect(reread.images).toHaveLength(1);
    // Positions come back in CSS pixels, so at twice the size every number doubles.
    expectRect(reread.images[0], { x: 200, y: 840, width: 320, height: 240 });
    again.close();
    invoice.close();
  });

  it('keeps the colours of bare pixels, and lets the page show through see-through ones', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addImage(0, flat(40, 40, [20, 120, 220, 255]), { x: 100, y: 420, width: 80, height: 80 });
    await invoice.addImage(0, flat(40, 40, [255, 0, 0, 128]), { x: 300, y: 420, width: 80, height: 80 });

    const shot = (await reopen(invoice)).snapshot(0, 1, 1);
    expect(shot.images).toHaveLength(2);
    expect(colourAt(shot, 140, 460)).toEqual([20, 120, 220]);
    // Red at half strength over the white of the page.
    const [red, green, blue] = colourAt(shot, 340, 460);
    expect(red).toBe(255);
    expect(green).toBeGreaterThan(120);
    expect(green).toBeLessThan(135);
    expect(blue).toBe(green);
    invoice.close();
  });

  it('is drawn over what was there, and under text added afterwards', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addImage(0, flat(10, 10, GREEN), { x: 100, y: 420, width: 200, height: 100 });
    await invoice.addText(0, { x: 120, y: 470 }, 'On top', {
      fontId: 'roboto',
      bold: false,
      italic: false,
      size: 18,
      color: '#000000',
    });

    const shot = invoice.snapshot(0, 1, 1);
    const picture = shot.images[0];
    const caption = shot.runs.find((run) => run.text === 'On top');
    expect(caption!.order).toBeGreaterThan(picture.order);
    for (const run of shot.runs) {
      if (run !== caption) expect(run.order).toBeLessThan(picture.order);
    }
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
      const check = (shot: PageSnapshot, rect: { x: number; y: number; width: number; height: number }) => {
        expectRect(shot.images[0], rect);
        // The middle of each quarter of the picture, as the reader sees it.
        const at = (acrossShare: number, downShare: number) =>
          colourAt(shot, rect.x + rect.width * acrossShare, rect.y + rect.height * downShare);
        expect(at(0.25, 0.25)).toEqual(RED.slice(0, 3));
        expect(at(0.75, 0.25)).toEqual(GREEN.slice(0, 3));
        expect(at(0.25, 0.75)).toEqual(BLUE.slice(0, 3));
        expect(at(0.75, 0.75)).toEqual(BLACK.slice(0, 3));
      };

      const placed = { x: 60, y: 300, width: 120, height: 80 };
      await session.addImage(0, quarters(60, 40), placed);
      check(session.snapshot(0, 1, 1), placed);

      const moved = { x: 200, y: 120, width: 180, height: 120 };
      await session.moveImage(0, 0, session.snapshot(0, 1, 1).revision, moved);
      const reread = await reopen(session);
      check(reread.snapshot(0, 1, 1), moved);
      reread.close();
      session.close();
    }
  });

  it('turns away a picture that cannot be read, or has no proper place, and changes nothing', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = invoice.save();
    const rect = { x: 100, y: 420, width: 160, height: 120 };

    const notAPicture: ImageSource = { kind: 'jpeg', bytes: new TextEncoder().encode('This is not a picture at all') };
    await expect(invoice.addImage(0, notAPicture, rect)).rejects.toBeInstanceOf(UnreadableImageError);
    // A real photo with its end missing, and one with its middle missing.
    const cutShort: ImageSource = { kind: 'jpeg', bytes: PHOTO.slice(0, PHOTO.length - 300) };
    await expect(invoice.addImage(0, cutShort, rect)).rejects.toBeInstanceOf(UnreadableImageError);
    const hollow: ImageSource = { kind: 'jpeg', bytes: new Uint8Array([...PHOTO.slice(0, 20), 0xff, 0xd9]) };
    await expect(invoice.addImage(0, hollow, rect)).rejects.toBeInstanceOf(UnreadableImageError);
    const wrongLength: ImageSource = { kind: 'pixels', rgba: new Uint8Array(10), width: 4, height: 4 };
    await expect(invoice.addImage(0, wrongLength, rect)).rejects.toBeInstanceOf(UnreadableImageError);

    await expect(invoice.addImage(0, jpeg(), { ...rect, width: 2 })).rejects.toThrow(/smaller/);
    await expect(invoice.addImage(0, jpeg(), { ...rect, x: 500 })).rejects.toThrow(/stay on its page/);
    await expect(invoice.addImage(0, jpeg(), { ...rect, y: Number.NaN })).rejects.toThrow(/no place/);

    expect(invoice.save()).toBe(original);
    expect(invoice.history.canUndo).toBe(false);
    expect(invoice.snapshot(0, 1, 1).images).toEqual([]);
    invoice.close();
  });

  it('is refused on a page that cannot be rewritten safely', async () => {
    const layered = await openSample(SAMPLES.layeredTransparency);
    const original = layered.save();
    const rect = { x: 60, y: 60, width: 80, height: 60 };
    await expect(layered.addImage(0, jpeg(), rect)).rejects.toBeInstanceOf(PageDamageError);
    expect(layered.save()).toBe(original);
    expect(layered.snapshot(0, 1, 1).locked).toBe(true);
    await expect(layered.addImage(0, jpeg(), rect)).rejects.toBeInstanceOf(PageDamageError);
    layered.close();
  });
});

describe('moving and resizing a picture', () => {
  it('fills the new rectangle, and leaves the old place as it was', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = invoice.snapshot(0, 1, 1);
    await invoice.addImage(0, quarters(60, 40), { x: 100, y: 420, width: 120, height: 80 });
    await invoice.addImage(0, flat(10, 10, GREEN), { x: 400, y: 600, width: 50, height: 50 });

    const placed = invoice.snapshot(0, 1, 1);
    const target = { x: 300, y: 430, width: 240, height: 160 };
    await invoice.moveImage(0, 0, placed.revision, target);

    const moved = invoice.snapshot(0, 1, 1);
    expect(moved.revision).not.toBe(placed.revision);
    expect(moved.images).toHaveLength(2);
    expectRect(moved.images[0], target);
    // The other picture has not stirred.
    expectRect(moved.images[1], { x: 400, y: 600, width: 50, height: 50 });
    expect(colourAt(moved, 360, 470)).toEqual(RED.slice(0, 3));
    expect(colourAt(moved, 480, 550)).toEqual(BLACK.slice(0, 3));
    expect(colourAt(moved, 130, 440)).toEqual(colourAt(before, 130, 440));
    expect(colourAt(moved, 190, 480)).toEqual(colourAt(before, 190, 480));

    // One step of undo puts it back where it was.
    expect(invoice.undo()).toBe(0);
    const undone = invoice.snapshot(0, 1, 1);
    expectRect(undone.images[0], { x: 100, y: 420, width: 120, height: 80 });
    expect(difference(undone, placed)).toBe(0);
    invoice.close();
  });

  it('turns away a picture from a page that has since changed, or a place off the page', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addImage(0, jpeg(), { x: 100, y: 420, width: 160, height: 120 });
    const { revision } = invoice.snapshot(0, 1, 1);
    const target = { x: 20, y: 20, width: 80, height: 60 };

    await expect(invoice.moveImage(0, 0, revision - 1, target)).rejects.toBeInstanceOf(StalePageError);
    await expect(invoice.moveImage(0, 1, revision, target)).rejects.toBeInstanceOf(StalePageError);
    await expect(invoice.removeImage(0, 0, revision - 1)).rejects.toBeInstanceOf(StalePageError);
    await expect(invoice.removeImage(0, 3, revision)).rejects.toBeInstanceOf(StalePageError);
    await expect(invoice.moveImage(0, 0, revision, { ...target, x: -40 })).rejects.toThrow(/stay on its page/);

    // The picture is where it was put, and still answers to the latest page.
    const now = invoice.snapshot(0, 1, 1);
    expectRect(now.images[0], { x: 100, y: 420, width: 160, height: 120 });
    await invoice.moveImage(0, 0, now.revision, target);
    expectRect(invoice.snapshot(0, 1, 1).images[0], target);
    invoice.close();
  });
});

describe('removing a picture', () => {
  it('takes it off the page and its data out of the file', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = invoice.save();
    const before = invoice.snapshot(0, 1, 1);

    await invoice.addImage(0, jpeg(), { x: 100, y: 420, width: 160, height: 120 });
    // Bare pixels that do not pack down: a few hundred thousand bytes that are easy to miss in the file's size.
    const noise = flat(300, 300, BLACK);
    if (noise.kind === 'pixels') {
      let seed = 7;
      for (let offset = 0; offset < noise.rgba.length; offset += 4) {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        noise.rgba[offset] = (seed >>> 8) & 255;
        noise.rgba[offset + 1] = (seed >>> 16) & 255;
        noise.rgba[offset + 2] = seed >>> 24;
      }
    }
    await invoice.addImage(0, noise, { x: 300, y: 420, width: 100, height: 100 });
    const withBoth = invoice.save();
    expect(withBoth.length - original.length).toBeGreaterThan(250_000);

    await invoice.removeImage(0, 1, invoice.snapshot(0, 1, 1).revision);
    await invoice.removeImage(0, 0, invoice.snapshot(0, 1, 1).revision);

    const after = invoice.snapshot(0, 1, 1);
    expect(after.images).toEqual([]);
    expect(difference(after, before)).toBe(0);
    // Nothing of either picture is left for anyone to dig out of the download.
    const saved = invoice.save();
    expect(Buffer.from(saved).includes(PHOTO_DATA)).toBe(false);
    expect(Math.abs(saved.length - original.length)).toBeLessThan(2000);
    expect(runsOf(invoice).runs.map((run) => run.text)).toEqual(
      before.runs.map((run) => run.text),
    );

    // Undo brings the photo back, and redo takes it away again.
    expect(invoice.undo()).toBe(0);
    expect(invoice.snapshot(0, 1, 1).images).toHaveLength(1);
    expect(Buffer.from(invoice.save()).includes(PHOTO_DATA)).toBe(true);
    expect(invoice.redo()).toBe(0);
    expect(invoice.snapshot(0, 1, 1).images).toEqual([]);
    expect(Buffer.from(invoice.save()).includes(PHOTO_DATA)).toBe(false);

    // The document carries on working after its leftovers were shed.
    await invoice.addImage(0, flat(10, 10, GREEN), { x: 100, y: 420, width: 50, height: 50 });
    expect(invoice.snapshot(0, 1, 1).images).toHaveLength(1);
    const reread = await reopen(invoice);
    expect(reread.snapshot(0, 1, 1).images).toHaveLength(1);
    reread.close();
    invoice.close();
  });

  it('removes a picture that came with the file from an earlier visit', async () => {
    const first = await openSample(SAMPLES.invoice);
    const original = first.save();
    await first.addImage(0, jpeg(), { x: 100, y: 420, width: 160, height: 120 });
    const later = await reopen(first);
    first.close();

    await later.removeImage(0, 0, later.snapshot(0, 1, 1).revision);
    expect(later.snapshot(0, 1, 1).images).toEqual([]);
    expect(Buffer.from(later.save()).includes(PHOTO_DATA)).toBe(false);
    expect(Math.abs(later.save().length - original.length)).toBeLessThan(2000);
    later.close();
  });
});
