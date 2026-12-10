// The fonts the editor can put into a PDF. Their files are in public/fonts.
// This file holds no PDF code, so the interface can list the fonts too.

/** The broad kind of a font, used to pick a system font that resembles it. */
export type FontFamily = 'sans' | 'serif' | 'mono';

export interface FontStyle {
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

/** The heading a family is listed under. */
export type FontKind = FontFamily | 'handwriting';

/** A family the user can choose: one design, in up to four styles. */
export interface CatalogueFamily {
  id: string;
  name: string;
  kind: FontKind;
  /** A well-known font this one has the same measurements as, so text set in either takes the same room. */
  resembles?: string;
  /** How its file names begin, and how its fonts are named inside a PDF. */
  stem: string;
  /** False for a family that has no slanted style. */
  hasItalic: boolean;
  /** True when the regular style is named by the stem alone inside a PDF, with no "-Regular". */
  bareRegularName?: boolean;
}

/** One style of one family: a single font file. */
export interface CatalogueFace extends FontStyle {
  familyId: string;
  fileName: string;
  /** The name the font goes by inside a PDF once embedded. */
  postScriptName: string;
  /** Name shown to the user. */
  displayName: string;
}

export const FONT_FAMILIES: readonly CatalogueFamily[] = [
  {
    id: 'liberation-sans',
    name: 'Liberation Sans',
    kind: 'sans',
    resembles: 'Arial',
    stem: 'LiberationSans',
    hasItalic: true,
    bareRegularName: true,
  },
  {
    id: 'carlito',
    name: 'Carlito',
    kind: 'sans',
    resembles: 'Calibri',
    stem: 'Carlito',
    hasItalic: true,
  },
  {
    id: 'roboto',
    name: 'Roboto',
    kind: 'sans',
    stem: 'Roboto',
    hasItalic: true,
  },
  {
    id: 'open-sans',
    name: 'Open Sans',
    kind: 'sans',
    stem: 'OpenSans',
    hasItalic: true,
  },
  {
    id: 'poppins',
    name: 'Poppins',
    kind: 'sans',
    stem: 'Poppins',
    hasItalic: true,
  },
  {
    id: 'liberation-serif',
    name: 'Liberation Serif',
    kind: 'serif',
    resembles: 'Times New Roman',
    stem: 'LiberationSerif',
    hasItalic: true,
    bareRegularName: true,
  },
  {
    id: 'caladea',
    name: 'Caladea',
    kind: 'serif',
    resembles: 'Cambria',
    stem: 'Caladea',
    hasItalic: true,
  },
  {
    id: 'playfair-display',
    name: 'Playfair Display',
    kind: 'serif',
    stem: 'PlayfairDisplay',
    hasItalic: true,
  },
  {
    id: 'liberation-mono',
    name: 'Liberation Mono',
    kind: 'mono',
    resembles: 'Courier New',
    stem: 'LiberationMono',
    hasItalic: true,
    bareRegularName: true,
  },
  {
    id: 'caveat',
    name: 'Caveat',
    kind: 'handwriting',
    stem: 'Caveat',
    hasItalic: false,
  },
];

/** The family new text is set in until the user picks another. */
export const DEFAULT_FONT_ID = 'liberation-sans';

type Variant = 'Regular' | 'Bold' | 'Italic' | 'BoldItalic';

function buildFace(family: CatalogueFamily, bold: boolean, italic: boolean): CatalogueFace {
  const variant: Variant = bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';
  const label = variant === 'BoldItalic' ? 'Bold Italic' : variant === 'Regular' ? '' : variant;
  return {
    familyId: family.id,
    family: family.kind === 'handwriting' ? 'sans' : family.kind,
    bold,
    italic,
    fileName: `${family.stem}-${variant}.ttf`,
    postScriptName: variant === 'Regular' && family.bareRegularName ? family.stem : `${family.stem}-${variant}`,
    displayName: `${family.name} ${label}`.trim(),
  };
}

const FACES: CatalogueFace[] = FONT_FAMILIES.flatMap((family) => {
  const faces = [buildFace(family, false, false), buildFace(family, true, false)];
  if (family.hasItalic) faces.push(buildFace(family, false, true), buildFace(family, true, true));
  return faces;
});

const FACES_BY_NAME = new Map<string, CatalogueFace>();
for (const face of FACES) {
  FACES_BY_NAME.set(face.postScriptName, face);
  // Other programs name a regular style either way: "Roboto" or "Roboto-Regular".
  if (!face.bold && !face.italic) {
    const family = FONT_FAMILIES.find((candidate) => candidate.id === face.familyId)!;
    FACES_BY_NAME.set(family.stem, face);
    FACES_BY_NAME.set(`${family.stem}-Regular`, face);
  }
}

export function findFamily(familyId: string): CatalogueFamily | undefined {
  return FONT_FAMILIES.find((family) => family.id === familyId);
}

/**
 * The font file for a family in a given style. A style the family does not
 * have falls back to the nearest one it does: a slanted style to an upright one.
 */
export function resolveFace(familyId: string, bold: boolean, italic: boolean): CatalogueFace {
  const family = findFamily(familyId);
  if (!family) throw new Error(`There is no font called "${familyId}"`);
  const wanted = (face: CatalogueFace) =>
    face.familyId === familyId && face.bold === bold && face.italic === (italic && family.hasItalic);
  return FACES.find(wanted)!;
}

/**
 * Finds the catalogue font a PDF font is a copy of, going by its name.
 * PDFs that carry only part of a font put six letters and a plus before the name.
 */
export function recogniseFace(fontName: string): CatalogueFace | undefined {
  return FACES_BY_NAME.get(fontName.replace(/^[A-Z]{6}\+/, ''));
}

/** Every font file in the catalogue. */
export function allFaces(): readonly CatalogueFace[] {
  return FACES;
}
