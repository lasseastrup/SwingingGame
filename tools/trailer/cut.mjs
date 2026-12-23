#!/usr/bin/env node
/**
 * The cutting room: out of the takes (`tools/trailer/take.mjs`), the music and the words, by the edit
 * (`tools/trailer/edit.mjs`), a film.
 *
 *   node tools/trailer/cut.mjs --takes film/trailer --music trailer.wav [options]
 *
 *   --out film/trailer.mp4     the film (beside it, in <takes>/sound, what it was mixed from)
 *   --size 1920x1080           the picture's size, if not the takes' own
 *   --crf 16 --preset slow     how carefully it is packed
 *   --button button.wav        the last note, by itself: it lands on the punchline
 *   --mute-music-from s        the music proper ends here (seconds of the film)
 *   --only picture|sound       half the work; the other half is taken from the last time
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { CUT, LENGTH, SOUND, WORDS } from './edit.mjs';
import { END, FPS, SECTIONS, at } from './grid.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args[process.argv[i].slice(2)] = process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[++i];
if (!args.takes || !args.music) {
  console.error('usage: node tools/trailer/cut.mjs --takes <dir> --music <wav> [--out film.mp4] [--button wav] [--only picture|sound]');
  process.exit(2);
}
const takes = resolve(String(args.takes));
const out = resolve(String(args.out ?? 'film/trailer.mp4'));
const sound = join(takes, 'sound');
mkdirSync(sound, { recursive: true });
mkdirSync(dirname(out), { recursive: true });

const run = (what, argv) => {
  const r = spawnSync(what, argv, { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) throw new Error(`${what} ${argv.slice(0, 3).join(' ')} …: ${r.status ?? r.signal}`);
};

/** Every piece of film with its length; what is missing is said in one go. */
const pieces = CUT.map((c, i) => ({ ...c, from: c.from ?? 0, frames: (CUT[i + 1]?.at ?? LENGTH) - c.at }));
const wrong = [];
for (const p of pieces) {
  const file = join(takes, `${p.shot}.mkv`);
  if (!existsSync(file)) wrong.push(`${p.shot}: not filmed`);
  else {
    const { seconds, fps } = JSON.parse(readFileSync(join(takes, `${p.shot}.json`), 'utf8'));
    const has = Math.round(seconds * fps);
    if (fps !== FPS) wrong.push(`${p.shot}: filmed at ${fps} a second`);
    if (p.frames <= 0 || p.from + p.frames > has) wrong.push(`${p.shot}: ${has} frames, and ${p.from + p.frames} are wanted`);
  }
}
if (wrong.length) {
  console.error(wrong.join('\n'));
  process.exit(1);
}

const picture = join(takes, 'picture.mkv');
if (args.only !== 'sound') {
  const size = args.size ? `,scale=${String(args.size).replace('x', ':')}:flags=lanczos` : '';
  const graph = pieces.map((p, i) => `[${i}:v]trim=start_frame=${p.from}:end_frame=${p.from + p.frames},setpts=PTS-STARTPTS${size},setsar=1[v${i}]`);
  graph.push(`${pieces.map((_, i) => `[v${i}]`).join('')}concat=n=${pieces.length}:v=1:a=0,format=yuv420p[v]`);
  run('ffmpeg', ['-y', '-v', 'error', ...pieces.flatMap((p) => ['-i', join(takes, `${p.shot}.mkv`)]), '-filter_complex', graph.join(';'), '-map', '[v]', '-r', String(FPS),
    '-c:v', 'libx264', '-profile:v', 'high', '-preset', String(args.preset ?? 'slow'), '-crf', String(args.crf ?? 16), '-tune', 'animation', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', picture]);
  console.log(`picture: ${pieces.length} pieces, ${(LENGTH / FPS).toFixed(2)} s`);
}

const mix = join(sound, 'mix.wav');
if (args.only !== 'picture') {
  // What happens in each shot, out of the game's own sound engine.
  run('node', ['tools/audio/bounce.mjs', ...pieces.map((p) => join(takes, `${p.shot}.json`)), '--out', sound, '--stem', 'effects']);
  const file = (f) => relative(sound, resolve(f));
  const tracks = [{ file: file(String(args.music)), as: 'music', ...(args['mute-music-from'] ? { to: Number(args['mute-music-from']), fade: [0, 0.05] } : {}) }];
  if (args.button) tracks.push({ file: file(String(args.button)), as: 'music', at: END.beige / FPS });
  for (const p of pieces) {
    const one = join(sound, `${p.shot}.effects.wav`);
    const wav = existsSync(one) ? one : join(sound, `${p.shot}.wav`);
    tracks.push({ file: file(wav), as: 'effects', at: p.at / FPS, from: p.from / FPS, to: (p.from + p.frames) / FPS, gain: SOUND[p.shot] ?? SOUND.usual, fade: [0, 0.04] });
  }
  for (const w of WORDS) tracks.push({ file: file(`public/voice/${w.line}.mp3`), as: 'voice', at: w.at / FPS, from: w.from ?? 0, ...(w.to ? { to: w.to } : {}), gain: w.gain ?? 0 });
  const sheet = {
    seconds: LENGTH / FPS,
    tracks,
    duck: { music: 9, effects: 6, over: 7 },
    silence: [[at(SECTIONS.silence) / FPS, (at(SECTIONS.silence) + 24) / FPS]],
    marks: Object.fromEntries(Object.entries(SECTIONS).filter(([, bar]) => at(bar) < LENGTH).map(([name, bar]) => [name, at(bar) / FPS])),
  };
  writeFileSync(join(sound, 'sheet.json'), JSON.stringify(sheet, null, 1));
  run('node', ['tools/audio/mixdown.mjs', join(sound, 'sheet.json'), mix]);
}

if (!existsSync(picture) || !existsSync(mix)) {
  // One half was asked for and the other has never been made: there is no film yet.
  console.log(`${existsSync(picture) ? picture : mix}: the other half is still missing`);
  process.exit(0);
}
run('ffmpeg', ['-y', '-v', 'error', '-i', picture, '-i', mix, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-shortest', out]);
console.log(out);
