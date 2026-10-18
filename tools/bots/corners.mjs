#!/usr/bin/env node
/**
 * How the swinging feels to steer, on the real city (the owner's playtest: going straight and
 * turning corners were a hassle, and swings yanked). Two tests, each played the way a player would:
 *
 * - **straight**: swing out along each radial avenue from the Ring, alternating hands (a hold, a
 *   short gap, the other hand). Measures how far it gets, how far it strays from the avenue, time on
 *   the ground and stumbles.
 * - **corners**: the same swinging toward a junction; there, let go and hold the side of the turn
 *   until facing down the cross street (within 15°), then swing on; judged 50 m down it. Tried at junctions all round the city (two
 *   streets of 120 m or more meeting at 60–120°, from the street graph the courses use), both ways,
 *   from several press points before the junction. A forgiving movement turns from most.
 *
 * Both count the yanks: steps where the acceleration other than gravity jumps by more than
 * 40 m/s² from the step before (a pull that starts or stops at once), and kicks, where the velocity
 * changes by more than 2 m/s in one step besides gravity, while touching nothing. The events of
 * that step (or the mode) are their cause.
 *
 *   node tools/bots/corners.mjs [--test straight|corners|both] [--assist standard] [--speed 20] [--holds 0.6,0.8,1.0]
 *                               [--height 22] [--junctions 24] [--press 40,30,20,10]
 *                               [--tune key=value,...] [--verbose] [--json]
 *                               [--only 3] [--trace]   (one junction of the sample; a trace every 0.1 s)
 *                               [--kicks 20] [--jerks 20]   (print the first kicks or yanks with their state)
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
const route = await imp('src/world/content/route.ts');
const layoutMod = await imp('src/world/layout/index.ts');

const DT = 1 / 120;
/** A player lets go when facing within this of the new street (degrees). */
const FACING = 15;
const HOLD_MAX = 3.0;
/** Seconds of swinging on after the turn before judging it, or how far down the new street (m). */
const AFTER = 3.0;
const JUDGE_AT = 50;
/** The approach to a junction starts this far before the press point, in two swing phases (m). */
const APPROACH = [70, 82];
/** Players' rhythms: hold (s, one run each), gap, the other hand. */
const HOLDS = String(args.holds ?? '0.6,0.8,1.0').split(',').map(Number);
let SWING_HOLD = HOLDS[0];
const SWING_GAP = 0.15;
const STRAIGHT_SECONDS = 15;
/** Off the avenue by more than this, the hero has lost it (m). */
const CORRIDOR = 40;
const JERK = 40;
const KICK = 2;

const world = worldSync.buildWorldSync(Number(args.planet ?? 5150));
const { query, layout } = world;

const districtAt = (x, z) => layoutMod.districtAt(layout, x, z) ?? '?';
const graph = route.streetGraph(layout);

/** Degrees from chart direction a to b, positive turning left (left of travel (dx, dz) is (dz, −dx)). */
const turnFrom = (a, b) => (Math.atan2(b[0] * a[1] - b[1] * a[0], a[0] * b[0] + a[1] * b[1]) * 180) / Math.PI;

// Junctions: two streets meeting at about a right angle, the one in straight for 125 m before it
// (the approach, across other junctions if need be) and the one out for 60 m after it.
const straightFor = (line, x, z, dir, d) => onLine(line.points, x + dir[0] * d, z + dir[1] * d).dist < 6;
const junctions = [];
graph.nodes.forEach((node, n) => {
  if (node.edges.length < 3) return;
  for (const ein of node.edges) {
    const [ox, oz] = route.leaveDirection(graph, ein, n);
    const dir = [-ox, -oz];
    if (!straightFor(graph.edges[ein].line, node.x, node.z, [ox, oz], 125)) continue;
    for (const eout of node.edges) {
      if (eout === ein) continue;
      const out = route.leaveDirection(graph, eout, n);
      const turn = turnFrom(dir, out);
      if (Math.abs(turn) < 60 || Math.abs(turn) > 120) continue;
      const line = graph.edges[eout].line;
      if (!straightFor(line, node.x, node.z, out, 60)) continue;
      junctions.push({ x: node.x, z: node.z, dir, out, turn: turn > 0 ? 'left' : 'right', district: districtAt(node.x, node.z), outLine: line.points });
    }
  }
});
// A fixed, well-mixed sample: all round the city, both ways.
const mix = (j) => {
  let h = Math.imul(Math.round(j.x * 10) ^ Math.imul(Math.round(j.z * 10) + 100000, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(Math.round(Math.atan2(j.dir[1], j.dir[0]) * 1000), 0x27d4eb2f) ^ (j.turn === 'left' ? 0x165667b1 : 0);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
junctions.sort((a, b) => mix(a) - mix(b));
const chosen = args.only !== undefined ? [junctions[Number(args.only)]] : junctions.slice(0, junctionCount);

const tmp = { x: 0, y: 0, z: 0 };
const tmp2 = { x: 0, y: 0, z: 0 };
/** The hero's chart position, horizontal travel direction (unit chart vector) and horizontal speed. */
function chartState(sim) {
  const p = sim.player.p;
  const v = sim.player.v;
  const c = chart.localToChart(p.x, p.y, p.z, tmp);
  const cx = c.x, cz = c.z;
  const c2 = chart.localToChart(p.x + v.x * 0.01, p.y + v.y * 0.01, p.z + v.z * 0.01, tmp2);
  const dx = (c2.x - cx) * 100;
  const dz = (c2.z - cz) * 100;
  const h = Math.hypot(dx, dz) || 1;
  return { x: cx, z: cz, dir: [dx / h, dz / h], hspeed: Math.hypot(dx, dz) };
}

/** Distance from chart (x, z) to a polyline, and the distance along it of the nearest point. */
function onLine(points, x, z) {
  let best = Infinity, at = 0, s = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    const t = l > 0 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l))) : 0;
    const d = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
    if (d < best) {
      best = d;
      at = s + t * l;
    }
    s += l;
  }
  return { dist: best, along: at };
}

/** Yank and kick counters over every step the tests run. */
const feel = { steps: 0, jerks: 0, kicks: 0, jerkCauses: {}, kickCauses: {} };
const note = (m, k) => (m[k] = (m[k] ?? 0) + 1);

/** A simulation spawned in the air at chart (x, z), moving along chart direction (dx, dz) at the test's speed. */
function launch(x, z, dx, dz) {
  const spawn = bots.chartSpawn(x, z, height0, dx, dz);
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
      if (args.jerks && feel.jerks <= Number(args.jerks)) {
        const P = sim.player;
        const ropes = ['left', 'right'].map((h) => { const r = P.rope(h); if (!r.attached) return ''; const d = Math.hypot(P.p.x - r.pivot.x, P.p.y - r.pivot.y, P.p.z - r.pivot.z); return `${h[0]} d${d.toFixed(2)} L${r.length.toFixed(2)}/${r.targetLength.toFixed(1)} age${(sim.time - r.attachedAt).toFixed(2)} catch${r.catchTimer.toFixed(2)} carry${r.carryLeft.toFixed(2)} ${r.kind}`; }).filter(Boolean).join(' ');
        console.log(`JERK ${jerk.toFixed(0)} a(${ax.toFixed(1)},${ay.toFixed(1)},${az.toFixed(1)}) prev(${memo.ax.toFixed(1)},${memo.ay.toFixed(1)},${memo.az.toFixed(1)}) t${sim.time.toFixed(3)} ${sim.snapshot.mode} v${Math.hypot(v.x, v.y, v.z).toFixed(1)} ${ropes} [${sim.events.map((e) => e.type).join(',')}] street${P.streetRate?.toFixed?.(2)} turn${P.turnRate?.toFixed?.(2)}`);
      }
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

/** Out along a radial's centreline from `from` metres past the Ring, until near its end or STRAIGHT_SECONDS. */
function straight(line, from, first) {
  const total = route.chartLength(line);
  const p0 = route.pointAlong(line, from);
  const sim = launch(p0.x, p0.z, p0.dx, p0.dz);
  const memo = { has: false };
  const state = { held: null, next: 0, side: first === 'left' ? 'right' : 'left' };
  let devSum = 0, devMax = 0, ground = 0, stumbles = 0, n = 0, lost = false, along = from;
  let releases = 0, boosted = 0, perfects = 0;
  const steps = Math.round(STRAIGHT_SECONDS / DT);
  const ref = { x: p0.x, z: p0.z, dir: [p0.dx, p0.dz] };
  for (let i = 0; i < steps && along < total - 30; i++) {
    alternate(sim, state);
    stepFeel(sim, memo);
    if (args.trace) trace(sim, ref, 'straight');
    const s = chartState(sim);
    const at = onLine(line, s.x, s.z);
    along = Math.max(along, at.along);
    devSum += at.dist;
    devMax = Math.max(devMax, at.dist);
    if (at.dist > CORRIDOR) lost = true;
    if (sim.player.supported) ground += DT;
    for (const e of sim.events) {
      if (e.type === 'stumble') stumbles++;
      if (e.type === 'lineReleased') {
        releases++;
        if (e.boost > 0) boosted++;
        if (e.perfect) perfects++;
      }
    }
    n++;
    sim.clearEvents();
  }
  const seconds = n * DT;
  const progress = along - from;
  return { progress, seconds, speed: progress / seconds, devMean: devSum / n, devMax, ground: ground / seconds, stumbles, lost, releases, boosted, perfects };
}

// ---------------------------------------------------------------------------------------------
// corners

function corner(j, pressAt, approach) {
  const back = pressAt + approach;
  const sim = launch(j.x - j.dir[0] * back, j.z - j.dir[1] * back, j.dir[0], j.dir[1]);
  const memo = { has: false };
  const inner = j.turn;
  const state = { held: null, next: 0, side: inner };
  let phase = 'approach';
  let turnStart = 0, turnedAt = -1, releaseAt = 0, maxTurn = 0, stumbles = 0, ground = 0;
  let anchorKind = '', anchorDist = 0, approachDev = 0;
  const limit = Math.round((approach / 8 + HOLD_MAX + AFTER + 2) / DT);
  for (let i = 0; i < limit; i++) {
    const t = sim.time;
    const s = chartState(sim);
    // How far short of the junction along the approach, and how far off its line.
    const ahead = (j.x - s.x) * j.dir[0] + (j.z - s.z) * j.dir[1];
    if (phase === 'approach') {
      approachDev = Math.max(approachDev, Math.abs((s.x - j.x) * j.dir[1] - (s.z - j.z) * j.dir[0]));
      if (approachDev > CORRIDOR) break;
      if (ahead <= pressAt) {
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
      const turned = inner === 'left' ? turnFrom(j.dir, s.dir) : -turnFrom(j.dir, s.dir);
      maxTurn = Math.max(maxTurn, turned);
      // A player lets go when facing down the new street.
      const facing = Math.abs(turnFrom(j.out, s.dir)) < FACING;
      if (facing || t - turnStart >= HOLD_MAX) {
        if (facing) turnedAt = t - turnStart;
        sim.pushInput({ hand: inner, kind: 'release', time: sim.inputClockNow() });
        state.held = null;
        state.next = t + SWING_GAP;
        state.side = inner;
        phase = 'on';
        releaseAt = t;
      }
    } else {
      // Judged once 50 m down the new street (it may end at a tee not far past that), or at AFTER.
      if (t - releaseAt >= AFTER || (s.x - j.x) * j.out[0] + (s.z - j.z) * j.out[1] >= JUDGE_AT) break;
      alternate(sim, state);
    }
    stepFeel(sim, memo);
    if (args.trace) trace(sim, j, phase);
    for (const e of sim.events) if (e.type === 'stumble' && phase !== 'approach') stumbles++;
    if (phase !== 'approach' && sim.player.supported) ground += DT;
    sim.clearEvents();
  }
  if (phase === 'approach') return { reached: false, approachDev };
  const s = chartState(sim);
  const along = (s.x - j.x) * j.out[0] + (s.z - j.z) * j.out[1];
  const across = onLine(j.outLine, s.x, s.z).dist;
  const headingErr = Math.abs(turnFrom(j.out, s.dir));
  const ok = phase === 'on' && headingErr < 35 && along >= JUDGE_AT - 10 && across < CORRIDOR && stumbles === 0;
  // Why a miss missed, first reason first: a stumble, no turn, a spin past the street, or a turn
  // that came out pointing the wrong way, short of the street, or across it.
  const why = ok ? '' : stumbles ? 'stumble' : maxTurn < 60 ? 'noTurn' : maxTurn > 120 ? 'spin' : headingErr >= 35 ? 'heading' : along <= 40 ? 'short' : 'across';
  return { reached: true, ok, why, maxTurn, turnedAt, headingErr, along, across, speed: s.hspeed, stumbles, ground, anchorKind, anchorDist };
}

/** One line every 0.1 s (and on events): where the hero is relative to the junction, and what the lines do. */
function trace(sim, j, phase) {
  const step = Math.round(sim.time / DT);
  const events = sim.events.map((e) => e.type).filter((t) => t !== 'footstep' && t !== 'flowLevel' && t !== 'nearMiss');
  if (step % 12 !== 0 && !events.length) return;
  const s = chartState(sim);
  const ahead = (j.x - s.x) * j.dir[0] + (j.z - s.z) * j.dir[1];
  const left = (s.x - j.x) * j.dir[1] - (s.z - j.z) * j.dir[0];
  const P = sim.player;
  const ropes = ['left', 'right']
    .map((h) => {
      const r = P.rope(h);
      if (!r.attached) return '';
      const a = chart.localToChart(r.anchor.x, r.anchor.y, r.anchor.z, { x: 0, y: 0, z: 0 });
      const pv = chart.localToChart(r.pivot.x, r.pivot.y, r.pivot.z, { x: 0, y: 0, z: 0 });
      const rel = (c) => `${(-((j.x - c.x) * j.dir[0] + (j.z - c.z) * j.dir[1])).toFixed(0)},${((c.x - j.x) * j.dir[1] - (c.z - j.z) * j.dir[0]).toFixed(0)},${c.y.toFixed(0)}`;
      return `${h[0]}:${r.kind} a(${rel(a)}) p(${rel(pv)}) L${r.length.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');
  const turned = turnFrom(j.dir, s.dir);
  const st = { direction: { x: 0, y: 0, z: 0 }, offset: 0, distance: 0, halfWidth: 0 };
  const vh = { x: P.v.x, y: P.v.y, z: P.v.z };
  const vu = vh.x * P.up.x + vh.y * P.up.y + vh.z * P.up.z;
  vh.x -= P.up.x * vu; vh.y -= P.up.y * vu; vh.z -= P.up.z * vu;
  const vl = Math.hypot(vh.x, vh.y, vh.z) || 1;
  vh.x /= vl; vh.y /= vl; vh.z /= vl;
  let street = 'off-street';
  if (query.streetAt(P.p, vh, st)) {
    const c2 = chart.localToChart(P.p.x + st.direction.x, P.p.y + st.direction.y, P.p.z + st.direction.z, { x: 0, y: 0, z: 0 });
    street = `street ${turnFrom(j.dir, [c2.x - s.x, c2.z - s.z]).toFixed(0)}° off ${st.offset.toFixed(1)}/${st.halfWidth.toFixed(1)} srate ${(P.streetRate ?? 0).toFixed(2)}`;
  }
  if (P.guiding) {
    const g = chart.localToChart(P.guideAt.x, P.guideAt.y, P.guideAt.z, { x: 0, y: 0, z: 0 });
    const g2 = chart.localToChart(P.guideAt.x + P.guideDir.x, P.guideAt.y + P.guideDir.y, P.guideAt.z + P.guideDir.z, { x: 0, y: 0, z: 0 });
    street += ` GUIDE at(${(-((j.x - g.x) * j.dir[0] + (j.z - g.z) * j.dir[1])).toFixed(0)},${((g.x - j.x) * j.dir[1] - (g.z - j.z) * j.dir[0]).toFixed(0)}) ${turnFrom(j.dir, [g2.x - g.x, g2.z - g.z]).toFixed(0)}°`;
  }
  console.log(
    `  t${sim.time.toFixed(2).padStart(5)} ${phase.padEnd(8)} ${sim.snapshot.mode.padEnd(9)} past ${(-ahead).toFixed(1).padStart(6)} left ${left.toFixed(1).padStart(6)} alt ${sim.snapshot.altitude.toFixed(1).padStart(5)} v ${s.hspeed.toFixed(1).padStart(5)} dir ${turned.toFixed(0).padStart(4)}° rate ${(P.turnRate ?? 0).toFixed(2).padStart(5)} ${street} ${ropes} ${events.join(',')}`,
  );
}

// ---------------------------------------------------------------------------------------------

const pct = (n, d) => (d ? ((100 * n) / d).toFixed(0) + '%' : '—');
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const out = { assist, tune };
/** The out street's line must run straight this far past the junction (m). */
const t0 = performance.now();

if (which === 'straight' || which === 'both') {
  // Out along every radial avenue from the Ring, from two starts, both first hands.
  const runs = [];
  for (const line of layout.streets.filter((s) => s.role === 'radial' && (args.only === undefined || s.id === args.only))) {
    for (const from of [30, 90]) {
      // A shore radial can be short: at least 90 m of it to swing along.
      if (route.chartLength(line.points) - from < 90) continue;
      for (const first of ['left', 'right']) {
        for (const hold of HOLDS) {
          SWING_HOLD = hold;
          const r = straight(line.points, from, first);
          const p = route.pointAlong(line.points, from);
          runs.push({ x: p.x, z: p.z, first, hold, district: districtAt(p.x, p.z), ...r });
          if (args.verbose) console.log(`straight ${line.id.padEnd(10)} from ${String(from).padStart(3)} m ${first.padEnd(5)} hold ${hold}: ${r.speed.toFixed(1).padStart(5)} m/s along, off by ${r.devMean.toFixed(1).padStart(5)} m (max ${r.devMax.toFixed(0).padStart(4)}), ground ${(100 * r.ground).toFixed(0).padStart(3)}%${r.stumbles ? ' stumbles ' + r.stumbles : ''}${r.lost ? ' LOST' : ''}`);
        }
      }
    }
  }
  out.straight = {
    runs: runs.length,
    kept: pct(runs.filter((r) => !r.lost).length, runs.length),
    speedAlong: +mean(runs.map((r) => r.speed)).toFixed(1),
    byHold: HOLDS.map((h) => { const rs = runs.filter((r) => r.hold === h); return `${h} s: ${pct(rs.filter((r) => !r.lost).length, rs.length)} kept, ${mean(rs.map((r) => r.speed)).toFixed(1)} m/s, off ${mean(rs.map((r) => r.devMean)).toFixed(1)} m`; }).join('; '),
    devMean: +mean(runs.map((r) => r.devMean)).toFixed(1),
    ground: pct(mean(runs.map((r) => r.ground)) * 100, 100),
    stumblesPerMin: +((runs.reduce((a, r) => a + r.stumbles, 0) / runs.reduce((a, r) => a + r.seconds, 0)) * 60).toFixed(2),
    boosted: pct(runs.reduce((a, r) => a + r.boosted, 0), runs.reduce((a, r) => a + r.releases, 0)),
    perfect: pct(runs.reduce((a, r) => a + r.perfects, 0), runs.reduce((a, r) => a + r.releases, 0)),
  };
}

if (which === 'corners' || which === 'both') {
  const rows = [];
  for (const j of chosen) {
    for (const pressAt of pressPoints) {
      for (let a = 0; a < APPROACH.length; a++) {
        // Each approach in one of the rhythms, in turn.
        const approach = APPROACH[a];
        SWING_HOLD = HOLDS[(rows.length + a) % HOLDS.length];
        const r = corner(j, pressAt, approach);
        rows.push({ x: j.x, z: j.z, turn: j.turn, district: j.district, pressAt, approach, hold: SWING_HOLD, ...r });
        if (args.verbose) {
          if (!r.reached) console.log(`corner ${j.district.padEnd(11)} x${j.x.toFixed(0).padStart(5)} z${j.z.toFixed(0).padStart(5)} ${j.turn.padEnd(5)} press ${String(pressAt).padStart(2)} m: approach lost (off by ${r.approachDev.toFixed(0)} m)`);
          else
            console.log(
              `corner ${j.district.padEnd(11)} x${j.x.toFixed(0).padStart(5)} z${j.z.toFixed(0).padStart(5)} ${j.turn.padEnd(5)} press ${String(pressAt).padStart(2)} m: ${r.ok ? 'OK     ' : r.why.padEnd(7)} turned ${r.maxTurn.toFixed(0).padStart(4)}° in ${r.turnedAt >= 0 ? r.turnedAt.toFixed(2) + ' s' : '  —   '} err ${r.headingErr.toFixed(0).padStart(3)}° along ${r.along.toFixed(0).padStart(4)} across ${r.across.toFixed(0).padStart(3)} ${r.speed.toFixed(1).padStart(5)} m/s ${r.anchorKind}${r.anchorDist ? ' ' + r.anchorDist.toFixed(0) + ' m' : ''}${r.stumbles ? ' STUMBLE' : ''}`,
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
    byHold: HOLDS.map((h) => `${h} s ${pct(reached.filter((r) => r.hold === h && r.ok).length, reached.filter((r) => r.hold === h).length)}`).join('  '),
    byPress: pressPoints.map((p) => `${p} m ${pct(reached.filter((r) => r.pressAt === p && r.ok).length, reached.filter((r) => r.pressAt === p).length)}`).join('  '),
    byDistrict: [...new Set(reached.map((r) => r.district))].map((d) => `${d} ${pct(reached.filter((r) => r.district === d && r.ok).length, reached.filter((r) => r.district === d).length)}`).join('  '),
    facing: pct(turned.length, reached.length),
    turnTime: +mean(turned.map((r) => r.turnedAt)).toFixed(2),
    speedAfter: +mean(reached.map((r) => r.speed)).toFixed(1),
    stumbles: reached.filter((r) => r.stumbles > 0).length,
    misses: reached.filter((r) => !r.ok).reduce((m, r) => ((m[r.why] = (m[r.why] ?? 0) + 1), m), {}),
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
    console.log(`  straight: ${s.runs} runs; kept to the avenue ${s.kept}; ${s.speedAlong} m/s along it; off its line by ${s.devMean} m on average; on the ground ${s.ground}; ${s.stumblesPerMin} stumbles/min; releases boosted ${s.boosted}, perfect ${s.perfect}`);
    console.log(`    by rhythm: ${s.byHold}`);
  }
  if (out.corners) {
    const c = out.corners;
    console.log(`  corners: ${c.attempts} attempts, ${c.approachLost} lost on the approach; turned into the cross street ${c.turned}`);
    console.log(`    by press point: ${c.byPress}; by rhythm: ${c.byHold}`);
    console.log(`    by district: ${c.byDistrict}`);
    console.log(`    faced the new street while holding ${c.facing} (in ${c.turnTime} s); ${c.speedAfter} m/s after; ${c.stumbles} with a stumble; inner anchor ${JSON.stringify(c.anchors)}`);
    console.log(`    misses: ${JSON.stringify(c.misses)}`);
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
