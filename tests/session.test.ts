import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UnsupportedCharactersError } from '../src/pdf/edit.ts';
import { PdfOpenError } from '../src/pdf/engine.ts';
import { DocumentSession, PageDamageError, StalePageError } from '../src/pdf/session.ts';
import { findRun, loadEngine, loadFont, openSample, readTextIndependently, runsOf, SAMPLES } from './helpers.ts';

describe('reading lines of text', () => {
  it('joins fragments of one line into a single run', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const texts = runsOf(invoice).runs.map((run) => run.text);
    // Stored in the file as "Northwind ", "T" and "raders Ltd".
    expect(texts).toContain('Northwind Traders Ltd');
    expect(texts).toContain('Invoice number INV-2041 · Issued 14 March 2026');
    invoice.close();

    const oneLine = await openSample(SAMPLES.oneLine);
    // Stored in the file as six fragments.
    expect(runsOf(oneLine).runs.map((run) => run.text)).toEqual(['Dummy PDF file']);
    oneLine.close();
  });

  it('keeps table cells and far-apart text as separate runs', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const texts = runsOf(invoice).runs.map((run) => run.text);
    expect(texts).toContain('Website redesign');
    expect(texts.filter((text) => text === '$4,200.00')).toHaveLength(2);
    invoice.close();

    const resume = await openSample(SAMPLES.resume);
    const resumeTexts = runsOf(resume).runs.map((run) => run.text);
    // One object in the file, with a wide gap before the year.
    expect(resumeTexts).toContain(', National Institute of Technology');
    expect(resumeTexts).toContain('2020');
    resume.close();
  });

  it('describes the style of each run', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const heading = findRun(invoice, 'Invoice').run;
    expect(heading).toMatchObject({ family: 'serif', bold: true, italic: false, editable: true });
    expect(heading.color).toBe('rgba(11, 79, 108, 1.000)');
    const body = findRun(invoice, 'Acme Design Studio').run;
    expect(body).toMatchObject({ family: 'sans', bold: false });
    invoice.close();
  });
});

describe('editing text', () => {
  it('keeps the original font when it can draw the new text', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Acme Design Studio');
    const outcome = await invoice.edit(0, run.id, revision, 'Design Studio Acme');
    expect(outcome).toMatchObject({ font: 'original', missingCharacters: [] });

    const texts = runsOf(invoice).runs.map((candidate) => candidate.text);
    expect(texts).toContain('Design Studio Acme');
    expect(texts).not.toContain('Acme Design Studio');

    const saved = await readTextIndependently(invoice.save());
    expect(saved).toContain('Design Studio Acme');
    expect(saved).not.toContain('Acme Design Studio');
    invoice.close();
  });

  it('edits a line stored as several fragments', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Northwind Traders Ltd');
    await invoice.edit(0, run.id, revision, 'Northwind Lenders Ltd');

    const after = findRun(invoice, 'Northwind Lenders Ltd').run;
    expect(after.x).toBeCloseTo(run.x, 0);
    expect(after.baseline).toBeCloseTo(run.baseline, 1);
    expect(await readTextIndependently(invoice.save())).toContain('Northwind Lenders Ltd');
    invoice.close();
  });

  it('switches to a substitute font for characters the original font lacks', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Invoice');
    const outcome = await invoice.edit(0, run.id, revision, 'Invoice Quartz');
    expect(outcome.font).toBe('substitute');
    expect(outcome.substituteName).toBe('Liberation Serif Bold');
    expect(outcome.missingCharacters.sort()).toEqual(['Q', 'a', 'r', 't', 'u', 'z']);

    const after = findRun(invoice, 'Invoice Quartz').run;
    expect(after).toMatchObject({ family: 'serif', bold: true, color: run.color });
    expect(await readTextIndependently(invoice.save())).toContain('Invoice Quartz');
    invoice.close();
  });

  it('keeps word gaps in fonts that have no space character', async () => {
    const resume = await openSample(SAMPLES.resume);
    const { revision, run } = findRun(resume, 'Reduced cloud spend by thirty percent.');
    const outcome = await resume.edit(0, run.id, revision, 'Reduced cloud spend by forty percent.');
    expect(outcome.font).toBe('original');

    // The gaps are read back from where the words sit, so this fails if the words run together.
    const after = findRun(resume, 'Reduced cloud spend by forty percent.').run;
    expect(after.x).toBeCloseTo(run.x, 0);
    expect(await readTextIndependently(resume.save())).toContain('Reduced cloud spend by forty percent.');
    resume.close();
  });

  it('leaves the rest of a shared text object exactly where it was', async () => {
    const resume = await openSample(SAMPLES.resume);
    const yearBefore = findRun(resume, '2020').run;
    const { revision, run } = findRun(resume, ', National Institute of Technology');
    await resume.edit(0, run.id, revision, ', National Institute of Design');

    const yearAfter = findRun(resume, '2020').run;
    expect(yearAfter.x).toBeCloseTo(yearBefore.x, 1);
    expect(yearAfter.baseline).toBeCloseTo(yearBefore.baseline, 1);
    expect(yearAfter.width).toBeCloseTo(yearBefore.width, 1);
    expect(runsOf(resume).runs.map((candidate) => candidate.text)).toContain(', National Institute of Design');
    resume.close();
  });

  it('keeps the text where it started when the stored text begins with spaces', async () => {
    const form = await openSample(SAMPLES.taxForm);
    const { revision, runs } = runsOf(form);
    // Stored in the file with leading spaces, so the object begins left of the first letter.
    const run = runs.find((candidate) => candidate.text.startsWith('Name of entity/individual.'));
    expect(run).toBeDefined();
    if (!run) return;
    await form.edit(0, run.id, revision, 'Name of person.');

    const after = findRun(form, 'Name of person.').run;
    expect(after.x).toBeCloseTo(run.x, 0);
    expect(after.baseline).toBeCloseTo(run.baseline, 1);
    form.close();
  });

  it('removes a run when its text is cleared', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = runsOf(invoice);
    const { revision, run } = findRun(invoice, 'London NW1 6XE');
    await invoice.edit(0, run.id, revision, '   ');

    const after = runsOf(invoice).runs.map((candidate) => candidate.text);
    expect(after).not.toContain('London NW1 6XE');
    expect(after).toHaveLength(before.runs.length - 1);
    invoice.close();
  });

  it('can edit the same run twice, and other runs afterwards', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    let target = findRun(invoice, 'Invoice');
    await invoice.edit(0, target.run.id, target.revision, 'Invoice Quartz');
    target = findRun(invoice, 'Invoice Quartz');
    await invoice.edit(0, target.run.id, target.revision, 'Tax Invoice 42');
    target = findRun(invoice, 'Website redesign');
    await invoice.edit(0, target.run.id, target.revision, 'Website design');

    const saved = await readTextIndependently(invoice.save());
    expect(saved).toContain('Tax Invoice 42');
    expect(saved).toContain('Website design');
    expect(saved).not.toContain('Quartz');
    invoice.close();
  });

  it('edits a multi-page form without disturbing other pages', async () => {
    const form = await openSample(SAMPLES.taxForm);
    expect(form.pageSizes).toHaveLength(6);
    const secondPageBefore = runsOf(form, 1).runs.map((run) => run.text);
    const { revision, run } = findRun(form, 'Request for Taxpayer');
    await form.edit(0, run.id, revision, 'Request for Taxes');

    const saved = form.save();
    expect(await readTextIndependently(saved)).toContain('Request for Taxes');
    form.close();

    const reopened = DocumentSession.open(await loadEngine(), saved, loadFont);
    expect(reopened.pageSizes).toHaveLength(6);
    expect(runsOf(reopened, 1).runs.map((candidate) => candidate.text)).toEqual(secondPageBefore);
    reopened.close();
  });
});

describe('keeping text aligned', () => {
  const rightEdge = (run: { x: number; width: number }) => run.x + run.width;
  const middle = (run: { x: number; width: number }) => run.x + run.width / 2;

  it('recognises columns of right-aligned text', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { runs } = runsOf(invoice);
    const prices = runs.filter((run) => run.text.startsWith('$'));
    expect(prices).toHaveLength(7);
    expect(prices.map((run) => run.anchor)).toEqual(Array(7).fill('right'));
    expect(findRun(invoice, 'Amount').run.anchor).toBe('right');
    // Ordinary lines, including the right-hand address block, grow to the right.
    for (const text of ['Invoice', 'Acme Design Studio', 'Payment due 28 March 2026', 'Website redesign', 'Total due']) {
      expect(findRun(invoice, text).run.anchor).toBe('left');
    }
    invoice.close();

    const resume = await openSample(SAMPLES.resume);
    expect(findRun(resume, '2020 – 2023').run.anchor).toBe('right');
    expect(findRun(resume, 'Reduced cloud spend by thirty percent.').run.anchor).toBe('left');
    resume.close();
  });

  it('treats every line of a justified paragraph as left-aligned', async () => {
    // Indented first lines and the tail of a line after a change of font both end at the
    // right margin without starting at the left one, which must not read as right-aligned.
    const paper = await openSample(SAMPLES.justified);
    const { runs } = runsOf(paper);
    expect(runs.map((run) => run.text)).toContain('A second bridge followed once the mills arrived. It was built further');
    expect(runs.map((run) => run.text)).toContain(', which remains a fair summary of it today. Both');
    expect(runs.filter((run) => run.anchor !== 'left').map((run) => run.text)).toEqual([]);
    paper.close();
  });

  it('grows right-aligned text to the left in the original font', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, runs } = runsOf(invoice);
    const run = runs.find((candidate) => candidate.text === '$850.00');
    expect(run).toBeDefined();
    if (!run) return;
    const outcome = await invoice.edit(0, run.id, revision, '$54,850.00');
    expect(outcome.font).toBe('original');

    const after = findRun(invoice, '$54,850.00').run;
    expect(rightEdge(after)).toBeCloseTo(rightEdge(run), 1);
    expect(after.x).toBeLessThan(run.x - 5);
    expect(after.anchor).toBe('right');
    invoice.close();
  });

  it('grows right-aligned text to the left in a substitute font', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, '$5,410.00');
    const outcome = await invoice.edit(0, run.id, revision, '$17,979.00');
    expect(outcome.font).toBe('substitute');

    const after = findRun(invoice, '$17,979.00').run;
    expect(rightEdge(after)).toBeCloseTo(rightEdge(run), 1);
    expect(after.x).toBeLessThan(run.x - 3);
    invoice.close();
  });

  it('grows right-aligned text to the left when words are placed one by one', async () => {
    const resume = await openSample(SAMPLES.resume);
    const { revision, run } = findRun(resume, '2020 – 2023');
    const outcome = await resume.edit(0, run.id, revision, '2020 – 2023 – 2020');
    expect(outcome.font).toBe('original');

    const after = findRun(resume, '2020 – 2023 – 2020').run;
    expect(rightEdge(after)).toBeCloseTo(rightEdge(run), 1);
    expect(after.x).toBeLessThan(run.x - 10);
    resume.close();
  });

  it('keeps centred text centred', async () => {
    const form = await openSample(SAMPLES.taxForm);
    const { revision, run } = findRun(form, 'Request for Taxpayer');
    expect(run.anchor).toBe('center');
    await form.edit(0, run.id, revision, 'Request');

    const after = findRun(form, 'Request').run;
    expect(middle(after)).toBeCloseTo(middle(run), 1);
    form.close();
  });
});

describe('undoing and redoing', () => {
  const textsOf = (session: DocumentSession, pageIndex = 0) => runsOf(session, pageIndex).runs.map((run) => run.text);

  it('takes edits back one at a time and reapplies them', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = textsOf(invoice);
    expect(invoice.history).toEqual({ canUndo: false, canRedo: false, stateId: 0 });
    expect(invoice.undo()).toBeUndefined();

    let target = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, target.run.id, target.revision, 'Design Studio Acme');
    const afterFirst = invoice.history.stateId;
    target = findRun(invoice, 'Website redesign');
    await invoice.edit(0, target.run.id, target.revision, 'Website design');
    const afterSecond = invoice.history.stateId;
    expect(new Set([0, afterFirst, afterSecond]).size).toBe(3);

    expect(invoice.undo()).toBe(0);
    expect(textsOf(invoice)).toContain('Design Studio Acme');
    expect(textsOf(invoice)).toContain('Website redesign');
    expect(invoice.history).toEqual({ canUndo: true, canRedo: true, stateId: afterFirst });

    expect(invoice.undo()).toBe(0);
    expect(textsOf(invoice)).toEqual(original);
    expect(invoice.history).toEqual({ canUndo: false, canRedo: true, stateId: 0 });

    expect(invoice.redo()).toBe(0);
    expect(invoice.redo()).toBe(0);
    expect(invoice.redo()).toBeUndefined();
    expect(textsOf(invoice)).toContain('Design Studio Acme');
    expect(textsOf(invoice)).toContain('Website design');
    expect(invoice.history).toEqual({ canUndo: true, canRedo: false, stateId: afterSecond });
    expect(await readTextIndependently(invoice.save())).toContain('Website design');
    invoice.close();
  });

  it('gives back the original file exactly when everything is undone', async () => {
    const original = new Uint8Array(readFileSync(new URL(`../${SAMPLES.invoice}`, import.meta.url)));
    const invoice = await openSample(SAMPLES.invoice);
    let target = findRun(invoice, 'Invoice');
    await invoice.edit(0, target.run.id, target.revision, 'Invoice Quartz');
    target = findRun(invoice, '$5,410.00');
    await invoice.edit(0, target.run.id, target.revision, '$15,410.00');
    expect(Buffer.from(invoice.save()).equals(Buffer.from(original))).toBe(false);

    invoice.undo();
    invoice.undo();
    expect(Buffer.from(invoice.save()).equals(Buffer.from(original))).toBe(true);
    invoice.close();
  });

  it('forgets undone edits once a new edit is made', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    let target = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, target.run.id, target.revision, 'Design Studio Acme');
    invoice.undo();
    target = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, target.run.id, target.revision, 'Acme Studio');

    expect(invoice.history).toMatchObject({ canUndo: true, canRedo: false });
    expect(invoice.redo()).toBeUndefined();
    expect(textsOf(invoice)).toContain('Acme Studio');
    invoice.close();
  });

  it('reports which page each step changed', async () => {
    const form = await openSample(SAMPLES.taxForm);
    const secondPageBefore = textsOf(form, 1);
    let target = findRun(form, 'Request for Taxpayer');
    await form.edit(0, target.run.id, target.revision, 'Request for Taxes');
    const { revision, runs } = runsOf(form, 1);
    const run = runs.find((candidate) => candidate.editable && candidate.text.length > 20);
    expect(run).toBeDefined();
    if (!run) return;
    await form.edit(1, run.id, revision, 'Changed on the second page');

    expect(form.undo()).toBe(1);
    expect(textsOf(form, 1)).toEqual(secondPageBefore);
    expect(textsOf(form)).toContain('Request for Taxes');
    expect(form.undo()).toBe(0);
    expect(textsOf(form)).toContain('Request for Taxpayer');
    expect(form.redo()).toBe(0);
    expect(form.redo()).toBe(1);
    expect(textsOf(form, 1)).toContain('Changed on the second page');
    form.close();
  });

  it('rejects an edit made against a page as it was before an undo', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    let target = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, target.run.id, target.revision, 'Design Studio Acme');
    target = findRun(invoice, 'Design Studio Acme');
    invoice.undo();

    await expect(invoice.edit(0, target.run.id, target.revision, 'Again')).rejects.toBeInstanceOf(StalePageError);
    invoice.close();
  });

  it('can use a substitute font again after an undo', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    let target = findRun(invoice, 'Invoice');
    await invoice.edit(0, target.run.id, target.revision, 'Invoice Quartz');
    invoice.undo();
    target = findRun(invoice, 'Invoice');
    const outcome = await invoice.edit(0, target.run.id, target.revision, 'Tax Invoice');
    expect(outcome.font).toBe('substitute');
    expect(await readTextIndependently(invoice.save())).toContain('Tax Invoice');
    invoice.close();
  });

  it('drops the oldest steps when the history outgrows its allowance', async () => {
    const engine = await loadEngine();
    const bytes = new Uint8Array(readFileSync(new URL(`../${SAMPLES.invoice}`, import.meta.url)));
    // Room for one copy of the document, but not two.
    const invoice = DocumentSession.open(engine, bytes, loadFont, { historyBytes: bytes.length * 1.5 });
    for (const [from, to] of [
      ['Acme Design Studio', 'Design Studio Acme'],
      ['Website redesign', 'Website design'],
      ['Logo refresh', 'Logo fresh'],
    ]) {
      const target = findRun(invoice, from);
      await invoice.edit(0, target.run.id, target.revision, to);
    }

    expect(invoice.undo()).toBe(0);
    expect(textsOf(invoice)).toContain('Logo refresh');
    expect(textsOf(invoice)).toContain('Website design');
    expect(invoice.history.canUndo).toBe(false);
    expect(invoice.undo()).toBeUndefined();
    invoice.close();
  });

  it('puts the document back when an edit fails part-way', async () => {
    // The engine's functions are declared read-only; this test swaps one out to force a failure.
    const engine = (await loadEngine()) as { FPDFPage_GenerateContent: (page: number) => boolean };
    const invoice = await openSample(SAMPLES.invoice);
    const original = textsOf(invoice);
    const target = findRun(invoice, 'Acme Design Studio');

    const generateContent = engine.FPDFPage_GenerateContent;
    engine.FPDFPage_GenerateContent = () => false;
    try {
      await expect(invoice.edit(0, target.run.id, target.revision, 'Design Studio Acme')).rejects.toThrow(
        'The page could not be rewritten',
      );
    } finally {
      engine.FPDFPage_GenerateContent = generateContent;
    }

    expect(textsOf(invoice)).toEqual(original);
    expect(invoice.history).toEqual({ canUndo: false, canRedo: false, stateId: 0 });
    const again = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, again.run.id, again.revision, 'Design Studio Acme');
    expect(textsOf(invoice)).toContain('Design Studio Acme');
    invoice.close();
  });
});

describe('protecting the rest of the page', () => {
  // In this file a red square is half see-through in a way the engine loses
  // when it rewrites the page: after any edit the saved square would be solid.
  it('refuses an edit that would change something else on the page, and changes nothing', async () => {
    const original = new Uint8Array(readFileSync(new URL(`../${SAMPLES.layeredTransparency}`, import.meta.url)));
    const shapes = await openSample(SAMPLES.layeredTransparency);
    const { revision, run } = findRun(shapes, 'Overlapping squares');

    const attempt = shapes.edit(0, run.id, revision, 'Overlapping shapes');
    await expect(attempt).rejects.toBeInstanceOf(PageDamageError);
    await attempt.catch((error: PageDamageError) => {
      // The square is 180 points wide and the check looks at 1.5 pixels per point.
      expect(error.changedPixels).toBe(270 * 270);
    });

    expect(shapes.history).toEqual({ canUndo: false, canRedo: false, stateId: 0 });
    expect(Buffer.from(shapes.save()).equals(Buffer.from(original))).toBe(true);
    expect(runsOf(shapes).runs.map((candidate) => candidate.text)).toContain('Overlapping squares');
    shapes.close();
  });

  it('locks the text of a page once an edit to it has been refused', async () => {
    const shapes = await openSample(SAMPLES.layeredTransparency);
    const first = shapes.snapshot(0, 1, 1);
    expect(first.locked).toBe(false);
    expect(first.runs.every((run) => run.editable)).toBe(true);
    await expect(shapes.edit(0, first.runs[0].id, first.revision, 'Changed')).rejects.toBeInstanceOf(PageDamageError);

    const after = shapes.snapshot(0, 1, 1);
    expect(after.locked).toBe(true);
    expect(after.runs.map((run) => run.text)).toEqual(first.runs.map((run) => run.text));
    expect(after.runs.some((run) => run.editable)).toBe(false);
    await expect(shapes.edit(0, after.runs[1].id, after.revision, 'Changed')).rejects.toBeInstanceOf(PageDamageError);
    shapes.close();
  });

  it('leaves pages that survive rewriting unlocked', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, run.id, revision, 'Design Studio Acme');
    const after = invoice.snapshot(0, 1, 1);
    expect(after.locked).toBe(false);
    expect(after.runs.some((candidate) => candidate.editable)).toBe(true);
    invoice.close();
  });
});

describe('refusing what cannot be done', () => {
  it('rejects characters no available font can draw, and changes nothing', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const before = runsOf(invoice);
    const { revision, run } = findRun(invoice, 'Invoice');

    const attempt = invoice.edit(0, run.id, revision, 'चालान');
    await expect(attempt).rejects.toBeInstanceOf(UnsupportedCharactersError);
    await attempt.catch((error: UnsupportedCharactersError) => {
      expect(error.characters).toContain('च');
    });

    const after = runsOf(invoice);
    expect(after.revision).toBe(before.revision);
    expect(after.runs.map((candidate) => candidate.text)).toEqual(before.runs.map((candidate) => candidate.text));
    invoice.close();
  });

  it('rejects an edit made against an out-of-date page', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, run.id, revision, 'Acme Studio');
    await expect(invoice.edit(0, run.id, revision, 'Again')).rejects.toBeInstanceOf(StalePageError);
    invoice.close();
  });

  it('reports files that are not PDFs', async () => {
    const engine = await loadEngine();
    const notPdf = new TextEncoder().encode('this is plain text, not a PDF');
    expect(() => DocumentSession.open(engine, notPdf, loadFont)).toThrowError(PdfOpenError);
    try {
      DocumentSession.open(engine, notPdf, loadFont);
    } catch (error) {
      expect((error as PdfOpenError).reason).toBe('invalid');
    }
  });
});
