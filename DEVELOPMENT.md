# Working on EditPDF

This is the guide for people changing the code. What EditPDF is and how to use it is in the [README](README.md).

EditPDF is a static site written in TypeScript with React, built by Vite. There is no server: all the work on a PDF happens on the user's device, using PDFium compiled to WebAssembly.

## Run it

It needs Node 22 or newer.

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

## How it goes online

The site is plain files, served by GitHub Pages. `.github/workflows/site.yml` does the work:

- On every pull request it runs the lint, the tests and the build.
- When a change reaches `main` it does the same, then puts the built site up. Nothing goes online if a check fails.

The site's address, `editpdf.website`, is set in the repository's Pages settings and not in the code. The build asks GitHub which folder the site is served from, and every link follows it: `/` on a domain of its own, or `/EditPDF/` on the free `github.io` address. To try the second on this machine:

```bash
npm run build -- --base /EditPDF/
npx vite preview --base /EditPDF/
```

The build is also given the site's full address, in `SITE_ORIGIN`. With it, the build writes `sitemap.xml` (the list of pages, for search engines) and `robots.txt` (which says where that list is). Add a page to `PAGES` in `vite.config.ts` when the site gets one.

`public/google050ade98bd565c8e.html` proves to Google Search Console that the site is ours. Search Console shows what people searched for to find the site. It reads nothing from visitors and puts nothing on the pages. Leave the file where it is: Google checks for it now and then, and stops showing the figures if it is gone.

## Counting visits

The site counts how many times it is opened, with [GoatCounter](https://www.goatcounter.com). The counter's address is `COUNTER_URL` in `src/visitNote.ts`, and the figures are read at that address by whoever holds the account.

- Each page calls `countVisit` once when it opens. That sends one short note: the page, the page the visitor came from, what follows the `?` in the address, and the width of the screen. The note is sent from `src/visits.ts` and put into words in `src/visitNote.ts`. No script of GoatCounter's is loaded, and no cookie is set.
- A copy of the site on `localhost` is not counted, and neither is a browser driven by a program, so running the site or its checks adds nothing to the figures.
- The landing page shows how many times it has been opened, beside the Product Hunt badge. It asks the counter for the number (`visitCount`), which can be a few hours old. For the counter to answer, "Allow adding visitor counts on your website" must be on in the GoatCounter settings. When it does not answer, as in a browser that blocks counters, the badge is left out.
- GoatCounter counts one visit for each page a device opens within eight hours. It is a count of visits, not of people, and the words on the page must not say more than that.

To stop counting, take the two `countVisit` calls and the `VisitCount` badge away, and say so in the README and on the landing page.

## The pictures of the editor

Three pictures show the editor at work, and all three are made by scripts, so they can be made again when the editor changes how it looks:

- `docs/demo.gif`, the recording at the top of the README.
- `src/landing/editor-screenshot.webp`, the screenshot on the landing page.
- `public/share.png`, the picture shown when a link to the site is shared. The pages point to it by its full address, which the build is given by GitHub in `SITE_ORIGIN`, so it follows the site if the address changes.

```bash
npm install --no-save playwright-core   # once; it drives Chrome and is not one of the project's packages
npm run dev                              # in another window
node scripts/pictures/demo.mjs           # the recording, about 40 seconds
node scripts/pictures/stills.mjs         # the screenshot and the share picture
```

Chrome, `ffmpeg` and `cwebp` must be installed. If the site is not at `http://localhost:5173`, say where it is: `SITE=http://localhost:5183 node scripts/pictures/demo.mjs`.

The scripts use the editor as a person would, with the sample invoice. What is done to it is in `scripts/pictures/story.mjs`, a step at a time, and both scripts play from it. A browser run by a script draws no pointer, so the recording draws its own. When a button is renamed or a step no longer makes sense, the script stops and says which thing it could not find.

## How an edit works

1. Text is stored in a PDF as scattered fragments. `src/pdf/analysis.ts` regroups them into lines the user can click, and guesses from the surrounding lines whether each one is left-aligned, right-aligned or centred, so that an edited price stays lined up with its column.
2. `src/pdf/edit.ts` rewrites a line in its original font when that font can draw the new text. PDFs usually embed only the letters they use, so when a letter is missing the line is redrawn in the closest Liberation font instead.
3. `src/pdf/session.ts` ties this to one open document, and `src/pdf/worker.ts` runs it in a Web Worker so the page stays responsive.
4. Saving an edit means PDFium rewrites the whole page, and on some PDFs that changes how other things on the page look (see-through shapes turning solid, for one). So after every edit the session reads the page back from the saved bytes and compares it with how it looked before (`src/pdf/compare.ts`). If anything away from the edited text differs, the edit is undone and refused, and the text of that page is locked.
5. Undo keeps a copy of the whole document from before each edit (up to 256 MB in total), so undoing gives back exactly the earlier file; undoing everything gives back the original file byte for byte.

## How changing a line's look works

While a line is being edited, the font, size, bold, italic and colour controls in the toolbar act on that line.

1. `src/lineStyle.ts` holds the look of a line: its font, weight, slant, size and colour. The font is `null` while the line is in a font the PDF brought with it, which the font menu shows as Original font. `App.tsx` keeps the look chosen for the line being edited (`lineEdit`), the toolbar changes it, and `src/components/RunEditor.tsx` shows the line that way as it is typed.
2. When the edit is kept, only what differs from the line's first look is sent with it (`restyleBetween`). A line whose look was left alone is edited exactly as before.
3. In `src/pdf/edit.ts` a chosen font takes the place of the stand-in font of step 2 above, and must be able to draw every letter of the line. A new size is made by scaling the text's own matrix, which works whatever font the line is in and leaves its baseline where it was. A new colour is set as the text's fill colour. A line aligned right or centred stays on its edge or its middle.
4. The PDF's own fonts come without a bold or an italic. So turning either on for a line still in its original font moves it to the editor's closest font (Liberation Sans, Serif or Mono), and the font menu says so.
5. A press on the font, size or colour controls must not end the edit, as a press anywhere else does. So the field does not finish when it loses the keyboard: it finishes on a press outside itself and outside those controls, and takes the keyboard back once a choice is made.

## How adding text works

The Add text tool puts a new line of text on top of a page, in a chosen font, size and colour.

1. `src/pdf/catalogue.ts` lists the fonts on offer: ten families, 38 font files, all in `public/fonts`. The same list feeds the font menu and the PDF code.
2. While it is typed, the text is shown on the page in the real font (`src/webFonts.ts`, `src/components/NewTextEditor.tsx`), at the spot and size it will have once saved.
3. `src/pdf/add.ts` embeds the font file in the PDF and places the text. It is written upright as the reader sees the page, even when the page is stored sideways. Each font style used adds its whole file to the PDF, from about 80 KB to 800 KB.
4. The change then goes through the same save, read back and compare step as an edit, and the same undo history. A page that cannot be rewritten safely refuses added text too.
5. Added text can be edited afterwards like any other line, and keeps its font: a font the editor embedded itself is recognised by name and size, and is known to hold every letter of its file.

Only writing that runs left to right with unjoined letters is supported. Text in scripts that join or reorder their letters, such as Hindi or Arabic, is turned away rather than drawn wrongly.

## How moving text works

Any line can be dragged to another place on its page, in either tool. New text can also be dragged by the handle beside it while it is still being typed.

1. `src/components/drag.ts` follows the pointer from a press until it is let go. A press that travels less than a few pixels stays an ordinary click, which edits the line.
2. While a line is dragged, a picture of it follows the pointer (`src/components/RunGhost.tsx`). Nothing in the PDF changes until it is dropped.
3. `src/pdf/move.ts` then shifts the line's text objects by the distance dragged. The text itself, and its font, are untouched.
4. The move goes through the same save, read back and compare step as an edit, with two parts of the page left out of the comparison: where the line was, and where it is now. It is one step in the undo history.
5. Text added with the editor is labelled in the PDF (a marked-content tag, `EditPDFText`). That is how it is still known as the editor's own after the file is saved and opened again, so it stays within reach while the Add text tool is on.

With the keyboard, Alt and an arrow key move the line in focus by one point, or by ten with Shift.

A line that the file stores together with other text, in a single text object, cannot be moved on its own yet. It can still be edited.

## How adding images works

An image file can be dropped on a page, or picked with the Add image button, which puts it in the middle of the part of the page in view. It goes in at its own size, or scaled down to half the page if it is larger.

1. `src/imageFiles.ts` reads the file in the browser. A photo (JPEG, WebP or AVIF with no see-through parts) is redrawn and kept as a JPEG, which is small. Anything else, such as a logo, a screenshot or a signature, is kept as exact pixels with its see-through parts. The longest side is cut down to 2,400 pixels. Because the image is always redrawn, details stored inside a photo's file, such as where it was taken, do not go into the PDF.
2. `src/pdf/image.ts` puts it on top of the page as an image object, upright as the reader sees the page, even when the page is stored sideways. A JPEG is stored as it is, and pixels are stored packed without loss. The object is labelled `EditPDFImage`, which is how it is still known as the editor's own after the file is saved and opened again.
3. A click chooses an image. It can then be dragged, resized by a corner with its proportions kept (`src/components/boxGeometry.ts`), or removed. While it is dragged, a copy of it follows the pointer (`src/components/ItemGhost.tsx`); nothing in the PDF changes until it is let go. Finding, moving and removing are shared with the shapes below, and live in `src/pdf/item.ts`.
4. Each of these goes through the same save, read back and compare step as an edit, and is one step in the undo history.
5. PDFium leaves the data of a removed image in the saved file. So after a removal the session opens the saved file afresh and saves it again, which drops the data, and keeps that copy if the page still looks exactly the same. An image that has been removed is not in the download.

With the keyboard, the arrow keys move the chosen image by one point, or by ten with Shift, Delete removes it and Esc lets go of it.

Text and images are layered on screen in the order the page draws them, so whatever is on top in the PDF is what a click reaches.

An image stays on its page, and is never turned or cropped. Images that came with the PDF are left alone. Only the first frame of an animated GIF is used.

A new image that would land exactly on one already there is set a little down and to the right of it, so that adding the same thing twice does not hide the first.

## How whiteout, highlight, ticks and crosses work

These four are *shapes*. Together with images they are the editor's *items*: things it put on a page that fill a box and can be moved, resized and removed. One set of code handles all of them (`src/pdf/item.ts` in the PDF, and the item code in `src/components/PageView.tsx` on screen).

1. Every shape is drawn once in a square one unit on a side, and the object's matrix stretches that square over its box on the page (`src/pdf/shape.ts`). Moving or resizing a shape only changes the matrix, exactly as for an image, and it works the same on a page stored sideways.
2. A whiteout is a filled rectangle. A highlight is a filled rectangle with the Multiply blend mode, so dark text under it stays dark and only the paper takes the colour. A tick and a cross are stroked lines with round ends, whose shapes are listed in `src/pdf/shapeKinds.ts`; the pen is 13 percent of the box, so it thickens as the shape grows.
3. Each kind has its own label in the PDF (`EditPDFWhiteout`, `EditPDFHighlight`, `EditPDFTick`, `EditPDFCross`), which is how it is known again after the file is saved and reopened. A labelled shape whose ink no longer fills its box, as when other software has redrawn it, is left alone.
4. With one of these tools in hand, a layer covers the page and takes every press. Whiteout and highlight are drawn by dragging (`boxBetween` in `src/components/boxGeometry.ts`); a tick or a cross goes down with a click, 14 points across. The tool stays in hand until Esc or another tool is picked, so several can be put down in a row.
5. A whiteout takes the colour of the paper it is drawn on: the commonest colour along the edge of the box (`commonestColor` in `src/shapeTools.ts`), read from the picture of the page. On white paper that is white, and on a coloured band it is the band's colour.
6. Shapes are chosen, moved, resized and removed only with the Edit text tool. A whiteout or a highlight stretches to any proportions; a tick or a cross keeps its own. Something small gets its outline and handles set a little way out from it, so that its middle can still be taken hold of.

**A whiteout hides and does not delete.** The text under it stays in the file, and `tests/shape.test.ts` holds it to that, so that nobody mistakes it for redaction. The editor says so the first time a whiteout is used in a tab, and the README says so too. Deleting what is covered for good would be a separate feature.

A highlight is a box, and is not tied to the text under it.

## How drawing works

The pencil draws freehand, and the Shapes menu (`src/components/ShapeMenu.tsx`) has a line, an arrow, a box and a circle. These five are items too, so they are found, moved, removed and undone by the code above. They differ from the four shapes in one way: a tick thickens as it grows, and a drawing must not.

1. A drawing is one path object. Its points are in PDF points, measured down from the top left corner of the box the path lies in, and its matrix only turns it the way the reader sees the page and puts that corner in place (`src/pdf/draw.ts`). Nothing is stretched, so the pen keeps the thickness it was given, on a page stored sideways as well.
2. The outline of each kind is worked out in one place, `src/pdf/drawing.ts`, which knows nothing of PDFium or the screen. The page shows that same outline while the pointer is down (`src/components/DrawingPreview.tsx`), so what is seen while drawing is what is saved. `src/pdf/path.ts` writes an outline into a path object and reads it back.
3. A freehand line is thinned before it is saved (`thinOut`), dropping points that lie within three quarters of a screen pixel of the line through their neighbours. Each corner that is left is rounded with a curve that strays from the corner by at most 0.35 of a point, so a fast stroke is smooth and a sharp turn stays sharp. A press with no movement leaves a dot.
4. An arrow is a line with a filled head. The line stops short inside the head, and the head's tip is pulled back by half the pen, so the ink ends exactly at the point that was dragged to.
5. Moving a drawing only changes where its matrix puts it. Resizing it, or moving an end of a line or an arrow, makes the object afresh, since its points have changed. The new object goes back in at the place in the page's order the old one had, so it does not jump in front of things added after it.
6. Each kind has its own label (`EditPDFPen`, `EditPDFLine`, `EditPDFArrow`, `EditPDFBox`, `EditPDFCircle`). When a file is opened, the path, the thickness and the colour are read back from the object itself. A labelled path whose matrix is not the plain one the editor writes, as when other software has scaled it, is left alone.
7. On screen a drawing is taken hold of by its line and not by its box: the box lets the pointer through, and a wide unseen copy of the line inside it takes the press (`.item-line` in `src/App.css`). So text inside a box or under an arrow can still be clicked. A box and a circle stretch to any proportions, a freehand line keeps its own, and a line or an arrow has a handle on each end instead of corners (`moveItemEnds`). While one is dragged, `src/components/DrawnGhost.tsx` draws where it will go.
8. With Shift held, a line or an arrow snaps to steps of 45°, and a box or a circle is kept square or round (`src/components/drag.ts` passes the key on).

9. While a drawing is chosen with Edit text, the pen and the colours in the toolbar are its own (`DrawnPick` in `src/shapeTools.ts`), and changing them makes the object afresh at the same depth (`restyleDrawing`). The middle of its line stays where it is, so a thicker pen spreads on both sides, and an arrow gets a head to suit its new pen. A pen too thick for the page's edge, or for so short a line, is turned away before anything is changed. A colour picked in the browser's colour window is applied when the window closes, not for every colour the pointer passes over.

The pen can be 1 to 12 points thick in the toolbar; the PDF layer takes 0.25 to 40.

## How the eraser works

The eraser rubs out what the pencil and the shapes drew, and nothing else on the page.

1. On screen it is a circle 18 pixels across at any zoom (`ERASER_SIZE`), so zooming in rubs more finely. The page takes the way its middle went, in PDF points, and shows it as a pale band until the PDF has caught up (`src/components/RubberTrail.tsx`).
2. `rubOut` in `src/pdf/drawing.ts` does the geometry, and knows nothing of PDFium. It walks each line and curve of a path a point at a time, finds the places that come within reach of where the eraser went, and then closes in on where the eraser's edge crossed. What is left is returned as pieces. Each piece keeps the very lines and curves it had: a curve is cut in two exactly, not redrawn as short lines. A piece under 0.6 of a point long is a crumb, and is dropped.
3. The reach is the eraser's radius and half the pen, so the ink of a piece ends where the eraser's edge was.
4. A freehand line that is touched is taken off the page, and each piece left of it goes back in as a freehand line of its own, in the same colour and thickness, at the depth the whole line had (`eraseDrawings` in `src/pdf/draw.ts`). A line, an arrow, a box or a circle that is touched goes whole: half an arrow is not an arrow. Only the line of a box counts, not its inside.
5. One rub is one change to the page and one step for undo, however many drawings it went through. A rub that touches no drawing changes nothing and leaves no step. The first time that happens over text or something else that was added, the editor says what the eraser is for.
6. Whiteout used to be shown with a rubber. It is now a brush, and the rubber is the eraser's.

## How signing works

The Sign button opens a window (`src/components/SignatureDialog.tsx`) where a signature is drawn or typed. Either way the result is ink with nothing behind it, and it goes onto the page through the image code above. To the PDF, a signature is an image: it is moved, resized, removed and undone in the same way.

1. A drawn signature is kept as the points the pen passed through, not as the pixels of the pad. When it is added, `src/signatureImage.ts` draws those points again on a larger canvas, between two and six times the size, so that it stays sharp when it is made bigger on the page. The line is rounded into curves through the middles of its segments, which hides the corners of a fast stroke.
2. A typed signature is the name written in Caveat, the one handwriting font in `public/fonts`. If the font cannot be fetched, the device's own cursive font is used.
3. Both are cut close around the ink (`src/signature.ts`), so the box on the page fits the signature and not the pad it was made on.
4. It goes onto the page no larger than 180 by 64 points, which suits the line left for a signature on most forms, in the middle of the part of the page in view.

The last signature is kept in memory for as long as the tab is open, and the window offers it again, so that several pages can be signed without making it each time. It is never written to the browser's storage and never leaves the device.

This is a picture of a signature. It is not a digital signature with a certificate, and the file is not sealed against later changes.

## On a phone

Nothing is built twice for a phone: it is the same editor, laid out and handled a little differently.

1. **The toolbar.** Up to 600px wide the toolbar is three rows instead of two, by CSS alone (`src/App.css`): the file name with undo, redo, open and download; then the tools; then the look of the text. The last two rows scroll sideways, and a row with more to show fades at that end (`src/components/scrollEdges.ts` marks the row, the CSS fades it). Image and Sign come first in the tools row, since they are what a phone is most used for. The zoom buttons are left out, as two fingers do that.
2. **Pinching.** The browser's own pinch would enlarge the toolbar along with the page, so it is switched off: `touch-action: pan-x pan-y` on the root (`src/index.css`) and the scale limits in the viewport tag (`editor/index.html`). The lower limit is there as well because mobile Chrome otherwise widens the window when a page is zoomed past its edge, and the toolbar with it. Two fingers on the pages are followed by `src/pinch.ts`. While they are down the pages are only stretched with a CSS transform, which costs nothing. When they lift, the zoom is set once, and `App.tsx` scrolls the window so that the spot between the fingers is still between them. A finger that had begun to draw or drag gives that up when the second one lands (`giveUpDrag` in `src/components/drag.ts`).
3. **How sharp a page is drawn.** A phone screen has three pixels to a point, and a page pinched to four times its size would need a picture too large for a phone's memory. On a screen worked by touch a page is drawn with at most eight million pixels (`pixelRatioFor` in `src/zoom.ts`). Screens worked by a mouse are drawn as before.
4. **Fingers.** Under `pointer: coarse` the lines of text, the handles of what was added and the handle of new text take presses a little beyond their edges. One finger on the page scrolls it, in both directions once it is zoomed in. A line that came with the PDF shows its handle only under a pointer, so it cannot be moved by touch yet.

This was tried in Chrome set up as a phone, with real touch events, not on every phone there is. Safari on an iPhone is the one to try by hand after a change here.

## Tips on hover

Resting the pointer on a button, or reaching it with the keyboard, shows its name in a small label, and for some a line about what it does. One component serves the whole editor (`src/components/Tips.tsx`): a control only carries the attributes from `tip()` in `src/components/tip.ts`. The browser's own `title` tooltips are slow to appear and cannot be styled, so they are kept only for text that has been cut short, such as a long file name.

Touch shows no tips, since a finger cannot rest on a button without pressing it.

## Fonts

EditPDF is released under the MIT licence (`LICENSE`). The fonts in `public/fonts` are not part of that licence. Each is under the SIL Open Font License 1.1, and is included unmodified. The licence of each family is in `public/fonts/licenses`:

| Family | Stands in for | Licence file |
| --- | --- | --- |
| Liberation Sans, Serif and Mono | Arial, Times New Roman, Courier New | `Liberation.txt` |
| Carlito | Calibri | `Carlito.txt` |
| Caladea | Cambria | `Caladea.txt` |
| Roboto | | `Roboto.txt` |
| Open Sans | | `OpenSans.txt` |
| Poppins | | `Poppins.txt` |
| Playfair Display | | `PlayfairDisplay.txt` |
| Caveat | | `Caveat.txt` |
