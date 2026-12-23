/**
 * Plays a piece of the score on this machine, without a browser, and measures it.
 *
 *   node tools/audio/score/render.mjs advert                    levels, balance, clashes
 *   node tools/audio/score/render.mjs advert --wav out.wav      … and the sound
 *   node tools/audio/score/render.mjs advert --sheet out.png    … and its spectrogram
 *   node tools/audio/score/render.mjs advert --solo vibes,bass  only these players
 *   node tools/audio/score/render.mjs advert --intensity 0.8    as busy as that (default: everybody)
 *   node tools/audio/score/render.mjs --instrument strings      a scale and a long note, pitch checked
 *
 * It reads the same packs, plans and tables as the game and bends samples the way browsers do. What is
 * missing is the game's master bus (a little glue, a limiter) and the players' small unpunctualities.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { picture } from '../foley/picture.mjs';
import { filter } from '../foley/synth.mjs';
import { convolve, loudness, writeWav } from '../../voice/lib/dsp.mjs';
import { decode } from '../../voice/lib/measure.mjs';
import { closeTs, loadTs } from '../../voice/lib/ts.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const RATE = 48000;
const PACK_RATE = 32000;
const manifest = JSON.parse(readFileSync(`${ROOT}src/audio/sfxManifest.json`, 'utf8'));

const args = process.argv.slice(2);
const option = (name, or = null) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : or);
const dbOf = (x) => 20 * Math.log10(Math.max(1e-9, x));

const { compile, secondsAt, isDrum } = await loadTs('src/audio/score/types.ts');
const { takeForNote, rateFor, gainFor, releaseOf } = await loadTs('src/audio/score/sampler.ts');
const { PIECES } = await loadTs('src/audio/score/pieces/index.ts');
const { clashes } = await loadTs('src/audio/score/clash.ts');
const { generateImpulse, MUSIC_HALL } = await loadTs('src/audio/synth/reverb.ts');

const packs = new Map();
function take(id, v) {
  const [name, takes, , , rounds] = manifest.sounds[id];
  if (!packs.has(name)) {
    const x = decode(`${ROOT}public/sfx/${name}.mp3`, PACK_RATE);
    let k = 0;
    for (let i = 0; i < 6000; i++) if (x[i] > x[k]) k = i;
    while (x[k] > 0) k++;
    packs.set(name, { x, shift: k - manifest.packs[name][3] });
  }
  const p = packs.get(name);
  const [start, length] = takes[v];
  return { x: p.x, from: start + p.shift, length, round: rounds?.[v] ?? null };
}

/** One note into `out`, read in straight lines like a browser does. */
function sound(out, id, note, when, hold, lufs, times, cents = 0) {
  const pitched = !isDrum(id);
  const v = pitched ? takeForNote(id, note) : Math.floor(Math.random() * manifest.sounds[id][1].length);
  const s = take(id, v);
  const g = gainFor(id, v, lufs, note.vel);
  const rate = pitched ? rateFor(id, v, note.midi, cents) : 1;
  const slurs = (note.to ?? []).map(([at, midi]) => [times(at) - times(note.at), rateFor(id, v, midi, cents)]);
  const rel = pitched ? releaseOf(id) : 9;
  const n = Math.round((pitched ? hold + rel * 2.4 : 9) * RATE);
  const o = Math.round(when * RATE);
  let p = 0;
  let r = rate;
  for (let i = 0; i < n && o + i < out.length; i++) {
    const t = i / RATE;
    if (slurs.length && t >= slurs[0][0] - 0.02) (r += (slurs[0][1] - r) * 0.0011), t > slurs[0][0] + 0.09 && ((r = slurs[0][1]), slurs.shift());
    const e = pitched && t > hold ? Math.exp(-(t - hold) / (rel / 2.6)) : 1;
    const k = Math.floor(p);
    if (!s.round && k >= s.length - 1) break;
    const u = p - k;
    const a = s.x[s.from + k];
    if (o + i >= 0) out[o + i] += (a + (s.x[s.from + k + 1] - a) * u) * g * e;
    p += (r * PACK_RATE) / RATE;
    if (s.round && p >= s.round[1]) p -= s.round[1] - s.round[0];
  }
}

function play(c, { solo = null, intensity = null, times = 1 } = {}) {
  const at = (step) => secondsAt(c.piece, step);
  const sec = at(c.steps) * times;
  const n = Math.round((sec + 3) * RATE);
  const kicks = [];
  for (const t of c.tracks) if (t.player.i === 'kick' || t.player.i === 'softKick') for (const k of t.notes) kicks.push(at(k.at));
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const send = new Float32Array(n);
  const eko = new Float32Array(n);
  const levels = [];
  for (const { name, player, notes } of c.tracks) {
    if (solo && !solo.includes(name)) continue;
    if (intensity !== null && ((player.from ?? 0) > intensity || (player.until ?? 1) < intensity)) continue;
    const y = new Float32Array(n);
    for (let turn = 0; turn < times; turn++)
      for (const k of notes) {
        const when = turn * at(c.steps) + at(k.at) + (k.nth * (player.strum ?? 0)) / 1000;
        sound(y, player.i, k, when, at(k.at + k.long) - at(k.at), player.lufs + (c.piece.gain ?? 0), at, player.cents);
      }
    if (player.tone) {
      let a = 0;
      let b = 0;
      const w = 1 - Math.exp((-2 * Math.PI * player.tone) / RATE);
      for (let i = 0; i < n; i++) (a += (y[i] - a) * w), (b += (a - b) * w), (y[i] = b);
    }
    if (player.radio) {
      const small = filter(filter(filter(y, 'high', 240, 0.7), 'low', 3400, 0.8), 'peak', 1300, 1, 4);
      y.set(small);
    }
    if (player.pump) {
      const g = new Float32Array(n).fill(1);
      for (const k of kicks) for (let i = 0, o = Math.round(k * RATE); i < 0.26 * RATE && o + i < n; i++) g[o + i] = Math.min(g[o + i], 10 ** ((-player.pump * (1 - i / (0.26 * RATE)) ** 1.4) / 20));
      for (let i = 0; i < n; i++) y[i] *= g[i];
    }
    const a = ((player.pan ?? 0) + 1) * (Math.PI / 4);
    const [gl, gr] = [Math.cos(a), Math.sin(a)];
    let top = 0;
    for (let i = 0; i < n; i++) {
      L[i] += y[i] * gl;
      R[i] += y[i] * gr;
      send[i] += y[i] * (player.hall ?? 0);
      eko[i] += y[i] * (player.echo ?? 0);
      top = Math.max(top, Math.abs(y[i]));
    }
    levels.push([name, player.i, notes.length, loudness(y), dbOf(top), y]);
  }
  // From side to side, a dotted eighth apart, a little darker each time.
  const d = Math.round(((60 / c.piece.bpm) * 0.75) * RATE);
  const el = new Float32Array(n);
  const er = new Float32Array(n);
  const w = 1 - Math.exp((-2 * Math.PI * 3600) / RATE);
  let la = 0;
  let lb = 0;
  for (let i = d; i < n; i++) {
    la += (eko[i - d] - la) * w;
    el[i] = la + er[i - d] * 0.42;
    lb += (el[i - d] - lb) * w;
    er[i] = lb;
    L[i] += el[i];
    R[i] += er[i];
    send[i] += (el[i] + er[i]) * 0.15;
  }
  const [hl, hr] = generateImpulse({ ...MUSIC_HALL, sampleRate: RATE });
  const wl = convolve(send, hl);
  const wr = convolve(send, hr);
  for (let i = 0; i < n; i++) (L[i] += wl[i] ?? 0), (R[i] += wr[i] ?? 0);
  return { L, R, sec, levels };
}

const both = (L, R) => 10 * Math.log10(10 ** (loudness(L) / 10) + 10 ** (loudness(R) / 10));

/** Energy an octave, from 31 Hz up, in dB below the strongest. Records lean down to the right by 2 or 3 dB each. */
function octaves(x) {
  const N = 8192;
  const p = new Float64Array(N / 2);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let o = -N / 2; o < x.length; o += N / 2) {
    for (let i = 0; i < N; i++) (re[i] = (x[o + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))), (im[i] = 0);
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) [re[i], re[j]] = [re[j], re[i]];
    }
    for (let len = 2; len <= N; len <<= 1)
      for (let k = 0, w = (-2 * Math.PI) / len; k < len / 2; k++) {
        const c = Math.cos(w * k);
        const s = Math.sin(w * k);
        for (let i = k; i < N; i += len) {
          const j = i + len / 2;
          const tr = re[j] * c - im[j] * s;
          const ti = re[j] * s + im[j] * c;
          (re[j] = re[i] - tr), (im[j] = im[i] - ti), (re[i] += tr), (im[i] += ti);
        }
      }
    for (let i = 0; i < N / 2; i++) p[i] += re[i] ** 2 + im[i] ** 2;
  }
  const out = [];
  for (let f = 31.25; f < 16000; f *= 2) {
    let e = 1e-12;
    for (let i = Math.ceil((f * N) / RATE); i < (2 * f * N) / RATE; i++) e += p[i];
    out.push(10 * Math.log10(e));
  }
  const top = Math.max(...out);
  return out.map((v) => (v - top).toFixed(0).padStart(4)).join('');
}

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const nameOf = (m) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

try {
  const inst = option('instrument');
  if (inst) {
    // A scale up its range, then its middle held for four seconds; and is each note the note it says?
    const roots = manifest.sounds[inst][3] ?? [0];
    const lo = roots[0] - 3;
    const hi = roots.at(-1) + 3;
    const x = new Float32Array(RATE * (4.6 + (hi - lo + 1) * 0.42));
    const step = (s) => s;
    for (let m = lo; m <= hi; m++) sound(x, inst, { at: 0, midi: m, vel: 1, to: null }, (m - lo) * 0.42, 0.36, -18, step);
    sound(x, inst, { at: 0, midi: roots[roots.length >> 1], vel: 1, to: null }, (hi - lo + 1) * 0.42 + 0.1, 4, -18, step);
    const out = option('sheet');
    if (out) picture(out, [x], RATE, { strip: 420 });
    for (let v = 0; v < roots.length; v++) {
      const s = take(inst, v);
      const y = new Float32Array(RATE);
      sound(y, inst, { at: 0, midi: roots[v], vel: 1, to: null }, 0, 1, -18, step);
      // Where between a semitone flat and a semitone sharp the tone is strongest.
      let best = 0;
      let top = 0;
      const f0 = 440 * 2 ** ((roots[v] - 69) / 12);
      for (let c = -100; c <= 100; c += 2) {
        let e = 0;
        for (const h of [1, 2]) {
          const w = (2 * Math.PI * h * f0 * 2 ** (c / 1200)) / RATE;
          let re = 0, im = 0;
          for (let i = 4800; i < 33600; i++) (re += y[i] * Math.cos(w * i)), (im += y[i] * Math.sin(w * i));
          e += re * re + im * im;
        }
        if (e > top) (top = e), (best = c);
      }
      console.log(`${inst} ${nameOf(roots[v] || 0)}: ${best > 0 ? '+' : ''}${best} cents, ${(s.length / PACK_RATE).toFixed(2)} s, loud ${manifest.sounds[inst][1][v][2]}, round ${s.round ? s.round.map((t) => (t / PACK_RATE).toFixed(3)).join('–') : 'no'}`);
    }
  } else {
    for (const name of args[0].split(',')) {
      const c = compile(PIECES[name], name);
      const { L, R, sec, levels } = play(c, { solo: option('solo')?.split(',') ?? null, intensity: option('intensity') === null ? null : Number(option('intensity')), times: Number(option('times', 1)) });
      const mono = L.map((v, i) => (v + R[i]) / 2);
      let top = 0;
      for (let i = 0; i < L.length; i++) top = Math.max(top, Math.abs(L[i]), Math.abs(R[i]));
      let side = 1e-9;
      let mid = 1e-9;
      for (let i = 0; i < L.length; i++) (side += (L[i] - R[i]) ** 2), (mid += (L[i] + R[i]) ** 2);
      console.log(`\n${name}: ${c.steps / 16} bars, ${sec.toFixed(1)} s, ${both(L, R).toFixed(1)} LUFS, peak ${dbOf(top).toFixed(1)} dB, side ${(10 * Math.log10(side / mid)).toFixed(0)} dB, packs ${c.packs.map((p) => p.replace('band-', '')).join(' ')}`);
      console.log(`  octaves from 31 Hz: ${octaves(mono)}`);
      const names = c.starts.map((s, i) => [s, c.starts[i + 1] ?? c.steps]);
      console.log(`  sections: ${names.map(([a, b]) => { const [i, j] = [a, b].map((s) => Math.round(secondsAt(c.piece, s) * RATE)); return `${a / 16 + 1}–${b / 16}: ${both(L.slice(i, j), R.slice(i, j)).toFixed(1)}`; }).join('  ')}`);
      if (!args.includes('--brief')) for (const [who, i, n, l, p] of levels) console.log(`  ${who.padEnd(10)} ${i.padEnd(11)} ${String(n).padStart(4)} notes  ${l.toFixed(1).padStart(6)} LUFS  peak ${p.toFixed(0).padStart(4)}`);
      const bad = clashes(c);
      if (bad.length) console.log(`  ${bad.length} clashes: ${bad.slice(0, 24).map((k) => `bar ${k.bar}, step ${k.step}: ${k.who}, ${k.long}/16`).join('; ')}`);
      const wav = option('wav');
      if (wav) {
        const f = new Float32Array(L.length * 2);
        for (let i = 0; i < L.length; i++) (f[2 * i] = L[i]), (f[2 * i + 1] = R[i]);
        writeWav(wav.replace('%', name), mono, RATE);
      }
      const sheet = option('sheet');
      if (sheet) {
        const parts = [];
        const row = Number(option('row', 20));
        for (let t = 0; t < sec; t += row) parts.push(mono.slice(Math.round(t * RATE), Math.round(Math.min(sec + 2, t + row) * RATE)));
        picture(sheet.replace('%', name), parts, RATE, { strip: Math.max(150, Math.min(330, Math.floor(1300 / parts.length))) });
      }
    }
  }
} finally {
  await closeTs();
}
