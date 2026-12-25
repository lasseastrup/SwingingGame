#!/usr/bin/env node
/**
 * An ordinary thumb at what a player meets again and again, many times over on the real city: how often does it
 * come off, and how soon? The planner bot (src/modes/bot/planner.ts) cannot tell, because it looks three seconds
 * ahead and finds a way. This thumb knows where it wants to go and nothing else; it is late, and not very exact.
 *
 *   node tools/bots/thumb.mjs [starts,corners,turns,houses,roofs,rings|all] [--count 100] [--tries 4] [--hand hold,light]
 *                             [--lead 42] [--roll 0.2] [--tune key=value,...] [--jobs 4] [--list]
 *
 *   starts   from a standstill on the road in `--count` streets, the stick down the street: when is the car at
 *            swinging speed (18 m/s), and how far has it got after 1, 2, 3 and 4 s?
 *   corners  every corner of the ring courses and of fourteen courses of the day, `--tries` times each, coming down
 *            the street in full swing: is the car well into the new street 4.5 s after it was 30 m before the corner?
 *   turns    in full swing down a street, and what it wants is suddenly behind it, 120 to 250 m off: how soon is it on its
 *            way there (8 m/s), and how much further off has it got until then? Through the app's own adapter and camera.
 *   houses   from the street straight at `--count` houses, the stick up (through the real camera) and HAND held:
 *            does it get onto the roof?
 *   roofs    from a street 50 to 100 m off to a roof that is marked, 14 to 60 m up, as a mission would have it: through
 *            the app's own adapter and camera, the thumb about at the mark. When does the car stand by it?
 *   rings    the same courses ring by ring, the thumb at the next ring and judging by eye whether the car would fly
 *            through it from here: how many are flown through at the first try?
 *
 * `--hand`, for corners, turns and roofs: `hold` never lets go of HAND, `light` does a moment after it lights up and takes hold
 * again when the car falls, `tap` presses it for half a second again and again, and `drive` stays on the road and presses
 * it in front of the house. `--lead` is how far down the course the thumb points (m): the less, the later it goes over.
 * `--roll` is how long the car drives before HAND is pressed for a start (s): most starts are made on the move.
 * `--list` prints every single one. How many starts, corners, houses, roofs and rings DESIGN §3 to §5 speaks of is from here.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const arg = (name, d) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : d);
const PLAYS = ['starts', 'corners', 'turns', 'houses', 'roofs', 'rings'];
const asked = argv[0] && !argv[0].startsWith('--') && argv[0] !== 'all' ? argv[0].split(',') : PLAYS;
const COUNT = Number(arg('count', 100));
const TRIES = Number(arg('tries', 4));
const LEAD = Number(arg('lead', 42));
const ROLL = Number(arg('roll', 0.2));
const HANDS = arg('hand', '').split(',').filter(Boolean);
const HANDS_OF = { corners: ['hold', 'light'], turns: ['hold', 'tap', 'light'], roofs: ['hold', 'tap', 'light', 'drive'] };
/** So long a marked roof is tried for, and to turn round (s). */
const PATIENCE = 40;
const ROUND = 20;
const JOBS = Number(arg('jobs', availableParallelism()));
const MARK = 'ROW ';

if (argv.includes('--part')) await play(asked[0], ...arg('part').split('/').map(Number));
else for (const name of asked) await tell(name);

// --- The parent: shares the runs out and adds them up ------------------------------------------------

async function tell(name) {
  const lines = await Promise.all(Array.from({ length: JOBS }, (_, i) => child([name, '--part', `${i}/${JOBS}`, ...argv.slice(argv[0]?.startsWith('--') ? 0 : 1)])));
  const rows = lines.flat().sort((a, b) => a.n - b.n);
  const some = (f) => rows.filter(f).length;
  const share = (n, of = rows.length) => `${Math.round((100 * n) / of)} %`;
  const hands = HANDS.length ? HANDS : HANDS_OF[name];
  if (argv.includes('--list')) for (const r of rows) console.log(' ', JSON.stringify(r));
  if (name === 'starts') {
    const after = (i, p) => middle(rows.map((r) => r.along[i]), p).toFixed(0);
    console.log(
      `starts: ${rows.length}; 18 m/s after ${middle(rows.map((r) => r.fast ?? Infinity)).toFixed(1)} s (a tenth later than ${middle(rows.map((r) => r.fast ?? Infinity), 0.9).toFixed(1)}, ${some((r) => r.fast === null)} never); ` +
        `down the street after 1 / 2 / 3 / 4 s: ${[0, 1, 2, 3].map((i) => after(i)).join(' / ')} m (a tenth less than ${[0, 1, 2, 3].map((i) => after(i, 0.1)).join(' / ')})`,
    );
  } else if (name === 'corners') {
    for (const hand of hands) {
      const all = rows.filter((r) => r.hand === hand);
      const ok = all.filter((r) => r.time !== null);
      console.log(`corners, ${hand}: ${ok.length} of ${all.length} taken (${share(ok.length, all.length)}) in ${middle(ok.map((r) => r.time)).toFixed(2)} s; ${share(all.filter((r) => r.walls).length, all.length)} with a wall on the way`);
    }
  } else if (name === 'turns') {
    for (const hand of hands) {
      const all = rows.filter((r) => r.hand === hand);
      const time = all.map((r) => r.time ?? ROUND);
      const lost = all.map((r) => r.lost);
      console.log(`turned round, ${hand}: ${share(all.filter((r) => r.time !== null).length, all.length)} of ${all.length}; half of them on the way back within ${middle(time).toFixed(1)} s, nine in ten within ${middle(time, 0.9).toFixed(1)}; until then ${middle(lost).toFixed(0)} m further off, a tenth more than ${middle(lost, 0.9).toFixed(0)}`);
    }
  } else if (name === 'houses') {
    const up = rows.filter((r) => r.end === 'roof');
    console.log(`houses: ${rows.length}; on a roof ${up.length} (${share(up.length)}), over it ${some((r) => r.end === 'over')}, off the wall ${some((r) => r.end === 'off')}, never at one ${some((r) => r.end === 'none')}; after ${middle(up.map((r) => r.time)).toFixed(1)} s, a tenth later than ${middle(up.map((r) => r.time), 0.9).toFixed(1)}`);
  } else if (name === 'roofs') {
    for (const hand of hands) {
      const all = rows.filter((r) => r.hand === hand);
      // Whoever never gets there counts as the whole time, or they would flatter the middle.
      const time = all.map((r) => r.time ?? PATIENCE);
      console.log(`marked roofs, ${hand}: ${share(all.filter((r) => r.time !== null).length, all.length)} of ${all.length}; half of them within ${middle(time).toFixed(1)} s, nine in ten within ${middle(time, 0.9).toFixed(1)}`);
    }
  } else if (name === 'rings') {
    for (const [what, list] of [['courses', rows.filter((r) => !r.id.startsWith('day'))], ['the days', rows.filter((r) => r.id.startsWith('day'))]]) {
      const sum = (f) => list.reduce((k, r) => k + f(r), 0);
      console.log(`rings, ${what}: ${share(sum((r) => r.through), sum((r) => r.rings))} of ${sum((r) => r.rings)} at the first try; ${list.filter((r) => r.time === null).length} of ${list.length} runs not finished`);
    }
  }
}

function middle(a, p = 0.5) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN;
}

function child(args) {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (code) => (code ? fail(new Error(`${args[0]}: exit ${code}`)) : done(out.split('\n').filter((l) => l.startsWith(MARK)).map((l) => JSON.parse(l.slice(MARK.length))))));
  });
}

// --- A child: every so-manieth run -------------------------------------------------------------------

async function play(name, part, parts) {
  const imp = async (p) => (await runnerImport(resolve(root, p))).module;
  const [bot, planet, chart, contracts, simulation, random] = await Promise.all(['src/modes/bot/index.ts', 'src/world/planet/config.ts', 'src/world/chart.ts', 'src/contracts/world.ts', 'src/sim/simulation.ts', 'src/core/rng.ts'].map(imp));
  const city = bot.buildHeadlessCity(planet.DEFAULT_PLANET_SEED);
  const world = city.query;
  const tune = Object.fromEntries(String(arg('tune', '')).split(',').filter(Boolean).map((kv) => kv.split('=')).map(([k, v]) => [k, Number(v)]));
  const put = (row) => console.log(MARK + JSON.stringify(row));
  const newSim = (position, heading) => {
    const sim = new simulation.Simulation(world, { spawn: { position, heading } });
    sim.setControls('stick');
    Object.assign(sim.tuning, tune);
    return sim;
  };
  const press = (sim, down) => sim.pushAction({ kind: down ? 'press' : 'release', time: sim.inputClockNow() });
  const hit = contracts.newRayHit();
  const street = contracts.newStreetSample();
  const placeAt = (x, z) => {
    const p = V();
    chart.chartToLocal(x, 0, z, p);
    return p;
  };

  if (name === 'starts') {
    const rng = new random.Rng(99);
    for (let n = 0, k = 0; n < COUNT && k < 1000 * COUNT; k++) {
      // The middle of a street with houses on both sides that goes on for a while.
      const p = placeAt(rng.range(-450, 450), rng.range(-450, 450));
      const up = unit(p);
      const any = level(V(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)), up);
      if (!world.streetAt(p, any, street) || street.distance > 1.5 || street.halfWidth < 4) continue;
      const ahead = level(street.direction, up);
      if (!world.streetAt(add(p, ahead, 110), ahead, street) || street.distance > 14 || dot(street.direction, ahead) < 0.8) continue;
      const side = cross(up, ahead);
      const eye = add(p, up, 8);
      if (!world.raycast(eye, side, 30, hit) || !world.raycast(eye, side.scale(-1), 30, hit)) continue;
      if (n++ % parts !== part) continue;
      // In the lane: the middle of the Ring has trees.
      const sim = newSim(add(add(p, up, 1), side, n % 2 ? 5 : -5), ahead);
      const row = { n, at: chartOf(p), fast: null, along: [] };
      let way = ahead;
      let gone = 0;
      let last = { ...sim.snapshot.position };
      const at = Math.round(ROLL * 120);
      for (let i = 0; i < at + 4 * 120; i++) {
        const s = sim.snapshot;
        if (world.streetAt(s.position, way, street) && dot(street.direction, way) > 0.7) way = level(street.direction, s.up);
        sim.setStick(way, 1);
        if (i === at) press(sim, true), (gone = 0);
        sim.clearEvents();
        sim.step();
        gone += dot(minus(s.position, last), way);
        last = { ...s.position };
        if (i >= at && row.fast === null && dot(s.velocity, way) > 18) row.fast = round(sim.time - ROLL);
        if (i > at && (i - at + 1) % 120 === 0) row.along.push(round(gone));
      }
      put(row);
    }
    return;
  }

  if (name === 'houses') {
    const { CameraRig } = await imp('src/sim/camera.ts');
    const rng = new random.Rng(4242);
    for (let n = 0, k = 0; n < COUNT && k < 1000 * COUNT; k++) {
      const x = rng.range(-450, 450);
      const z = rng.range(-450, 450);
      const askew = rng.range(-0.35, 0.35);
      const p = placeAt(x, z);
      const up = unit(p);
      const down = up.scale(-1);
      if (!world.raycast(add(p, up, 200), down, 230, hit) || hit.surface !== 'ground') continue;
      // The nearest wall round about, and how high the house behind it is.
      let wall = null;
      for (let a = 0; a < 16; a++) {
        const to = level(minus(placeAt(x + 10 * Math.cos((a * Math.PI) / 8), z + 10 * Math.sin((a * Math.PI) / 8)), p), up);
        if (world.raycast(add(p, up, 5), to, 20, hit) && hit.surface === 'wall' && Math.abs(dot(hit.normal, up)) < 0.1 && hit.distance < (wall?.d ?? 99)) wall = { d: hit.distance, into: level(hit.normal, up).scale(-1), at: { ...hit.point } };
      }
      if (!wall || wall.d < 6) continue;
      const roof = world.raycast(add(add(wall.at, wall.into, 3), up, 250), down, 300, hit) ? 255 - hit.distance : 0;
      if (n++ % parts !== part) continue;
      const sim = newSim(add(p, up, 0.9), level(add(wall.into, cross(up, wall.into), askew), up));
      const rig = new CameraRig(world);
      rig.reset(sim.snapshot);
      const row = { n, at: chartOf(p), high: round(roof), end: 'none', time: null };
      let top = 0;
      for (let f = 0; f < 25 * 60 && row.time === null; f++) {
        const s = sim.snapshot;
        if (f > 0) sim.setStick(level(minus(rig.pose.target, rig.pose.position), s.up), 1);
        if (f === 1) press(sim, true);
        const events = [];
        for (let i = 0; i < 2; i++) {
          sim.clearEvents();
          sim.step();
          events.push(...sim.events.map((e) => ({ ...e })));
        }
        rig.update(1 / 60, s, s, 1, events);
        top = Math.max(top, s.altitude);
        if (s.mode === 'wallrun') row.end = 'off';
        if (s.supported && s.altitude > 6) Object.assign(row, { end: 'roof', time: round(sim.time) });
      }
      if (row.end === 'off' && top > 0.8 * roof) row.end = 'over';
      put(row);
    }
    return;
  }

  if (name === 'roofs') {
    const { SimAdapter, newPose } = await imp('src/app/sim.ts');
    const { DEFAULT_SETTINGS, newInputFrame } = await imp('src/contracts/game.ts');
    const { Places } = await imp('src/story/places.ts');
    const places = new Places(city.layout, city.leafy);
    const roofs = places.roofs.filter((r) => r.height >= 14 && r.height <= 60);
    const rng = new random.Rng(777);
    const hands = HANDS.length ? HANDS : HANDS_OF.roofs;
    for (let n = 0, k = 0; k < COUNT; k++) {
      const roof = roofs[Math.floor(rng.range(0, roofs.length - 1e-6))];
      const a = rng.range(0, 2 * Math.PI);
      const far = rng.range(50, 100);
      const lane = places.lane(places.stretch([roof.x + Math.cos(a) * far, roof.z + Math.sin(a) * far], 40, { minWidth: 6 }), 20);
      const seed = Math.floor(rng.range(1, 1e6));
      for (const hand of hands) {
        if (n++ % parts !== part) continue;
        const sim = new SimAdapter(world, { position: places.stand(lane), heading: { ...lane.ahead } }, DEFAULT_SETTINGS);
        sim.setControls('stick');
        Object.assign(sim.sim.tuning, tune);
        // The mark is over the head of whoever waits there.
        sim.setGoals([add(roof.point, unit(roof.point), 2)], 1);
        put({ n, hand, high: Math.round(roof.height), time: upTo(sim, roof.point, hand, new random.Rng(seed), newInputFrame(), newPose()) });
      }
    }
    return;
  }

  if (name === 'turns') {
    const { SimAdapter, newPose } = await imp('src/app/sim.ts');
    const { DEFAULT_SETTINGS, newInputFrame } = await imp('src/contracts/game.ts');
    const { Places } = await imp('src/story/places.ts');
    const places = new Places(city.layout, city.leafy);
    const rng = new random.Rng(4242);
    const hands = HANDS.length ? HANDS : HANDS_OF.turns;
    for (let n = 0, k = 0; k < COUNT; k++) {
      const lane = places.lane(places.stretch([rng.range(-300, 300), rng.range(-300, 300)], 60, { minWidth: 6 }), 5);
      const seed = Math.floor(rng.range(1, 1e6));
      const swings = rng.range(2.5, 5);
      const back = rng.range(120, 250);
      const aside = rng.range(-0.5, 0.5);
      for (const hand of hands) {
        if (n++ % parts !== part) continue;
        const sim = new SimAdapter(world, { position: places.stand(lane), heading: { ...lane.ahead } }, DEFAULT_SETTINGS);
        sim.setControls('stick');
        Object.assign(sim.sim.tuning, tune);
        const thumb = thumbOf(sim, hand, new random.Rng(seed), newInputFrame(), newPose());
        const row = { n, hand, at: chartOf(lane.point), time: null, lost: 0 };
        // Down the street, and then that way again.
        const ahead = add(lane.point, lane.ahead, 400);
        let t = 0;
        for (; t < swings; t += 1 / 60) thumb(ahead, t);
        const way = level(sim.current.velocity, sim.current.up);
        const from = { ...sim.current.position };
        const goal = add(add(from, way, -back * Math.cos(aside)), cross(way, sim.current.up), back * Math.sin(aside));
        const off = () => len(minus(goal, sim.current.position));
        const begun = off();
        for (const end = t + ROUND; t < end; t += 1 / 60) {
          thumb(goal, t);
          row.lost = Math.max(row.lost, round(off() - begun));
          const to = level(minus(goal, sim.current.position), sim.current.up);
          if (dot(sim.current.velocity, to) < 8) continue;
          row.time = round(t - end + ROUND);
          break;
        }
        put(row);
      }
    }
    return;
  }

  /** The thumb about at a place, HAND after its own fashion. When the car stands there (s), or null. */
  function upTo(sim, place, hand, rng, input, pose) {
    const thumb = thumbOf(sim, hand, rng, input, pose);
    for (let t = 0; t < PATIENCE; t += 1 / 60) {
      const s = sim.current;
      const off = minus(place, s.position);
      const high = dot(off, s.up) + 1;
      if (s.supported && Math.abs(high) < 3 && len(add(off, s.up, 1 - high)) < 10) return round(t);
      thumb(place, t);
    }
    return null;
  }

  /** A thumb that points about at a place, looks anew ten times a second, and uses HAND after its own fashion: one frame of it. */
  function thumbOf(sim, hand, rng, input, pose) {
    const dt = 1 / 60;
    let now = 1000;
    let held = false;
    let since = 0;
    let due = Infinity;
    let look = 0;
    let moved = 0;
    return (place, t) => {
      now += dt * 1000;
      const s = sim.current;
      const off = minus(place, s.position);
      const high = dot(off, s.up) + 1;
      const flat = add(off, s.up, 1 - high);
      const far = len(flat);
      if (t >= look) {
        look = t + 0.1;
        sim.cameraPose(pose);
        const ahead = level(minus(pose.target, pose.position), s.up);
        const a = Math.atan2(dot(flat, cross(ahead, s.up)), dot(flat, ahead)) + rng.range(-0.15, 0.15);
        input.stick.x = Math.sin(a);
        input.stick.y = Math.cos(a);
      }
      for (const e of sim.events) if (e.type === 'swingSweet') due = t + rng.range(0.1, 0.3);
      const falls = dot(s.velocity, s.up) < 0;
      if (s.speed > 6) moved = t;
      const stuck = t - moved > 1.2;
      let wants = true;
      if (hand === 'tap') wants = held ? t - since < 0.55 : t - since > 0.25;
      else if (hand === 'light') wants = held ? t < due : s.supported || (falls && t - since > 0.25) || t - since > 1.2;
      else if (hand === 'drive') wants = (far < 32 && high > 4) || (stuck && (held ? t - since < 1.5 : t - since > 0.6));
      input.actions.length = 0;
      if (wants !== held) {
        held = wants;
        since = t;
        due = Infinity;
        input.action.down = held;
        input.action.since = now;
        input.actions.push({ kind: held ? 'press' : 'release', time: now });
      }
      sim.advance(input, dt, now);
    };
  }

  // The ring courses, and the first fourteen numbers that make a course of the day.
  const content = await imp('src/world/content/index.ts');
  const { dailyCourse } = await imp('src/world/content/daily.ts');
  const { courses } = content.generateContent({ seed: planet.DEFAULT_PLANET_SEED, layout: city.layout, query: city.leafy });
  const days = Array.from({ length: 14 }, (_, i) => dailyCourse(`day${i + 1}`, i + 1, city.layout, city.leafy)).filter(Boolean);
  const all = [...Object.values(courses).filter((c) => c.kind === 'rings'), ...days];

  if (name === 'corners') {
    let n = 0;
    for (const course of all) {
      const path = new bot.CoursePath(course.path);
      for (const corner of cornersOf(path)) {
        for (let k = 0; k < TRIES; k++) {
          for (const hand of HANDS.length ? HANDS : HANDS_OF.corners) if (n++ % parts === part) put({ n, id: course.id, at: Math.round(corner), hand, ...bend(path, corner, hand, new random.Rng(random.mixSeed(Math.round(corner), k + 1)))});
        }
      }
    }
    return;
  }

  const modes = await imp('src/modes/index.ts');
  let n = 0;
  for (const course of all) {
    for (let k = 0; k < TRIES; k++) {
      if (n++ % parts !== part) continue;
      const thumb = ringThumb(course, new random.Rng(k + 1));
      const d = modes.challengeById(course.id) ?? { id: course.id, name: '', description: '', kind: 'rings', medalTimes: { gold: 1, silver: 2, bronze: 3 } };
      const run = bot.runCourse(world, d, course, thumb, { seconds: 120, controls: 'stick', onStep: (_, mode) => (thumb.next = mode.next) });
      put({ n, id: course.id, rings: course.rings.length, through: run.progress - run.counts.misses, time: run.finished ? round(run.time) : null, medal: run.medal });
    }
  }

  function chartOf(p) {
    const c = chart.localToChart(p.x, p.y, p.z, V());
    return [Math.round(c.x), Math.round(c.z)];
  }

  /** Where a course turns by more than 40° (m along it). */
  function cornersOf(path) {
    const at = (s) => {
      const a = V();
      const b = V();
      path.pointAt(s - 1, a);
      path.pointAt(s + 1, b);
      return unit(minus(b, a));
    };
    const turn = (s, r) => Math.acos(Math.min(1, dot(at(s - r), at(s + r))));
    const out = [];
    for (let s = 30; s < path.length - 45; s += 2) {
      if (turn(s, 12) < 0.7) continue;
      let best = s;
      for (let k = s; k < s + 24 && k < path.length - 45; k++) if (turn(k, 6) > turn(best, 6) + 1e-3) best = k;
      out.push(best);
      s = best + 26;
    }
    return out;
  }

  /** One corner: from some 110 m before it, in the air at a swing's speed. */
  function bend(path, corner, hand, rng) {
    const from = Math.max(4, corner - rng.range(95, 120));
    const p = V();
    const q = V();
    path.pointAt(from, p);
    path.pointAt(from + 3, q);
    const up = unit(p);
    const ahead = level(minus(q, p), up);
    const sim = newSim(add(p, up, 1), ahead);
    Object.assign(sim.player.p, add(p, up, rng.range(12, 20)));
    Object.assign(sim.player.v, ahead.scale(rng.range(17, 25)));
    sim.player.supported = false;
    const at = bot.newProjection();
    let hint = -1;
    let way = ahead;
    let look = 0;
    let held = false;
    let since = -1;
    let due = Infinity;
    let begun = -1;
    let walls = 0;
    while (sim.time < 14) {
      const s = sim.snapshot;
      const t = sim.time;
      for (const e of sim.events) {
        if (e.type === 'swingSweet') due = t + rng.range(0.1, 0.3);
        else if (e.type === 'lineAttached') due = Infinity;
        else if (e.type === 'wallrunStart' && begun >= 0) walls++;
      }
      path.project(s.position, hint, 60, at);
      hint = at.segment;
      if (t >= look) {
        look = t + 0.1;
        path.pointAt(at.along + LEAD, q);
        way = level(minus(q, s.position), s.up);
        sim.setStick(way, 1);
      }
      const off = Math.acos(Math.max(-1, Math.min(1, dot(s.velocity, way) / (s.speed || 1))));
      const falls = dot(s.velocity, s.up) < 0;
      // Whoever wants to go round a corner holds on: that is what an arm is for.
      const wants = hand === 'hold' || (held ? t < due || off > 0.5 : since < 0 || s.supported || (falls && t - since > 0.25) || off > 0.6);
      if (wants !== held) {
        held = wants;
        since = t;
        due = Infinity;
        press(sim, held);
      }
      if (begun < 0 && at.along > corner - 30) begun = t;
      if (begun >= 0 && at.along > corner + 35 && at.lateral < 12) return { time: round(t - begun), walls };
      if (begun >= 0 && t - begun > 4.5) break;
      sim.clearEvents();
      sim.step();
    }
    return { time: null, walls };
  }

  /** The stick along the street, and at the next ring once that is near; HAND by eye. */
  function ringThumb(course, rng) {
    const path = new bot.CoursePath(course.path);
    const at = bot.newProjection();
    const to = V();
    let hint = 0;
    let look = 0;
    let way = null;
    let held = false;
    let since = 0;
    let due = null;
    return {
      name: 'thumb',
      next: 0,
      act(sim) {
        const s = sim.snapshot;
        const t = sim.time;
        const { up, velocity: v } = s;
        // Whoever has gone past one goes on to the one after it.
        let k = Math.min(this.next, course.rings.length - 1);
        const gone = minus(s.position, course.rings[k].center);
        if (k + 1 < course.rings.length && dot(gone, course.rings[k].normal) > 2 && len(gone) < 60) k++;
        const ring = course.rings[k];
        const off = minus(ring.center, s.position);
        const high = dot(off, up);
        const flat = add(off, up, -high);
        const far = len(flat) || 1;
        const climb = dot(v, up);
        const along = add(v, up, -climb);
        if (t >= look) {
          look = t + 0.1;
          hint = path.project(s.position, hint, 40, at).segment;
          if (ring.along - at.along > 34) path.pointAt(at.along + 32, to);
          else Object.assign(to, ring.center);
          const l = level(minus(to, s.position), up);
          const a = rng.range(-0.125, 0.125);
          way = add(l.scale(Math.cos(a)), cross(up, l), Math.sin(a));
          sim.setStick(way, 1);
        }
        // Flying on from here: when is it at the ring, and how far over the middle of it (or, less than nothing, under)?
        const time = far / Math.max(4, dot(along, flat) / far);
        const over = climb * time - 10 * time * time - high;
        const turn = len(along) > 5 ? Math.acos(Math.max(-1, Math.min(1, dot(along, way) / len(along)))) : 0;
        const long = t - since;
        let wants = held;
        if (held) {
          if (turn > 0.45 || long < 0.35) wants = true;
          else if (time < 1.6 && Math.abs(over) < 0.5 * ring.radius && climb > -4) wants = false;
          else if ((s.left.active || s.right.active) && s.swingAngle > 0.55 && climb > 0) wants = false;
          else if (high < -9 && over > 0.8 * ring.radius && s.altitude > 14 && climb > -12) wants = false;
        } else if (long > 0.15 && turn > 0.6) wants = true;
        else if (long > 0.25 && (s.altitude < 5 || (over < -0.5 * ring.radius && (climb < 2 || over < -3 * ring.radius)))) wants = true;
        if (wants === held) due = null;
        else if (t >= (due ??= t + 0.1)) {
          held = wants;
          since = t;
          due = null;
          press(sim, held);
        }
      },
    };
  }
}

// --- Vectors -----------------------------------------------------------------------------------------

function V(x = 0, y = 0, z = 0) {
  return { x, y, z, scale: (k) => V(x * k, y * k, z * k) };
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
function round(x) {
  return Math.round(x * 100) / 100;
}
