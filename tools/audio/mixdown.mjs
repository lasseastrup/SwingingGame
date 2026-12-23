#!/usr/bin/env node
/**
 * The last stage of a film's sound: the shots' own sound (out of `bounce.mjs`), the music (out of
 * `score/render.mjs`) and the narrator, laid to the edit, made room for one another, and brought to the
 * loudness at which the web plays things.
 *
 *   node tools/audio/mixdown.mjs <sheet.json> <out.wav> [--loud -14] [--top -1] [--stems]
 *
 * The sheet (seconds of the film, decibels; files relative to the sheet):
 *
 *   {
 *     "seconds": 97.433,
 *     "tracks": [
 *       { "file": "trailer.wav", "as": "music" },
 *       { "file": "shot4.effects.wav", "as": "effects", "at": 20.133, "from": 1.2, "to": 3.067, "gain": -2 },
 *       { "file": "public/voice/trailer.one.mp3", "as": "voice", "at": 3.5 }
 *     ],
 *     "duck": { "music": 9, "effects": 6, "over": 7 },
 *     "silence": [[74, 76]],
 *     "marks": { "the commercial": 0, "title": 16.4 }
 *   }
 *
 * A track is `music`, `effects` or `voice`. `from`/`to`: only so much of its file; `fade`: seconds, or
 * [in, out], beyond the few milliseconds that keep a cut from clicking.
 *
 * Under speech everything else steps back, but no further than it has to: until the words are `over` dB
 * above it, and never by more than its number in `duck`. It does so mostly where words are (250 Hz to
 * 5 kHz), so that the drums stay where they were; and as it knows what is coming, it begins just before.
 *
 * `silence` is silence: zeros, whatever was still ringing.
 *
 * It says how loud every part between two `marks` is, and what was done for every line.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { high, low, reverse } from './foley/synth.mjs';
import { writeStereo } from './score/play.mjs';

const RATE = 48000;
const dB = (x) => 10 ** (x / 20);
const inDb = (x) => 20 * Math.log10(x + 1e-12);

// ------------------------------------------------------------------------------------------ measuring

const kWeight = (x) => {
  const run = (y, b0, b1, b2, a1, a2) => {
    const out = new Float32Array(y.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const v = b0 * y[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      (x2 = x1), (x1 = y[i]), (y2 = y1), (y1 = v);
      out[i] = v;
    }
    return out;
  };
  return run(run(x, 1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585), 1, -2, 1, -1.99004745483398, 0.99007225036621);
};

/** Power as heard, both sides together, in steps of 10 ms. */
const HOP = RATE / 100;
function heard(pair) {
  const n = Math.ceil(pair[0].length / HOP);
  const p = new Float64Array(n);
  for (const x of pair) {
    const k = kWeight(x);
    for (let i = 0; i < k.length; i++) p[(i / HOP) | 0] += (k[i] * k[i]) / HOP;
  }
  return p;
}
const lufsOf = (p) => -0.691 + 10 * Math.log10(p + 1e-12);
const average = (p, a, b) => {
  let s = 0;
  const [from, to] = [Math.max(0, a), Math.min(p.length, b)];
  for (let i = from; i < to; i++) s += p[i];
  return s / Math.max(1, to - from);
};

/** Integrated loudness by the book (BS.1770: 400 ms blocks, two gates) of a stretch of `heard`. */
export function integrated(p, a = 0, b = p.length) {
  const blocks = [];
  for (let i = a; i + 40 <= b; i += 10) blocks.push(average(p, i, i + 40));
  if (!blocks.length) return lufsOf(average(p, a, b));
  const mean = (list) => list.reduce((x, y) => x + y, 0) / Math.max(1, list.length);
  const loud = blocks.filter((x) => lufsOf(x) > -70);
  if (!loud.length) return -Infinity;
  const gate = lufsOf(mean(loud)) - 10;
  return lufsOf(mean(loud.filter((x) => lufsOf(x) > gate)));
}

/** What a converter will make of the samples: the height between them, by four times as many (windowed sinc). */
const BETWEEN = [1, 2, 3].map((ph) =>
  Float64Array.from({ length: 24 }, (_, k) => {
    const d = k - 11 - ph / 4;
    return (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.42 + 0.5 * Math.cos((Math.PI * d) / 12.5) + 0.08 * Math.cos((2 * Math.PI * d) / 12.5));
  }),
);
function heights(pair, floor) {
  const n = pair[0].length;
  const h = new Float32Array(n);
  for (const x of pair)
    for (let i = 0; i < n; i++) {
      const v = Math.abs(x[i]);
      if (v > h[i]) h[i] = v;
      // Only where it could matter: an interpolated value is never much higher than its neighbours.
      if (v < floor && Math.abs(x[i + 1] ?? 0) < floor) continue;
      for (const row of BETWEEN) {
        let s = 0;
        for (let k = 0; k < 24; k++) s += (x[i + k - 11] ?? 0) * row[k];
        s = Math.abs(s);
        if (s > h[i]) h[i] = s;
      }
    }
  return h;
}
const highest = (h) => h.reduce((a, b) => Math.max(a, b), 0);

// --------------------------------------------------------------------------------------------- shaping

/** A moving average, about `w` samples wide, around each sample; beyond its ends it goes on as it was there. */
function smooth(x, w) {
  const y = new Float32Array(x.length);
  const half = w >> 1;
  const last = x.length - 1;
  const at = (i) => x[i < 0 ? 0 : i > last ? last : i];
  let s = 0;
  for (let i = -half; i <= half; i++) s += at(i);
  for (let i = 0; i <= last; i++) {
    y[i] = s / (2 * half + 1);
    s += at(i + half + 1) - at(i - half);
  }
  return y;
}

/** Filtered forwards and then backwards, which leaves everything where it was in time. */
const inPlace = (x, f) => reverse(f(reverse(f(x))));

/**
 * Looks ahead by 3 ms, so that it is down before the peak and not after it; lets go within a tenth of a
 * second, or more slowly when it has been down for long.
 */
function limiter(pair, top) {
  const n = pair[0].length;
  const h = heights(pair, top * 0.7);
  const ahead = Math.round(0.003 * RATE);
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) need[i] = h[i] > top ? top / h[i] : 1;
  // The least of what is needed within `ahead` either way (a queue of candidates).
  const least = new Float32Array(n);
  const queue = new Int32Array(n);
  let [head, tail] = [0, 0];
  for (let i = 0; i < n + ahead; i++) {
    if (i < n) {
      while (tail > head && need[queue[tail - 1]] >= need[i]) tail--;
      queue[tail++] = i;
    }
    const c = i - ahead;
    if (c < 0) continue;
    while (queue[head] < c - ahead) head++;
    least[c] = need[queue[head]];
  }
  let [g, tired] = [1, 1];
  for (let i = 0; i < n; i++) {
    tired += ((least[i] < tired ? least[i] : 1) - tired) * (least[i] < tired ? 0.0004 : 0.00004);
    const back = 1 - Math.exp(-1 / ((0.07 + 0.5 * (1 - tired)) * RATE));
    g = Math.min(least[i], g + (1 - g) * back);
    least[i] = g;
  }
  const ride = smooth(smooth(least, ahead), ahead);
  return { pair: pair.map((x) => x.map((v, i) => v * ride[i])), ride };
}

/** The top 3 dB before the limiter rounded off: a drum loses its point this way, not its place. */
const round = (v, top) => {
  const knee = top * 0.7;
  const a = Math.abs(v);
  if (a <= knee) return v;
  const room = top * 1.5 - knee;
  return Math.sign(v) * (knee + room * Math.tanh((a - knee) / room));
};

// ------------------------------------------------------------------------------------------ the mixing

/** Any sound file as [left, right] at 48 kHz. One channel goes to both sides, 3 dB down. */
export function readPair(path) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', path], { encoding: 'utf8' });
  const channels = Number(probe.stdout.trim()) === 1 ? 1 : 2;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-f', 'f32le', '-ac', String(channels), '-ar', String(RATE), '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`cannot read ${path}: ${String(r.stderr).trim()}`);
  const all = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.byteLength & ~3)));
  if (channels === 1) return [all.map((v) => v * Math.SQRT1_2), all.map((v) => v * Math.SQRT1_2)];
  const n = all.length >> 1;
  return [0, 1].map((c) => Float32Array.from({ length: n }, (_, i) => all[2 * i + c]));
}

/**
 * The sheet as sound: `{ pair, buses, sections, lines, … }`. A track may bring its samples itself
 * (`pair: [left, right]`) instead of a `file`.
 */
export function mixdown(sheet, { loud = -14, top = -1, beside = '.' } = {}) {
  const n = Math.round(sheet.seconds * RATE);
  const buses = Object.fromEntries(['music', 'effects', 'voice'].map((k) => [k, [new Float32Array(n), new Float32Array(n)]]));
  const files = new Map();
  for (const t of sheet.tracks) {
    const bus = buses[t.as];
    if (!bus) throw new Error(`${t.file ?? 'a track'} is neither music nor effects nor voice, but “${t.as}”`);
    if (!t.pair && !files.has(t.file)) files.set(t.file, readPair(resolve(beside, t.file)));
    const src = t.pair ?? files.get(t.file);
    const from = Math.round((t.from ?? 0) * RATE);
    const to = Math.min(src[0].length, t.to === undefined ? Infinity : Math.round(t.to * RATE));
    const at = Math.round((t.at ?? 0) * RATE);
    const [inn, out] = Array.isArray(t.fade) ? t.fade : [t.fade ?? 0, t.fade ?? 0];
    // Something cut out of the middle of a sound needs a moment, or it clicks; its first hit must not wait for it.
    const [a, b] = [Math.max(from > 0 ? 0.0015 : 0, inn), Math.max(to < src[0].length ? 0.01 : 0, out)].map((s) => Math.round(s * RATE));
    const g = dB(t.gain ?? 0);
    for (let c = 0; c < 2; c++)
      for (let i = from; i < to; i++) {
        const o = at + i - from;
        if (o < 0 || o >= n) continue;
        const e = Math.min(1, a ? (i - from) / a : 1, b ? (to - i) / b : 1);
        bus[c][o] += src[c][i] * g * (e < 1 ? Math.sin((e * Math.PI) / 2) : 1);
      }
  }

  // Room for the words.
  const duck = { music: 9, effects: 6, over: 7, ...sheet.duck };
  const spoken = heard(buses.voice);
  const bed = heard([0, 1].map((c) => buses.music[c].map((v, i) => v + buses.effects[c][i])));
  const lines = phrases(spoken);
  const steps = spoken.length;
  const depth = new Float32Array(steps);
  for (const line of lines) {
    line.voice = integrated(spoken, line.from, line.to);
    line.under = integrated(bed, line.from, line.to);
    line.most = 0;
    for (let i = Math.max(0, line.from - 12); i < Math.min(steps, line.to + 18); i++) {
      // Against what is there around this moment, so that a line begun in an empty room is ready for the band.
      const want = duck.over - (line.voice - lufsOf(average(bed, i - 35, i + 35)));
      depth[i] = Math.max(depth[i], want);
      if (i >= line.from && i < line.to) line.most = Math.max(line.most, want);
    }
  }
  const rideOf = (most) => {
    const d = Float32Array.from({ length: n }, (_, i) => Math.min(most, depth[Math.min(steps - 1, (i / HOP) | 0)]));
    return smooth(smooth(d, Math.round(0.09 * RATE)), Math.round(0.09 * RATE));
  };
  if (lines.length)
    for (const name of ['music', 'effects']) {
      const ride = rideOf(duck[name]);
      buses[name] = buses[name].map((x) => {
        const words = inPlace(x, (y) => low(high(y, 250, 0.55), 5000, 0.55));
        return x.map((v, i) => {
          if (ride[i] < 0.01) return v;
          const all = dB(-0.35 * ride[i]);
          return v * all + words[i] * (dB(-ride[i]) - all);
        });
      });
    }

  const whole = [0, 1].map((c) => buses.music[c].map((v, i) => v + buses.effects[c][i] + buses.voice[c][i]));
  const still = (sheet.silence ?? []).map(([a, b]) => [Math.round(a * RATE), Math.round(b * RATE)]);
  const hush = (pair) => {
    for (const x of pair)
      for (const [a, b] of still) {
        const away = Math.round(0.006 * RATE);
        for (let i = Math.max(0, a - away); i < Math.min(n, a); i++) x[i] *= (a - i) / away;
        x.fill(0, Math.max(0, a), Math.min(n, b));
      }
    return pair;
  };
  hush(whole);

  // As loud as asked. The limiter takes some of it away again, so it is asked more than once.
  const ceiling = dB(top);
  let up = loud - integrated(heard(whole));
  let done = null;
  for (let turn = 0; turn < 4; turn++) {
    const g = dB(up);
    done = limiter(whole.map((x) => x.map((v) => round(v * g, ceiling))), ceiling * 0.985);
    const off = loud - integrated(heard(done.pair));
    if (Math.abs(off) < 0.1) break;
    up += off;
  }
  const pair = hush(done.pair);
  const p = heard(pair);
  const marks = Object.entries(sheet.marks ?? { everything: 0 }).sort((a, b) => a[1] - b[1]);
  const sections = marks.map(([name, at], i) => {
    const [a, b] = [Math.round(at * 100), Math.round((marks[i + 1]?.[1] ?? sheet.seconds) * 100)];
    let hi = 0;
    let least = 1;
    for (let k = a * HOP; k < Math.min(n, b * HOP); k++) (hi = Math.max(hi, Math.abs(pair[0][k]), Math.abs(pair[1][k]))), (least = Math.min(least, done.ride[k]));
    return { name, from: at, to: b / 100, lufs: hi ? integrated(p, a, b) : -Infinity, peak: inDb(hi), limited: Math.max(0, -inDb(least)) };
  });
  return {
    pair,
    buses,
    up,
    sections,
    lines: lines.map((l) => ({ from: l.from / 100, to: l.to / 100, voice: l.voice, under: l.under, duck: Math.min(duck.music, Math.max(0, l.most)) })),
    lufs: integrated(p),
    peak: inDb(highest(heights(pair, 0.5))),
  };
}

/** Where somebody is speaking: [from, to) in hundredths of a second. Breaths between words do not count. */
function phrases(p) {
  const list = [];
  for (let i = 0; i < p.length; i++) {
    if (lufsOf(average(p, i - 1, i + 2)) < -42) continue;
    const last = list[list.length - 1];
    if (last && i - last.to < 35) last.to = i + 1;
    else list.push({ from: i, to: i + 1 });
  }
  return list.filter((l) => l.to - l.from > 6);
}

// ------------------------------------------------------------------------------------------------ cli

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const option = (name, or) => (args.includes(`--${name}`) ? Number(args[args.indexOf(`--${name}`) + 1]) : or);
  const [sheetPath, out] = args.filter((a, i) => !a.startsWith('--') && !['--loud', '--top'].includes(args[i - 1]));
  if (!sheetPath || !out) {
    console.error('usage: node tools/audio/mixdown.mjs <sheet.json> <out.wav> [--loud -14] [--top -1] [--stems]');
    process.exit(2);
  }
  const r = mixdown(JSON.parse(readFileSync(sheetPath, 'utf8')), { loud: option('loud', -14), top: option('top', -1), beside: dirname(resolve(sheetPath)) });
  writeStereo(out, r.pair);
  if (args.includes('--stems')) for (const [name, pair] of Object.entries(r.buses)) writeStereo(out.replace(/(\.wav)?$/i, `.${name}.wav`), pair);
  const say = (x) => (x > -90 ? x.toFixed(1) : 'nothing').padStart(7);
  for (const s of r.sections) console.log(`${s.from.toFixed(2).padStart(7)}–${s.to.toFixed(2).padEnd(6)} ${say(s.lufs)} LUFS, peak ${say(s.peak)}, limited by ${s.limited.toFixed(1)} dB  ${s.name}`);
  for (const l of r.lines) console.log(`  line at ${l.from.toFixed(2)}–${l.to.toFixed(2)}: ${say(l.voice)} LUFS over ${say(l.under)}: everything else down by ${l.duck.toFixed(1)} dB`);
  console.log(`${out}: ${r.lufs.toFixed(1)} LUFS, true peak ${r.peak.toFixed(1)} dB, turned up by ${r.up.toFixed(1)} dB`);
}
