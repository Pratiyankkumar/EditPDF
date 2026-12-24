// The words on the landing page, kept apart from its layout.
// Copy rules: sentence case, no hyphens inside sentences, and only claims the editor can back up.

export const REPOSITORY_URL = 'https://github.com/Pratiyankkumar/EditPDF';
export const LICENCE_URL = `${REPOSITORY_URL}/blob/main/LICENSE`;
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;
/** Where EditPDF is launched on Product Hunt. */
export const PRODUCT_HUNT_URL = 'https://www.producthunt.com/products/editpdf-2';

/** The core promise, one sentence per line so the lines break where the thought does. */
export const TAGLINE: string[] = [
  'Change a date, a price or a name.',
  'Everything else on the page stays exactly where it was.',
];

export interface Feature {
  title: string;
  detail: string;
}

/** What the editor can do, a tool at a time. Kept short: the page is a glance, the README has the rest. */
export const FEATURES: Feature[] = [
  {
    title: 'Edit the text',
    detail: 'Click a line and type. Give it another font, size or colour if you like.',
  },
  {
    title: 'Add text',
    detail: 'Type anywhere on the page, in one of ten fonts.',
  },
  {
    title: 'Sign',
    detail: 'Draw your signature or type your name. It is made on your device.',
  },
  {
    title: 'Add images',
    detail: 'Drop in a logo, a photo or a scan, then move and resize it.',
  },
  {
    title: 'Highlight',
    detail: 'Mark a line in yellow, green, pink or blue. The text shows through.',
  },
  {
    title: 'Draw',
    detail: 'A pen, lines, arrows, boxes and circles, with an eraser for slips.',
  },
  {
    title: 'Cover up',
    detail: 'Hide a part of the page under a patch the colour of the paper, then type over it.',
  },
  {
    title: 'Tick and cross',
    detail: 'Fill in a checkbox or mark a list with one click.',
  },
];

export interface Benefit {
  title: string;
  detail: string;
}

export const BENEFITS: Benefit[] = [
  {
    title: 'Your file stays with you',
    detail:
      'The editing happens inside your browser tab. Nothing is sent to a server, so there is no copy of your document anywhere else.',
  },
  {
    title: 'It changes the real text',
    detail:
      'The line itself is rewritten, not covered with a patch. The saved PDF can still be searched, selected and copied.',
  },
  {
    title: 'The rest of the page is checked',
    detail:
      'After every change EditPDF reads the saved page back and compares it with how it looked before. If anything else has changed, the edit is refused.',
  },
  {
    title: 'Every change can be undone',
    detail: 'Step back one edit at a time, or redo it. The file on your device is never changed, so nothing you try here can harm it.',
  },
];

export interface Step {
  title: string;
  detail: string;
}

export const STEPS: Step[] = [
  {
    title: 'Open your PDF',
    detail: 'Choose a file or drop it on the page. It opens in your browser and goes nowhere else.',
  },
  {
    title: 'Make your changes',
    detail: 'Click any line of text and type. Or pick a tool to add text, sign, highlight or draw.',
  },
  {
    title: 'Download the result',
    detail: 'Save the edited PDF to your device. The file you started with is never touched.',
  },
];

export const PROMISES: string[] = [
  'No account or email address',
  'No watermark on your file',
  'No upload to any server',
  'No cookies, and no record of who you are',
];

export interface Question {
  question: string;
  answer: string;
  /** A link shown after the answer. */
  link?: { label: string; href: string };
}

export const QUESTIONS: Question[] = [
  {
    question: 'Is it really free?',
    answer:
      'Yes. There is no paid plan, no account and no watermark. EditPDF is open source under the MIT licence, so it stays free.',
  },
  {
    question: 'Is my PDF uploaded anywhere?',
    answer:
      'No. The editor runs inside your browser using PDFium, the same engine Chrome uses to show PDFs. Your file is read from your device and saved back to your device.',
  },
  {
    question: 'Will the new text look like the old text?',
    answer:
      'Usually. EditPDF keeps the original font whenever that font contains the letters you type. Many PDFs only carry the letters they already use, so when one is missing the line is redrawn in a close match and the editor tells you.',
  },
  {
    question: 'Can I sign a PDF with it?',
    answer:
      'Yes. Draw your signature with a mouse, a finger or a pen, or type your name and have it written out by hand. It goes on the page as a picture of your signature. It is not a digital signature backed by a certificate, which some organisations ask for.',
  },
  {
    question: 'Does covering something up delete it?',
    answer:
      'No. Whiteout hides a part of the page under a patch, but the text under it is still in the file, where it can be searched for or uncovered. Do not use it to hide private details such as an account number.',
  },
  {
    question: 'What can it not do yet?',
    answer:
      'It cannot delete, rotate or reorder pages, or fill in the fields of a form. It edits one line at a time and does not push the following text along, so a much longer replacement can run into its neighbour. Scanned pages are pictures and have no text to edit. Password protected files need the password removed first. On a few pages a change cannot be saved safely, and the editor locks that page instead of risking damage.',
  },
  {
    question: 'Can I undo a change?',
    answer:
      'Yes. Undo and redo work one edit at a time, and your original file on disk is never changed. You only get a new file when you press download.',
  },
  {
    question: 'Does it work on a phone?',
    answer:
      'Yes. Pinch with two fingers to zoom in, then tap a line to edit it. Signing, drawing and adding text or images all work with a finger. Moving a line that came with the PDF still needs a mouse, and a bigger screen is more comfortable for long work.',
  },
  {
    question: 'I found a problem. Where do I report it?',
    answer:
      'Open an issue on GitHub and attach the PDF if you are able to share it. Real files that break the editor are the most useful thing you can send.',
    link: { label: 'Open an issue', href: ISSUES_URL },
  },
];
