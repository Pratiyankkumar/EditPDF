import { PdfError } from './pdf/client.ts';
import type { EditSummary } from './pdf/protocol.ts';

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
