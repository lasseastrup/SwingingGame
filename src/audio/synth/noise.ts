/**
 * Seeded noise and loop helpers, computed in plain JavaScript: the raw material for the wind, the
 * filtered-noise effects and the reverb, identical on every device. Pure maths: tested in Node.
 */
import { mulberry32 } from '../../core/rng';

export type NoiseKind = 'white' | 'pink' | 'brown';

/** Fill `out` with noise of the given colour, peaking near ±1. */
export function fillNoise(out: Float32Array, kind: NoiseKind, seed: number): Float32Array {
  const rand = mulberry32(seed);
  if (kind === 'white') {
    for (let i = 0; i < out.length; i++) out[i] = rand() * 2 - 1;
    return out;
  }
  if (kind === 'pink') {
    // Paul Kellet's economy pink filter: −3 dB per octave within 0.05 dB over the audio band.
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < out.length; i++) {
      const w = rand() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return out;
  }
  // Brown: integrated white noise with a leak, so it never drifts off.
  let last = 0;
  for (let i = 0; i < out.length; i++) {
    const w = rand() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;
    out[i] = last * 3.5;
  }
  return out;
}

/**
 * Make `data` loop seamlessly: the last `fade` samples are cross-faded (equal power) into the
 * first ones, and the result is `data.length − fade` long.
 */
export function makeLoop(data: Float32Array, fade: number): Float32Array {
  const n = data.length - fade;
  const out = new Float32Array(n);
  out.set(data.subarray(0, n));
  for (let i = 0; i < fade; i++) {
    const t = (i + 0.5) / fade;
    const a = Math.sin(t * Math.PI * 0.5);
    const b = Math.cos(t * Math.PI * 0.5);
    out[i] = data[i] * a + data[n + i] * b;
  }
  return out;
}

/** Scale so the peak is `peak`; returns the gain applied (1 when silent). */
export function normalisePeak(channels: Float32Array[], peak: number): number {
  let max = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) max = Math.max(max, Math.abs(ch[i]));
  if (max < 1e-9) return 1;
  const g = peak / max;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= g;
  return g;
}

/** Linear fade-out over the last `samples` samples, so a truncated tail never clicks. */
export function fadeOut(ch: Float32Array, samples: number): void {
  const n = Math.min(samples, ch.length);
  for (let i = 0; i < n; i++) ch[ch.length - 1 - i] *= i / n;
}
