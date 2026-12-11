import { PdfError } from './pdf/client.ts';
import type { EditSummary } from './pdf/protocol.ts';
import { needsShaping } from './pdf/shaping.ts';

export interface Notice {
  kind: 'info' | 'error';
  text: string;
}

function listCharacters(characters: string[]): string {
  return characters.join(' ');
}

/** Wording for a failure, in terms of what the user can do next. */
export function describeError(error: unknown): string {
  if (error instanceof PdfError) {
    switch (error.code) {
      case 'password-protected':
        return 'This PDF is password-protected. Remove the password, then open it again.';
      case 'not-a-pdf':
        return 'That file could not be read as a PDF.';
      case 'unsupported-characters':
        return `This editor cannot draw these characters yet: ${listCharacters(error.characters)}. Remove them to save the line.`;
      case 'unreadable-image':
        return IMAGE_UNREADABLE;
      case 'stale-page':
        return 'That line changed while you were editing it. Click it to edit again.';
      case 'page-damage':
        return (
          'That change was not made, because saving it would have altered other parts of this page. ' +
          'This editor cannot change this page safely yet, so its text is now locked.'
        );
      case 'unknown':
        return `Something went wrong: ${error.message}`;
    }
  }
  return `Something went wrong: ${error instanceof Error ? error.message : String(error)}`;
}

/** A note about an edit, when the result differs from what the user might expect. */
export function describeEdit(summary: EditSummary): Notice | null {
  if (summary.font !== 'substitute') return null;
  return {
    kind: 'info',
    text:
      `The original font has no ${listCharacters(summary.missingCharacters)}, ` +
      `so this line now uses ${summary.substituteName ?? 'a substitute font'}.`,
  };
}

/** Wording for a failure to add new text. */
export function describeAddError(error: unknown): string {
  if (error instanceof PdfError && error.code === 'unsupported-characters') {
    const characters = listCharacters(error.characters);
    // Scripts whose letters join or reorder are beyond every font here, so another font would not help.
    return error.characters.every((char) => needsShaping(char.codePointAt(0) ?? 0))
      ? `This editor cannot write these characters yet: ${characters}. Remove them to add the line.`
      : `This font cannot draw these characters: ${characters}. Remove them, or try another font.`;
  }
  if (error instanceof PdfError && error.code === 'page-damage') return PAGE_LOCKED_FOR_ADDING;
  return describeError(error);
}

/** Wording for a failure to move a line. */
export function describeMoveError(error: unknown): string {
  if (error instanceof PdfError && error.code === 'stale-page') {
    return 'That line changed before it could be moved. Drag it again.';
  }
  if (error instanceof PdfError && error.code === 'page-damage') {
    return (
      'That line was not moved, because saving it would have altered other parts of this page. ' +
      'This editor cannot change this page safely yet, so its text is now locked.'
    );
  }
  return describeError(error);
}

/** Shown when new text is refused on a page that cannot be rewritten safely. */
export const PAGE_LOCKED_FOR_ADDING =
  'Nothing can be added to this page yet, because saving it would alter other parts of the page. ' +
  'Its text is locked for the same reason.';

/** Shown when a line is dragged that cannot be moved without taking other text along. */
export const LINE_CANNOT_MOVE =
  'This line cannot be moved on its own yet, because the file stores it together with other text. ' +
  'It can still be edited.';

/** Shown when a file chosen or dropped as a picture cannot be read as one. */
export const IMAGE_UNREADABLE = 'That file could not be read as an image. PNG, JPEG, WebP and GIF files work.';

/** Shown when a picture is dropped before any PDF is open. */
export const IMAGE_NEEDS_DOCUMENT = 'Open a PDF first, then add the image to it.';

/** Wording for a failure to add a picture. */
export function describeAddImageError(error: unknown): string {
  if (error instanceof PdfError && error.code === 'page-damage') return PAGE_LOCKED_FOR_ADDING;
  return describeError(error);
}

/** Wording for a failure to move, resize or remove a picture. */
export function describeImageError(error: unknown): string {
  if (error instanceof PdfError && error.code === 'stale-page') {
    return 'That image changed before this could be done. Try again.';
  }
  if (error instanceof PdfError && error.code === 'page-damage') {
    return (
      'That image was left as it was, because saving the change would have altered other parts of this page. ' +
      'This editor cannot change this page safely yet, so it is now locked.'
    );
  }
  return describeError(error);
}
