// Where on the screen a word of the tagline lights up, as a share of the window height from the top.
const TRIGGER_LINE = 0.75;
// The least scrolling the whole tagline is spread over, as a share of the window height,
// so that a short tagline still lights up word by word instead of all at once.
const MIN_TRAVEL = 0.4;

/**
 * How many words of the tagline should be lit, given where its block sits on screen.
 * Words light up in reading order as the block rises past the trigger line.
 */
export function litWordCount(blockTop: number, blockHeight: number, windowHeight: number, wordCount: number): number {
  if (wordCount <= 0 || windowHeight <= 0) return 0;
  const travel = Math.max(blockHeight, windowHeight * MIN_TRAVEL);
  const progress = (windowHeight * TRIGGER_LINE - blockTop) / travel;
  return Math.min(wordCount, Math.max(0, Math.ceil(progress * wordCount)));
}
