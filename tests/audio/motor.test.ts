import { describe, expect, it } from 'vitest';
import { mixSeed } from '../../src/core/rng';
import { CAR_LOOP_RATE, ENGINE_HIGH, ENGINE_LOW, SQUEAL_HZ, biquad, carLoops, engineLoop, filterLoop, type CarLoops } from '../../src/audio/synth/motor';

const SR = CAR_LOOP_RATE;
const loops: CarLoops = carLoops(SR, (salt) => mixSeed(0x50c4e7, salt));
const all: [string, Float32Array][] = [
  ['engineLow', loops.engineLow.data],
  ['engineHigh', loops.engineHigh.data],
  ['roar', loops.roar],
  ['scrub', loops.scrub],
  ['squeal', loops.squeal],
  ['sparks', loops.sparks],
];

function rmsOf(x: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / x.length);
}

/** Second differences round the loop (x[i+1] − 2x[i] + x[i−1]): a seam's jump shows in two of them. */
function bends(x: Float32Array): Float64Array {
  const n = x.length;
  const d = new Float64Array(n);
  for (let i = 0; i < n; i++) d[i] = x[(i + 1) % n] - 2 * x[i] + x[(i + n - 1) % n];
  return d;
}

/**
 * Whether the seam bends the signal like the loop does anywhere else: under four times the RMS
 * (smooth noise, tones), or among the loop's own sharpest bends (a pulse train has sharp onsets by
 * nature). A cut that is not a period jumps, and a jump is a sharp bend on both sides of it.
 */
function seamIsOrdinary(x: Float32Array): boolean {
  const d = bends(x);
  const seam = Math.max(Math.abs(d[0]), Math.abs(d[d.length - 1]));
  const sorted = Float64Array.from(d, Math.abs).sort();
  return seam <= Math.max(4 * rmsOf(d), sorted[Math.floor(sorted.length * 0.995)]) + 1e-9;
}

/** The lag in [lo, hi] (samples) where the circular autocorrelation peaks. */
function bestLag(x: Float32Array, lo: number, hi: number): number {
  let best = lo;
  let bestV = -Infinity;
  for (let lag = lo; lag <= hi; lag++) {
    let s = 0;
    for (let i = 0; i < x.length; i++) s += x[i] * x[(i + lag) % x.length];
    if (s > bestV) {
      bestV = s;
      best = lag;
    }
  }
  return best;
}

describe('car loops', () => {
  it('are finite, normalised and centred', () => {
    for (const [name, x] of all) {
      let peak = 0;
      let sum = 0;
      for (let i = 0; i < x.length; i++) {
        expect(Number.isFinite(x[i]), name).toBe(true);
        peak = Math.max(peak, Math.abs(x[i]));
        sum += x[i];
      }
      expect(peak, name).toBeCloseTo(0.891, 3);
      expect(Math.abs(sum / x.length), name).toBeLessThan(1e-4);
      // Not a few spikes in silence: a continuous layer has body.
      expect(rmsOf(x), name).toBeGreaterThan(0.04);
    }
  });

  it('loop without a seam: the step from the last sample to the first is an ordinary one', () => {
    for (const [name, x] of all) expect(seamIsOrdinary(x), name).toBe(true);
    // The check has teeth: the squeal cut anywhere but at its period mostly jumps at the seam.
    let jumps = 0;
    for (let k = 0; k < 20; k++) if (!seamIsOrdinary(loops.squeal.slice(k * 997, k * 997 + Math.round(SR * 0.73)))) jumps++;
    expect(jumps).toBeGreaterThan(10);
  });

  it('make whole firings per loop, at the voice’s firing rate', () => {
    for (const [loop, v] of [
      [loops.engineLow, ENGINE_LOW],
      [loops.engineHigh, ENGINE_HIGH],
    ] as const) {
      expect(loop.baseHz).toBeCloseTo(v.firing, 6);
      expect((loop.baseHz * loop.data.length) / SR).toBeCloseTo(Math.round(v.firing * v.seconds), 9);
      // The loop's own period is the firing period.
      const period = SR / loop.baseHz;
      expect(Math.abs(bestLag(loop.data, Math.round(period * 0.6), Math.round(period * 1.4)) - period)).toBeLessThanOrEqual(2);
    }
  });

  it('keep each engine’s character: the buzz brighter than the putt', () => {
    const zeroCrossings = (x: Float32Array): number => {
      let n = 0;
      for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 !== x[i] < 0) n++;
      return n;
    };
    expect(zeroCrossings(loops.engineHigh.data)).toBeGreaterThan(zeroCrossings(loops.engineLow.data) * 1.5);
  });

  it('squeal at its pitch', () => {
    const period = SR / SQUEAL_HZ;
    const lag = bestLag(loops.squeal, Math.round(period * 0.7), Math.round(period * 1.3));
    expect(Math.abs(lag - period)).toBeLessThanOrEqual(2);
  });

  it('are the same for the same seed and differ for another', () => {
    const a = engineLoop(ENGINE_LOW, SR, 7).data;
    const b = engineLoop(ENGINE_LOW, SR, 7).data;
    const c = engineLoop(ENGINE_LOW, SR, 8).data;
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('filter a loop as if it repeated forever', () => {
    // A sine of whole cycles through a low-pass: still a clean sine, seam and all.
    const n = 4800;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = Math.sin((2 * Math.PI * 30 * i) / n);
    filterLoop(x, biquad('lowpass', 2000, 0.707, SR));
    expect(seamIsOrdinary(x)).toBe(true);
    expect(rmsOf(x)).toBeCloseTo(Math.SQRT1_2, 2);
  });
});
