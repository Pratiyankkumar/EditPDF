import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countChangedPixels } from '../src/pdf/compare.ts';
import { addMark, openDocument, saveDocument } from '../src/pdf/engine.ts';
import { ITEM_MARKS } from '../src/pdf/item.ts';
import type { ItemView, PageSnapshot } from '../src/pdf/protocol.ts';
import { DocumentSession, StalePageError } from '../src/pdf/session.ts';
import { loadEngine, loadFont, openSample, readTextIndependently, SAMPLES } from './helpers.ts';

type Rect = { x: number; y: number; width: number; height: number };

const WHITE = [255, 255, 255];
const RED = '#dc2626';
const RED_RGB = [220, 38, 38];
const BLUE = '#1d4ed8';
const BLUE_RGB = [29, 78, 216];

function sampleBytes(path: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`../${path}`, import.meta.url)));
}

async function reopen(session: DocumentSession): Promise<DocumentSession> {
  return DocumentSession.open(await loadEngine(), session.save().slice(), loadFont);
}

/** The colour of a page at a point, in PDF points from its top-left corner. The page is shown at one pixel a point. */
function colourAt(shot: PageSnapshot, x: number, y: number): number[] {
  const pixels = new Uint8ClampedArray(shot.pixels);
  const offset = (Math.floor(y) * shot.pixelWidth + Math.floor(x)) * 4;
  return [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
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

function expectRect(item: Rect, rect: Rect, digits = 2): void {
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(item[key]).toBeCloseTo(rect[key], digits);
}

function expectEnds(item: ItemView, ends: number[]): void {
  expect(item.draw?.ends).toBeDefined();
  item.draw!.ends!.forEach((value, index) => expect(value).toBeCloseTo(ends[index], 2));
}

describe('drawing with the pen', () => {
  it('draws a line through the points it is given, in its colour and thickness', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const blank = invoice.snapshot(0, 1, 1);
    // Across, then down: a corner at (300, 450).
    await invoice.addDrawing(0, 'pen', RED, 4, [100, 450, 300, 450, 300, 600]);

    const shot = invoice.snapshot(0, 1, 1);
    expect(shot.items).toHaveLength(1);
    const [item] = shot.items;
    expect(item.kind).toBe('pen');
    // Its box is where its ink falls: the points, and half the pen all round.
    expectRect(item, { x: 98, y: 448, width: 204, height: 154 });
    expect(item.draw).toMatchObject({ color: RED, width: 4 });
    expect(item.draw!.path.startsWith('M100 450')).toBe(true);
    expect(item.draw!.ends).toBeUndefined();

    expect(colourAt(shot, 200, 450)).toEqual(RED_RGB);
    expect(colourAt(shot, 300, 550)).toEqual(RED_RGB);
    // Four points thick and no more.
    expect(colourAt(shot, 200, 454)).toEqual(WHITE);
    expect(colourAt(shot, 200, 445)).toEqual(WHITE);
    // The corner is where it was drawn, and round on the outside as a pen leaves it.
    expect(colourAt(shot, 299, 451)).toEqual(RED_RGB);
    expect(colourAt(shot, 301.2, 448.2)).not.toEqual(RED_RGB);
    expect(differenceOutside(blank, shot, [item])).toBe(0);
    invoice.close();
  });

  it('draws a dot where the pen was only pressed', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'pen', '#000000', 8, [200, 500]);
    const shot = invoice.snapshot(0, 1, 1);
    expectRect(shot.items[0], { x: 196, y: 496, width: 8, height: 8 }, 0);
    expect(colourAt(shot, 200, 500)).toEqual([0, 0, 0]);
    expect(colourAt(shot, 198, 498)).toEqual([0, 0, 0]);
    expect(colourAt(shot, 206, 500)).toEqual(WHITE);
    invoice.close();
  });

  it('is known again after a save, as it was drawn', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const points = [100, 450, 140, 480, 180, 440, 220, 500, 260, 470];
    await invoice.addDrawing(0, 'pen', BLUE, 3, points);
    const before = invoice.snapshot(0, 1, 1);

    const reread = await reopen(invoice);
    const after = reread.snapshot(0, 1, 1);
    expect(after.items).toHaveLength(1);
    expect(after.items[0].kind).toBe('pen');
    expectRect(after.items[0], before.items[0]);
    expect(after.items[0].draw).toMatchObject({ color: BLUE, width: 3 });
    expect(after.items[0].draw!.path).toBe(before.items[0].draw!.path);
    expect(differenceOutside(before, after, [])).toBe(0);
    reread.close();
    invoice.close();
  });

  it('leaves the text of the page as it was', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const text = await readTextIndependently(invoice.save());
    // Scribbled right across the page, over its text.
    await invoice.addDrawing(0, 'pen', RED, 6, [60, 80, 300, 300, 550, 120, 400, 700]);
    expect(await readTextIndependently(invoice.save())).toBe(text);
    invoice.close();
  });
});

describe('lines and arrows', () => {
  it('draws a line from one point to the other', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'line', BLUE, 2, [100, 500, 300, 500]);
    const shot = invoice.snapshot(0, 1, 1);
    const [item] = shot.items;
    expect(item.kind).toBe('line');
    // A level line is no taller than its pen.
    expectRect(item, { x: 99, y: 499, width: 202, height: 2 });
    expectEnds(item, [100, 500, 300, 500]);
    expect(colourAt(shot, 200, 499.5)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 200, 502)).toEqual(WHITE);
    expect(colourAt(shot, 303, 500)).toEqual(WHITE);
    invoice.close();
  });

  it('draws an arrow with its head at the far end, whichever way it points', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    // One pointing right, and one pointing up and to the left.
    await invoice.addDrawing(0, 'arrow', RED, 4, [100, 500, 300, 500]);
    await invoice.addDrawing(0, 'arrow', RED, 4, [300, 700, 200, 600]);
    const shot = invoice.snapshot(0, 1, 1);
    expect(shot.items.map((item) => item.kind)).toEqual(['arrow', 'arrow']);
    expectEnds(shot.items[0], [100, 500, 300, 500]);
    expectEnds(shot.items[1], [300, 700, 200, 600]);

    // The head is filled in, and wider than the shaft: red six points off the line near the tip, and not near the tail.
    expect(colourAt(shot, 288, 500)).toEqual(RED_RGB);
    expect(colourAt(shot, 285, 505)).toEqual(RED_RGB);
    expect(colourAt(shot, 285, 495)).toEqual(RED_RGB);
    expect(colourAt(shot, 150, 505)).toEqual(WHITE);
    expect(colourAt(shot, 150, 500)).toEqual(RED_RGB);
    // The ink ends at the point the arrow was aimed at.
    expect(colourAt(shot, 298, 500)).toEqual(RED_RGB);
    expect(colourAt(shot, 302, 500)).toEqual(WHITE);
    // The ink box of the first reaches from the round end of its tail to its point.
    expect(shot.items[0].x).toBeCloseTo(98, 2);
    expect(shot.items[0].x + shot.items[0].width).toBeCloseTo(300, 1);
    // The second has its head up and to the left.
    expect(colourAt(shot, 212, 606)).toEqual(RED_RGB);
    expect(colourAt(shot, 206, 612)).toEqual(RED_RGB);
    invoice.close();
  });

  it('moves either end, keeps its colour and thickness, and is known again after a save', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'arrow', RED, 3, [100, 500, 300, 500]);
    await invoice.moveItemEnds(0, 0, invoice.snapshot(0, 1, 1).revision, [100, 500, 250, 650]);

    const reread = await reopen(invoice);
    const shot = reread.snapshot(0, 1, 1);
    expect(shot.items).toHaveLength(1);
    expect(shot.items[0].kind).toBe('arrow');
    expect(shot.items[0].draw).toMatchObject({ color: RED, width: 3 });
    expectEnds(shot.items[0], [100, 500, 250, 650]);
    // Where it pointed before there is nothing now.
    expect(colourAt(shot, 290, 500)).toEqual(WHITE);
    expect(colourAt(shot, 175, 575)).toEqual(RED_RGB);

    // Dragged as a whole, it keeps its length and its direction.
    const { x, y, width, height } = shot.items[0];
    await reread.moveItem(0, 0, shot.revision, { x: x + 40, y: y - 30, width, height });
    expectEnds(reread.snapshot(0, 1, 1).items[0], [140, 470, 290, 620]);
    reread.close();
    invoice.close();
  });

  it('turns away a line too short to be one, and ends moved too close together', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = invoice.save().slice();
    await expect(invoice.addDrawing(0, 'line', RED, 2, [100, 500, 102, 500])).rejects.toThrow('too short');
    expect(invoice.history.canUndo).toBe(false);
    expect(invoice.save()).toEqual(before);

    await invoice.addDrawing(0, 'line', RED, 2, [100, 500, 200, 500]);
    const { revision } = invoice.snapshot(0, 1, 1);
    await expect(invoice.moveItemEnds(0, 0, revision, [100, 500, 101, 500])).rejects.toThrow('too short');
    expectEnds(invoice.snapshot(0, 1, 1).items[0], [100, 500, 200, 500]);
    invoice.close();
  });
});

describe('boxes and circles', () => {
  it('draws the outline of a box and leaves its inside alone', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const blank = invoice.snapshot(0, 1, 1);
    await invoice.addDrawing(0, 'rect', RED, 4, [100, 450, 300, 550]);
    const shot = invoice.snapshot(0, 1, 1);
    const [item] = shot.items;
    expect(item.kind).toBe('rect');
    expectRect(item, { x: 98, y: 448, width: 204, height: 104 });
    for (const [x, y] of [[200, 450], [200, 550], [100, 500], [300, 500]]) {
      expect(colourAt(shot, x, y)).toEqual(RED_RGB);
    }
    // Its corners are sharp: red right out to the corner of the ink.
    expect(colourAt(shot, 98.5, 448.5)).toEqual(RED_RGB);
    // Nothing outside the box is touched, and nothing inside the pen's line either.
    expect(differenceOutside(blank, shot, [item])).toBe(0);
    for (const [x, y] of [[200, 500], [105, 455], [295, 545]]) expect(colourAt(shot, x, y)).toEqual(WHITE);
    invoice.close();
  });

  it('draws a circle that touches the middle of each side of its box, and not the corners', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'ellipse', BLUE, 4, [100, 450, 300, 550]);
    const shot = invoice.snapshot(0, 1, 1);
    const [item] = shot.items;
    expect(item.kind).toBe('ellipse');
    expectRect(item, { x: 98, y: 448, width: 204, height: 104 });
    for (const [x, y] of [[200, 450], [200, 550], [100, 500], [300, 500]]) {
      expect(colourAt(shot, x, y)).toEqual(BLUE_RGB);
    }
    for (const [x, y] of [[102, 452], [298, 548], [200, 500]]) expect(colourAt(shot, x, y)).toEqual(WHITE);
    invoice.close();
  });

  it('keeps its pen as thick as it was when it is stretched', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'rect', RED, 4, [100, 450, 140, 470]);
    // Five times as wide and as tall, less the pen.
    const larger = { x: 98, y: 448, width: 204, height: 104 };
    await invoice.moveItem(0, 0, invoice.snapshot(0, 1, 1).revision, larger);

    const shot = (await reopen(invoice)).snapshot(0, 1, 1);
    expectRect(shot.items[0], larger);
    expect(shot.items[0].draw).toMatchObject({ color: RED, width: 4 });
    expect(colourAt(shot, 200, 450)).toEqual(RED_RGB);
    expect(colourAt(shot, 200, 451.5)).toEqual(RED_RGB);
    // Still four points thick: bare three points inside the middle of the line.
    expect(colourAt(shot, 200, 453.5)).toEqual(WHITE);
    expect(colourAt(shot, 300, 500)).toEqual(RED_RGB);
    expect(colourAt(shot, 296.5, 500)).toEqual(WHITE);
    invoice.close();
  });

  it('stretches a circle and a freehand line to the box they are given', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'ellipse', BLUE, 2, [100, 450, 200, 500]);
    await invoice.addDrawing(0, 'pen', RED, 2, [100, 600, 150, 650, 200, 600]);
    let shot = invoice.snapshot(0, 1, 1);
    await invoice.moveItem(0, 0, shot.revision, { x: 300, y: 440, width: 62, height: 122 });
    shot = invoice.snapshot(0, 1, 1);
    await invoice.moveItem(0, 1, shot.revision, { x: 99, y: 599, width: 202, height: 27 });

    shot = invoice.snapshot(0, 1, 1);
    expect(shot.items.map((item) => item.kind)).toEqual(['ellipse', 'pen']);
    expectRect(shot.items[0], { x: 300, y: 440, width: 62, height: 122 });
    expect(colourAt(shot, 331, 441)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 301, 501)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 331, 501)).toEqual(WHITE);
    // The line was 100 wide and is 200 now, with its dip still in the middle.
    expectRect(shot.items[1], { x: 99, y: 599, width: 202, height: 27 }, 0);
    expect(shot.items[1].draw!.path.startsWith('M100 600')).toBe(true);
    invoice.close();
  });
});

describe('drawings among the other things on a page', () => {
  it('keeps a drawing at its depth when it is stretched or its ends are moved', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'rect', RED, 4, [100, 450, 200, 500]);
    await invoice.addDrawing(0, 'line', RED, 4, [100, 600, 200, 600]);
    // A patch laid over part of both.
    await invoice.addShape(0, 'whiteout', '#1d4ed8', { x: 150, y: 430, width: 30, height: 200 });

    let shot = invoice.snapshot(0, 1, 1);
    await invoice.moveItem(0, 0, shot.revision, { x: 98, y: 448, width: 154, height: 74 });
    shot = invoice.snapshot(0, 1, 1);
    await invoice.moveItemEnds(0, 1, shot.revision, [100, 610, 260, 610]);

    shot = (await reopen(invoice)).snapshot(0, 1, 1);
    expect(shot.items.map((item) => item.kind)).toEqual(['rect', 'line', 'whiteout']);
    // Where the patch crosses them it is still on top.
    expect(colourAt(shot, 165, 450)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 165, 610)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 120, 450)).toEqual(RED_RGB);
    expect(colourAt(shot, 230, 610)).toEqual(RED_RGB);
    invoice.close();
  });

  it('moves, removes and undoes like anything else that was added', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const blank = invoice.snapshot(0, 1, 1);
    await invoice.addDrawing(0, 'ellipse', RED, 3, [100, 450, 200, 500]);
    const drawn = invoice.snapshot(0, 1, 1);

    await invoice.moveItem(0, 0, drawn.revision, { ...drawn.items[0], x: 300, y: 600 });
    const moved = invoice.snapshot(0, 1, 1);
    expectRect(moved.items[0], { x: 300, y: 600, width: 103, height: 53 });
    expect(colourAt(moved, 150, 450)).toEqual(WHITE);
    expect(colourAt(moved, 351.5, 601.5)).toEqual(RED_RGB);
    // Only moved: the path is the same one, further along.
    expect(moved.items[0].draw!.path).not.toBe(drawn.items[0].draw!.path);

    await invoice.removeItem(0, 0, moved.revision);
    expect(invoice.snapshot(0, 1, 1).items).toEqual([]);
    expect(differenceOutside(blank, invoice.snapshot(0, 1, 1), [])).toBe(0);

    invoice.undo();
    expectRect(invoice.snapshot(0, 1, 1).items[0], moved.items[0]);
    invoice.undo();
    expectRect(invoice.snapshot(0, 1, 1).items[0], drawn.items[0]);
    invoice.undo();
    expect(invoice.snapshot(0, 1, 1).items).toEqual([]);
    expect(invoice.history.canUndo).toBe(false);
    invoice.close();
  });

  it('stays the right way up on a page that is stored sideways', async () => {
    const engine = await loadEngine();
    for (const quarterTurns of [1, 2, 3]) {
      const source = openDocument(engine, sampleBytes(SAMPLES.invoice));
      const page = engine.FPDF_LoadPage(source.doc, 0);
      engine.FPDFPage_SetRotation(page, quarterTurns);
      engine.FPDF_ClosePage(page);
      const turned = saveDocument(engine, source.doc);
      source.close();

      const session = DocumentSession.open(engine, turned, loadFont);
      // An arrow pointing right and a little down, as the reader sees the page.
      await session.addDrawing(0, 'arrow', RED, 4, [60, 300, 200, 320]);
      let shot = session.snapshot(0, 1, 1);
      expectEnds(shot.items[0], [60, 300, 200, 320]);
      expect(colourAt(shot, 100, 305.7)).toEqual(RED_RGB);
      expect(colourAt(shot, 188, 318.3)).toEqual(RED_RGB);

      const { x, y, width, height } = shot.items[0];
      await session.moveItem(0, 0, shot.revision, { x: x + 100, y: y - 150, width, height });
      const reread = await reopen(session);
      shot = reread.snapshot(0, 1, 1);
      expectEnds(shot.items[0], [160, 150, 300, 170]);
      expect(colourAt(shot, 288, 168.3)).toEqual(RED_RGB);
      reread.close();
      session.close();
    }
  });

  it('turns away a drawing that would leave its page, or has no proper colour, and changes nothing', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = invoice.save().slice();
    const { width, height } = invoice.pageSizes[0];
    await expect(invoice.addDrawing(0, 'rect', RED, 4, [100, 450, width + 5, 500])).rejects.toThrow('must stay on its page');
    await expect(invoice.addDrawing(0, 'pen', RED, 4, [100, 450, 100, height + 20])).rejects.toThrow('must stay on its page');
    await expect(invoice.addDrawing(0, 'line', 'red', 2, [100, 450, 200, 450])).rejects.toThrow('not a colour');
    await expect(invoice.addDrawing(0, 'line', RED, 0, [100, 450, 200, 450])).rejects.toThrow('points thick');
    expect(invoice.history.canUndo).toBe(false);
    expect(invoice.save()).toEqual(before);
    expect(invoice.snapshot(0, 1, 1).items).toEqual([]);
    invoice.close();
  });

  it('turns away a change to a drawing from an older version of the page', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'line', RED, 2, [100, 500, 200, 500]);
    const { revision } = invoice.snapshot(0, 1, 1);
    await expect(invoice.moveItemEnds(0, 0, revision - 1, [100, 500, 300, 500])).rejects.toBeInstanceOf(StalePageError);
    await expect(invoice.moveItemEnds(0, 1, revision, [100, 500, 300, 500])).rejects.toBeInstanceOf(StalePageError);
    invoice.close();
  });

  it('will not move the ends of what has none', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'rect', RED, 2, [100, 500, 200, 550]);
    const { revision } = invoice.snapshot(0, 1, 1);
    await expect(invoice.moveItemEnds(0, 0, revision, [100, 500, 300, 500])).rejects.toThrow('Only a line or an arrow');
    invoice.close();
  });

  it('leaves alone a path that carries the label but is not placed the way the editor places one', async () => {
    const engine = await loadEngine();
    const source = openDocument(engine, sampleBytes(SAMPLES.invoice));
    const page = engine.FPDF_LoadPage(source.doc, 0);
    // A line whose place is in its own points, measured up from the bottom of the page, as other software might save it.
    const stray = engine.FPDFPageObj_CreateNewPath(100, 300);
    engine.FPDFPath_LineTo(stray, 200, 300);
    engine.FPDFPageObj_SetStrokeColor(stray, 255, 0, 0, 255);
    engine.FPDFPageObj_SetStrokeWidth(stray, 2);
    engine.FPDFPath_SetDrawMode(stray, 0, true);
    addMark(engine, stray, ITEM_MARKS.line);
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

describe('rubbing out', () => {
  it('takes the rubbed part out of a freehand line and keeps the rest, in its colour and thickness', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'pen', RED, 4, [100, 450, 300, 450]);
    const drawn = invoice.snapshot(0, 1, 1);

    // A rubber 5 points across its middle, dragged down through the line at 200.
    expect(await invoice.erase(0, [200, 430, 200, 470], 5)).toBe(1);
    const shot = invoice.snapshot(0, 1, 1);
    expect(shot.items.map((item) => item.kind)).toEqual(['pen', 'pen']);
    for (const item of shot.items) expect(item.draw).toMatchObject({ color: RED, width: 4, pen: 4 });
    // The ink stops where the edge of the rubber was: 5 points either side of 200.
    expectRect(shot.items[0], { x: 98, y: 448, width: 97, height: 4 }, 1);
    expectRect(shot.items[1], { x: 205, y: 448, width: 97, height: 4 }, 1);
    expect(colourAt(shot, 150, 450)).toEqual(RED_RGB);
    expect(colourAt(shot, 250, 450)).toEqual(RED_RGB);
    expect(colourAt(shot, 200, 450)).toEqual(WHITE);
    expect(colourAt(shot, 197, 450)).toEqual(WHITE);
    expect(colourAt(shot, 193, 450)).toEqual(RED_RGB);
    // Nothing changed but where the line was.
    expect(differenceOutside(drawn, shot, [drawn.items[0]])).toBe(0);

    // The pieces are lines of their own from then on, and are known again after a save.
    const reread = (await reopen(invoice)).snapshot(0, 1, 1);
    expect(reread.items.map((item) => item.draw!.path)).toEqual(shot.items.map((item) => item.draw!.path));
    await invoice.moveItem(0, 1, shot.revision, { ...shot.items[1], y: 500 });
    expect(colourAt(invoice.snapshot(0, 1, 1), 250, 502)).toEqual(RED_RGB);
    invoice.close();
  });

  it('is one step for undo, however many drawings it went through', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'pen', RED, 2, [100, 450, 300, 450]);
    await invoice.addDrawing(0, 'pen', BLUE, 2, [100, 480, 300, 480]);
    await invoice.addDrawing(0, 'pen', RED, 2, [100, 510, 300, 510]);
    const drawn = invoice.snapshot(0, 1, 1);

    expect(await invoice.erase(0, [200, 440, 200, 520], 4)).toBe(3);
    const rubbed = invoice.snapshot(0, 1, 1);
    expect(rubbed.items).toHaveLength(6);
    // Each line's pieces are together, in the order the lines were drawn.
    expect(rubbed.items.map((item) => item.draw!.color)).toEqual([RED, RED, BLUE, BLUE, RED, RED]);

    invoice.undo();
    const undone = invoice.snapshot(0, 1, 1);
    expect(undone.items).toHaveLength(3);
    expect(differenceOutside(drawn, undone, [])).toBe(0);
    invoice.redo();
    expect(invoice.snapshot(0, 1, 1).items).toHaveLength(6);
    invoice.close();
  });

  it('takes a line, an arrow, a box or a circle away whole when it is touched', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const blank = invoice.snapshot(0, 1, 1);
    await invoice.addDrawing(0, 'line', RED, 2, [100, 450, 200, 450]);
    await invoice.addDrawing(0, 'arrow', RED, 2, [100, 480, 200, 480]);
    await invoice.addDrawing(0, 'rect', RED, 2, [100, 500, 200, 540]);
    await invoice.addDrawing(0, 'ellipse', RED, 2, [100, 560, 200, 600]);

    // Pressed inside the box, on nothing it drew: the box stays.
    expect(await invoice.erase(0, [150, 520], 4)).toBe(0);
    // Down the left edge of all four.
    expect(await invoice.erase(0, [101, 440, 101, 610], 4)).toBe(4);
    const shot = invoice.snapshot(0, 1, 1);
    expect(shot.items).toEqual([]);
    expect(differenceOutside(blank, shot, [])).toBe(0);
    invoice.close();
  });

  it('touches nothing that was not drawn, and changes nothing when it finds nothing', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addShape(0, 'tick', RED, { x: 100, y: 450, width: 20, height: 20 });
    await invoice.addShape(0, 'whiteout', '#ffffff', { x: 140, y: 450, width: 20, height: 20 });
    const before = invoice.snapshot(0, 1, 1);
    const text = await readTextIndependently(invoice.save(), 0);

    // Right across the tick, the patch, and the text of the page.
    expect(await invoice.erase(0, [50, 460, 400, 460, 400, 100, 50, 100], 10)).toBe(0);
    const after = invoice.snapshot(0, 1, 1);
    expect(after.revision).toBe(before.revision);
    expect(after.items.map((item) => item.kind)).toEqual(['tick', 'whiteout']);
    expect(await readTextIndependently(invoice.save(), 0)).toEqual(text);
    // Undo has only the two shapes to take back.
    invoice.undo();
    invoice.undo();
    expect(invoice.history.canUndo).toBe(false);
    invoice.close();
  });

  it('puts the pieces back at the depth the line had', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'pen', RED, 4, [100, 450, 300, 450]);
    // A patch laid over part of the line.
    await invoice.addShape(0, 'whiteout', BLUE, { x: 220, y: 430, width: 40, height: 40 });
    await invoice.addDrawing(0, 'line', RED, 2, [100, 500, 300, 500]);

    expect(await invoice.erase(0, [150, 450], 5)).toBe(1);
    const shot = (await reopen(invoice)).snapshot(0, 1, 1);
    expect(shot.items.map((item) => item.kind)).toEqual(['pen', 'pen', 'whiteout', 'line']);
    // The patch still covers the line where it crosses it.
    expect(colourAt(shot, 240, 450)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 280, 450)).toEqual(RED_RGB);
    invoice.close();
  });

  it('works the same on a page that is stored sideways', async () => {
    const engine = await loadEngine();
    const source = openDocument(engine, sampleBytes(SAMPLES.invoice));
    const page = engine.FPDF_LoadPage(source.doc, 0);
    engine.FPDFPage_SetRotation(page, 1);
    engine.FPDF_ClosePage(page);
    const turned = saveDocument(engine, source.doc);
    source.close();

    const session = await DocumentSession.open(engine, turned, loadFont);
    await session.addDrawing(0, 'pen', RED, 4, [100, 300, 300, 300]);
    expect(await session.erase(0, [200, 280, 200, 320], 5)).toBe(1);
    const shot = session.snapshot(0, 1, 1);
    expect(shot.items).toHaveLength(2);
    expectRect(shot.items[0], { x: 98, y: 298, width: 97, height: 4 }, 1);
    expectRect(shot.items[1], { x: 205, y: 298, width: 97, height: 4 }, 1);
    expect(colourAt(shot, 150, 300)).toEqual(RED_RGB);
    expect(colourAt(shot, 200, 300)).not.toEqual(RED_RGB);
    session.close();
  });

  it('turns away a rubber with no size', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'pen', RED, 4, [100, 450, 300, 450]);
    await expect(invoice.erase(0, [200, 450], 0)).rejects.toThrow('size');
    await expect(invoice.erase(0, [200], 5)).rejects.toThrow('points');
    expect(invoice.snapshot(0, 1, 1).items).toHaveLength(1);
    invoice.close();
  });
});

describe('changing how a drawing looks', () => {
  it('gives a box another colour and a thicker pen, and leaves it where it is', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const blank = invoice.snapshot(0, 1, 1);
    await invoice.addDrawing(0, 'rect', RED, 2, [100, 450, 200, 500]);
    let shot = invoice.snapshot(0, 1, 1);

    await invoice.restyleItem(0, 0, shot.revision, { color: BLUE });
    shot = invoice.snapshot(0, 1, 1);
    expect(shot.items[0].draw).toMatchObject({ color: BLUE, width: 2 });
    expectRect(shot.items[0], { x: 99, y: 449, width: 102, height: 52 });
    expect(colourAt(shot, 150, 450)).toEqual(BLUE_RGB);

    await invoice.restyleItem(0, 0, shot.revision, { width: 8 });
    shot = invoice.snapshot(0, 1, 1);
    expect(shot.items[0].kind).toBe('rect');
    expect(shot.items[0].draw).toMatchObject({ color: BLUE, width: 8, pen: 8 });
    // The middle of its line has not moved: the ink spreads four points either side of it.
    expectRect(shot.items[0], { x: 96, y: 446, width: 108, height: 58 });
    expect(colourAt(shot, 150, 447)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 150, 453)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 150, 475)).toEqual(WHITE);
    expect(differenceOutside(blank, shot, [shot.items[0]])).toBe(0);

    // Known again after a save, and each change is a step for undo.
    const reread = (await reopen(invoice)).snapshot(0, 1, 1);
    expect(reread.items[0].draw).toMatchObject({ color: BLUE, width: 8 });
    invoice.undo();
    expect(invoice.snapshot(0, 1, 1).items[0].draw).toMatchObject({ color: BLUE, width: 2 });
    invoice.undo();
    expect(invoice.snapshot(0, 1, 1).items[0].draw).toMatchObject({ color: RED, width: 2 });
    invoice.close();
  });

  it('gives an arrow a head to suit its new pen, pointing where it pointed', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'arrow', RED, 2, [100, 450, 300, 450]);
    let shot = invoice.snapshot(0, 1, 1);
    const thin = shot.items[0];

    await invoice.restyleItem(0, 0, shot.revision, { width: 6, color: BLUE });
    shot = invoice.snapshot(0, 1, 1);
    expect(shot.items[0].kind).toBe('arrow');
    expectEnds(shot.items[0], [100, 450, 300, 450]);
    // The head is larger, and its point is still at 300.
    expect(shot.items[0].height).toBeGreaterThan(thin.height + 4);
    expect(shot.items[0].x + shot.items[0].width).toBeCloseTo(300, 0);
    expect(colourAt(shot, 297, 450)).toEqual(BLUE_RGB);
    expect(colourAt(shot, 302, 450)).toEqual(WHITE);
    invoice.close();
  });

  it('keeps a freehand line the shape it was drawn', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'pen', RED, 2, [100, 450, 140, 480, 180, 440, 220, 500]);
    const before = invoice.snapshot(0, 1, 1);
    await invoice.restyleItem(0, 0, before.revision, { width: 6 });
    const after = invoice.snapshot(0, 1, 1);
    expect(after.items[0].draw!.path).toBe(before.items[0].draw!.path);
    expect(after.items[0].draw).toMatchObject({ color: RED, width: 6 });
    invoice.close();
  });

  it('keeps the drawing at its depth', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'line', RED, 4, [100, 450, 300, 450]);
    await invoice.addShape(0, 'whiteout', '#15803d', { x: 180, y: 430, width: 40, height: 40 });
    const shot = invoice.snapshot(0, 1, 1);
    await invoice.restyleItem(0, 0, shot.revision, { color: BLUE, width: 8 });
    const after = (await reopen(invoice)).snapshot(0, 1, 1);
    expect(after.items.map((item) => item.kind)).toEqual(['line', 'whiteout']);
    expect(colourAt(after, 200, 450)).toEqual([21, 128, 61]);
    expect(colourAt(after, 120, 450)).toEqual(BLUE_RGB);
    invoice.close();
  });

  it('turns away a look that cannot be given, and one for something that was not drawn, and changes nothing', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addDrawing(0, 'line', RED, 2, [100, 450, 107, 450]);
    await invoice.addDrawing(0, 'rect', RED, 2, [2, 2, 100, 100]);
    await invoice.addShape(0, 'tick', RED, { x: 300, y: 450, width: 20, height: 20 });
    const shot = invoice.snapshot(0, 1, 1);

    await expect(invoice.restyleItem(0, 0, shot.revision, { color: 'red' })).rejects.toThrow();
    await expect(invoice.restyleItem(0, 0, shot.revision, { width: 0 })).rejects.toThrow('thick');
    // Seven points long: too short a line for a pen of eight.
    await expect(invoice.restyleItem(0, 0, shot.revision, { width: 8 })).rejects.toThrow('too short');
    // Hard against the corner of the page: a thicker pen would run off it.
    await expect(invoice.restyleItem(0, 1, shot.revision, { width: 12 })).rejects.toThrow('must stay on its page');
    await expect(invoice.restyleItem(0, 2, shot.revision, { color: BLUE })).rejects.toThrow('drawn');
    await expect(invoice.restyleItem(0, 0, shot.revision + 1, { color: BLUE })).rejects.toBeInstanceOf(StalePageError);

    // Asked for the look it has already, it is left alone.
    await invoice.restyleItem(0, 0, shot.revision, { color: RED, width: 2 });
    const after = invoice.snapshot(0, 1, 1);
    expect(after.revision).toBe(shot.revision);
    expect(after.items.map((item) => item.draw?.color)).toEqual([RED, RED, undefined]);
    invoice.close();
  });
});
