/**
 * Renders the workshop's sounds into the files the game loads.
 *
 *   node tools/audio/foley/build.mjs                     whatever has changed
 *   node tools/audio/foley/build.mjs --only five,bin     render just these, to look at (writes no pack)
 *   node tools/audio/foley/build.mjs --sheet out.png     with --only: their spectrograms
 *   node tools/audio/foley/build.mjs --pack hands        only these packs
 *
 * Writes `public/sfx/<pack>.mp3` and `src/audio/sfxManifest.json`: where in its pack each sound lies
 * and how loud it is. Every pack starts with a click, because decoders disagree about how much of an
 * MP3's run-in they keep: the game finds the click and counts from there. After encoding, each pack is
 * decoded again and every sound compared with what went in.
 *
 * Recordings the recipes use (crowds, horns that are people) come from `takes.mjs` and its cache.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { ffmpeg } from '../../voice/lib/dsp.mjs';
import { decode } from '../../voice/lib/measure.mjs';
import { PACKS, PUSH } from './packs.mjs';
import { picture } from './picture.mjs';
import { RATE, chance, db, ends, filter, limit, peak, punch, secondsOf, trimEnd } from './synth.mjs';
import { kit } from './takes.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '../../..');
const CACHE = join(HERE, 'cache');
const OUT = join(ROOT, 'public/sfx');
const MANIFEST = join(ROOT, 'src/audio/sfxManifest.json');
/** What the game decodes to: nothing here needs the octave above 16 kHz. */
const PACK_RATE = 32000;
const CLICK_AT = 0.05;
const FIRST = 0.2;
const GAP = 0.06;

const sha = (x, n = 12) => createHash('sha256').update(x).digest('hex').slice(0, n);
const seedOf = (id, v) => parseInt(sha(`${id}/${v}`, 8), 16);

/** Render one variant: channels, trimmed, peaking at −1 dBFS. A loop comes with its surroundings. */
export async function render(id, v) {
  const [, recipe] = find(id);
  const made = await recipe.make(chance(seedOf(id, v)), v, kit);
  // An instrument that can be held says where it goes round.
  const round = made.loop ?? null;
  let ch = Array.isArray(made) ? made : (made.ch ?? [made]);
  if (!recipe.loop && !round) {
    const n = Math.max(...ch.map((x) => trimEnd(x, recipe.floor ?? -54).length));
    ch = ch.map((x) => ends(x.slice(0, n), 0.0004, Math.min(0.03, n / RATE / 4)));
  }
  const scale = 0.891 / Math.max(1e-9, ...ch.map(peak));
  const push = PUSH[id] ?? 0;
  const heard = ch.map((x) => (push ? limit(x.map((s) => s * scale * db(push))) : x.map((s) => s * scale)));
  const bright = heard.map(crisp);
  const down = Math.min(1, 0.97 / Math.max(1e-9, ...bright.map(peak)));
  const quieter = (x) => x.map((s) => s * down);
  return Object.assign(bright.map(quieter), { round, loud: punch(heard.map(quieter)) });
}

/** Variations of a sound, or notes of an instrument. */
const takesOf = (recipe) => recipe.roots?.length ?? recipe.n ?? 1;

function find(id) {
  for (const [name, pack] of Object.entries(PACKS)) if (pack.sounds[id]) return [name, pack.sounds[id], pack];
  throw new Error(`no sound called ${id}`);
}

if (!isMainThread) {
  parentPort.on('message', async ({ id, v }) => {
    try {
      const ch = await render(id, v);
      parentPort.postMessage({ id, v, ch: [...ch], round: ch.round, loud: ch.loud });
    } catch (e) {
      parentPort.postMessage({ id, v, error: String(e.stack ?? e) });
    }
  });
} else await main();

async function main() {
  const args = process.argv.slice(2);
  const value = (name) => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? '').split(',') : null);
  mkdirSync(join(CACHE, 'raw'), { recursive: true });
  writeFileSync(join(CACHE, '.gitignore'), '*\n');
  const only = value('--only');
  const packs = value('--pack') ?? Object.keys(PACKS);

  const jobs = [];
  for (const name of only ? Object.keys(PACKS) : packs)
    for (const [id, recipe] of Object.entries(PACKS[name].sounds)) {
      if (only && !only.includes(id)) continue;
      for (let v = 0; v < takesOf(recipe); v++) jobs.push({ id, v });
    }
  const done = await renderAll(jobs, args.includes('--fresh'));
  if (only) {
    for (const j of jobs) describe(j, done.get(`${j.id}/${j.v}`));
    const sheet = value('--sheet');
    if (sheet) contactSheet(sheet[0], jobs, done);
    return;
  }

  mkdirSync(OUT, { recursive: true });
  const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { rate: PACK_RATE, packs: {}, sounds: {} };
  for (const name of packs) {
    for (const [id, s] of Object.entries(manifest.sounds)) if (s[0] === name) delete manifest.sounds[id];
    pack(name, done, manifest);
  }
  for (const name of Object.keys(manifest.packs)) if (!PACKS[name]) delete manifest.packs[name];
  for (const [id, s] of Object.entries(manifest.sounds)) if (!PACKS[s[0]]?.sounds[id]) delete manifest.sounds[id];
  for (const f of readdirSync(OUT)) if (f.endsWith('.mp3') && !PACKS[f.slice(0, -4)]) unlinkSync(join(OUT, f));
  const ordered = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  const rows = (o) => Object.entries(ordered(o)).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  writeFileSync(MANIFEST, `{"rate": ${PACK_RATE}, "packs": {\n${rows(manifest.packs)}\n}, "sounds": {\n${rows(manifest.sounds)}\n}}\n`);
  const size = readdirSync(OUT).reduce((n, f) => n + statSync(join(OUT, f)).size, 0);
  const held = Object.values(manifest.packs).reduce((n, p) => n + p[1] * p[2], 0);
  console.log(`${Object.keys(manifest.sounds).length} sounds in ${Object.keys(manifest.packs).length} packs: ${(size / 1024).toFixed(0)} KB to fetch, ${((held * PACK_RATE * 4) / 1e6).toFixed(1)} MB decoded if all are held`);
}

/** Everything in `jobs`, from the cache where the code it came from has not changed. */
async function renderAll(jobs, fresh) {
  // A sound is stale when anything it could be made of has changed: the shared tools, or its own file.
  const text = (f) => readFileSync(join(HERE, f), 'utf8');
  const shared = ['synth.mjs', 'parts.mjs', 'players.mjs', 'takes.mjs'].map(text).join('') + crisp;
  const own = new Map();
  const sourceOf = (name) => {
    if (!own.has(name)) own.set(name, sha(shared + PACKS[name].from.map((f) => text(`sounds/${f}.mjs`)).join('')));
    return own.get(name);
  };
  const done = new Map();
  const todo = [];
  for (const j of jobs) {
    j.key = join(CACHE, 'raw', `${j.id}.${j.v}.${PUSH[j.id] ?? 0}.${sourceOf(find(j.id)[0])}`);
    if (!fresh && existsSync(j.key)) {
      const b = readFileSync(j.key);
      const head = JSON.parse(b.subarray(4, 4 + b.readUInt32LE(0)).toString());
      const data = new Float32Array(b.buffer.slice(b.byteOffset + 4 + b.readUInt32LE(0)));
      const n = data.length / head.channels;
      done.set(`${j.id}/${j.v}`, { ch: Array.from({ length: head.channels }, (_, c) => data.slice(c * n, (c + 1) * n)), loud: head.loud, round: head.round });
    } else todo.push(j);
  }
  if (!todo.length) return done;
  const workers = Array.from({ length: Math.min(todo.length, Math.max(1, availableParallelism() - 1)) }, () => new Worker(new URL(import.meta.url)));
  const started = Date.now();
  await new Promise((resolve) => {
    let next = 0;
    let back = 0;
    for (const w of workers) {
      const more = () => next < todo.length && w.postMessage({ id: todo[next].id, v: todo[next++].v });
      w.on('message', (m) => {
        const j = todo.find((t) => t.id === m.id && t.v === m.v);
        if (m.error) console.log(`${m.id}/${m.v}: ${m.error}`);
        else {
          done.set(`${m.id}/${m.v}`, m);
          let head = Buffer.from(JSON.stringify({ channels: m.ch.length, loud: m.loud, round: m.round }));
          head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, ' ')]);
          const size = Buffer.alloc(4);
          size.writeUInt32LE(head.length);
          writeFileSync(j.key, Buffer.concat([size, head, ...m.ch.map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength))]));
        }
        if (++back === todo.length) resolve();
        else more();
      });
      more();
    }
  });
  for (const w of workers) await w.terminate();
  console.log(`${todo.length} rendered in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  return done;
}

function pack(name, done, manifest) {
  const { sounds, channels, quality } = PACKS[name];
  const places = [];
  let at = FIRST;
  for (const [id, recipe] of Object.entries(sounds))
    for (let v = 0; v < takesOf(recipe); v++) {
      const s = done.get(`${id}/${v}`);
      if (!s) throw new Error(`${name}: ${id}/${v} is missing`);
      places.push({ id, v, at, s, recipe });
      at = Math.ceil((at + secondsOf(s.ch[0]) + GAP) * PACK_RATE) / PACK_RATE;
    }
  const total = Math.ceil((at + 0.1) * RATE);
  const mixdown = Array.from({ length: channels }, () => new Float32Array(total));
  for (const m of mixdown) for (let i = 0; i < 48; i++) m[Math.round(CLICK_AT * RATE) + i] = 0.9 * Math.sin((Math.PI * i) / 48) * (i < 24 ? 1 : -1);
  for (const p of places) {
    const o = Math.round(p.at * RATE);
    for (let c = 0; c < channels; c++) mixdown[c].set(p.s.ch[Math.min(c, p.s.ch.length - 1)], o);
  }
  const raw = join(CACHE, `${name}.f32`);
  const inter = new Float32Array(total * channels);
  for (let i = 0; i < total; i++) for (let c = 0; c < channels; c++) inter[i * channels + c] = mixdown[c][i];
  writeFileSync(raw, Buffer.from(inter.buffer));
  const mp3 = join(OUT, `${name}.mp3`);
  ffmpeg(['-f', 'f32le', '-ar', String(RATE), '-ac', String(channels), '-i', raw, '-af', `aresample=${PACK_RATE}:resampler=soxr:precision=28`, '-c:a', 'libmp3lame', '-q:a', String(quality), '-joint_stereo', '1', '-map_metadata', '-1', '-id3v2_version', '0', mp3]);

  // As the game will hear it.
  const back = decode(mp3, PACK_RATE);
  const click = findClick(back);
  const base = click - Math.round((CLICK_AT + 24 / RATE) * PACK_RATE);
  if (Math.abs(base) > 2400) throw new Error(`${name}: the click is not where it can be (${base})`);
  let worst = Infinity;
  let worstId = '';
  for (const p of places) {
    const from = Math.round(p.at * PACK_RATE);
    const n = Math.floor(secondsOf(p.s.ch[0]) * PACK_RATE);
    // For a loop the turn is in the middle of what was rendered; the surroundings only keep the codec honest.
    const loop = p.recipe.loop ? p.recipe.loop(p.v) : null;
    const { roots, keep } = p.recipe;
    const entry = (manifest.sounds[p.id] ??= roots ? [name, [], 1, roots] : [name, [], keep ? 1 : 0]);
    // Where a held note goes round, in samples from its start.
    if (p.s.round) (entry[4] ??= []).push(p.s.round.map((t) => Math.round(t * PACK_RATE)));
    entry[1].push([from + (loop ? Math.round(loop[0] * PACK_RATE) : 0), loop ? Math.round((loop[1] - loop[0]) * PACK_RATE) : n, Number(p.s.loud.toFixed(1))]);
    const snr = fidelity(p.s.ch, back, base + from, n);
    if (snr < worst) (worst = snr), (worstId = `${p.id}/${p.v}`);
  }
  const file = readFileSync(mp3);
  manifest.packs[name] = [sha(file, 8), Number((total / RATE).toFixed(2)), channels, Math.round((CLICK_AT + 24 / RATE) * PACK_RATE)];
  console.log(`${name}: ${places.length} takes, ${(total / RATE).toFixed(1)} s, ${(file.length / 1024).toFixed(0)} KB, starts ${base >= 0 ? '+' : ''}${base} samples; least faithful ${worstId} (${worst.toFixed(1)} dB)`);
}

/**
 * What the game will take away again: browsers read between the samples of a 32 kHz buffer in
 * straight lines, which loses 1.8 dB at 8 kHz and 4.2 dB at 12 kHz. Given back here, up to 13 kHz.
 */
function crisp(x) {
  const m = 24;
  const n = 512;
  const want = (f) => {
    const u = (Math.PI * Math.min(f, 13000)) / PACK_RATE;
    return (u / Math.sin(u)) ** 2;
  };
  // Straight from the wish by a sum of cosines, then a window.
  const taps = Float64Array.from({ length: 2 * m + 1 }, (_, i) => {
    const k = i - m;
    let s = 0;
    for (let j = 0; j < n; j++) s += want(((j + 0.5) / n) * (RATE / 2)) * Math.cos((Math.PI * k * (j + 0.5)) / n);
    return (s / n) * (0.5 + 0.5 * Math.cos((Math.PI * k) / (m + 1)));
  });
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let k = -m; k <= m; k++) s += (x[i + k] ?? 0) * taps[k + m];
    y[i] = s;
  }
  return y;
}

/** The middle of the click: where it crosses zero between its two halves. Looked for only where nothing else can be. */
export function findClick(x) {
  let top = 0;
  let k = 0;
  for (let i = 0; i < Math.min(x.length, 6000); i++) if (x[i] > top) (top = x[i]), (k = i);
  while (x[k] > 0) k++;
  return k;
}

/** Signal against error under 6 kHz (dB), at the best of a few offsets. */
function fidelity(ch, back, from, n) {
  const mono = ch.length > 1 ? ch[0].map((v, i) => (v + ch[1][i]) / 2) : ch[0];
  const step = RATE / PACK_RATE;
  const near = (o) => {
    let s = 1e-9;
    let e = 1e-9;
    let lp = 0;
    let lq = 0;
    for (let i = 0; i < n; i++) {
      const t = i * step;
      const j = Math.floor(t);
      const a = mono[j] + ((mono[j + 1] ?? 0) - mono[j]) * (t - j);
      lp += (a - lp) * 0.6;
      lq += ((back[from + o + i] ?? 0) - lq) * 0.6;
      s += lp * lp;
      e += (lp - lq) ** 2;
    }
    return 10 * Math.log10(s / e);
  };
  return Math.max(near(0), near(-1), near(1));
}

function describe({ id, v }, s) {
  if (!s) return;
  const x = s.ch[0];
  // Where the weight is: octaves from 63 Hz to 8 kHz, in dB below the strongest.
  const bands = [63, 125, 250, 500, 1000, 2000, 4000, 8000].map((f) => {
    const y = filter(filter(x, 'band', f, 1.2), 'band', f, 1.2);
    let e = 1e-9;
    for (let i = 0; i < y.length; i++) e += y[i] * y[i];
    return 10 * Math.log10(e);
  });
  const top = Math.max(...bands);
  let k = 0;
  while (k < x.length && Math.abs(x[k]) < 0.45) k++;
  console.log(`${`${id}/${v}`.padEnd(20)} ${secondsOf(x).toFixed(2).padStart(5)} s  ${s.ch.length} ch  loud ${s.loud.toFixed(1).padStart(6)}  peak at ${((k / RATE) * 1000).toFixed(0).padStart(4)} ms  ${bands.map((v) => (v - top).toFixed(0).padStart(4)).join('')}`);
}

/** Pictures of what was rendered, one under the other. */
function contactSheet(path, jobs, done) {
  const list = jobs.map((j) => done.get(`${j.id}/${j.v}`)).filter(Boolean);
  picture(path, list.map((s) => s.ch[0]), RATE, { strip: Math.max(80, Math.min(200, Math.floor(1500 / list.length))) });
  console.log(`${path}: ${jobs.map((j) => `${j.id}/${j.v}`).join(', ')}`);
}
