import { describe, expect, it } from 'vitest';
import { commonestColor, isShapeTool } from '../src/shapeTools.ts';

/** Pixels of the colours given, each with how many there are of it. */
function pixels(...groups: Array<[colour: [number, number, number], count: number]>): Uint8ClampedArray {
  const bytes: number[] = [];
  for (const [colour, count] of groups) {
    for (let index = 0; index < count; index++) bytes.push(...colour, 255);
  }
  return new Uint8ClampedArray(bytes);
}

describe('reading the colour of the paper', () => {
  it('is the colour most of the pixels have', () => {
    expect(commonestColor(pixels([[255, 255, 255], 40], [[0, 0, 0], 9]))).toBe('#ffffff');
    expect(commonestColor(pixels([[20, 63, 92], 30], [[255, 255, 255], 12], [[0, 0, 0], 3]))).toBe('#143f5c');
  });

  it('counts colours a hair apart together, as on a scan, and gives their average', () => {
    const paper = pixels([[250, 248, 241], 10], [[252, 250, 243], 10], [[254, 252, 245], 10], [[30, 30, 30], 25]);
    expect(commonestColor(paper)).toBe('#fcfaf3');
  });

  it('is white when there is nothing to go by', () => {
    expect(commonestColor(new Uint8ClampedArray(0))).toBe('#ffffff');
  });
});

describe('telling the tools apart', () => {
  it('knows which of them put a shape on the page', () => {
    expect(['whiteout', 'highlight', 'tick', 'cross'].every((tool) => isShapeTool(tool as never))).toBe(true);
    expect(isShapeTool('edit-text')).toBe(false);
    expect(isShapeTool('add-text')).toBe(false);
  });
});
