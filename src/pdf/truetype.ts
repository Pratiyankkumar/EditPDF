/**
 * Reads the character map of a TrueType font, to answer one question:
 * does this font have a glyph for a given character?
 */

type GlyphLookup = (codePoint: number) => boolean;

function findTable(view: DataView, tag: string): number | undefined {
  const tableCount = view.getUint16(4);
  for (let i = 0; i < tableCount; i++) {
    const record = 12 + i * 16;
    const name = String.fromCharCode(
      view.getUint8(record),
      view.getUint8(record + 1),
      view.getUint8(record + 2),
      view.getUint8(record + 3),
    );
    if (name === tag) return view.getUint32(record + 8);
  }
  return undefined;
}

/** Format 4: segments of 16-bit characters. */
function readSegmentLookup(view: DataView, table: number): GlyphLookup {
  const segmentCount = view.getUint16(table + 6) / 2;
  const endCodes = table + 14;
  const startCodes = endCodes + segmentCount * 2 + 2;
  const deltas = startCodes + segmentCount * 2;
  const rangeOffsets = deltas + segmentCount * 2;

  return (codePoint) => {
    if (codePoint > 0xffff) return false;
    for (let i = 0; i < segmentCount; i++) {
      const end = view.getUint16(endCodes + i * 2);
      if (codePoint > end) continue;
      const start = view.getUint16(startCodes + i * 2);
      if (codePoint < start) return false;
      const delta = view.getUint16(deltas + i * 2);
      const rangeOffsetAt = rangeOffsets + i * 2;
      const rangeOffset = view.getUint16(rangeOffsetAt);
      if (rangeOffset === 0) return ((codePoint + delta) & 0xffff) !== 0;
      const glyphAt = rangeOffsetAt + rangeOffset + (codePoint - start) * 2;
      if (glyphAt + 2 > view.byteLength) return false;
      return view.getUint16(glyphAt) !== 0;
    }
    return false;
  };
}

/** Format 12: groups of 32-bit characters. */
function readGroupLookup(view: DataView, table: number): GlyphLookup {
  const groupCount = view.getUint32(table + 12);
  const groups = table + 16;
  return (codePoint) => {
    let low = 0;
    let high = groupCount - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const group = groups + middle * 12;
      if (codePoint < view.getUint32(group)) high = middle - 1;
      else if (codePoint > view.getUint32(group + 4)) low = middle + 1;
      else return view.getUint32(group + 8) + (codePoint - view.getUint32(group)) !== 0;
    }
    return false;
  };
}

/** Returns a function that reports whether the font can draw a character. */
export function readGlyphLookup(fontBytes: Uint8Array): GlyphLookup {
  const view = new DataView(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength);
  const cmap = findTable(view, 'cmap');
  if (cmap === undefined) throw new Error('The font has no character map');

  const subtableCount = view.getUint16(cmap + 2);
  let segmentTable: number | undefined;
  let groupTable: number | undefined;
  for (let i = 0; i < subtableCount; i++) {
    const record = cmap + 4 + i * 8;
    const platform = view.getUint16(record);
    const encoding = view.getUint16(record + 2);
    const isUnicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!isUnicode) continue;
    const table = cmap + view.getUint32(record + 4);
    const format = view.getUint16(table);
    if (format === 12) groupTable = table;
    else if (format === 4) segmentTable = table;
  }

  if (groupTable !== undefined) return readGroupLookup(view, groupTable);
  if (segmentTable !== undefined) return readSegmentLookup(view, segmentTable);
  throw new Error('The font has no Unicode character map');
}
