#!/usr/bin/env node
/**
 * CPU cost of the movement simulation in Node (DESIGN §16: at most 1.5 ms of simulation per frame;
 * §15.6: anchor search at most 0.5 ms per hand per update, player collision at most 0.3 ms a step).
 *
 *   node tools/bots/bench.mjs [--seconds 60] [--bot masher|skilled|thumb]
 *
 * Times every simulation step and every aim-assist update while a bot plays on the stand-in world,
 * and reports per step, per 60 fps frame (two steps), and per aim update. The thumb is on the stick and its
 * button, in the real city: its aim swings the best anchors in the head before it offers one (src/sim/reach.ts).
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

/** Round the real city's streets, the button down for a second and up for a third of one. */
class Thumb {
  act(sim) {
    const { up, time } = sim.player;
    // Slowly round: one circle in two minutes.
    const a = time * 0.052;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    const u = x * up.x + z * up.z;
    sim.setStick({ x: x - up.x * u, y: -up.y * u, z: z - up.z * u }, 1);
    const down = time % 1.33 < 1;
    if (down !== this.down) sim.pushAction({ kind: down ? 'press' : 'release', time: sim.inputClockNow() });
    this.down = down;
  }
}

/** The city the game is played in, without a screen. */
async function realCity() {
  const { module: bot } = await runnerImport(resolve(root, 'src/modes/bot/index.ts'));
  const { module: planet } = await runnerImport(resolve(root, 'src/world/planet/config.ts'));
  return bot.buildHeadlessCity(planet.DEFAULT_PLANET_SEED);
}

for (const kind of args.bot ? [args.bot] : ['masher', 'skilled', 'thumb']) {
  const thumb = kind === 'thumb';
  const sim = thumb
    ? new simMod.Simulation((await realCity()).query, { spawn: bots.chartSpawn(-60, 0) })
    : new simMod.Simulation(world.query, { spawn: bots.chartSpawn(bots.CITY_LOOP_START[0], bots.CITY_LOOP_START[1]) });
  if (thumb) sim.setControls('stick');
  const bot = thumb ? new Thumb() : kind === 'masher' ? new bots.MasherBot({ seed: 1 }) : new bots.SkilledBot({ course: bots.courseFromChart('loop', bots.CITY_LOOP) });
  // Time the aim assist separately by wrapping its update.
  const aimTimes = [];
  const aim = thumb ? sim.reach : sim.aim;
  const update = aim.update.bind(aim);
  aim.update = (...a) => {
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
