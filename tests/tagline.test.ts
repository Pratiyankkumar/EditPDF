import { describe, expect, it } from 'vitest';
import { litWordCount } from '../src/landing/tagline.ts';

// A window 1000px tall: words light up as the block rises past 750px from the top,
// and the whole tagline is spread over at least 400px of scrolling.
const WINDOW = 1000;
const WORDS = 10;

describe('litWordCount', () => {
  it('lights nothing while the tagline is below the trigger line', () => {
    expect(litWordCount(900, 200, WINDOW, WORDS)).toBe(0);
    expect(litWordCount(750, 200, WINDOW, WORDS)).toBe(0);
  });

  it('lights the first word as soon as the tagline crosses the line', () => {
    expect(litWordCount(749, 200, WINDOW, WORDS)).toBe(1);
  });

  it('lights words in step with how far the tagline has travelled', () => {
    // 200px past the line, out of 400px of travel, is half the words.
    expect(litWordCount(550, 200, WINDOW, WORDS)).toBe(5);
  });

  it('lights every word once the travel is complete, and never more', () => {
    expect(litWordCount(350, 200, WINDOW, WORDS)).toBe(WORDS);
    expect(litWordCount(-2000, 200, WINDOW, WORDS)).toBe(WORDS);
  });

  it('spreads a tall tagline over its own height', () => {
    // An 800px block needs 800px of scrolling, so 400px lights half.
    expect(litWordCount(350, 800, WINDOW, WORDS)).toBe(5);
  });

  it('never lights more words as the tagline moves back down the screen', () => {
    let previous = WORDS;
    for (let top = -200; top <= 1000; top += 25) {
      const count = litWordCount(top, 200, WINDOW, WORDS);
      expect(count).toBeLessThanOrEqual(previous);
      previous = count;
    }
  });

  it('copes with an empty tagline or a window with no height', () => {
    expect(litWordCount(0, 200, WINDOW, 0)).toBe(0);
    expect(litWordCount(0, 200, 0, WORDS)).toBe(0);
  });
});
