// The words on the landing page, kept apart from its layout.
// Copy rules: sentence case, no hyphens inside sentences, and only claims the editor can back up.

export const REPOSITORY_URL = 'https://github.com/Pratiyankkumar/EditPDF';
export const LICENCE_URL = `${REPOSITORY_URL}/blob/main/LICENSE`;
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;

/** The core promise, one sentence per line so the lines break where the thought does. */
export const TAGLINE: string[] = [
  'Change a date, a price or a name.',
  'Everything else on the page stays exactly where it was.',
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
    title: 'Click a line and type',
    detail: 'Every line of text can be clicked. Press Enter to keep the change or Esc to cancel it.',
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
  'No cookies or analytics',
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
    question: 'What can it not do yet?',
    answer:
      'It edits one line at a time and does not push the following text along, so a much longer replacement can run into its neighbour. Scanned pages are pictures and have no text to edit. Password protected files need the password removed first. On a few pages a change cannot be saved safely, and the editor locks that page instead of risking damage.',
  },
  {
    question: 'Can I undo a change?',
    answer:
      'Yes. Undo and redo work one edit at a time, and your original file on disk is never changed. You only get a new file when you press download.',
  },
  {
    question: 'Does it work on a phone?',
    answer:
      'This page does, but the editor is built for a laptop or desktop screen for now. Clicking small lines of text needs a pointer and some room.',
  },
  {
    question: 'I found a problem. Where do I report it?',
    answer:
      'Open an issue on GitHub and attach the PDF if you are able to share it. Real files that break the editor are the most useful thing you can send.',
    link: { label: 'Open an issue', href: ISSUES_URL },
  },
];
