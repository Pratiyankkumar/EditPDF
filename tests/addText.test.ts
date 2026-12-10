import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allFaces, DEFAULT_FONT_ID, FONT_FAMILIES, recogniseFace, resolveFace } from '../src/pdf/catalogue.ts';
import { UnsupportedCharactersError } from '../src/pdf/edit.ts';
import { openDocument, readFontName, saveDocument } from '../src/pdf/engine.ts';
import { needsShaping } from '../src/pdf/shaping.ts';
import type { TextStyle } from '../src/pdf/protocol.ts';
import { DocumentSession, PageDamageError, StalePageError } from '../src/pdf/session.ts';
import { findRun, loadEngine, loadFont, openSample, readTextIndependently, runsOf, SAMPLES } from './helpers.ts';

const STYLE: TextStyle = {
  fontId: 'roboto',
  bold: false,
  italic: false,
  size: 18,
  color: '#c2410c',
};

function sampleBytes(path: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`../${path}`, import.meta.url)));
}

async function reopen(session: DocumentSession): Promise<DocumentSession> {
  return DocumentSession.open(await loadEngine(), session.save().slice(), loadFont);
}

/** The names of the fonts used by the text on a page of a saved PDF. */
async function fontNamesIn(pdf: Uint8Array, pageIndex = 0): Promise<Set<string>> {
  const engine = await loadEngine();
  const document = openDocument(engine, pdf);
  const page = engine.FPDF_LoadPage(document.doc, pageIndex);
  const names = new Set<string>();
  for (let i = 0; i < engine.FPDFPage_CountObjects(page); i++) {
    const font = engine.FPDFTextObj_GetFont(engine.FPDFPage_GetObject(page, i));
    if (font) names.add(readFontName(engine, font));
  }
  engine.FPDF_ClosePage(page);
  document.close();
  return names;
}

describe('the font catalogue', () => {
  it('offers ten families, each with a file for every style it lists', () => {
    expect(FONT_FAMILIES).toHaveLength(10);
    expect(FONT_FAMILIES.some((family) => family.id === DEFAULT_FONT_ID)).toBe(true);
    expect(allFaces()).toHaveLength(38);
    for (const face of allFaces()) {
      expect(() => readFileSync(new URL(`../public/fonts/${face.fileName}`, import.meta.url))).not.toThrow();
    }
  });

  it('falls back to an upright style for a family with no slanted one', () => {
    expect(resolveFace('caveat', true, true).fileName).toBe('Caveat-Bold.ttf');
    expect(resolveFace('poppins', true, true).fileName).toBe('Poppins-BoldItalic.ttf');
    expect(() => resolveFace('papyrus', false, false)).toThrow();
  });

  it('recognises its fonts by the names they have inside a PDF', () => {
    expect(recogniseFace('LiberationSans')?.fileName).toBe('LiberationSans-Regular.ttf');
    expect(recogniseFace('ABCDEF+OpenSans-BoldItalic')?.fileName).toBe('OpenSans-BoldItalic.ttf');
    expect(recogniseFace('Roboto-Regular')?.familyId).toBe('roboto');
    expect(recogniseFace('Helvetica')).toBeUndefined();
  });

  it('knows which characters need shaping', () => {
    expect(needsShaping('A'.codePointAt(0)!)).toBe(false);
    expect(needsShaping('é'.codePointAt(0)!)).toBe(false);
    expect(needsShaping('Ж'.codePointAt(0)!)).toBe(false);
    expect(needsShaping('न'.codePointAt(0)!)).toBe(true);
    expect(needsShaping('ع'.codePointAt(0)!)).toBe(true);
    expect(needsShaping('ש'.codePointAt(0)!)).toBe(true);
  });
});

describe('adding new text', () => {
  it('puts the text where asked, in the chosen font, size and colour', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = runsOf(invoice).runs.map((run) => run.text);
    // Typed with stray spaces and a line break, and with the accent of the last word as a separate character.
    await invoice.addText(0, { x: 120, y: 300 }, '  Paid in full\n', STYLE);
    await invoice.addText(0, { x: 120, y: 340 }, 'Cafe\u0301', STYLE);

    const saved = await reopen(invoice);
    const added = findRun(saved, 'Paid in full').run;
    expect(added).toMatchObject({
      fontId: 'roboto',
      family: 'sans',
      bold: false,
      italic: false,
      editable: true,
    });
    expect(added.fontSize).toBeCloseTo(18, 3);
    expect(added.baseline).toBeCloseTo(300, 1);
    // The first letter has a sliver of room on its left, so the ink starts just after the asked-for point.
    expect(added.x).toBeGreaterThanOrEqual(120);
    expect(added.x).toBeLessThan(123);
    expect(added.color).toBe('rgba(194, 65, 12, 1.000)');
    // Everything that was there is still there.
    const after = runsOf(saved).runs.map((run) => run.text);
    for (const text of before) expect(after).toContain(text);
    expect(after).toContain('Café');
    expect(after).toHaveLength(before.length + 2);
    expect(await readTextIndependently(saved.save())).toContain('Paid in full');
    saved.close();
    invoice.close();
  });

  it('embeds every font in the catalogue, and recognises each afterwards', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const faces = allFaces();
    // Tall and deep letters, to show the check after each change allows for them.
    for (const [index, face] of faces.entries()) {
      const style: TextStyle = {
        ...STYLE,
        fontId: face.familyId,
        bold: face.bold,
        italic: face.italic,
        size: 14,
      };
      await invoice.addText(
        0,
        { x: 40 + (index % 2) * 280, y: 60 + Math.floor(index / 2) * 20 },
        `Ágjpqy fÅ| ${index}`,
        style,
      );
    }
    const names = await fontNamesIn(invoice.save());
    for (const face of faces) expect(names).toContain(face.postScriptName);

    const saved = await reopen(invoice);
    for (const [index, face] of faces.entries()) {
      const run = findRun(saved, `Ágjpqy fÅ| ${index}`).run;
      expect(run).toMatchObject({
        fontId: face.familyId,
        bold: face.bold,
        italic: face.italic,
      });
    }
    saved.close();
    invoice.close();
  }, 60_000);

  it('reads typewriter text back as one line', async () => {
    // Every letter of a typewriter font sits in a cell of the same width, so the
    // ink of narrow ones is far apart: after a full stop, or around a bar.
    const invoice = await openSample(SAMPLES.invoice);
    const text = 'Ref. no. | 42 i l . end';
    await invoice.addText(0, { x: 60, y: 300 }, text, { ...STYLE, fontId: 'liberation-mono', size: 11 });
    const saved = await reopen(invoice);
    expect(findRun(saved, text).run).toMatchObject({ fontId: 'liberation-mono', family: 'mono' });
    saved.close();
    invoice.close();
  });

  it('can be undone and redone', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = invoice.save();
    await invoice.addText(0, { x: 120, y: 300 }, 'Paid in full', STYLE);
    expect(invoice.history).toMatchObject({ canUndo: true, canRedo: false });
    const withText = invoice.save();

    expect(invoice.undo()).toBe(0);
    expect(invoice.save()).toBe(original);
    expect(runsOf(invoice).runs.map((run) => run.text)).not.toContain('Paid in full');

    expect(invoice.redo()).toBe(0);
    expect(invoice.save()).toBe(withText);
    expect(runsOf(invoice).runs.map((run) => run.text)).toContain('Paid in full');

    // The same font can be used again after the document has been swapped by undo.
    invoice.undo();
    await invoice.addText(0, { x: 120, y: 340 }, 'Second try', STYLE);
    expect(await readTextIndependently(invoice.save())).toContain('Second try');
    invoice.close();
  });

  it('turns away text it cannot draw, leaving the document untouched', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = invoice.save();
    const revision = runsOf(invoice).revision;

    // Roboto has no Chinese. Poppins has Hindi letters, but they would be drawn unjoined.
    await expect(invoice.addText(0, { x: 120, y: 300 }, 'Paid 已付', STYLE)).rejects.toBeInstanceOf(
      UnsupportedCharactersError,
    );
    const hindi = invoice.addText(0, { x: 120, y: 300 }, 'नमस्ते', {
      ...STYLE,
      fontId: 'poppins',
    });
    await expect(hindi).rejects.toBeInstanceOf(UnsupportedCharactersError);
    await expect(invoice.addText(0, { x: 120, y: 300 }, '   ', STYLE)).rejects.toThrow('no text');
    await expect(invoice.addText(0, { x: 120, y: 300 }, 'Big', { ...STYLE, size: 4000 })).rejects.toThrow('points');
    await expect(invoice.addText(0, { x: 120, y: 300 }, 'Red', { ...STYLE, color: 'red' })).rejects.toThrow('colour');
    await expect(
      invoice.addText(0, { x: 120, y: 300 }, 'Odd', {
        ...STYLE,
        fontId: 'papyrus',
      }),
    ).rejects.toThrow();
    await expect(invoice.addText(7, { x: 120, y: 300 }, 'Nowhere', STYLE)).rejects.toThrow('no page');

    expect(invoice.save()).toBe(original);
    expect(runsOf(invoice).revision).toBe(revision);
    expect(invoice.history).toEqual({
      canUndo: false,
      canRedo: false,
      stateId: 0,
    });
    invoice.close();
  });

  it('refuses to add text to a page it cannot rewrite safely, and locks it', async () => {
    const layered = await openSample(SAMPLES.layeredTransparency);
    const original = layered.save();
    await expect(layered.addText(0, { x: 60, y: 60 }, 'Note', STYLE)).rejects.toBeInstanceOf(PageDamageError);
    expect(layered.save()).toBe(original);
    expect(layered.snapshot(0, 1, 1).locked).toBe(true);
    await expect(layered.addText(0, { x: 60, y: 90 }, 'Again', STYLE)).rejects.toBeInstanceOf(PageDamageError);
    expect(layered.history.canUndo).toBe(false);
    layered.close();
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
      const size = session.pageSizes[0];
      await session.addText(0, { x: 100, y: 150 }, 'HHHHHHHH', {
        ...STYLE,
        size: 30,
        color: '#000000',
      });

      // The new ink is looked for in the picture of the page, since text on a
      // turned page is not offered for editing.
      const before = DocumentSession.open(engine, turned, loadFont);
      const was = new Uint8ClampedArray(before.snapshot(0, 1, 1).pixels);
      const shot = session.snapshot(0, 1, 1);
      const now = new Uint8ClampedArray(shot.pixels);
      let left = Infinity;
      let right = -Infinity;
      let top = Infinity;
      let bottom = -Infinity;
      for (let y = 0; y < shot.pixelHeight; y++) {
        for (let x = 0; x < shot.pixelWidth; x++) {
          const i = (y * shot.pixelWidth + x) * 4;
          if (Math.abs(now[i] - was[i]) + Math.abs(now[i + 1] - was[i + 1]) + Math.abs(now[i + 2] - was[i + 2]) < 60)
            continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      expect(shot.pixelWidth).toBe(Math.round(size.width));
      // Eight capital letters at 30 points: a wide, short strip sitting on the baseline at y = 150.
      expect(left).toBeGreaterThanOrEqual(100);
      expect(left).toBeLessThan(105);
      expect(bottom).toBeGreaterThan(146);
      expect(bottom).toBeLessThanOrEqual(151);
      expect(top).toBeGreaterThan(150 - 30);
      expect(top).toBeLessThan(150 - 15);
      expect(right - left).toBeGreaterThan(120);
      before.close();
      session.close();
    }
  });
});

describe('editing text that was added', () => {
  it('keeps the font it was added in, even for letters not used before', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addText(0, { x: 120, y: 300 }, 'Paid', {
      ...STYLE,
      fontId: 'playfair-display',
      italic: true,
    });

    // In the same sitting.
    let target = findRun(invoice, 'Paid');
    let outcome = await invoice.edit(0, target.run.id, target.revision, 'Paid by cheque');
    expect(outcome).toMatchObject({ font: 'original' });

    // And after the file has been saved and opened again.
    const saved = await reopen(invoice);
    target = findRun(saved, 'Paid by cheque');
    expect(target.run.fontId).toBe('playfair-display');
    outcome = await saved.edit(0, target.run.id, target.revision, 'Quartz & Wolf: £1,250 ünïcödé');
    expect(outcome).toMatchObject({
      font: 'original',
      substituteName: undefined,
    });

    const final = saved.save();
    expect(await readTextIndependently(final)).toContain('Quartz & Wolf: £1,250 ünïcödé');
    const names = await fontNamesIn(final);
    expect(names).toContain('PlayfairDisplay-Italic');
    expect([...names].some((name) => name.startsWith('Liberation'))).toBe(false);
    // No second copy of the font went into the file for the new letters.
    const fontSize = readFileSync(new URL('../public/fonts/PlayfairDisplay-Italic.ttf', import.meta.url)).length;
    expect(final.length).toBeLessThan(sampleBytes(SAMPLES.invoice).length + fontSize * 1.5);

    // Characters the font lacks still fall back to a substitute.
    target = findRun(saved, 'Quartz & Wolf: £1,250 ünïcödé');
    await expect(saved.edit(0, target.run.id, target.revision, 'Quartz 已付')).rejects.toBeInstanceOf(
      UnsupportedCharactersError,
    );
    saved.close();
    invoice.close();
  });

  it('draws the new letters as real shapes, not blanks', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addText(0, { x: 120, y: 300 }, 'Paid', {
      ...STYLE,
      size: 24,
      color: '#000000',
    });
    const saved = await reopen(invoice);
    const target = findRun(saved, 'Paid');
    await saved.edit(0, target.run.id, target.revision, 'WXYZ');

    // The same four letters added outright must look the same as the edited ones.
    const direct = await openSample(SAMPLES.invoice);
    await direct.addText(0, { x: 120, y: 300 }, 'WXYZ', {
      ...STYLE,
      size: 24,
      color: '#000000',
    });
    const edited = new Uint8ClampedArray(saved.snapshot(0, 2, 1).pixels);
    const added = new Uint8ClampedArray(direct.snapshot(0, 2, 1).pixels);
    let different = 0;
    for (let i = 0; i < edited.length; i += 4) if (Math.abs(edited[i] - added[i]) > 40) different++;
    expect(different).toBeLessThan(20);
    direct.close();
    saved.close();
    invoice.close();
  });
});

describe('moving text', () => {
  it('knows the text it added from the text the PDF came with', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addText(0, { x: 120, y: 300 }, 'Paid in full', STYLE);
    expect(findRun(invoice, 'Paid in full').run).toMatchObject({ added: true, movable: true });
    expect(findRun(invoice, 'Invoice').run).toMatchObject({ added: false });

    // The label is saved in the file, and survives the text being edited.
    const saved = await reopen(invoice);
    const target = findRun(saved, 'Paid in full');
    expect(target.run.added).toBe(true);
    await saved.edit(0, target.run.id, target.revision, 'Paid on 2 April');
    const again = await reopen(saved);
    expect(findRun(again, 'Paid on 2 April').run).toMatchObject({ added: true, movable: true, fontId: 'roboto' });
    expect(runsOf(again).runs.filter((run) => run.added)).toHaveLength(1);
    again.close();
    saved.close();
    invoice.close();
  });

  it('moves added text by the distance asked, and nothing else', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addText(0, { x: 120, y: 300 }, 'Paid in full', STYLE);
    const before = findRun(invoice, 'Paid in full');
    const others = runsOf(invoice).runs.filter((run) => run.text !== 'Paid in full');

    await invoice.move(0, before.run.id, before.revision, { dx: 85.5, dy: -40.25 });
    const after = findRun(invoice, 'Paid in full').run;
    expect(after.x - before.run.x).toBeCloseTo(85.5, 1);
    expect(after.baseline - before.run.baseline).toBeCloseTo(-40.25, 1);
    expect(after).toMatchObject({ added: true, fontId: 'roboto', color: before.run.color });
    expect(after.fontSize).toBeCloseTo(before.run.fontSize, 3);
    const strip = ({ id: _id, ...rest }: (typeof others)[number]) => rest;
    expect(
      runsOf(invoice)
        .runs.filter((run) => run.text !== 'Paid in full')
        .map(strip),
    ).toEqual(others.map(strip));

    // The move is saved in the file, and is one step for undo.
    const saved = await reopen(invoice);
    expect(findRun(saved, 'Paid in full').run.baseline).toBeCloseTo(after.baseline, 1);
    saved.close();
    expect(invoice.undo()).toBe(0);
    expect(findRun(invoice, 'Paid in full').run.baseline).toBeCloseTo(before.run.baseline, 1);
    invoice.close();
  });

  it('moves a line the PDF came with', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = invoice.save();
    const before = findRun(invoice, 'Invoice');
    expect(before.run.movable).toBe(true);
    await invoice.move(0, before.run.id, before.revision, { dx: 30, dy: 12 });
    const after = findRun(invoice, 'Invoice').run;
    expect(after.x - before.run.x).toBeCloseTo(30, 1);
    expect(after.baseline - before.run.baseline).toBeCloseTo(12, 1);
    expect(after).toMatchObject({ family: 'serif', bold: true, added: false });
    expect(await readTextIndependently(invoice.save())).toContain('Invoice');

    invoice.undo();
    expect(invoice.save()).toBe(original);
    invoice.close();
  });

  it('leaves alone a line that shares its place in the file with other text', async () => {
    // In this file the degree and its year are one object, though they read as two lines.
    const resume = await openSample(SAMPLES.resume);
    const original = resume.save();
    const year = findRun(resume, '2020');
    expect(year.run).toMatchObject({ editable: true, movable: false });
    await expect(resume.move(0, year.run.id, year.revision, { dx: 10, dy: 10 })).rejects.toThrow('cannot be moved');
    expect(resume.save()).toBe(original);
    expect(runsOf(resume).revision).toBe(year.revision);
    expect(resume.history.canUndo).toBe(false);
    resume.close();
  });

  it('refuses a move made against an old version of the page', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const target = findRun(invoice, 'Invoice');
    await invoice.move(0, target.run.id, target.revision, { dx: 5, dy: 5 });
    await expect(invoice.move(0, target.run.id, target.revision, { dx: 5, dy: 5 })).rejects.toBeInstanceOf(
      StalePageError,
    );
    invoice.close();
  });

  it('refuses to move text on a page it cannot rewrite safely, and locks it', async () => {
    const layered = await openSample(SAMPLES.layeredTransparency);
    const original = layered.save();
    const target = runsOf(layered);
    const line = target.runs.find((run) => run.movable)!;
    await expect(layered.move(0, line.id, target.revision, { dx: 20, dy: 20 })).rejects.toBeInstanceOf(
      PageDamageError,
    );
    expect(layered.save()).toBe(original);
    const locked = layered.snapshot(0, 1, 1);
    expect(locked.locked).toBe(true);
    expect(locked.runs.some((run) => run.movable)).toBe(false);
    layered.close();
  });
});
