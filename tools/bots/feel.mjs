#!/usr/bin/env node
/**
 * What a swing feels like, in numbers and as a drawing: the real city, the stick and one button, played
 * the way a thumb plays it (through the shell's own adapter, so "up" is where the camera looks).
 *
 * The question it answers is whether what moves the car is what the player sees. Everything that acts on
 * the car besides gravity and drag is split into the part along the line that is drawn (its pull) and the
 * rest. A rope can only pull: a push away from the anchor, or a shove square to the line, is the game's
 * hand on the car, and reads as being on rails.
 *
 *   node tools/bots/feel.mjs [--play street|corner|lean|glide|launch|zip|all] [--thumb plain|timed|hold|cue]
 *                            [--runs 12] [--seconds 14] [--speed 20] [--height 22]
 *                            [--hold 1.0] [--gap 0.5] [--assist standard] [--tune key=value,...]
 *                            [--draw dir] [--trace] [--json] [--brief] [--from 0] [--record dir]
 *
 * Plays:
 *   street  along a street with the stick held up it
 *   corner  along a street, then the stick to the side for the next street that way
 *   lean    along a street, the stick held 45° to one side for one swing
 *   glide   thrown from a height with nothing held but the stick, square to the way
 *   launch  from a standstill on the road: hold, swing, go
 *   zip     along a street at walking height for a swing, the button only ever tapped
 * `--camera` adds what the camera makes of it.
 * `--where name,…` keeps to streets of these districts or kinds (ring, radial, downtown, oldtown, …).
 * Thumbs:
 *   plain   holds for `--hold` seconds, lets go for `--gap`, whatever happens (a first-time player)
 *   timed   takes hold once it falls, lets go on the way up (someone who has the hang of it)
 *   hold    never lets go of the button
 *   cue     lets go when the game says now, takes hold again at the top (someone who is good at it)
 *
 * `--draw dir` writes a drawing of each run (from above and from the side) as SVG. `--record dir` writes the
 * thumbs of each run, which `tools/scripts/replay.mjs` plays again in the game itself, to look at.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const next = process.argv[i + 1];
  if (next === undefined || next.startsWith('--')) args[a.slice(2)] = true;
  else args[a.slice(2)] = process.argv[++i];
}
const plays = !args.play || args.play === 'all' ? ['street', 'corner', 'lean', 'glide', 'launch', 'zip'] : String(args.play).split(',');
const thumbs = String(args.thumb ?? 'plain,timed,hold').split(',');
const runs = Number(args.runs ?? 12);
const seconds = Number(args.seconds ?? 14);
const speed0 = Number(args.speed ?? 20);
const height0 = Number(args.height ?? 22);
const HOLD = Number(args.hold ?? 1.0);
const GAP = Number(args.gap ?? 0.5);
const assist = args.assist ?? 'standard';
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
const [worldSync, chart, route, simApp, game] = await Promise.all([imp('src/app/worldSync.ts'), imp('src/world/chart.ts'), imp('src/world/content/route.ts'), imp('src/app/sim.ts'), imp('src/contracts/game.ts')]);
const { query, layout } = worldSync.buildWorldSync(5150);

const FRAME = 1 / 60;
const DEG = Math.PI / 180;
const v3 = () => ({ x: 0, y: 0, z: 0 });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.sqrt(dot(a, a));

// --- Where to play -----------------------------------------------------------------------------------

/** Long straight stretches of street, spread round the city: { line, from, length }. */
const stretches = [];
const where = args.where ? String(args.where).split(',') : null;
for (const s of layout.streets) {
  if (where && !where.includes(s.role) && !where.includes(s.district)) continue;
  const total = route.chartLength(s.points);
  // A district that was asked for is taken as it is, bends and all.
  const stretch = where ? 110 : 160;
  for (let from = 20; from + stretch < total; from += where ? 120 : 220) {
    const a = route.pointAlong(s.points, from);
    let straight = true;
    for (let d = 0; d <= stretch && straight; d += 20) {
      const b = route.pointAlong(s.points, from + d);
      if (a.dx * b.dx + a.dz * b.dz < Math.cos((where ? 60 : 14) * DEG)) straight = false;
    }
    if (straight) stretches.push({ line: s.points, id: s.id, from, role: s.role, width: s.width });
  }
}
/** Junctions with a street off to a side at about a right angle and a straight run up to them. */
const graph = route.streetGraph(layout);
const along = (line, x, z) => {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l)));
    best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
  }
  return best;
};
const turnFrom = (a, b) => (Math.atan2(b[0] * a[1] - b[1] * a[0], a[0] * b[0] + a[1] * b[1]) * 180) / Math.PI;
const junctions = [];
graph.nodes.forEach((node, n) => {
  if (node.edges.length < 3) return;
  for (const ein of node.edges) {
    const [ox, oz] = route.leaveDirection(graph, ein, n);
    const dir = [-ox, -oz];
    let ok = true;
    for (let d = 20; d <= 120 && ok; d += 20) ok = along(graph.edges[ein].line.points, node.x + ox * d, node.z + oz * d) < 6;
    if (!ok) continue;
    for (const eout of node.edges) {
      if (eout === ein) continue;
      const out = route.leaveDirection(graph, eout, n);
      const turn = turnFrom(dir, out);
      if (Math.abs(turn) < 65 || Math.abs(turn) > 115) continue;
      let far = true;
      for (let d = 20; d <= 60 && far; d += 20) far = along(graph.edges[eout].line.points, node.x + out[0] * d, node.z + out[1] * d) < 6;
      if (far) junctions.push({ x: node.x, z: node.z, dir, out, turn, line: graph.edges[eout].line.points });
    }
  }
});
/** A fixed, well-mixed order, so the first few are all over the city. */
const mix = (x, z, k) => {
  let h = Math.imul(Math.round(x * 10) ^ Math.imul(Math.round(z * 10) + 100000, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(k, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
if (!stretches.length) {
  console.error(`no street of ${args.where} is long enough; there are ${[...new Set(layout.streets.map((s) => s.district ?? s.role))].join(', ')}`);
  process.exit(1);
}
stretches.sort((a, b) => mix(a.line[0][0] + a.from, a.line[0][1], 1) - mix(b.line[0][0] + b.from, b.line[0][1], 1));
junctions.sort((a, b) => mix(a.x, a.z, Math.round(a.turn)) - mix(b.x, b.z, Math.round(b.turn)));

// --- Playing ------------------------------------------------------------------------------------------

const chartAt = (p) => chart.localToChart(p.x, p.y, p.z, v3());
const local = (x, h, z) => chart.chartToLocal(x, h, z, v3());
/** The chart direction (dx, dz) at chart (x, z) as a planet-local unit tangent. */
const toLocal = (x, z, dx, dz) => {
  const f = chart.frameAt(x, z, chart.newFrame());
  const out = { x: f.east.x * dx + f.south.x * dz, y: f.east.y * dx + f.south.y * dz, z: f.east.z * dx + f.south.z * dz };
  const l = len(out);
  return { x: out.x / l, y: out.y / l, z: out.z / l };
};

const settings = { ...(game.DEFAULT_SETTINGS ?? {}), assist, cameraShake: false, reduceMotion: false };

/** A run: the shell's simulation and camera, a thumb on the stick and one on the button, and a record of it all. */
class Run {
  constructor(name, x, z, dx, dz, height, speed) {
    this.name = name;
    this.adapter = new simApp.SimAdapter(query, { position: local(x, height, z), heading: toLocal(x, z, dx, dz) }, settings);
    this.adapter.setControls('stick');
    this.sim = this.adapter.sim;
    Object.assign(this.sim.tuning, tune);
    const h = toLocal(x, z, dx, dz);
    this.sim.player.standing = false;
    this.sim.player.v.x = h.x * speed;
    this.sim.player.v.y = h.y * speed;
    this.sim.player.v.z = h.z * speed;
    this.sim.writeSnapshot(this.sim.snapshot);
    this.sim.writeSnapshot(this.sim.previous);
    this.adapter.rig.reset(this.sim.snapshot);
    this.input = game.newInputFrame();
    /** What it takes to play the run again in the game itself (tools/scripts/replay.mjs). */
    const at = this.sim.player;
    this.tape = { name, position: { ...at.p }, heading: { ...h }, velocity: { ...at.v }, frames: [] };
    this.now = 0;
    this.rows = [];
    this.events = [];
    this.down = false;
    // Every step is written down, not every frame.
    const step = this.sim.step.bind(this.sim);
    const pv = v3();
    this.sim.step = () => {
      const p = this.sim.player;
      pv.x = p.v.x;
      pv.y = p.v.y;
      pv.z = p.v.z;
      const n = this.sim.events.length;
      step();
      this.record(pv, this.sim.events.slice(n));
    };
  }

  get t() {
    return this.sim.time;
  }

  record(pv, events) {
    const p = this.sim.player;
    const dt = 1 / 120;
    const up = p.up;
    const T = this.sim.tuning;
    const s = len(p.v);
    const k = T.gravity / (T.flySpeed * T.flySpeed);
    // What acts besides gravity and drag.
    const f = { x: (p.v.x - pv.x) / dt + up.x * T.gravity + k * s * p.v.x, y: (p.v.y - pv.y) / dt + up.y * T.gravity + k * s * p.v.y, z: (p.v.z - pv.z) / dt + up.z * T.gravity + k * s * p.v.z };
    const rope = p.left.attached ? p.left : p.right.attached ? p.right : null;
    let pull = 0;
    let other = 0;
    let anchor = null;
    let pivot = null;
    if (rope) {
      const u = { x: rope.anchor.x - p.p.x, y: rope.anchor.y - p.p.y, z: rope.anchor.z - p.p.z };
      const d = len(u) || 1;
      u.x /= d;
      u.y /= d;
      u.z /= d;
      pull = dot(f, u);
      other = Math.sqrt(Math.max(0, dot(f, f) - pull * pull));
      const a = chartAt(rope.anchor);
      const b = chartAt(rope.pivot);
      anchor = [a.x, a.y, a.z, d];
      pivot = [b.x, b.y, b.z, rope.length];
    }
    const c = chartAt(p.p);
    const vu = dot(p.v, up);
    const c2 = chartAt({ x: p.p.x + p.v.x * 0.01, y: p.p.y + p.v.y * 0.01, z: p.p.z + p.v.z * 0.01 });
    this.rows.push({
      t: this.sim.time, x: c.x, h: p.altitude, y: c.y, z: c.z, v: s, vu, dir: Math.atan2(c2.z - c.z, c2.x - c.x),
      f: len(f), fx: f, pull, other, hand: rope ? rope.hand : null, anchor, pivot, tension: rope ? rope.tension : 0, supported: p.supported, wall: p.wallContact, mode: p.mode,
    });
    for (const e of events) if (e.type !== 'footstep') this.events.push({ t: this.sim.time, i: this.rows.length - 1, ...e });
  }

  /** One frame of play: the stick as the screen has it, the button up or down. */
  frame(stickX, stickY, down) {
    this.now += FRAME * 1000;
    this.tape.frames.push([Number(stickX.toFixed(4)), Number(stickY.toFixed(4)), down ? 1 : 0]);
    const i = this.input;
    i.stick.x = stickX;
    i.stick.y = stickY;
    i.stick.active = stickX !== 0 || stickY !== 0;
    i.actions.length = 0;
    if (down !== this.down) i.actions.push({ kind: down ? 'press' : 'release', time: this.now - 1 });
    i.action.down = down;
    this.down = down;
    this.adapter.advance(i, FRAME, this.now);
    if (args.camera) this.see();
  }

  /** What the camera shows this frame: how wide, which way, and where in the picture the car is. */
  see() {
    const pose = this.adapter.rig.pose;
    const p = this.sim.snapshot.position;
    const norm = (a) => {
      const l = len(a) || 1;
      return { x: a.x / l, y: a.y / l, z: a.z / l };
    };
    const minus = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
    const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
    const f = norm(minus(pose.target, pose.position));
    const right = norm(cross(f, pose.up));
    const top = cross(right, f);
    const up = norm(p);
    const to = minus(p, pose.position);
    const tan = Math.tan((pose.fov / 2) * DEG);
    const flat = norm(cross(f, up));
    const c = chartAt(pose.position);
    const c2 = chartAt({ x: pose.position.x + f.x, y: pose.position.y + f.y, z: pose.position.z + f.z });
    (this.views ??= []).push({
      fov: pose.fov, pitch: Math.asin(dot(f, up)) / DEG, roll: Math.atan2(dot(cross(flat, right), f), dot(flat, right)) / DEG, yaw: Math.atan2(c2.z - c.z, c2.x - c.x) / DEG,
      x: dot(to, right) / dot(to, f) / tan / 2.16, y: dot(to, top) / dot(to, f) / tan, d: len(to),
    });
  }

  /** The stick that points along chart direction (dx, dz) as the camera stands now. */
  aim(dx, dz, amount = 1) {
    const pose = this.adapter.rig.pose;
    const s = this.sim.snapshot;
    const up = s.up;
    const fw = { x: pose.target.x - pose.position.x, y: pose.target.y - pose.position.y, z: pose.target.z - pose.position.z };
    const u = dot(fw, up);
    fw.x -= up.x * u;
    fw.y -= up.y * u;
    fw.z -= up.z * u;
    const l = len(fw) || 1;
    fw.x /= l;
    fw.y /= l;
    fw.z /= l;
    const right = { x: fw.y * up.z - fw.z * up.y, y: fw.z * up.x - fw.x * up.z, z: fw.x * up.y - fw.y * up.x };
    const c = chartAt(s.position);
    const w = toLocal(c.x, c.z, dx, dz);
    const x = dot(w, right);
    const y = dot(w, fw);
    const m = Math.hypot(x, y) || 1;
    return [(x / m) * amount, (y / m) * amount];
  }
}

/** The button thumb. */
function thumb(kind) {
  let next = 0;
  let down = false;
  let since = 0;
  let wanted = 0;
  return (run) => {
    const t = run.t;
    const s = run.sim.snapshot;
    if (kind === 'hold') return true;
    if (kind === 'plain') {
      if (t >= next) {
        down = !down;
        next = t + (down ? HOLD : GAP);
      }
      return down;
    }
    // timed, cue: sees a thing, and the thumb follows 0.12 s later.
    const climb = s.velocity.x * s.up.x + s.velocity.y * s.up.y + s.velocity.z * s.up.z;
    if (kind === 'cue') {
      const told = run.events.findLast((e) => e.type === 'swingSweet' || e.type === 'lineAttached' || e.type === 'lineReleased');
      const want = down ? !(told?.type === 'swingSweet' && t - told.t > 0.14) : climb < 1 && t - since > 0.3;
      if (want !== down) {
        down = want;
        since = t;
      }
      return down;
    }
    // Into a turn: off a line on the wrong side, straight on to the next, and held until it faces the way.
    const turning = Math.abs(run.input.stick.x) > 0.5;
    const hand = s.left.active ? 'left' : s.right.active ? 'right' : null;
    const wrong = turning && hand !== null && (hand === 'left') === (run.input.stick.x > 0);
    const want = down
      ? !(t - since > 0.5 && ((s.mode === 'swinging' && s.swingAngle > 36 * DEG && climb > 0 && !turning) || wrong || t - since > 2.6))
      : (climb < -3 && t - since > 0.3) || (s.altitude < 7 && climb < 1) || s.supported || turning;
    if (want !== down) {
      if (wanted === 0) wanted = t + 0.12;
      if (t >= wanted) {
        down = want;
        since = t;
        wanted = 0;
      }
    } else wanted = 0;
    return down;
  };
}

/** The stick thumb that keeps to a street: at a point some way down it, a little late and not very exact. */
function follow(line, from) {
  let at = from;
  let stick = [0, 1];
  let next = 0;
  return (run) => {
    if (run.t < next) return stick;
    next = run.t + 0.1;
    const c = chartAt(run.sim.snapshot.position);
    let best = Infinity;
    for (let s = at - 10; s < at + 40; s += 2) {
      const p = route.pointAlong(line, s);
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d < best) {
        best = d;
        at = s;
      }
    }
    const to = route.pointAlong(line, at + 45);
    stick = run.aim(to.x - c.x, to.z - c.z);
    // Within a few degrees of straight up, a thumb is straight up.
    if (Math.abs(stick[0]) < 0.12) stick = [0, 1];
    return stick;
  };
}

function playStreet(i, kind) {
  const s = stretches[i % stretches.length];
  const p = route.pointAlong(s.line, s.from);
  const run = new Run(`street-${kind}-${i}`, p.x, p.z, p.dx, p.dz, height0, speed0);
  const button = thumb(kind);
  const stick = follow(s.line, s.from);
  const end = route.chartLength(s.line) - 20;
  while (run.t < seconds) {
    const [x, y] = stick(run);
    run.frame(x, y, button(run));
    const c = run.rows[run.rows.length - 1];
    const last = route.pointAlong(s.line, end);
    if (c && Math.hypot(last.x - c.x, last.z - c.z) < 25) break;
  }
  run.line = s.line;
  return run;
}

function playCorner(i, kind) {
  const j = junctions[i % junctions.length];
  const back = 120;
  const run = new Run(`corner-${kind}-${i}`, j.x - j.dir[0] * back, j.z - j.dir[1] * back, j.dir[0], j.dir[1], height0, speed0);
  const button = thumb(kind);
  run.line = j.line;
  run.junction = j;
  let turned = 0;
  while (run.t < 14) {
    const c = chartAt(run.sim.snapshot.position);
    const ahead = (j.x - c.x) * j.dir[0] + (j.z - c.z) * j.dir[1];
    // The thumb goes over to the side street about a second before it.
    const speed = run.sim.snapshot.speed;
    let want = j.dir;
    if (ahead < Math.max(18, speed * 0.9) || turned) {
      if (!turned) turned = run.t;
      want = j.out;
      // Once round it: down the middle of it.
      const across = (c.x - j.x) * -j.out[1] + (c.z - j.z) * j.out[0];
      const down = (c.x - j.x) * j.out[0] + (c.z - j.z) * j.out[1];
      if (down > 0) want = [j.out[0] * 40 + j.out[1] * across, j.out[1] * 40 - j.out[0] * across];
      if (down > 90 || run.t - turned > 7) break;
    }
    const [x, y] = run.aim(want[0], want[1]);
    run.frame(x, y, button(run));
  }
  const c = chartAt(run.sim.snapshot.position);
  run.down = (c.x - j.x) * j.out[0] + (c.z - j.z) * j.out[1];
  run.across = along(j.line, c.x, c.z);
  run.turned = turned;
  return run;
}

function playLean(i, kind) {
  const s = stretches[i % stretches.length];
  const p = route.pointAlong(s.line, s.from);
  const run = new Run(`lean-${kind}-${i}`, p.x, p.z, p.dx, p.dz, height0, speed0);
  const side = i % 2 ? 1 : -1;
  run.line = s.line;
  while (run.t < 2.4) {
    const held = run.t > 0.2 && run.t < 1.5;
    run.frame(held ? side * Math.SQRT1_2 : 0, held ? Math.SQRT1_2 : 1, held);
  }
  return run;
}

function playGlide(i) {
  const s = stretches[i % stretches.length];
  const p = route.pointAlong(s.line, s.from + 60);
  const run = new Run(`glide-${i}`, p.x, p.z, p.dx, p.dz, 60, 26);
  run.line = s.line;
  while (run.t < 1.5) run.frame(i % 2 ? 1 : -1, 0, false);
  return run;
}

function playLaunch(i, kind) {
  const s = stretches[i % stretches.length];
  const p = route.pointAlong(s.line, s.from);
  const run = new Run(`launch-${kind}-${i}`, p.x, p.z, p.dx, p.dz, 1, 0);
  run.line = s.line;
  const stick = follow(s.line, s.from);
  const button = thumb('timed');
  while (run.t < 0.3) run.frame(0, 0, false);
  while (run.t < 9) {
    const [x, y] = stick(run);
    run.frame(x, y, run.t > 0.5 && button(run));
  }
  return run;
}

function playZip(i) {
  const s = stretches[i % stretches.length];
  const p = route.pointAlong(s.line, s.from);
  const run = new Run(`zip-${i}`, p.x, p.z, p.dx, p.dz, height0, 14);
  run.line = s.line;
  const stick = follow(s.line, s.from);
  while (run.t < 4.2) {
    const [x, y] = stick(run);
    // A tap a second, a tenth of a second long.
    run.frame(x, y, run.t > 0.3 && (run.t - 0.3) % 1 < 0.1);
  }
  return run;
}

// --- Measuring ----------------------------------------------------------------------------------------

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The swings of a run: from a line catching to its letting go. */
function swingsOf(run) {
  const out = [];
  let from = -1;
  for (let i = 0; i < run.rows.length; i++) {
    const r = run.rows[i];
    if (r.hand && from < 0) from = i;
    if ((!r.hand || i === run.rows.length - 1) && from >= 0) {
      if (i - from > 24) out.push([from, i - 1]);
      from = -1;
    }
  }
  return out;
}

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const q = (a, k) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(k * s.length))];
};
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '–');
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : '–');

function measure(runsOf) {
  const m = { held: [], air: [], dIn: [], length: [], vIn: [], vMax: [], vOut: [], low: [], high: [], climbOut: [], push: [], shove: [], shoveMax: [], pullMax: [], turn: [], airTurn: [], airSide: [], speed: [], alt: [], slack: [] };
  let ground = 0;
  let steps = 0;
  let stumbles = 0;
  let walls = 0;
  for (const run of runsOf) {
    const R = run.rows;
    for (const e of run.events) if (e.type === 'stumble') stumbles++;
    for (const r of R) {
      steps++;
      if (r.supported) ground++;
      if (r.mode === 'wallrun') walls++;
      m.speed.push(r.v);
      m.alt.push(r.h);
    }
    let last = -1;
    for (const [a, b] of swingsOf(run)) {
      let push = 0;
      let shove = 0;
      let shoveMax = 0;
      let pullMax = 0;
      let vMax = 0;
      let low = Infinity;
      let slack = 0;
      for (let i = a + 1; i <= b; i++) {
        const r = R[i];
        if (r.supported || r.wall) continue;
        push += Math.max(0, -r.pull) / 120;
        shove += r.other / 120;
        shoveMax = Math.max(shoveMax, r.other);
        pullMax = Math.max(pullMax, r.pull);
        vMax = Math.max(vMax, r.v);
        low = Math.min(low, r.h);
        if (r.pull < 2) slack++;
      }
      m.held.push((b - a) / 120);
      m.dIn.push(R[a].anchor[3]);
      m.length.push(R[b].pivot[3]);
      m.vIn.push(R[a].v);
      m.vMax.push(vMax);
      m.vOut.push(R[b].v);
      m.low.push(low);
      m.climbOut.push(Math.asin(Math.max(-1, Math.min(1, R[b].vu / Math.max(1e-6, R[b].v)))) / DEG);
      m.push.push(push);
      m.shove.push(shove);
      m.shoveMax.push(shoveMax);
      m.pullMax.push(pullMax);
      m.slack.push(slack / Math.max(1, b - a));
      m.turn.push(Math.abs(wrap(R[b].dir - R[a].dir)) / DEG);
      if (last >= 0 && a - last > 12) {
        m.air.push((a - last) / 120);
        m.airTurn.push(Math.abs(wrap(R[a].dir - R[last].dir)) / DEG);
        let side = 0;
        let top = 0;
        for (let i = last + 24; i < a; i++) {
          side = Math.max(side, R[i].supported || R[i].wall ? 0 : R[i].f);
          top = Math.max(top, R[i].h);
        }
        m.airSide.push(side);
        m.high.push(top);
      }
      last = b;
    }
  }
  return { m, ground: ground / Math.max(1, steps), stumbles, walls: walls / Math.max(1, steps) };
}

function report(title, runsOf) {
  const { m, ground, stumbles, walls } = measure(runsOf);
  const over = runsOf.flatMap((r) => r.events.filter((e) => e.type === 'lineReleased'));
  const ends = over.length;
  const good = over.filter((e) => e.perfect).length;
  if (args.brief) {
    const p = (a, k, digits = 0) => (Number.isFinite(q(a, k)) ? q(a, k).toFixed(digits) : '–');
    const three = (a, digits = 0) => `${p(a, 0.1, digits)}/${p(a, 0.5, digits)}/${p(a, 0.9, digits)}`;
    console.log(
      `${title.replace(' thumb', '').padEnd(24)} v ${f1(mean(m.speed))} held ${three(m.held, 1)} air ${three(m.air, 1)} vmax ${three(m.vMax)} low ${three(m.low)} high ${three(m.high)} climb ${three(m.climbOut)} pull ${three(m.pullMax)} push ${p(m.push, 0.9, 1)} shove ${three(m.shove)} (${three(m.shoveMax)}) turn ${three(m.turn)} air° ${p(m.airTurn, 0.9)} road ${(ground * 100).toFixed(0)}% walls ${(walls * 100).toFixed(0)}% stumbles ${stumbles}${stumbles ? ` (${runsOf.flatMap((r) => r.events.filter((e) => e.type === 'stumble').map((e) => `${r.name.split('-').pop()} at ${e.t.toFixed(1)}`)).join(', ')})` : ''} swings ${m.held.length} perfect ${good} of ${ends}`,
    );
    return m;
  }
  console.log(`\n${title}: ${runsOf.length} runs, ${m.held.length} swings, average speed ${f1(mean(m.speed))} m/s, on the road ${(ground * 100).toFixed(0)}%, on walls ${(walls * 100).toFixed(1)}%, stumbles ${stumbles}, perfect releases ${good} of ${ends}`);
  const row = (name, a, unit, digits = f1) => console.log(`  ${name.padEnd(46)} ${digits(q(a, 0.1)).padStart(7)} ${digits(q(a, 0.5)).padStart(7)} ${digits(q(a, 0.9)).padStart(7)}  ${unit}`);
  console.log(`  ${''.padEnd(46)} ${'10%'.padStart(7)} ${'half'.padStart(7)} ${'90%'.padStart(7)}`);
  row('held', m.held, 's', f2);
  row('in the air between', m.air, 's', f2);
  row('anchor from the car as it catches', m.dIn, 'm');
  row('line as it lets go', m.length, 'm');
  row('speed: caught at', m.vIn, 'm/s');
  row('speed: fastest', m.vMax, 'm/s');
  row('speed: let go at', m.vOut, 'm/s');
  row('climbing as it lets go', m.climbOut, '°');
  row('lowest point of the swing', m.low, 'm');
  row('highest point of the flight', m.high, 'm');
  row('strongest pull along the line', m.pullMax, 'm/s²');
  row('share of the swing with no pull', m.slack, '', f2);
  row('PUSHED AWAY from the anchor', m.push, 'm/s');
  row('SHOVED square to the line', m.shove, 'm/s');
  row('  hardest', m.shoveMax, 'm/s²');
  row('turned on the line', m.turn, '°');
  row('turned in the air', m.airTurn, '°');
  row('  hardest', m.airSide, 'm/s²');
  return m;
}

// --- Drawing ------------------------------------------------------------------------------------------

const lots = layout.lots.map((l) => l.outline);

/** The run from above over the city's lots, and from the side against the way travelled. */
function draw(run, dir) {
  const R = run.rows;
  const xs = R.map((r) => r.x);
  const zs = R.map((r) => r.z);
  const pad = 26;
  const x0 = Math.min(...xs) - pad;
  const x1 = Math.max(...xs) + pad;
  const z0 = Math.min(...zs) - pad;
  const z1 = Math.max(...zs) + pad;
  const W = 1500;
  const k = Math.min(W / (x1 - x0), 760 / (z1 - z0));
  const H = (z1 - z0) * k;
  const X = (x) => ((x - x0) * k).toFixed(1);
  const Z = (z) => ((z - z0) * k).toFixed(1);
  const colour = (r) => (r.hand === 'left' ? '#d8432f' : r.hand === 'right' ? '#2563c9' : '#777');
  let s = '';
  for (const o of lots) {
    if (!o.some(([x, z]) => x > x0 - 40 && x < x1 + 40 && z > z0 - 40 && z < z1 + 40)) continue;
    s += `<polygon points="${o.map(([x, z]) => `${X(x)},${Z(z)}`).join(' ')}" fill="#e6e1d6" stroke="#cfc8b8"/>`;
  }
  const path = (from, to, px, py) => {
    let d = '';
    for (let i = from; i <= to; i += 3) d += `${d ? 'L' : 'M'}${px(R[i])},${py(R[i])}`;
    return d;
  };
  // The way travelled, for the side view.
  const way = [0];
  for (let i = 1; i < R.length; i++) way.push(way[i - 1] + Math.hypot(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z));
  R.forEach((r, i) => (r.way = way[i]));
  const total = way[way.length - 1] + 30;
  const sk = Math.min(W / total, 9);
  const top = 62;
  const SH = top * sk;
  const S = (w) => ((w + 10) * sk).toFixed(1);
  const Y = (h) => (H + 30 + SH - h * sk).toFixed(1);
  s += `<rect x="0" y="${H + 30}" width="${W}" height="${SH + 24}" fill="#f7f6f2"/><line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="#444" stroke-width="2"/>`;
  for (let h = 10; h < top; h += 10) s += `<line x1="0" x2="${W}" y1="${Y(h)}" y2="${Y(h)}" stroke="#ddd"/><text x="4" y="${Y(h) - 3}" font-size="12" fill="#888">${h} m</text>`;
  // Lines to the anchors, every tenth of a second.
  for (let i = 0; i < R.length; i += 12) {
    const r = R[i];
    if (!r.anchor) continue;
    s += `<line x1="${X(r.x)}" y1="${Z(r.z)}" x2="${X(r.anchor[0])}" y2="${Z(r.anchor[2])}" stroke="${colour(r)}" stroke-opacity="0.28"/>`;
    // On the side view the anchor is as far ahead along the travel as it is.
    const ahead = (r.anchor[0] - r.x) * Math.cos(r.dir) + (r.anchor[2] - r.z) * Math.sin(r.dir);
    s += `<line x1="${S(r.way)}" y1="${Y(r.h)}" x2="${S(r.way + ahead)}" y2="${Y(r.anchor[1])}" stroke="${colour(r)}" stroke-opacity="0.28"/>`;
  }
  let from = 0;
  for (let i = 1; i <= R.length; i++) {
    if (i < R.length && R[i].hand === R[from].hand) continue;
    s += `<path d="${path(from, Math.min(i, R.length - 1), (r) => X(r.x), (r) => Z(r.z))}" fill="none" stroke="${colour(R[from])}" stroke-width="3"/>`;
    s += `<path d="${path(from, Math.min(i, R.length - 1), (r) => S(r.way), (r) => Y(r.h))}" fill="none" stroke="${colour(R[from])}" stroke-width="3"/>`;
    from = i;
  }
  // Speeds along the side view, every half second; and the force that is not the line's, as whiskers.
  for (let i = 0; i < R.length; i += 60) s += `<text x="${S(R[i].way)}" y="${Number(Y(R[i].h)) - 8}" font-size="12" text-anchor="middle" fill="#222">${R[i].v.toFixed(0)}</text>`;
  for (let i = 0; i < R.length; i += 6) {
    const r = R[i];
    if (r.supported) continue;
    const up = r.hand ? -Math.min(0, r.pull) : 0;
    if (up > 1) s += `<line x1="${S(r.way)}" y1="${Y(r.h)}" x2="${S(r.way)}" y2="${Number(Y(r.h)) + up * 0.6}" stroke="#c02" stroke-width="2"/>`;
  }
  const file = join(dir, `${run.name}.svg`);
  writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Math.ceil(H + SH + 60)}" viewBox="0 0 ${W} ${Math.ceil(H + SH + 60)}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>${s}<text x="8" y="18" font-size="15" fill="#111">${run.name}: red the left hand's line, blue the right's, grey in the air; numbers are m/s</text></svg>`);
  return file;
}

// ------------------------------------------------------------------------------------------------------

const all = {};
for (const dir of [args.draw, args.record]) if (dir) mkdirSync(String(dir), { recursive: true });
for (const play of plays) {
  for (const kind of play === 'glide' || play === 'lean' || play === 'launch' || play === 'zip' ? ['timed'] : thumbs) {
    const list = [];
    for (let i = Number(args.from ?? 0); i < runs; i++) {
      const run = play === 'street' ? playStreet(i, kind) : play === 'corner' ? playCorner(i, kind) : play === 'lean' ? playLean(i, kind) : play === 'glide' ? playGlide(i) : play === 'zip' ? playZip(i) : playLaunch(i, kind);
      list.push(run);
      if (args.draw) draw(run, String(args.draw));
      if (args.record) writeFileSync(join(String(args.record), `${run.name}.json`), JSON.stringify(run.tape));
      if (args.trace) for (let r = 0; r < run.rows.length; r += 6) trace(run.rows[r]);
    }
    if (play === 'glide') {
      const turn = list.map((r) => Math.abs(wrap(r.rows[r.rows.length - 1].dir - r.rows[0].dir)) / DEG);
      const side = list.map((r) => Math.max(...r.rows.map((x) => x.f)));
      console.log(`${args.brief ? '' : '\n'}glide: 1.5 s of flight at 26 m/s, the stick square to it: turned ${f1(q(turn, 0.5))}°, hardest sideways ${f1(q(side, 0.5))} m/s²`);
      all.glide = { turn: q(turn, 0.5), side: q(side, 0.5) };
      continue;
    }
    if (play === 'zip') {
      // From each zip to a third of a second after it: what it gave, and how hard.
      const got = [];
      let taps = 0;
      for (const r of list) {
        taps += 4;
        for (const e of r.events) {
          if (e.type !== 'zip') continue;
          const a = r.rows[e.i];
          const b = r.rows[Math.min(r.rows.length - 1, e.i + 40)];
          let hard = 0;
          for (let k = e.i; k < Math.min(r.rows.length, e.i + 40); k++) hard = Math.max(hard, r.rows[k].f);
          let top = a.h;
          for (let k = e.i; k < Math.min(r.rows.length, e.i + 110); k++) top = Math.max(top, r.rows[k].h);
          got.push({ v: b.v - a.v, vu0: a.vu, vu: b.vu, hard, rise: top - a.h, from: a.v });
        }
      }
      const three = (f) => [0.1, 0.5, 0.9].map((k) => f1(q(got.map(f), k))).join('/');
      console.log(`zip: ${got.length} of ${taps} taps; speed before ${three((g) => g.from)}, gained ${three((g) => g.v)} m/s; climbing before ${three((g) => g.vu0)}, after ${three((g) => g.vu)} m/s; rose ${three((g) => g.rise)} m; hardest pull ${three((g) => g.hard)} m/s²; altitude at the end ${[0.1, 0.5, 0.9].map((k) => f1(q(list.map((r) => r.rows[r.rows.length - 1].h), k))).join('/')} m`);
      continue;
    }
    if (args.camera) {
      const V = list.flatMap((r) => r.views.slice(30));
      const span = (k) => [0.02, 0.5, 0.98].map((x) => f1(q(V.map((v) => v[k]), x))).join('/');
      const rate = (k) => {
        const a = [];
        for (const r of list) for (let i = 31; i < r.views.length; i++) a.push((Math.abs(wrap((r.views[i][k] - r.views[i - 1][k]) * DEG)) / DEG) * 60);
        return `${q(a, 0.5).toFixed(0)}/${q(a, 0.95).toFixed(0)}/${q(a, 1).toFixed(0)}`;
      };
      const jerk = (k) => {
        const a = [];
        for (const r of list) for (let i = 32; i < r.views.length; i++) a.push(Math.abs(r.views[i][k] - 2 * r.views[i - 1][k] + r.views[i - 2][k]) * 3600);
        return `${q(a, 0.95).toFixed(0)}/${q(a, 1).toFixed(0)}`;
      };
      console.log(`view, ${play} ${kind}: fov ${span('fov')}, pitch ${span('pitch')}° (turns ${rate('pitch')} °/s, changes ${jerk('pitch')} °/s²), roll ${span('roll')}° (${rate('roll')}), yaw turns ${rate('yaw')} °/s; the car at x ${[0.02, 0.98].map((x) => q(V.map((v) => v.x), x).toFixed(2)).join('…')}, y ${[0.02, 0.5, 0.98].map((x) => q(V.map((v) => v.y), x).toFixed(2)).join('/')}, ${span('d')} m away`);
    }
    const m = report(`${play}, ${play === 'lean' ? 'one swing' : play === 'launch' ? 'from the road' : kind} thumb`, list);
    if (play === 'corner') {
      // Taken: into the side street between its walls, wherever that goes after it.
      const inTo = (r) => (p) => {
        const j = r.junction;
        const down = (p.x - j.x) * j.out[0] + (p.z - j.z) * j.out[1];
        return down > 22 && down < 32 && along(j.line, p.x, p.z) < 13;
      };
      const ok = list.filter((r) => r.rows.some(inTo(r)));
      const took = list.filter((r) => r.turned).map((r) => r.t - r.turned);
      console.log(`  corners taken: ${ok.length} of ${list.length}; from the thumb going over to the end ${f2(q(took, 0.5))} s; missed: ${list.filter((r) => !ok.includes(r)).map((r) => r.name.split('-').pop()).join(' ') || 'none'}`);
    }
    all[`${play}-${kind}`] = Object.fromEntries(Object.entries(m).map(([k, a]) => [k, [q(a, 0.1), q(a, 0.5), q(a, 0.9)]]));
  }
}
if (args.json) console.log(JSON.stringify(all));

function trace(r) {
  console.log(`${r.t.toFixed(2)} ${r.mode.padEnd(9)} h ${r.h.toFixed(1).padStart(5)} v ${r.v.toFixed(1).padStart(5)} climb ${r.vu.toFixed(1).padStart(6)} ${r.hand ? `${r.hand[0]} d ${r.anchor[3].toFixed(1)} L ${r.pivot[3].toFixed(1)} anchor h ${r.anchor[1].toFixed(0)} pivot h ${r.pivot[1].toFixed(0)}` : ''} pull ${r.pull.toFixed(1)} other ${r.other.toFixed(1)}`);
}
