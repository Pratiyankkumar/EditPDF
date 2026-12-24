# EditPDF

A free PDF editor that runs in your browser. Change the text already on the page, add your own text and images, sign it, highlight it, cover things up, and move things around. Your file is never uploaded.

**[Open the editor at editpdf.website](https://editpdf.website/editor/)**

[![A screen recording of EditPDF. On a sample invoice, the payment date is retyped, a sentence is highlighted, an arrow is drawn to the date, the total is ringed by hand and the stray end of the ring rubbed out, the invoice is signed, and the PDF is downloaded.](docs/demo.gif)](https://editpdf.website/)

There is no account, no watermark and nothing to install.

## What it does

- **Edits the text that is already there.** Click a line and type. The line itself is rewritten, not covered with a patch, so the saved PDF can still be searched, selected and copied.
- **Keeps the original font when it can.** Many PDFs only carry the letters they already use. When a letter you type is missing, the line is redrawn in a close match and the editor tells you.
- **Changes how a line looks.** While you edit a line, pick another font, size or colour for it, or make it bold or italic. Leave them alone and the line keeps the look it came with.
- **Adds new text.** Pick one of ten fonts, a size and a colour, with bold and italic.
- **Moves text.** Drag a line to another place on its page.
- **Adds images.** Drop a photo, a logo or a scan of your signature onto a page, or pick one with the Add image button. Drag it into place, and drag a corner to resize it. PNG, JPEG, WebP and GIF files work, and see-through parts stay see-through.
- **Signs.** Press Sign and draw your signature with a mouse, a finger or a pen, or type your name and have it written out by hand. It goes onto the page with nothing behind it, so the page shows through, and you can move and resize it like an image.
- **Covers things up.** Pick Whiteout and drag over a part of the page to hide it under a patch the colour of the paper. Then type over it with Add text if you like.
- **Highlights.** Pick the highlighter and drag across a line, in yellow, green, pink or blue. The text shows through, as under a real highlighter.
- **Ticks and crosses.** Click where you want one, for filling in a checkbox or marking a list. They take the colour you choose.
- **Draws.** Pick the pencil and draw freehand with a mouse, a finger or a pen. Or pick a line, an arrow, a box or a circle from Shapes and drag it out. Choose the colour and how thick the pen is. What you draw is saved as real lines, so it stays sharp however far the page is zoomed.
- **Rubs out.** Pick the eraser and rub over a freehand line to take away just that part of it. A line, an arrow, a box or a circle goes whole when the eraser touches it. Nothing else on the page is touched.
- **Undoes anything.** Step back one change at a time, or redo it.
- **Works on a phone.** Pinch with two fingers to zoom in, tap a line to edit it, and sign with your finger.

## Your file stays with you

The editing happens inside your browser tab, using PDFium, the same engine Chrome uses to show PDFs. Your file is not sent to any server, so there is no copy of your document anywhere else. The file on your device is never changed either: you get a new file when you press download.

The site uses no cookies. It does count how many times it is opened, with [GoatCounter](https://www.goatcounter.com), an open source counter. Each time a page is opened, the counter is told which page it was, which page you came from and how wide your screen is, and it notes your browser, its language and your country. It does not keep your IP address, and it keeps nothing that says who you are. The number is shown on the landing page, and what is sent can be read in [`src/visits.ts`](src/visits.ts).

## It checks its own work

Saving a change means rewriting the whole page, and on some PDFs that can alter things you never touched. So after every change EditPDF reads the saved page back and compares it with how it looked before. If anything away from your change is different, the change is refused and undone.

## How to use it

1. Open [editpdf.website/editor](https://editpdf.website/editor/) and choose a PDF, or drop one on the page. There are two samples to try if you have none to hand.
2. Click a line and type. Press Enter to keep the change, or Esc to cancel it.
3. To change how that line looks, pick a font, size or colour in the toolbar while you are editing it. The font menu starts on Original font, which is the one the line came in.
4. To add an image, drop the file where you want it on a page. Click it to choose it, then drag it, or drag a corner.
5. To sign, press Sign, draw or type your signature, and press Add to page. Then drag it to where it belongs.
6. To hide something, pick Whiteout and drag over it. To highlight, pick the highlighter and drag across the words. To put down a tick or a cross, pick it and click the page. Esc puts the tool away.
7. To draw, pick the pencil and drag. For a line, an arrow, a box or a circle, pick it from Shapes and drag from one point to another. Hold Shift to keep a line level, upright or at 45°, or to make a box square and a circle round.
8. To rub out part of what you drew, pick the eraser and rub over it. Zoom in to rub more finely.
9. Anything you added can be changed later: with Edit text on, click it, then drag it, drag a corner, or remove it. A line or an arrow has a handle on each end instead. Something drawn is taken hold of by its line, so what is inside a box can still be clicked. While it is chosen, pick another colour or thickness for it in the toolbar.
10. Press download to save the edited PDF.

## What it cannot do yet

- It edits one line at a time and does not push the following text along, so a much longer replacement can run into its neighbour.
- A new font, size or colour goes on the whole line, not on a word or two within it.
- Making a line bold or italic moves it to the closest font the editor has, because the PDF's own font has no bold or italic of itself to give.
- Scanned pages are pictures, and have no text to edit.
- Password protected files need the password removed first.
- New text in scripts that join or reorder their letters, such as Hindi or Arabic, is turned away.
- Some lines are stored in the file together with other text, and cannot be moved on their own. They can still be edited.
- On a few pages a change cannot be saved safely. The editor locks the text of that page instead of risking damage.
- **Whiteout hides, it does not delete.** The text under a patch is still in the file, where it can be searched for, copied, or uncovered by anyone who removes the patch. Do not use it to hide private details such as an account number.
- A highlight is a box you draw, not tied to the words under it. It does not move when you move or edit the line.
- The eraser works on what was drawn with the pencil or a shape, and on nothing else. It takes away part of a freehand line, but a line, an arrow, a box or a circle goes whole.
- Every stroke of the pen is a thing of its own, moved and recoloured one at a time.
- An image you add stays on the page it was put on, keeps its proportions, and cannot be turned or cropped.
- Images that came with the PDF cannot be moved or removed, only the ones added here.
- A signature added here is a picture of your signature. It is not a digital signature backed by a certificate, which some organisations ask for.
- A signature is forgotten when you close or reload the tab. It is not stored anywhere.
- On a phone, a line that came with the PDF cannot be moved with a finger yet, only edited. Moving it needs a mouse.

## What is planned

Roughly in this order, with no dates:

1. Page tools: delete, turn, reorder and merge pages
2. Text boxes of more than one line

## Found a problem?

[Open an issue](https://github.com/Pratiyankkumar/EditPDF/issues) and attach the PDF if you are able to share it. Real files that break the editor are the most useful thing you can send.

## Working on the code

EditPDF is written in TypeScript with React, and is a plain static site with no server. [DEVELOPMENT.md](DEVELOPMENT.md) covers how to run it, how to test it, how it goes online and how the editor works inside.

## Licence

EditPDF is released under the [MIT licence](LICENSE), so it stays free.

The fonts that come with it are not part of that licence. Each is under the SIL Open Font License 1.1, and the list is in [DEVELOPMENT.md](DEVELOPMENT.md#fonts).

Made by [Pratiyank Kumar](https://github.com/Pratiyankkumar).
