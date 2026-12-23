/**
 * The band without a browser: a piece of the score, or a cue put together from several, straight to
 * samples or to a WAV. The same instruments, tables and formulas as the game's band
 * (`src/audio/score/band.ts`), read from their source. What a studio has over a phone: samples are bent
 * with a proper interpolator, and where the workshop has its own recordings (`tools/audio/foley/cache`,
 * left by the last build) they are played instead of the 32 kHz MP3s made from them.
 *
 *   import { openBand } from './play.mjs';
 *   const band = await openBand();
 *   await band.toWav(score, 'cue.wav', { stems: true });   // also cue.<group>.wav
 *   await band.close();
 *
 * `score` is the name of a piece, a `Piece` (src/audio/score/types.ts), or a cue for a locked edit:
 *
 *   { seconds: 95, parts: [
 *       { at: 0, piece: 'advert', bars: [1, 9], out: 'cut' },
 *       { at: 17.4, piece: { bpm: 110, … }, gain: -2 },
 *   ] }
 *
 * `at` is when the part's first bar sounds (s). `bars: [a, b]` plays bars a to b−1, counted from one.
 * `out`: 'ring' (default: the last notes die away by themselves), 'cut' (dead, on the last bar line, hall
 * and all), 'dry' (the players stop, the hall rings on) or a number of seconds to fade in. `until` ends a
 * part earlier than its bars do (s, on the cue's clock). `solo: [names]` plays only these players of the
 * piece (so that one piece can be spread over several groups; they still make room for its kick drum),
 * `swell: [a, b]` moves the level from a to b dB on the way, `desk: 'drums' | 'band'` sends it through a
 * console (`DESKS` in studio.mjs).
 *
 * A film can also hire the players of `studio.mjs`, who make every note for its place, and have sounds
 * that are not notes: `{ at | ends, sound: (r) => [left, right], lufs, hall, group }`, by when they
 * begin or by when they end, as loud as `lufs` in their loudest tenth of a second.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chance, filter, punch } from '../foley/synth.mjs';
import { convolve, loudness } from '../../voice/lib/dsp.mjs';
import { decode } from '../../voice/lib/measure.mjs';
import { closeTs, loadTs } from '../../voice/lib/ts.mjs';
import { DESKS, STUDIO } from './studio.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const RATE = 48000;
/** After the last bar line: what is still ringing (s). */
const TAIL = 3.5;
/** The game's slide from one slurred note to the next (time constant, s). */
const SLUR = 0.0112;

export async function openBand({ takes = 'best' } = {}) {
  const manifest = JSON.parse(readFileSync(`${ROOT}src/audio/sfxManifest.json`, 'utf8'));
  const { compile, secondsAt, isDrum } = await loadTs('src/audio/score/types.ts');
  const { takeForNote, rateFor, gainFor, releaseOf } = await loadTs('src/audio/score/sampler.ts');
  const { PIECES } = await loadTs('src/audio/score/pieces/index.ts');
  const { clashes } = await loadTs('src/audio/score/clash.ts');
  const { generateImpulse, MUSIC_HALL } = await loadTs('src/audio/synth/reverb.ts');
  const { Rng } = await loadTs('src/core/rng.ts');
  // As far as the notation is concerned the film's players belong to the band: pitched, or a drum.
  const { SPRITES } = await loadTs('src/audio/sprites.ts');
  for (const [id, s] of Object.entries(STUDIO)) {
    if (SPRITES.sounds[id] && SPRITES.sounds[id][0] !== 'studio') throw new Error(`“${id}” is a sound of the game already: the film's player needs another name`);
    SPRITES.sounds[id] = ['studio', [[0, 1, -20]], 1, s.lowest === undefined ? undefined : [60]];
  }
  const packs = new Map();
  const halls = generateImpulse({ ...MUSIC_HALL, sampleRate: RATE });

  /** The takes of a pack: samples, their rate, and how the manifest's times read on them. */
  function pack(name) {
    if (packs.has(name)) return packs.get(name);
    const [, , channels, click] = manifest.packs[name];
    const raw = `${ROOT}tools/audio/foley/cache/${name}.f32`;
    let p;
    if (takes === 'best' && channels === 1 && existsSync(raw)) {
      const b = readFileSync(raw);
      p = { x: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))), rate: RATE };
    } else p = { x: decode(`${ROOT}public/sfx/${name}.mp3`, manifest.rate), rate: manifest.rate };
    // Every pack begins with a click, by which decoders are told apart: its zero crossing is time nought.
    let k = 0;
    for (let i = 0; i < p.x.length && i < p.rate * 0.19; i++) if (p.x[i] > p.x[k]) k = i;
    while (p.x[k] > 0) k++;
    p.per = p.rate / manifest.rate;
    p.origin = k - click * p.per;
    // Packs are made brighter by what a browser's straight lines will take away. Here nothing takes it.
    p.x = plain(p.x, p.rate);
    packs.set(name, p);
    return p;
  }

  /** Undoes the workshop's `crisp` (build.mjs): the straight lines between the samples of 32 kHz, as three taps. */
  function plain(x, rate) {
    const side = rate === RATE ? 0.189 : 0.105;
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = x[i] * (1 - 2 * side) + ((x[i - 1] ?? 0) + (x[i + 1] ?? 0)) * side;
    return y;
  }

  function takeOf(id, v) {
    const [name, all, , , rounds] = manifest.sounds[id];
    const p = pack(name);
    const [start, length] = all[v];
    const round = rounds?.[v];
    return { x: p.x, rate: p.rate, from: p.origin + start * p.per, length: length * p.per, round: round ? round.map((s) => s * p.per) : null };
  }

  /** One note into `out`, from `when` (s) on. `off`: when it is let go; `slides`: [when, rate] of what is slurred to it. */
  function strike(out, id, v, { when, off = Infinity, rate = 1, gain, slides = [], release = 0 }) {
    const s = takeOf(id, v);
    const step = s.rate / RATE;
    const kernel = kernelFor(Math.max(rate, ...slides.map(([, r]) => r)) * step);
    const last = off === Infinity ? Infinity : Math.max(when + 0.02, off) + release * 2.4;
    const letGo = Math.max(when + 0.01, off);
    const fall = release > 0 ? Math.exp(-2.6 / (release * RATE)) : 0;
    const slide = 1 - Math.exp(-1 / (SLUR * RATE));
    let r = rate;
    let next = 0;
    let to = rate;
    let g = gain;
    const begin = Math.ceil(when * RATE);
    let p = (begin - when * RATE) * r * step;
    for (let i = begin; i < out.length; i++) {
      const t = i / RATE;
      if (t >= last) break;
      while (next < slides.length && t >= slides[next][0]) to = slides[next++][1];
      if (r !== to) r += (to - r) * slide;
      if (t >= letGo) g *= fall;
      if (!s.round && p >= s.length) break;
      if (i >= 0) out[i] += kernel(s.x, s.from + p, s.round && p > s.round[0] + KERNEL ? s.from + s.round[1] : Infinity, s.round ? s.round[1] - s.round[0] : 0) * g;
      p += r * step;
      if (s.round && p >= s.round[1]) p -= s.round[1] - s.round[0];
    }
  }

  /** What has been played before need not be played again; but nobody plays the same thing twice running. */
  const made = new Map();
  const turns = new Map();
  /** A note by one of the film's players: [left, right], at 0 LUFS. */
  function perform1(id, { midi, sec, vel, to }) {
    const s = STUDIO[id];
    if (s.lowest !== undefined) for (const m of [midi, ...to.map(([, m]) => m)]) if (m < s.lowest || m > s.highest) throw new Error(`${id} cannot play ${m}`);
    const what = s.lowest === undefined ? `${id} ${vel.toFixed(2)}` : `${id} ${midi} ${sec.toFixed(3)} ${vel.toFixed(2)} ${to.map(([t, m]) => `${t.toFixed(3)}:${m}`).join(' ')}`;
    const turn = turns.get(what) ?? 0;
    turns.set(what, turn + 1);
    const key = `${what} #${turn % (s.same ?? 3)}`;
    if (!made.has(key)) {
      let seed = 2166136261;
      for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
      const x = s.play({ r: chance(seed), midi, sec, vel, to, count: turn });
      const g = 10 ** (-punch(x) / 20);
      if (!(g > 0 && g < Infinity)) throw new Error(`${key}: not a sound (${g})`);
      made.set(key, x.map((side) => side.map((v) => v * g)));
    }
    return made.get(key);
  }

  /**
   * One piece, as the game's band plays it: its desk (tone, radio, pump, place, hall, echo) and its
   * players' small unpunctualities, the same every time for the same `seed`.
   */
  function play(piece, { name = 'piece', from = 0, to = null, times = 1, solo = null, intensity = null, seed = 1, keep = false } = {}) {
    const c = piece.tracks ? piece : compile(piece, name);
    const p = c.piece;
    const rng = new Rng(seed);
    const end = to ?? c.steps;
    const t0 = secondsAt(p, from);
    const lap = secondsAt(p, end) - t0;
    const sec = lap * times;
    const n = Math.ceil((sec + TAIL) * RATE);
    const zero = () => new Float32Array(n);
    const [L, R, sendL, sendR, echoes] = [zero(), zero(), zero(), zero(), zero()];
    const wanted = (player) => (intensity === null ? true : (player.from ?? 0) <= intensity && (player.until ?? 1) >= intensity);
    const at = (step) => secondsAt(p, step) - t0;
    const kicks = [];
    const levels = [];
    for (const { name: who, player, notes } of c.tracks) if (wanted(player) && KICKS.has(player.i)) for (let k = 0; k < times; k++) for (const x of notes) if (x.at >= from - 1e-6 && x.at < end - 1e-6) kicks.push([k * lap + at(x.at), x.vel, who]);
    kicks.sort((a, b) => a[0] - b[0]);
    for (const { name: who, player, notes } of c.tracks) {
      if ((solo && !solo.includes(who)) || !wanted(player)) continue;
      if (STUDIO[player.i]) {
        levels.push({ name: who, i: player.i, ...hired(player, notes) });
        continue;
      }
      let y = zero();
      const drum = isDrum(player.i);
      const strokes = manifest.sounds[player.i][1].length;
      let lastStroke = -1;
      let count = 0;
      for (let k = 0; k < times; k++)
        for (const x of notes) {
          if (x.at < from - 1e-6 || x.at >= end - 1e-6) continue;
          count++;
          let v = 0;
          if (!drum) v = takeForNote(player.i, x);
          else if (strokes > 1) {
            v = Math.floor(rng.next() * (strokes - 1));
            if (v >= lastStroke) v++;
            if (v >= strokes) v = 0;
          }
          lastStroke = v;
          const late = (x.nth * (player.strum ?? 0) + (player.loose ? (rng.next() * 2 - 1) * player.loose : 0)) / 1000;
          const o = k * lap;
          strike(y, player.i, v, {
            when: Math.max(0, o + at(x.at) + late),
            off: drum ? Infinity : o + at(x.at + x.long) + late,
            rate: drum ? 1 : rateFor(player.i, v, x.midi, player.cents),
            gain: gainFor(player.i, v, player.lufs + (p.gain ?? 0), x.vel),
            slides: drum || !x.to ? [] : x.to.map(([s, m]) => [o + at(s) - 0.012, rateFor(player.i, v, m, player.cents)]),
            release: drum ? 0 : releaseOf(player.i),
          });
        }
      if (player.radio) y = filter(filter(filter(y, 'high', 240, 1.084), 'low', 3400, 1.096), 'peak', 1300, 1, 4);
      if (player.tone) y = filter(y, 'low', player.tone, 1.059);
      if (player.pump) pumped(y, kicks, 10 ** (-player.pump / 20));
      const a = ((player.pan ?? 0) + 1) * (Math.PI / 4);
      const [gl, gr] = [Math.cos(a), Math.sin(a)];
      const { hall = 0, echo = 0 } = player;
      let top = 0;
      for (let i = 0; i < n; i++) {
        L[i] += y[i] * gl;
        R[i] += y[i] * gr;
        sendL[i] += y[i] * hall;
        sendR[i] += y[i] * hall;
        echoes[i] += y[i] * echo;
        top = Math.max(top, Math.abs(y[i]));
      }
      levels.push({ name: who, i: player.i, notes: count, lufs: loudness(y), peak: 20 * Math.log10(top + 1e-9), ...(keep ? { y } : {}) });
    }
    /** One of the film's players, who fill as much of the picture as they are wide. */
    function hired(player, notes) {
      let y = [zero(), zero()];
      let count = 0;
      for (let k = 0; k < times; k++)
        for (const x of notes) {
          if (x.at < from - 1e-6 || x.at >= end - 1e-6) continue;
          count++;
          const late = (x.nth * (player.strum ?? 0) + (player.loose ? (rng.next() * 2 - 1) * player.loose : 0)) / 1000;
          const when = Math.max(0, k * lap + at(x.at) + late);
          const pair = perform1(player.i, { midi: x.midi, sec: at(x.at + x.long) - at(x.at), vel: x.vel, to: (x.to ?? []).map(([s, m]) => [at(s) - at(x.at), m]) });
          const g = 10 ** ((player.lufs + (p.gain ?? 0)) / 20) * x.vel ** 1.6;
          const o = Math.round(when * RATE);
          for (let c = 0; c < 2; c++) for (let i = 0; i < pair[c].length && o + i < n; i++) y[c][o + i] += pair[c][i] * g;
        }
      if (player.tone) y = y.map((x) => filter(x, 'low', player.tone, 1.059));
      if (player.pump) for (const x of y) pumped(x, kicks, 10 ** (-player.pump / 20));
      const a = ((player.pan ?? 0) + 1) * (Math.PI / 4);
      const [gl, gr] = [Math.cos(a) * Math.SQRT2, Math.sin(a) * Math.SQRT2];
      const { hall = 0, echo = 0 } = player;
      let top = 0;
      for (let i = 0; i < n; i++) {
        const [l, r] = [y[0][i] * gl, y[1][i] * gr];
        L[i] += l;
        R[i] += r;
        // The hall answers from where it was addressed, more or less.
        sendL[i] += (0.7 * l + 0.3 * r) * Math.SQRT2 * hall;
        sendR[i] += (0.3 * l + 0.7 * r) * Math.SQRT2 * hall;
        echoes[i] += (l + r) * Math.SQRT1_2 * echo;
        top = Math.max(top, Math.abs(l), Math.abs(r));
      }
      return { notes: count, lufs: lufs(y), peak: 20 * Math.log10(top + 1e-9) };
    }
    const [el, er] = pingPong(echoes, (60 / p.bpm) * 0.75);
    for (let i = 0; i < n; i++) (L[i] += el[i]), (R[i] += er[i]), (sendL[i] += el[i] * 0.3), (sendR[i] += er[i] * 0.3);
    return { dry: [L, R], hall: [sendL, sendR], seconds: sec, levels, compiled: c };
  }

  const reverb = (send) => [convolve(send[0], halls[0]), convolve(send[1], halls[1])];

  /** A whole piece with its hall: `x` are the two channels. */
  function perform(piece, o = {}) {
    const p = play(typeof piece === 'string' ? named(piece) : piece, { name: typeof piece === 'string' ? piece : 'piece', ...o });
    const wet = reverb(p.hall);
    const x = p.dry.map((d, c) => d.map((v, i) => v + (wet[c][i] ?? 0)));
    return { ...p, x };
  }

  const named = (name) => {
    if (!PIECES[name]) throw new Error(`there is no piece called “${name}”: ${Object.keys(PIECES).join(', ')}`);
    return PIECES[name];
  };

  /**
   * Any score as `{ x: [left, right], seconds, groups }`. A cue's parts may name a `group`; each group is
   * kept by itself too, and they add up to the whole.
   */
  function render(score, o = {}) {
    const cue = typeof score !== 'string' && Array.isArray(score.parts) && score.seconds ? score : { parts: [{ at: 0, piece: score }] };
    const pieces = cue.parts.filter((part) => !part.sound).map((part, k) => ({ part, piece: part.piece.tracks ? part.piece : compile(typeof part.piece === 'string' ? named(part.piece) : part.piece, part.name ?? `part ${k + 1}`) }));
    const length = (q) => {
      const [a, b] = q.part.bars ?? [1, q.piece.steps / 16 + 1];
      return secondsAt(q.piece.piece, (b - 1) * 16) - secondsAt(q.piece.piece, (a - 1) * 16);
    };
    const seconds = cue.seconds ?? length(pieces[0]) + TAIL;
    const n = Math.round(seconds * RATE);
    const groups = new Map();
    const levels = [];
    const groupOf = (name = 'music') => {
      if (!groups.has(name)) groups.set(name, [new Float32Array(n), new Float32Array(n)]);
      return groups.get(name);
    };
    cue.parts.forEach((part, k) => {
      if (!part.sound) return;
      const x = part.sound(chance((o.seed ?? 1) * 7919 + k));
      const long = x[0].length / RATE;
      const start = part.at ?? part.ends - long;
      const g = 10 ** (((part.lufs === undefined ? 0 : part.lufs - punch(x)) + (part.gain ?? 0)) / 20);
      const dry = x.map((side) => side.map((v) => v * g));
      const wet = part.hall ? reverb(dry.map((side) => side.map((v) => v * part.hall * Math.SQRT2))) : null;
      const into = groupOf(part.group);
      const o0 = Math.round(start * RATE);
      for (let c = 0; c < 2; c++) for (const y of wet ? [dry[c], wet[c]] : [dry[c]]) for (let i = Math.max(0, -o0); i < y.length && o0 + i < n; i++) into[c][o0 + i] += y[i];
      levels.push({ part: part.name ?? 'a sound', at: start, until: start + long, levels: [] });
    });
    pieces.forEach((q, k) => {
      const { part, piece } = q;
      const [a, b] = part.bars ?? [1, piece.steps / 16 + 1];
      const p = play(piece, { ...o, solo: part.solo ?? o.solo ?? null, from: (a - 1) * 16, to: (b - 1) * 16, times: part.times ?? 1, seed: (o.seed ?? 1) + k });
      const ends = Math.min(part.until ?? Infinity, part.at + p.seconds);
      const out = part.out ?? 'ring';
      const flat = 10 ** ((part.gain ?? 0) / 20);
      const [low, high] = part.swell ?? [0, 0];
      // Straight in decibels, which is how a crescendo is heard.
      const swell = (t) => flat * (part.swell ? 10 ** ((low + (high - low) * Math.min(1, Math.max(0, (t - part.at) / (ends - part.at)))) / 20) : 1);
      const fade = typeof out === 'number' ? out : 0.006;
      const close = (t) => (out === 'ring' && part.until === undefined ? 1 : t <= ends - (typeof out === 'number' ? 0 : fade) ? 1 : t >= ends + (typeof out === 'number' ? fade : 0) ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (t - ends + (typeof out === 'number' ? 0 : fade))) / fade));
      const o0 = Math.round(part.at * RATE);
      const shape = (x) => x.map((side) => side.map((v, i) => v * swell((o0 + i) / RATE) * close((o0 + i) / RATE)));
      const desk = typeof part.desk === 'string' ? DESKS[part.desk] : part.desk;
      const dry = shape(desk ? desk(p.dry) : p.dry);
      const send = out === 'dry' || out === 'ring' ? shape(p.hall) : p.hall.map((side) => side.map((v, i) => v * swell((o0 + i) / RATE)));
      let wet = reverb(send);
      // Dead is dead: the hall is cut off with the players.
      if (out === 'cut' || typeof out === 'number') wet = wet.map((side) => side.map((v, i) => v * close((o0 + i) / RATE)));
      const into = groupOf(part.group);
      for (let c = 0; c < 2; c++)
        for (let i = 0; i < wet[c].length && o0 + i < n; i++) if (o0 + i >= 0) into[c][o0 + i] += (dry[c][i] ?? 0) + wet[c][i];
      levels.push({ part: part.name ?? (typeof part.piece === 'string' ? part.piece : `part ${k + 1}`), at: part.at, until: ends, levels: p.levels });
    });
    const x = [new Float32Array(n), new Float32Array(n)];
    for (const g of groups.values()) for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) x[c][i] += g[c][i];
    return { x, seconds, groups, parts: levels };
  }

  /** Render a score into a stereo WAV (48 kHz, 32 bit floating point); `stems`: and every group beside it. */
  function toWav(score, path, { stems = false, ...o } = {}) {
    const r = render(score, o);
    writeStereo(path, r.x);
    if (stems) for (const [name, x] of r.groups) writeStereo(path.replace(/(\.wav)?$/i, `.${name}.wav`), x);
    return r;
  }

  return { RATE, manifest, PIECES, compile, secondsAt, clashes, isDrum, takeOf, strike, play, perform, render, toWav, close: closeTs };
}

/** BS.1770 loudness of a pair of channels. */
export const lufs = (x) => 10 * Math.log10(x.reduce((s, c) => s + 10 ** (loudness(c) / 10), 0));

export function writeStereo(path, [l, r], rate = RATE) {
  const data = new Float32Array(l.length * 2);
  for (let i = 0; i < l.length; i++) (data[2 * i] = l[i]), (data[2 * i + 1] = r[i]);
  const bytes = Buffer.from(data.buffer);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + bytes.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(3, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 8, 28);
  h.writeUInt16LE(8, 32);
  h.writeUInt16LE(32, 34);
  h.write('data', 36);
  h.writeUInt32LE(bytes.length, 40);
  writeFileSync(path, Buffer.concat([h, bytes]));
}

// ---------------------------------------------------------------------------------------------

/** Whoever has a `pump` steps back for these. */
const KICKS = new Set(['kick', 'softKick', 'stompKick']);

/** Samples to either side that a sample in between is made of. */
const KERNEL = 12;
const PHASES = 512;
const kernels = new Map();

/**
 * Reads between the samples with a windowed sinc. Played faster than recorded, whatever would end up
 * above the top of hearing (and fold back down) is left out: `ratio` samples a sample.
 */
function kernelFor(ratio) {
  const cutoff = Math.min(1, Math.ceil(20 / Math.max(1, ratio)) / 20) * 0.94;
  if (!kernels.has(cutoff)) {
    const table = new Float64Array((PHASES + 1) * 2 * KERNEL);
    for (let ph = 0; ph <= PHASES; ph++) {
      let sum = 0;
      for (let k = 0; k < 2 * KERNEL; k++) {
        const d = k - KERNEL + 1 - ph / PHASES;
        const w = Math.abs(d) >= KERNEL ? 0 : 0.42 + 0.5 * Math.cos((Math.PI * d) / KERNEL) + 0.08 * Math.cos((2 * Math.PI * d) / KERNEL);
        const s = d === 0 ? cutoff : Math.sin(Math.PI * d * cutoff) / (Math.PI * d);
        sum += table[ph * 2 * KERNEL + k] = s * w;
      }
      for (let k = 0; k < 2 * KERNEL; k++) table[ph * 2 * KERNEL + k] /= sum;
    }
    kernels.set(cutoff, (x, p, wrapAt, wrap) => {
      const i = Math.floor(p);
      const u = (p - i) * PHASES;
      const row = Math.floor(u);
      const f = u - row;
      const a = row * 2 * KERNEL;
      const b = a + 2 * KERNEL;
      let y = 0;
      for (let k = 0; k < 2 * KERNEL; k++) {
        let q = i + k - KERNEL + 1;
        if (q >= wrapAt) q = Math.round(q - wrap);
        const v = x[q];
        if (v) y += v * (table[a + k] + (table[b + k < table.length ? b + k : a + k] - table[a + k]) * f);
      }
      return y;
    });
  }
  return kernels.get(cutoff);
}

/** Steps back for every kick drum, the way the game's faders do. */
function pumped(y, kicks, to) {
  const down = 1 - Math.exp(-1 / (0.006 * RATE));
  const up = 1 - Math.exp(-1 / (0.075 * RATE));
  let g = 1;
  let k = -1;
  for (let i = 0; i < y.length; i++) {
    const t = i / RATE;
    while (k + 1 < kicks.length && kicks[k + 1][0] <= t) k++;
    const since = k < 0 ? Infinity : t - kicks[k][0];
    g += since < 0.035 ? (1 - (1 - to) * kicks[k][1] - g) * down : (1 - g) * up;
    y[i] *= g;
  }
}

/** From side to side, `time` apart, a little darker each time. */
function pingPong(x, time) {
  const n = x.length;
  const d = Math.round(time * RATE);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  if (!x.some((v) => v)) return [l, r];
  const input = filter(x, 'low', 3600, 1.059);
  // The loop's own filter, sample by sample, since what comes out goes in again.
  const w = (2 * Math.PI * 3600) / RATE;
  const al = Math.sin(w) / (2 * 1.059);
  const a0 = 1 + al;
  const [b0, b1, b2, a1, a2] = [(1 - Math.cos(w)) / 2 / a0, (1 - Math.cos(w)) / a0, (1 - Math.cos(w)) / 2 / a0, (-2 * Math.cos(w)) / a0, (1 - al) / a0];
  const dark = new Float32Array(n);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    l[i] = i >= d ? input[i - d] + 0.42 * r[i - d] : 0;
    const v = b0 * l[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    (x2 = x1), (x1 = l[i]), (y2 = y1), (y1 = v);
    dark[i] = v;
    r[i] = i >= d ? dark[i - d] : 0;
  }
  return [l, r];
}
