/**
 * The synthesis toolkit every recipe is written with: oscillators, noise, filters, a soft-clip
 * shaper and envelopes, on any BaseAudioContext (an OfflineAudioContext at start-up, the live
 * context for the real-time voices).
 *
 * Recipes build from the output backwards: each factory takes the node it feeds (`dest`) last and
 * returns the new node, so a chain reads `noise → filter → envelope → out` from the bottom up.
 * Times are seconds after the sound's start (`t0`).
 */
import { Rng } from '../../core/rng';

export interface NoiseSet {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
}

const shaperCurves = new Map<number, Float32Array<ArrayBuffer>>();

/** A tanh soft-clip curve normalised to ±1, cached per drive. */
export function softClipCurve(drive: number): Float32Array<ArrayBuffer> {
  let c = shaperCurves.get(drive);
  if (!c) {
    c = new Float32Array(1025);
    const norm = Math.tanh(drive);
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      c[i] = Math.tanh(drive * x) / norm;
    }
    shaperCurves.set(drive, c);
  }
  return c;
}

export class Kit {
  /** Where the current sound goes. */
  out: AudioNode;
  /** Context time of the current sound's start. */
  t0 = 0;
  rng: Rng;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly noiseSet: NoiseSet | null,
    out: AudioNode,
    seed = 1,
  ) {
    this.out = out;
    this.rng = new Rng(seed);
  }

  /** A uniform random number in [a, b) from the current sound's seed. */
  r(a: number, b: number): number {
    return this.rng.range(a, b);
  }

  /** Context time of `t` seconds into the sound. */
  at(t: number): number {
    return this.t0 + t;
  }

  gain(value: number, dest: AudioNode | AudioParam): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    connect(g, dest);
    return g;
  }

  osc(type: OscillatorType, freq: number, start: number, dur: number, dest: AudioNode | AudioParam, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, this.at(start));
    if (detune) o.detune.setValueAtTime(detune, this.at(start));
    connect(o, dest);
    o.start(this.at(start));
    o.stop(this.at(start + dur));
    return o;
  }

  /** Noise of a colour from the shared buffers, from a random point in them. */
  noise(kind: keyof NoiseSet, start: number, dur: number, dest: AudioNode, rate = 1): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    const buf = this.noiseSet![kind];
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    connect(src, dest);
    src.start(this.at(start), this.r(0, Math.max(0, buf.duration - 0.05)));
    src.stop(this.at(start + dur));
    return src;
  }

  filter(type: BiquadFilterType, freq: number, q: number, dest: AudioNode, gainDb = 0): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    kRate(f);
    f.type = type;
    f.frequency.setValueAtTime(freq, this.at(0));
    f.Q.setValueAtTime(q, this.at(0));
    if (gainDb) f.gain.setValueAtTime(gainDb, this.at(0));
    connect(f, dest);
    return f;
  }

  lp(freq: number, q: number, dest: AudioNode): BiquadFilterNode {
    return this.filter('lowpass', freq, q, dest);
  }

  hp(freq: number, q: number, dest: AudioNode): BiquadFilterNode {
    return this.filter('highpass', freq, q, dest);
  }

  bp(freq: number, q: number, dest: AudioNode): BiquadFilterNode {
    return this.filter('bandpass', freq, q, dest);
  }

  /** Soft clipping: adds the harmonics that let low thuds read on a phone's speaker. */
  shaper(drive: number, dest: AudioNode): WaveShaperNode {
    const s = this.ctx.createWaveShaper();
    s.curve = softClipCurve(drive);
    // No oversampling: what is shaped here is already low-passed or low in pitch, so the soft
    // clip's harmonics stay far below the Nyquist frequency, and oversampling costs a lot.
    s.oversample = 'none';
    connect(s, dest);
    return s;
  }

  pan(value: number, dest: AudioNode): StereoPannerNode | GainNode {
    if (typeof this.ctx.createStereoPanner !== 'function') return this.gain(1, dest);
    const p = this.ctx.createStereoPanner();
    p.pan.setValueAtTime(value, this.at(0));
    connect(p, dest);
    return p;
  }

  // ------------------------------------------------------------------------------------------
  // Envelopes

  set(param: AudioParam, t: number, v: number): void {
    param.setValueAtTime(v, this.at(t));
  }

  /** Percussive: from 0 up to `peak` in `attack`, then an exponential decay with time constant `decay`. */
  perc(param: AudioParam, t: number, peak: number, attack: number, decay: number): void {
    param.setValueAtTime(0, this.at(t));
    param.linearRampToValueAtTime(peak, this.at(t + attack));
    param.setTargetAtTime(0, this.at(t + attack), decay);
  }

  /**
   * Attack to `peak`, decay (time constant `d`) to `sustain`·peak, then release (time constant
   * `r`) from `gate` seconds after `t`.
   */
  adsr(param: AudioParam, t: number, peak: number, a: number, d: number, sustain: number, gate: number, r: number): void {
    param.setValueAtTime(0, this.at(t));
    param.linearRampToValueAtTime(peak, this.at(t + a));
    param.setTargetAtTime(peak * sustain, this.at(t + a), d);
    param.setTargetAtTime(0, this.at(t + Math.max(gate, a)), r);
  }

  /** Exponential sweep (both ends positive). */
  sweep(param: AudioParam, t: number, from: number, to: number, dur: number): void {
    param.setValueAtTime(from, this.at(t));
    param.exponentialRampToValueAtTime(to, this.at(t + dur));
  }

  /** Linear ramp from wherever the parameter is to `v`, ending at `t`. */
  rampTo(param: AudioParam, t: number, v: number): void {
    param.linearRampToValueAtTime(v, this.at(t));
  }

  /** Glide toward `v` from `t` with time constant `tc`. */
  toward(param: AudioParam, t: number, v: number, tc: number): void {
    param.setTargetAtTime(v, this.at(t), tc);
  }
}

/**
 * Let a filter's parameters update once per render quantum (128 samples, under 3 ms) instead of
 * every sample: an automated a-rate frequency makes the filter recompute its coefficients per
 * sample, which costs several times the filtering itself, and envelopes do not need it.
 */
export function kRate(f: BiquadFilterNode): BiquadFilterNode {
  if ('automationRate' in f.frequency) {
    try {
      f.frequency.automationRate = 'k-rate';
      f.Q.automationRate = 'k-rate';
      f.gain.automationRate = 'k-rate';
      f.detune.automationRate = 'k-rate';
    } catch {
      // Older engines fix the rate; they just pay more.
    }
  }
  return f;
}

/** Connect to a node or a parameter (duck-typed, so it works with any context implementation). */
export function connect(node: AudioNode, dest: AudioNode | AudioParam): void {
  if (typeof (dest as AudioParam).setValueAtTime === 'function') node.connect(dest as AudioParam);
  else node.connect(dest as AudioNode);
}

/** How to render one sound and its variations. */
export interface SoundRecipe {
  /** Length of one variation (s), tail included. */
  duration: number;
  channels: 1 | 2;
  variants: number;
  /**
   * 'family' (the default): one gain for all variations, so their differences stay; 'each': every
   * variation to the same peak (pitched notes).
   */
  normalise?: 'family' | 'each';
  /** Build variation `variant` into `k.out`, starting at `k.t0`. */
  build(k: Kit, variant: number): void;
}
