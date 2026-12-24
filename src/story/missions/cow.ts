/**
 * 6. CAR WITH COW? The Moon has come close enough to pull at things, and cows are first: they do that.
 * An arm's worth of car is just heavy enough to bring one down.
 */
import { addScaled, copy, cross, dist, v3 } from '../../sim/vec';
import type { Actor } from '../../contracts/story';
import type { DynamicBody } from '../../contracts/life';
import type { Vec3 } from '../../contracts/world';
import { around, beside, dolly } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Places, Spot } from '../places';
import type { Stage } from '../stage';
import { above, meet, titleShot, upAt } from './kit';

const HERD = 6;
/** Everything weighs this much of what it did. */
const GRAVITY = 0.6;

function meadow(p: Places): Spot {
  return p.meadow([1, 0.2], 38);
}
/** Beside the gate, leaning on nothing in particular. */
function gate(p: Places): Spot {
  const m = meadow(p);
  const at = p.floor(beside(m.point, m.ahead, 6.5, 0, 4.5, v3()), m.ahead);
  return { ...at, ahead: m.ahead };
}

export const cow: Mission = {
  id: 'cow',
  number: 6,
  title: { lead: 'CAR WITH', word: 'COW?', line: 'title.cow', colour: 'sky', finePrint: 'Always keep cows below the horizon.' },
  giver: { who: 'bo' },
  where: gate,
  hour: 16.9,
  place: 'Bo’s meadow, out of town',
  reward: { fans: 25_000, bolts: 350 },
  front: { headline: 'COWS DOWN', subhead: 'Farmer: “They do that.” Professor: “They do not.”' },
  scenes: ['cow', 'cowRadio'],
  furniture: ['pen'],
  beats: ['tryUp', 'roundUp', 'twelve'],
  *play(k, giver) {
    const { a: bo, at } = meet(k, cow, giver, 5);
    const field = meadow(k.places);
    k.piece('pen', field);
    k.host.sim.setGravity(GRAVITY);
    k.own(() => k.host.sim.setGravity(1));
    k.look({ wind: 0.1, moonSize: k.host.look.moonSize * 1.12 });
    // Half of them are at home. They have not noticed anything.
    for (let i = 0; i < HERD - 1; i++) grazing(k, field, i);
    const herd = scatter(k, field);
    const perigee = k.actor('perigee', k.places.floor(beside(at.point, at.ahead, 0.4, 0, -2.6, v3()), at.ahead));
    perigee.play('lookUp');
    yield* k.beat('tryUp', (k) => tryUp(k, bo, perigee, herd));
    yield* k.beat('roundUp', (k) => roundUp(k, bo, herd));
    yield* k.beat('twelve', (k) => twelve(k, bo, perigee, field, herd), () => herd.forEach(landed));
  },
};

interface Cow {
  actor: Actor;
  body: DynamicBody;
  foot: Vec3;
  ahead: Vec3;
  /** Metres off the ground, and where it is happiest. */
  h: number;
  home: number;
  phase: number;
  held: number;
  down: boolean;
}

function grazing(k: Stage, field: Spot, i: number): Actor {
  const a = (i / (HERD - 1)) * Math.PI * 1.7 + 0.5;
  const p = beside(field.point, field.ahead, -1.5 + 3 * Math.cos(a), 0, 3.6 * Math.sin(a), v3());
  const s = k.places.floor(p, field.ahead);
  const c = k.actor('cow', { ...s, ahead: k.places.facing(s, field.x + 9 * Math.sin(a * 3), field.z + 9 * Math.cos(a * 2)).ahead }, { seed: 20 + i });
  return c;
}

/** Six cows over the edge of town, nobody under them. */
function scatter(k: Stage, field: Spot): Cow[] {
  const out: Cow[] = [];
  const spots: Spot[] = [];
  for (let n = 0; n < 160 && spots.length < HERD; n++) {
    // Outward in a sunflower's spiral, leaning towards the town.
    const r = 20 + 7.2 * Math.sqrt(n * 1.6);
    const a = n * 2.399963;
    const lean = beside(field.point, field.ahead, 26 + Math.cos(a) * r, 0, Math.sin(a) * r * 1.2, v3());
    const [x, z] = k.places.chart(lean);
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 24) || k.places.blocked(x, z)) continue;
    spots.push(k.places.spot(x, z, Math.cos(a), Math.sin(a)));
  }
  spots.forEach((s, i) => {
    const body = k.body('cow', { x: 0.75, y: 0.85, z: 1.35 });
    const actor = k.actor('cow', s, { seed: 3 + i });
    actor.play('float');
    const c: Cow = { actor, body, foot: s.point, ahead: s.ahead, h: 0, home: 13 + 3.1 * i, phase: i * 1.7, held: 0, down: false };
    c.h = c.home;
    let on = false;
    body.onTouch = (how) => {
      if (how === 'grab' || how === 'land') on = true;
      if (how !== 'bump') k.cue('moo', body.position, 0.8);
    };
    let sinks = false;
    k.wish('cow', () => !c.down && !sinks, () => void (sinks = true));
    const p = v3();
    const up = upAt(s.point);
    copy(body.up, up);
    copy(body.forward, s.ahead);
    cross(body.right, s.ahead, up);
    k.each((gdt) => {
      if (c.down || gdt <= 0) return;
      const { hero } = k;
      // Hung from, or stood on: either will do.
      if (on && !hero.swinging && !(hero.grounded && dist(hero.at, body.position) < 3.4)) on = false;
      c.held = on ? c.held + gdt : 0;
      const before = c.h;
      if (on || sinks) c.h -= Math.min(6.5, 1.8 + 2.2 * c.held) * gdt;
      else c.h += Math.max(-1, Math.min(2.6, (c.home - c.h) * 0.5)) * gdt;
      c.phase += gdt;
      const bob = on || sinks ? 0 : 0.35 * Math.sin(c.phase * 0.9);
      if (c.h <= 0.05) c.h = 0;
      addScaled(p, c.foot, up, c.h + (c.h > 0 ? bob : 0));
      actor.place(p, c.ahead);
      addScaled(body.position, p, up, body.half.y);
      const v = (c.h - before) / gdt;
      body.velocity.x = up.x * v;
      body.velocity.y = up.y * v;
      body.velocity.z = up.z * v;
      if (c.h <= 0) landed(c);
    });
    out.push(c);
  });
  return out;
}

/** On its own feet it walks off, and is in nobody's way. */
function landed(c: Cow): void {
  const { body, actor } = c;
  c.h = 0;
  c.down = true;
  body.velocity.x = body.velocity.y = body.velocity.z = 0;
  body.grab = body.solid = false;
  actor.place(c.foot, c.ahead);
  actor.play('idle');
}

function* tryUp(k: Stage, bo: Actor, perigee: Actor, herd: Cow[]): Flow {
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      const p = v3();
      yield* k.converse(bo, 'cow.seen');
      yield* k.answer('shrug', 1.1);
      k.camera.cut(k.closeUp(bo, -1));
      yield* k.say('cow.tryUp');
      const c = herd[0];
      const q = v3();
      const t0 = k.time;
      k.camera.cut(dolly(() => above(k.hero.at, 1.2), () => above(k.hero.at, 1.6), () => {
        const t = Math.min(1, Math.max(0, (k.time - t0) / 1.6));
        c.actor.position(p);
        bo.head(q);
        return { x: q.x + (p.x - q.x) * t, y: q.y + (p.y - q.y) * t, z: q.z + (p.z - q.z) * t };
      }, { seconds: 3, fov: 44, fovTo: 26 }));
      yield* k.wait(1.3);
      k.cue('moo', c.actor.position(p));
      k.hero.feel('surprised', 2);
      yield* k.wait(1.5);
      k.camera.cut(k.overCar(bo, 1, { fov: 44 }));
      yield* k.say('cow.theyDo');
      k.camera.cut(k.closeUp(perigee, 1));
      perigee.play('idle');
      yield* k.say('cow.doThey');
      k.camera.cut(k.closeUp(bo, -1, { distance: 2.2 }));
      yield* k.wait(0.6);
      yield* k.say('cow.no');
      yield* k.wait(0.3);
      k.camera.cut(k.closeUp(perigee, -1));
      perigee.play('panic');
      yield* k.say('cow.letters');
      yield* k.wait(0.2);
      perigee.play('shrug');
      yield* k.say('cow.stationery');
      yield* titleShot(k, cow);
    },
    { release: 0.6 },
  );
  perigee.play('lookUp');
}

function* roundUp(k: Stage, bo: Actor, herd: Cow[]): Flow {
  k.music('float');
  const o = k.objective('Bring the cows down', herd.length);
  const p = v3();
  for (const c of herd) k.marker(() => c.actor.head(v3()), { hidden: () => c.down });
  k.hint({ button: 'hand', action: 'hold', text: 'Hold HAND on a cow: you’re heavier' }, () => o.value < 2 && !k.hero.swinging && herd.some((c) => !c.down && k.hero.to(c.actor.position(p)) < 34));
  k.fork(
    (function* () {
      yield* k.until(() => herd.some((c) => c.held > 0.4));
      yield* k.say('cowRadio.notThatEnd', { patience: 3 });
    })(),
  );
  const said = ['cow.susan', 'cow.denise', 'cow.dunno'];
  const seen = new Set<Cow>();
  while (seen.size < herd.length) {
    yield* k.until(() => herd.some((c) => c.down && !seen.has(c)));
    for (const c of herd) {
      if (!c.down || seen.has(c)) continue;
      seen.add(c);
      o.add();
      const at = c.actor.position(v3());
      k.burst('dust', at, 1.2);
      k.cue('moo', at);
      k.shout(seen.size === herd.length ? 'THAT’S ALL OF THEM' : 'COW DOWN', seen.size === herd.length ? 'great' : 'good');
      if (seen.size === 2) k.photograph();
      // Home is that way.
      c.actor.goTo(bo.position(v3()), 5);
      const line = said[seen.size - 1];
      if (line) k.chat(0.3, line);
      if (seen.size === 4) k.fork(k.call('nana', 'cowRadio.wool', 0.3, 'cowRadio.handy'));
    }
  }
  yield* k.wait(1.4);
}

/** Bo counts. Bo counts again. */
function* twelve(k: Stage, bo: Actor, perigee: Actor, field: Spot, herd: Cow[]): Flow {
  k.music('play');
  yield* k.part(function* (k) {
    k.objective('Back to Bo');
    k.marker(() => bo.head(v3()), { kind: 'person', label: 'Bo' });
    yield* k.until(() => k.hero.to(bo.position(v3())) < 12 && k.hero.grounded);
  });
  yield* k.scene(function* (k) {
    k.music('dialogue');
    const guest = herd[herd.length - 1].actor;
    herd.slice(0, -1).forEach((c, i) => {
      const a = (i / herd.length) * Math.PI * 1.8 + 0.9;
      const s = k.places.floor(beside(field.point, field.ahead, 1 + 4.6 * Math.cos(a), 0, 5 * Math.sin(a), v3()), field.ahead);
      c.actor.place(s.point, s.ahead);
      c.actor.play('idle');
    });
    const at = gate(k.places);
    bo.place(at.point, at.ahead);
    k.hero.place(k.places.floor(beside(at.point, at.ahead, 5, 0, 0.6, v3()), { x: -at.ahead.x, y: -at.ahead.y, z: -at.ahead.z }));
    // She got on by herself.
    const top = v3();
    const ride = () => {
      addScaled(top, k.hero.at, k.hero.up, 0.8);
      guest.place(top, k.hero.ahead);
    };
    ride();
    k.each(ride);
    guest.play('sit');
    const pan = (forward: number, right: number) => beside(field.point, field.ahead, forward, 1.7, right, v3());
    k.camera.cut(dolly(pan(12, -5), pan(12, 5), above(field.point, 0.9), { seconds: 4.2, fov: 40 }));
    bo.play('point');
    yield* k.wait(2.6);
    k.camera.cut(k.closeUp(bo, 1));
    yield* k.say('cow.twelve');
    k.camera.cut(k.portrait({ distance: 7.2, distanceTo: 6, lift: 0.9, yaw: 20, yawTo: 8 }));
    k.hero.look(top);
    k.hero.feel('surprised', 1.8);
    k.cue('moo', top, 0.7);
    k.photograph();
    yield* k.wait(2);
    k.hero.look(null);
    // The other thing up there.
    k.camera.cut(k.closeUp(perigee, -1));
    perigee.play('lookUp');
    k.fork(k.turn('moonSize', k.host.look.moonSize * 1.2, 5));
    yield* k.say('cow.leaning');
    k.camera.cut(k.moonView({ height: 2.2, low: 3.5, fov: 44, fovTo: 38, seconds: 4 }));
    yield* k.wait(0.7);
    k.cue('moonBlink');
    const { moonEyes } = k.host.look;
    k.host.look.moonEyes = 0.7;
    yield* k.wait(0.5);
    k.host.look.moonEyes = moonEyes;
    yield* k.wait(0.4);
    yield* k.say('cow.nosy');
    yield* k.wait(0.5);
    k.camera.cut(around(() => k.hero.at, () => k.hero.ahead, { distance: 9, distanceTo: 11, yaw: 24, yawTo: 34, pitch: 4, lift: 1, fov: 40, seconds: 3 }));
    k.hero.gesture('wave', 1.5);
    yield* k.wait(1.6);
  });
}
