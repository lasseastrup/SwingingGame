/**
 * 4. CAR WITH LEGS? The competition: taller, cooler, and with a full stop where the car has a question.
 * A race over the roofs to the foot of the Needle, and what is behind the sunglasses.
 */
import { newRayHit, newSphereContact } from '../../contracts/world';
import { addScaled, dist, len, normalize, sub, v3 } from '../../sim/vec';
import type { Actor } from '../../contracts/story';
import type { LookState } from '../../contracts/look';
import type { Point2 } from '../../contracts/city';
import { around, beside, dolly } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Places, RoofSpot, Spot } from '../places';
import type { Stage } from '../stage';
import { highStreet } from './arms';
import { above, hourAt, meet, skyward, Track } from './kit';

/** The way: over these roofs, then down the high street to the Needle. */
interface Course {
  roofs: RoofSpot[];
  /** Where feet go, roof by roof, then along the street to the line. */
  way: Spot[];
  track: Track;
  /** Metres along the track at each point of the way. */
  at: number[];
  finish: Spot;
}

const known = new WeakMap<Places, Course>();

/** Roofs a leap apart round the middle of town, ending at one end of the high street. */
function course(p: Places): Course {
  let c = known.get(p);
  if (c) return c;
  const street = highStreet(p).street;
  const needle = p.landmark('needle');
  const goal: Point2 = needle ? [needle.x, needle.z] : [0, 0];
  let best: RoofSpot[] = [];
  let bestCost = Infinity;
  let bestEnd = 0;
  for (const end of [0, 1]) {
    const e = end === 0 ? street.points[0] : street.points[street.points.length - 1];
    const a0 = Math.atan2(e[1], e[0]);
    const radius = Math.hypot(e[0], e[1]) + 42;
    for (const way of [1, -1]) {
      const picked: RoofSpot[] = [];
      let cost = 0;
      for (let n = 9; n >= 1; n--) {
        const a = a0 + (way * n * 11 * Math.PI) / 180;
        const x = Math.cos(a) * radius;
        const z = Math.sin(a) * radius;
        const last = picked[picked.length - 1];
        let next: RoofSpot | null = null;
        let nextCost = Infinity;
        for (const r of p.roofs) {
          if (r.height < 16 || r.height > 80) continue;
          const off = Math.hypot(r.x - x, r.z - z);
          const hop = last ? Math.hypot(r.x - last.x, r.z - last.z) : 50;
          if (off > 48 || hop < 28) continue;
          let c1 = off + 0.7 * Math.abs((last?.height ?? 22) - r.height) + Math.max(0, hop - 70);
          // The first one is for talking on.
          if (!last && p.room(r) < 6.4) c1 += 90;
          if (c1 >= nextCost) continue;
          nextCost = c1;
          next = r;
        }
        if (!next) {
          cost += 90;
          continue;
        }
        cost += nextCost;
        picked.push(next);
      }
      if (cost >= bestCost || picked.length < 3) continue;
      bestCost = cost;
      best = picked;
      bestEnd = end;
    }
  }
  if (best.length < 3) best = [...p.roofs].slice(0, 5);
  // Down the high street from that end, as far as the Needle.
  const line = bestEnd === 0 ? [...street.points] : [...street.points].reverse();
  const run = new Track(line);
  const to = run.find(goal[0], goal[1]);
  const ground: Spot[] = [];
  for (let s = 14; s < to; s += 40) ground.push(run.spot(p, s));
  const finish = run.spot(p, to);
  const way = [...best, ...ground, finish];
  const track = new Track(way.map((w) => [w.x, w.z] as Point2));
  const at = [0];
  for (let i = 1; i < way.length; i++) at.push(at[i - 1] + Math.hypot(way[i].x - way[i - 1].x, way[i].z - way[i - 1].z));
  // Everybody faces where they are going.
  for (let i = 0; i + 1 < way.length; i++) way[i].ahead = p.facing(way[i], way[i + 1].x, way[i + 1].z).ahead;
  c = { roofs: best, way, track, at, finish };
  known.set(p, c);
  return c;
}

export const legs: Mission = {
  id: 'legs',
  number: 4,
  title: { lead: 'CAR WITH', word: 'LEGS?', line: 'title.legs', colour: 'teal', finePrint: 'Do not compare cars. Cars can tell.' },
  giver: { who: 'legs' },
  where: (p) => course(p).way[0],
  hour: 15.6,
  place: 'The roofs',
  reward: { fans: 6000, bolts: 250 },
  front: { headline: 'CAR BEATS CAR', subhead: 'Loser “was strolling”' },
  scenes: ['legs'],
  furniture: ['finish', 'beacon'],
  beats: ['theCompetition', 'race', 'theQuestionMark'],
  *play(k, giver) {
    const c = course(k.places);
    const { a: rival, at } = meet(k, legs, giver, 5.2);
    k.traffic(0.5);
    yield* k.beat('theCompetition', (k) => theCompetition(k, rival, at));
    const untilWon = (k: Stage) => k.attempt((k, tries) => race(k, rival, c, tries), (k) => again(k, rival, c));
    yield* k.beat('race', untilWon, () => sideBySide(k, rival, c));
    yield* k.beat('theQuestionMark', (k) => theQuestionMark(k, rival, c), () => k.hero.place(c.finish));
  },
};

function* theCompetition(k: Stage, rival: Actor, at: Spot): Flow {
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      const feet = rival.position(v3());
      // From the good shoes up. It takes a while. It is meant to.
      const t0 = k.time;
      k.camera.cut(
        dolly(beside(feet, at.ahead, 3.4, 0.35, 1.2, v3()), beside(feet, at.ahead, 5.2, 2.4, 1.9, v3()), () => above(feet, 0.4 + 2.2 * Math.min(1, k.time - t0)), { seconds: 2.6, fov: 34, fovTo: 40 }),
      );
      rival.play('handsOnHips');
      yield* k.wait(2.4);
      k.hero.feel('surprised', 1.6);
      yield* k.answer('inspect', 1.2);
      // The Announcer reads what is on the card.
      k.camera.cut(around(() => rival.head(v3()), at.ahead, { distance: 7, distanceTo: 5.8, yaw: 24, yawTo: 10, pitch: -8, lift: -0.6, fov: 38, seconds: 4 }));
      yield* k.title({ lead: 'CAR WITH', word: 'LEGS?', colour: 'teal', kicker: 'Mission 4', seconds: 2.6 }, 'title.legs');
      k.music('dialogue');
      rival.play('shrug');
      yield* k.say('legs.noMark');
      yield* k.title({ lead: 'CAR WITH', word: 'LEGS.', colour: 'teal', finePrint: legs.title.finePrint, seconds: 2.4 }, 'title.legsNo');
      k.music('dialogue');
      yield* k.converse(rival, 'legs.fullStop', 0.2, 'legs.sweet');
      yield* k.answer('shrug', 1.1);
      k.camera.cut(k.overCar(rival, -1));
      rival.play('point');
      yield* k.say('legs.toHere');
      yield* k.wait(0.3);
      yield* k.converse(rival, 'legs.race');
      yield* k.answer('flex', 1.1);
    },
    { release: 0 },
  );
}

/** This many metres of the course he strolls in a second before he starts to mean it; and how much longer (s) he strolls every time he has won. */
const STROLL = 6;
const LONGER = 30;
/** Farther ahead than this (m) he stops on the next roof to be looked at, until the car is this near. */
const SHOW_OFF = 48;
const ENOUGH = 26;
const POSES = ['handsOnHips', 'dance', 'bow', 'wave'] as const;

/** On their marks. */
function sideBySide(k: Stage, rival: Actor, c: Course): void {
  const start = c.way[0];
  k.hero.place(startingBox(k, start));
  rival.place(beside(start.point, start.ahead, -1, 0, -1.8, v3()), start.ahead);
  rival.play('idle');
}

/**
 * Beside the other one, with nothing against the car and nothing between it and the chase camera. People keep
 * all sorts of things on their roofs, and the camera goes through those: the car would be behind them.
 */
function startingBox(k: Stage, start: Spot): Spot {
  const { query } = k.host;
  const contacts = [newSphereContact()];
  const hit = newRayHit();
  const from = v3();
  const way = v3();
  let first: Spot | null = null;
  for (const [along, aside] of [[-2.2, 2.4], [-2.2, 4], [0.4, 2.4], [0.4, 4], [3, 2.4], [3, 4], [-4.8, 2.4], [-4.8, 4]] as const) {
    const s = k.places.floor(beside(start.point, start.ahead, along, 0, aside, v3()), start.ahead);
    first ??= s;
    if (Math.abs(len(s.point) - len(start.point)) > 0.4) continue;
    const car = k.places.stand(s);
    if (query.collideSphere(car, 0.98, contacts) > 0) continue;
    const seen = [-0.9, 0, 0.9].every((side) => {
      beside(car, start.ahead, 0, 0, side, from);
      sub(way, beside(car, start.ahead, -6.5, 1.5, 0, way), from);
      const far = normalize(way, way);
      return !query.raycast(from, way, far, hit);
    });
    if (seen) return s;
  }
  return first!;
}

function* race(k: Stage, rival: Actor, c: Course, tries = 1): Flow {
  const total = c.track.length;
  sideBySide(k, rival, c);
  k.piece('finish', c.finish);
  for (let i = 1; i < c.roofs.length; i++) k.piece('beacon', c.way[i], { seed: i });
  k.clearRoad(c.finish.point, 40, 120);
  const free = k.own(k.hero.hold());
  k.music('chase');
  k.camera.release(0.8);
  for (const n of ['3', '2', '1']) {
    k.shout(n, 'count');
    k.cue('countdown');
    yield* k.wait(0.8);
  }
  k.shout('GO', 'great');
  k.cue('go');
  free();

  const o = k.objective('First to the Needle');
  const from = k.time;
  let gate = 1;
  let mine = 0;
  let theirs = 0;
  let step = 1;
  let posing = false;
  let poses = 0;
  const patience = total / STROLL + LONGER * (tries - 1);
  const p = v3();
  k.marker(() => above(c.way[gate].point, gate < c.roofs.length ? 3 : 4), { kind: 'course', label: gate < c.roofs.length ? undefined : 'The Needle' });
  k.marker(() => rival.head(p), { kind: 'person', label: 'Legs', aside: true });
  k.each((gdt) => {
    if (gdt <= 0) return;
    const [x, z] = k.places.chart(k.hero.at);
    // Up to the next beacon and no farther, until it has been passed.
    const at = c.track.find(x, z, mine, 60);
    mine = Math.max(mine, Math.min(at, c.at[gate]));
    while (gate < c.way.length - 1 && near(k, c, gate, at)) {
      mine = Math.max(mine, c.at[gate]);
      gate++;
      k.cue('bell', k.hero.at);
      k.burst('stars', k.hero.at, 0.5);
    }
    const [lx, lz] = k.places.chart(rival.position(p));
    theirs = c.track.find(lx, lz, theirs, 60);
    const waited = k.time - from;
    const ahead = theirs - mine;
    const there = rival.arrived || Math.hypot(lx - c.way[step].x, lz - c.way[step].z) < 1.5;
    if (posing) {
      if (ahead > ENOUGH && waited < patience) return;
      posing = false;
      rival.face(null);
      rival.play('idle');
    } else if (there && step < c.roofs.length && ahead > SHOW_OFF && waited < patience) {
      posing = true;
      rival.face(k.hero.at);
      rival.play(POSES[poses++ % POSES.length]);
      return;
    }
    if (there) step = Math.min(c.way.length - 1, step + 1);
    // Never far away, a little in front at first; whoever dawdles is not waited for all day.
    const share = mine / total;
    const lead = 15 - 24 * Math.max(0, (share - 0.55) / 0.45) + 3.2 * Math.max(0, waited - patience);
    const want = mine + lead;
    rival.goTo(c.way[step].point, Math.min(27, Math.max(5, 14 + (want - theirs) * 0.7)));
    o.text(mine > theirs + 2 ? 'First to the Needle: you’re ahead!' : 'First to the Needle');
  });
  k.fork(banter(k, rival, () => mine / total, () => theirs - mine));
  yield* k.until(() => k.hero.to(c.finish.point) < 13 || theirs > total - 2);
  if (k.hero.to(c.finish.point) >= 13) k.fail('second');
  k.slow(0.2, 0.05);
  k.photograph();
  k.shout('BY A BUMPER', 'great');
  k.cue('success');
  k.burst('confetti', k.hero.at, 2.4);
  k.hero.feel('joy', 3);
  yield* k.wait(0.8);
  k.slow(1, 0.4);
  yield* k.wait(0.7);
}

/** A beacon is passed by coming near it, or by going by it overhead; not by driving underneath. */
function near(k: Stage, c: Course, gate: number, along: number): boolean {
  const g = c.way[gate];
  if (dist(k.hero.at, g.point) < 19) return true;
  if (gate >= c.roofs.length) return along > c.at[gate] - 2;
  const [x, z] = k.places.chart(k.hero.at);
  return Math.hypot(x - g.x, z - g.z) < 24 && Math.hypot(k.hero.at.x, k.hero.at.y, k.hero.at.z) > Math.hypot(g.point.x, g.point.y, g.point.z) - 6;
}

function* banter(k: Stage, rival: Actor, share: () => number, behind: () => number): Flow {
  yield* k.until(() => share() > 0.07);
  yield* k.say('legs.stroll', { channel: 'radio' });
  yield* k.until(() => share() > 0.42);
  yield* k.say('legs.jog', { channel: 'radio' });
  const p = v3();
  yield* k.until(() => {
    rival.position(p);
    const higher = Math.hypot(k.hero.at.x, k.hero.at.y, k.hero.at.z) - Math.hypot(p.x, p.y, p.z);
    return share() > 0.8 || (share() > 0.55 && behind() > 0 && higher > 7);
  });
  yield* k.say('legs.above', { channel: 'radio' });
}

function* again(k: Stage, rival: Actor, c: Course): Flow {
  yield* k.scene(
    function* (k) {
      const s = c.finish;
      k.music('dialogue');
      rival.place(s.point, { x: -s.ahead.x, y: -s.ahead.y, z: -s.ahead.z });
      rival.play('dance');
      k.cue('fail');
      k.camera.cut(k.closeUp(rival, 1));
      yield* k.say('legs.again');
      yield* k.fade(1, 0.35);
      rival.place(c.way[0].point, c.way[0].ahead);
      k.hero.place(c.way[0]);
      k.ui.fade(0, 0.4);
    },
    { release: 0 },
  );
}

/** Up here, after, with the Moon rather large. */
function* theQuestionMark(k: Stage, rival: Actor, c: Course): Flow {
  // (It is still that evening when they have finished talking.)
  const evening = (patch: Partial<LookState>) => k.look(patch);
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      const s = c.finish;
      k.hero.place(k.places.floor(beside(s.point, s.ahead, 3, 0, 1.6, v3()), { x: -s.ahead.x, y: -s.ahead.y, z: -s.ahead.z }));
      rival.place(beside(s.point, s.ahead, -4, 0, -0.6, v3()), s.ahead);
      yield* k.wait(0.2);
      rival.face(k.hero.at);
      rival.play('think');
      k.camera.cut(k.closeUp(rival, 1, { distance: 5.2 }));
      yield* k.wait(1.2);
      yield* k.say('legs.huh');
      yield* k.wait(0.6);
      yield* k.fade(1, 0.5);
      // A roof with a view. Neither of them says which way it faces.
      const moon = k.moonward();
      const roof = k.places.roof(k.places.chart(s.point), { min: 24, max: 110, atLeast: 30, within: 220, view: moon }) ?? c.roofs[c.roofs.length - 1];
      const seat = { ...roof, ahead: k.places.floor(roof.point, moon).ahead };
      // It has come down to where two can look at it without lying on their backs.
      const low = skyward(roof.point, moon, 15);
      evening({ hour: hourAt(roof, 18.6), warmth: 0.25, moonToward: low, moonSize: Math.max(k.host.look.moonSize, 2.4), snap: true });
      k.hero.place(k.places.floor(beside(seat.point, seat.ahead, 0, 0, 1.7, v3()), seat.ahead));
      const beside1 = k.places.floor(beside(seat.point, seat.ahead, 0, 0, -1.7, v3()), seat.ahead);
      rival.place(beside1.point, seat.ahead);
      rival.face(null);
      rival.play('sit');
      k.hero.feel('neutral');
      const at = (forward: number, height: number, right: number) => beside(seat.point, seat.ahead, forward, height, right, v3());
      k.camera.cut(dolly(at(-9.8, 1.6, 0.3), at(-11.8, 1.8, 0.1), addScaled(v3(), at(-10.8, 1.7, 0), skyward(roof.point, moon, 5.2), 60), { seconds: 9, fov: 44 }));
      k.ui.fade(0, 0.8);
      yield* k.wait(1.6);
      yield* k.say('legs.howLost');
      yield* k.wait(0.7);
      // From its other side, so that whoever is listening is in the picture too.
      k.camera.cut(dolly(at(4.4, 1.2, -5.2), at(3.8, 1.1, -4.6), at(0.3, 1, -0.9), { seconds: 7, fov: 38 }));
      yield* k.say('legs.stopped');
      yield* k.wait(1.1);
      k.camera.cut(k.portrait({ distance: 5, yaw: -24, yawTo: -16 }));
      k.hero.feel('sad', 2.2);
      yield* k.wait(1.3);
      k.camera.cut(k.overCar(rival, -1));
      rival.play('point');
      yield* k.say('legs.glasses');
      k.camera.cut(k.portrait({ distance: 5.2, distanceTo: 4.4, yaw: 16, yawTo: 4 }));
      k.cue('equip', k.hero.at);
      k.host.wear({ eyes: 'sunglasses' });
      k.hero.feel('smug');
      k.hero.gesture('thumbsUp', 1.3);
      yield* k.wait(1.5);
      rival.place(beside(k.hero.at, seat.ahead, 0, 0, -3.6, v3()), seat.ahead);
      rival.place(k.places.floor(rival.position(v3()), seat.ahead).point, seat.ahead);
      rival.face(k.hero.at);
    },
    { release: 0.8 },
  );
  // High… whatever this is.
  yield* k.part(function* (k) {
    const o = k.objective('High five Legs');
    k.chat('legs.whatever');
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP' }, () => k.hero.to(rival.position(v3())) < 9);
    k.marker(() => rival.head(v3()), { kind: 'person', hidden: () => k.hero.to(rival.position(v3())) < 9 });
    yield* k.five(rival, { reach: 8.5 });
    o.stopClock();
    k.slow(0.14, 0.04);
    k.photograph();
    k.cue('giantFive', rival.palm(v3()), 0.8);
    k.burst('stars', rival.palm(v3()), 1.8);
    k.ui.flash('#e8fbff', 0.3);
    yield* k.wait(0.8);
    k.slow(1, 0.4);
    rival.play('cheer', 2);
    yield* k.wait(1.1);
  });
}
