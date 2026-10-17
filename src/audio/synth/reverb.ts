/**
 * Generated reverb impulse responses (DESIGN §13.2): decaying stereo noise with frequency-dependent
 * damping (highs die first, as in a real room), a pre-delay, and a few early reflections. Two are
 * made: a lush hall for the music and a short street-canyon space for the effects. Pure maths:
 * tested in Node; the bank copies them into AudioBuffers for ConvolverNodes.
 */
import { mulberry32 } from '../../core/rng';

export interface ImpulseOptions {
  sampleRate: number;
  /** Length of the response (s). */
  seconds: number;
  /** Time for the tail to fall 60 dB (s). */
  rt60: number;
  /** Silence before the first reflection (s). */
  preDelay: number;
  /** Low-pass corner of the tail at its start and at its end (Hz): highs decay faster. */
  brightStart: number;
  brightEnd: number;
  /** Early reflections: [time after the pre-delay (s), gain] per tap. */
  early: readonly (readonly [number, number])[];
  seed: number;
}

/** The music's hall: about two seconds, warm. */
export const MUSIC_HALL: Omit<ImpulseOptions, 'sampleRate'> = {
  seconds: 2.4,
  rt60: 2.0,
  preDelay: 0.018,
  brightStart: 9000,
  brightEnd: 1800,
  early: [
    [0.007, 0.5],
    [0.013, 0.38],
    [0.021, 0.3],
    [0.031, 0.22],
  ],
  seed: 0x5eed,
};

/** The effects' street canyon: slap-back from the facades and a short, darker tail. */
export const STREET: Omit<ImpulseOptions, 'sampleRate'> = {
  seconds: 1.1,
  rt60: 0.9,
  preDelay: 0.01,
  brightStart: 6500,
  brightEnd: 1500,
  early: [
    [0.023, 0.45],
    [0.041, 0.32],
    [0.067, 0.26],
    [0.097, 0.18],
  ],
  seed: 0xc4a7,
};

/**
 * A stereo impulse response, normalised to unit energy per channel, so a ConvolverNode with
 * `normalize = false` passes a broadband signal at about its own level and the send sets the mix.
 */
export function generateImpulse(o: ImpulseOptions): [Float32Array, Float32Array] {
  const length = Math.max(1, Math.round(o.seconds * o.sampleRate));
  const pre = Math.round(o.preDelay * o.sampleRate);
  const out: [Float32Array, Float32Array] = [new Float32Array(length), new Float32Array(length)];
  for (let c = 0; c < 2; c++) {
    const rand = mulberry32(o.seed + c * 7919);
    const ch = out[c];
    let lp = 0;
    const decayPerSample = Math.log(1000) / (o.rt60 * o.sampleRate);
    for (let i = pre; i < length; i++) {
      const t = (i - pre) / (length - pre);
      // The one-pole low-pass closes from brightStart to brightEnd over the tail.
      const corner = o.brightStart * Math.pow(o.brightEnd / o.brightStart, t);
      const a = 1 - Math.exp((-2 * Math.PI * corner) / o.sampleRate);
      lp += a * (rand() * 2 - 1 - lp);
      // A short fade-in keeps the tail from starting with a click.
      const fadeIn = Math.min(1, (i - pre) / (0.004 * o.sampleRate));
      ch[i] = lp * Math.exp(-decayPerSample * (i - pre)) * fadeIn;
    }
    // Early reflections, offset a little per channel for width.
    for (const [time, gain] of o.early) {
      const at = pre + Math.round((time * (c === 0 ? 1 : 1.07)) * o.sampleRate);
      if (at < length) ch[at] += gain * (c === 0 ? 1 : -1) * (0.6 + 0.4 * rand());
    }
    // Fade the very end so truncation is silent.
    const tail = Math.min(length, Math.round(0.05 * o.sampleRate));
    for (let i = 0; i < tail; i++) ch[length - 1 - i] *= i / tail;
    let energy = 0;
    for (let i = 0; i < length; i++) energy += ch[i] * ch[i];
    const g = energy > 0 ? 1 / Math.sqrt(energy) : 1;
    for (let i = 0; i < length; i++) ch[i] *= g;
  }
  return out;
}
