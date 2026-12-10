import { useEffect, useState } from 'react';
import { findFamily, resolveFace, type FontKind } from './pdf/catalogue.ts';

// The editor's fonts, made available to the page itself, so that text being
// typed is shown in the very font it will have in the PDF.

const FALLBACKS: Record<FontKind, string> = {
  sans: '"Helvetica Neue", Helvetica, Arial, sans-serif',
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
  handwriting: 'cursive',
};

const loading = new Map<string, Promise<void>>();
const ready = new Set<string>();

/** The name a catalogue family goes by in CSS. */
function cssName(familyId: string): string {
  return `EditPDF ${findFamily(familyId)?.name ?? familyId}`;
}

/** CSS font-family for a catalogue family, with system fonts to show until it has loaded. */
export function webFontFamily(familyId: string): string {
  const kind = findFamily(familyId)?.kind ?? 'sans';
  return `"${cssName(familyId)}", ${FALLBACKS[kind]}`;
}

/** Loads one style of a catalogue family for use on the page. Safe to call again and again. */
export function loadWebFont(familyId: string, bold: boolean, italic: boolean): Promise<void> {
  const face = resolveFace(familyId, bold, italic);
  let pending = loading.get(face.fileName);
  if (!pending) {
    const font = new FontFace(cssName(familyId), `url("${import.meta.env.BASE_URL}fonts/${face.fileName}")`, {
      weight: face.bold ? '700' : '400',
      style: face.italic ? 'italic' : 'normal',
    });
    pending = font.load().then(() => {
      document.fonts.add(font);
      ready.add(face.fileName);
    });
    // A failed download should be retried next time, not remembered.
    pending.catch(() => loading.delete(face.fileName));
    loading.set(face.fileName, pending);
  }
  return pending;
}

/**
 * Loads one style of a catalogue family and reports whether it is ready,
 * redrawing the component when it becomes so. `familyId` may be undefined
 * for text that is not in one of the editor's fonts.
 */
export function useWebFont(familyId: string | undefined, bold: boolean, italic: boolean): boolean {
  const fileName = familyId === undefined ? undefined : resolveFace(familyId, bold, italic).fileName;
  const [, setLoaded] = useState<string | null>(null);

  useEffect(() => {
    if (familyId === undefined || fileName === undefined || ready.has(fileName)) return;
    let cancelled = false;
    loadWebFont(familyId, bold, italic).then(
      () => {
        if (!cancelled) setLoaded(fileName);
      },
      // The text is then shown in a system font, which changes nothing about what is saved.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [familyId, fileName, bold, italic]);

  return fileName !== undefined && ready.has(fileName);
}
