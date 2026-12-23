/**
 * Plays a piece of the score on this machine, without a browser, and measures it.
 *
 *   node tools/audio/score/render.mjs advert                    levels, balance, clashes
 *   node tools/audio/score/render.mjs advert --wav out.wav      … and the sound (stereo, 48 kHz, float)
 *   node tools/audio/score/render.mjs advert --sheet out.png    … and its spectrogram
 *   node tools/audio/score/render.mjs advert --solo vibes,bass  only these players
 *   node tools/audio/score/render.mjs advert --intensity 0.8    as busy as that (default: everybody)
 *   node tools/audio/score/render.mjs --cue path/to/cue.ts --wav out.wav [--stems]
 *                                                               a cue for a film, put together from
 *                                                               several pieces: see play.mjs
 *                                                               (--only drums,hits: just these parts)
 *   node tools/audio/score/render.mjs --cue path/to/cue.ts --grid [grid.json]
 *                                                               only its bar lines, for cutting to
 *   node tools/audio/score/render.mjs --instrument strings      a scale and a long note, pitch checked
 *
 * `--phone`: from the MP3s the game has, not from the workshop's own recordings. The playing is
 * `play.mjs`: the game's band, without the game's master bus (a little glue, a limiter).
 */
import { writeFileSync } from 'node:fs';
import { picture } from '../foley/picture.mjs';
import { loadTs } from '../../voice/lib/ts.mjs';
import { RATE, lufs, openBand, writeStereo } from './play.mjs';

const args = process.argv.slice(2);
const option = (name, or = null) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : or);
const dbOf = (x) => 20 * Math.log10(Math.max(1e-9, x));
const topOf = (x) => x.reduce((m, side) => side.reduce((a, v) => Math.max(a, Math.abs(v)), m), 0);
const band = await openBand({ takes: args.includes('--phone') ? 'phone' : 'best' });
const { manifest, secondsAt } = band;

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

/** What can be said about any stereo sound. */
function describe([L, R]) {
  let side = 1e-9;
  let mid = 1e-9;
  for (let i = 0; i < L.length; i++) (side += (L[i] - R[i]) ** 2), (mid += (L[i] + R[i]) ** 2);
  return `${lufs([L, R]).toFixed(1)} LUFS, peak ${dbOf(topOf([L, R])).toFixed(1)} dB, side ${(10 * Math.log10(side / mid)).toFixed(0)} dB`;
}

function draw(path, [L, R], sec) {
  const mono = L.map((v, i) => (v + R[i]) / 2);
  const parts = [];
  const row = Number(option('row', 20));
  for (let t = 0; t < sec; t += row) parts.push(mono.slice(Math.round(t * RATE), Math.round(Math.min(sec + 2, t + row) * RATE)));
  picture(path, parts, RATE, { strip: Math.max(150, Math.min(330, Math.floor(1300 / parts.length))) });
}

const table = (levels) => levels.map((l) => `  ${l.name.padEnd(10)} ${l.i.padEnd(11)} ${String(l.notes).padStart(4)} notes  ${l.lufs.toFixed(1).padStart(6)} LUFS  peak ${l.peak.toFixed(0).padStart(4)}`).join('\n');

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const nameOf = (m) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

function instrument(inst) {
  // A scale up its range, then its middle held for four seconds; and is each note the note it says?
  const roots = manifest.sounds[inst][3] ?? [0];
  const nearest = (m) => roots.reduce((b, r, k) => (Math.abs(r - m) < Math.abs(roots[b] - m) ? k : b), 0);
  const lo = roots[0] - 3;
  const hi = roots.at(-1) + 3;
  const x = new Float32Array(RATE * (4.6 + (hi - lo + 1) * 0.42));
  const note = (m, when, long) => {
    const v = nearest(m);
    band.strike(x, inst, v, { when, off: when + long, rate: 2 ** ((m - roots[v]) / 12), gain: 10 ** ((-18 - manifest.sounds[inst][1][v][2]) / 20), release: 0.3 });
  };
  for (let m = lo; m <= hi; m++) note(m, (m - lo) * 0.42, 0.36);
  note(roots[roots.length >> 1], (hi - lo + 1) * 0.42 + 0.1, 4);
  const out = option('sheet');
  if (out) picture(out, [x], RATE, { strip: 420 });
  for (let v = 0; v < roots.length; v++) {
    const s = band.takeOf(inst, v);
    const y = new Float32Array(RATE);
    band.strike(y, inst, v, { when: 0, off: 1, gain: 1, release: 0.3 });
    // Where between a semitone flat and a semitone sharp the tone is strongest.
    let best = 0;
    let top = 0;
    const f0 = 440 * 2 ** ((roots[v] - 69) / 12);
    for (let c = -100; c <= 100; c += 2) {
      let e = 0;
      for (const h of [1, 2]) {
        const w = (2 * Math.PI * h * f0 * 2 ** (c / 1200)) / RATE;
        let re = 0;
        let im = 0;
        for (let i = 4800; i < 33600; i++) (re += y[i] * Math.cos(w * i)), (im += y[i] * Math.sin(w * i));
        e += re * re + im * im;
      }
      if (e > top) (top = e), (best = c);
    }
    console.log(`${inst} ${nameOf(roots[v] || 0)}: ${best > 0 ? '+' : ''}${best} cents, ${(s.length / s.rate).toFixed(2)} s, loud ${manifest.sounds[inst][1][v][2]}, round ${s.round ? s.round.map((t) => (t / s.rate).toFixed(3)).join('–') : 'no'}`);
  }
}

function piece(name) {
  const p = band.perform(name, { solo: option('solo')?.split(',') ?? null, intensity: option('intensity') === null ? null : Number(option('intensity')), times: Number(option('times', 1)) });
  const c = p.compiled;
  console.log(`\n${name}: ${c.steps / 16} bars, ${p.seconds.toFixed(1)} s, ${describe(p.x)}, packs ${c.packs.map((k) => k.replace('band-', '')).join(' ')}`);
  console.log(`  octaves from 31 Hz: ${octaves(p.x[0].map((v, i) => (v + p.x[1][i]) / 2))}`);
  const between = (a, b) => p.x.map((side) => side.slice(Math.round(secondsAt(c.piece, a) * RATE), Math.round(secondsAt(c.piece, b) * RATE)));
  console.log(`  sections: ${c.starts.map((a, i) => [a, c.starts[i + 1] ?? c.steps]).map(([a, b]) => `${a / 16 + 1}–${b / 16}: ${lufs(between(a, b)).toFixed(1)}`).join('  ')}`);
  if (!args.includes('--brief')) console.log(table(p.levels));
  const bad = band.clashes(c);
  if (bad.length) console.log(`  ${bad.length} clashes: ${bad.slice(0, 24).map((k) => `bar ${k.bar}, step ${k.step}: ${k.who}, ${k.long}/16`).join('; ')}`);
  if (option('wav')) writeStereo(option('wav').replace('%', name), p.x);
  if (option('sheet')) draw(option('sheet').replace('%', name), p.x, p.seconds);
}

async function film(path) {
  const m = await loadTs(path.replace(/^\/+/, ''));
  const score = m.score ?? m.cue ?? Object.values(m).find((v) => v?.parts || v?.sections);
  if (!score) throw new Error(`${path} exports no score`);
  if (m.grid) {
    for (const { section, bpm, at, until, bars, note } of m.grid) {
      console.log(`${at.toFixed(3).padStart(8)}–${until.toFixed(3)} s  ${section}${bpm ? `, ${bpm.toFixed(2)} bpm: a beat is ${(60 / bpm).toFixed(4)} s, a bar ${(240 / bpm).toFixed(4)} s` : ''}${note ? ` (${note})` : ''}`);
      if (bars.length) console.log(`          bars at ${bars.map((t) => t.toFixed(3)).join('  ')}`);
    }
    console.log(`${score.seconds.toFixed(3).padStart(8)} s  end of the file\n`);
    const file = option('grid');
    if (file?.endsWith('.json')) writeFileSync(file, JSON.stringify({ seconds: score.seconds, sections: m.grid }, null, 1));
  }
  if (args.includes('--grid') && !option('wav')) return;
  // Only some of its parts, by name or group: for trying things out.
  const only = option('only')?.split(',');
  if (only) score.parts = score.parts.filter((p) => only.includes(p.group) || only.includes(p.name));
  const wav = option('wav');
  const r = wav ? band.toWav(score, wav, { stems: args.includes('--stems') }) : band.render(score);
  console.log(`${path}: ${r.seconds.toFixed(3)} s, ${describe(r.x)}\n  octaves from 31 Hz: ${octaves(r.x[0].map((v, i) => (v + r.x[1][i]) / 2))}`);
  for (const p of r.parts) {
    const x = r.x.map((side) => side.slice(Math.max(0, Math.round(p.at * RATE)), Math.round(p.until * RATE)));
    console.log(`\n${p.part}: ${p.at.toFixed(3)}–${p.until.toFixed(3)} s, ${lufs(x).toFixed(1)} LUFS, peak ${dbOf(topOf(x)).toFixed(1)}`);
    if (!args.includes('--brief')) console.log(table(p.levels));
  }
  if (option('sheet')) draw(option('sheet'), r.x, r.seconds);
}

try {
  if (option('instrument')) instrument(option('instrument'));
  else if (option('cue')) await film(option('cue'));
  else for (const name of args[0].split(',')) piece(name);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await band.close();
}
