import { free, heap, malloc, type Engine, type FontTraits } from './engine.ts';
import { readGlyphLookup } from './truetype.ts';

const FPDF_FONT_TRUETYPE = 2;

// PDF font descriptor flag bits.
const FLAG_FIXED_PITCH = 1;
const FLAG_SERIF = 2;
const FLAG_ITALIC = 64;

export type FontFamily = 'sans' | 'serif' | 'mono';

export interface FontStyle {
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

export interface SubstituteFont extends FontStyle {
  /** File name of the Liberation font to embed. */
  fileName: string;
  /** Name shown to the user. */
  displayName: string;
}

/** Fetches the bytes of a substitute font by file name. */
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

const FAMILY_NAMES: Record<FontFamily, string> = { sans: 'Sans', serif: 'Serif', mono: 'Mono' };

/** Picks the closest Liberation font for an original font. */
export function chooseSubstitute(traits: FontTraits): SubstituteFont {
  const style = classifyFont(traits);
  const family = FAMILY_NAMES[style.family];
  const variant = style.bold && style.italic ? 'BoldItalic' : style.bold ? 'Bold' : style.italic ? 'Italic' : 'Regular';
  const variantLabel = variant === 'BoldItalic' ? 'Bold Italic' : variant === 'Regular' ? '' : variant;
  return {
    ...style,
    fileName: `Liberation${family}-${variant}.ttf`,
    displayName: `Liberation ${family} ${variantLabel}`.trim(),
  };
}

export interface LoadedSubstitute {
  /** PDFium font handle, valid until the document is closed. */
  font: number;
  /** Whether the font has a glyph for a character. */
  canDraw(char: string): boolean;
}

/** Embeds substitute fonts into one document, at most once each. */
export class SubstituteFonts {
  private readonly loaded = new Map<string, LoadedSubstitute & { dataPointer: number }>();
  private readonly engine: Engine;
  private readonly doc: number;
  private readonly loadBytes: FontLoader;

  constructor(engine: Engine, doc: number, loadBytes: FontLoader) {
    this.engine = engine;
    this.doc = doc;
    this.loadBytes = loadBytes;
  }

  async load(substitute: SubstituteFont): Promise<LoadedSubstitute> {
    const existing = this.loaded.get(substitute.fileName);
    if (existing) return existing;

    const bytes = await this.loadBytes(substitute.fileName);
    const hasGlyph = readGlyphLookup(bytes);
    const dataPointer = malloc(this.engine, bytes.length);
    heap(this.engine).HEAPU8.set(bytes, dataPointer);
    const font = this.engine.FPDFText_LoadFont(this.doc, dataPointer, bytes.length, FPDF_FONT_TRUETYPE, true);
    if (!font) {
      free(this.engine, dataPointer);
      throw new Error(`The substitute font ${substitute.displayName} could not be loaded`);
    }
    const entry = {
      font,
      dataPointer,
      canDraw: (char: string) => hasGlyph(char.codePointAt(0) ?? 0),
    };
    this.loaded.set(substitute.fileName, entry);
    return entry;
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
