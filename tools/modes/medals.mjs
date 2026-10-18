#!/usr/bin/env node
/**
 * Medal times from the bots (DESIGN §6, §11): every challenge played headless on the real city of the
 * default planet by
 *   - the planner bot (src/modes/bot), which sets the times: gold = its time rounded up to the
 *     second, silver = 1.25×, bronze = 1.6× (src/modes/challenges.ts);
 *   - D's skilled bot following the course's path (src/sim/bots.ts), for reference;
 *   - D's masher, for reference: how far nonsense input gets in the same time.
 *
 *   node tools/modes/medals.mjs [--seed 5150] [--assist standard] [--course id,id|all] [--write]
 *
 * The seed defaults to the game's own (the default planet's, which is its layout's seed too).
 *
 * `--write` stores the planner's times in src/modes/medals.json (and keeps the others' results there
 * as notes). A course the planner does not finish keeps an estimate from its length at 20 m/s,
 * marked `"estimate": true`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs(process.argv.slice(2));
const imp = async (p) => (await runnerImport(resolve(root, p))).module;
const planet = await imp('src/world/planet/config.ts');
const seed = Number(args.seed ?? planet.DEFAULT_PLANET_SEED);
const assist = args.assist ?? 'standard';
const bot = await imp('src/modes/bot/index.ts');
const modes = await imp('src/modes/index.ts');
const content = await imp('src/world/content/index.ts');
const sim = await imp('src/sim/bots.ts');

const t0 = performance.now();
const city = bot.buildHeadlessCity(seed);
const c = content.generateContent({ seed, layout: city.layout, query: city.query });
console.log(`city and content in ${((performance.now() - t0) / 1000).toFixed(1)} s${c.warnings.length ? '; warnings: ' + c.warnings.join('; ') : ''}`);
const ids = !args.course || args.course === 'all' ? modes.CHALLENGES.map((d) => d.id) : String(args.course).split(',');

/** D's Course (a closed loop of planet-local points) from a course's path. */
function dCourse(course) {
  const points = course.path;
  const cumulative = [0];
  let length = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    length += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (i + 1 < points.length) cumulative.push(length);
  }
  return { name: course.id, points, cumulative, length };
}

const rows = [];
for (const id of ids) {
  const d = modes.challengeById(id);
  const course = c.courses[id];
  if (!d || !course) {
    console.log(`${id}: no such course`);
    continue;
  }
  const planner = bot.runCourse(city.query, d, course, new bot.PlannerBot({ goal: bot.goalFor(course) }), { seconds: 400, assist });
  // The others get three times as long (two minutes at least): enough to see whether they get there.
  const limit = planner.finished ? Math.max(120, Math.min(400, planner.time * 3)) : 240;
  const skilled = bot.runCourse(city.query, d, course, new sim.SkilledBot({ course: dCourse(course), doubles: false }), { seconds: limit, assist });
  const masher = bot.runCourse(city.query, d, course, new sim.MasherBot({ seed: 1 }), { seconds: limit, assist });
  const total = course.kind === 'rings' ? course.rings.length : course.kind === 'lap' ? course.gates.length : 1;
  const row = { id, kind: course.kind, length: Math.round(course.length), total, planner, skilled, masher };
  rows.push(row);
  const fmt = (r) => (r.finished ? `${r.time.toFixed(2)} s` : `— (${r.progress}/${total} in ${r.simSeconds.toFixed(0)} s)`);
  console.log(`${id.padEnd(16)} ${String(row.length).padStart(5)} m  planner ${fmt(planner).padEnd(22)} skilled ${fmt(skilled).padEnd(24)} masher ${fmt(masher).padEnd(24)} (${(planner.wallMs / 1000).toFixed(0)} s wall)`);
}

console.log('\n| Challenge | Kind | Length (m) | Planner (s) | Gold / silver / bronze (s) | Skilled bot | Masher |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of rows) {
  const m = r.planner.finished ? modes.medalTimesFrom(r.planner.time) : null;
  const ref = (x) => (x.finished ? `${x.time.toFixed(1)} s` : `${x.progress}/${r.total} in ${x.simSeconds.toFixed(0)} s`);
  console.log(`| ${r.id} | ${r.kind} | ${r.length} | ${r.planner.finished ? r.planner.time.toFixed(2) : 'not finished'} | ${m ? `${m.gold} / ${m.silver} / ${m.bronze}` : 'estimate'} | ${ref(r.skilled)} | ${ref(r.masher)} |`);
}

if (args.write) {
  const file = resolve(root, 'src/modes/medals.json');
  const json = JSON.parse(readFileSync(file, 'utf8'));
  json.note =
    `Written by \`node tools/modes/medals.mjs --write\`: the planner bot's time per course on the city of seed ${seed} (${assist} assist). ` +
    'Medal times are gold = ceil(time), silver = ceil(1.25 × time), bronze = ceil(1.6 × time). ' +
    'Entries with "estimate": true were not finished by a bot and come from the course length at an assumed speed.';
  json.seed = seed;
  json.assist = assist;
  for (const r of rows) {
    const prev = json.courses[r.id] ?? {};
    json.courses[r.id] = r.planner.finished
      ? { seconds: +r.planner.time.toFixed(2), estimate: false }
      : { seconds: prev.estimate === false ? prev.seconds : Math.ceil(r.length / 20), estimate: true };
    // What the others did in their time: finished (and when), or how far they got.
    const ref = (x) => (x.finished ? `finished in ${x.time.toFixed(2)} s` : `${x.progress} of ${r.total} in ${x.simSeconds.toFixed(0)} s`);
    json.courses[r.id].reference = { lengthM: r.length, skilledBot: ref(r.skilled), masher: ref(r.masher) };
  }
  writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  console.log(`\nwrote ${file}`);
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
