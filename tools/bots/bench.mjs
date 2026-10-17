#!/usr/bin/env node
/**
 * CPU cost of the movement simulation in Node (DESIGN §16: at most 1.5 ms of simulation per frame;
 * §15.6: anchor search at most 0.5 ms per hand per update, player collision at most 0.3 ms a step).
 *
 *   node tools/bots/bench.mjs [--seconds 60] [--bot masher|skilled]
 *
 * Times every simulation step and every aim-assist update while a bot plays on the stand-in world,
 * and reports per step, per 60 fps frame (two steps), and per aim update.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]?.startsWith('--') ? true : all[i + 1] ?? true] : null)).filter(Boolean));
const seconds = Number(args.seconds ?? 60);

const { module: bots } = await runnerImport(resolve(root, 'src/sim/bots.ts'));
const { module: simMod } = await runnerImport(resolve(root, 'src/sim/simulation.ts'));
const { module: placeholder } = await runnerImport(resolve(root, 'src/world/placeholder.ts'));
const world = placeholder.buildPlaceholderWorld(1);

function stats(a) {
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, mean: s.reduce((x, y) => x + y, 0) / s.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: s[s.length - 1] };
}
const fmt = (o) => `mean ${o.mean.toFixed(3)}  p50 ${o.p50.toFixed(3)}  p95 ${o.p95.toFixed(3)}  p99 ${o.p99.toFixed(3)}  max ${o.max.toFixed(3)} ms  (n=${o.n})`;

for (const kind of args.bot ? [args.bot] : ['masher', 'skilled']) {
  const sim = new simMod.Simulation(world.query, { spawn: bots.chartSpawn(bots.CITY_LOOP_START[0], bots.CITY_LOOP_START[1]) });
  const bot = kind === 'masher' ? new bots.MasherBot({ seed: 1 }) : new bots.SkilledBot({ course: bots.courseFromChart('loop', bots.CITY_LOOP) });
  // Time the aim assist separately by wrapping its update.
  const aimTimes = [];
  const update = sim.aim.update.bind(sim.aim);
  sim.aim.update = (...a) => {
    const t0 = performance.now();
    update(...a);
    aimTimes.push(performance.now() - t0);
  };
  // Warm up the JIT, then measure.
  for (let i = 0; i < 1200; i++) {
    bot.act(sim);
    sim.step();
    sim.clearEvents();
  }
  aimTimes.length = 0;
  const steps = [];
  const frames = [];
  let frame = 0;
  const n = Math.round(seconds / simMod.SIM_DT);
  for (let i = 0; i < n; i++) {
    bot.act(sim);
    const t0 = performance.now();
    sim.step();
    const dt = performance.now() - t0;
    sim.clearEvents();
    steps.push(dt);
    frame += dt;
    if (i % 2 === 1) {
      frames.push(frame);
      frame = 0;
    }
  }
  const aimByStep = stats(aimTimes);
  console.log(`\n${kind}: ${seconds} s of simulation (${n} steps at ${simMod.SIM_HZ} Hz)`);
  console.log(`  per step          ${fmt(stats(steps))}`);
  console.log(`  per 60 fps frame  ${fmt(stats(frames))}   budget 1.5 ms`);
  console.log(`  per aim update    ${fmt(aimByStep)}   budget 0.5 ms per hand`);
}
