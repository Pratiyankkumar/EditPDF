import { recogniseFace, resolveFace, type CatalogueFace, type FontFamily, type FontStyle } from './catalogue.ts';
import { free, heap, malloc, readEmbeddedFontSize, readFontName, type Engine, type FontTraits } from './engine.ts';
import { needsShaping } from './shaping.ts';
import { readGlyphLookup } from './truetype.ts';

export type { FontFamily, FontStyle } from './catalogue.ts';

const FPDF_FONT_TRUETYPE = 2;

// PDF font descriptor flag bits.
const FLAG_FIXED_PITCH = 1;
const FLAG_SERIF = 2;
const FLAG_ITALIC = 64;

/** Fetches the bytes of one of the editor's fonts by file name. */
export type FontLoader = (fileName: string) => Promise<Uint8Array>;

const SANS_NAMES = /sans|helvet|arial|gothic|grotesk|verdana|tahoma|calibri|segoe|roboto|inter|^cmss/i;
const SERIF_NAMES =
  /times|georgia|serif|^cm(r|bx|ti|sl|csc)\d|nimbusrom|garamond|minion|palatino|cambria|century|baskerville|bookman|charter/i;
const MONO_NAMES = /courier|mono|consol|menlo|^cmtt|^sftt|typewriter/i;
const BOLD_NAMES = /bold|black|heavy|demi|blk|[-_]bd|medi$|^cmbx/i;
const ITALIC_NAMES = /ital|obli|slant|[-_](bd)?it$|^cm(ti|sl)\d/i;

/** Classifies a PDF font. Its name is trusted before its flags, which are often wrong. */
export function classifyFont(traits: FontTraits): FontStyle {
  const name = traits.name.replace(/^[A-Z]{6}\+/, '');

  let family: FontFamily;
  if (MONO_NAMES.test(name)) family = 'mono';
  else if (SANS_NAMES.test(name)) family = 'sans';
  else if (SERIF_NAMES.test(name)) family = 'serif';
  else if (traits.flags & FLAG_FIXED_PITCH) family = 'mono';
  else if (traits.flags & FLAG_SERIF) family = 'serif';
  else family = 'sans';

  return {
    family,
    bold: BOLD_NAMES.test(name) || traits.weight >= 600,
    italic: ITALIC_NAMES.test(name) || traits.italicAngle !== 0 || (traits.flags & FLAG_ITALIC) !== 0,
  };
}

/** Picks the closest Liberation font for an original font. */
export function chooseSubstitute(traits: FontTraits): CatalogueFace {
  const style = classifyFont(traits);
  return resolveFace(`liberation-${style.family}`, style.bold, style.italic);
}

interface FontFile {
  bytes: Uint8Array;
  /** Whether the editor can draw a character with this font. */
  canDraw(char: string): boolean;
}

/** The editor's font files, each fetched at most once. */
export class FontFiles {
  private readonly files = new Map<string, Promise<FontFile>>();
  private readonly loadBytes: FontLoader;

  constructor(loadBytes: FontLoader) {
    this.loadBytes = loadBytes;
  }

  get(fileName: string): Promise<FontFile> {
    let file = this.files.get(fileName);
    if (!file) {
      file = this.loadBytes(fileName).then((bytes) => {
        const hasGlyph = readGlyphLookup(bytes);
        return {
          bytes,
          canDraw: (char: string) => {
            const codePoint = char.codePointAt(0) ?? 0;
            return hasGlyph(codePoint) && !needsShaping(codePoint);
          },
        };
      });
      // A failed download should be retried next time, not remembered.
      file.catch(() => this.files.delete(fileName));
      this.files.set(fileName, file);
    }
    return file;
  }
}

export interface LoadedFont {
  /** PDFium font handle, valid until the document is closed. */
  font: number;
  /** Whether the font can draw a character. */
  canDraw(char: string): boolean;
}

/** Puts the editor's fonts into one document, at most once each. */
export class EmbeddedFonts {
  private readonly loaded = new Map<string, LoadedFont & { dataPointer: number }>();
  private readonly engine: Engine;
  private readonly doc: number;
  private readonly files: FontFiles;

  constructor(engine: Engine, doc: number, files: FontFiles) {
    this.engine = engine;
    this.doc = doc;
    this.files = files;
  }

  async load(face: CatalogueFace): Promise<LoadedFont> {
    const existing = this.loaded.get(face.fileName);
    if (existing) return existing;

    const { bytes, canDraw } = await this.files.get(face.fileName);
    // Another request may have loaded the font while this one waited for the file.
    const raced = this.loaded.get(face.fileName);
    if (raced) return raced;

    const dataPointer = malloc(this.engine, bytes.length);
    heap(this.engine).HEAPU8.set(bytes, dataPointer);
    const font = this.engine.FPDFText_LoadFont(this.doc, dataPointer, bytes.length, FPDF_FONT_TRUETYPE, true);
    if (!font) {
      free(this.engine, dataPointer);
      throw new Error(`The font ${face.displayName} could not be loaded`);
    }
    const entry = { font, dataPointer, canDraw };
    this.loaded.set(face.fileName, entry);
    return entry;
  }

  /**
   * Recognises a font already in the document as a complete copy of one of the
   * editor's own, as left by adding text or by an earlier edit. Such a font
   * can draw everything its file can, not only the characters the document
   * happens to use. Returns undefined for any other font.
   */
  async coverageOf(font: number): Promise<((char: string) => boolean) | undefined> {
    const face = recogniseFace(readFontName(this.engine, font));
    if (!face) return undefined;
    const embeddedSize = readEmbeddedFontSize(this.engine, font);
    if (embeddedSize === 0) return undefined;
    const file = await this.files.get(face.fileName);
    // A PDF made elsewhere can use a font of the same name that holds different letters.
    return file.bytes.length === embeddedSize ? file.canDraw : undefined;
  }

  /** Call when the document is closed. */
  dispose(): void {
    for (const { font, dataPointer } of this.loaded.values()) {
      this.engine.FPDFFont_Close(font);
      free(this.engine, dataPointer);
    }
    this.loaded.clear();
  }
}
