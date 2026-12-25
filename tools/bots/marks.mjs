#!/usr/bin/env node
/**
 * Every mission by an ordinary thumb, which points about at whatever is marked and has HAND after its own fashion: how
 * soon does the car get there? What there is to be done there (a throw, a slap, a word with somebody) the story's robot
 * does (src/story/robot.ts), so that the way is all that is measured. The tests hold a few marks to DESIGN §3.12; this
 * asks for all of them, in the theatre the tests play the story in.
 *
 *   node tools/bots/marks.mjs [--missions pizza,legs] [--hand hold,tap,light,drive] [--seeds 1,77]
 *                             [--patience 60] [--high 6] [--jobs 4] [--list] [--see "Table two"]
 *
 * `--hand`: `hold` never lets go of HAND, `tap` presses it for half a second again and again, `light` lets go a moment
 * after it lights up, `drive` stays on the road and presses it in front of what is up high. `--seeds` are planets.
 * A mark is up high from `--high` metres on. After `--patience` seconds the robot goes there instead. `--list` prints
 * every mark, `--see` what the car does on the way to one, five times a second.
 *
 * All missions take half a minute with four hands, on four cores. DESIGN §3.12 has what they came to on two planets
 * (`--seeds 5150,1`).
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const arg = (name, d) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : d);
const list = (name, d) => String(arg(name, d)).split(',').filter(Boolean);
const HANDS = list('hand', 'hold,tap,light,drive');
const PATIENCE = Number(arg('patience', 60));
const HIGH = Number(arg('high', 6));
const JOBS = Number(arg('jobs', availableParallelism()));
const SEE = arg('see', null);
const DT = 1 / 30;
/** No mission takes longer than this (s). */
const ENOUGH = 1500;
const MARK = 'ROW ';

if (argv.includes('--part')) await play(...arg('part').split('/').map(Number));
else await tell();

// --- The parent: shares the missions out and adds them up --------------------------------------------

async function tell() {
  const lines = await Promise.all(Array.from({ length: JOBS }, (_, i) => child([...argv, '--part', `${i}/${JOBS}`])));
  const rows = lines.flat().sort((a, b) => a.n - b.n);
  if (argv.includes('--list')) for (const r of rows) console.log(' ', JSON.stringify(r));
  const marks = rows.filter((r) => r.mark !== undefined);
  for (const hand of HANDS) {
    for (const [where, some] of [['up high', (r) => r.high >= HIGH], ['down low', (r) => r.high < HIGH]]) {
      const all = marks.filter((r) => r.hand === hand && some(r));
      if (all.length === 0) continue;
      const time = all.map((r) => r.time ?? PATIENCE);
      const there = Math.round((100 * all.filter((r) => r.time !== null).length) / all.length);
      console.log(`${hand}, ${where}: ${there} % of ${all.length} marks; half of them within ${middle(time).toFixed(1)} s, nine in ten within ${middle(time, 0.9).toFixed(1)}`);
    }
  }
  const slow = marks.filter((r) => r.time === null || r.time > PATIENCE / 2);
  if (slow.length > 0) console.log('\nslow, or never:');
  for (const r of slow) console.log(`  ${r.mission} on planet ${r.seed}, ${r.hand}: ${r.mark}, ${r.high} m up, from ${r.from} m off and ${r.rise} m below it: ${r.time === null ? 'never' : `${r.time} s`}`);
  const open = rows.filter((r) => r.mark === undefined && !r.finished);
  console.log(open.length === 0 ? '\nevery mission finished' : `\nNOT FINISHED: ${open.map((r) => `${r.mission} on planet ${r.seed}, ${r.hand} (${r.last})`).join('; ')}`);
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
    p.on('close', (code) => (code ? fail(new Error(`exit ${code}`)) : done(out.split('\n').filter((l) => l.startsWith(MARK)).map((l) => JSON.parse(l.slice(MARK.length))))));
  });
}

// --- A child: every so-manieth mission ---------------------------------------------------------------

async function play(part, parts) {
  const imp = async (p) => (await runnerImport(resolve(root, p))).module;
  const { theatre, only } = await imp('tests/story/theatre.ts');
  const { MISSIONS } = await imp('src/story/missions/index.ts');
  const { DEFAULT_PLANET_SEED } = await imp('src/world/planet/config.ts');
  const { Rng } = await imp('src/core/rng.ts');
  const ids = list('missions', MISSIONS.map((m) => m.id).join(','));
  let n = 0;
  for (const seed of list('seeds', DEFAULT_PLANET_SEED).map(Number)) {
    for (const mission of MISSIONS.filter((m) => ids.includes(m.id))) {
      for (const hand of HANDS) {
        if (n++ % parts !== part) continue;
        const t = theatre({ seed, script: only(mission), opened: mission !== MISSIONS[0], skip: true });
        for (const row of round(t, mission, hand, new Rng(4711))) console.log(MARK + JSON.stringify({ n, seed, mission: mission.id, hand, ...row }));
      }
    }
  }
  // The runner's own server would keep it waiting.
  process.exit(0);
}

/** One mission, from the question mark to the front page. */
function round(t, mission, hand, rng) {
  const { story, sim, notes, play: deeds } = t;
  const rows = [];
  const thumb = newThumb(hand, rng);
  let now = 0;
  let mark = null;
  let row = null;
  let begun = 0;
  let there = 0;
  let never = false;
  const reached = () => {
    if (row && row.time === null && !never) row.time = Math.round((now - begun) * 10) / 10;
  };
  const by = (thumbs) => {
    now += DT;
    t.frame(DT, thumbs);
  };
  story.begin();
  while (now < ENOUGH && (story.busy || !story.isDone(mission.id))) {
    const next = story.s.hero.held ? null : nearest(mark);
    if (!next) {
      // A scene, a page, or something the robot knows how to do. What was marked has done its part.
      reached();
      mark = row = null;
      never = false;
      thumb.rest(now);
      by(true);
      continue;
    }
    const at = placeOf(next);
    const s = sim.current;
    const off = minus(at, s.position);
    const high = dot(off, s.up);
    const far = Math.sqrt(Math.max(0, dot(off, off) - high * high));
    if (next !== mark) {
      reached();
      mark = next;
      begun = now;
      there = 0;
      never = false;
      const ground = t.host.query.groundAt(at, { radius: 0, normal: {}, surface: 'ground', water: false, slope: 0 });
      row = { mark: next.label ?? notes.objectives.at(-1) ?? '?', high: Math.round(len(at) - ground.radius), from: Math.round(far), rise: Math.round(high), time: null };
      rows.push(row);
    }
    // Somebody one throws to is reached as soon as a throw is.
    const near = Math.hypot(far, high) < 8 || (far < 7 && Math.abs(high) < 11 && s.supported) || [...deeds.throws.catchers].some((c) => nearCatcher(c, at, s.position));
    if (near) reached();
    if (row.time !== null) {
      // There. A moment later the robot does what there is to do, and once more, if it was not that.
      there += DT;
      if (there > 0.8) {
        if (there > 2.4) there = 0;
        thumb.rest(now);
        by(true);
        continue;
      }
    } else if (now - begun > PATIENCE) {
      // The robot goes there instead, and does the rest as well.
      never = true;
      thumb.rest(now);
      by(true);
      continue;
    }
    const thumbs = thumb.on(now, s, at, far, high, near, notes.events, t.thumbAt);
    if (SEE && row?.mark.startsWith(SEE) && row.time === null && Math.floor(now * 5) !== Math.floor((now - DT) * 5)) {
      const holds = (s.left.active ? 'L' : '-') + (s.right.active ? 'R' : '-');
      console.error(`${now.toFixed(1)} ${s.mode}, ${far.toFixed(0)} m off and ${high.toFixed(0)} below, ${s.speed.toFixed(0)} m/s, ${s.altitude.toFixed(0)} m up; HAND ${thumbs.hand ? 'held' : 'free'}, lines ${holds}${s.haul.on ? ', on its way up' : s.haul.offered ? ', a way up on offer' : ''}`);
    }
    by(thumbs);
  }
  rows.push({ finished: story.isDone(mission.id), last: notes.objectives.at(-1) ?? '' });
  return rows;

  /** The nearest mark, or the one it is on the way to unless another is nearer by far. */
  function nearest(last) {
    let best = null;
    let least = Infinity;
    for (const m of story.s.markers) {
      if (m.hidden?.() || m.aside) continue;
      const d = len(minus(placeOf(m), sim.current.position)) - (m === last ? 15 : 0);
      if (d < least) [least, best] = [d, m];
    }
    return best;
  }

  function nearCatcher(c, at, from) {
    const p = { x: 0, y: 0, z: 0 };
    return c.at(p) && len(minus(p, at)) < 6 && len(minus(p, from)) < 0.9 * c.reach;
  }
}

function placeOf(m) {
  return { ...(typeof m.at === 'function' ? m.at() : m.at) };
}

/** One thumb on the stick, looking ten times a second and some 9° askew at the most; one on HAND. */
function newThumb(hand, rng) {
  let held = false;
  let since = 0;
  let due = Infinity;
  let look = 0;
  let stick = { stick: 1, aside: 0 };
  let heard = 0;
  let moved = 0;
  let back = 0;
  let last = 0;
  return {
    /** Off the glass: when it comes down again that is a press of its own. */
    rest(now) {
      held = false;
      since = moved = now;
      due = Infinity;
    },
    on(now, s, at, far, high, near, events, thumbAt) {
      if (now >= look) {
        look = now + 0.1;
        const to = thumbAt(at);
        const a = Math.atan2(to.aside, to.stick) + rng.range(-0.15, 0.15);
        stick = { stick: Math.cos(a), aside: Math.sin(a) };
      }
      for (; heard < events.length; heard++) if (events[heard].type === 'swingSweet') due = now + rng.range(0.1, 0.3);
      if (s.speed > 6) moved = now;
      const stuck = now - moved > 1.2;
      const falls = dot(s.velocity, s.up) < 0;
      let wants = true;
      if ((near && s.supported) || (!held && now - since < 0.2)) wants = false;
      else if (hand === 'tap') wants = held ? now - since < 0.55 : now - since > 0.25;
      else if (hand === 'light') wants = held ? now < due : s.supported || (falls && now - since > 0.25) || now - since > 1.2;
      else if (hand === 'drive') wants = (far < 32 && high > 4) || (stuck && (held ? now - since < 1.5 : now - since > 0.6));
      if (wants !== held) {
        held = wants;
        since = now;
        due = Infinity;
      }
      // Pulled back the car turns about once and then keeps that way (DESIGN §3.10): whoever sees that it gets
      // further off points again.
      back = stick.stick < -0.5 && s.supported && far > last ? back + DT : stick.stick > -0.5 || back > 1.5 ? 0 : back;
      last = far;
      const rests = back > 1.2 || (near && s.supported && far < 4);
      return { hand: held, slap: false, stick: rests ? 0 : stick.stick, aside: rests ? 0 : stick.aside };
    },
  };
}

// --- Vectors -----------------------------------------------------------------------------------------

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function len(a) {
  return Math.sqrt(dot(a, a));
}
function minus(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
