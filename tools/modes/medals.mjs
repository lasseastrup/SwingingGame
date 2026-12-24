#!/usr/bin/env node
/**
 * Medal times from the bots (DESIGN §6, §11): every challenge played headless on the real city of the
 * default planet by the planner bot (src/modes/bot), once with the stick and once with two hands. What
 * the slower of the two needs is the reference a course's medals are made from (src/modes/challenges.ts):
 * nobody is asked to be faster than their controls. (The Summit's is the stick's alone: two hands cannot
 * climb a wall.)
 *
 * The flow trials count how well a swing is let go, and the planner cannot get that wrong: it tries it in
 * its head first. With the stick they are played by a thumb instead (src/modes/bot/thumb.ts), which does
 * what the game says and is as late as anybody.
 *
 *   node tools/modes/medals.mjs [--controls stick,hands] [--course id,id|all] [--write] [--tries 3]
 *                               [--seed 5150] [--assist standard] [--seconds 120] [--jobs 3]
 *
 * One ring missed costs the bot ten seconds, and which one it misses changes with every small change to
 * the movement. So it plays each course a few times (`--tries`), thinking ahead a little further or less
 * far each time, and the best run counts: a clean one.
 *
 * The seed defaults to the game's own (the default planet's, which is its layout's seed too). Every run
 * is a process of its own, `--jobs` of them at a time. `--write` stores the times in
 * src/modes/medals.json; what was not run, or not finished, keeps what it had.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs(process.argv.slice(2));
const imp = async (p) => (await runnerImport(resolve(root, p))).module;
const MARK = 'RUN ';
/** How far ahead the bot thinks (s), one try after the other; the first is its own. */
const HORIZONS = [3.2, 2.8, 3.7, 3];

if (args.one) await one(...String(args.one).split(':'));
else await all();

/** One course with one scheme, one try, in this process. */
async function one(id, controls, attempt = '0') {
  const planet = await imp('src/world/planet/config.ts');
  const seed = Number(args.seed ?? planet.DEFAULT_PLANET_SEED);
  const assist = args.assist ?? 'standard';
  const bot = await imp('src/modes/bot/index.ts');
  const modes = await imp('src/modes/index.ts');
  const content = await imp('src/world/content/index.ts');
  const city = bot.buildHeadlessCity(seed);
  const c = content.generateContent({ seed, layout: city.layout, query: city.leafy });
  const course = c.courses[id];
  const thumb = course.kind === 'flow' && controls === 'stick';
  const player = thumb ? new bot.ThumbBot(course, { seed: Number(attempt) + 1 }) : new bot.PlannerBot({ goal: bot.goalFor(course), scheme: controls, horizon: HORIZONS[Number(attempt)] });
  const run = bot.runCourse(city.query, modes.challengeById(id), course, player, { seconds: Number(args.seconds ?? 120), assist, controls });
  const total = course.kind === 'rings' ? course.rings.length : course.kind === 'lap' ? course.gates.length : 1;
  const { inputs, ...rest } = run;
  console.log(MARK + JSON.stringify({ ...rest, controls, kind: course.kind, length: Math.round(course.length), total }));
}

async function all() {
  const modes = await imp('src/modes/index.ts');
  const ids = !args.course || args.course === 'all' ? modes.CHALLENGES.map((d) => d.id) : String(args.course).split(',');
  const schemes = String(args.controls ?? 'stick,hands').split(',');
  const tries = Math.min(HORIZONS.length, Math.max(1, Number(args.tries ?? 3)));
  const queue = schemes.flatMap((s) => ids.flatMap((id) => Array.from({ length: tries }, (_, i) => `${id}:${s}:${i}`)));
  const passed = ['seed', 'assist', 'seconds'].flatMap((k) => (args[k] ? [`--${k}`, String(args[k])] : []));
  const runs = [];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const out = await child(['--one', job, ...passed]);
      const line = out.split('\n').find((l) => l.startsWith(MARK));
      if (!line) {
        console.log(`${job}: ${out.trim().split('\n').at(-1)}`);
        continue;
      }
      const r = JSON.parse(line.slice(MARK.length));
      runs.push(r);
      const how = r.finished ? `${r.time.toFixed(2)} s` : `not finished: ${r.progress} of ${r.total} in ${r.simSeconds.toFixed(0)} s`;
      console.log(`${r.id.padEnd(16)} ${r.controls.padEnd(6)} ${how.padEnd(30)} ${r.counts.zips} zips, ${r.counts.perfects} of ${r.counts.releases} perfect, ${r.counts.stumbles} stumbles (${(r.wallMs / 1000).toFixed(0)} s)`);
    }
  };
  await Promise.all(Array.from({ length: Number(args.jobs ?? Math.max(1, availableParallelism() - 1)) }, worker));

  const file = resolve(root, 'src/modes/medals.json');
  const json = JSON.parse(readFileSync(file, 'utf8'));
  const best = new Map();
  for (const r of runs) {
    const key = `${r.id}:${r.controls}`;
    if (r.finished && !(best.get(key)?.time <= r.time)) best.set(key, r);
  }
  for (const r of best.values()) (json.courses[r.id] ??= {})[r.controls] = +r.time.toFixed(2);
  console.log('\n| Challenge | Stick (s) | Two hands (s) | Gold / silver / bronze (s) |\n| --- | --- | --- | --- |');
  for (const id of ids) {
    const c = json.courses[id] ?? {};
    const m = modes.medalTimesFrom(id === 'summit' ? (c.stick ?? 0) : Math.max(c.stick ?? 0, c.hands ?? 0));
    console.log(`| ${id} | ${c.stick ?? '—'} | ${c.hands ?? '—'} | ${m.gold} / ${m.silver} / ${m.bronze} |`);
  }
  if (!args.write) return;
  writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  console.log(`\nwrote ${file}`);
}

function child(argv) {
  return new Promise((done) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), ...argv], { cwd: root });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', () => done(out));
  });
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) o[a.slice(2)] = true;
    else {
      o[a.slice(2)] = next;
      i++;
    }
  }
  return o;
}
