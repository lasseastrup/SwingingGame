/**
 * The workshop's tools: sound as plain arrays (mono Float32Array at 48 kHz), and the few operations
 * everything in `sounds/` is made of. Struck things are sums of fading partials, rubbed and blown
 * things are noise through resonances, plucked things are strings, voices are recordings that get cut,
 * tuned and stacked. All of it is arithmetic with a seed: the same recipe gives the same samples.
 *
 * Nothing here has to be quick. It runs once, on the developer's machine, and the game gets files.
 */
import { convolve, loudness, room } from '../../voice/lib/dsp.mjs';

export const RATE = 48000;
const TAU = Math.PI * 2;

// ------------------------------------------------------------------------------------- numbers

/** A seeded source of accidents. */
export function chance(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (a, b) => a + (b - a) * next(),
    /** Around 1, by up to ± `by`. */
    about: (by) => 1 + (next() * 2 - 1) * by,
    pick: (list) => list[Math.floor(next() * list.length)],
    sign: () => (next() < 0.5 ? -1 : 1),
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
  };
}

export const db = (x) => 10 ** (x / 20);
export const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
export const semis = (n) => 2 ** (n / 12);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const at = (f, t) => (typeof f === 'function' ? f(t) : f);

/** Straight lines through [time, value] points; a third number bends the way there (1 straight, 2 late, 0.5 early). */
export function line(...points) {
  return (t) => {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [t1, v1, bend = 1] = points[i];
      if (t < t1) {
        const [t0, v0] = points[i - 1];
        return v0 + (v1 - v0) * ((t - t0) / (t1 - t0)) ** bend;
      }
    }
    return points.at(-1)[1];
  };
}

/** The same in ratios: for pitches. */
export function glide(...points) {
  const f = line(...points.map(([t, v, b]) => [t, Math.log(v), b]));
  return (t) => Math.exp(f(t));
}

/** Fades to a thousandth in `t60`, after an attack. */
export const fall = (t60, attack = 0) => (t) => (attack > 0 && t < attack ? t / attack : 1) * 10 ** ((-3 * Math.max(0, t - attack)) / t60);

// -------------------------------------------------------------------------------------- arrays

export const quiet = (sec) => new Float32Array(Math.max(1, Math.round(sec * RATE)));
export const secondsOf = (x) => x.length / RATE;

/** `sec` seconds of f(t). */
export function make(sec, f) {
  const y = quiet(sec);
  for (let i = 0; i < y.length; i++) y[i] = f(i / RATE);
  return y;
}

/** Add `x` to `y` at `when` (s); what does not fit is lost. */
export function put(y, x, when = 0, gain = 1) {
  const o = Math.round(when * RATE);
  const n = Math.min(x.length, y.length - o);
  for (let i = Math.max(0, -o); i < n; i++) y[o + i] += x[i] * gain;
  return y;
}

/** Layers: each a sound, or [sound, when, gain]. As long as it takes. */
export function mix(...layers) {
  const list = layers.filter(Boolean).map((l) => (Array.isArray(l) ? [l[0], l[1] ?? 0, l[2] ?? 1] : [l, 0, 1]));
  const y = new Float32Array(Math.max(1, ...list.map(([x, w]) => Math.round(w * RATE) + x.length)));
  for (const [x, w, g] of list) put(y, x, w, g);
  return y;
}

export function gain(x, g) {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * (typeof g === 'function' ? g(i / RATE) : g);
  return y;
}

export const cut = (x, from, to = secondsOf(x)) => x.slice(Math.round(from * RATE), Math.round(to * RATE));
export const reverse = (x) => Float32Array.from(x).reverse();

/** Fade both ends (s) so nothing clicks. */
export function ends(x, inn = 0.002, out = 0.02) {
  const y = Float32Array.from(x);
  const a = Math.min(y.length, Math.round(inn * RATE));
  const b = Math.min(y.length, Math.round(out * RATE));
  for (let i = 0; i < a; i++) y[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / a);
  for (let i = 0; i < b; i++) y[y.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / b);
  return y;
}

export function peak(x) {
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]));
  return p;
}

export const level = (x, to = 1) => gain(x, to / Math.max(1e-9, peak(x)));

/** Cut the silence off the end, `floor` dB below the peak. */
export function trimEnd(x, floor = -60, fadeOut = 0.03) {
  const limit = peak(x) * db(floor);
  let n = x.length;
  while (n > 1 && Math.abs(x[n - 1]) < limit) n--;
  return ends(x.slice(0, Math.min(x.length, n + Math.round(fadeOut * RATE))), 0, fadeOut);
}

// --------------------------------------------------------------------------------------- noise

export function noise(sec, r, colour = 'white') {
  const y = quiet(sec);
  if (colour === 'white') for (let i = 0; i < y.length; i++) y[i] = r.next() * 2 - 1;
  else if (colour === 'pink') {
    let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0;
    for (let i = 0; i < y.length; i++) {
      const w = r.next() * 2 - 1;
      a = 0.99886 * a + w * 0.0555179;
      b = 0.99332 * b + w * 0.0750759;
      c = 0.969 * c + w * 0.153852;
      d = 0.8665 * d + w * 0.3104856;
      e = 0.55 * e + w * 0.5329522;
      f = -0.7616 * f - w * 0.016898;
      y[i] = (a + b + c + d + e + f + g + w * 0.5362) * 0.16;
      g = w * 0.115926;
    }
  } else {
    let v = 0;
    for (let i = 0; i < y.length; i++) y[i] = (v = (v + 0.02 * (r.next() * 2 - 1)) / 1.02) * 3.5;
  }
  return y;
}

/** Sparse clicks: `rate` a second (number or function of time), of random size: gravel, crackle, sparks. */
export function clicks(sec, r, rate, small = 0.1) {
  const y = quiet(sec);
  for (let i = 0; i < y.length; i++) if (r.next() < at(rate, i / RATE) / RATE) y[i] = r.sign() * (small + (1 - small) * r.next() ** 2);
  return y;
}

// --------------------------------------------------------------------------------- oscillators

const blep = (t, dt) => {
  if (t < dt) return ((t /= dt), t + t - t * t - 1);
  if (t > 1 - dt) return ((t = (t - 1) / dt), t * t + t + t + 1);
  return 0;
};

/** An oscillator: `f` in Hz (number or function of time). Kinds: sine, tri, saw, square, or a pulse's width 0–1. */
export function tone(sec, f, kind = 'sine', phase = 0) {
  const y = quiet(sec);
  let p = phase - Math.floor(phase);
  let tri = 0;
  for (let i = 0; i < y.length; i++) {
    const dt = Math.min(0.49, at(f, i / RATE) / RATE);
    if (kind === 'sine') y[i] = Math.sin(TAU * p);
    else if (kind === 'saw') y[i] = 2 * p - 1 - blep(p, dt);
    else {
      const w = typeof kind === 'number' ? kind : 0.5;
      let q = p + 1 - w;
      if (q >= 1) q -= 1;
      const v = (p < w ? 1 : -1) + blep(p, dt) - blep(q, dt) - (2 * w - 1);
      if (kind === 'tri') y[i] = tri = tri * 0.9995 + 4 * dt * v;
      else y[i] = v;
    }
    p += dt;
    if (p >= 1) p -= 1;
  }
  return y;
}

/** Two operators: carrier `f`, modulator `f`·`ratio`, `index` (number or function of time) in radians. */
export function fm(sec, f, ratio, index) {
  const y = quiet(sec);
  let a = 0;
  let b = 0;
  for (let i = 0; i < y.length; i++) {
    const t = i / RATE;
    const h = at(f, t);
    y[i] = Math.sin(a + at(index, t) * Math.sin(b));
    a += (TAU * h) / RATE;
    b += (TAU * h * ratio) / RATE;
  }
  return y;
}

/** Harmonics of `f` with the given amplitudes: a steady tone of any colour, never aliased. */
export function harmonics(sec, f, amps, phases) {
  const y = quiet(sec);
  let p = 0;
  for (let i = 0; i < y.length; i++) {
    const h = at(f, i / RATE);
    let v = 0;
    for (let k = 0; k < amps.length && h * (k + 1) < RATE * 0.46; k++) v += amps[k] * Math.sin(p * (k + 1) + (phases?.[k] ?? 0));
    y[i] = v;
    p += (TAU * h) / RATE;
    if (p > TAU * 4096) p -= TAU * 4096;
  }
  return y;
}

// ------------------------------------------------------------------------------------- filters

function coefficients(kind, f, q, gainDb) {
  const w = TAU * clamp(f / RATE, 1e-5, 0.49);
  const c = Math.cos(w);
  const s = Math.sin(w);
  const A = 10 ** (gainDb / 40);
  const al = s / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  switch (kind) {
    case 'low': (b0 = b2 = (1 - c) / 2), (b1 = 1 - c), (a0 = 1 + al), (a1 = -2 * c), (a2 = 1 - al); break;
    case 'high': (b0 = b2 = (1 + c) / 2), (b1 = -1 - c), (a0 = 1 + al), (a1 = -2 * c), (a2 = 1 - al); break;
    case 'band': (b0 = al), (b1 = 0), (b2 = -al), (a0 = 1 + al), (a1 = -2 * c), (a2 = 1 - al); break;
    case 'notch': (b0 = b2 = 1), (b1 = a1 = -2 * c), (a0 = 1 + al), (a2 = 1 - al); break;
    case 'peak': (b0 = 1 + al * A), (b1 = a1 = -2 * c), (b2 = 1 - al * A), (a0 = 1 + al / A), (a2 = 1 - al / A); break;
    default: {
      const up = kind === 'highshelf' ? -1 : 1;
      const r = 2 * Math.sqrt(A) * (s / 2) * Math.SQRT2;
      b0 = A * (A + 1 - up * (A - 1) * c + r);
      b1 = up * 2 * A * (A - 1 - up * (A + 1) * c);
      b2 = A * (A + 1 - up * (A - 1) * c - r);
      a0 = A + 1 + up * (A - 1) * c + r;
      a1 = up * -2 * (A - 1 + up * (A + 1) * c);
      a2 = A + 1 + up * (A - 1) * c - r;
    }
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/**
 * low, high, band, notch, peak, lowshelf, highshelf. `f` may move (a function of time): then it is a
 * state-variable filter, which can be swept quickly without complaint (low, high and band only).
 */
export function filter(x, kind, f, q = 0.707, gainDb = 0) {
  const y = new Float32Array(x.length);
  if (typeof f === 'function' || typeof q === 'function') {
    let s1 = 0;
    let s2 = 0;
    let g = 0;
    let k = 1;
    for (let i = 0; i < x.length; i++) {
      if ((i & 7) === 0) {
        g = Math.tan(Math.PI * clamp(at(f, i / RATE) / RATE, 1e-5, 0.45));
        k = 1 / at(q, i / RATE);
      }
      const h = (x[i] - (g + k) * s1 - s2) / (1 + g * (g + k));
      const b = g * h + s1;
      const l = g * b + s2;
      s1 = g * h + b;
      s2 = g * b + l;
      y[i] = kind === 'low' ? l : kind === 'high' ? h : b * k;
    }
    return y;
  }
  const [b0, b1, b2, a1, a2] = coefficients(kind, f, q, gainDb);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    (x2 = x1), (x1 = x[i]), (y2 = y1), (y1 = v);
    y[i] = v;
  }
  return y;
}

export const low = (x, f, q) => filter(x, 'low', f, q);
export const high = (x, f, q) => filter(x, 'high', f, q);
export const band = (x, f, q = 1) => filter(x, 'band', f, q);
/** Bells and shelves in one go: [kind, hz, q, dB] each. */
export const eq = (x, ...bands) => bands.reduce((y, [kind, f, q, g]) => filter(y, kind, f, q, g), x);
/** Parallel resonances [hz, q, gain]: a mouth, a body, a pipe. */
export const formants = (x, ...list) => mix(...list.map(([f, q, g]) => [band(x, f, q), 0, g]));

// ------------------------------------------------------------------------------- struck, plucked

/**
 * Partials [hz, amplitude, t60] of something hit by something that stays in touch for `touch`
 * seconds: a hard thing (0.0002) wakes them all, a soft one (0.004) only the low ones.
 */
export function modes(sec, list, { touch = 0.0004, bend = 0, r = null } = {}) {
  const y = quiet(sec);
  for (const [f, a, t60, wobble = 0] of list) {
    if (f > RATE * 0.45) continue;
    const u = f * touch;
    const soft = Math.abs(u - 0.5) < 0.01 ? Math.PI / 4 : Math.cos(Math.PI * u) / (1 - 4 * u * u);
    const g = a * Math.max(0.0005, Math.abs(soft) * (u > 1.5 ? 1.5 / u : 1));
    const k = 10 ** (-3 / (t60 * RATE));
    let e = g;
    let p = r ? r.next() * 0.6 : 0;
    const n = Math.min(y.length, Math.ceil(t60 * 1.35 * RATE));
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      // Struck hard, a thin thing starts sharp; and two nearly equal modes beat (`wobble`, Hz).
      const h = f * (1 + bend * Math.exp(-t * 26));
      y[i] += e * Math.sin(p) * (wobble ? 0.62 + 0.38 * Math.cos(TAU * wobble * t) : 1);
      p += (TAU * h) / RATE;
      e *= k;
    }
  }
  // The blow itself takes time.
  const a = Math.max(2, Math.round(touch * 0.5 * RATE));
  for (let i = 0; i < a && i < y.length; i++) y[i] *= i / a;
  return y;
}

/** The same partials driven by any sound: what a thing says when it is scraped, rolled on, or slapped by a hand. */
export function resonate(x, list) {
  const y = new Float32Array(x.length);
  for (const [f, a, t60] of list) {
    if (f > RATE * 0.45) continue;
    const k = 10 ** (-3 / (t60 * RATE));
    const w = (TAU * f) / RATE;
    const a1 = 2 * k * Math.cos(w);
    const a2 = -k * k;
    const g = a * Math.sin(w);
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = g * x[i] + a1 * y1 + a2 * y2;
      (y2 = y1), (y1 = v);
      y[i] += v;
    }
  }
  return y;
}

/** Inharmonic partials for a lump of something: `n` of them from `f`, spread by `spread`, dying faster the higher. */
export function lump(r, f, n, { spread = 1.5, t60 = 0.3, damp = 1, tilt = 1, jitter = 0.06 } = {}) {
  return Array.from({ length: n }, (_, i) => {
    const ratio = (1 + i * 0.5 * (spread - 1) * 2 + i * i * 0.07 * spread) * r.about(jitter);
    return [f * ratio, (i % 2 ? 0.75 : 1) / (i + 1) ** (0.5 * tilt) * r.range(0.6, 1), t60 / ratio ** (0.5 * damp)];
  });
}

/**
 * A plucked string (Karplus and Strong, tuned with an all-pass): `bright` 0–1 how much of the top
 * survives each round, `spot` where along the string it is plucked, `pick` how hard the finger is.
 */
export function string(sec, f, { t60 = 2, bright = 0.5, spot = 0.18, pick = 0.6, r, stiff = 0, bend = 0 } = {}) {
  const y = quiet(sec);
  const period = RATE / f;
  const damp = clamp(1 - bright, 0.001, 0.95) * 0.5;
  // The loop filter y = (1−d)x + d·x₁ delays by about d samples.
  const whole = Math.floor(period - damp - 0.6);
  const rest = period - damp - whole;
  const C = (1 - rest) / (1 + rest);
  const line_ = new Float32Array(whole + 2);
  // The finger's displacement: noise, softened, with a notch where the string was held.
  let burst = noise((whole + 1) / RATE, r);
  burst = low(low(burst, 600 + 9000 * pick), 1200 + 12000 * pick);
  const o = Math.max(1, Math.round(whole * spot));
  for (let i = 0; i < whole; i++) line_[i] = burst[i] - 0.9 * burst[(i - o + whole) % whole];
  const loss = 10 ** (-3 / (t60 * f));
  let pos = 0;
  let last = 0;
  let ap1 = 0;
  let apx = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < y.length; i++) {
    const v = line_[pos];
    y[i] = v;
    let w = ((1 - damp) * v + damp * last) * loss;
    last = v;
    if (stiff > 0) {
      const z = -stiff * w + s1;
      s1 = w + stiff * z;
      w = z;
      s2 = w;
    }
    const z = C * w + apx - C * ap1;
    apx = w;
    ap1 = z;
    line_[pos] = z;
    if (++pos >= whole) pos = 0;
  }
  void s2;
  void bend;
  return level(y);
}

// ------------------------------------------------------------------------------------ dynamics

export function drive(x, amount = 2, bias = 0) {
  const top = Math.tanh(amount);
  const y = new Float32Array(x.length);
  const z = Math.tanh(bias);
  for (let i = 0; i < x.length; i++) y[i] = (Math.tanh(x[i] * amount + bias) - z) / top;
  return y;
}

/** A compressor with a look-ahead of 2 ms. dB in, dB out. */
export function squash(x, { over = -18, ratio = 4, attack = 0.004, release = 0.08, up = 0 } = {}) {
  const y = new Float32Array(x.length);
  const ahead = Math.round(0.002 * RATE);
  const a = Math.exp(-1 / (attack * RATE));
  const b = Math.exp(-1 / (release * RATE));
  let e = 0;
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[Math.min(x.length - 1, i + ahead)]);
    e = v > e ? a * e + (1 - a) * v : b * e + (1 - b) * v;
    const d = 20 * Math.log10(e + 1e-9) - over;
    y[i] = x[i] * db((d > 0 ? -d * (1 - 1 / ratio) : 0) + up);
  }
  return y;
}

/** Louder without going over: soft from `knee` of full scale. */
export function limit(x, top = 0.89, knee = 0.6) {
  return x.map((v) => {
    const m = Math.abs(v) / top;
    return m <= knee ? v : Math.sign(v) * top * (knee + (1 - knee) * Math.tanh((m - knee) / (1 - knee)));
  });
}

// ---------------------------------------------------------------------------------------- time

/** Tape: `ratio` 2 is an octave up in half the time. A function of output time makes it slur and scratch. */
export function speed(x, ratio, sec) {
  if (typeof ratio === 'number') {
    if (ratio > 1.01) x = low(low(x, (RATE * 0.46) / ratio), (RATE * 0.46) / ratio);
    const y = new Float32Array(Math.max(1, Math.floor(x.length / ratio)));
    for (let i = 0; i < y.length; i++) y[i] = read(x, i * ratio);
    return y;
  }
  const y = quiet(sec);
  let p = 0;
  for (let i = 0; i < y.length; i++) {
    y[i] = p >= 0 && p < x.length - 1 ? read(x, p) : 0;
    p += ratio(i / RATE);
  }
  return y;
}

/** Between samples, by eight neighbours and a windowed sinc. */
export function read(x, p) {
  const i = Math.floor(p);
  const f = p - i;
  if (f < 1e-6) return x[i] ?? 0;
  let v = 0;
  for (let k = -3; k <= 4; k++) {
    const s = x[i + k];
    if (s === undefined) continue;
    const d = f - k;
    const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / 4.5);
    v += (s * Math.sin(Math.PI * d) * w) / (Math.PI * d);
  }
  return v;
}

/** Longer or shorter at the same pitch: overlapping pieces, each lined up with the one before. */
export function stretch(x, factor) {
  if (Math.abs(factor - 1) < 0.01) return Float32Array.from(x);
  const size = Math.round(0.042 * RATE);
  const hop = size >> 1;
  const seek = Math.round(0.011 * RATE);
  const n = Math.max(size, Math.round(x.length * factor));
  const y = new Float32Array(n + size);
  const win = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / size));
  let prev = 0;
  for (let k = 0; k * hop < n; k++) {
    const want = Math.round((k * hop) / factor);
    let best = want;
    if (k > 0) {
      let top = -Infinity;
      const next = prev + hop;
      for (let o = -seek; o <= seek; o += 3) {
        const p = want + o;
        if (p < 0 || p + size > x.length) continue;
        let c = 0;
        for (let i = 0; i < size; i += 7) c += (x[p + i] ?? 0) * (x[next + i] ?? 0);
        if (c > top) (top = c), (best = p);
      }
    }
    for (let i = 0; i < size; i++) y[k * hop + i] += (x[best + i] ?? 0) * win[i];
    prev = best;
  }
  return y.slice(0, n);
}

/** Another pitch at the same length; the throat changes with it. */
export const tune = (x, n) => speed(stretch(x, semis(n)), semis(n));

/** Pitch of a voice every 5 ms (0: unvoiced), by autocorrelation. */
export function pitchOf(x, lo = 70, hi = 700) {
  const hop = RATE / 200;
  const step = 4;
  const z = low(x, 1600);
  const d = Float32Array.from({ length: Math.floor(z.length / step) }, (_, i) => z[i * step]);
  const r = RATE / step;
  const n = Math.floor(x.length / hop);
  const out = new Float32Array(n);
  const size = Math.round(0.032 * r);
  let loud = 0;
  const power = (o) => {
    let s = 0;
    for (let j = 0; j < size; j++) s += (d[o + j] ?? 0) ** 2;
    return s;
  };
  for (let i = 0; i < n; i++) loud = Math.max(loud, power(Math.round((i * hop) / step) - (size >> 1)));
  for (let i = 0; i < n; i++) {
    const o = Math.round((i * hop) / step) - (size >> 1);
    const p0 = power(o);
    if (o < 0 || p0 < loud * 0.0004) continue;
    const c = [];
    const first = Math.floor(r / hi);
    const last = Math.ceil(r / lo);
    let top = 0;
    for (let lag = first; lag <= last; lag++) {
      let s = 0;
      for (let j = 0; j < size; j++) s += (d[o + j] ?? 0) * (d[o + j + lag] ?? 0);
      c[lag] = s / Math.sqrt(p0 * power(o + lag) + 1e-12);
      top = Math.max(top, c[lag]);
    }
    if (top < 0.6) continue;
    for (let lag = first + 1; lag < last; lag++) {
      if (c[lag] < top * 0.9 || c[lag] < c[lag - 1] || c[lag] < c[lag + 1]) continue;
      const den = c[lag - 1] - 2 * c[lag] + c[lag + 1];
      out[i] = r / (lag + (den ? (0.5 * (c[lag - 1] - c[lag + 1])) / den : 0));
      break;
    }
  }
  // One wrong octave among right ones is a mistake, not a melody.
  return out.map((v, i) => {
    const near = [...out.slice(Math.max(0, i - 3), i + 4)].filter((q) => q > 0).sort((a, b) => a - b);
    return near.length >= 3 && v > 0 ? near[near.length >> 1] : 0;
  });
}

/**
 * Sing it: the voiced parts of `x` re-pitched to `target` (Hz, number or function of output time) with
 * the throat left alone, `longer` times as long. Period by period, two periods wide, laid down again
 * at the new spacing; consonants pass through as they are.
 */
export function sing(x, target, longer = 1, throat = 1) {
  const f0 = pitchOf(x);
  const n = Math.round(x.length * longer);
  const y = new Float32Array(n);
  const w = new Float32Array(n);
  const pitchAt = (i) => f0[clamp(Math.round(i / (RATE / 200)), 0, f0.length - 1)] ?? 0;
  // The loudest instant of each period is where a grain is centred, so they line up.
  const z = low(x, 900);
  const mark = (i, period) => {
    let best = i;
    let top = -Infinity;
    for (let j = Math.round(i - period / 2); j < i + period / 2; j++) if ((z[j] ?? -9) > top) (top = z[j]), (best = j);
    return best;
  };
  let o = 0;
  while (o < n) {
    const i = o / longer;
    const f = pitchAt(i);
    if (f > 0) {
      const period = RATE / f;
      const c = mark(i, period);
      const half = Math.round(period);
      for (let k = -half; k < half; k++) {
        const g = 0.5 + 0.5 * Math.cos((Math.PI * k) / half);
        const p = Math.round(o + k);
        if (p < 0 || p >= n) continue;
        y[p] += read(x, c + k * throat) * g;
        w[p] += g;
      }
      o += RATE / at(target, o / RATE);
    } else {
      const half = 240;
      for (let k = -half; k < half; k++) {
        const g = 0.5 + 0.5 * Math.cos((Math.PI * k) / half);
        const p = Math.round(o + k);
        if (p < 0 || p >= n) continue;
        y[p] += (x[Math.round(i + k)] ?? 0) * g;
        w[p] += g;
      }
      o += half;
    }
  }
  for (let i = 0; i < n; i++) if (w[i] > 1) y[i] /= w[i];
  return y;
}

// --------------------------------------------------------------------------------------- space

/** In a room: `wet` of its answer added. Mono. */
export function space(x, { seconds = 1, delay = 0.012, dark = 4500, bottom = 120, wet = 0.3, seed = 1 } = {}) {
  return mix(x, [convolve(x, room({ seconds, delay, dark, low: bottom, seed })), 0, wet * Math.sqrt(Math.max(1, secondsOf(x)) ** 0)]);
}

/** In a room, in stereo: the sound in the middle (or at `pan`), the room all round. Returns [left, right]. */
export function hall(x, { seconds = 2, delay = 0.02, dark = 4000, bottom = 90, wet = 0.35, seed = 1, pan = 0 } = {}) {
  const l = convolve(x, room({ seconds, delay, dark, low: bottom, seed }));
  const r = convolve(x, room({ seconds, delay: delay * 1.13, dark, low: bottom, seed: seed + 7919 }));
  const a = (pan + 1) * (Math.PI / 4);
  return [mix([x, 0, Math.cos(a) * Math.SQRT2], [l, 0, wet]), mix([x, 0, Math.sin(a) * Math.SQRT2], [r, 0, wet])];
}

/** Several mono sounds placed left to right: [sound, pan, when, gain] each. Returns [left, right]. */
export function stage(...list) {
  const side = (fn) => mix(...list.map(([x, p, w = 0, g = 1]) => [x, w, g * fn((p + 1) * (Math.PI / 4)) * Math.SQRT2]));
  return [side(Math.cos), side(Math.sin)];
}

export const both = (s, f) => s.map((x) => f(x));
/** Two stereo sounds together. */
export const over = (a, b, when = 0, g = 1) => a.map((x, c) => mix(x, [b[c], when, g]));

// ------------------------------------------------------------------------------------ measuring

/** Loudness of the loudest tenth of a second, K-weighted: what makes a short sound seem loud (LUFS). */
export function punch(channels) {
  const list = Array.isArray(channels) ? channels : [channels];
  const size = Math.round(0.1 * RATE);
  let best = -Infinity;
  for (let o = 0; o === 0 || o + size / 2 < list[0].length; o += size >> 1) {
    let p = 0;
    for (const x of list) {
      const part = new Float32Array(size);
      part.set(x.subarray(o, Math.min(x.length, o + size)));
      p += 10 ** (loudness(part) / 10);
    }
    best = Math.max(best, 10 * Math.log10(p));
  }
  return best;
}
