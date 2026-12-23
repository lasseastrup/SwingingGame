import { describe, expect, it } from 'vitest';
import { crisp, crispLoop } from '../../src/audio/crisp';

/** How a tone recorded at 32 kHz comes out of a browser that plays it at 48 (dB): straight lines from sample to sample. */
function played(f: number, x: Float32Array): number {
  let re = 0;
  let im = 0;
  const n = 48000;
  for (let i = 0; i < n; i++) {
    const at = (i * 32000) / 48000 + 100;
    const k = Math.floor(at);
    const y = x[k] + (at - k) * (x[k + 1] - x[k]);
    re += y * Math.cos((2 * Math.PI * f * i) / 48000);
    im += y * Math.sin((2 * Math.PI * f * i) / 48000);
  }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / n);
}
const tone = (f: number): Float32Array => Float32Array.from({ length: 33000 }, (_, i) => Math.sin((2 * Math.PI * f * i) / 32000));

describe('crisp', () => {
  it('gives a recording back what playing it takes away', () => {
    for (const [f, least, most, now] of [[500, 0, 0.1, 0.1], [4000, 0.3, 0.6, 0.5], [7900, 1.5, 2, 0.8], [11300, 3.2, 4, 0.5], [14000, 5.2, 6.2, 2.1]]) {
      const x = tone(f);
      const lost = -played(f, x);
      const y = new Float32Array(x.length);
      crisp(x, 0, x.length, y);
      expect(lost, `${f} Hz`).toBeGreaterThan(least - 0.01);
      expect(lost, `${f} Hz`).toBeLessThan(most);
      expect(Math.abs(played(f, y)), `${f} Hz, crisp`).toBeLessThan(now);
    }
  });

  it('cuts a piece out of a pack, and may do it in place', () => {
    const x = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i * i));
    const whole = new Float32Array(64);
    crisp(x, 0, 64, whole);
    const part = new Float32Array(20);
    crisp(x, 30, 20, part);
    expect([...part]).toEqual([...whole.subarray(30, 50)]);
    const ints = new Int16Array(4).fill(16384);
    const out = new Float32Array(2);
    crisp(ints, 1, 2, out, 1 / 32768);
    expect([...out]).toEqual([0.5, 0.5]);
    crisp(x, 0, 64, x);
    expect([...x]).toEqual([...whole]);
  });

  it('does not care where a loop begins', () => {
    const x = Float32Array.from({ length: 50 }, (_, i) => Math.sin(i * i));
    const turned = Float32Array.from({ length: 50 }, (_, i) => x[(i + 17) % 50]);
    crispLoop(x);
    crispLoop(turned);
    for (let i = 0; i < 50; i++) expect(turned[i]).toBeCloseTo(x[(i + 17) % 50], 6);
  });

  it('is silent beyond the end', () => {
    const out = new Float32Array(8).fill(9);
    crisp(new Float32Array(4), 2, 8, out);
    expect([...out]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
