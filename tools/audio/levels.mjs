#!/usr/bin/env node
/**
 * How loud everything is, as the player hears it: every scene's music with the driving that goes with
 * it, each way of speaking, the sounds that matter most. Bounced through the real audio system.
 *
 *   node tools/audio/levels.mjs                  everything (about two minutes)
 *   node tools/audio/levels.mjs scenes [names]   the scenes, or just these: advert,errand
 *   node tools/audio/levels.mjs voices | sounds
 *   … --seconds 30 --wav dir                     longer; and keep what was rendered
 *
 * `mix` is what comes out of the game, `music` and `world` what of it goes into the master's
 * compressors (which take a decibel or two off a full mix). Loudness is LUFS; for single sounds it is
 * the loudest 400 ms.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withKit } from './lib/bounce.mjs';

const args = process.argv.slice(2);
const option = (name, or) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : or);
const words = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const what = words[0] ?? 'all';
const only = words[1]?.split(',') ?? null;
const seconds = Number(option('seconds', 26));
const keep = option('wav', null);

const still = { speed: 0, altitude: 0, flow: 0, flowLevel: 0, swinging: false, falling: false, diving: false, wallProximity: 0, daylight: 0.6, surroundings: 'street', grounded: true, throttle: 0, drift: 0, driftLevel: 0, boost: 0 };
const driving = { ...still, speed: 20, throttle: 0.8, flow: 25, flowLevel: 1 };
const swinging = { ...still, speed: 30, altitude: 40, swinging: true, grounded: false, flow: 60, flowLevel: 2 };

/** What the scene should come to at the output with nobody speaking (LUFS), and what the car does meanwhile. */
const SCENES = {
  menu: [-20, still],
  play: [-16.5, swinging],
  challenge: [-16, { ...swinging, speed: 40, flow: 90, flowLevel: 3 }],
  results: [-18.5, still],
  garage: [-20, still],
  advert: [-18, still],
  dialogue: [-26, still],
  errand: [-17.5, driving],
  chase: [-16.5, { ...driving, speed: 32, flow: 60, flowLevel: 2 }],
  sneak: [-20, { ...still, speed: 4, throttle: 0.3 }],
  boss: [-16.5, swinging],
  float: [-19, { ...still, grounded: false, altitude: 90, speed: 8 }],
  moon: [-21, { ...still, grounded: false, altitude: 300, surroundings: 'sky' }],
  sad: [-23, { ...driving, speed: 9, throttle: 0.4, flow: 0, flowLevel: 0 }],
  finale: [-15.5, still],
  credits: [-15.5, driving],
};

const VOICES = [
  ['announcer', 'advert.set'],
  ['announcer', 'title.cow'],
  ['radio', 'pizzaRadio.leaning'],
  ['world', 'pizza.you'],
  ['off', 'advert.hand1'],
];

/** The single sounds: what the game says when they happen. */
const at = { x: 0, y: 700, z: 0 };
const SOUNDS = {
  'high five, perfect': [{ type: 'highFive', hand: 'right', quality: 1, chain: 3, position: at }],
  'high five, good': [{ type: 'highFive', hand: 'right', quality: 0.5, chain: 1, position: at }],
  'slap on a van': [{ type: 'slap', hand: 'left', position: at, hit: 'vehicle' }],
  'arm pop': [{ type: 'cue', cue: 'armPop' }],
  'giant five (a hand)': [{ type: 'cue', cue: 'giantFive', strength: 0.8 }],
  'giant five (the Moon)': [{ type: 'cue', cue: 'giantFive' }],
  'title slams': [{ type: 'cue', cue: 'titleSlam', strength: 1 }],
  'set crash': [{ type: 'cue', cue: 'setCrash' }],
  'record scratch': [{ type: 'cue', cue: 'recordScratch' }],
  'crowd cheer': [{ type: 'cue', cue: 'crowdCheer' }],
};

const tapeOf = (scene, state, long, more = []) => {
  const calls = [[0, 'setScene', [scene]], ...more];
  for (let f = 0; f < 30 * long; f++) calls.push([+(f / 30).toFixed(4), 'update', [1 / 30, state]]);
  return { rate: 48000, seconds: long, calls: calls.sort((a, b) => a[0] - b[0]) };
};
const num = (v) => (Number.isFinite(v) ? v.toFixed(1) : '−∞').padStart(6);
const save = (name, wavs) => {
  if (!keep) return;
  mkdirSync(keep, { recursive: true });
  for (const [part, bytes] of Object.entries(wavs)) writeFileSync(join(keep, `${name.replace(/[^\w]+/g, '-')}.${part}.wav`), bytes);
};

/** The loudest 400 ms (LUFS) and the highest peak (dBFS) of a rendered WAV, from `from` seconds on. */
function hit(bytes, from = 0) {
  const x = new Float32Array(bytes.buffer.slice(bytes.byteOffset + 44, bytes.byteOffset + bytes.length));
  const n = x.length / 2;
  const power = new Float64Array(n + 1);
  let peak = 0;
  for (let c = 0; c < 2; c++) {
    let [a1, a2, b1, b2, c1, c2, d1, d2] = Array(8).fill(0);
    for (let i = 0; i < n; i++) {
      const v = x[2 * i + c];
      if (i / 48000 >= from) peak = Math.max(peak, Math.abs(v));
      // The weighting of BS.1770 at 48 kHz.
      const y = 1.53512485958697 * v - 2.69169618940638 * a1 + 1.19839281085285 * a2 + 1.69065929318241 * b1 - 0.73248077421585 * b2;
      (a2 = a1), (a1 = v), (b2 = b1), (b1 = y);
      const z = y - 2 * c1 + c2 + 1.99004745483398 * d1 - 0.99007225036621 * d2;
      (c2 = c1), (c1 = y), (d2 = d1), (d1 = z);
      power[i + 1] += z * z;
    }
  }
  for (let i = 0; i < n; i++) power[i + 1] += power[i];
  const w = Math.round(0.4 * 48000);
  let top = 1e-12;
  for (let i = Math.round(from * 48000); i + w <= n; i += 480) top = Math.max(top, (power[i + w] - power[i]) / w);
  return { lufs: -0.691 + 10 * Math.log10(top), peak: 20 * Math.log10(peak + 1e-9) };
}

await withKit(async (render) => {
  if (what === 'all' || what === 'scenes') {
    console.log('scene       wanted     mix   music   world    peak');
    for (const [scene, [want, state]] of Object.entries(SCENES)) {
      if (only && !only.includes(scene)) continue;
      const { report, wavs } = await render(tapeOf(scene, state, seconds), {}, ['mix', 'music', 'world']);
      const f = report.files;
      const off = f.mix.lufs - want;
      console.log(`${scene.padEnd(10)} ${num(want)}  ${num(f.mix.lufs)}  ${num(f.music.lufs)}  ${num(f.world.lufs)}  ${num(f.mix.peak)}  ${Math.abs(off) > 1 ? `${off > 0 ? '+' : ''}${off.toFixed(1)}` : ''}${report.notes.length ? `  ${report.notes.join('; ')}` : ''}`);
      save(scene, wavs);
    }
  }
  if (what === 'all' || what === 'voices') {
    console.log('\nspeaking                       mix   voice   music under it');
    for (const [channel, id] of VOICES) {
      const place = channel === 'world' ? [[1, 'voice.place', [{ handle: 1 }, 0, 4]]] : [];
      const tape = tapeOf(channel === 'announcer' ? 'advert' : 'errand', channel === 'announcer' ? still : driving, 4.5, [[1, 'voice.play', [id, { channel }], 1], ...place]);
      const { report, wavs } = await render(tape, { from: 1, lead: 3 }, ['mix', 'voice', 'music']);
      console.log(`${channel.padEnd(10)} ${id.padEnd(16)} ${num(report.files.mix.lufs)}  ${num(report.files.voice.lufs)}  ${num(report.files.music.lufs)}`);
      save(`${channel}-${id}`, wavs);
    }
  }
  if (what === 'all' || what === 'sounds') {
    console.log('\nsound                   by itself            over the music\n                        loudest   peak      loudest   peak    music alone');
    const bare = hit((await render(tapeOf('play', swinging, 4), { lead: 4 }, ['mix'])).wavs.mix, 1);
    for (const [name, events] of Object.entries(SOUNDS)) {
      const calls = events.map((e) => [1, 'onEvent', [e]]);
      const alone = await render(tapeOf('play', still, 4, calls), {}, ['effects']);
      const over = await render(tapeOf('play', swinging, 4, calls), { lead: 4 }, ['mix']);
      const a = hit(alone.wavs.effects, 0.9);
      const o = hit(over.wavs.mix, 0.9);
      console.log(`${name.padEnd(22)} ${num(a.lufs)}  ${num(a.peak)}     ${num(o.lufs)}  ${num(o.peak)}    ${num(bare.lufs)}`);
      save(name, { ...alone.wavs, ...over.wavs });
    }
  }
}).catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
