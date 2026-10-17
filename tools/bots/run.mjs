#!/usr/bin/env node
/**
 * Bot playtests, headless (DESIGN §6, PLAN §4 D): runs the masher and the skilled bot on the
 * stand-in world and prints their metrics against the targets.
 *
 *   node tools/bots/run.mjs [--seconds 180] [--assist standard|relaxed|pro|all] [--seeds 1,2,3]
 *                           [--course loop|lap] [--bot masher|skilled|both] [--json]
 *
 * Targets (DESIGN §6): the masher averages at least 15 m/s and spends less than 30% of its time on
 * the ground; the skilled bot is at least 1.8× as fast as the masher.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs(process.argv.slice(2));
const seconds = Number(args.seconds ?? 180);
const assists = args.assist === 'all' ? ['relaxed', 'standard', 'pro'] : [args.assist ?? 'standard'];
const seeds = String(args.seeds ?? '1,2,3').split(',').map(Number);
const which = args.bot ?? 'both';

const { module: bots } = await runnerImport(resolve(root, 'src/sim/bots.ts'));
const { module: placeholder } = await runnerImport(resolve(root, 'src/world/placeholder.ts'));
const world = placeholder.buildPlaceholderWorld(1);
const course = bots.courseFromChart(args.course === 'lap' ? 'avenue lap' : 'city loop', args.course === 'lap' ? bots.AVENUE_LAP : bots.CITY_LOOP);
const start = course.points[0];
const spawn = bots.chartSpawn(args.course === 'lap' ? bots.AVENUE_LAP[0][0] : bots.CITY_LOOP_START[0], 0);
void start;

const rows = [];
for (const assist of assists) {
  const masher = [];
  const skilled = [];
  for (const seed of seeds) {
    const t0 = performance.now();
    const inBounds = bots.standInCityBounds;
    if (which !== 'skilled') masher.push({ ...bots.runBot(world.query, new bots.MasherBot({ seed }), { seconds, assist, spawn, inBounds }), wallMs: performance.now() - t0 });
    const t1 = performance.now();
    if (which !== 'masher') skilled.push({ ...bots.runBot(world.query, new bots.SkilledBot({ course, seed }), { seconds, assist, spawn, inBounds }), wallMs: performance.now() - t1 });
  }
  rows.push({ assist, masher, skilled });
}

if (args.json) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  for (const { assist, masher, skilled } of rows) {
    console.log(`\n=== ${assist}: ${seconds}s per run, seeds ${seeds.join(',')}, course ${course.name} (${course.length.toFixed(0)} m)`);
    const line = (m) =>
      `${m.bot.padEnd(8)} mean ${m.meanSpeed.toFixed(1).padStart(5)} m/s  max ${m.maxSpeed.toFixed(0).padStart(3)}  ground ${(m.groundedFraction * 100).toFixed(1).padStart(5)}%  ` +
      `stumbles ${String(m.stumbles).padStart(3)}  dist ${(m.distance / 1000).toFixed(2)} km  laps ${m.laps.toFixed(2)}  course ${m.courseSpeed.toFixed(1)} m/s  ` +
      `rel ${m.releases} boost ${m.boosted} perfect ${m.perfects} zip ${m.zips} sling ${m.slingshots} wall ${m.wallruns} fizz ${m.fizzles} out ${m.respawns} flow ${m.meanFlow.toFixed(0)}  (${(m.wallMs / 1000).toFixed(1)} s)`;
    for (const m of masher) console.log(line(m));
    for (const m of skilled) console.log(line(m));
    const mean = (a, f) => a.reduce((s, m) => s + f(m), 0) / Math.max(1, a.length);
    if (masher.length) {
      const ms = mean(masher, (m) => m.meanSpeed);
      const mg = mean(masher, (m) => m.groundedFraction);
      console.log(`masher mean ${ms.toFixed(1)} m/s (target ≥ 15: ${ms >= 15 ? 'ok' : 'MISS'}), grounded ${(mg * 100).toFixed(1)}% (target < 30%: ${mg < 0.3 ? 'ok' : 'MISS'})`);
      if (skilled.length) {
        const ss = mean(skilled, (m) => m.meanSpeed);
        console.log(`skilled mean ${ss.toFixed(1)} m/s = ${(ss / ms).toFixed(2)}× masher (target ≥ 1.8: ${ss / ms >= 1.8 ? 'ok' : 'MISS'})`);
      }
    }
  }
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
