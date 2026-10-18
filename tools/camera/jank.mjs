#!/usr/bin/env node
/**
 * Camera jank, as numbers (M5): the camera rig behind D's bots on the real city, headless in Node,
 * driven the way the app drives it (`src/app/sim.ts`): render frames of a given length, the 120 Hz
 * steps that fall in each, the hero interpolated between the last two steps, the frame's events.
 *
 *   node tools/camera/jank.mjs [--seconds 90] [--runs masher:1,masher:2,skilled:1]
 *                              [--timing steady,uneven] [--compare <git-rev>] [--rev <git-rev>]
 *                              [--world 5150] [--course loop|lap] [--assist standard]
 *                              [--set key=value,...] [--no-collision]
 *                              [--json <file>] [--trace <file.csv>]
 *
 * `--rev` measures the rig as it was at a commit instead of the working tree's; `--compare` measures
 * both and prints them side by side. `--set` overrides numbers in the measured rig's `CAMERA` (for
 * sweeps and for switching one cause off at a time); `--no-collision` hands the rig a world its
 * rays never hit (the measures still see the real one). Frame timings: `steady` is 60 fps; `uneven` is a phone's
 * 50–70 fps with the odd 33 ms frame (seeded, so runs compare frame for frame).
 *
 * Per mode (swinging, airborne and diving, running and the other ground modes, wall-run, zip,
 * slingshot) and overall:
 * - the view's angular speed and acceleration about the camera's own axes (yaw: the picture pans
 *   sideways, pitch: up and down, roll: the horizon tilts), p95 and max;
 * - the camera's distance from the hero and how fast it changes: a "pop" is a jump, a frame where
 *   it changes faster than 40 m/s (a pull-in that has to catch up with a wall already between);
 *   "zoom" the share of frames where it changes faster than 8 m/s (smooth, but quick);
 * - where the hero (centre of mass) lands on screen, in normalised device coordinates for an
 *   iPhone held sideways (aspect 2.16): mean and spread, how fast it moves on screen, how often it
 *   leaves the safe middle (|x|, |y| ≤ 0.5) or the screen;
 * - how often a building, or a tree, is between the hero's chest and the camera; and how often a
 *   building comes within reach of the near plane's corners (the renderer's near plane: 0.1 m at
 *   street level, 0.2% of the altitude higher up), so the picture would cut into it;
 * - what the rig costs: microseconds of `update` per frame, mean and p99 (Node on this machine).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs(process.argv.slice(2));
const seconds = Number(args.seconds ?? 90);
const runs = String(args.runs ?? 'masher:1,masher:2,skilled:1')
  .split(',')
  .map((r) => {
    const [bot, seed] = r.split(':');
    return { bot, seed: Number(seed ?? 1) };
  });
const timingKinds = String(args.timing ?? 'steady,uneven').split(',');
const worldSeed = Number(args.world ?? 5150);
const courseName = args.course ?? 'loop';
const assist = args.assist ?? 'standard';
const ASPECT = 844 / 390;
const POP_RATE = 40;
const ZOOM_RATE = 8;

const { module: sim } = await runnerImport(resolve(root, 'src/sim/index.ts'));
const { module: chart } = await runnerImport(resolve(root, 'src/world/chart.ts'));
const { module: rngMod } = await runnerImport(resolve(root, 'src/core/rng.ts'));
const { module: worldSync } = await runnerImport(resolve(root, 'src/app/worldSync.ts'));

/** The rig to measure: the working tree's, or the one at a git revision (imports pointed back at src/). */
async function loadRig(rev) {
  if (!rev) return { name: 'current', CameraRig: sim.CameraRig, CAMERA: sim.CAMERA };
  const source = execFileSync('git', ['show', `${rev}:src/sim/camera.ts`], { cwd: root, encoding: 'utf8' });
  const simDir = resolve(root, 'src/sim');
  const fixed = source.replace(/from '(\.\.?\/[^']+)'/g, (_, p) => `from '${resolve(simDir, p)}'`);
  const dir = resolve(root, 'tmp/camera-jank');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `camera-${rev.replace(/[^\w.-]/g, '_')}.ts`);
  writeFileSync(file, fixed);
  const { module } = await runnerImport(file);
  return { name: rev, CameraRig: module.CameraRig, CAMERA: module.CAMERA };
}

/** `--set a=1,b=2` onto a rig's CAMERA table (a plain object at run time). */
function applySet(rig) {
  if (!args.set) return;
  for (const kv of String(args.set).split(',')) {
    const [k, v] = kv.split('=');
    if (!(k in rig.CAMERA)) throw new Error(`CAMERA has no ${k}`);
    rig.CAMERA[k] = Number(v);
  }
  rig.name += ` (${args.set})`;
}

const rigs = [];
if (args.compare) rigs.push(await loadRig(String(args.compare)));
rigs.push(await loadRig(args.rev ? String(args.rev) : null));
applySet(rigs[rigs.length - 1]);

const t0 = performance.now();
const world = worldSync.buildWorldSync(worldSeed);
console.log(`world ${worldSeed}: built in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
const query = world.query;
const noHits = { raycast: () => false, collideSphere: () => 0, groundAt: (p, out) => query.groundAt(p, out), anchorFeaturesNear: () => 0 };
const rigWorld = args['no-collision'] ? noHits : query;

const COURSES = {
  loop: { points: sim.CITY_LOOP, start: sim.CITY_LOOP_START },
  lap: { points: sim.AVENUE_LAP, start: [sim.AVENUE_LAP[0][0], 0] },
};
const def = COURSES[courseName];
const course = sim.courseFromChart(courseName, def.points);
const spawn = sim.chartSpawn(def.start[0], def.start[1]);
const tmpChart = { x: 0, y: 0, z: 0 };
const inBounds = (p) => Math.abs(chart.localToChart(p.x, p.y, p.z, tmpChart).z) < 318;

const BUCKET = {
  swinging: 'swing',
  airborne: 'air',
  diving: 'air',
  running: 'ground',
  rolling: 'ground',
  stumbling: 'ground',
  perched: 'ground',
  waterRun: 'ground',
  wallrun: 'wallrun',
  zipping: 'zip',
  slingshot: 'sling',
};
const BUCKETS = ['all', 'swing', 'air', 'ground', 'wallrun', 'zip', 'sling'];

function frameTimes(kind, seed) {
  if (kind === 'steady') return () => 1 / 60;
  const rng = new rngMod.Rng(0x5eed + seed * 7919);
  return () => (rng.chance(0.02) ? 1 / 30 : rng.range(1 / 70, 1 / 50));
}

function newStats() {
  return {
    frames: 0,
    time: 0,
    yawRate: [],
    pitchRate: [],
    rollRate: [],
    yawAcc: [],
    pitchAcc: [],
    rollAcc: [],
    dist: [],
    distRate: [],
    pops: 0,
    zoom: 0,
    ndcX: [],
    ndcY: [],
    screenSpeed: [],
    outSafe: 0,
    offScreen: 0,
    occBuilding: 0,
    occTree: 0,
    clip: 0,
    cost: [],
  };
}

const hit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, distance: 0, surface: 'ground', objectId: -1 };
const contacts = Array.from({ length: 4 }, () => ({ point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, depth: 0, surface: 'wall', objectId: -1 }));
const TREES = 1_000_000;

function measureRun(Rig, runDef, timingKind, trace) {
  const s = new sim.Simulation(query, { assist, spawn });
  const bot = runDef.bot === 'masher' ? new sim.MasherBot({ seed: runDef.seed }) : new sim.SkilledBot({ course, seed: runDef.seed });
  const rig = new Rig(rigWorld);
  rig.reset(s.snapshot);
  const nextDt = frameTimes(timingKind, runDef.seed);
  const stats = Object.fromEntries(BUCKETS.map((b) => [b, newStats()]));
  const SIM_DT = sim.SIM_DT;
  let game = 0;
  let outside = 0;
  let skip = 2;
  let prev = null;
  const H = { x: 0, y: 0, z: 0 };
  while (game < seconds) {
    const dt = nextDt();
    game += dt;
    s.clearEvents();
    let respawned = false;
    while (s.time + SIM_DT <= game + 1e-9) {
      bot.act(s);
      s.step();
      outside = inBounds(s.player.p) ? 0 : outside + SIM_DT;
      if (outside > 3) {
        for (const hand of ['left', 'right']) if (s.player.handDown(hand)) s.pushInput({ hand, kind: 'release', time: s.inputClockNow() });
        s.spawn(spawn.position, spawn.heading);
        outside = 0;
        respawned = true;
      }
    }
    const alpha = Math.min(1, Math.max(0, (game - s.time) / SIM_DT));
    if (respawned) {
      rig.reset(s.snapshot);
      skip = 2;
      prev = null;
    }
    const c0 = performance.now();
    const pose = rig.update(dt, s.previous, s.snapshot, alpha, s.events);
    const cost = (performance.now() - c0) * 1000;
    const a = s.previous.position;
    const b = s.snapshot.position;
    H.x = a.x + (b.x - a.x) * alpha;
    H.y = a.y + (b.y - a.y) * alpha;
    H.z = a.z + (b.z - a.z) * alpha;
    const cur = frameMeasures(pose, H);
    if (skip > 0) {
      skip--;
      prev = cur;
      continue;
    }
    const bucket = BUCKET[s.snapshot.mode] ?? 'air';
    for (const key of ['all', bucket]) {
      accumulate(stats[key], cur, prev, dt);
      stats[key].cost.push(cost);
    }
    if (trace) trace.push([runDef.bot + runDef.seed, timingKind, game.toFixed(4), s.snapshot.mode, ...['yaw', 'pitch', 'roll'].map((k) => (cur.rate ? cur.rate[k] : 0).toFixed(2)), cur.dist.toFixed(3), cur.ndcX.toFixed(3), cur.ndcY.toFixed(3), cur.occ].join(','));
    prev = cur;
    // Rates need the previous frame's basis: keep the current one for the next frame.
  }
  return stats;

  function frameMeasures(pose, hero) {
    const P = pose.position;
    const f = norm(sub(pose.target, P));
    const r = norm(cross(f, pose.up));
    const u = cross(r, f);
    const d = sub(hero, P);
    const dist = Math.hypot(d.x, d.y, d.z);
    const z = dot(d, f);
    const t = Math.tan((pose.fov * Math.PI) / 360);
    const ndcX = z > 0.05 ? dot(d, r) / (z * t * ASPECT) : 9;
    const ndcY = z > 0.05 ? dot(d, u) / (z * t) : 9;
    // Between the hero's chest and the camera (from the hero's side, so a camera inside a building
    // counts too: the ray meets the building's outside first).
    const up = norm({ x: hero.x, y: hero.y, z: hero.z });
    const chest = { x: hero.x + up.x * 0.3, y: hero.y + up.y * 0.3, z: hero.z + up.z * 0.3 };
    const toCam = sub(P, chest);
    const len = Math.hypot(toCam.x, toCam.y, toCam.z);
    let occ = '';
    if (len > 0.3 && query.raycast(chest, norm(toCam), len - 0.05, hit)) {
      occ = hit.surface === 'tree' || hit.objectId >= TREES ? 'tree' : hit.surface === 'ground' || hit.surface === 'terrain' || hit.surface === 'water' ? 'ground' : 'building';
    }
    let clip = false;
    const near = Math.min(2, Math.max(0.1, (Math.hypot(P.x, P.y, P.z) - 700) * 0.002));
    const corner = near * Math.sqrt(1 + t * t * (1 + ASPECT * ASPECT));
    const n = query.collideSphere(P, corner, contacts);
    for (let i = 0; i < n; i++) if (contacts[i].objectId < TREES && contacts[i].surface !== 'tree') clip = true;
    return { f, r, u, dist, ndcX, ndcY, occ, clip, rate: null };
  }

  function accumulate(st, cur, prev, dt) {
    st.frames++;
    st.time += dt;
    st.dist.push(cur.dist);
    st.ndcX.push(cur.ndcX);
    st.ndcY.push(cur.ndcY);
    if (Math.abs(cur.ndcX) > 0.5 || Math.abs(cur.ndcY) > 0.5) st.outSafe++;
    if (Math.abs(cur.ndcX) > 1 || Math.abs(cur.ndcY) > 1) st.offScreen++;
    if (cur.occ === 'building') st.occBuilding++;
    else if (cur.occ === 'tree') st.occTree++;
    if (cur.clip) st.clip++;
    if (!prev) return;
    // Angular velocity about the previous frame's camera axes (small per-frame rotations).
    const rate = cur.rate ?? {
      yaw: (Math.asin(clamp1(dot(cur.f, prev.r))) * 180) / Math.PI / dt,
      pitch: (Math.asin(clamp1(dot(cur.f, prev.u))) * 180) / Math.PI / dt,
      roll: (Math.asin(clamp1(dot(cur.r, prev.u))) * 180) / Math.PI / dt,
      dt,
    };
    cur.rate = rate;
    st.yawRate.push(Math.abs(rate.yaw));
    st.pitchRate.push(Math.abs(rate.pitch));
    st.rollRate.push(Math.abs(rate.roll));
    if (prev.rate) {
      const h = (dt + prev.rate.dt) / 2;
      st.yawAcc.push(Math.abs(rate.yaw - prev.rate.yaw) / h);
      st.pitchAcc.push(Math.abs(rate.pitch - prev.rate.pitch) / h);
      st.rollAcc.push(Math.abs(rate.roll - prev.rate.roll) / h);
    }
    const dd = Math.abs(cur.dist - prev.dist) / dt;
    st.distRate.push(dd);
    const popNow = dd > POP_RATE;
    if (popNow && !prev.pop) st.pops++;
    cur.pop = popNow;
    if (dd > ZOOM_RATE) st.zoom++;
    if (prev.ndcX < 5 && cur.ndcX < 5) st.screenSpeed.push(Math.hypot(cur.ndcX - prev.ndcX, cur.ndcY - prev.ndcY) / dt);
  }
}

function merge(into, from) {
  for (const k of Object.keys(into)) {
    if (Array.isArray(into[k])) for (const v of from[k]) into[k].push(v);
    else into[k] += from[k];
  }
}

function pct(a, q) {
  if (a.length === 0) return NaN;
  const s = Float64Array.from(a).sort();
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}
function mean(a) {
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
}
function sd(a) {
  const m = mean(a);
  return a.length ? Math.sqrt(a.reduce((x, y) => x + (y - m) * (y - m), 0) / a.length) : NaN;
}

function summarise(st, totalTime) {
  return {
    share: st.time / totalTime,
    seconds: st.time,
    yawRate: [pct(st.yawRate, 0.95), pct(st.yawRate, 1)],
    pitchRate: [pct(st.pitchRate, 0.95), pct(st.pitchRate, 1)],
    rollRate: [pct(st.rollRate, 0.95), pct(st.rollRate, 1)],
    yawAcc: [pct(st.yawAcc, 0.95), pct(st.yawAcc, 1)],
    pitchAcc: [pct(st.pitchAcc, 0.95), pct(st.pitchAcc, 1)],
    rollAcc: [pct(st.rollAcc, 0.95), pct(st.rollAcc, 1)],
    dist: [pct(st.dist, 0.05), pct(st.dist, 0.5), pct(st.dist, 0.95)],
    distRate: [pct(st.distRate, 0.95), pct(st.distRate, 1)],
    popsPerMin: st.time > 0 ? (st.pops / st.time) * 60 : 0,
    zoom: st.frames ? st.zoom / st.frames : 0,
    heroX: [mean(st.ndcX.filter((x) => x < 5)), sd(st.ndcX.filter((x) => x < 5))],
    heroY: [mean(st.ndcY.filter((x) => x < 5)), sd(st.ndcY.filter((x) => x < 5))],
    screenSpeed: [pct(st.screenSpeed, 0.95), pct(st.screenSpeed, 1)],
    outSafe: st.frames ? st.outSafe / st.frames : 0,
    offScreen: st.frames ? st.offScreen / st.frames : 0,
    occBuilding: st.frames ? st.occBuilding / st.frames : 0,
    occTree: st.frames ? st.occTree / st.frames : 0,
    clip: st.frames ? st.clip / st.frames : 0,
    cost: [mean(st.cost), pct(st.cost, 0.99)],
  };
}

const results = [];
const trace = args.trace ? ['run,timing,t,mode,yaw,pitch,roll,dist,ndcX,ndcY,occ'] : null;
for (const rig of rigs) {
  for (const timingKind of timingKinds) {
    const total = Object.fromEntries(BUCKETS.map((b) => [b, newStats()]));
    const a = performance.now();
    for (const runDef of runs) {
      const st = measureRun(rig.CameraRig, runDef, timingKind, rig === rigs[rigs.length - 1] ? trace : null);
      for (const b of BUCKETS) merge(total[b], st[b]);
    }
    const all = total.all.time;
    const rows = Object.fromEntries(BUCKETS.map((b) => [b, summarise(total[b], all)]));
    results.push({ rig: rig.name, timing: timingKind, runs: runs.map((r) => `${r.bot}:${r.seed}`), seconds, rows, wallMs: performance.now() - a });
  }
}

for (const res of results) print(res);
if (rigs.length > 1) printComparison();
if (args.json) writeFileSync(resolve(String(args.json)), JSON.stringify(results, null, 1));
if (trace) writeFileSync(resolve(String(args.trace)), trace.join('\n') + '\n');

function print(res) {
  console.log(`\n=== rig ${res.rig}, ${res.timing} frames: ${res.runs.join(' ')}, ${res.seconds} s each (${(res.wallMs / 1000).toFixed(1)} s)`);
  console.log('mode     time  | view deg/s p95/max: yaw      pitch     roll    | deg/s² p95/max: yaw         pitch        roll');
  for (const b of BUCKETS) {
    const r = res.rows[b];
    if (!r.seconds) continue;
    console.log(
      `${b.padEnd(8)} ${pctStr(r.share).padStart(5)} | ${pair(r.yawRate)} ${pair(r.pitchRate)} ${pair(r.rollRate)} | ${pair(r.yawAcc, 12)} ${pair(r.pitchAcc, 12)} ${pair(r.rollAcc, 12)}`,
    );
  }
  console.log('mode     | dist p5/50/95   |dD/dt| p95/max pops/min zoom  | hero x mean/sd  y mean/sd   speed p95/max  out-safe off   | occluded bld  tree  clip  | µs mean/p99');
  for (const b of BUCKETS) {
    const r = res.rows[b];
    if (!r.seconds) continue;
    console.log(
      `${b.padEnd(8)} | ${r.dist.map((x) => x.toFixed(1)).join('/').padEnd(15)} ${pair(r.distRate)} ${r.popsPerMin.toFixed(1).padStart(6)} ${pctStr(r.zoom).padStart(6)} | ${pair(r.heroX, 12, 2)} ${pair(r.heroY, 12, 2)} ${pair(r.screenSpeed, 12, 2)} ${pctStr(r.outSafe).padStart(6)} ${pctStr(r.offScreen).padStart(5)} | ${pctStr(r.occBuilding).padStart(9)} ${pctStr(r.occTree).padStart(5)} ${pctStr(r.clip).padStart(5)} | ${pair(r.cost)}`,
    );
  }
}

function printComparison() {
  console.log(`\n=== before (${rigs[0].name}) → after (${rigs[rigs.length - 1].name})`);
  for (const timingKind of timingKinds) {
    const before = results.find((r) => r.rig === rigs[0].name && r.timing === timingKind);
    const after = results.find((r) => r.rig === rigs[rigs.length - 1].name && r.timing === timingKind);
    console.log(`-- ${timingKind}`);
    console.log('mode     yaw°/s p95   pitch°/s p95  roll°/s p95  yaw°/s² p95    pitch°/s² p95  roll°/s² p95   pops/min      zoom %        hero y sd    out-safe %    occ bld %     clip %');
    for (const b of BUCKETS) {
      const x = before.rows[b];
      const y = after.rows[b];
      if (!x.seconds) continue;
      const c = (f, d = 0) => `${f(x).toFixed(d)}→${f(y).toFixed(d)}`.padEnd(13);
      console.log(
        `${b.padEnd(8)} ${c((r) => r.yawRate[0])} ${c((r) => r.pitchRate[0])} ${c((r) => r.rollRate[0])} ${c((r) => r.yawAcc[0])}  ${c((r) => r.pitchAcc[0])}  ${c((r) => r.rollAcc[0])}  ${c((r) => r.popsPerMin, 1)} ${c((r) => r.zoom * 100, 1)} ${c((r) => r.heroY[1], 2)} ${c((r) => r.outSafe * 100, 1)} ${c((r) => r.occBuilding * 100, 1)} ${c((r) => r.clip * 100, 1)}`,
      );
    }
  }
}

function pair(p, w = 9, d = 0) {
  return `${p[0].toFixed(d)}/${p[1].toFixed(d)}`.padEnd(w);
}
function pctStr(x) {
  return `${(x * 100).toFixed(1)}%`;
}
function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function norm(a) {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}
function clamp1(x) {
  return Math.max(-1, Math.min(1, x));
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
