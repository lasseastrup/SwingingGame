#!/usr/bin/env node
/**
 * Plays challenge courses headless with the planner bot on the real city and prints what happened.
 *
 *   node tools/modes/play.mjs [--seed 1] [--course rings-avenue,lap|all] [--seconds 240] [--log]
 *
 * Each run also counts the Free Swing sparks the hero passes on the way (a Free Swing mode watching
 * the same steps), as a check that sparks hang where swinging takes you.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs(process.argv.slice(2));
const seed = Number(args.seed ?? 1);
const imp = async (p) => (await runnerImport(resolve(root, p))).module;
const bot = await imp('src/modes/bot/index.ts');
const modes = await imp('src/modes/index.ts');
const content = await imp('src/world/content/index.ts');

const city = bot.buildHeadlessCity(seed);
const c = content.generateContent({ seed, layout: city.layout, query: city.query });
if (c.warnings.length) console.log('warnings:', c.warnings.join('; '));
const ids = !args.course || args.course === 'all' ? modes.CHALLENGES.map((d) => d.id) : String(args.course).split(',');
for (const id of ids) {
  const d = modes.challengeById(id);
  const course = c.courses[id];
  if (!d || !course) {
    console.log(`${id}: no such course`);
    continue;
  }
  const planner = new bot.PlannerBot({ goal: bot.goalFor(course), log: args.log ? (l) => console.log('  ' + l) : undefined });
  const free = new modes.FreeSwingMode(c.sparks, c.freeSpawn);
  const collected = [];
  const r = bot.runCourse(city.query, d, course, planner, {
    seconds: Number(args.seconds ?? 240),
    onStep: (sim) => {
      collected.length = 0;
      free.update(1 / 120, sim.snapshot, sim.events, collected);
    },
  });
  console.log(
    `${id.padEnd(16)} ${r.finished ? `finished ${r.time.toFixed(2)} s ${r.medal ?? 'no medal'}` : `NOT finished (progress ${r.progress})`}  ` +
      `length ${course.length.toFixed(0)} m  sim ${r.simSeconds.toFixed(1)} s  wall ${(r.wallMs / 1000).toFixed(1)} s  ` +
      `decisions ${planner.decisions}  rel ${r.counts.releases} perfect ${r.counts.perfects} zip ${r.counts.zips} sling ${r.counts.slingshots} stumble ${r.counts.stumbles} miss ${r.counts.misses}  sparks ${free.collectedCount}`,
  );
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
