# EditPDF

A free PDF editor that runs in your browser. Change the text already on the page, add your own text and images, sign it, and move things around. Your file is never uploaded.

**[Open the editor at editpdf.website](https://editpdf.website/editor/)**

[![A screen recording of EditPDF. A line on a sample invoice is retyped, another is dragged to a new place, and new text is added in a chosen font.](docs/demo.gif)](https://editpdf.website/)

There is no account, no watermark and nothing to install.

## What it does

- **Edits the text that is already there.** Click a line and type. The line itself is rewritten, not covered with a patch, so the saved PDF can still be searched, selected and copied.
- **Keeps the original font when it can.** Many PDFs only carry the letters they already use. When a letter you type is missing, the line is redrawn in a close match and the editor tells you.
- **Adds new text.** Pick one of ten fonts, a size and a colour, with bold and italic.
- **Moves text.** Drag a line to another place on its page.
- **Adds images.** Drop a photo, a logo or a scan of your signature onto a page, or pick one with the Add image button. Drag it into place, and drag a corner to resize it. PNG, JPEG, WebP and GIF files work, and see-through parts stay see-through.
- **Signs.** Press Sign and draw your signature with a mouse, a finger or a pen, or type your name and have it written out by hand. It goes onto the page with nothing behind it, so the page shows through, and you can move and resize it like an image.
- **Undoes anything.** Step back one change at a time, or redo it.

## Your file stays with you

The editing happens inside your browser tab, using PDFium, the same engine Chrome uses to show PDFs. Nothing is sent to a server, so there is no copy of your document anywhere else. The file on your device is never changed either: you get a new file when you press download.

The site uses no cookies and no analytics.

## It checks its own work

Saving a change means rewriting the whole page, and on some PDFs that can alter things you never touched. So after every change EditPDF reads the saved page back and compares it with how it looked before. If anything away from your change is different, the change is refused and undone.

## How to use it

1. Open [editpdf.website/editor](https://editpdf.website/editor/) and choose a PDF, or drop one on the page. There are two samples to try if you have none to hand.
2. Click a line and type. Press Enter to keep the change, or Esc to cancel it.
3. To add an image, drop the file where you want it on a page. Click it to choose it, then drag it, or drag a corner.
4. To sign, press Sign, draw or type your signature, and press Add to page. Then drag it to where it belongs.
5. Press download to save the edited PDF.

## What it cannot do yet

- It edits one line at a time and does not push the following text along, so a much longer replacement can run into its neighbour.
- Scanned pages are pictures, and have no text to edit.
- Password protected files need the password removed first.
- New text in scripts that join or reorder their letters, such as Hindi or Arabic, is turned away.
- Some lines are stored in the file together with other text, and cannot be moved on their own. They can still be edited.
- On a few pages a change cannot be saved safely. The editor locks the text of that page instead of risking damage.
- An image you add stays on the page it was put on, keeps its proportions, and cannot be turned or cropped.
- Images that came with the PDF cannot be moved or removed, only the ones added here.
- A signature added here is a picture of your signature. It is not a digital signature backed by a certificate, which some organisations ask for.
- A signature is forgotten when you close or reload the tab. It is not stored anywhere.
- The editor is built for a laptop or desktop screen, not a phone.

## What is planned

Roughly in this order, with no dates:

1. Drawing, highlighting, shapes and whiteout
2. Page tools

## Found a problem?

[Open an issue](https://github.com/Pratiyankkumar/EditPDF/issues) and attach the PDF if you are able to share it. Real files that break the editor are the most useful thing you can send.

## Working on the code

EditPDF is written in TypeScript with React, and is a plain static site with no server. [DEVELOPMENT.md](DEVELOPMENT.md) covers how to run it, how to test it, how it goes online and how the editor works inside.

## Licence

EditPDF is released under the [MIT licence](LICENSE), so it stays free.

The fonts that come with it are not part of that licence. Each is under the SIL Open Font License 1.1, and the list is in [DEVELOPMENT.md](DEVELOPMENT.md#fonts).

Made by [Pratiyank Kumar](https://github.com/Pratiyankkumar).
