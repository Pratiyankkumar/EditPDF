// Developer tool: applies one edit from the command line, using the same code as the app.
//
//   node scripts/edit-cli.ts <in.pdf> --list [page]
//   node scripts/edit-cli.ts <in.pdf> <out.pdf> <exact run text> <new text> [page]
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createEngine } from '../src/pdf/engine.ts';
import { DocumentSession, PageDamageError } from '../src/pdf/session.ts';

const require = createRequire(import.meta.url);
const [input, second, third, fourth, fifth] = process.argv.slice(2);
if (!input || !second) {
  console.error('Usage: node scripts/edit-cli.ts <in.pdf> --list [page]');
  console.error('       node scripts/edit-cli.ts <in.pdf> <out.pdf> <exact run text> <new text> [page]');
  process.exit(1);
}

const wasm = readFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm'));
const engine = await createEngine(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
const fontDirectory = fileURLToPath(new URL('../public/fonts/', import.meta.url));
const session = DocumentSession.open(
  engine,
  new Uint8Array(readFileSync(input)),
  async (fileName) => new Uint8Array(readFileSync(fontDirectory + fileName)),
);

if (second === '--list') {
  const pageIndex = Number(third ?? 0);
  for (const run of session.snapshot(pageIndex, 1, 1).runs) {
    const style = `${run.family}${run.bold ? ' bold' : ''}${run.italic ? ' italic' : ''}`;
    const alignment = run.anchor === 'left' ? '' : run.anchor === 'right' ? ', right-aligned' : ', centred';
    console.log(
      `${run.editable ? ' ' : '!'} [${run.id}] ${JSON.stringify(run.text)}  (${style}, ${run.fontSize.toFixed(1)}pt${alignment})`,
    );
  }
} else {
  if (third === undefined || fourth === undefined) {
    console.error('Give the exact text of the run to change, then the new text.');
    process.exit(1);
  }
  const pageIndex = Number(fifth ?? 0);
  const snapshot = session.snapshot(pageIndex, 1, 1);
  const run = snapshot.runs.find((candidate) => candidate.text === third);
  if (!run) {
    console.error(`No run on page ${pageIndex + 1} reads ${JSON.stringify(third)}. Use --list to see them.`);
    process.exit(2);
  }
  const outcome = await session.edit(pageIndex, run.id, snapshot.revision, fourth).catch((error: unknown) => {
    if (!(error instanceof PageDamageError)) throw error;
    console.error(
      `Not edited: saving this change would alter other parts of page ${pageIndex + 1} ` +
        `(${error.changedPixels} pixels away from the text came out different).`,
    );
    process.exit(3);
  });
  writeFileSync(second, session.save());
  console.log(
    `${JSON.stringify(third)} -> ${JSON.stringify(fourth)}: ${outcome.font} font` +
      (outcome.substituteName ? ` (${outcome.substituteName}, missing ${outcome.missingCharacters.join('')})` : ''),
  );
}
session.close();
