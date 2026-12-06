# EditPDF

Edit the text in a PDF, in the browser. The file is never uploaded: all the work happens on the user's device, using PDFium compiled to WebAssembly.

## Run it

```bash
npm install
npm run dev
```

The site has two pages. `/` is the landing page (`index.html`, `src/landing`), and `/editor/` is the editor (`editor/index.html`, `src/App.tsx`). They are built separately, so the landing page does not download the PDF engine.

## Check it

```bash
npm test         # edits real PDFs and checks the saved files
npm run build    # type-checks, then builds the static site into dist/
npm run lint
```

`node scripts/edit-cli.ts <in.pdf> --list` prints the editable lines of a PDF, and
`node scripts/edit-cli.ts <in.pdf> <out.pdf> "<line text>" "<new text>"` applies one edit, using the same code as the app.

## How an edit works

1. Text is stored in a PDF as scattered fragments. `src/pdf/analysis.ts` regroups them into lines the user can click, and guesses from the surrounding lines whether each one is left-aligned, right-aligned or centred, so that an edited price stays lined up with its column.
2. `src/pdf/edit.ts` rewrites a line in its original font when that font can draw the new text. PDFs usually embed only the letters they use, so when a letter is missing the line is redrawn in the closest Liberation font instead.
3. `src/pdf/session.ts` ties this to one open document, and `src/pdf/worker.ts` runs it in a Web Worker so the page stays responsive.
4. Saving an edit means PDFium rewrites the whole page, and on some PDFs that changes how other things on the page look (see-through shapes turning solid, for one). So after every edit the session reads the page back from the saved bytes and compares it with how it looked before (`src/pdf/compare.ts`). If anything away from the edited text differs, the edit is undone and refused, and the text of that page is locked.
5. Undo keeps a copy of the whole document from before each edit (up to 256 MB in total), so undoing gives back exactly the earlier file; undoing everything gives back the original file byte for byte.

## Licence

EditPDF is released under the MIT licence (`LICENSE`).

The substitute fonts in `public/fonts` are the Liberation fonts, under the SIL Open Font License (`public/fonts/LICENSE.txt`).
