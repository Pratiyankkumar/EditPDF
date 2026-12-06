import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createEngine, type Engine } from '../src/pdf/engine.ts';
import type { FontLoader } from '../src/pdf/fonts.ts';
import type { RunView } from '../src/pdf/protocol.ts';
import { DocumentSession } from '../src/pdf/session.ts';

const require = createRequire(import.meta.url);
const projectFile = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

let enginePromise: Promise<Engine> | undefined;

export function loadEngine(): Promise<Engine> {
  if (!enginePromise) {
    const wasm = readFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm'));
    enginePromise = createEngine(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  }
  return enginePromise;
}

export const loadFont: FontLoader = async (fileName) =>
  new Uint8Array(readFileSync(projectFile(`public/fonts/${fileName}`)));

export const SAMPLES = {
  invoice: 'public/samples/invoice.pdf',
  resume: 'public/samples/resume.pdf',
  oneLine: 'tests/fixtures/openoffice-dummy.pdf',
  taxForm: 'tests/fixtures/irs-w9.pdf',
  justified: 'tests/fixtures/justified.pdf',
  layeredTransparency: 'tests/fixtures/layered-transparency.pdf',
} as const;

export async function openSample(path: string): Promise<DocumentSession> {
  const engine = await loadEngine();
  return DocumentSession.open(engine, new Uint8Array(readFileSync(projectFile(path))), loadFont);
}

/** The editable text on a page, as the interface would receive it. */
export function runsOf(session: DocumentSession, pageIndex = 0): { revision: number; runs: RunView[] } {
  const snapshot = session.snapshot(pageIndex, 1, 1);
  return { revision: snapshot.revision, runs: snapshot.runs };
}

export function findRun(session: DocumentSession, text: string, pageIndex = 0): { revision: number; run: RunView } {
  const { revision, runs } = runsOf(session, pageIndex);
  const run = runs.find((candidate) => candidate.text === text);
  if (!run) {
    throw new Error(`No run reads ${JSON.stringify(text)}. Runs: ${JSON.stringify(runs.map((r) => r.text))}`);
  }
  return { revision, run };
}

/** Reads a page's text with pdf.js, an engine independent of the one doing the editing. */
export async function readTextIndependently(pdf: Uint8Array, pageIndex = 0): Promise<string> {
  const loadingTask = getDocument({ data: pdf.slice(), verbosity: 0 });
  const document = await loadingTask.promise;
  const page = await document.getPage(pageIndex + 1);
  const content = await page.getTextContent();
  const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
  await loadingTask.destroy();
  return text.replace(/\s+/g, ' ');
}
