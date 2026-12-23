/** Lit windows (src/world/buildings/windows.ts): the hash is pinned, as the facade shader's copy must match it. */
import { describe, expect, it } from 'vitest';
import { hash32, windowHash, windowOccupancy, windowSeed, windowValue } from '../../src/world/buildings/windows';

describe('window hash', () => {
  it('is lowbias32, pinned: the GLSL copy in WINDOW_GLSL must give these too', () => {
    // An independent 64-bit reference of the same hash.
    const ref = (x: number) => {
      let v = BigInt(x) & 0xffffffffn;
      v ^= v >> 16n;
      v = (v * 0x7feb352dn) & 0xffffffffn;
      v ^= v >> 15n;
      v = (v * 0x846ca68bn) & 0xffffffffn;
      v ^= v >> 16n;
      return Number(v);
    };
    for (const x of [0, 1, 0xdeadbeef, 123456789, 0xffffffff, 0x80000000]) expect(hash32(x)).toBe(ref(x));
    expect([hash32(1), hash32(0xdeadbeef), hash32(123456789)]).toEqual([1753845952, 3861431939, 2834422664]);
    // If these change, every window relights: the shader's copy must change with them.
    expect([windowSeed(12, 3, 1), windowSeed(1234, 0, 0)]).toEqual([33095, 59723]);
    expect([Math.round(windowHash(4321, 2, 7) * 16777216), Math.round(windowHash(65535, 255, 255) * 16777216)]).toEqual([5611350, 6776962]);
  });

  it('spreads windows evenly over [0, 1)', () => {
    const bins = new Array(10).fill(0);
    for (let s = 0; s < 40; s++) for (let k = 0; k < 20; k++) for (let j = 0; j < 12; j++) bins[Math.floor(windowHash(windowSeed(s, k % 4, k), k, j) * 10)]++;
    const n = 40 * 20 * 12;
    for (const b of bins) expect(Math.abs(b / n - 0.1)).toBeLessThan(0.015);
  });
});

describe('window light', () => {
  it('gives storeys an occupancy round 1, and windows a light value that is their hash over it', () => {
    let sum = 0;
    for (let s = 0; s < 200; s++) for (let k = 0; k < 10; k++) {
      const o = windowOccupancy(s, k);
      expect(o).toBeGreaterThanOrEqual(0.55);
      expect(o).toBeLessThan(1.45);
      sum += o;
      expect(windowValue(s, k, 3)).toBeCloseTo(windowHash(s, k, 3) / o, 12);
    }
    expect(Math.abs(sum / 2000 - 1)).toBeLessThan(0.03);
  });
});
