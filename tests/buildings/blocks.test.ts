/** A cell's triangles put in order by the ground they stand on (src/world/dressing/blocks.ts). */
import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { BLOCK, BLOCK_STRIDE, axesAt, sortIntoBlocks } from '../../src/world/dressing/blocks';

/** Loose triangles over a cell of the planet, `big` of them first. */
function litter(n: number, side: number) {
  const rng = new Rng(7), origin = [310, 410, -470] as const, axes = axesAt(...origin);
  const position = new Float32Array(n * 9), index = new Uint16Array(n * 3);
  for (let t = 0; t < n; t++) {
    const a = rng.range(-side / 2, side / 2), b = rng.range(-side / 2, side / 2), u = rng.range(0, 30);
    for (let v = 0; v < 3; v++) {
      const p = [a + rng.range(-2, 2), b + rng.range(-2, 2), u + rng.range(-2, 2)];
      for (let c = 0; c < 3; c++) position[(t * 3 + v) * 3 + c] = p[0] * axes[c] + p[1] * axes[3 + c] + p[2] * axes[6 + c];
      index[t * 3 + v] = t * 3 + v;
    }
  }
  return { position, index, origin, axes };
}

describe('triangles sorted into blocks', () => {
  const N = 900, BIG = 600;
  const { position, index, origin, axes } = litter(N, 128);
  const before = index.slice();
  const blocks = sortIntoBlocks(position, index, BIG * 3, origin);
  const triangle = (i: number) => `${index[i]},${index[i + 1]},${index[i + 2]}`;

  it('keeps every triangle, turned the way it was, and what is big in front', () => {
    const was = (from: number, to: number) => Array.from({ length: (to - from) / 3 }, (_, t) => `${before[from + t * 3]},${before[from + t * 3 + 1]},${before[from + t * 3 + 2]}`).sort();
    const is = (from: number, to: number) => Array.from({ length: (to - from) / 3 }, (_, t) => triangle(from + t * 3)).sort();
    expect(is(0, BIG * 3)).toEqual(was(0, BIG * 3));
    expect(is(BIG * 3, N * 3)).toEqual(was(BIG * 3, N * 3));
  });

  it('gives each block its own stretch of both, one after the other', () => {
    let big = 0, small = BIG * 3;
    for (let i = 0; i < blocks.length; i += BLOCK_STRIDE) {
      expect(blocks[i + 6]).toBe(big);
      expect(blocks[i + 8]).toBe(small);
      big += blocks[i + 7];
      small += blocks[i + 9];
    }
    expect(big).toBe(BIG * 3);
    expect(small).toBe(N * 3);
    // 128 m is four blocks across, five where they are cut at the ends.
    expect(blocks.length / BLOCK_STRIDE).toBeLessThanOrEqual(25);
  });

  it('knows the box round each block', () => {
    for (let i = 0; i < blocks.length; i += BLOCK_STRIDE) {
      expect(blocks[i + 3]).toBeLessThan(BLOCK / 2 + 4);
      expect(blocks[i + 4]).toBeLessThan(BLOCK / 2 + 4);
      for (const part of [6, 8]) {
        for (let j = blocks[i + part]; j < blocks[i + part] + blocks[i + part + 1]; j++) {
          const v = index[j] * 3;
          for (let k = 0; k < 3; k++) {
            let d = 0;
            for (let c = 0; c < 3; c++) d += (position[v + c] - blocks[i + c]) * axes[k * 3 + c];
            expect(Math.abs(d)).toBeLessThan(blocks[i + 3 + k] + 1e-3);
          }
        }
      }
    }
  });
});
