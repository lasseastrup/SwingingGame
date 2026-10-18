#!/usr/bin/env node
/**
 * Where a bot's time and energy go (DESIGN §6 tuning): one bot on a course with the player's energy
 * ledger attached, broken down by cause and by mode, with its releases, flow, speed, height and how
 * well it follows the course.
 *
 *   node tools/bots/diagnose.mjs [--bot masher|skilled|planner] [--seed 1] [--assist standard]
 *                                [--course loop|lap] [--seconds 120] [--world real|standin]
 *                                [--tune key=value,key=value] [--json] [--trace from,to[,every]] [--log]
 *
 * `real` (the default) is the city the game builds (tools/scripts/realbots.mjs, world seed 5150);
 * `standin` the placeholder world. `planner` is the modes' look-ahead bot (src/modes/bot) following
 * the course, as a reference for what the movement allows: it is slow (about real time).
 *
 * Energy is ½|v|² + g·r per kilogram (J/kg); a cause's rate is its total over the run's seconds
 * (W/kg). Drag and pump are also split by mode.
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs(process.argv.slice(2));
const seconds = Number(args.seconds ?? 120);
const assist = args.assist ?? 'standard';
const seed = Number(args.seed ?? 1);
const botName = args.bot ?? 'skilled';
const courseName = args.course ?? 'loop';
/** `--trace from,to[,every]`: print the state every `every` steps (and on events) between two times. */
const trace = args.trace ? String(args.trace).split(',').map(Number) : null;
if (trace && trace.length < 3) trace.push(6);
const tune =Object.fromEntries(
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
const playerMod = await imp('src/sim/player.ts');
const chart = await imp('src/world/chart.ts');

let query;
let inBounds;
if ((args.world ?? 'real') === 'real') {
  const worldSync = await imp('src/app/worldSync.ts');
  query = worldSync.buildWorldSync(Number(args.planet ?? 5150)).query;
  const tmp = { x: 0, y: 0, z: 0 };
  inBounds = (p) => Math.abs(chart.localToChart(p.x, p.y, p.z, tmp).z) < 318;
} else {
  const placeholder = await imp('src/world/placeholder.ts');
  query = placeholder.buildPlaceholderWorld(1).query;
  inBounds = bots.standInCityBounds;
}

const COURSES = {
  loop: { points: bots.CITY_LOOP, start: bots.CITY_LOOP_START },
  lap: { points: bots.AVENUE_LAP, start: [bots.AVENUE_LAP[0][0], 0] },
};
const def = COURSES[courseName];
const course = bots.courseFromChart(courseName, def.points);
const spawn = bots.chartSpawn(def.start[0], def.start[1]);

let bot;
if (botName === 'masher') bot = new bots.MasherBot({ seed });
else if (botName === 'skilled') bot = new bots.SkilledBot({ course, seed, log: args.log ? (l) => console.log('  > ' + l) : undefined });
else if (botName === 'planner') bot = await plannerFor(course);
else throw new Error(`unknown bot ${botName}`);

const sim = new simMod.Simulation(query, { assist, spawn });
Object.assign(sim.tuning, tune);
const ledger = playerMod.newEnergyLedger();
sim.player.ledger = ledger;
ledger.last = sim.player.energy();
const tracker = new bots.CourseTracker(course);

// --- Accumulators -----------------------------------------------------------------------------
const steps = Math.round(seconds / simMod.SIM_DT);
const dt = simMod.SIM_DT;
const modeTime = {};
const modeSpeed = {};
const byMode = {}; // cause → mode → J/kg
const causes = Object.keys(ledger).filter((k) => k !== 'last');
const prevLedger = { ...ledger };
const releases = [];
const thetaBins = new Array(18).fill(0); // −90..90 by 10°
const speedBins = new Array(8).fill(0); // by 10 m/s
const altBins = [0, 0, 0, 0, 0, 0]; // 0–5, 5–15, 15–30, 30–60, 60–100, 100+
const flowTime = [0, 0, 0, 0];
const counts = { stumble: 0, wallrun: 0, zip: 0, sling: 0, dive: 0, landed: 0, roll: 0, nearMiss: 0, fizzle: 0, leap: 0, perched: 0, wallJump: 0 };
const slingSpeeds = [];
let speedSum = 0;
let grounded = 0;
let lateralSum = 0;
let lateralMax = 0;
let headingErrSum = 0;
let headingErrN = 0;
let respawns = 0;
let outside = 0;
let maxSpeed = 0;
let flowSum = 0;
let lastRelease = { theta: 0, held: 0, speed: 0 };
const pressAt = { left: -1, right: -1 };
const goalTmp = { x: 0, y: 0, z: 0 };

for (let i = 0; i < steps; i++) {
  bot.act(sim);
  // The swing angle as the release is judged: the step before it.
  const thetaBefore = sim.snapshot.swingAngle;
  sim.step();
  const s = sim.snapshot;
  if (!inBounds(sim.player.p)) outside += dt;
  else outside = 0;
  if (outside > 3) {
    for (const hand of ['left', 'right']) if (sim.player.handDown(hand)) sim.pushInput({ hand, kind: 'release', time: sim.inputClockNow() });
    sim.spawn(spawn.position, spawn.heading);
    respawns++;
    outside = 0;
  }
  // Ledger deltas this step, by mode.
  for (const c of causes) {
    const d = ledger[c] - prevLedger[c];
    if (d !== 0) {
      byMode[c] ??= {};
      byMode[c][s.mode] = (byMode[c][s.mode] ?? 0) + d;
    }
    prevLedger[c] = ledger[c];
  }
  if (trace && s.time >= trace[0] && s.time <= trace[1] && (i % trace[2] === 0 || sim.events.some((e) => e.type !== 'footstep'))) {
    const c = chart.localToChart(s.position.x, s.position.y, s.position.z, { x: 0, y: 0, z: 0 });
    tracker.pointAhead(30, goalTmp);
    const err = signedHeading(s, goalTmp);
    const rope = (r) => (r.active ? (r.phase === 'attached' ? (r.elastic ? 'E' : 'A') : 'f') : '-');
    const ev = sim.events.filter((e) => e.type !== 'footstep').map((e) => e.type + (e.type === 'lineReleased' ? `(${e.boost.toFixed(1)}${e.perfect ? '!' : ''})` : '')).join(' ');
    console.log(
      `${s.time.toFixed(3).padStart(8)} ${s.mode.padEnd(9)} x ${c.x.toFixed(1).padStart(7)} z ${c.z.toFixed(1).padStart(6)} h ${s.altitude.toFixed(1).padStart(5)} ` +
        `v ${s.speed.toFixed(1).padStart(5)} vu ${(s.velocity.x * s.up.x + s.velocity.y * s.up.y + s.velocity.z * s.up.z).toFixed(1).padStart(5)} err ${err === null ? '   -' : err.toFixed(0).padStart(4)} ` +
        `θ ${((s.swingAngle * 180) / Math.PI).toFixed(0).padStart(4)} L${rope(s.left)}${s.targetLeft.valid ? '+' : ' '} R${rope(s.right)}${s.targetRight.valid ? '+' : ' '} flow ${s.flow.toFixed(0)} off ${tracker.offset.toFixed(1)} prog ${tracker.progress.toFixed(0)} ${ev}`,
    );
  }
  modeTime[s.mode] = (modeTime[s.mode] ?? 0) + dt;
  modeSpeed[s.mode] = (modeSpeed[s.mode] ?? 0) + s.speed * dt;
  speedSum += s.speed;
  maxSpeed = Math.max(maxSpeed, s.speed);
  flowSum += s.flow;
  flowTime[s.flowLevel] += dt;
  speedBins[Math.min(7, Math.floor(s.speed / 10))]++;
  const alt = s.altitude;
  altBins[alt < 5 ? 0 : alt < 15 ? 1 : alt < 30 ? 2 : alt < 60 ? 3 : alt < 100 ? 4 : 5]++;
  if (sim.extras.supported && s.mode !== 'swinging' && s.mode !== 'wallrun') grounded++;
  tracker.update(s.position);
  lateralSum += Math.abs(tracker.offset);
  lateralMax = Math.max(lateralMax, Math.abs(tracker.offset));
  // Heading error against the course 20 m ahead.
  tracker.pointAhead(20, goalTmp);
  const hErr = headingError(s, goalTmp);
  if (hErr !== null) {
    headingErrSum += Math.abs(hErr);
    headingErrN++;
  }
  for (const e of sim.events) {
    switch (e.type) {
      case 'lineFired':
        pressAt[e.hand] = s.time;
        break;
      case 'lineReleased': {
        const theta = (thetaBefore * 180) / Math.PI;
        releases.push({ theta, boost: e.boost, perfect: e.perfect, quality: e.quality, held: s.time - pressAt[e.hand], speed: s.speed, flowLevel: s.flowLevel });
        thetaBins[Math.max(0, Math.min(17, Math.floor((theta + 90) / 10)))]++;
        break;
      }
      case 'stumble':
        counts.stumble++;
        break;
      case 'wallrunStart':
        counts.wallrun++;
        break;
      case 'zip':
        counts.zip++;
        break;
      case 'slingshotLaunched':
        counts.sling++;
        slingSpeeds.push(e.speed);
        break;
      case 'diveStart':
        counts.dive++;
        break;
      case 'landed':
        counts.landed++;
        if (e.roll) counts.roll++;
        break;
      case 'nearMiss':
        counts.nearMiss++;
        break;
      case 'lineFizzled':
        counts.fizzle++;
        break;
      case 'leap':
        counts.leap++;
        break;
      case 'perched':
        counts.perched++;
        break;
      case 'wallJump':
        counts.wallJump++;
        break;
    }
  }
  sim.clearEvents();
}

// --- Report -------------------------------------------------------------------------------------
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const f1 = (x) => x.toFixed(1);
const meanSpeed = speedSum / steps;
const boosted = releases.filter((r) => r.boost > 0);
const perfects = releases.filter((r) => r.perfect);
const out = {
  bot: botName,
  assist,
  course: courseName,
  seed,
  seconds,
  tune,
  meanSpeed,
  maxSpeed,
  grounded: grounded / steps,
  courseSpeed: tracker.progress / seconds,
  laps: tracker.laps,
  lateralMean: lateralSum / steps,
  lateralMax,
  headingErrMean: headingErrSum / Math.max(1, headingErrN),
  respawns,
  meanFlow: flowSum / steps,
  flowTime,
  counts,
  slingSpeeds,
  releases: {
    n: releases.length,
    boosted: boosted.length,
    perfect: perfects.length,
    meanBoost: boosted.reduce((s, r) => s + r.boost, 0) / Math.max(1, boosted.length),
    totalBoost: boosted.reduce((s, r) => s + r.boost, 0),
    meanHeld: releases.reduce((s, r) => s + r.held, 0) / Math.max(1, releases.length),
    thetaBins,
  },
  modeTime,
  modeSpeed: Object.fromEntries(Object.entries(modeSpeed).map(([m, v]) => [m, v / modeTime[m]])),
  energy: Object.fromEntries(causes.map((c) => [c, ledger[c]])),
  energyByMode: byMode,
  speedBins: speedBins.map((n) => n / steps),
  altBins: altBins.map((n) => n / steps),
};

if (args.json) {
  console.log(JSON.stringify(out, null, 2));
} else {
  console.log(`${botName} on ${courseName} (${course.length.toFixed(0)} m), ${assist}, seed ${seed}, ${seconds} s${Object.keys(tune).length ? ', tune ' + JSON.stringify(tune) : ''}`);
  console.log(
    `  mean ${f1(meanSpeed)} m/s, max ${f1(maxSpeed)}, grounded ${pct(out.grounded)}, along the course ${f1(out.courseSpeed)} m/s (${out.laps.toFixed(2)} laps), ` +
      `off the course ${f1(out.lateralMean)} m mean / ${f1(lateralMax)} max, heading error ${f1(out.headingErrMean)}°, respawns ${respawns}`,
  );
  console.log(`  flow mean ${f1(out.meanFlow)}; time at levels 0–3: ${flowTime.map((t) => f1(t)).join(' / ')} s`);
  console.log(
    `  releases ${releases.length} (held ${out.releases.meanHeld.toFixed(2)} s mean), boosted ${boosted.length} (mean ${out.releases.meanBoost.toFixed(2)} m/s, total ${f1(out.releases.totalBoost)} m/s), perfect ${perfects.length}`,
  );
  console.log(`  release θ by 10° from −90°: ${thetaBins.join(' ')}`);
  console.log(`  events ${JSON.stringify(counts)}${slingSpeeds.length ? `; sling launch speeds ${slingSpeeds.map((v) => v.toFixed(0)).join(' ')}` : ''}`);
  console.log('  time by mode (s, mean speed):');
  for (const [m, t] of Object.entries(modeTime).sort((a, b) => b[1] - a[1])) console.log(`    ${m.padEnd(10)} ${f1(t).padStart(6)} s  ${pct(t / seconds).padStart(6)}  ${f1(out.modeSpeed[m]).padStart(5)} m/s`);
  console.log('  energy by cause (J/kg total, W/kg mean):');
  for (const c of causes.sort((a, b) => Math.abs(ledger[b]) - Math.abs(ledger[a]))) {
    if (Math.abs(ledger[c]) < 1) continue;
    const modes = byMode[c] ? Object.entries(byMode[c]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4).map(([m, v]) => `${m} ${v.toFixed(0)}`).join(', ') : '';
    console.log(`    ${c.padEnd(10)} ${ledger[c].toFixed(0).padStart(8)}  ${(ledger[c] / seconds).toFixed(1).padStart(7)} W/kg   (${modes})`);
  }
  console.log(`  speed by 10 m/s: ${out.speedBins.map((x) => pct(x)).join(' ')}`);
  console.log(`  height 0–5/5–15/15–30/30–60/60–100/100+ m: ${out.altBins.map((x) => pct(x)).join(' ')}`);
}

/** Signed angle (deg) from the horizontal velocity to the direction to `goal`, positive to the left. */
function signedHeading(s, goal) {
  const e = headingError(s, goal);
  if (e === null) return null;
  const up = s.up;
  const v = s.velocity;
  const gx = goal.x - s.position.x, gy = goal.y - s.position.y, gz = goal.z - s.position.z;
  // left = up × v; sign of (goal · left)
  const lx = up.y * v.z - up.z * v.y, ly = up.z * v.x - up.x * v.z, lz = up.x * v.y - up.y * v.x;
  return gx * lx + gy * ly + gz * lz >= 0 ? e : -e;
}

/** Angle (deg) between the horizontal velocity and the direction to `goal`; null when slow. */
function headingError(s, goal) {
  const up = s.up;
  const v = s.velocity;
  const vu = v.x * up.x + v.y * up.y + v.z * up.z;
  const fx = v.x - up.x * vu, fy = v.y - up.y * vu, fz = v.z - up.z * vu;
  const fl = Math.hypot(fx, fy, fz);
  if (fl < 3) return null;
  let gx = goal.x - s.position.x, gy = goal.y - s.position.y, gz = goal.z - s.position.z;
  const gu = gx * up.x + gy * up.y + gz * up.z;
  gx -= up.x * gu;
  gy -= up.y * gu;
  gz -= up.z * gu;
  const gl = Math.hypot(gx, gy, gz);
  if (gl < 1) return null;
  const c = (fx * gx + fy * gy + fz * gz) / (fl * gl);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

/** The modes' planner bot following a closed course (two laps of it as an open path). */
async function plannerFor(course) {
  const plannerMod = await imp('src/modes/bot/planner.ts');
  const pathMod = await imp('src/modes/bot/path.ts');
  const pts = [...course.points, ...course.points, course.points[0]];
  const path = new pathMod.CoursePath(pts);
  const proj = pathMod.newProjection();
  const goal = {
    name: 'follow',
    path,
    initial: 0,
    advance: (state) => state,
    value(s, _state, hint) {
      const pr = path.project(s.position, hint, 40, proj);
      let v = pr.along + 0.8 * (s.velocity.x * pr.tangent.x + s.velocity.y * pr.tangent.y + s.velocity.z * pr.tangent.z);
      v -= 1.0 * Math.max(0, pr.lateral - 12);
      const r = Math.hypot(s.position.x, s.position.y, s.position.z);
      v -= 0.4 * Math.max(0, r - chart.GROUND_RADIUS - 40);
      if (s.mode === 'stumbling') v -= 15;
      else if (s.mode === 'running' || s.mode === 'rolling') v -= 6;
      return v;
    },
    done: () => false,
  };
  return new plannerMod.PlannerBot({ goal });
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
