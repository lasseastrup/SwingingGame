#!/usr/bin/env node
/**
 * What driving on the road is like for an ordinary thumb: the real city, the shell's own adapter and camera (so "up"
 * is where the camera looks), a thumb that is a quarter of a second late, not very exact, and never lets go. It lies
 * on glass, so it does not know where straight up is: every drive has its own idea of it, up to 12° off.
 *
 *   node tools/bots/drive.mjs [open,streets,things,traffic|all] [--driver points,steers,keys] [--days 24] [--tries 2]
 *                             [--tune key=value,...] [--road key=value,...] [--camera key=value,...]
 *                             [--late 0.25] [--askew 12] [--slap [always]] [--jobs 4] [--list] [--trace]
 *
 *   open     on an empty plain at full speed: a quarter turn, about turn, a change of lanes, letting go. How much room
 *            does it take, how far does the car slide, and where does it go when the thumb is back in the middle?
 *   streets  the streets of the courses of the day, on the road: how many corners are taken without touching a house,
 *            how fast, how often does the car take a side street the driver never meant (`RoadSteer`), and how much of
 *            the time does it go another way than the thumb asks?
 *   things   something to drive to, 35 to 60 m away and up to 40° off the way: how near does it come?
 *   traffic  the same streets on an ordinary day, with everything that drives and stands in them, and a driver who does
 *            not keep to the middle: what does the car run into, how much of its speed does that cost, how much of the
 *            time does it get nowhere, how often is there something between it and the camera, and how often does that
 *            make the camera jump? `--kinds` tells the vehicles apart, `--why` says what was in the way of the camera.
 *
 * With `--slap` the driver holds SLAP for as long as the thumb is well over, and so slides round the corners; with
 * `--slap always` the arm is out all the time, for high fives, and nothing should slide.
 *
 * Two kinds of driver, for there are two ways to understand a stick, and a third who has none:
 *   points   puts the thumb where on the screen it wants to go
 *   steers   puts the thumb to the side until the car goes the right way, and back in the middle
 *   keys     steers with W, A and D: straight on, half over or all the way, and nothing between (and never askew)
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = process.env.ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const arg = (name, d) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : d);
const PLAYS = ['open', 'streets', 'things', 'traffic'];
const asked = argv[0] && !argv[0].startsWith('--') && argv[0] !== 'all' ? argv[0].split(',') : PLAYS;
const DRIVERS = String(arg('driver', asked[0] === 'traffic' ? 'points,steers' : 'points,steers,keys')).split(',');
const DAYS = Number(arg('days', 24));
const TRIES = Number(arg('tries', 2));
const LATE = Number(arg('late', 0.25));
const ASKEW = Number(arg('askew', 12));
/** SLAP goes down with the thumb this far over (deg), and is let go with it back within the second. */
const SLIDES = !argv.includes('--slap') ? null : arg('slap') === 'always' ? [-1, -1] : [40, 25];
const JOBS = Number(arg('jobs', availableParallelism()));
const MARK = 'ROW ';
const FRAME = 1 / 60;
const DEG = Math.PI / 180;

if (argv.includes('--part')) await play(asked[0], ...arg('part').split('/').map(Number));
else for (const name of asked) await tell(name);

// --- The parent: shares the runs out and adds them up ------------------------------------------------

async function tell(name) {
  const jobs = name === 'streets' || name === 'traffic' ? JOBS : 1;
  const lines = await Promise.all(Array.from({ length: jobs }, (_, i) => child([name, '--part', `${i}/${jobs}`, ...argv.slice(argv[0]?.startsWith('--') ? 0 : 1)])));
  const rows = lines.flat().sort((a, b) => a.n - b.n);
  if (argv.includes('--list')) for (const r of rows) console.log(' ', JSON.stringify(r));
  if (name === 'open') {
    for (const r of rows) console.log(`${r.what}: ${r.text}`);
    return;
  }
  if (name === 'things') {
    for (const driver of DRIVERS) {
      const near = rows.filter((r) => r.driver === driver).map((r) => r.near).sort((a, b) => a - b);
      const share = (m) => `${Math.round((100 * near.filter((x) => x < m).length) / near.length)} %`;
      console.log(`things, ${driver}: ${near.length}; passed ${near[near.length >> 1].toFixed(1)} m away, a tenth further than ${near[Math.floor(near.length * 0.9)].toFixed(1)}; within 1 m ${share(1)}, 2 m ${share(2)}, 4 m ${share(4)}`);
    }
    return;
  }
  for (const driver of DRIVERS) {
    const list = rows.filter((r) => r.driver === driver);
    const sum = (f) => list.reduce((k, r) => k + f(r), 0);
    const time = sum((r) => r.time);
    const pc = (x) => `${(100 * x).toFixed(0)} %`;
    if (name === 'traffic') {
      const hits = list.flatMap((r) => r.hits);
      const kept = hits.map((h) => h.after / h.before).sort((a, b) => a - b);
      const by = {};
      for (const h of hits) (by[h.kind] ??= []).push(h.after / h.before);
      const a = (x) => ((60 * x) / time).toFixed(1);
      console.log(
        `traffic, ${driver}: ${list.length} drives, ${sum((r) => (r.finished ? 1 : 0))} finished; ${(sum((r) => r.along) / time).toFixed(1)} m/s; into ${a(hits.length)} vehicles a minute (${a(sum((r) => r.bumps))} as into a wall), run into by ${a(sum((r) => r.glances))}, and keeps ${pc(kept.reduce((k, x) => k + x, 0) / kept.length)} of its speed (a tenth less than ${pc(kept[Math.floor(kept.length / 10)])}); ` +
          `stopped ${a(sum((r) => r.stops))} times a minute, getting nowhere ${pc(sum((r) => r.held) / time)} of the time; hidden from the camera by another ${a(sum((r) => r.under))} times a minute, ${(100 * sum((r) => r.hidden) / time).toFixed(1)} % of the time; the camera jumps ${a(sum((r) => r.jumps))} times a minute`,
      );
      if (argv.includes('--kinds')) console.log('  ', Object.entries(by).sort((x, y) => y[1].length - x[1].length).map(([k, l]) => `${k} ${l.length}: ${pc(l.reduce((m, x) => m + x, 0) / l.length)}`).join(', '));
      continue;
    }
    console.log(
      `streets, ${driver}: ${list.length} drives, ${sum((r) => r.finished ? 1 : 0)} finished; ${(sum((r) => r.along) / time).toFixed(1)} m/s; corners ${sum((r) => r.corners)}, clean ${pc(sum((r) => r.clean) / sum((r) => r.corners))}; ` +
        `houses touched ${((60 * sum((r) => r.walls)) / time).toFixed(1)} a minute, on a wall ${pc(sum((r) => r.onWall) / time)}, off the road ${pc(sum((r) => r.off) / time)}; ` +
        `side streets never meant ${((60 * sum((r) => r.wrong)) / time).toFixed(1)} a minute; sliding ${pc(sum((r) => r.slide) / time)}, going another way than the thumb ${pc(sum((r) => r.astray) / time)}; ${((60 * sum((r) => r.drifts)) / time).toFixed(1)} drifts and ${((60 * sum((r) => r.boosts)) / time).toFixed(1)} boosts a minute`,
    );
  }
}

function child(args) {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (code) => {
      if (code) return fail(new Error(`${args[0]}: exit ${code}`));
      const all = out.split('\n');
      for (const l of all) if (l && !l.startsWith(MARK)) console.log(l);
      done(all.filter((l) => l.startsWith(MARK)).map((l) => JSON.parse(l.slice(MARK.length))));
    });
  });
}

// --- A child: every so-manieth run -------------------------------------------------------------------

async function play(name, part, parts) {
  // Everything in one go, so that the numbers changed here are the ones the car and the camera go by.
  const parts_ = { simApp: 'src/app/sim.ts', road: 'src/sim/road.ts', camera: 'src/sim/camera.ts', game: 'src/contracts/game.ts', chart: 'src/world/chart.ts', physics: 'src/world/physics/staticWorld.ts', random: 'src/core/rng.ts', contracts: 'src/contracts/world.ts', city: 'src/app/worldSync.ts', daily: 'src/world/content/daily.ts', bot: 'src/modes/bot/index.ts', ...(name === 'traffic' ? { bodies_: 'src/world/bodies.ts', cars: 'src/life/traffic/index.ts', life: 'src/life/index.ts' } : {}) };
  const all = {
    name: 'all',
    resolveId: (id) => (id === 'virtual:all' ? '\0virtual:all' : null),
    load: (id) => (id === '\0virtual:all' ? Object.entries(parts_).map(([k, p]) => `export * as ${k} from ${JSON.stringify(resolve(root, p))};`).join('\n') : null),
  };
  const { simApp, road, camera, game, chart, physics, random, contracts, city, daily, bot, bodies_, cars, life } = (await runnerImport('virtual:all', { root, plugins: [all] })).module;
  const numbers = (what) => Object.fromEntries(String(arg(what, '')).split(',').filter(Boolean).map((kv) => kv.split('=')).map(([k, v]) => [k, Number(v)]));
  const tune = numbers('tune');
  Object.assign(road.ROAD, numbers('road'));
  Object.assign(camera.CAMERA, numbers('camera'));
  const settings = { ...(game.DEFAULT_SETTINGS ?? {}), assist: 'standard', cameraShake: false, reduceMotion: false };
  const put = (row) => console.log(MARK + JSON.stringify(row));

  /** A car on the road, a camera behind it, and a thumb. `thumb` is an angle off straight up (rad, + to the right) or null. */
  class Drive {
    constructor(world, position, heading, speed) {
      this.adapter = new simApp.SimAdapter(world, { position, heading }, settings);
      this.adapter.setControls('stick');
      this.sim = this.adapter.sim;
      Object.assign(this.sim.tuning, tune);
      this.sim.player.standing = false;
      Object.assign(this.sim.player.v, heading.scale(speed));
      this.sim.writeSnapshot(this.sim.snapshot);
      this.sim.writeSnapshot(this.sim.previous);
      this.adapter.rig.reset(this.sim.snapshot);
      this.input = game.newInputFrame();
      this.now = 0;
    }
    get s() {
      return this.sim.snapshot;
    }
    get t() {
      return this.sim.time;
    }
    frame(angle, amount = 1, keys = false) {
      this.now += FRAME * 1000;
      const st = this.input.stick;
      const { slap, slaps } = this.input;
      slaps.length = 0;
      const down = SLIDES !== null && Math.abs(angle ?? 0) > SLIDES[slap.down ? 1 : 0] * DEG;
      if (down !== slap.down) slaps.push({ kind: down ? 'press' : 'release', time: this.now });
      slap.down = down;
      st.x = angle === null ? 0 : Math.sin(angle) * amount;
      st.y = angle === null ? 0 : Math.cos(angle) * amount;
      st.keys = keys;
      this.adapter.advance(this.input, FRAME, this.now);
      return this.sim.events;
    }
    /** Where the camera looks, along the ground. */
    ahead() {
      const { target, position } = this.adapter.rig.pose;
      return level(minus(target, position), this.s.up);
    }
    /** The way it goes, along the ground, and how fast. */
    travel() {
      const v = add(V(), this.s.velocity);
      const flat = add(v, this.s.up, -dot(v, this.s.up));
      return { dir: unit(flat), speed: len(flat) };
    }
  }
  /** The thumb of an ordinary person who wants to go to a point: looks, is late, and is not exact. */
  class Thumb {
    constructor(driver, rng) {
      this.driver = driver;
      this.rng = rng;
      this.askew = rng.range(-ASKEW, ASKEW) * DEG;
      this.at = 0;
      this.want = 0;
      this.next = 0;
      this.queue = [];
    }
    /** This frame's angle, for a point `goal` to go to. */
    toward(d, goal) {
      const s = d.s;
      if (d.t >= this.next) {
        this.next = d.t + 0.12;
        const to = level(minus(goal, s.position), s.up);
        const { dir, speed } = d.travel();
        let a;
        if (this.driver === 'points') a = turnTo(d.ahead(), to, s.up);
        else {
          const off = turnTo(speed > 2 ? dir : level(add(V(), s.heading), s.up), to, s.up);
          a = Math.abs(off) < 5 * DEG ? 0 : Math.max(-100 * DEG, Math.min(100 * DEG, 1.7 * off));
          if (this.driver === 'keys') a = Math.sign(off) * (Math.abs(off) > 60 * DEG ? 90 : Math.abs(off) > 8 * DEG ? 45 : 0) * DEG;
        }
        this.queue.push([d.t + LATE * this.rng.range(0.7, 1.3), this.driver === 'keys' ? a : a + this.askew + this.rng.range(-6, 6) * DEG]);
      }
      while (this.queue.length && this.queue[0][0] <= d.t) this.want = this.queue.shift()[1];
      if (this.driver === 'keys') return (this.at = this.want);
      // A thumb moves fast, but it moves.
      const step = Math.atan2(Math.sin(this.want - this.at), Math.cos(this.want - this.at));
      this.at += Math.max(-900 * DEG * FRAME, Math.min(900 * DEG * FRAME, step));
      return this.at;
    }
  }
  /** From `a` to `b` round `up` (rad), + to the right. */
  const turnTo = (a, b, up) => -Math.atan2(dot(cross(a, b), up), dot(a, b));

  const plain = new physics.StaticWorldQuery({ colliders: [], anchors: [], ground: (p, out) => ground(p, out), groundSphereRadius: chart.GROUND_RADIUS });
  const at = (x, z, h = 1) => {
    const p = V();
    chart.chartToLocal(x, h, z, p);
    return p;
  };
  const begin = (speed) => new Drive(plain, at(0, 0), level(minus(at(10, 0), at(0, 0)), unit(at(0, 0))), speed);

  if (name === 'things') {
    for (const driver of DRIVERS) {
      for (let n = 0; n < 200; n++) {
        const rng = new random.Rng(random.mixSeed(77, n + 1));
        const d = begin(21);
        const thumb = new Thumb(driver, rng);
        for (let i = 0; i < 60; i++) d.frame(0);
        const { dir } = d.travel();
        const a = rng.range(-40, 40) * DEG;
        const goal = add(d.s.position, add(dir.scale(Math.cos(a)), cross(dir, d.s.up), Math.sin(a)), rng.range(35, 60));
        let near = Infinity;
        for (let i = 0; i < 360; i++) {
          d.frame(thumb.toward(d, goal), 1, driver === 'keys');
          const off = minus(goal, d.s.position);
          near = Math.min(near, len(add(off, d.s.up, -dot(off, d.s.up))));
          if (dot(off, d.travel().dir) < -3) break;
        }
        put({ n, driver, near: Math.round(near * 100) / 100 });
      }
    }
    return;
  }

  if (name === 'open') {
    const place = (d, from) => {
      // Along the old way, and to its right.
      const o = minus(d.s.position, from.p);
      return [dot(o, from.dir), dot(o, cross(from.dir, from.up))];
    };
    const settle = (d) => {
      for (let i = 0; i < 90; i++) d.frame(0);
      return { p: add(V(), d.s.position), dir: d.travel().dir, up: add(V(), d.s.up), t: d.t };
    };
    for (const [what, angle, until] of [['a quarter turn', 90, 80], ['a quarter turn, thumb half over', 45, 80]]) {
      const d = begin(21);
      const from = settle(d);
      const turned = () => turnTo(from.dir, d.travel().dir, d.s.up) / DEG;
      let slip = 0, far = 0, slow = 99, seen = null;
      const look = () => {
        const { dir, speed } = d.travel();
        slip = Math.max(slip, Math.abs(turnTo(level(add(V(), d.s.heading), d.s.up), dir, d.s.up)) / DEG);
        far = Math.max(far, place(d, from)[0]);
        slow = Math.min(slow, speed);
        if (argv.includes('--trace') && Math.round(d.t * 60) % 6 === 0) console.log('  ', (d.t - from.t).toFixed(2), 'at', place(d, from).map((x) => x.toFixed(1)).join(' '), 'turned', turned().toFixed(0), 'nose', (turnTo(from.dir, level(add(V(), d.s.heading), d.s.up), d.s.up) / DEG).toFixed(0), 'camera', (turnTo(from.dir, d.ahead(), d.s.up) / DEG).toFixed(0), 'v', speed.toFixed(1), 'drift', d.s.drift.toFixed(2), 'boost', d.s.boost.toFixed(1));
      };
      // Until the car goes the new way by eye, and a sixth of a second more for the thumb.
      while (d.t - from.t < 6 && !(seen !== null && d.t - seen > 0.16)) {
        d.frame(angle * DEG);
        look();
        if (seen === null && turned() > until) seen = d.t;
      }
      const took = d.t - from.t;
      const back = turned();
      let most = back, least = back;
      for (let i = 0; i < 120; i++) {
        d.frame(0);
        look();
        most = Math.max(most, turned());
        least = i > 10 ? Math.min(least, turned()) : least;
      }
      put({ n: angle, what, text: `${took.toFixed(2)} s; ${far.toFixed(1)} m further the old way; slides ${slip.toFixed(0)}°; slowest ${slow.toFixed(0)} m/s; thumb back in the middle at ${back.toFixed(0)}°, then the car goes on to ${most.toFixed(0)}°, back to ${least.toFixed(0)}° and ends at ${turned().toFixed(0)}°` });
    }
    {
      const d = begin(21);
      const from = settle(d);
      let far = 0, wide = 0, done = null;
      for (let i = 0; i < 360 && done === null; i++) {
        d.frame(180 * DEG);
        const [a, b] = place(d, from);
        far = Math.max(far, a);
        wide = Math.max(wide, Math.abs(b));
        const { dir, speed } = d.travel();
        if (dot(dir, from.dir) < -0.94 && speed > 10) done = d.t - from.t;
      }
      put({ n: 200, what: 'about turn', text: `${done === null ? 'never' : done.toFixed(2) + ' s'}; ${far.toFixed(1)} m further the old way, ${wide.toFixed(1)} m wide` });
      // And the thumb stays down: does it go on, or round and round?
      let round = 0, was = d.travel().dir;
      for (let i = 0; i < 180; i++) {
        d.frame(180 * DEG);
        const dir = d.travel().dir;
        round += turnTo(was, dir, d.s.up) / DEG;
        was = dir;
      }
      put({ n: 201, what: 'and the thumb stays down', text: `turns another ${Math.abs(round).toFixed(0)}° in 3 s` });
    }
    {
      const d = begin(21);
      const from = settle(d);
      for (let i = 0; i < 24; i++) d.frame(30 * DEG);
      for (let i = 0; i < 90; i++) d.frame(0);
      put({ n: 300, what: 'a change of lanes (30° for 0.4 s)', text: `${place(d, from)[1].toFixed(1)} m aside after 1.9 s, and ${(turnTo(from.dir, d.travel().dir, d.s.up) / DEG).toFixed(0)}° off the old way` });
    }
    {
      const d = begin(21);
      const from = settle(d);
      for (let i = 0; i < 120; i++) d.frame(8 * DEG);
      put({ n: 301, what: 'straight on with a thumb 8° off', text: `${place(d, from)[1].toFixed(1)} m aside after 2 s, ${(turnTo(from.dir, d.travel().dir, d.s.up) / DEG).toFixed(0)}° off` });
    }
    {
      const d = begin(21);
      const from = settle(d);
      let i = 0;
      while (d.travel().speed > 0.5 && i++ < 600) d.frame(null);
      put({ n: 400, what: 'letting go', text: `stands after ${(d.t - from.t).toFixed(2)} s and ${place(d, from)[0].toFixed(1)} m` });
    }
    {
      const d = begin(0);
      let i = 0;
      while (d.travel().speed < 19 && i++ < 600) d.frame(0);
      put({ n: 401, what: 'off from a standstill', text: `19 m/s after ${d.t.toFixed(2)} s` });
    }
    return;
  }

  // The streets of the courses of the day.
  const { query, leafy, layout } = city.buildWorldSync(5150);
  const { dailyCourse } = daily;
  const { CoursePath, newProjection } = bot;
  const street = contracts.newStreetSample();
  const town = name === 'traffic' ? new Town() : null;
  let n = 0;
  for (let day = 1; day <= DAYS; day++) {
    const course = dailyCourse(`day${day}`, day, layout, leafy);
    if (!course) continue;
    for (let k = 0; k < TRIES; k++) {
      for (const driver of DRIVERS) {
        if (n++ % parts !== part) continue;
        const rng = new random.Rng(random.mixSeed(day, k + 1));
        put({ n, day, driver, ...(town ? town.drive(course.path, driver, rng) : drive(course.path, driver, rng)) });
      }
    }
  }

  /** The traffic of the city, as the game has it round the car; and a drive through it. */
  function Town() {
    const bodies = new bodies_.Bodies();
    const world = new bodies_.LivingWorld(query, bodies);
    const queue = [];
    const traffic = new cars.CityTraffic({ seed: 5150, layout, query: leafy, solid: query, bodies, quality: { tier: arg('tier', 'high') }, emit: (e) => queue.push(e) });
    const focus = life.newLifeFocus();
    this.drive = (points, driver, rng) => {
      const path = new CoursePath(points);
      const p = V();
      const q = V();
      path.pointAt(2, p);
      path.pointAt(8, q);
      const d = new Drive(world, add(p, unit(p), 1), level(minus(q, p), unit(p)), 15);
      const thumb = new Thumb(driver, rng);
      const at = newProjection();
      const row = { time: 0, along: 0, finished: false, hits: [], bumps: 0, glances: 0, stops: 0, held: 0, under: 0, hidden: 0, jumps: 0 };
      const told = new Map();
      let hint = -1, stuck = 0, best = 0, aside = 0, changes = 0, slow = false, over = false, far = 0;
      const recent = [];
      while (d.t < 120) {
        const s = d.s;
        path.project(s.position, hint, 60, at);
        hint = at.segment;
        if (at.along > path.length - 8) {
          row.finished = true;
          break;
        }
        if (at.along > best + 0.5) {
          best = at.along;
          stuck = 0;
        } else if ((stuck += FRAME) > 12) break;
        // As people drive: on this side for a while, then on that one, and now and then down the middle.
        if (at.along >= changes) {
          changes = at.along + rng.range(30, 70);
          aside = rng.range(-1, 1);
        }
        const speed = d.travel().speed;
        const look = at.along + 7 + 0.45 * speed;
        path.pointAt(look, q);
        path.pointAt(look + 1, p);
        const way = level(minus(p, q), unit(q));
        const wide = query.streetAt(q, way, street) ? street.halfWidth : 3.5;
        const goal = add(q, cross(way, unit(q)), aside * Math.max(0, wide - 1.2));
        // The town first, as in the game: it sees the car where the last frame left it.
        copy(s.position, focus.position);
        copy(s.velocity, focus.velocity);
        copy(s.up, focus.up);
        copy(s.heading, focus.heading);
        focus.speed = s.speed;
        focus.supported = s.supported;
        focus.altitude = s.altitude;
        copy(d.adapter.rig.pose.position, focus.camera);
        copy(d.ahead(), focus.cameraForward);
        focus.time += FRAME;
        traffic.update(FRAME, focus);
        d.frame(thumb.toward(d, goal), 1, driver === 'keys');
        // And what the play layer passes on.
        const { touches, touchCount } = d.adapter;
        for (let i = 0; i < touchCount; i++) {
          const t = touches[i];
          const key = t.id + t.how;
          if ((told.get(key) ?? -1) > d.t) continue;
          told.set(key, d.t + 0.3);
          bodies.get(t.id)?.onTouch?.(t.how, t.impulse);
          if (t.how === 'glance') row.glances++;
          if (t.how !== 'bump' && t.how !== 'crash') continue;
          const v = traffic.vehicles[bodies.get(t.id).tag];
          if (t.how === 'bump') row.bumps++;
          recent.push({ kind: `${v.role === 2 ? 'parked ' : ''}${v.spec.kind}`, before: Math.max(...last), after: 0, at: d.t });
        }
        for (const e of queue) traffic.onEvent(e);
        queue.length = 0;
        const now = d.travel().speed;
        last.push(now);
        last.shift();
        for (const h of recent) if (h.after === 0 && d.t - h.at > 0.35) row.hits.push({ kind: h.kind, before: Math.max(3, h.before), after: (h.after = Math.max(0.01, now)) });
        while (recent.length && recent[0].after) recent.shift();
        // Getting nowhere: the thumb says go, and it hardly does.
        if (now < 5) row.held += FRAME;
        if (now < 5 && !slow && d.t > 1) row.stops++;
        slow = now < 5 || (slow && now < 9);
        // A vehicle between the camera and the hero is in the way of whoever plays.
        const eye = d.adapter.rig.pose.position;
        const hiding = traffic.vehicles.find((v) => v.role !== 0 && v.away < 25 && hides(v, eye, d.s.position));
        if (hiding) row.hidden += FRAME;
        if (hiding && !over) {
          row.under++;
          if (argv.includes('--why')) {
            const crashed = told.get(hiding.body?.id + 'crash');
            console.log('why', JSON.stringify({ kind: hiding.spec.kind, state: hiding.state, flung: hiding.flung, since: crashed ? +(d.t - crashed + 0.3).toFixed(2) : null, air: +hiding.air.toFixed(1), its: +dot(hiding.momentum, level(d.s.velocity, d.s.up)).toFixed(0), mine: +now.toFixed(0) }));
          }
        }
        over = !!hiding;
        // One that is a wall to the camera makes it jump: closer or further by more than 40 m/s.
        const reach = len(minus(eye, d.s.position));
        if (far && Math.abs(reach - far) > 40 * FRAME) {
          row.jumps++;
          if (argv.includes('--why')) {
            const near = traffic.vehicles.filter((v) => v.role !== 0 && v.away < 14).map((v) => ({ kind: v.spec.kind, state: v.state, flung: v.flung, air: +v.air.toFixed(1), away: +v.away.toFixed(0), solid: !!v.body?.solid }));
            console.log('jump', far.toFixed(1), '->', reach.toFixed(1), JSON.stringify(near));
          }
        }
        far = reach;
        if (argv.includes('--trace') && Math.round(d.t * 60) % 12 === 0) console.log('  ', d.t.toFixed(1), 'along', at.along.toFixed(0), 'aside', at.lateral.toFixed(1), 'v', now.toFixed(0), d.s.mode);
      }
      row.time = Math.round(d.t * 100) / 100;
      row.along = Math.round(best * 10) / 10;
      row.held = Math.round(row.held * 100) / 100;
      row.hidden = Math.round(row.hidden * 100) / 100;
      return row;
    };
    const last = [0, 0, 0, 0, 0, 0, 0, 0];
  }

  /** Whether vehicle `v`, as it is drawn but for its somersaults, is between the camera at `eye` and the hero at `p`. */
  function hides(v, eye, p) {
    const a = v.at, up = { x: a.ux, y: a.uy, z: a.uz };
    const c = add(a, up, v.air + v.spec.height / 2);
    // From the camera to just short of the hero's own paint.
    const o = minus(eye, c), way = minus(p, eye), l = len(way);
    let near = 0, far = 1 - 1.1 / l;
    for (const [ax, h] of [[up, v.spec.height / 2], [{ x: a.fx, y: a.fy, z: a.fz }, v.spec.length / 2], [{ x: a.rx, y: a.ry, z: a.rz }, v.spec.width / 2]]) {
      const x = dot(o, ax), dx = dot(way, ax);
      if (Math.abs(dx) < 1e-9) {
        if (Math.abs(x) > h) return false;
        continue;
      }
      const t0 = (-Math.sign(dx) * h - x) / dx, t1 = (Math.sign(dx) * h - x) / dx;
      near = Math.max(near, t0);
      far = Math.min(far, t1);
      if (near > far) return false;
    }
    return true;
  }

  function drive(points, driver, rng) {
    const path = new CoursePath(points);
    const p = V();
    const q = V();
    path.pointAt(2, p);
    path.pointAt(8, q);
    const up0 = unit(p);
    const d = new Drive(query, add(p, up0, 1), level(minus(q, p), up0), 15);
    // Where it turns: the corners by which a drive is judged.
    const dirAt = (s) => {
      const a = V();
      const b = V();
      path.pointAt(s - 1, a);
      path.pointAt(s + 1, b);
      return unit(minus(b, a));
    };
    const bends = [];
    for (let s = 20; s < path.length - 25; s += 2) {
      if (dot(dirAt(s - 10), dirAt(s + 10)) > Math.cos(45 * DEG)) continue;
      bends.push({ s: s + 8, touched: false, done: false });
      s += 30;
    }
    const at = newProjection();
    const thumb = new Thumb(driver, rng);
    let hint = -1;
    const row = { time: 0, along: 0, finished: false, corners: bends.length, clean: 0, walls: 0, wrong: 0, onWall: 0, off: 0, slide: 0, astray: 0, drifts: 0, boosts: 0 };
    let touching = false;
    let corner = 0;
    let stuck = 0;
    let best = 0;
    while (d.t < 120) {
      const s = d.s;
      path.project(s.position, hint, 60, at);
      hint = at.segment;
      if (at.along > path.length - 8) {
        row.finished = true;
        break;
      }
      if (at.along > best + 0.5) {
        best = at.along;
        stuck = 0;
      } else if ((stuck += FRAME) > 8) break;
      // Looks further ahead the faster it goes, as one does.
      path.pointAt(at.along + 7 + 0.45 * d.travel().speed, q);
      const angle = thumb.toward(d, q);
      const asks = level(add(d.ahead().scale(Math.cos(angle)), cross(d.ahead(), s.up), Math.sin(angle)), s.up);
      for (const e of d.frame(angle, 1, driver === 'keys')) {
        if (e.type === 'driftStart') row.drifts++;
        else if (e.type === 'boost') row.boosts++;
      }
      const m = d.s;
      const now = d.travel();
      const takes = d.adapter.road.corner;
      const goes = level(minus(q, m.position), m.up);
      if (takes && !corner && Math.abs(turnTo(goes, d.adapter.road.way, m.up)) > 45 * DEG) {
        row.wrong++;
        if (argv.includes('--trace')) console.log('   NOT MEANT: thumb', (angle / DEG).toFixed(0), 'the way to go', (turnTo(level(add(V(), m.heading), m.up), goes, m.up) / DEG).toFixed(0), 'the camera', (turnTo(level(add(V(), m.heading), m.up), d.ahead(), m.up) / DEG).toFixed(0), 'the street', (turnTo(level(add(V(), m.heading), m.up), d.adapter.road.way, m.up) / DEG).toFixed(0), 'off the nose; aside', at.lateral.toFixed(1), driver);
      }
      corner = takes;
      const wall = d.sim.player.wallContact || m.mode === 'wallrun';
      if (wall && !touching) row.walls++;
      touching = wall;
      if (m.mode === 'wallrun') row.onWall += FRAME;
      if (query.streetAt(m.position, now.dir, street) && street.distance > street.halfWidth) row.off += FRAME;
      if (now.speed > 3) {
        if (Math.abs(turnTo(level(add(V(), m.heading), m.up), now.dir, m.up)) > 15 * DEG) row.slide += FRAME;
        if (Math.abs(turnTo(now.dir, asks, m.up)) > 35 * DEG) row.astray += FRAME;
      }
      for (const b of bends) {
        if (b.done || at.along < b.s - 14) continue;
        if (wall) b.touched = true;
        if (at.along > b.s + 16) {
          b.done = true;
          if (!b.touched && at.lateral < 9) row.clean++;
        }
      }
      if (argv.includes('--trace') && Math.round(d.t * 60) % 12 === 0) console.log('  ', d.t.toFixed(1), 'along', at.along.toFixed(0), 'aside', at.lateral.toFixed(1), 'v', now.speed.toFixed(0), 'thumb', (angle / DEG).toFixed(0), m.mode, wall ? 'WALL' : '', 'drift', m.drift.toFixed(1), 'boost', m.boost.toFixed(1));
    }
    row.time = d.t;
    row.along = best;
    for (const k of Object.keys(row)) if (typeof row[k] === 'number') row[k] = Math.round(row[k] * 100) / 100;
    return row;
  }

  function ground(p, out) {
    const r = len(p);
    out.radius = chart.GROUND_RADIUS;
    Object.assign(out.normal, { x: p.x / r, y: p.y / r, z: p.z / r });
    out.surface = 'ground';
    out.water = false;
    return out;
  }
}

// --- Vectors -----------------------------------------------------------------------------------------

function V(x = 0, y = 0, z = 0) {
  return { x, y, z, scale: (k) => V(x * k, y * k, z * k) };
}
function copy(from, to) {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}
function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function len(a) {
  return Math.sqrt(dot(a, a));
}
function minus(a, b) {
  return V(a.x - b.x, a.y - b.y, a.z - b.z);
}
function add(a, b, k = 1) {
  return V(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
}
function cross(a, b) {
  return V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
function unit(a) {
  return add(V(), a, 1 / (len(a) || 1));
}
/** The part of `a` that is square to `up`, one long. */
function level(a, up) {
  return unit(add(a, up, -dot(a, up)));
}
