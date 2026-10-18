/**
 * The car's continuous material (DESIGN §13.1): seamless loops computed in plain JavaScript, which
 * the realtime layers (`../car.ts`) play at varying rates. A loop played faster is higher and
 * busier, so one buffer covers a range of revs, a slide's pitch or a spark shower's density with
 * nothing but a playback rate and a gain per frame.
 *
 * - **Engine**: two pulse trains, a putt-putt for low revs and a buzz for high ones. Each firing is
 *   a damped resonance (the exhaust's formants), a pressure bump and a breath of noise, with a
 *   little randomness per firing and a lumpy alternation, so it never sounds like a buzzer.
 * - **Roar**: the mini-turbo's flame, noise fluttering about 26 times a second over a rumble.
 * - **Scrub** and **squeal**: a slide's rubber on asphalt, and the tyres' tonal screech.
 * - **Sparks**: a crackle of tiny bright pings and pops over a sizzle.
 *
 * Every loop is seamless by construction: events are written modulo the loop's length, periodic
 * modulations make whole cycles per loop, and noise is filtered as if the loop repeated forever
 * (one pass to settle the filter on the loop's end, a second to write). Pure maths: tested in Node.
 */
import { mulberry32 } from '../../core/rng';

// ---------------------------------------------------------------------------------------------
// Filters on loops

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** A second-order filter from the Audio EQ Cookbook (the band-pass peaks at 0 dB). */
export function biquad(type: 'lowpass' | 'highpass' | 'bandpass', freq: number, q: number, sampleRate: number): Biquad {
  const w = (2 * Math.PI * Math.min(freq, sampleRate * 0.45)) / sampleRate;
  const c = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  let b0: number;
  let b1: number;
  let b2: number;
  if (type === 'lowpass') {
    b0 = (1 - c) / 2;
    b1 = 1 - c;
    b2 = (1 - c) / 2;
  } else if (type === 'highpass') {
    b0 = (1 + c) / 2;
    b1 = -(1 + c);
    b2 = (1 + c) / 2;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * c) / a0, a2: (1 - alpha) / a0 };
}

/**
 * Filter `x` in place as one period of a signal that repeats forever: a first pass over the loop's
 * last `settle` samples leaves the filter in the state the loop's end puts it in, which is the
 * state its start follows on from, and a second pass over the whole loop writes. The result loops
 * without a seam as long as the filter's ring dies away within `settle` samples: the default, a
 * third of a second at 24 kHz, is over a dozen time constants of the slowest filter here (14 Hz).
 */
export function filterLoop(x: Float32Array, f: Biquad, settle = 8000): Float32Array {
  const n = x.length;
  const { b0, b1, b2, a1, a2 } = f;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = Math.max(0, n - settle); i < n; i++) {
    const xi = x[i];
    const y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = y;
  }
  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
  return x;
}

/** White noise, ±1. */
function white(n: number, rand: () => number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rand() * 2 - 1;
  return out;
}

/**
 * A slow random wander for modulations: white noise low-passed at `cutoff` round the loop, zero
 * mean, peaking at ±1.
 */
export function wander(n: number, cutoff: number, sampleRate: number, rand: () => number): Float32Array {
  const w = white(n, rand);
  // Gently resonant, so one pass is smooth enough for a modulation.
  filterLoop(w, biquad('lowpass', cutoff, 0.9, sampleRate));
  removeMean(w);
  return scalePeak(w, 1);
}

function removeMean(x: Float32Array): void {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i];
  const m = s / x.length;
  for (let i = 0; i < x.length; i++) x[i] -= m;
}

function scalePeak(x: Float32Array, peak: number): Float32Array {
  let m = 0;
  for (let i = 0; i < x.length; i++) {
    const a = x[i] < 0 ? -x[i] : x[i];
    if (a > m) m = a;
  }
  if (m > 1e-12) {
    const g = peak / m;
    for (let i = 0; i < x.length; i++) x[i] *= g;
  }
  return x;
}

function rms(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, x.length));
}

/** Add `src` scaled to an RMS of `level` into `dst`. */
function mixRms(dst: Float32Array, src: Float32Array, level: number): void {
  const r = rms(src);
  if (r < 1e-12) return;
  const g = level / r;
  for (let i = 0; i < dst.length; i++) dst[i] += src[i] * g;
}

/** Normalised loops peak here, like the bank's renders (−1 dBFS). */
const PEAK = 0.891;

/** The finishing touches every loop gets: no DC, a band limit, the bank's peak. */
function finish(x: Float32Array, lowpass: number, highpass: number, sampleRate: number): Float32Array {
  removeMean(x);
  if (highpass > 0) filterLoop(x, biquad('highpass', highpass, 0.707, sampleRate));
  if (lowpass > 0) filterLoop(x, biquad('lowpass', lowpass, 0.707, sampleRate));
  removeMean(x);
  return scalePeak(x, PEAK);
}

/**
 * Add a damped sine round the loop: `amp`·e^(−t/decay)·sin(2π·freq·t + phase) from fractional
 * sample `start`, by complex rotation (two multiplies a sample), until it has fallen 60 dB.
 */
function ping(out: Float32Array, start: number, freq: number, decay: number, amp: number, phase: number, sampleRate: number): void {
  const n = out.length;
  const s0 = Math.ceil(start);
  const t0 = (s0 - start) / sampleRate;
  const len = Math.ceil(decay * 6.9 * sampleRate);
  const w = (2 * Math.PI * freq) / sampleRate;
  const r = Math.exp(-1 / (decay * sampleRate));
  const cr = r * Math.cos(w);
  const sr = r * Math.sin(w);
  const a = amp * Math.exp(-t0 / decay);
  let re = a * Math.cos(phase + 2 * Math.PI * freq * t0);
  let im = a * Math.sin(phase + 2 * Math.PI * freq * t0);
  let idx = ((s0 % n) + n) % n;
  for (let j = 0; j < len; j++) {
    out[idx] += im;
    const nr = re * cr - im * sr;
    im = re * sr + im * cr;
    re = nr;
    if (++idx === n) idx = 0;
  }
}

// ---------------------------------------------------------------------------------------------
// Engine

export interface EngineVoice {
  /** Firings per second at playback rate 1 (rounded to whole firings per loop). */
  firing: number;
  /** Loop length (s). */
  seconds: number;
  /** The exhaust's main resonance (Hz) and its decay time constant (s). */
  formant: number;
  formantDecay: number;
  /** A second, brighter resonance, its decay and its level against the first. */
  formant2: number;
  formant2Decay: number;
  formant2Level: number;
  /** The pressure bump of each firing: a half sine this share of the period long, at this level. */
  bodyWidth: number;
  body: number;
  /** A breath of noise per firing: level, decay (s), low-pass (Hz). */
  noise: number;
  noiseDecay: number;
  noiseCutoff: number;
  /** Alternate firings this much louder and softer: a lumpy, two-stroke lilt. */
  imbalance: number;
  /** Random level (±) and timing (± share of the period) per firing. */
  jitter: number;
  timing: number;
  /** A slow swell over the loop (two cycles per loop), ±. */
  lope: number;
  /** Final band limit (Hz): played at up to about twice the rate, nothing may near the output's Nyquist. */
  lowpass: number;
}

/** Low revs: a soft, lumpy putt-putt with a warm, low formant. */
export const ENGINE_LOW: EngineVoice = {
  firing: 40,
  seconds: 1,
  formant: 230,
  formantDecay: 0.0065,
  formant2: 610,
  formant2Decay: 0.0026,
  formant2Level: 0.5,
  bodyWidth: 0.45,
  body: 0.55,
  noise: 0.35,
  noiseDecay: 0.003,
  noiseCutoff: 2200,
  imbalance: 0.14,
  jitter: 0.12,
  timing: 0.035,
  lope: 0.08,
  lowpass: 4200,
};

/** High revs: a tight, nasal buzz, the kart flat out. */
export const ENGINE_HIGH: EngineVoice = {
  firing: 110,
  seconds: 1,
  formant: 540,
  formantDecay: 0.0021,
  formant2: 1420,
  formant2Decay: 0.0009,
  formant2Level: 0.42,
  bodyWidth: 0.5,
  body: 0.6,
  noise: 0.22,
  noiseDecay: 0.0011,
  noiseCutoff: 3800,
  imbalance: 0.06,
  jitter: 0.07,
  timing: 0.02,
  lope: 0.04,
  lowpass: 5500,
};

export interface EngineLoop {
  data: Float32Array;
  /** The firing frequency at playback rate 1 (Hz): exactly whole firings per loop. */
  baseHz: number;
}

/** One engine loop: every firing written round the loop, then band-limited and normalised. */
export function engineLoop(v: EngineVoice, sampleRate: number, seed: number): EngineLoop {
  const n = Math.round(v.seconds * sampleRate);
  const firings = Math.max(1, Math.round(v.firing * v.seconds));
  const period = n / firings;
  const out = new Float32Array(n);
  const rand = mulberry32(seed);
  const signed = (): number => rand() + rand() - 1;
  const lopePhase = rand() * 2 * Math.PI;
  const bodyLen = Math.max(2, Math.round(v.bodyWidth * period));
  const noiseLen = Math.ceil(v.noiseDecay * 6.9 * sampleRate);
  const noiseA = Math.exp((-2 * Math.PI * v.noiseCutoff) / sampleRate);
  const noiseR = Math.exp(-1 / (v.noiseDecay * sampleRate));
  for (let k = 0; k < firings; k++) {
    const start = k * period + signed() * v.timing * period;
    const amp =
      (1 + (k % 2 === 0 ? v.imbalance : -v.imbalance)) *
      (1 + v.jitter * signed()) *
      (1 + v.lope * Math.sin((4 * Math.PI * k) / firings + lopePhase));
    ping(out, start, v.formant * (1 + 0.05 * signed()), v.formantDecay, amp, 0, sampleRate);
    ping(out, start, v.formant2 * (1 + 0.06 * signed()), v.formant2Decay, amp * v.formant2Level, rand() * 2 * Math.PI, sampleRate);
    // The pressure bump and the breath of noise start on the firing's first whole sample.
    const s0 = Math.ceil(start);
    for (let j = 0; j < bodyLen; j++) {
      const idx = (((s0 + j) % n) + n) % n;
      out[idx] += amp * v.body * Math.sin((Math.PI * j) / bodyLen);
    }
    let lp = 0;
    let env = amp * v.noise;
    for (let j = 0; j < noiseLen; j++) {
      lp = lp * noiseA + (1 - noiseA) * (rand() * 2 - 1);
      const idx = (((s0 + j) % n) + n) % n;
      // The one-pole low-pass loses level with its cutoff; × 3 keeps the breath where it is set.
      out[idx] += 3 * lp * env;
      env *= noiseR;
    }
  }
  return { data: finish(out, v.lowpass, 20, sampleRate), baseHz: (firings * sampleRate) / n };
}

// ---------------------------------------------------------------------------------------------
// Boost, tyres, sparks

/** The mini-turbo's roar: a fluttering flame of noise over a low rumble and a jet's hiss. */
export function roarLoop(sampleRate: number, seed: number, seconds = 1.5): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const rand = mulberry32(seed);
  const out = new Float32Array(n);
  const flame = white(n, rand);
  filterLoop(flame, biquad('highpass', 160, 0.7, sampleRate));
  filterLoop(flame, biquad('lowpass', 1100, 0.7, sampleRate));
  // The flutter: whole cycles per loop, each its own strength, smooth at every boundary.
  const cycles = Math.max(1, Math.round(26 * seconds));
  const per = n / cycles;
  const strength = Array.from({ length: cycles }, () => 0.45 + 0.55 * rand());
  for (let i = 0; i < n; i++) {
    const c = Math.floor(i / per);
    const s = Math.sin((Math.PI * (i - c * per)) / per);
    flame[i] *= 0.45 + 0.55 * strength[c] * s * s;
  }
  mixRms(out, flame, 0.3);
  const rumble = white(n, rand);
  const lp = biquad('lowpass', 150, 0.707, sampleRate);
  filterLoop(rumble, lp);
  filterLoop(rumble, lp);
  mixRms(out, rumble, 0.24);
  const hiss = white(n, rand);
  filterLoop(hiss, biquad('highpass', 3000, 0.707, sampleRate));
  mixRms(out, hiss, 0.035);
  return finish(out, 8000, 30, sampleRate);
}

/** Rubber scrubbing asphalt: two bands of noise, each with its own slow, gritty unevenness. */
export function scrubLoop(sampleRate: number, seed: number, seconds = 1.5): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const rand = mulberry32(seed);
  const out = new Float32Array(n);
  const body = white(n, rand);
  filterLoop(body, biquad('bandpass', 650, 0.7, sampleRate));
  const slow = wander(n, 14, sampleRate, rand);
  for (let i = 0; i < n; i++) body[i] *= 0.65 + 0.35 * slow[i];
  mixRms(out, body, 0.3);
  const grit = white(n, rand);
  filterLoop(grit, biquad('bandpass', 1800, 1.2, sampleRate));
  const fast = wander(n, 45, sampleRate, rand);
  for (let i = 0; i < n; i++) grit[i] *= 0.5 + 0.5 * fast[i];
  mixRms(out, grit, 0.1);
  return finish(out, 4000, 60, sampleRate);
}

/** The squeal's pitch at rate 1 (Hz, rounded to whole cycles per loop). */
export const SQUEAL_HZ = 1080;

/**
 * The tyres' screech: a rubbery tone that wobbles and chatters (stick and slip), with a breath of
 * noise on its pitch. Its phase runs whole cycles per loop and every modulation has whole cycles
 * or zero mean, so the tone meets itself at the seam.
 */
export function squealLoop(sampleRate: number, seed: number, seconds = 1.2): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const loopSeconds = n / sampleRate;
  const rand = mulberry32(seed);
  const fc = Math.round(SQUEAL_HZ * loopSeconds) / loopSeconds;
  // Slow wobble, a quicker shake and a flutter: whole cycles per loop each.
  const mk = [7, 16, 45];
  const mb = [0.028, 0.012, 0.005];
  const mp = [rand() * 6.283, rand() * 6.283, rand() * 6.283];
  const jitter = wander(n, 28, sampleRate, rand);
  const chatter = wander(n, 38, sampleRate, rand);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    let m = 0.008 * jitter[i];
    for (let j = 0; j < 3; j++) m += mb[j] * Math.sin((2 * Math.PI * mk[j] * i) / n + mp[j]);
    const a = Math.min(1, Math.max(0.12, 0.6 + 0.45 * chatter[i])) * (0.85 + 0.15 * Math.sin((2 * Math.PI * 7 * i) / n));
    out[i] = a * (Math.sin(phase) + 0.3 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase));
    phase += (2 * Math.PI * fc * (1 + m)) / sampleRate;
  }
  const breath = white(n, rand);
  filterLoop(breath, biquad('bandpass', fc, 4, sampleRate));
  mixRms(out, breath, rms(out) * 0.3);
  return finish(out, 6500, 300, sampleRate);
}

/**
 * A spark shower's crackle: about 120 tiny bright pings a second (mostly faint, now and then a
 * loud one), a few lower pops, and a flickering sizzle.
 */
export function sparksLoop(sampleRate: number, seed: number, seconds = 2): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const rand = mulberry32(seed);
  const out = new Float32Array(n);
  const lo = Math.log(2400);
  const hi = Math.log(8000);
  for (let t = -Math.log(1 - rand()) / 120; t < seconds; t += -Math.log(1 - rand()) / 120) {
    const u = rand();
    const amp = (0.12 + 0.88 * u * u * u) * (rand() < 0.5 ? -1 : 1);
    ping(out, t * sampleRate, Math.exp(lo + (hi - lo) * rand()), 0.0002 + 0.0007 * rand(), amp, 0, sampleRate);
  }
  for (let t = -Math.log(1 - rand()) / 7; t < seconds; t += -Math.log(1 - rand()) / 7) {
    ping(out, t * sampleRate, 1200 + 900 * rand(), 0.0015 + 0.0015 * rand(), 0.55 + 0.4 * rand(), 0, sampleRate);
  }
  const sizzle = white(n, rand);
  filterLoop(sizzle, biquad('highpass', 5000, 0.707, sampleRate));
  const flicker = wander(n, 18, sampleRate, rand);
  for (let i = 0; i < n; i++) sizzle[i] *= 0.5 + 0.5 * flicker[i];
  mixRms(out, sizzle, rms(out) * 0.35);
  return finish(out, 10000, 1100, sampleRate);
}

/** Every car loop. */
export interface CarLoops {
  engineLow: EngineLoop;
  engineHigh: EngineLoop;
  roar: Float32Array;
  scrub: Float32Array;
  squeal: Float32Array;
  sparks: Float32Array;
}

/**
 * The rate the car loops are made at: their content stays under 10 kHz, so half the usual rate
 * loses nothing a phone plays and halves the start-up work and the memory.
 */
export const CAR_LOOP_RATE = 24000;

/** The loops are made in this many parts of about equal work (a few milliseconds each). */
export const CAR_LOOP_PARTS = 3;

/** Make part `part` of the loops into `out`. */
export function carLoopPart(out: Partial<CarLoops>, part: number, sampleRate: number, seed: (salt: number) => number): void {
  if (part === 0) {
    out.engineLow = engineLoop(ENGINE_LOW, sampleRate, seed(40));
    out.engineHigh = engineLoop(ENGINE_HIGH, sampleRate, seed(41));
  } else if (part === 1) {
    out.roar = roarLoop(sampleRate, seed(42));
    out.scrub = scrubLoop(sampleRate, seed(43));
  } else {
    out.squeal = squealLoop(sampleRate, seed(44));
    out.sparks = sparksLoop(sampleRate, seed(45));
  }
}

/** Every car loop at once. */
export function carLoops(sampleRate: number, seed: (salt: number) => number): CarLoops {
  const out: Partial<CarLoops> = {};
  for (let part = 0; part < CAR_LOOP_PARTS; part++) carLoopPart(out, part, sampleRate, seed);
  return out as CarLoops;
}
