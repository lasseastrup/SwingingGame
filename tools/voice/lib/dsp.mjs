/** The few things done to samples directly: cutting, measuring loudness the way broadcasters do, rooms. */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { levels } from './measure.mjs';

export const RATE = 48000;

/** Mono 32-bit float WAV. */
export function writeWav(path, x, rate = RATE) {
  const head = Buffer.alloc(44);
  const bytes = x.length * 4;
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + bytes, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(3, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 4, 28);
  head.writeUInt16LE(4, 32);
  head.writeUInt16LE(32, 34);
  head.write('data', 36);
  head.writeUInt32LE(bytes, 40);
  writeFileSync(path, Buffer.concat([head, Buffer.from(x.buffer, x.byteOffset, bytes)]));
}

export function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}\n${r.stderr}`);
  return r.stdout;
}

function biquad(x, b0, b1, b2, a1, a2) {
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** The weighting of ITU-R BS.1770 at 48 kHz: a head's shadow, then no bass. */
const kWeight = (x) =>
  biquad(
    biquad(x, 1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585),
    1, -2, 1, -1.99004745483398, 0.99007225036621,
  );

/**
 * Loudness in LUFS of what is actually spoken: the usual 400 ms blocks and gates, except that a line
 * shorter than a block is measured whole, so that “Oh.” and a paragraph can be set side by side.
 */
export function loudness(x) {
  const k = kWeight(x);
  const block = Math.min(k.length, Math.round(0.4 * RATE));
  const step = Math.max(1, block >> 2);
  const power = [];
  for (let at = 0; at + block <= k.length; at += step) {
    let s = 0;
    for (let i = at; i < at + block; i++) s += k[i] * k[i];
    power.push(s / block);
  }
  const lufs = (p) => -0.691 + 10 * Math.log10(p + 1e-12);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const heard = power.filter((p) => lufs(p) > -70);
  const gate = lufs(mean(heard)) - 10;
  return lufs(mean(heard.filter((p) => lufs(p) > gate)));
}

/**
 * Cut the silence off both ends and shorten every silence inside to `longest` seconds. Returns the
 * samples, and `map(t)`: where a moment of the original (in seconds) ended up.
 */
export function tidy(x, { longest = 0.9, lead = 0.03, tail = 0.14 } = {}) {
  const lv = levels(x, RATE);
  const hop = RATE / 100;
  let loud = -120;
  for (const v of lv) loud = Math.max(loud, v);
  const floor = loud - 40;
  let a = 0;
  let b = lv.length - 1;
  while (a < b && lv[a] < loud - 34) a++;
  while (b > a && lv[b] < floor) b--;
  const from = Math.max(0, Math.round(a * hop - lead * RATE));
  const to = Math.min(x.length, Math.round((b + 1) * hop + tail * RATE));
  // The stretches to keep, in samples.
  const keep = [];
  let start = from;
  let quiet = 0;
  for (let i = a; i <= b + 1; i++) {
    if (i <= b && lv[i] < floor) {
      quiet++;
      continue;
    }
    if (quiet / 100 > longest) {
      const cut = Math.round((quiet / 100 - longest) * RATE);
      const middle = Math.round((i - quiet / 2) * hop);
      keep.push([start, middle - (cut >> 1)]);
      start = middle + (cut >> 1);
    }
    quiet = 0;
  }
  keep.push([start, to]);
  const fade = Math.round(0.012 * RATE);
  const total = keep.reduce((n, [p, q]) => n + q - p, 0);
  const y = new Float32Array(total);
  let at = 0;
  for (const [p, q] of keep) {
    for (let i = p; i < q; i++) {
      const edge = Math.min(1, (i - p) / fade, (q - 1 - i) / fade);
      y[at++] = x[i] * (edge < 1 ? 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, edge)) : 1);
    }
  }
  // The last breath of the line fades rather than stops.
  const out = Math.min(y.length, Math.round(tail * RATE));
  for (let i = 0; i < out; i++) y[y.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / out);
  const map = (t) => {
    const i = t * RATE;
    let done = 0;
    for (const [p, q] of keep) {
      if (i <= p) return done / RATE;
      if (i < q) return (done + i - p) / RATE;
      done += q - p;
    }
    return done / RATE;
  };
  return { y, map };
}

function fft(re, im, inverse) {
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
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) (re[i] /= n), (im[i] /= n);
}

/** `x` in the room whose impulse is `ir` (wet only, as long as both together). */
export function convolve(x, ir) {
  let n = 1;
  while (n < x.length + ir.length) n <<= 1;
  const ar = new Float64Array(n);
  const ai = new Float64Array(n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  ar.set(x);
  br.set(ir);
  fft(ar, ai, false);
  fft(br, bi, false);
  for (let i = 0; i < n; i++) [ar[i], ai[i]] = [ar[i] * br[i] - ai[i] * bi[i], ar[i] * bi[i] + ai[i] * br[i]];
  fft(ar, ai, true);
  return Float32Array.from(ar.subarray(0, x.length + ir.length - 1));
}

/** The impulse of a room with soft walls: noise that fades and darkens, a little after the source. */
export function room({ seconds, delay = 0.03, dark = 2500, low: bottom = 0, seed = 1 }) {
  let s = seed >>> 0;
  const random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = Math.round(seconds * RATE);
  const d = Math.round(delay * RATE);
  const y = new Float32Array(n + d);
  let low = 0;
  let rumble = 0;
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const cut = dark * Math.pow(0.12, t);
    low += (random() * 2 - 1 - low) * (1 - Math.exp((-2 * Math.PI * cut) / RATE));
    // Without its bass a room says how large it is and leaves the words alone.
    rumble += (low - rumble) * (1 - Math.exp((-2 * Math.PI * bottom) / RATE));
    const v = (low - rumble) * Math.pow(10, -3 * t) * Math.min(1, i / (0.02 * RATE));
    y[i + d] = v;
    energy += v * v;
  }
  for (let i = 0; i < y.length; i++) y[i] /= Math.sqrt(energy);
  return y;
}

/** Loudness over time for a mouth: `rate` values a second, 0–1, following the line's own loudest moments. */
export function envelope(x, rate, stretch) {
  const n = Math.max(1, Math.ceil((x.length / RATE / stretch) * rate));
  const raw = new Float32Array(n);
  const window = Math.round((RATE * stretch) / rate);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const a = Math.max(0, Math.round((i - 0.15) * window));
    const b = Math.min(x.length, Math.round((i + 1.15) * window));
    for (let j = a; j < b; j++) s += x[j] * x[j];
    raw[i] = Math.sqrt(s / Math.max(1, b - a));
  }
  const top = [...raw].sort((p, q) => p - q)[Math.floor(0.93 * (n - 1))] || 1e-6;
  return raw.map((v) => Math.min(1, (v / top) ** 0.75));
}
