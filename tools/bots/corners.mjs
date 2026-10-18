#!/usr/bin/env node
/**
 * How the swinging feels to steer, on the real city (the owner's playtest: going straight and
 * turning corners were a hassle, and swings yanked). Two tests, each played the way a player would:
 *
 * - **straight**: swing east along an avenue, alternating hands (a hold, a short gap, the other
 *   hand). Measures how far it gets, how far it strays from the avenue, time on the ground and
 *   stumbles.
 * - **corners**: the same swinging toward a junction; there, let go and hold the side of the turn
 *   until facing down the cross street, then swing on. Tried at junctions all round the city, both
 *   ways, from several press points before the junction. A forgiving movement turns from most.
 *
 * Both count the yanks: steps where the acceleration other than gravity jumps by more than
 * 40 m/s² from the step before (a pull that starts or stops at once), and kicks, where the velocity
 * changes by more than 2 m/s in one step besides gravity, while touching nothing. The events of
 * that step (or the mode) are their cause.
 *
 *   node tools/bots/corners.mjs [--test straight|corners|both] [--assist standard] [--speed 20]
 *                               [--height 22] [--junctions 24] [--press 40,30,20,10]
 *                               [--tune key=value,...] [--verbose] [--json]
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs(process.argv.slice(2));
const which = args.test ?? 'both';
const assist = args.assist ?? 'standard';
const speed0 = Number(args.speed ?? 20);
const height0 = Number(args.height ?? 22);
const junctionCount = Number(args.junctions ?? 24);
const pressPoints = String(args.press ?? '40,30,20,10').split(',').map(Number);
const tune = Object.fromEntries(
  String(args.tune ?? '')
    .split(',')
    .filter(Boolean)
    .map((kv) => {
      const [k, v] = kv.split('=');
      return [k, v === 'true' ? true : v === 'false' ? false : isNaN(Number(v)) ? v : Number(v)];
    }),
);

const imp = async (p) => (await runnerImport(resolve(root, p))).module;
const bots = await imp('src/sim/bots.ts');
const simMod = await imp('src/sim/simulation.ts');
const chart = await imp('src/world/chart.ts');
const worldSync = await imp('src/app/worldSync.ts');

const DT = 1 / 120;
/** A player lets go about when the new street opens up ahead (degrees turned). */
const TURN_DONE = 75;
const HOLD_MAX = 3.0;
/** Seconds of swinging on after the turn before judging it. */
const AFTER = 3.0;
/** The approach to a junction starts this far before the press point, in two swing phases (m). */
const APPROACH = [70, 82];
/** A casual player's rhythm: hold, gap, the other hand. */
const SWING_HOLD = 0.8;
const SWING_GAP = 0.15;
const STRAIGHT_SECONDS = 15;
/** Off the avenue by more than this, the hero has lost it (m). */
const CORRIDOR = 40;
const JERK = 40;
const KICK = 2;

const world = worldSync.buildWorldSync(Number(args.planet ?? 5150));
const { query, layout } = world;

const districtAt = (x) =>
  layout.districts.find((d) => (x >= d.x0 && x < d.x1) || (x + chart.CIRCUMFERENCE >= d.x0 && x + chart.CIRCUMFERENCE < d.x1))?.id ?? '?';

// Junctions: where a north-south street crosses an avenue, with room to turn into it.
const avenues = layout.streets.filter((s) => s.kind === 'avenue').map((s) => s.points[0][1]);
const junctions = [];
for (const s of layout.streets) {
  if (s.kind !== 'street') continue;
  const x = s.points[0][0];
  const zs = s.points.map((p) => p[1]);
  const z0 = Math.min(...zs), z1 = Math.max(...zs);
  for (const z of avenues) {
    if (z < z0 - 1 || z > z1 + 1) continue;
    if (z - z0 >= 120) junctions.push({ x, z, turn: 'left', district: districtAt(x) });
    if (z1 - z >= 120) junctions.push({ x, z, turn: 'right', district: districtAt(x) });
  }
}
// A fixed, well-mixed sample: every avenue, both ways, all round the city.
const mix = (j) => {
  let h = Math.imul(Math.round(j.x * 10) ^ Math.imul(Math.round(j.z) + 1000, 0x9e3779b1), 0x85ebca6b) ^ (j.turn === 'left' ? 0x27d4eb2f : 0x165667b1);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
junctions.sort((a, b) => mix(a) - mix(b));
const chosen = junctions.slice(0, junctionCount);

const tmp = { x: 0, y: 0, z: 0 };
const tmp2 = { x: 0, y: 0, z: 0 };
/** The hero's chart position and horizontal travel direction (degrees from east, + toward north). */
function chartState(sim) {
  const p = sim.player.p;
  const v = sim.player.v;
  const c = chart.localToChart(p.x, p.y, p.z, tmp);
  const cx = c.x, cz = c.z;
  const c2 = chart.localToChart(p.x + v.x * 0.01, p.y + v.y * 0.01, p.z + v.z * 0.01, tmp2);
  const dx = chart.deltaX(c2.x, cx) * 100;
  const dz = (c2.z - cz) * 100;
  return { x: cx, z: cz, angle: (Math.atan2(-dz, dx) * 180) / Math.PI, hspeed: Math.hypot(dx, dz) };
}

/** Yank and kick counters over every step the tests run. */
const feel = { steps: 0, jerks: 0, kicks: 0, jerkCauses: {}, kickCauses: {} };
const note = (m, k) => (m[k] = (m[k] ?? 0) + 1);

/** A simulation spawned in the air at chart (x, z), moving east at the test's speed. */
function launch(x, z) {
  const spawn = bots.chartSpawn(x, z, height0);
  const sim = new simMod.Simulation(query, { assist, spawn });
  Object.assign(sim.tuning, tune);
  const e = spawn.heading;
  sim.player.v.x = e.x * speed0;
  sim.player.v.y = e.y * speed0;
  sim.player.v.z = e.z * speed0;
  return sim;
}

/**
 * Step the simulation once, counting yanks and kicks. `memo` carries the previous step's velocity
 * and acceleration across calls.
 */
function stepFeel(sim, memo) {
  const pv = sim.player.v;
  memo.vx = pv.x;
  memo.vy = pv.y;
  memo.vz = pv.z;
  sim.step();
  const v = sim.player.v;
  const up = sim.player.up;
  const g = sim.tuning.gravity;
  const ax = (v.x - memo.vx) / DT + up.x * g;
  const ay = (v.y - memo.vy) / DT + up.y * g;
  const az = (v.z - memo.vz) / DT + up.z * g;
  const touching = sim.player.supported || sim.player.wallContact || sim.snapshot.mode === 'wallrun' || sim.events.some((e) => e.type === 'landed' || e.type === 'stumble');
  const cause = sim.events.map((e) => e.type).find((t) => t !== 'footstep' && t !== 'flowLevel' && t !== 'nearMiss') ?? sim.snapshot.mode;
  feel.steps++;
  if (!touching && memo.has) {
    const jerk = Math.hypot(ax - memo.ax, ay - memo.ay, az - memo.az);
    if (jerk > JERK) {
      feel.jerks++;
      note(feel.jerkCauses, cause);
    }
    if (Math.hypot(ax, ay, az) * DT > KICK) {
      feel.kicks++;
      note(feel.kickCauses, cause);
      if (args.kicks && feel.kicks <= Number(args.kicks)) {
        const P = sim.player;
        const ropes = ['left', 'right'].map((h) => { const r = P.rope(h); if (!r.attached) return ''; const d = Math.hypot(P.p.x - r.pivot.x, P.p.y - r.pivot.y, P.p.z - r.pivot.z); return `${h[0]} d${d.toFixed(1)} L${r.length.toFixed(1)}/${r.targetLength.toFixed(1)} catch${r.catchTimer.toFixed(2)} carry${r.carryLeft.toFixed(2)} ${r.kind}`; }).filter(Boolean).join(' ');
        console.log(`KICK ${(Math.hypot(ax, ay, az) * DT).toFixed(2)} m/s t${sim.time.toFixed(2)} ${sim.snapshot.mode} v${Math.hypot(v.x, v.y, v.z).toFixed(1)} alt${sim.snapshot.altitude.toFixed(1)} ${ropes} [${sim.events.map((e) => e.type).join(',')}] turn${P.turnRate?.toFixed?.(2)}`);
      }
    }
  }
  memo.ax = ax;
  memo.ay = ay;
  memo.az = az;
  memo.has = !touching;
}

/** Alternate hands in a casual rhythm. `state` carries the held hand and the next switch time. */
function alternate(sim, state) {
  const t = sim.time;
  if (state.held && t >= state.next) {
    sim.pushInput({ hand: state.held, kind: 'release', time: sim.inputClockNow() });
    state.held = null;
    state.next = t + SWING_GAP;
  } else if (!state.held && t >= state.next) {
    state.side = state.side === 'left' ? 'right' : 'left';
    state.held = state.side;
    sim.pushInput({ hand: state.held, kind: 'press', time: sim.inputClockNow() });
    state.next = t + SWING_HOLD;
  }
}

// ---------------------------------------------------------------------------------------------
// straight

function straight(x, z, first) {
  const sim = launch(x, z);
  const memo = { has: false };
  const state = { held: null, next: 0, side: first === 'left' ? 'right' : 'left' };
  let devSum = 0, devMax = 0, ground = 0, stumbles = 0, n = 0, lost = false;
  const steps = Math.round(STRAIGHT_SECONDS / DT);
  for (let i = 0; i < steps; i++) {
    alternate(sim, state);
    stepFeel(sim, memo);
    const s = chartState(sim);
    const dev = Math.abs(s.z - z);
    devSum += dev;
    devMax = Math.max(devMax, dev);
    if (dev > CORRIDOR) lost = true;
    if (sim.player.supported) ground += DT;
    for (const e of sim.events) if (e.type === 'stumble') stumbles++;
    n++;
    sim.clearEvents();
  }
  const s = chartState(sim);
  const progress = chart.deltaX(s.x, x);
  return { progress, speed: progress / STRAIGHT_SECONDS, devMean: devSum / n, devMax, ground: ground / STRAIGHT_SECONDS, stumbles, lost };
}

// ---------------------------------------------------------------------------------------------
// corners

function corner(j, pressAt, approach) {
  const sim = launch(j.x - pressAt - approach, j.z);
  const memo = { has: false };
  const inner = j.turn;
  const target = inner === 'left' ? 90 : -90;
  const state = { held: null, next: 0, side: inner };
  let phase = 'approach';
  let turnStart = 0, turnedAt = -1, releaseAt = 0, maxTurn = 0, stumbles = 0, ground = 0;
  let anchorKind = '', anchorDist = 0, approachDev = 0;
  const limit = Math.round((approach / 8 + HOLD_MAX + AFTER + 2) / DT);
  for (let i = 0; i < limit; i++) {
    const t = sim.time;
    const s = chartState(sim);
    if (phase === 'approach') {
      approachDev = Math.max(approachDev, Math.abs(s.z - j.z));
      if (approachDev > CORRIDOR) break;
      if (chart.deltaX(j.x, s.x) <= pressAt) {
        if (state.held) sim.pushInput({ hand: state.held, kind: 'release', time: sim.inputClockNow() });
        state.held = inner;
        sim.pushInput({ hand: inner, kind: 'press', time: sim.inputClockNow() });
        phase = 'turn';
        turnStart = t;
        const tg = inner === 'left' ? sim.snapshot.targetLeft : sim.snapshot.targetRight;
        anchorKind = tg.valid ? tg.kind : 'none';
        if (tg.valid) anchorDist = Math.hypot(tg.point.x - sim.player.p.x, tg.point.y - sim.player.p.y, tg.point.z - sim.player.p.z);
      } else alternate(sim, state);
    } else if (phase === 'turn') {
      const turned = inner === 'left' ? s.angle : -s.angle;
      maxTurn = Math.max(maxTurn, turned);
      if (turned >= TURN_DONE || t - turnStart >= HOLD_MAX) {
        if (turned >= TURN_DONE) turnedAt = t - turnStart;
        sim.pushInput({ hand: inner, kind: 'release', time: sim.inputClockNow() });
        state.held = null;
        state.next = t + SWING_GAP;
        state.side = inner;
        phase = 'on';
        releaseAt = t;
      }
    } else {
      if (t - releaseAt >= AFTER) break;
      alternate(sim, state);
    }
    stepFeel(sim, memo);
    for (const e of sim.events) if (e.type === 'stumble' && phase !== 'approach') stumbles++;
    if (phase !== 'approach' && sim.player.supported) ground += DT;
    sim.clearEvents();
  }
  if (phase === 'approach') return { reached: false, approachDev };
  const s = chartState(sim);
  const along = (inner === 'left' ? -1 : 1) * (s.z - j.z);
  const across = Math.abs(chart.deltaX(s.x, j.x));
  const headingErr = Math.abs(((s.angle - target + 540) % 360) - 180);
  const ok = phase === 'on' && headingErr < 35 && along > 40 && across < CORRIDOR && stumbles === 0;
  return { reached: true, ok, maxTurn, turnedAt, headingErr, along, across, speed: s.hspeed, stumbles, ground, anchorKind, anchorDist };
}

// ---------------------------------------------------------------------------------------------

const pct = (n, d) => (d ? ((100 * n) / d).toFixed(0) + '%' : '—');
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const out = { assist, tune };
const t0 = performance.now();

if (which === 'straight' || which === 'both') {
  // Starts spread round the city on every avenue but the edge ones, both first hands.
  const runs = [];
  for (const z of avenues.filter((z) => Math.abs(z) < 250)) {
    for (let k = 0; k < 16; k++) {
      const x = 60 + k * (chart.CIRCUMFERENCE / 16);
      for (const first of ['left', 'right']) {
        const r = straight(x, z, first);
        runs.push({ x, z, first, district: districtAt(x), ...r });
        if (args.verbose) console.log(`straight ${districtAt(x).padEnd(11)} x${x.toFixed(0).padStart(5)} z${String(z).padStart(5)} ${first.padEnd(5)}: ${r.speed.toFixed(1).padStart(5)} m/s along, off by ${r.devMean.toFixed(1).padStart(5)} m (max ${r.devMax.toFixed(0).padStart(4)}), ground ${(100 * r.ground).toFixed(0).padStart(3)}%${r.stumbles ? ' stumbles ' + r.stumbles : ''}${r.lost ? ' LOST' : ''}`);
      }
    }
  }
  out.straight = {
    runs: runs.length,
    kept: pct(runs.filter((r) => !r.lost).length, runs.length),
    speedAlong: +mean(runs.map((r) => r.speed)).toFixed(1),
    devMean: +mean(runs.map((r) => r.devMean)).toFixed(1),
    ground: pct(mean(runs.map((r) => r.ground)) * 100, 100),
    stumblesPerMin: +((runs.reduce((a, r) => a + r.stumbles, 0) / (runs.length * STRAIGHT_SECONDS)) * 60).toFixed(2),
  };
}

if (which === 'corners' || which === 'both') {
  const rows = [];
  for (const j of chosen) {
    for (const pressAt of pressPoints) {
      for (const approach of APPROACH) {
        const r = corner(j, pressAt, approach);
        rows.push({ ...j, pressAt, approach, ...r });
        if (args.verbose) {
          if (!r.reached) console.log(`corner ${j.district.padEnd(11)} x${j.x.toFixed(0).padStart(5)} z${String(j.z).padStart(5)} ${j.turn.padEnd(5)} press ${String(pressAt).padStart(2)} m: approach lost (off by ${r.approachDev.toFixed(0)} m)`);
          else
            console.log(
              `corner ${j.district.padEnd(11)} x${j.x.toFixed(0).padStart(5)} z${String(j.z).padStart(5)} ${j.turn.padEnd(5)} press ${String(pressAt).padStart(2)} m: ${r.ok ? 'OK  ' : 'miss'} turned ${r.maxTurn.toFixed(0).padStart(4)}° in ${r.turnedAt >= 0 ? r.turnedAt.toFixed(2) + ' s' : '  —   '} err ${r.headingErr.toFixed(0).padStart(3)}° along ${r.along.toFixed(0).padStart(4)} across ${r.across.toFixed(0).padStart(3)} ${r.speed.toFixed(1).padStart(5)} m/s ${r.anchorKind}${r.anchorDist ? ' ' + r.anchorDist.toFixed(0) + ' m' : ''}${r.stumbles ? ' STUMBLE' : ''}`,
            );
        }
      }
    }
  }
  const reached = rows.filter((r) => r.reached);
  const ok = reached.filter((r) => r.ok);
  const turned = reached.filter((r) => r.turnedAt >= 0);
  out.corners = {
    attempts: rows.length,
    approachLost: rows.length - reached.length,
    turned: pct(ok.length, reached.length),
    byPress: pressPoints.map((p) => `${p} m ${pct(reached.filter((r) => r.pressAt === p && r.ok).length, reached.filter((r) => r.pressAt === p).length)}`).join('  '),
    byDistrict: [...new Set(reached.map((r) => r.district))].map((d) => `${d} ${pct(reached.filter((r) => r.district === d && r.ok).length, reached.filter((r) => r.district === d).length)}`).join('  '),
    reached75: pct(turned.length, reached.length),
    turnTime: +mean(turned.map((r) => r.turnedAt)).toFixed(2),
    speedAfter: +mean(reached.map((r) => r.speed)).toFixed(1),
    stumbles: reached.filter((r) => r.stumbles > 0).length,
    anchors: reached.reduce((m, r) => ((m[r.anchorKind] = (m[r.anchorKind] ?? 0) + 1), m), {}),
  };
}

const minutes = (feel.steps * DT) / 60;
out.feel = {
  jerksPerMin: +(feel.jerks / minutes).toFixed(1),
  kicksPerMin: +(feel.kicks / minutes).toFixed(1),
  jerkCauses: feel.jerkCauses,
  kickCauses: feel.kickCauses,
};
out.wallSeconds = +((performance.now() - t0) / 1000).toFixed(1);

if (args.json) console.log(JSON.stringify(out, null, 1));
else {
  console.log(`steering on the real city (${assist}${Object.keys(tune).length ? ', ' + JSON.stringify(tune) : ''}), ${out.wallSeconds} s`);
  if (out.straight) {
    const s = out.straight;
    console.log(`  straight: ${s.runs} runs; kept to the avenue ${s.kept}; ${s.speedAlong} m/s along it; off its line by ${s.devMean} m on average; on the ground ${s.ground}; ${s.stumblesPerMin} stumbles/min`);
  }
  if (out.corners) {
    const c = out.corners;
    console.log(`  corners: ${c.attempts} attempts, ${c.approachLost} lost on the approach; turned into the cross street ${c.turned}`);
    console.log(`    by press point: ${c.byPress}`);
    console.log(`    by district: ${c.byDistrict}`);
    console.log(`    reached ${TURN_DONE}° while holding ${c.reached75} (in ${c.turnTime} s); ${c.speedAfter} m/s after; ${c.stumbles} with a stumble; inner anchor ${JSON.stringify(c.anchors)}`);
  }
  console.log(`  yanks (acceleration jumping >${JERK} m/s² in a step): ${out.feel.jerksPerMin}/min ${JSON.stringify(out.feel.jerkCauses)}`);
  console.log(`  kicks (>${KICK} m/s in one step): ${out.feel.kicksPerMin}/min ${JSON.stringify(out.feel.kickCauses)}`);
}

function parseArgs(argv) {
  const res = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      res[k] = v;
    } else res._.push(a);
  }
  return res;
}
