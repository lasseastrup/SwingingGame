/**
 * Measuring rendered audio, for the sandbox and the harness (we cannot listen, so we measure):
 * sample and true peak, RMS, clipping, where the sound starts and ends, its envelope, attack and
 * decay, spectral centroid, a periodic sound's fundamental, and loudness by ITU-R BS.1770-4
 * (K-weighted, gated, in LUFS). Also
 * WAV encoding so renders can be saved and listened to later.
 *
 * Pure functions on Float32Arrays: tested in Node. Not used by the game itself.
 */

export interface Stats {
  sampleRate: number;
  channels: number;
  /** Buffer length (s). */
  length: number;
  /** From the first to the last sample within 60 dB of the peak (s). */
  activeStart: number;
  activeEnd: number;
  duration: number;
  peakDb: number;
  /** Peak of the 4× oversampled signal: what a DAC would reach (dBTP). */
  truePeakDb: number;
  /** RMS over the active part (dBFS). */
  rmsDb: number;
  /** Samples at or beyond ±0.999. */
  clipped: number;
  /** Time from the start of the sound to its loudest 10 ms (s). */
  attack: number;
  /** Time from the loudest 10 ms until 20 dB below it (s). */
  decay20: number;
  /** RMS of the last 10 ms relative to the peak window (dB): how cleanly it ends. */
  tailDb: number;
  /** Magnitude-weighted mean frequency of the active part (Hz). */
  centroid: number;
  /** Integrated loudness (LUFS), or for sounds under 0.4 s the loudness of the whole sound. */
  lufs: number;
  /** Loudest 400 ms block (LUFS). */
  momentaryMax: number;
  /**
   * Loudest 100 ms block, K-weighted (LUFS-like): a fairer measure for short transients, which
   * the ear integrates over about that long, than a 400 ms block mostly made of silence.
   */
  shortMax: number;
  dcOffset: number;
  /** 10 ms RMS envelope in dB, resampled to at most 48 points. */
  envelope: number[];
}

const db = (x: number): number => (x > 1e-12 ? 20 * Math.log10(x) : -240);

export function peak(channels: readonly Float32Array[]): number {
  let m = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) {
    const a = Math.abs(ch[i]);
    if (a > m) m = a;
  }
  return m;
}

/** Peak after 4× oversampling with a windowed-sinc interpolator (an estimate of the true peak). */
export function truePeak(channels: readonly Float32Array[]): number {
  const taps = 12;
  const phases = 4;
  const kernel: Float64Array[] = [];
  for (let p = 1; p < phases; p++) {
    const k = new Float64Array(taps * 2);
    const frac = p / phases;
    for (let j = 0; j < taps * 2; j++) {
      const x = j - taps + 1 - frac;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / taps);
      k[j] = sinc * w;
    }
    kernel.push(k);
  }
  let m = peak(channels);
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      for (const k of kernel) {
        let acc = 0;
        for (let j = 0; j < k.length; j++) {
          const idx = i + j - taps + 1;
          if (idx >= 0 && idx < ch.length) acc += ch[idx] * k[j];
        }
        const a = Math.abs(acc);
        if (a > m) m = a;
      }
    }
  }
  return m;
}

function windowRms(channels: readonly Float32Array[], from: number, to: number): number {
  let s = 0;
  let n = 0;
  for (const ch of channels) for (let i = Math.max(0, from); i < Math.min(ch.length, to); i++) {
    s += ch[i] * ch[i];
    n++;
  }
  return n ? Math.sqrt(s / n) : 0;
}

// ---------------------------------------------------------------------------------------------
// Loudness (ITU-R BS.1770-4)

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** The two K-weighting stages for any sample rate (the formulas behind the standard's 48 kHz table). */
export function kWeighting(sampleRate: number): [Biquad, Biquad] {
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sampleRate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sampleRate);
  a0 = 1 + K / Q + K * K;
  const highpass: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, highpass];
}

function filter(x: Float32Array, f: Biquad): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = f.b0 * x[i] + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/**
 * Integrated loudness (LUFS) with the standard's absolute (−70 LUFS) and relative (−10 LU) gates
 * over 400 ms blocks with 75 % overlap, and the loudest block. Channels count with weight 1 (left,
 * right, or a mono effect). A sound shorter than one block is measured as a single block.
 */
export function loudness(
  channels: readonly Float32Array[],
  sampleRate: number,
  blockSeconds = 0.4,
): { integrated: number; momentaryMax: number } {
  const [shelf, hp] = kWeighting(sampleRate);
  const weighted = channels.map((ch) => {
    const a = filter(ch, shelf);
    const f32 = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) f32[i] = a[i];
    return filter(f32, hp);
  });
  const len = channels[0]?.length ?? 0;
  const block = Math.round(blockSeconds * sampleRate);
  const hop = Math.round(blockSeconds * 0.25 * sampleRate);
  const powers: number[] = [];
  if (len < block) {
    let p = 0;
    for (const y of weighted) {
      let s = 0;
      for (let i = 0; i < y.length; i++) s += y[i] * y[i];
      p += len ? s / len : 0;
    }
    powers.push(p);
  } else {
    for (let start = 0; start + block <= len; start += hop) {
      let p = 0;
      for (const y of weighted) {
        let s = 0;
        for (let i = start; i < start + block; i++) s += y[i] * y[i];
        p += s / block;
      }
      powers.push(p);
    }
  }
  const lufsOf = (p: number): number => (p > 0 ? -0.691 + 10 * Math.log10(p) : -Infinity);
  let momentaryMax = -Infinity;
  for (const p of powers) momentaryMax = Math.max(momentaryMax, lufsOf(p));
  const abs = powers.filter((p) => lufsOf(p) > -70);
  if (!abs.length) return { integrated: -Infinity, momentaryMax };
  const relGate = lufsOf(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const rel = abs.filter((p) => lufsOf(p) > relGate);
  const integrated = lufsOf(rel.reduce((a, b) => a + b, 0) / Math.max(1, rel.length));
  return { integrated, momentaryMax };
}

// ---------------------------------------------------------------------------------------------
// Spectrum

/** In-place radix-2 FFT. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j];
        const ai = im[i + j];
        const br = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const bi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ar + br;
        im[i + j] = ai + bi;
        re[i + j + len / 2] = ar - br;
        im[i + j + len / 2] = ai - bi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

/** Energy-weighted spectral centroid (Hz) of the samples in [from, to), over 2048-point frames. */
export function spectralCentroid(channels: readonly Float32Array[], sampleRate: number, from = 0, to = Infinity): number {
  const n = 2048;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const end = Math.min(to, channels[0]?.length ?? 0);
  let num = 0;
  let den = 0;
  for (let start = Math.max(0, from); start < end; start += n / 2) {
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < n && start + i < end; i++) {
      let v = 0;
      for (const ch of channels) v += ch[start + i];
      re[i] = (v / channels.length) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    }
    fft(re, im);
    for (let k = 1; k < n / 2; k++) {
      const mag = Math.hypot(re[k], im[k]);
      num += mag * ((k * sampleRate) / n);
      den += mag;
    }
  }
  return den > 0 ? num / den : 0;
}

/**
 * Pitch-class profile (12 values summing to 1, C first) of tonal content between 150 Hz and
 * 5 kHz: spectral peaks of 8192-point frames, each credited to its nearest semitone. A check that
 * music is in its key: count the share that falls on the key's pitch classes.
 */
export function chroma(channels: readonly Float32Array[], sampleRate: number): number[] {
  const n = 8192;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const mag = new Float64Array(n / 2);
  const out = new Array<number>(12).fill(0);
  const len = channels[0]?.length ?? 0;
  const lo = Math.ceil((150 * n) / sampleRate);
  const hi = Math.floor((5000 * n) / sampleRate);
  for (let start = 0; start + n <= len; start += n / 2) {
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (const ch of channels) v += ch[start + i];
      re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    }
    fft(re, im);
    let max = 0;
    for (let k = lo; k <= hi; k++) {
      mag[k] = Math.hypot(re[k], im[k]);
      if (mag[k] > max) max = mag[k];
    }
    for (let k = lo + 1; k < hi; k++) {
      // Peaks only, within 40 dB of the frame's strongest: tones, not noise.
      if (mag[k] < max * 0.01 || mag[k] < mag[k - 1] || mag[k] < mag[k + 1]) continue;
      const f = (k * sampleRate) / n;
      const midi = Math.round(69 + 12 * Math.log2(f / 440));
      out[((midi % 12) + 12) % 12] += mag[k] * mag[k];
    }
  }
  const sum = out.reduce((a, b) => a + b, 0);
  return sum > 0 ? out.map((x) => x / sum) : out;
}

/**
 * The fundamental (Hz) of a periodic sound between `lo` and `hi` Hz, from the normalised
 * autocorrelation of the samples in [from, from + length): the shortest lag whose correlation is
 * within 10% of the best, so a sound whose alternate cycles differ (an engine's lumpy firing)
 * reads at its cycle rather than an octave below. Refined between samples by a parabola through
 * the peak. 0 when nothing is periodic (best correlation under 0.3).
 */
export function fundamental(ch: Float32Array, sampleRate: number, lo: number, hi: number, from = 0, length = Math.round(sampleRate * 0.5)): number {
  const end = Math.min(ch.length, from + length);
  const minLag = Math.max(2, Math.floor(sampleRate / hi));
  const maxLag = Math.ceil(sampleRate / lo);
  const n = end - from - maxLag;
  if (n < minLag * 4) return 0;
  const corr = new Float64Array(maxLag + 2);
  let e0 = 0;
  for (let i = from; i < from + n; i++) e0 += ch[i] * ch[i];
  let best = 0;
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    let e1 = 0;
    for (let i = from; i < from + n; i++) {
      s += ch[i] * ch[i + lag];
      e1 += ch[i + lag] * ch[i + lag];
    }
    corr[lag] = e0 > 0 && e1 > 0 ? s / Math.sqrt(e0 * e1) : 0;
    if (lag >= minLag && lag <= maxLag && corr[lag] > best) best = corr[lag];
  }
  if (best < 0.3) return 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (corr[lag] < best * 0.9 || corr[lag] < corr[lag - 1] || corr[lag] < corr[lag + 1]) continue;
    const a = corr[lag - 1];
    const b = corr[lag];
    const c = corr[lag + 1];
    const den = a - 2 * b + c;
    const shift = den < 0 ? (0.5 * (a - c)) / den : 0;
    return sampleRate / (lag + shift);
  }
  return 0;
}

// ---------------------------------------------------------------------------------------------

export function analyse(channels: readonly Float32Array[], sampleRate: number): Stats {
  const len = channels[0]?.length ?? 0;
  const pk = peak(channels);
  const floor = pk * 0.001;
  let first = len;
  let last = -1;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) if (Math.abs(ch[i]) > floor) {
      if (i < first) first = i;
      break;
    }
    for (let i = ch.length - 1; i >= 0; i--) if (Math.abs(ch[i]) > floor) {
      if (i > last) last = i;
      break;
    }
  }
  if (last < first) {
    first = 0;
    last = -1;
  }
  const win = Math.max(1, Math.round(0.01 * sampleRate));
  const env: number[] = [];
  let peakWin = 0;
  let peakWinRms = 0;
  for (let s = 0; s < len; s += win) {
    const r = windowRms(channels, s, s + win);
    env.push(r);
    if (r > peakWinRms) {
      peakWinRms = r;
      peakWin = s;
    }
  }
  let decayEnd = peakWin;
  for (let s = peakWin; s < len; s += win) {
    if (windowRms(channels, s, s + win) < peakWinRms * 0.1) {
      decayEnd = s;
      break;
    }
    decayEnd = s + win;
  }
  let clipped = 0;
  let dc = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) {
    if (Math.abs(ch[i]) >= 0.999) clipped++;
    dc += ch[i];
  }
  const step = Math.max(1, Math.ceil(env.length / 48));
  const envelope: number[] = [];
  for (let i = 0; i < env.length; i += step) {
    let m = 0;
    for (let j = i; j < Math.min(env.length, i + step); j++) m = Math.max(m, env[j]);
    envelope.push(Math.round(db(m) * 10) / 10);
  }
  const loud = loudness(channels, sampleRate);
  const short = loudness(channels, sampleRate, 0.1);
  const r2 = (x: number): number => Math.round(x * 100) / 100;
  const r4 = (x: number): number => Math.round(x * 10000) / 10000;
  return {
    sampleRate,
    channels: channels.length,
    length: r4(len / sampleRate),
    activeStart: r4(first / sampleRate),
    activeEnd: r4((last + 1) / sampleRate),
    duration: r4((last + 1 - first) / sampleRate),
    peakDb: r2(db(pk)),
    truePeakDb: r2(db(truePeak(channels))),
    rmsDb: r2(db(windowRms(channels, first, last + 1))),
    clipped,
    attack: r4((peakWin - first) / sampleRate),
    decay20: r4((decayEnd - peakWin) / sampleRate),
    tailDb: r2(db(windowRms(channels, len - win, len)) - db(peakWinRms)),
    centroid: Math.round(spectralCentroid(channels, sampleRate, first, last + 1)),
    lufs: r2(loud.integrated),
    momentaryMax: r2(loud.momentaryMax),
    shortMax: r2(short.momentaryMax),
    dcOffset: r4(dc / Math.max(1, len * channels.length)),
    envelope,
  };
}

// ---------------------------------------------------------------------------------------------
// WAV

/** WAV of the channels, interleaved: 16 bit, or 32 bit floating point for what is going to be mixed further. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number, bits: 16 | 32 = 16): Uint8Array {
  const n = channels[0]?.length ?? 0;
  const c = channels.length;
  const wide = bits / 8;
  const bytes = new Uint8Array(44 + n * c * wide);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string): void => {
    for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i);
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * c * wide, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, bits === 32 ? 3 : 1, true);
  v.setUint16(22, c, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * c * wide, true);
  v.setUint16(32, c * wide, true);
  v.setUint16(34, bits, true);
  str(36, 'data');
  v.setUint32(40, n * c * wide, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < c; k++) {
      const s = channels[k][i];
      if (bits === 32) v.setFloat32(o, s, true);
      else v.setInt16(o, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true);
      o += wide;
    }
  }
  return bytes;
}

/** Base64 of bytes, in chunks (no spread of huge arrays). */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
