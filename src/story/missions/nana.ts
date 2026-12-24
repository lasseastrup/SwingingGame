/**
 * 10. A CAR. → CAR WITH NANA? → CAR WITH ARMS. Home again, with nothing to hold on with. Somebody asks,
 * over the whole city, whether somebody can give it a hand; it turns out that everybody can. Then it
 * does what it was built for: it drives, at a normal speed, to whoever ordered it.
 */
import type { Actor, CastId } from '../../contracts/story';
import type { Vec3 } from '../../contracts/world';
import { newGroundSample } from '../../contracts/world';
import { addScaled, copy, cross, lerpV, normalize, projectOnPlane, scale, sub, v3 } from '../../sim/vec';
import { around, beside, dolly, smooth } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Piece } from '../pieces';
import type { Places, Spot } from '../places';
import type { Stage } from '../stage';
import { highStreet } from './arms';
import { above, block, facing, hourAt, Track, upAt } from './kit';

/** How high above the high street the Moon lets go of it (m). */
const HEIGHT = 900;
/** The last drive: how far (m), and how fast ordinary cars go (m/s). */
const WAY = 330;
const NORMAL = 9.5;

export const nana: Mission = {
  id: 'nana',
  number: 10,
  title: { lead: 'CAR WITH', word: 'NANA?', line: 'title.nana', colour: 'pink', finePrint: 'Nana may contain biscuits.' },
  // It follows on the Moon by itself. Whoever has walked out of it is asked again by somebody who was there.
  giver: { who: 'pip', at: (p) => p.kerb(highStreet(p), 47, 'right', 0.3) },
  where: (p) => homeOf(p).gate,
  place: 'Nana’s',
  reward: { fans: 500_000, bolts: 1000 },
  front: { headline: 'CAR WITH ARMS.', subhead: 'Question mark found; cat sitting on it' },
  scenes: ['fall', 'home', 'homeRadio', 'homeCall', 'stinger'],
  furniture: ['nanasHouse', 'questionMark', 'sunglasses'],
  beats: ['fall', 'fourWheels', 'theDrive', 'delivered'],
  *play(k, giver) {
    const street = highStreet(k.places);
    const home = homeOf(k.places);
    // Nobody is up in the sky from one moment to the next.
    if (giver) yield* k.fade(1, 0.7, '#ffffff');
    k.traffic(0);
    k.armless(true);
    k.own(() => k.armed());
    const under = k.places.on(street, 40);
    k.look({ hour: 16.6, wind: 0.2, moonSize: 2.4, moonFace: 1, moonEyes: 1, moonArms: true });
    const pip = giver ?? k.actor('pip', k.places.kerb(street, 47, 'right', 0.3));
    const norm = k.actor('norm', k.places.kerb(street, 58, 'left', 0.3));
    yield* k.beat('fall', (k) => fall(k, under, pip), () => k.hero.place(under, HEIGHT));
    yield* k.beat('fourWheels', (k) => fourWheels(k, under, pip, norm), () => k.hero.place(under));
    yield* k.beat('theDrive', (k) => theDrive(k, home), () => k.hero.place(theStart(k.places, home)));
    yield* k.beat('delivered', (k) => delivered(k, home, pip, norm), () => {
      // It has got late on the way.
      k.look({ hour: hourAt(home.gate, 17.7) });
      k.hero.place(facing(k, home.gate, 5.6));
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Where she lives

export interface Home {
  /** The road round the city, and where along it her gate is. */
  track: Track;
  s: number;
  /** The way along the track that has the gate on the right: +1 or −1. */
  way: number;
  /** Kerb to kerb (m). */
  width: number;
  /** On the pavement before the gate, facing the road. */
  gate: Spot;
}

/** Her taste in views: out west, with the evening sun in the front room. */
const WEST = [-430, 150] as const;
const homes = new WeakMap<Places, Home>();

/** A plot on the outside of the road round the city, with nothing behind it but country. */
export function homeOf(p: Places): Home {
  const known = homes.get(p);
  if (known) return known;
  const rings = p.layout.streets.filter((s) => s.closed).sort((a, b) => Track.of(b).length - Track.of(a).length);
  const road = rings[0] ?? p.stretch([WEST[0], WEST[1]], 300).street;
  const track = Track.of(road);
  const ground = newGroundSample();
  let best: Home | null = null;
  let bestD = Infinity;
  for (let s = 0; s < track.length; s += 12) {
    const m = track.at(s);
    if (Math.hypot(m.x - WEST[0], m.z - WEST[1]) >= bestD) continue;
    for (const side of [1, -1]) {
      const off = side * (road.width / 2 + 9);
      // On the far side from the middle of town.
      if (Math.hypot(m.x - m.dz * off, m.z + m.dx * off) < Math.hypot(m.x, m.z)) continue;
      let free = true;
      for (let a = -8; a <= 8 && free; a += 4) {
        for (let back = 2.5; back <= 15 && free; back += 4) {
          const q = track.spot(p, s + a, 0, side * (road.width / 2 + back));
          free = !p.blocked(q.x, q.z) && !p.query.groundAt(q.point, ground).water;
        }
      }
      if (!free) continue;
      const kerb = track.spot(p, s, 0, side * (road.width / 2 + 1.1));
      bestD = Math.hypot(m.x - WEST[0], m.z - WEST[1]);
      best = { track, s, way: side, width: road.width, gate: p.facing(kerb, m.x, m.z) };
    }
  }
  // Nowhere to build: she has the pavement.
  best ??= { track, s: 0, way: 1, width: road.width, gate: p.facing(track.spot(p, 0, 0, road.width / 2 + 1.1), track.at(0).x, track.at(0).z) };
  homes.set(p, best);
  return best;
}

/** On her road, `metres` past the gate (before it: negative) as one comes along it, `right` of its middle. */
export function onTheWay(p: Places, h: Home, metres: number, right = 0): Spot {
  const s = h.track.spot(p, h.s + h.way * metres, 0, right * h.way);
  if (h.way < 0) s.ahead = scale(v3(), s.ahead, -1);
  return s;
}

// ---------------------------------------------------------------------------------------------
// The fall

/** The words are those of the first morning. They do nothing. */
function* fall(k: Stage, under: Spot, pip: Actor): Flow {
  const { hero } = k;
  k.host.sim.setGravity(0.8);
  k.own(() => k.host.sim.setGravity(1));
  k.clearRoad(under.point, 120, 300);
  k.music('moon');
  k.ui.fade(0, 1.2, '#ffffff');
  hero.feel('happy');
  yield* k.wait(1.6);
  k.prompt({ button: 'hand', action: 'hold', text: 'Hold HAND to grab something' });
  let tried = false;
  k.each(() => {
    if (!k.handPressed && !k.slapPressed) return;
    tried = true;
    hero.gesture('offer', 0.8);
    hero.feel('surprised', 0.8);
    k.cue('boing', hero.at, 0.2);
  });
  yield* k.until(() => tried, 2.6);
  yield* k.wait(0.8);
  k.prompt(null);
  hero.feel('worried');
  yield* k.say('fall.holdOn');
  yield* k.part((k) => caught(k, under, pip));
}

/** On the morning it was made, somebody asked for a hand and got two. Nobody asked this street twice either. */
function* caught(k: Stage, under: Spot, pip: Actor): Flow {
  yield* k.scene(
    function* (k) {
      const { hero } = k;
      const at = under.point;
      // The story carries the car from here, and what is parked in the street stands on it again.
      k.host.sim.setGravity(1);
      const watching = k.crowd({ center: at, count: 32, radius: 4.4, inner: 0.2, focus: hero.at, mood: 'watch' });
      const behind = k.crowd({ center: at, count: 26, radius: 13, inner: 6.4, focus: hero.at, mood: 'watch' });
      // From here the story does the falling: down to the hands, and then whatever hands do.
      const from = Math.max(120, hero.now.altitude);
      const FAR = 5.7;
      const NEAR = 1.9;
      let t = 0;
      let h = from;
      let v = 0;
      /** Metres above the street the hands are; how it comes down in the end. */
      let hands = 2.1;
      k.each((_gdt, dt) => {
        t += dt;
        const before = h;
        if (t < FAR) h = 24 + (from - 24) * (1 - t / FAR) ** 1.1;
        else if (t < FAR + NEAR) h = 24 + (hands - 24) * ((t - FAR) / NEAR);
        else {
          // A trampoline made of everybody: it gives while the car is in it, and lets go above.
          v += (h > hands + 0.5 ? -13 : -46 * (h - hands) - 6.5 * v) * dt;
          h += v * dt;
        }
        if (t < FAR + NEAR && dt > 0) v = (h - before) / dt;
        k.host.sim.teleport(k.places.stand(under, Math.max(0, h)), under.ahead);
        copy(watching.focus, hero.at);
        copy(behind.focus, hero.at);
      });
      k.fork(k.say('fall.aHand', { gap: 0 }));
      pip.play('lookUp');
      k.camera.cut(k.closeUp(pip, 1, { distance: 3, distanceTo: 2.5, pitch: -4 }));
      yield* k.wait(1.5);
      // One hand goes up: from down by its owner's shoes, with the car no larger than a crumb above it.
      pip.play('highFive');
      const shoes = pip.position(v3());
      const crumb = v3();
      k.camera.cut((t, out) => {
        beside(shoes, under.ahead, -0.62 - 0.05 * t, 0.42, 0.34, out.position);
        // Halfway between the palm and the car, whatever the hand is up to.
        above(shoes, 1.55, out.target);
        normalize(crumb, sub(crumb, hero.at, out.position));
        const low = sub(v3(), out.target, out.position);
        normalize(low, low);
        addScaled(out.target, out.position, addScaled(low, low, crumb, 0.9), 10);
        copy(out.up, under.ahead);
        out.fov = 64;
      });
      yield* k.wait(1.1);
      // Then all of them.
      watching.mood = behind.mood = 'handsUp';
      k.cue('crowdGasp', at, 0.6);
      k.camera.cut((_t, out) => {
        above(hero.at, 7, out.position);
        beside(out.position, under.ahead, -3, 0, 1.4, out.position);
        copy(out.target, at);
        copy(out.up, under.ahead);
        out.fov = 50;
      });
      yield* k.wait(3.1);
      k.camera.cut((_t, out) => {
        beside(at, under.ahead, -2.4, 1.25, 0.9, out.position);
        copy(out.target, hero.at);
        copy(out.up, under.ahead);
        out.fov = 62;
      });
      yield* k.until(() => t >= FAR + NEAR - 0.35);
      k.camera.cut(around(() => above(at, 2.4), under.ahead, { distance: 12.5, distanceTo: 10.5, yaw: 64, yawTo: 52, pitch: 3, fov: 42, seconds: 5 }));
      yield* k.until(() => t >= FAR + NEAR);
      k.cue('hug', at);
      k.burst('dust', at, 1.4);
      k.music('dialogue');
      hero.feel('surprised');
      yield* k.wait(1.7);
      yield* k.say('home.gotYou', { at: above(at, 1.6) });
      yield* k.wait(0.5);
      hero.feel('joy');
      k.photograph();
      behind.mood = 'cheer';
      k.burst('confetti', above(at, 5), 2.4);
      for (let n = 0; n < 2; n++) {
        k.cue('crowdCheer', at);
        v = 8.6;
        yield* k.wait(1.45);
      }
      // And down, as gently as it goes.
      const high = hands;
      for (let f = 0; f < 1 && !k.fast; f += k.dt / 1.1) {
        hands = high * (1 - smooth(f));
        yield;
      }
      hands = 0;
    },
    { release: 0 },
  );
  k.hero.place(under);
}

/** It passes. */
function* fourWheels(k: Stage, under: Spot, pip: Actor, norm: Actor): Flow {
  yield* k.scene(
    function* (k) {
      const { hero } = k;
      hero.place(under);
      hero.feel('happy');
      k.music('dialogue');
      const ring = k.crowd({ center: under.point, count: 22, radius: 10, inner: 6.4, focus: hero.at, mood: 'watch' });
      const hers = facing(k, under, 4.3, 0.7);
      pip.place(hers.point, hers.ahead);
      pip.play('idle');
      pip.face(hero.at);
      k.camera.cut(k.overCar(pip, 1));
      yield* k.wait(1.2);
      k.camera.cut(k.closeUp(pip, 1));
      yield* k.say('home.gaveAway', { gap: 0.4 });
      k.camera.cut(k.portrait({ distance: 5, distanceTo: 4.4, yaw: 20, yawTo: 10 }));
      hero.gesture('shrug', 1.5);
      yield* k.wait(1.8);
      k.camera.cut(k.closeUp(pip, -1, { distance: 2.3, distanceTo: 2 }));
      yield* k.say('home.dentist', { gap: 0.5 });
      hero.feel('love', 2);
      // He has a form for this. It is the only one he has never been able to use.
      const his = facing(k, under, 4.6, -1.3);
      const off = facing(k, under, 9, -3.4);
      norm.place(off.point, off.ahead);
      k.camera.cut(k.overThem(norm, 1));
      yield* k.walk(norm, his, 1.7);
      norm.face(hero.at);
      norm.play('write');
      k.camera.cut(k.closeUp(norm, 1));
      yield* k.say('home.pass', { gap: 0.25 });
      k.cue('stamp', his.point);
      yield* k.wait(1.2);
      norm.play('idle');
      k.camera.cut(k.closeUp(norm, -1, { distance: 2.4, distanceTo: 2 }));
      yield* k.say('home.dontLike', { gap: 0.9 });
      ring.mood = 'shy';
      k.music('sad');
      hero.feel('neutral');
      k.camera.cut(around(hero.at, under.ahead, { distance: 11, distanceTo: 15, yaw: 152, yawTo: 168, pitch: 10, pitchTo: 16, fov: 40, seconds: 6 }));
      yield* k.title({ lead: '', word: 'A CAR.', colour: 'night', finePrint: 'That is all it says here.', seconds: 3.8 }, 'title.car', 1);
    },
    { release: 0 },
  );
}

/** Where the last drive begins: on the right. */
const theStart = (p: Places, home: Home): Spot => onTheWay(p, home, -WAY, Math.min(3, home.width * 0.22));

/** At a normal speed, with both buttons in working order and nothing at the end of them. */
function* theDrive(k: Stage, home: Home): Flow {
  const { hero } = k;
  const start = theStart(k.places, home);
  hero.place(start);
  hero.feel('neutral');
  hero.speedLimit(NORMAL);
  k.own(() => hero.speedLimit(Infinity));
  k.clearRoad(home.gate.point, 420, 400);
  k.music('sad');
  k.objective('Deliver yourself to Nana');
  k.marker(home.gate.point, { label: 'Nana’s' });
  const left = () => hero.to(home.gate.point);
  // The evening goes with it.
  const look = k.host.look;
  const { hour } = look;
  k.own(() => void (look.hour = hour));
  const dusk = [hourAt(start, 16.6), hourAt(home.gate, 17.7)] as const;
  k.each(() => void (look.hour = dusk[0] + (dusk[1] - dusk[0]) * smooth(1 - left() / WAY)));
  k.each(() => {
    if (!k.handPressed && !k.slapPressed) return;
    hero.gesture('shrug', 0.9);
    hero.feel('sad', 1.2);
    k.cue('boing', hero.at, 0.12);
  });
  // Hands go up along the way, out of habit, and come down again out of kindness.
  for (const [at, side] of [[-272, 1], [-206, -1], [-150, 1], [-92, -1], [-46, 1]] as const) {
    const s = onTheWay(k.places, home, at, side * (home.width / 2 + 1.3));
    const g = k.crowd({ center: s.point, count: 6, radius: 3.4, inner: 0.3, focus: onTheWay(k.places, home, at, 0).point, mood: 'handsUp' });
    k.each(() => {
      const d = hero.to(s.point);
      if (g.mood === 'handsUp' && d < 24) g.mood = 'shy';
      if (d < 40) copy(g.focus, hero.at);
    });
  }
  const radio = k.chat(2.5, 'homeRadio.fourWheels', 2.4, 'homeRadio.zero', 3.6, 'homeRadio.dontWant');
  yield* k.until(() => left() < WAY * 0.45);
  yield* k.until(() => radio.done || left() < 60);
  if (left() > 40) k.fork(k.call('nana', 'homeCall.kettle'));
  yield* k.until(() => left() < 12 && hero.grounded);
}

// ---------------------------------------------------------------------------------------------
// Delivered

/** Behind the hedge, from left to right, and how far apart (m). */
const NEIGHBOURS: readonly CastId[] = ['bo', 'olive', 'mayor', 'perigee'];

function* delivered(k: Stage, home: Home, pip: Actor, norm: Actor): Flow {
  const { hero } = k;
  const { gate } = home;
  /** From the gate: `forward` into the road (or up the path: negative), `right` as one looks out of it. */
  const place = (forward: number, right: number, ahead = gate.ahead): Spot => k.places.floor(beside(gate.point, gate.ahead, forward, 0, right, v3()), ahead);
  const house = k.piece('nanasHouse', gate);
  block(k, beside(gate.point, gate.ahead, -10, 0, 0, v3()), gate.ahead, { x: 5, y: 2.6, z: 2.6 });
  const nana = k.actor('nana', place(-6.6, 0), { variant: 'knitting' });
  nana.visible = false;
  const cat = k.actor('cat', place(0.4, 1.7));
  cat.play('sit');
  // Over her roof, a little to one side, as if it had been told which window.
  const west = scale(v3(), gate.ahead, -1);
  const up = upAt(gate.point);
  const aside = rightOf(v3(), west, up);
  const moon = addScaled(v3(), addScaled(v3(), scale(v3(), west, 0.86), up, 0.42), aside, 0.36);
  normalize(moon, moon);
  k.look({ hour: hourAt(gate, 17.9), moonToward: moon, moonSize: 2.8 });
  yield* k.scene(
    function* (k) {
      const mark = facing(k, gate, 5.6);
      hero.place(mark);
      hero.feel('worried');
      k.music('sad');
      k.camera.cut(dolly(beside(mark.point, mark.ahead, -11, 2.3, 3.6, v3()), beside(mark.point, mark.ahead, -7, 1.9, 2.5, v3()), above(gate.point, 1.7), { seconds: 5, fov: 44 }));
      yield* k.wait(1.6);
      // Toot if you’re on your way.
      k.prompt({ button: 'slap', action: 'tap', text: 'Toot' });
      yield* k.until(() => k.slapPressed || k.handPressed);
      k.prompt(null);
      k.host.horn();
      yield* k.wait(1.2);
      k.cue('bell', gate.point, 0.6);
      nana.visible = true;
      for (let t = 0; t < 1; ) {
        yield;
        t = Math.min(1, t + (k.fast ? 1 : k.dt / 0.8));
        house.set('door', smooth(t));
        house.set('light', smooth(t));
      }
      yield* k.walk(nana, place(0.2, 0), 1.6);
      nana.face(hero.at);
      nana.play('idle');
      k.camera.cut(k.closeUp(nana, 1));
      yield* k.say('home.there', { gap: 0.5 });
      k.camera.cut(k.portrait({ distance: 5, distanceTo: 4.6, yaw: -20, yawTo: -12 }));
      hero.feel('happy');
      yield* k.wait(1.3);
      nana.play('think');
      k.camera.cut(k.closeUp(nana, -1, { distance: 2.3, distanceTo: 1.9 }));
      yield* k.say('home.notBeige', { gap: 0.5 });
      hero.feel('worried');
      k.camera.cut(k.portrait({ distance: 4.7, distanceTo: 4.4, yaw: 16, yawTo: 12 }));
      yield* k.wait(1.2);
      nana.play('idle');
      k.camera.cut(k.overCar(nana, 1));
      yield* k.say('home.whereArms', { gap: 0.2 });
      // Somebody up there is waving, with both of them.
      k.camera.cut(k.portrait({ distance: 4.6, distanceTo: 4.9, yaw: -12, yawTo: -18, pitch: 4 }));
      hero.gesture('inspect', 1.3);
      yield* k.wait(1.4);
      hero.look(addScaled(v3(), hero.at, moon, 600));
      yield* k.wait(0.9);
      nana.play('lookUp');
      k.camera.cut((t, out) => {
        copy(out.up, up);
        beside(mark.point, mark.ahead, -2.5, 0.7, -2.6, out.position);
        addScaled(out.target, out.position, moon, 80);
        out.fov = 46 - 6 * smooth(t / 4);
      });
      yield* k.wait(2.6);
      hero.look(null);
      nana.play('talk');
      k.camera.cut(k.closeUp(nana, 1));
      yield* k.say('home.knitting', { gap: 0.2 });
      nana.play('holdSign');
      k.cue('equip', gate.point);
      k.music('dialogue');
      hero.feel('surprised');
      k.camera.cut(k.overThem(nana, 1));
      yield* k.wait(1.4);
      yield* k.part((k) => goodAsNew(k));
      nana.play('clap');
      k.camera.cut(k.closeUp(nana, 1));
      yield* k.say('home.better', { gap: 0.5 });
      nana.play('idle');
      // As far away as those arms go round somebody.
      const near = facing(k, gate, 2.75);
      hero.place(near);
      const between = above(lerpV(v3(), nana.position(v3()), hero.at, 0.5), 0.5);
      k.camera.cut(around(between, gate.ahead, { distance: 8.5, distanceTo: 7.4, yaw: 74, yawTo: 66, pitch: 6, fov: 38, seconds: 5 }));
      yield* k.title({ lead: nana_.lead, word: nana_.word, colour: nana_.colour, finePrint: nana_.finePrint, kicker: 'Mission 10' }, nana_.line);
      yield* k.part((k) => theHug(k, nana, between, gate));
      yield* k.part((k) => theFive(k, nana));
      k.camera.cut(k.closeUp(nana, -1));
      nana.play('talk');
      yield* k.say('home.tea', { gap: 0 });
      yield* k.part((k) => everybody(k, home, place, near, cat, [pip, norm]));
    },
    { release: 0 },
  );
}

const nana_ = nana.title;

/** The right-hand side of something that faces `forward`. */
function rightOf(out: Vec3, forward: Vec3, up: Vec3): Vec3 {
  cross(out, forward, up);
  normalize(out, out);
  return out;
}

/** One at a time, as on the first day. Those are wool. */
function* goodAsNew(k: Stage): Flow {
  const { hero } = k;
  const acting = k.play.acts.out;
  k.host.wear({ gloves: 'wool' });
  k.camera.cut(k.portrait({ distance: 5.6, distanceTo: 5.1, yaw: -18, yawTo: -10, pitch: 6 }));
  k.prompt({ button: 'both', action: 'hold', text: 'Hold both' });
  yield* k.until(() => k.bothDown);
  k.prompt(null);
  k.armed();
  acting.rightGone = true;
  for (const side of ['left', 'right'] as const) {
    acting[`${side}Gone`] = false;
    k.cue('armPop', hero.at);
    k.burst('hearts', hero.at, 0.7);
    k.host.sim.punch(3, 0.25);
    hero.feel('surprised', 0.6);
    yield* k.wait(side === 'left' ? 0.95 : 0.7);
  }
  hero.feel('joy');
  hero.gesture('inspect', 1.7);
  yield* k.wait(1.8);
  hero.gesture('jazz', 1.1);
  yield* k.wait(1.1);
}

/** For as long as anybody likes. */
function* theHug(k: Stage, nana: Actor, between: Vec3, gate: Spot): Flow {
  const { hero } = k;
  k.music('finale');
  k.camera.cut(around(between, gate.ahead, { distance: 7, distanceTo: 4.6, yaw: 66, yawTo: 100, pitch: 5, fov: 40, seconds: 10 }));
  k.prompt({ button: 'both', action: 'hold', text: 'Hug' });
  yield* k.until(() => k.bothDown);
  k.prompt(null);
  hero.gesture('hug', 0);
  hero.feel('love');
  nana.play('hug');
  k.cue('hug', between);
  let warm = 0;
  for (let t = 0; !k.fast && t < 14 && (t < 2.6 || k.handDown || k.slapDown); t += k.dt) {
    yield;
    warm += k.dt * 2.4;
    if (warm < 1) continue;
    warm -= 1;
    k.burst('hearts', above(between, 1), 0.4);
  }
  hero.gesture(null);
  nana.play('idle');
  yield* k.wait(0.6);
}

function* theFive(k: Stage, nana: Actor): Flow {
  const { hero } = k;
  nana.play('highFive');
  k.camera.cut(k.overCar(nana, 1, { back: 3.8, up: 1.7, fov: 42 }));
  yield* k.wait(0.5);
  k.prompt({ button: 'slap', action: 'tap', text: 'High five' });
  yield* k.until(() => k.slapPressed);
  k.prompt(null);
  // The story’s finger is as good as the player’s.
  hero.press(false, true);
  yield* k.five(nana, { reach: 9, timeout: 0.7 });
  hero.press(false, false);
  const palm = nana.palm(v3());
  k.slow(0.12, 0.04);
  k.cue('giantFive', palm, 0.8);
  k.burst('stars', palm, 1.8);
  k.burst('hearts', palm, 1.2);
  k.ui.flash('#fff6d8', 0.35);
  yield* k.wait(0.9);
  k.slow(1, 0.3);
  k.camera.cut(k.closeUp(nana, 1));
  nana.play('cheer', 1.6);
  yield* k.say('home.goodOne', { gap: 0.5 });
}

/** Everybody does. */
function* everybody(k: Stage, home: Home, place: (forward: number, right: number, ahead?: Vec3) => Spot, car: Spot, cat: Actor, friends: readonly Actor[]): Flow {
  const { hero } = k;
  const { gate } = home;
  const people = [...NEIGHBOURS.map((who) => k.actor(who, gate)), ...friends];
  // Down behind the hedge until now; all of them, at that age.
  people.forEach((a, i) => {
    const side = i % 2 ? 1 : -1;
    const s = place(-1, side * (1.9 + (i >> 1) * 1.35));
    const low = above(s.point, -1.5);
    a.place(low, s.ahead);
    a.visible = false;
    k.fork(
      (function* () {
        yield* k.wait(0.25 + i * 0.11);
        a.visible = true;
        a.play('cheer');
        const p = v3();
        for (let t = 0; t < 1 && !k.fast; ) {
          yield;
          t = Math.min(1, t + k.dt / 0.3);
          a.place(lerpV(p, low, s.point, 1 - (1 - t) ** 3), s.ahead);
        }
        a.place(s.point, s.ahead);
        a.face(hero.at);
      })(),
    );
  });
  const legs = k.actor('legs', place(-15, -7.5));
  legs.play('dance');
  const everyone = k.crowd({ center: car.point, count: 26, radius: 13, inner: 7, focus: above(gate.point, 1.5), mood: 'cheer' });
  k.camera.cut((t, out) => {
    const f = smooth(t / 7);
    beside(gate.point, gate.ahead, 9 + 9 * f, 2.2 + 5.6 * f, 3.4 - 1.5 * f, out.position);
    above(gate.point, 1.7 + 2.6 * f, out.target);
    copy(out.up, upAt(gate.point));
    out.fov = 46 + 6 * f;
  });
  yield* k.wait(0.3);
  k.cue('crowdCheer', gate.point);
  k.burst('confetti', above(gate.point, 4), 3);
  hero.feel('joy');
  hero.gesture('wave', 2.4);
  yield* k.wait(2.6);
  k.photograph();
  k.burst('fireworks', above(place(-14, 5).point, 22), 3);
  yield* k.wait(1.3);
  // The announcer looks at the title for a long time, and then he makes up his mind.
  yield* k.title({ lead: 'CAR WITH', word: 'ARMS?', colour: 'coral', dropQuestion: 2.4, seconds: 8.4, finePrint: 'Arms by Nana. Hands by everybody.' }, 'title.final', 5.7);
  // Behind the title they have made room: something is coming down.
  everyone.disperse();
  yield* k.part((k) => theQuestionMark(k, home, car, cat));
}

/** Half as thick as a question mark is (m). */
const FAT = 0.255;

/** It comes down in the road, rolls a little way and lies down. Somebody was looking for a seat. */
function* theQuestionMark(k: Stage, home: Home, car: Spot, cat: Actor): Flow {
  const { gate } = home;
  for (const side of [1, -1]) {
    k.crowd({ center: beside(gate.point, gate.ahead, 0.6, 0, side * 7.4, v3()), count: 11, radius: 4, inner: 0.3, focus: car.point, mood: 'cheer' });
  }
  const land = k.places.floor(beside(car.point, home.gate.ahead, 3.2, 0, 3.4, v3()), home.gate.ahead);
  const mark: Piece = k.piece('questionMark', null);
  const to = beside(land.point, land.ahead, 1.6, 0, 1.2, v3());
  k.camera.cut(dolly(beside(to, land.ahead, 4.4, 0.75, 1.4, v3()), beside(to, land.ahead, 3.4, 0.7, 0.9, v3()), above(to, 0.6), { seconds: 5, fov: 42 }));
  const wait = place3(to, land.ahead, -2.6, 1.6);
  cat.place(wait, land.ahead);
  let h = 12;
  let v = 0;
  let roll = 0;
  let lies = 0;
  const p = v3();
  for (let t = 0; t < 2.6 && !k.fast; t += k.dt) {
    yield;
    v -= 20 * k.dt;
    h += v * k.dt;
    if (h < 0 && v < 0) {
      h = 0;
      if (v < -2) {
        k.cue('boing', p, Math.min(1, -v / 14));
        k.burst('dust', p, 0.5);
      }
      v = v < -2 ? -v * 0.42 : 0;
    }
    const f = smooth(t / 1.9);
    roll = (1 - f) * -Math.PI * 2;
    lies = smooth((t - 1.8) / 0.5);
    lerpV(p, land.point, to, f);
    mark.place(above(p, h + FAT * lies), land.ahead);
    mark.turn((-Math.PI / 2) * lies, 0, roll);
  }
  mark.place(above(to, FAT), land.ahead);
  mark.turn(-Math.PI / 2, 0, 0);
  k.cue('splat', to, 0.4);
  yield* k.wait(0.5);
  cat.play('idle');
  // On the straight bit, where a cat would.
  const seat = beside(to, land.ahead, -0.72, FAT * 2 - 0.02, 0, v3());
  yield* k.walk(cat, { ...land, point: seat }, 1.1);
  cat.place(seat, land.ahead);
  cat.play('sit');
  k.cue('meow', to);
  k.photograph();
  yield* k.wait(1.8);
}

function place3(p: Vec3, ahead: Vec3, forward: number, right: number): Vec3 {
  return beside(p, projectOnPlane(v3(), ahead, upAt(p)), forward, 0, right, v3());
}
