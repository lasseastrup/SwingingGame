#!/usr/bin/env node
/**
 * The sound of a film, out of the game's own audio engine, on the sample:
 *
 *   node tools/audio/bounce.mjs <log.json> <out.wav> [options]
 *   node tools/audio/bounce.mjs <log.json> <log.json> … --out <dir> [options]     → <dir>/<log's name>.wav
 *
 * The log is what the game asked of its audio system while `tools/film.mjs` filmed it (written by
 * `src/app/soundLog.ts`; what may be in it is said in `src/audio/tape.ts`).
 *
 *   --stems             the mix, and beside it its four parts: out.music.wav, out.voice.wav, …
 *   --stem effects,voice   only these, not the mix. One alone goes to <out.wav> itself.
 *                       `effects` is what happens; `world` is what is always there: wind, street, the
 *                       crowd's murmur, engine and tyres
 *   --no-master         the mix without the game's compressor and limiter
 *   --lead s            the score has been playing for so long when the film begins
 *   --from s --to s     only this much of the film
 *   --gain music=-3,voice=1   balance the parts (dB)
 *
 * Parts are as long as the mix, at the level they go into the master with: they add up to the mix of
 * `--no-master`, sample for sample. Everything is stereo, 32 bit floating point, at the log's rate, so
 * nothing clips. When the parts have been mixed again, with other music for instance,
 *
 *   node tools/audio/bounce.mjs --master <mix.wav> <out.wav>
 *
 * sends the result through the game's master.
 *
 * Without a log:
 *
 *   --scene chase [--seconds 20] <out.wav>             a scene's music (and street), nobody driving
 *   --cue armPop,giantFive:0.8 [--every 3] <out.wav>   cues of the story, one after the other
 *   --say title.cow,moon.bumper <out.wav>              lines
 *
 *   node tools/audio/bounce.mjs --check     bounces short made-up logs and measures where things land
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { withPage } from './lib/page.mjs';

const PARTS = ['music', 'voice', 'effects', 'world'];
const CHUNK_CALLS = 4000;
const CHUNK_BYTES = 6 << 20;
const manifest = JSON.parse(readFileSync(new URL('../../src/audio/voiceManifest.json', import.meta.url), 'utf8'));
const args = parse(process.argv.slice(2));

try {
  if (args.check) await check();
  else if (args.master) await throughMaster();
  else await main();
} catch (e) {
  console.error(`bounce: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
}

async function main() {
  const made = makeTape();
  const logs = args._.filter((a) => a.endsWith('.json'));
  const outs = args._.filter((a) => !a.endsWith('.json'));
  const jobs = made
    ? [{ tape: made, out: outs[0] }]
    : logs.map((log, i) => ({ tape: readTape(log), out: args.out ? join(String(args.out), `${basename(log, '.json')}.wav`) : logs.length === 1 ? outs[0] : outs[i] }));
  if (!jobs.length || jobs.some((j) => !j.out)) throw new Error('usage: node tools/audio/bounce.mjs <log.json> <out.wav> [--stems | --stem music,voice,effects,world] [--no-master] [--lead s] [--from s] [--to s]\n       node tools/audio/bounce.mjs <log.json> … --out <dir> [the same]');
  const whole = args['no-master'] ? 'sum' : 'mix';
  const some = args.stem ? String(args.stem).split(',') : [];
  const which = args.stems ? [whole, ...PARTS] : some.length ? some : [whole];
  await withKit(async (render) => {
    for (const { tape, out } of jobs) {
      const t0 = Date.now();
      const { report, wavs } = await render(tape, options(), which);
      mkdirSync(dirname(resolve(out)), { recursive: true });
      for (const [name, bytes] of Object.entries(wavs)) {
        const path = resolve(name === whole || which.length === 1 ? out : out.replace(/(\.wav)?$/i, `.${name}.wav`));
        writeFileSync(path, bytes);
        const f = report.files[name];
        console.log(`${(name === 'sum' ? 'no master' : name).padEnd(9)} ${f.lufs.toFixed(1).padStart(6)} LUFS  peak ${f.peak.toFixed(1).padStart(5)} dBTP  ${path}`);
      }
      for (const n of report.notes) console.log(`note: ${n}`);
      console.log(`${report.seconds.toFixed(3)} s at ${report.rate} Hz in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    }
  });
}

function options() {
  const o = {};
  for (const k of ['from', 'to', 'lead']) if (args[k] !== undefined) o[k] = Number(args[k]);
  if (args.gain) o.gain = Object.fromEntries(String(args.gain).split(',').map((g) => [g.split('=')[0], Number(g.split('=')[1])]));
  return o;
}

function readTape(path) {
  const tape = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(tape.calls)) throw new Error(`${path} has no "calls"`);
  for (let i = 1; i < tape.calls.length; i++) if (tape.calls[i][0] < tape.calls[i - 1][0]) throw new Error(`${path}: call ${i} (${tape.calls[i][1]}) is earlier than the one before it`);
  tape.rate ??= 48000;
  tape.seconds ??= (tape.calls.at(-1)?.[0] ?? 0) + 2;
  return tape;
}

/** A log for whoever wants to hear one thing. */
function makeTape() {
  const list = (v) => String(v).split(',').filter(Boolean);
  if (args.scene) return { rate: 48000, seconds: Number(args.seconds ?? 20), calls: [[0, 'setScene', [String(args.scene)]]] };
  if (args.cue) {
    const every = Number(args.every ?? 3);
    const cues = list(args.cue);
    return {
      rate: 48000,
      seconds: 0.5 + cues.length * every,
      calls: cues.map((c, i) => {
        const [cue, strength] = c.split(':');
        return [0.5 + i * every, 'onEvent', [{ type: 'cue', cue, ...(strength ? { strength: Number(strength) } : {}) }]];
      }),
    };
  }
  if (args.say) {
    const calls = [];
    let t = 0.2;
    for (const id of list(args.say)) {
      if (!manifest.lines[id]) throw new Error(`no recording of “${id}”`);
      calls.push([t, 'voice.play', [id], calls.length]);
      t += manifest.lines[id][0] + 0.4;
    }
    return { rate: 48000, seconds: t + 0.5, calls };
  }
  return null;
}

/** Open the browser once and hand `use` a function that renders one tape after another in it. */
async function withKit(use) {
  const problems = [];
  let seconds = 0;
  return withPage(
    (page) =>
      use(async (tape, o, which) => {
        problems.length = 0;
        seconds = o.to ?? tape.seconds;
        // A long film's log goes over in pieces.
        await page.evaluate((t) => void (window.tape = t), { ...tape, calls: [] });
        for (let i = 0; i < tape.calls.length; i += CHUNK_CALLS) await page.evaluate((c) => void window.tape.calls.push(...c), tape.calls.slice(i, i + CHUNK_CALLS));
        const report = await page.evaluate(async ([opt, names]) => (await import('/src/audio/bounce.ts')).bounceFiles(window.tape, opt, names), [o, which]);
        const wavs = await fetchFiles(page, report);
        report.notes.push(...new Set(problems));
        return { report, wavs };
      }),
    (type, text) => {
      if (/^bounce \d/.test(text)) process.stderr.write(`  ${text.slice(7)} of ${Math.round(seconds)} s\n`);
      else if (type === 'error' || type === 'warning') problems.push(text);
    },
  );
}

async function fetchFiles(page, report) {
  const wavs = {};
  for (const [name, f] of Object.entries(report.files)) {
    const chunks = [];
    for (let i = 0; i < f.chunks; i++) chunks.push(await page.evaluate(async ([n, k]) => (await import('/src/audio/bounce.ts')).chunkOf(n, k), [name, i]));
    wavs[name] = Buffer.from(chunks.join(''), 'base64');
  }
  return wavs;
}

/** Stereo float samples (interleaved) through the game's master, as a WAV. */
async function masterOf(pcm, rate) {
  return withPage(async (page) => {
    await page.evaluate(() => void (window.pcm = []));
    for (let i = 0; i < pcm.length; i += CHUNK_BYTES) await page.evaluate((b) => void window.pcm.push(b), pcm.subarray(i, i + CHUNK_BYTES).toString('base64'));
    const report = await page.evaluate(async (r) => {
      const parts = window.pcm.map((b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
      const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) bytes.set(p, o), (o += p.length);
      const x = new Float32Array(bytes.buffer);
      const sides = [0, 1].map((c) => Float32Array.from({ length: x.length / 2 }, (_, i) => x[2 * i + c]));
      return (await import('/src/audio/bounce.ts')).masterFile(sides, r);
    }, rate);
    return { report, wav: (await fetchFiles(page, report)).mix };
  });
}

async function throughMaster() {
  const [out] = args._;
  if (!out) throw new Error('usage: node tools/audio/bounce.mjs --master <mix.wav> <out.wav>');
  const rate = 48000;
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', resolve(String(args.master)), '-f', 'f32le', '-ac', '2', '-ar', String(rate), '-'], { maxBuffer: 1 << 30 });
  const { report, wav } = await masterOf(pcm, rate);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), wav);
  console.log(`${report.files.mix.lufs.toFixed(1)} LUFS  peak ${report.files.mix.peak.toFixed(1)} dBTP  ${report.seconds.toFixed(3)} s  ${resolve(out)}`);
}

function parse(argv) {
  const o = { _: [] };
  const flags = new Set(['stems', 'no-master', 'check']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) o._.push(a);
    else if (flags.has(a.slice(2))) o[a.slice(2)] = true;
    else o[a.slice(2)] = argv[++i];
  }
  return o;
}

// ---------------------------------------------------------------------------------------------
// The check

/** Channels of a floating point WAV this tool wrote. */
function readWav(bytes) {
  const data = new Float32Array(bytes.buffer.slice(bytes.byteOffset + 44, bytes.byteOffset + bytes.length));
  const n = data.length / 2;
  return { x: [0, 1].map((c) => Float32Array.from({ length: n }, (_, i) => data[2 * i + c])), n, rate: bytes.readUInt32LE(24) };
}

/** When somebody or something breaks a silence (s): the first sample within `down` dB of the loudest one between `from` and `to`. */
function voiced({ x, rate }, from, to, down = 30) {
  const a = Math.round(from * rate);
  const b = Math.min(x[0].length, Math.round(to * rate));
  let top = 0;
  for (const c of x) for (let i = a; i < b; i++) top = Math.max(top, Math.abs(c[i]));
  for (let i = a; i < b; i++) if (x.some((c) => Math.abs(c[i]) >= top * 10 ** (-down / 20))) return i / rate;
  return NaN;
}

/**
 * When something hits (s) between `from` and `to`, whatever else is still ringing: the first sample that
 * stands out by `over` times from the 20 ms before it, within `down` dB of the loudest there is.
 */
function onset({ x, rate }, from, to, down = 26, over = 2.5) {
  const a = Math.round(from * rate);
  const b = Math.min(x[0].length, Math.round(to * rate));
  const back = Math.round(0.02 * rate);
  const level = (i) => Math.max(...x.map((c) => Math.abs(c[i])));
  let top = 0;
  for (let i = a; i < b; i++) top = Math.max(top, level(i));
  const floor = top * 10 ** (-down / 20);
  for (let i = a; i < b; i++) {
    const v = level(i);
    if (v < floor) continue;
    let before = 0;
    for (let k = Math.max(0, i - back); k < i - 4; k++) before = Math.max(before, level(k));
    if (v > before * over) return i / rate;
  }
  return NaN;
}

/** How alike `a` from `ta` and `b` from `tb` are over `seconds` (1: the same), and at which lag (s) most. */
function alike(a, ta, b, tb, seconds, most = 0.02) {
  const { rate } = a;
  const n = Math.round(seconds * rate);
  const reach = Math.round(most * rate);
  const at = (w, t, i) => w.x[0][Math.round(t * rate) + i] + w.x[1][Math.round(t * rate) + i];
  let best = 0;
  let found = 0;
  for (let k = -reach; k <= reach; k++) {
    let ab = 0;
    let aa = 1e-12;
    let bb = 1e-12;
    for (let i = reach; i < n - reach; i += 3) {
      const p = at(a, ta, i);
      const q = at(b, tb, i + k);
      ab += p * q;
      aa += p * p;
      bb += q * q;
    }
    const r = ab / Math.sqrt(aa * bb);
    if (r > best) (best = r), (found = k);
  }
  return { match: best, lag: found / rate };
}

async function check() {
  const word = (id) => parseInt(manifest.lines[id][3].split(' ')[0], 36) / 100;
  const at = { x: 0, y: 700, z: 0 };
  const settings = { controls: 'touch', musicVolume: 0.8, sfxVolume: 0.9, voiceVolume: 1 };
  const loadout = { horn: 'moo', engine: 'mouth', stickers: [] };
  const state = { speed: 0, altitude: 0, flow: 0, flowLevel: 0, swinging: false, falling: false, diving: false, wallProximity: 0, daylight: -1, surroundings: 'street', grounded: true, throttle: 0, drift: 0, driftLevel: 0, boost: 0 };
  // Off the frame and off the render's blocks on purpose, and written the way the game's recorder writes.
  // The needle first: a scene change into silence.
  const SLAP = 1.0;
  const LINE = 2.0;
  const AGAIN = 6.5;
  const SCENE = 5.0;
  const events = [
    [0, 'applySettings', [settings]],
    [0, 'applyLoadout', [loadout]],
    [0, 'setScene', ['play']],
    [0.2, 'onEvent', [{ type: 'cue', cue: 'recordScratch' }]],
    [0.2, 'setScene', ['dialogue']],
    [0.4, 'voice.preload', [['title.car', 'title.cow']]],
    [SLAP, 'onEvent', [{ type: 'slap', hand: 'left', position: at, hit: 'vehicle' }]],
    [1.6013, 'onEvent', [{ type: 'slap', hand: 'right', position: at, hit: 'wall' }]],
    [LINE, 'voice.play', ['title.car', { channel: 'announcer' }], 7],
    [3.5, 'voice.play', ['title.cow', { channel: 'world' }], 8],
    [3.5, 'voice.place', [{ handle: 8 }, -0.5, 6]],
    [3.9, 'voice.stop', [{ handle: 8 }]],
    [SCENE, 'setScene', ['advert']],
    [AGAIN, 'voice.play', ['title.car', { channel: 'world' }], 9],
  ];
  // Filmed at 30 frames a second: every frame's `update` comes after whatever happened in it.
  const film = (list, seconds) => {
    const calls = [...list];
    for (let f = 0; f < 30 * seconds; f++) calls.push([+(f / 30).toFixed(4), 'update', [1 / 30, state]]);
    return { rate: 48000, seconds, fps: 30, calls: calls.sort((a, b) => a[0] - b[0]) };
  };
  const tape = film(events, 8);

  const failures = [];
  const say = (ok, what) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) failures.push(what);
  };
  const near = (what, is, should, within = 0.005) => say(Math.abs(is - should) <= within, `${what}: heard at ${is.toFixed(4)} s, wanted at ${should.toFixed(4)} s (${((is - should) * 1000).toFixed(1)} ms)`);
  const same = (what, r, match = 0.98) => say(r.match >= match && Math.abs(r.lag) < 0.001, `${what} (${(r.match * 100).toFixed(1)}% alike, ${(r.lag * 1000).toFixed(1)} ms apart)`);
  const dB = (v) => (20 * Math.log10(v + 1e-12)).toFixed(0);
  const t0 = Date.now();
  await withKit(async (render) => {
    const { report, wavs } = await render(tape, {}, ['mix', 'sum', ...PARTS]);
    const wav = Object.fromEntries(Object.entries(wavs).map(([k, v]) => [k, readWav(v)]));
    near('a slap on a van', onset(wav.effects, SLAP - 0.2, SLAP + 0.3), SLAP);
    near('a slap on a wall', onset(wav.effects, 1.5, 1.9), 1.6013);
    same('the mix is as punctual as its parts', alike(wav.sum, SLAP - 0.1, wav.mix, SLAP - 0.1, 1), 0.9);
    // Where a word begins is anybody's guess to a hundredth of a second. That it begins together on every
    // channel is not: the Announcer's compressor holds him back, and that has been made up for.
    near('the first word of a title', voiced(wav.voice, LINE - 0.2, LINE + 0.4), LINE + word('title.car'), 0.012);
    say(Math.abs(alike(wav.voice, LINE, wav.voice, AGAIN, 0.8).lag) < 0.001, 'the same line is as punctual without a compressor');
    near('the first word of a line in the street', voiced(wav.voice, 3.45, 3.85), 3.5 + word('title.cow'), 0.012);
    near('the first note of the film', voiced(wav.music, 0, 0.18, 34), 0, 0.012);
    near('the advert’s first note', onset(wav.music, SCENE - 0.4, SCENE + 0.5), SCENE, 0.012);
    const lengths = new Set(Object.values(wav).map((w) => w.n));
    say(lengths.size === 1 && lengths.has(8 * 48000), `all files are ${[...lengths].join('/')} samples long`);
    let worst = 0;
    let loud = 0;
    let quiet = 0;
    for (let c = 0; c < 2; c++)
      for (let i = 0; i < wav.sum.n; i++) {
        worst = Math.max(worst, Math.abs(PARTS.reduce((s, p) => s + wav[p].x[c][i], 0) - wav.sum.x[c][i]));
        if (i > 3.5 * 48000 && i < 3.9 * 48000) loud = Math.max(loud, Math.abs(wav.voice.x[c][i]));
        if (i > 4.3 * 48000 && i < 4.9 * 48000) quiet = Math.max(quiet, Math.abs(wav.voice.x[c][i]));
      }
    say(worst < 1e-6, `the parts add up to the mix without its master: ${dB(worst)} dBFS apart at worst`);
    say(quiet < loud / 50, `a line that was stopped is over: what the street gives back is ${dB(quiet / loud)} dB below it`);
    for (const n of report.notes) say(false, n);

    const cut = readWav((await render(tape, { from: 1.5, to: 3.25 }, ['mix'])).wavs.mix);
    let off = 0;
    for (let i = 0; i < cut.n; i++) off = Math.max(off, Math.abs(cut.x[0][i] - wav.mix.x[0][i + 1.5 * 48000]));
    say(cut.n === 1.75 * 48000 && off < 1e-4, `--from 1.5 --to 3.25 is the same sound (${dB(off)} dBFS apart)`);

    // The same film from its fourth second on, with what came before it at times below zero.
    const late = (await render({ ...tape, seconds: 4.5, calls: tape.calls.map(([t, ...rest]) => [+(t - 3.5667).toFixed(4), ...rest]) }, { lead: 4 }, ['voice', 'music'])).wavs;
    same('a film that begins in the middle of a word', alike(wav.voice, 3.5667, readWav(late.voice), 0, 0.33));
    same('… and of a piece', alike(wav.music, 5.1667, readWav(late.music), 1.6, 2.5));

    // A scene that was on when the film began: from its first note, or with the band already in it.
    const song = film([[0, 'setScene', ['errand']]], 6);
    const top = readWav((await render(song, {}, ['music'])).wavs.music);
    const lead = readWav((await render(song, { lead: 2 }, ['music'])).wavs.music);
    near('a scene from its first note', voiced(top, 0, 0.3), 0);
    same('--lead 2 has the band two seconds further', alike(top, 2, lead, 0, 3.5), 0.9);
    console.log(`the master holds back ${report.latency} samples (cut off)`);

    const again = readWav(
      (
        await masterOf(
          Buffer.from(Float32Array.from({ length: wav.sum.n * 2 }, (_, i) => wav.sum.x[i % 2][i >> 1]).buffer),
          48000,
        )
      ).wav,
    );
    let gap = 0;
    for (let c = 0; c < 2; c++) for (let i = 1.5 * 48000; i < again.n; i++) gap = Math.max(gap, Math.abs(again.x[c][i] - wav.mix.x[c][i]));
    say(again.n === wav.mix.n && gap < 0.02, `--master makes the mix of the parts again (${dB(gap)} dBFS apart)`);
  });
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (failures.length) throw new Error(`${failures.length} check(s) failed`);
}
