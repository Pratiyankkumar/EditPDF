// Writing systems whose letters change shape or order depending on their
// neighbours. The editor places characters one after another, left to right,
// so text in these would come out wrong even when the font has the letters.
const SHAPED_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0300, 0x036f], // combining accents
  [0x0590, 0x08ff], // Hebrew, Arabic, Syriac, Thaana and relatives
  [0x0900, 0x109f], // Indic scripts, Thai, Lao, Tibetan, Myanmar
  [0x1780, 0x18af], // Khmer, Mongolian
  [0x1ab0, 0x1aff], // more combining accents
  [0x1dc0, 0x1dff],
  [0x200c, 0x200f], // joiners and direction marks
  [0x202a, 0x202e],
  [0x20d0, 0x20ff],
  [0xa800, 0xabff], // more Indic and South-East Asian scripts
  [0xfb1d, 0xfdff], // Hebrew and Arabic presentation forms
  [0xfe00, 0xfe0f], // variation selectors
  [0xfe20, 0xfe2f],
  [0xfe70, 0xfeff],
  [0x10800, 0x10fff], // historic right-to-left scripts
  [0x11000, 0x11fff], // more Indic scripts
  [0x1e800, 0x1efff], // Adlam, Arabic mathematical letters
];

/** True for a character that only reads correctly once shaped or reordered. */
export function needsShaping(codePoint: number): boolean {
  return SHAPED_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last);
}
