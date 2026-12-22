/**
 * Records the script.
 *
 *   node tools/voice/record.mjs                       whatever is missing or has changed
 *   node tools/voice/record.mjs --only hat,arms.cat   only these scenes, lines or speakers
 *   node tools/voice/record.mjs --retake cow.no       another take of a line (the next seed)
 *   node tools/voice/record.mjs --dry                 what would be recorded, and how many characters
 *   node tools/voice/record.mjs --all                 run every take through its chain again (free)
 *
 * It reads `src/story/script.ts`, asks the text-to-speech service for each line in its character's
 * voice (`cast.mjs`; exceptions in `takes.json`), runs the character's chain, and writes
 * `public/voice/<line>.mp3` and `src/audio/voiceManifest.json`. Raw takes are kept in
 * `tools/voice/cache` (not tracked), so changing a chain costs nothing and changing a line costs that
 * line. `tools/voice/recorded.json` remembers what each file was made from; the tests compare it with
 * the script, so a line that has been rewritten but not re-recorded fails them.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CAST } from './cast.mjs';
import { spent, take, takeKey, takePaths, sha } from './lib/api.mjs';
import { loudness, RATE } from './lib/dsp.mjs';
import { decode } from './lib/measure.mjs';
import { ENVELOPE_RATE, packEnvelope, packWords, produce, VERSION, writeJson } from './lib/produce.mjs';
import { saveTakes, scriptHash, specFor, takes } from './lib/takes.mjs';

if (!isMainThread) {
  // A worker runs chains: they are ffmpeg's work and arithmetic, and there are hundreds.
  parentPort.on('message', (job) => {
    try {
      if (job.measure) parentPort.postMessage({ id: job.id, raw: loudness(decode(job.mp3, RATE)) });
      else {
        const alignment = JSON.parse(readFileSync(job.json, 'utf8')).alignment;
        const r = produce(job.mp3, alignment, CAST[job.speaker], job.usual, job.out, job.options);
        parentPort.postMessage({ id: job.id, ...r, envelope: packEnvelope(r.envelope), words: packWords(r.words) });
      }
    } catch (e) {
      parentPort.postMessage({ id: job.id, error: String(e.stack ?? e) });
    }
  });
} else {
  await main();
}

async function main() {
  const { closeTs, loadTs, ROOT } = await import('./lib/ts.mjs');
  const { SCRIPT } = await loadTs('src/story/script.ts');
  await closeTs();

  const OUT = join(ROOT, 'public/voice');
  const MANIFEST = join(ROOT, 'src/audio/voiceManifest.json');
  const RECORDED = fileURLToPath(new URL('./recorded.json', import.meta.url));
  mkdirSync(OUT, { recursive: true });

  const args = process.argv.slice(2);
  const value = (name) => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? '').split(',') : null);
  const retake = value('--retake') ?? [];
  const only = value('--only') ?? (retake.length ? retake : null);
  const wanted = (l) => !only || only.some((o) => l.id === o || l.id.startsWith(`${o}.`) || l.speaker === o);

  for (const id of retake) {
    const line = SCRIPT.find((l) => l.id === id);
    if (!line) throw new Error(`the script has no line ${id}`);
    takes[id] = { ...takes[id], seed: specFor(line).seed + 1 };
  }
  if (retake.length && !args.includes('--dry')) saveTakes();

  const lines = SCRIPT.filter(wanted);
  const missing = lines.filter((l) => !existsSync(takePaths(specFor(l)).mp3));
  const characters = missing.reduce((n, l) => n + [...specFor(l).text].length, 0);
  console.log(`${lines.length} lines, ${missing.length} to record (${characters} characters)`);
  if (args.includes('--dry')) {
    for (const l of missing) console.log(`  ${l.id}: ${specFor(l).text}`);
    return;
  }

  const failed = [];
  await Promise.all(lines.map((l) => take(specFor(l), l.id).catch((e) => failed.push(`${l.id}: ${e.message}`))));
  if (failed.length) console.log(failed.join('\n'));

  // Chains, on every core but one.
  const workers = Array.from({ length: Math.max(1, availableParallelism() - 1) }, () => new Worker(new URL(import.meta.url)));
  const run = (jobs) =>
    new Promise((resolve) => {
      const results = new Map();
      if (!jobs.length) return resolve(results);
      let next = 0;
      for (const w of workers) {
        w.removeAllListeners('message');
        w.on('message', (r) => {
          results.set(r.id, r);
          if (r.error) console.log(`${r.id}: ${r.error}`);
          if (results.size === jobs.length) return resolve(results);
          if (next < jobs.length) w.postMessage(jobs[next++]);
        });
        if (next < jobs.length) w.postMessage(jobs[next++]);
      }
    });

  const recorded = existsSync(RECORDED) ? JSON.parse(readFileSync(RECORDED, 'utf8')) : {};
  const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { rate: ENVELOPE_RATE, lines: {} };

  // The character's usual loudness, over all their takes at hand: what a whisper is a whisper beside.
  const speakers = new Set(lines.map((l) => l.speaker));
  const cast = SCRIPT.filter((l) => speakers.has(l.speaker) && existsSync(takePaths(specFor(l)).mp3));
  const raw = await run(cast.map((l) => ({ id: l.id, measure: true, mp3: takePaths(specFor(l)).mp3 })));
  const usual = {};
  for (const s of speakers) {
    const all = cast.filter((l) => l.speaker === s).map((l) => raw.get(l.id).raw).sort((a, b) => a - b);
    usual[s] = all[all.length >> 1];
  }

  const jobs = [];
  const recipe = {};
  for (const l of lines) {
    const spec = specFor(l);
    const { mp3, json } = takePaths(spec);
    if (!existsSync(mp3)) continue;
    const options = { longest: takes[l.id]?.longest, whisper: takes[l.id]?.whisper };
    recipe[l.id] = sha([VERSION, takeKey(spec), CAST[l.speaker], options, Math.round(usual[l.speaker])], 12);
    const out = join(OUT, `${l.id}.mp3`);
    // The file itself is asked too: a run that was interrupted, or two at once, can leave another take there.
    const same = recorded[l.id]?.made === recipe[l.id] && manifest.lines[l.id]?.[1] === recorded[l.id].file && existsSync(out) && sha(readFileSync(out), 8) === recorded[l.id].file;
    if (!args.includes('--all') && same) {
      recorded[l.id].script = scriptHash(l);
      continue;
    }
    jobs.push({ id: l.id, speaker: l.speaker, mp3, json, usual: usual[l.speaker], out, options });
  }
  const made = await run(jobs);
  for (const w of workers) await w.terminate();
  for (const l of lines) {
    const r = made.get(l.id);
    if (!r || r.error) continue;
    manifest.lines[l.id] = [Number(r.seconds.toFixed(2)), r.hash, r.envelope, r.words];
    recorded[l.id] = { script: scriptHash(l), made: recipe[l.id], file: r.hash };
  }

  // Lines the script no longer has leave with their files.
  const ids = new Set(SCRIPT.map((l) => l.id));
  for (const table of [manifest.lines, recorded]) for (const id of Object.keys(table)) if (!ids.has(id)) delete table[id];
  for (const f of readdirSync(OUT)) if (f.endsWith('.mp3') && !ids.has(f.slice(0, -4))) unlinkSync(join(OUT, f));
  const ordered = (t) => Object.fromEntries(SCRIPT.filter((l) => t[l.id]).map((l) => [l.id, t[l.id]]));
  writeJson(MANIFEST, { rate: ENVELOPE_RATE, lines: ordered(manifest.lines) });
  writeJson(RECORDED, ordered(recorded));

  const files = readdirSync(OUT).filter((f) => f.endsWith('.mp3'));
  const size = files.reduce((n, f) => n + statSync(join(OUT, f)).size, 0);
  const seconds = Object.values(manifest.lines).reduce((n, l) => n + l[0], 0);
  const s = spent();
  console.log(
    `${made.size} produced; ${files.length} files, ${(size / 1e6).toFixed(2)} MB, ${Math.round(seconds)} s; manifest ${(statSync(MANIFEST).size / 1024).toFixed(0)} KB. ` +
      `${s.requests} requests so far: ${s.sent} characters sent, ${s.billed} billed.`,
  );
}
