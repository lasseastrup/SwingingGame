/**
 * Checks every finished recording: `node tools/voice/check.mjs`. Fails when a file is missing, silent,
 * clipped, off level, out of step with its manifest entry, or takes an implausible time for its words.
 * Raw takes in the cache are also searched for sounds no word accounts for (the service sometimes
 * reads a stage direction aloud): listen to those, and retake them with `record.mjs --retake <line>`.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { closeTs, loadTs, ROOT } from './lib/ts.mjs';
import { suspicions } from './lib/align.mjs';
import { takePaths } from './lib/api.mjs';
import { loudness, RATE } from './lib/dsp.mjs';
import { db, decode, levels, spoken, syllables } from './lib/measure.mjs';
import { specFor } from './lib/takes.mjs';

const { SCRIPT } = await loadTs('src/story/script.ts');
await closeTs();
const manifest = JSON.parse(readFileSync(join(ROOT, 'src/audio/voiceManifest.json'), 'utf8'));

const wrong = [];
const odd = [];
let bytes = 0;
let seconds = 0;
const all = [];
for (const line of SCRIPT) {
  const file = join(ROOT, 'public/voice', `${line.id}.mp3`);
  const entry = manifest.lines[line.id];
  if (!entry || !existsSync(file)) {
    wrong.push(`${line.id}: not recorded`);
    continue;
  }
  const [length] = entry;
  const x = decode(file, RATE);
  bytes += statSync(file).size;
  seconds += length;
  const said = x.subarray(0, Math.min(x.length, Math.ceil(length * RATE)));
  const lufs = loudness(said);
  all.push(lufs);
  const peak = db(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
  if (Math.abs(lufs + 16) > 2.6) wrong.push(`${line.id}: ${lufs.toFixed(1)} LUFS`);
  if (peak > -0.3) wrong.push(`${line.id}: peaks at ${peak.toFixed(1)} dBFS`);
  if (x.length / RATE < length - 0.05) wrong.push(`${line.id}: file ends before the manifest says (${(x.length / RATE).toFixed(2)} < ${length})`);
  const lv = levels(x, RATE);
  const end = lv.at(-1);
  if (end > -45) wrong.push(`${line.id}: stops dead at ${end.toFixed(0)} dB`);
  let first = 0;
  while (first < lv.length && lv[first] < -42) first++;
  if (first > 15) wrong.push(`${line.id}: ${first * 10} ms before anything is heard`);
  const n = syllables(spoken(line.read ?? line.text));
  if (length > 1.4 + 0.95 * n || length < 0.09 * n) wrong.push(`${line.id}: ${length} s for ${n} syllables`);
  const raw = takePaths(specFor(line));
  if (existsSync(raw.mp3)) {
    const notes = suspicions(decode(raw.mp3), JSON.parse(readFileSync(raw.json, 'utf8')).alignment, spoken(specFor(line).text));
    const real = notes.filter((t) => /of sound|takes/.test(t) && Number(/([\d.]+) s/.exec(t)[1]) > 0.7);
    if (real.length) odd.push(`${line.id}: ${real.join('; ')}`);
  }
}
all.sort((a, b) => a - b);
console.log(
  `${SCRIPT.length} lines, ${Math.round(seconds)} s, ${(bytes / 1e6).toFixed(2)} MB; loudness ${all[0]?.toFixed(1)} … ${all[all.length >> 1]?.toFixed(1)} … ${all.at(-1)?.toFixed(1)} LUFS`,
);
if (odd.length) console.log(`worth a listen (${odd.length}):\n  ${odd.join('\n  ')}`);
// Nobody loads all of it: a scene's lines come when the scene is near.
if (bytes > 8e6) wrong.push(`the cast weighs ${(bytes / 1e6).toFixed(2)} MB; the budget is 8`);
if (wrong.length) {
  console.error(`wrong (${wrong.length}):\n  ${wrong.join('\n  ')}`);
  process.exitCode = 1;
}
