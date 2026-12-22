/**
 * Pictures of sound, for whoever has to judge it without ears: one strip per sound, its waveform on
 * top, under it a spectrogram from 40 Hz (bottom) to 16 kHz (top) with a line at every octave of
 * 100 Hz. All strips share one time scale, with a tick every 100 ms and a line every second.
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const LOW = 40;
const HIGH = 16000;
const RANGE = 70;

const COLOURS = Array.from({ length: 256 }, (_, i) => {
  const t = i / 255;
  const c = (a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
  return [255 * (0.05 * c(0, 0.1) + 0.95 * c(0.25, 0.65)), 255 * (0.08 * c(0.1, 0.3) + 0.92 * c(0.5, 0.95)), 255 * (0.45 * c(0, 0.3) - 0.45 * c(0.45, 0.7) + 0.85 * c(0.85, 1))];
});

function spectrum(x, at, size, re, im, win) {
  for (let i = 0; i < size; i++) {
    re[i] = (x[at + i] ?? 0) * win[i];
    im[i] = 0;
  }
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= size; len <<= 1) {
    const w = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(w * k);
      const s = Math.sin(w * k);
      for (let i = k; i < size; i += len) {
        const b = i + len / 2;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[i] - tr;
        im[b] = im[i] - ti;
        re[i] += tr;
        im[i] += ti;
      }
    }
  }
}

/** Draw `sounds` (mono arrays at `rate`) into a PNG. */
export function picture(path, sounds, rate, { width = 1300, strip = 110, seconds = 0 } = {}) {
  const long = seconds || Math.max(...sounds.map((x) => x.length / rate));
  const wave = Math.round(strip * 0.22);
  const height = sounds.length * strip;
  const px = Buffer.alloc((width * 3 + 1) * height);
  const set = (x, y, r, g, b) => {
    const o = y * (width * 3 + 1) + 1 + x * 3;
    px[o] = r;
    px[o + 1] = g;
    px[o + 2] = b;
  };
  const size = 2048;
  const small = 512;
  const wins = [size, small].map((n) => Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)));
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  sounds.forEach((x, k) => {
    const y0 = k * strip;
    const rows = strip - wave - 2;
    const cols = [];
    let top = 1e-9;
    for (let c = 0; c < width; c++) {
      const mid = Math.round(((c + 0.5) / width) * long * rate);
      const col = new Float64Array(rows);
      if (mid < x.length + size) {
        // A long window for the lows, a short one for the highs: pitch below, timing above.
        const mags = [];
        for (const [n, w] of [[size, wins[0]], [small, wins[1]]]) {
          spectrum(x, mid - (n >> 1), n, re, im, w);
          mags.push(Float64Array.from({ length: n / 2 }, (_, i) => Math.hypot(re[i], im[i]) / n));
        }
        for (let q = 0; q < rows; q++) {
          const lo = LOW * (HIGH / LOW) ** (q / rows);
          const hi = LOW * (HIGH / LOW) ** ((q + 1) / rows);
          const [m, n] = lo < 700 ? [mags[0], size] : [mags[1], small];
          let v = 0;
          for (let i = Math.max(1, Math.floor((lo * n) / rate)); i <= Math.ceil((hi * n) / rate) && i < m.length; i++) v = Math.max(v, m[i]);
          col[q] = v * Math.sqrt(lo / 1000 + 0.15);
          top = Math.max(top, col[q]);
        }
      }
      cols.push(col);
    }
    for (let c = 0; c < width; c++) {
      const t = (c / width) * long;
      const next = ((c + 1) / width) * long;
      const second = Math.floor(t) !== Math.floor(next);
      const tick = Math.floor(t * 10) !== Math.floor(next * 10);
      for (let q = 0; q < rows; q++) {
        const d = 20 * Math.log10(cols[c][q] / top + 1e-9);
        const i = Math.max(0, Math.min(255, Math.round((1 + d / RANGE) * 255)));
        const [r, g, b] = COLOURS[i];
        const lo = LOW * (HIGH / LOW) ** (q / rows);
        const hi = LOW * (HIGH / LOW) ** ((q + 1) / rows);
        const octave = Math.floor(Math.log2(lo / 100)) !== Math.floor(Math.log2(hi / 100));
        const l = (second ? 60 : 0) + (octave ? 34 : 0);
        set(c, y0 + strip - 2 - q, Math.min(255, r + l), Math.min(255, g + l), Math.min(255, b + l));
      }
      const a = Math.floor(t * rate);
      const e = Math.min(x.length, Math.floor(next * rate));
      let lo = 0;
      let hi = 0;
      for (let i = a; i < e; i++) (lo = Math.min(lo, x[i])), (hi = Math.max(hi, x[i]));
      const m = y0 + (wave >> 1);
      for (let y = Math.round(m - hi * (wave / 2 - 1)); y <= Math.round(m - lo * (wave / 2 - 1)); y++) if (y >= y0 && y < y0 + wave) set(c, y, 120, 220, 160);
      if (tick) set(c, y0 + strip - 1, 255, 255, 255);
      if (c % 2 === 0) set(c, y0, 90, 90, 90);
    }
  });
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))]));
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc(b) {
  let c = 0xffffffff;
  for (const v of b) c = TABLE[(c ^ v) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
