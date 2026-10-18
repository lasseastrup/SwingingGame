#!/usr/bin/env node
/**
 * Bot playtests on the real city (PLAN M3 and §6, DESIGN §6): workstream D's masher and skilled
 * bots, headless in Node, in the world the game builds — the planet's ground, terrain and
 * countryside trees, the city's trees and buildings — through the same world query
 * (src/app/worldSync.ts, src/app/worldQuery.ts).
 *
 *   node tools/scripts/realbots.mjs [--seconds 120] [--assist standard|relaxed|pro|all]
 *                                   [--seeds 1,2,3] [--world 5150] [--course loop|lap]
 *                                   [--bot masher|skilled|both] [--tune key=value,...] [--json]
 *
 * `loop` is D's course on the stand-in world (the same chart points: downtown and the park
 * district), `lap` the central avenue round the planet. Both start on the ground at D's start.
 * A bot that leaves the belt for 3 s is put back at the start (counted as `out`).
 *
 * Targets (DESIGN §6): the masher averages at least 15 m/s and spends less than 30% of its time on
 * the ground; the skilled bot is at least 1.8× as fast. D's numbers on the stand-in world
 * (Standard, 180 s, seeds 1–3): masher 18.5 m/s and 5.9% grounded; skilled 1.10× the masher.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs(process.argv.slice(2));
const seconds = Number(args.seconds ?? 120);
const assists = args.assist === 'all' ? ['relaxed', 'standard', 'pro'] : [args.assist ?? 'standard'];
const seeds = String(args.seeds ?? '1,2,3').split(',').map(Number);
const worldSeed = Number(args.world ?? 5150);
const which = args.bot ?? 'both';
const courseName = args.course ?? 'loop';
/** `--tune key=value,key=value`: tuning on top of every assist profile (for sweeps). */
const tune = Object.fromEntries(
  String(args.tune ?? '')
    .split(',')
    .filter(Boolean)
    .map((kv) => {
      const [k, v] = kv.split('=');
      return [k, v === 'true' ? true : v === 'false' ? false : isNaN(Number(v)) ? v : Number(v)];
    }),
);

const { module: bots } = await runnerImport(resolve(root, 'src/sim/bots.ts'));
const { module: chart } = await runnerImport(resolve(root, 'src/world/chart.ts'));
const { module: worldSync } = await runnerImport(resolve(root, 'src/app/worldSync.ts'));

const t0 = performance.now();
const world = worldSync.buildWorldSync(worldSeed);
const buildMs = performance.now() - t0;

const COURSES = {
  loop: { points: bots.CITY_LOOP, start: bots.CITY_LOOP_START },
  lap: { points: bots.AVENUE_LAP, start: [bots.AVENUE_LAP[0][0], 0] },
};
const def = COURSES[courseName];
if (!def) throw new Error(`unknown course ${courseName}`);
const course = bots.courseFromChart(courseName, def.points);
const spawn = bots.chartSpawn(def.start[0], def.start[1]);
const tmp = { x: 0, y: 0, z: 0 };
// The belt is the city: off it (into the countryside) is out of bounds.
const inBounds = (p) => Math.abs(chart.localToChart(p.x, p.y, p.z, tmp).z) < 318;

const rows = [];
for (const assist of assists) {
  const masher = [];
  const skilled = [];
  for (const seed of seeds) {
    const a = performance.now();
    if (which !== 'skilled') masher.push({ ...bots.runBot(world.query, new bots.MasherBot({ seed }), { seconds, assist, spawn, inBounds, tune }), wallMs: performance.now() - a });
    const b = performance.now();
    if (which !== 'masher') skilled.push({ ...bots.runBot(world.query, new bots.SkilledBot({ course, seed }), { seconds, assist, spawn, inBounds, tune }), wallMs: performance.now() - b });
  }
  rows.push({ assist, masher, skilled });
}

const mean = (a, f) => a.reduce((s, m) => s + f(m), 0) / Math.max(1, a.length);
if (args.json) {
  console.log(JSON.stringify({ world: { seed: worldSeed, buildMs, timings: world.timings, counts: world.counts }, course: { name: courseName, length: course.length }, tune, rows }, null, 2));
} else {
  console.log(`world ${worldSeed}: built in ${(buildMs / 1000).toFixed(1)} s ${JSON.stringify(roundAll(world.timings))}, ${JSON.stringify(world.counts)}`);
  for (const { assist, masher, skilled } of rows) {
    console.log(`\n=== ${assist}: ${seconds}s per run, seeds ${seeds.join(',')}, course ${course.name} (${course.length.toFixed(0)} m)`);
    const line = (m) =>
      `${m.bot.padEnd(8)} mean ${m.meanSpeed.toFixed(1).padStart(5)} m/s  max ${m.maxSpeed.toFixed(0).padStart(3)}  ground ${(m.groundedFraction * 100).toFixed(1).padStart(5)}%  ` +
      `stumbles ${String(m.stumbles).padStart(3)}  dist ${(m.distance / 1000).toFixed(2)} km  laps ${m.laps.toFixed(2)}  course ${m.courseSpeed.toFixed(1)} m/s  ` +
      `rel ${m.releases} boost ${m.boosted} perfect ${m.perfects} zip ${m.zips} sling ${m.slingshots} wall ${m.wallruns} fizz ${m.fizzles} out ${m.respawns} flow ${m.meanFlow.toFixed(0)}  (${(m.wallMs / 1000).toFixed(1)} s)`;
    for (const m of masher) console.log(line(m));
    for (const m of skilled) console.log(line(m));
    if (masher.length) {
      const ms = mean(masher, (m) => m.meanSpeed);
      const mg = mean(masher, (m) => m.groundedFraction);
      console.log(`masher mean ${ms.toFixed(1)} m/s (target ≥ 15: ${ms >= 15 ? 'ok' : 'MISS'}), grounded ${(mg * 100).toFixed(1)}% (target < 30%: ${mg < 0.3 ? 'ok' : 'MISS'})`);
      if (skilled.length) {
        const ss = mean(skilled, (m) => m.meanSpeed);
        const sc = mean(skilled, (m) => m.courseSpeed);
        console.log(`skilled mean ${ss.toFixed(1)} m/s = ${(ss / ms).toFixed(2)}× masher (target ≥ 1.8: ${ss / ms >= 1.8 ? 'ok' : 'MISS'}); along the course ${sc.toFixed(1)} m/s`);
      }
    }
  }
}

function roundAll(o) {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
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
