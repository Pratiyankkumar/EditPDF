import { describe, expect, it } from 'vitest';
import { UnsupportedCharactersError } from '../src/pdf/edit.ts';
import type { RunView } from '../src/pdf/protocol.ts';
import { DocumentSession } from '../src/pdf/session.ts';
import { findRun, loadEngine, loadFont, openSample, readTextIndependently, runsOf, SAMPLES } from './helpers.ts';

const RED = '#dc2626';
const RED_CSS = 'rgba(220, 38, 38, 1.000)';

const rightEdge = (run: RunView) => run.x + run.width;

async function reopen(session: DocumentSession): Promise<DocumentSession> {
  return DocumentSession.open(await loadEngine(), session.save().slice(), loadFont);
}

describe('changing how a line looks', () => {
  it('gives a line another colour, in the font it already has', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Acme Design Studio');
    const outcome = await invoice.edit(0, run.id, revision, 'Acme Design Studio', { color: RED });
    expect(outcome).toMatchObject({ font: 'original', missingCharacters: [] });

    const after = findRun(invoice, 'Acme Design Studio').run;
    expect(after.color).toBe(RED_CSS);
    // Nothing else about it has changed.
    expect(after.fontId).toBeUndefined();
    expect(after).toMatchObject({ family: run.family, bold: run.bold, italic: run.italic });
    expect(after.x).toBeCloseTo(run.x, 1);
    expect(after.baseline).toBeCloseTo(run.baseline, 1);
    expect(after.width).toBeCloseTo(run.width, 1);
    expect(after.fontSize).toBeCloseTo(run.fontSize, 2);

    // The colour is in the file, not only in this session.
    const reopened = await reopen(invoice);
    expect(findRun(reopened, 'Acme Design Studio').run.color).toBe(RED_CSS);
    reopened.close();
    invoice.close();
  });

  it('makes a line larger or smaller on the baseline it had', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, run.id, revision, 'Acme Design Studio', { size: 20 });

    const larger = findRun(invoice, 'Acme Design Studio');
    expect(larger.run.fontSize).toBeCloseTo(20, 2);
    // The ink of the first letter starts a hair further in at a larger size, as its own margin grows too.
    expect(larger.run.x).toBeCloseTo(run.x, 0);
    expect(larger.run.baseline).toBeCloseTo(run.baseline, 1);
    expect(larger.run.width / run.width).toBeCloseTo(20 / run.fontSize, 1);
    expect(larger.run.fontId).toBeUndefined();

    await invoice.edit(0, larger.run.id, larger.revision, 'Acme Design Studio', { size: 6 });
    const smaller = findRun(invoice, 'Acme Design Studio').run;
    expect(smaller.fontSize).toBeCloseTo(6, 2);
    expect(smaller.x).toBeCloseTo(run.x, 0);
    expect(smaller.baseline).toBeCloseTo(run.baseline, 1);
    expect(await readTextIndependently(invoice.save())).toContain('Acme Design Studio');
    invoice.close();
  });

  it('sets a line in one of the editor’s fonts, with its weight and slant', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Acme Design Studio');
    const outcome = await invoice.edit(0, run.id, revision, 'Acme Design Studio', {
      font: { fontId: 'roboto', bold: true, italic: true },
    });
    expect(outcome).toMatchObject({ font: 'chosen', missingCharacters: [] });

    const after = findRun(invoice, 'Acme Design Studio').run;
    expect(after).toMatchObject({ fontId: 'roboto', bold: true, italic: true, color: run.color });
    // It starts where it did, give or take how far in each font draws its first letter.
    expect(Math.abs(after.x - run.x)).toBeLessThan(1.5);
    expect(after.baseline).toBeCloseTo(run.baseline, 1);
    expect(after.fontSize).toBeCloseTo(run.fontSize, 2);
    // It is text the PDF came with, in new clothes, and not text the editor added.
    expect(after.added).toBe(false);

    const reopened = await reopen(invoice);
    expect(findRun(reopened, 'Acme Design Studio').run).toMatchObject({ fontId: 'roboto', bold: true, italic: true });
    expect(await readTextIndependently(reopened.save())).toContain('Acme Design Studio');
    reopened.close();
    invoice.close();
  });

  it('changes the words and the look in one step', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Invoice');
    // The heading's own font has only the letters of "Invoice". A chosen font draws the rest, with no stand-in.
    const outcome = await invoice.edit(0, run.id, revision, 'Invoice Quartz', {
      font: { fontId: 'caveat', bold: false, italic: false },
      size: 30,
      color: RED,
    });
    expect(outcome).toMatchObject({ font: 'chosen', missingCharacters: [] });
    expect(outcome.substituteName).toBeUndefined();

    const after = findRun(invoice, 'Invoice Quartz').run;
    expect(after).toMatchObject({ fontId: 'caveat', bold: false, color: RED_CSS });
    expect(after.fontSize).toBeCloseTo(30, 2);
    expect(after.baseline).toBeCloseTo(run.baseline, 1);
    expect(await readTextIndependently(invoice.save())).toContain('Invoice Quartz');

    // One step back, and it is as the PDF had it.
    expect(invoice.undo()).toBe(0);
    const undone = findRun(invoice, 'Invoice').run;
    expect(undone).toMatchObject({ color: run.color, bold: run.bold });
    expect(undone.fontId).toBeUndefined();
    expect(undone.fontSize).toBeCloseTo(run.fontSize, 2);
    invoice.close();
  });

  it('keeps a right-aligned line on its right edge as it grows', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, '$5,410.00');
    expect(run.anchor).toBe('right');
    await invoice.edit(0, run.id, revision, '$5,410.00', { size: run.fontSize * 1.5 });

    const larger = findRun(invoice, '$5,410.00');
    expect(rightEdge(larger.run)).toBeCloseTo(rightEdge(run), 1);
    expect(larger.run.x).toBeLessThan(run.x - 5);

    await invoice.edit(0, larger.run.id, larger.revision, '$5,410.00', {
      font: { fontId: 'liberation-mono', bold: true, italic: false },
    });
    const mono = findRun(invoice, '$5,410.00').run;
    expect(rightEdge(mono)).toBeCloseTo(rightEdge(run), 1);
    expect(mono.fontId).toBe('liberation-mono');
    invoice.close();
  });

  it('restyles a line stored as several fragments as one', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Northwind Traders Ltd');
    await invoice.edit(0, run.id, revision, 'Northwind Traders Ltd', { size: 16, color: RED });

    const runs = runsOf(invoice).runs.filter((candidate) => candidate.text.includes('Northwind'));
    expect(runs).toHaveLength(1);
    expect(runs[0].text).toBe('Northwind Traders Ltd');
    expect(runs[0].color).toBe(RED_CSS);
    expect(runs[0].fontSize).toBeCloseTo(16, 2);
    expect(runs[0].x).toBeCloseTo(run.x, 0);
    invoice.close();
  });

  it('keeps the gaps between words in a font that has no space, at the new size', async () => {
    const resume = await openSample(SAMPLES.resume);
    const { revision, run } = findRun(resume, 'Reduced cloud spend by thirty percent.');
    const size = run.fontSize * 1.4;
    const outcome = await resume.edit(0, run.id, revision, 'Reduced cloud spend by thirty percent.', {
      size,
      color: RED,
    });
    expect(outcome.font).toBe('original');

    // The line is read back as the same words, which it would not be had they run together or drifted apart.
    const after = findRun(resume, 'Reduced cloud spend by thirty percent.').run;
    expect(after.color).toBe(RED_CSS);
    expect(after.fontSize).toBeCloseTo(size, 2);
    expect(after.x).toBeCloseTo(run.x, 0);
    expect(after.width / run.width).toBeCloseTo(1.4, 1);
    expect(await readTextIndependently(resume.save())).toContain('Reduced cloud spend by thirty percent.');
    resume.close();
  });

  it('leaves alone the other text stored with the line', async () => {
    const resume = await openSample(SAMPLES.resume);
    const yearBefore = findRun(resume, '2020').run;
    const { revision, run } = findRun(resume, ', National Institute of Technology');
    await resume.edit(0, run.id, revision, ', National Institute of Technology', {
      font: { fontId: 'liberation-serif', bold: false, italic: true },
      size: run.fontSize * 1.2,
      color: RED,
    });

    const after = findRun(resume, ', National Institute of Technology').run;
    expect(after).toMatchObject({ fontId: 'liberation-serif', italic: true, color: RED_CSS });
    const yearAfter = findRun(resume, '2020').run;
    expect(yearAfter.color).toBe(yearBefore.color);
    expect(yearAfter.fontId).toBeUndefined();
    expect(yearAfter.fontSize).toBeCloseTo(yearBefore.fontSize, 2);
    expect(yearAfter.x).toBeCloseTo(yearBefore.x, 1);
    expect(yearAfter.baseline).toBeCloseTo(yearBefore.baseline, 1);
    expect(yearAfter.width).toBeCloseTo(yearBefore.width, 1);
    resume.close();
  });

  it('restyles text the editor added, which stays the editor’s own', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    await invoice.addText(0, { x: 120, y: 500 }, 'Paid in full', {
      fontId: 'roboto',
      bold: false,
      italic: false,
      size: 14,
      color: '#000000',
    });
    const { revision, run } = findRun(invoice, 'Paid in full');
    await invoice.edit(0, run.id, revision, 'Paid in full', {
      font: { fontId: 'playfair-display', bold: true, italic: false },
      size: 22,
      color: RED,
    });

    const after = findRun(invoice, 'Paid in full').run;
    expect(after).toMatchObject({ fontId: 'playfair-display', bold: true, color: RED_CSS, added: true, movable: true });
    expect(after.fontSize).toBeCloseTo(22, 2);
    expect(after.x).toBeCloseTo(run.x, 0);
    expect(after.baseline).toBeCloseTo(run.baseline, 1);
    invoice.close();
  });

  it('falls back to the upright style of a font that has no slanted one', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const { revision, run } = findRun(invoice, 'Acme Design Studio');
    await invoice.edit(0, run.id, revision, 'Acme Design Studio', {
      font: { fontId: 'caveat', bold: true, italic: true },
    });
    expect(findRun(invoice, 'Acme Design Studio').run).toMatchObject({ fontId: 'caveat', bold: true, italic: false });
    invoice.close();
  });

  it('turns away a look it cannot give, leaving the document untouched', async () => {
    const invoice = await openSample(SAMPLES.invoice);
    const original = invoice.save();
    const { revision, run } = findRun(invoice, 'Acme Design Studio');
    const edit = (text: string, restyle: Parameters<DocumentSession['edit']>[4]) =>
      invoice.edit(0, run.id, revision, text, restyle);

    // Roboto has no Chinese, and no font here joins the letters of Hindi.
    await expect(edit('Acme 已付', { font: { fontId: 'roboto', bold: false, italic: false } })).rejects.toBeInstanceOf(
      UnsupportedCharactersError,
    );
    await expect(edit('नमस्ते', { font: { fontId: 'poppins', bold: false, italic: false } })).rejects.toBeInstanceOf(
      UnsupportedCharactersError,
    );
    await expect(edit('Acme', { font: { fontId: 'papyrus', bold: false, italic: false } })).rejects.toThrow('no font');
    await expect(edit('Acme', { size: 4000 })).rejects.toThrow('points');
    await expect(edit('Acme', { size: Number.NaN })).rejects.toThrow('points');
    await expect(edit('Acme', { color: 'red' })).rejects.toThrow('colour');

    expect(invoice.save()).toBe(original);
    expect(runsOf(invoice).revision).toBe(revision);
    expect(invoice.history).toEqual({ canUndo: false, canRedo: false, stateId: 0 });
    // The line can still be edited afterwards.
    await edit('Acme Studio', { color: RED });
    expect(findRun(invoice, 'Acme Studio').run.color).toBe(RED_CSS);
    invoice.close();
  });
});
