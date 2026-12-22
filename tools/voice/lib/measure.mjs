/**
 * Measuring a voice, for want of ears: pitch and how far it moves, pace, brightness, how much of it
 * is voiced, where the silences are. Everything works on mono samples at 16 kHz.
 */
import { spawnSync } from 'node:child_process';

export const RATE = 16000;
const HOP = 160; // 10 ms

/** Decode any file to mono Float32 at `rate`, through optional ffmpeg filters. */
export function decode(file, rate = RATE, filters = '') {
  const args = ['-v', 'error', '-i', file, '-ac', '1', ...(filters ? ['-af', filters] : []), '-ar', String(rate), '-f', 'f32le', '-'];
  const r = spawnSync('ffmpeg', args, { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${r.stderr}`);
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.byteLength & ~3)));
}

export const db = (x) => 20 * Math.log10(Math.max(1e-9, x));

/** Level of every 10 ms, in dB (RMS over 20 ms). */
export function levels(x, rate = RATE) {
  const hop = Math.round(rate / 100);
  const out = new Float32Array(Math.max(1, Math.ceil(x.length / hop)));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    const a = Math.max(0, i * hop - (hop >> 1));
    const b = Math.min(x.length, a + 2 * hop);
    for (let j = a; j < b; j++) s += x[j] * x[j];
    out[i] = db(Math.sqrt(s / Math.max(1, b - a)));
  }
  return out;
}

/**
 * The pitch of every 10 ms (0 where unvoiced), by normalised autocorrelation with a preference for
 * the shortest period that explains the frame nearly as well as the best one, then a median filter.
 */
export function pitchTrack(x, low = 60, high = 600) {
  const n = Math.max(1, Math.floor(x.length / HOP));
  const raw = new Float32Array(n);
  const clarity = new Float32Array(n);
  const minLag = Math.floor(RATE / high);
  const maxLag = Math.ceil(RATE / low);
  const size = 640; // 40 ms
  const lv = levels(x);
  let loud = -120;
  for (const v of lv) loud = Math.max(loud, v);
  const corr = new Float32Array(maxLag + 2);
  for (let i = 0; i < n; i++) {
    const at = i * HOP - (size >> 1);
    if (at < 0 || at + size + maxLag >= x.length || lv[i] < loud - 38) continue;
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let a = 0;
      let b = 1e-9;
      let c = 1e-9;
      for (let j = 0; j < size; j += 2) {
        const p = x[at + j];
        const q = x[at + j + lag];
        a += p * q;
        b += p * p;
        c += q * q;
      }
      corr[lag] = a / Math.sqrt(b * c);
      if (corr[lag] > best) best = corr[lag];
    }
    if (best < 0.55) continue;
    for (let lag = minLag + 1; lag < maxLag; lag++) {
      if (corr[lag] >= best * 0.9 && corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1]) {
        const d = (corr[lag - 1] - corr[lag + 1]) / (2 * (corr[lag - 1] - 2 * corr[lag] + corr[lag + 1]) || 1);
        raw[i] = RATE / (lag + Math.max(-0.5, Math.min(0.5, d)));
        clarity[i] = corr[lag];
        break;
      }
    }
  }
  const f0 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!raw[i]) continue;
    const near = [];
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) if (raw[j]) near.push(raw[j]);
    if (near.length < 3) continue;
    near.sort((p, q) => p - q);
    f0[i] = near[near.length >> 1];
  }
  return { f0, clarity };
}

function percentile(sorted, p) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
}

function fftMagnitudes(x, at, size) {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= size; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < size; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(ang * k);
        const s = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  const mag = new Float64Array(size / 2);
  for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

/** Syllables of an English phrase, near enough to judge a pace by. */
export function syllables(text) {
  let n = 0;
  for (const w of text.toLowerCase().replace(/[’']/g, '').match(/[a-z]+/g) ?? []) {
    if (/^(the|he|she|me|be|we)$/.test(w)) {
      n++;
      continue;
    }
    let c = (w.match(/[aeiouy]+/g) ?? []).length;
    if (/[^aeiouyl]e$/.test(w) || /[aeiouy]re$/.test(w)) c--;
    if (/[^aeiouytd]ed$/.test(w)) c--;
    if (/(ia|io|eo|ying|uou)/.test(w)) c++;
    n += Math.max(1, c);
  }
  return n;
}

/** The words of a reading without its directions. */
export const spoken = (read) => read.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

/** Describe a take. `text` is what it should say. */
export function describe(x, text) {
  const lv = levels(x);
  let loud = -120;
  for (const v of lv) loud = Math.max(loud, v);
  const floor = loud - 36;
  let first = 0;
  let last = lv.length - 1;
  while (first < lv.length && lv[first] < floor) first++;
  while (last > first && lv[last] < floor) last--;
  // Silences inside the line, and the time spent actually speaking.
  const pauses = [];
  let quiet = 0;
  let talk = 0;
  for (let i = first; i <= last; i++) {
    if (lv[i] < floor) {
      quiet++;
      continue;
    }
    if (quiet >= 18) pauses.push(quiet / 100);
    else talk += quiet;
    quiet = 0;
    talk++;
  }
  const { f0, clarity } = pitchTrack(x);
  const voiced = [...f0].filter((v) => v > 0).sort((a, b) => a - b);
  let c = 0;
  let nc = 0;
  for (let i = 0; i < clarity.length; i++) if (clarity[i]) (c += clarity[i]), nc++;
  // Long-term spectrum of the loud frames.
  const size = 512;
  const spec = new Float64Array(size / 2);
  for (let i = first; i <= last; i++) {
    if (lv[i] < loud - 24) continue;
    const m = fftMagnitudes(x, Math.max(0, i * HOP - size / 2), size);
    for (let k = 0; k < m.length; k++) spec[k] += m[k] * m[k];
  }
  let e = 0;
  let ef = 0;
  let hi = 0;
  let lo = 0;
  for (let k = 1; k < spec.length; k++) {
    const f = (k * RATE) / size;
    e += spec[k];
    ef += spec[k] * f;
    if (f > 3000) hi += spec[k];
    if (f < 350) lo += spec[k];
  }
  const p10 = percentile(voiced, 0.1);
  const p90 = percentile(voiced, 0.9);
  return {
    dur: (last - first + 1) / 100,
    lead: first / 100,
    tail: (lv.length - 1 - last) / 100,
    talk: talk / 100,
    pauses,
    f0: percentile(voiced, 0.5),
    p10,
    p90,
    range: p10 ? 12 * Math.log2(p90 / p10) : 0,
    voiced: talk ? voiced.length / talk : 0,
    clarity: nc ? c / nc : 0,
    rate: talk ? syllables(text) / (talk / 100) : 0,
    centroid: e ? ef / e : 0,
    bright: 10 * Math.log10((hi + 1e-12) / (e + 1e-12)),
    chest: 10 * Math.log10((lo + 1e-12) / (e + 1e-12)),
    peak: x.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
  };
}
