/**
 * 8. CAR WITH FRIENDS? The Moon is so near that people come loose. Only one car has anything to hold
 * them with; they hold on to it, and to each other, and it gets lighter with every one of them. One of
 * them turns out to be a man with wheels, which everybody but him has always known he was.
 */
import { newRayHit, type SphereContact } from '../../contracts/world';
import type { Actor, SpeakerId } from '../../contracts/story';
import type { Vec3 } from '../../contracts/world';
import { addScaled, copy, len, lerpV, normalize, projectOnPlane, scale, sub, v3 } from '../../sim/vec';
import { around, beside, dolly, smooth } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Places, Spot, Stretch } from '../places';
import type { Stage } from '../stage';
import { above, facing, hourAt, meet, titleShot, Track, upAt } from './kit';

/** Before the Inspector, and after him. */
const FIRST = 5;
const REST = 5;
/** What things weigh here now; each friend takes a little more off. */
const GRAVITY = 0.5;
const LIGHTER = 0.018;
/** From somebody's hands to their feet, at a stretch (m): the length of a link. */
const LINK = 2.25;

function street(p: Places): Stretch {
  return p.stretch([175, 70], 110, { minWidth: 12 });
}

export const friends: Mission = {
  id: 'friends',
  number: 8,
  title: { lead: 'CAR WITH', word: 'FRIENDS?', line: 'title.friends', colour: 'pink', finePrint: 'Friends may go up as well as down.' },
  giver: { who: 'perigee' },
  where: (p) => p.kerb(street(p), 24, 'right', 0.3),
  place: 'Under the Moon',
  reward: { fans: 100_000, bolts: 450 },
  front: { headline: 'MAN HAS WHEELS', subhead: '“We thought he knew,” says everybody' },
  scenes: ['friends', 'friendsCall'],
  furniture: ['clamp'],
  *play(k, giver) {
    const s = street(k.places);
    const { a: perigee, at } = meet(k, friends, giver, 5);
    const track = Track.of(s.street);
    const from = track.find(at.x, at.z);
    k.traffic(0.05);
    k.clearRoad(at.point, 160, 300);
    k.host.sim.setGravity(GRAVITY);
    k.own(() => k.host.sim.setGravity(1));
    k.look({ hour: hourAt(friends.where(k.places), 18.6), wind: 0.45, moonSize: k.host.look.moonSize * 1.2 });
    const tail = new Tail(k);
    yield* k.part((k) => loose(k, perigee, at));
    k.hero.place(track.spot(k.places, from + 6, 0, 3));
    const pip = k.actor('pip', track.spot(k.places, from + 30));
    yield* k.part((k) => catchThem(k, tail, track, from + 44, FIRST, pip));
    const norm = k.actor('norm', track.spot(k.places, from + 240));
    yield* k.part((k) => manWithWheels(k, tail, track, from + 250, norm, pip));
    yield* k.part((k) => catchThem(k, tail, track, from + 292, REST, null));
    // He knows what holds a thing to the ground. He has vans full of it.
    for (const [along, right] of [[10, 5.2], [18, 5.2], [14, -5.2]] as const) k.hire('dnv', track.spot(k.places, from + 520 + along, 0, right));
    yield* k.part((k) => clamped(k, tail, track, from + 520, norm));
    yield* k.part((k) => somebodyHasTo(k, track, from + 520, perigee, norm, pip));
  },
};

// ---------------------------------------------------------------------------------------------
// The chain

interface Friend {
  actor: Actor;
  state: 'loose' | 'coming' | 'held' | 'down';
  /** Feet, and how they move. */
  readonly at: Vec3;
  readonly v: Vec3;
  /** Where they came loose, how high they have got, and how high they get. */
  home: Spot;
  h: number;
  top: number;
  t: number;
  readonly from: Vec3;
  /** Which way they lie: from the feet to whatever they hold on to. */
  readonly up: Vec3;
}

function friend(actor: Actor, home: Spot, height: number): Friend {
  return { actor, state: 'loose', at: above(home.point, height), v: v3(), home, h: height, top: height + 13, t: 0, from: v3(), up: upAt(home.point) };
}

/** Everybody who holds on: the car by its bumper, and each other by the feet. A string of balloons with opinions. */
class Tail {
  readonly people: Friend[] = [];
  private readonly hook = v3();
  private readonly want = v3();
  private readonly before = v3();
  private readonly f = v3();
  private readonly contacts: SphereContact[] = Array.from({ length: 4 }, () => {
    const h = newRayHit();
    return { point: h.point, normal: h.normal, depth: 0, surface: h.surface, objectId: -1 };
  });

  constructor(private readonly k: Stage) {
    k.each((gdt) => this.update(gdt));
  }

  get length(): number {
    return this.people.length;
  }

  /** Somebody in the air. They belong to the whole mission: whoever is held is held until they are down. */
  person(s: Spot, seed: number): Actor {
    return this.k.actor('person', s, { seed });
  }

  /** One more. They were somewhere in the air; now they are the end of it. */
  take(f: Friend): void {
    f.state = 'coming';
    f.t = 0;
    copy(f.from, f.at);
    f.actor.play('hang');
    this.people.push(f);
    this.k.host.sim.setGravity(GRAVITY - LIGHTER * this.people.length);
  }

  /** The last one lets go (somebody drove into a wall). */
  lose(): Friend | null {
    const f = this.people.pop();
    if (!f) return null;
    f.state = 'loose';
    const [x, z] = this.k.places.chart(f.at);
    f.home = this.k.places.spot(x, z);
    f.h = Math.max(4, len(f.at) - len(f.home.point));
    f.top = f.h + 5;
    f.actor.play('float');
    this.k.host.sim.setGravity(GRAVITY - LIGHTER * this.people.length);
    return f;
  }

  /** Straight up from the car, at rest: after a cut. */
  settle(): void {
    const { hero } = this.k;
    beside(hero.at, hero.ahead, -1.5, 0.5, 0, this.hook);
    const up = upAt(this.hook);
    this.people.forEach((f, i) => {
      f.state = 'held';
      addScaled(f.at, this.hook, up, LINK * (i + 1));
      f.v.x = f.v.y = f.v.z = 0;
    });
    this.update(1e-4);
  }

  private update(gdt: number): void {
    const { hero, host } = this.k;
    beside(hero.at, hero.ahead, -1.5, 0.5, 0, this.hook);
    const steps = gdt > 0.02 ? 2 : 1;
    for (let n = 0; n < steps; n++) this.step(gdt / steps, host.query);
    for (let i = 0; i < this.people.length; i++) {
      const f = this.people[i];
      const hold = i === 0 ? this.hook : this.people[i - 1].at;
      sub(this.want, hold, f.at);
      if (normalize(this.want, this.want) > 0) lerpV(f.up, f.up, this.want, f.state === 'held' ? 1 : 1 - Math.exp(-9 * gdt));
      normalize(f.up, f.up);
      projectOnPlane(this.f, hero.ahead, f.up);
      if (normalize(this.f, this.f) === 0) projectOnPlane(this.f, hero.up, f.up);
      normalize(this.f, this.f);
      f.actor.place(f.at, this.f, f.up);
    }
  }

  private step(dt: number, query: Stage['host']['query']): void {
    if (dt <= 0) return;
    for (let i = 0; i < this.people.length; i++) {
      const f = this.people[i];
      const hold = i === 0 ? this.hook : this.people[i - 1].at;
      copy(this.before, f.at);
      if (f.state === 'coming') {
        // Hand over hand, to the end of the queue.
        f.t = Math.min(1, f.t + dt / 0.5);
        const up = upAt(hold, this.f);
        addScaled(this.want, hold, up, LINK);
        lerpV(f.at, f.from, this.want, smooth(f.t));
        if (f.t >= 1) f.state = 'held';
      } else {
        const up = upAt(f.at, this.f);
        addScaled(f.v, f.v, up, 7 * dt);
        scale(f.v, f.v, Math.exp(-1.1 * dt));
        addScaled(f.at, f.at, f.v, dt);
        // Arms do not stretch: only one of them here has that kind.
        sub(this.want, f.at, hold);
        const d = normalize(this.want, this.want);
        if (d > LINK) addScaled(f.at, hold, this.want, LINK);
        const touching = query.collideSphere(f.at, 0.55, this.contacts);
        for (let c = 0; c < touching; c++) addScaled(f.at, f.at, this.contacts[c].normal, this.contacts[c].depth);
      }
      sub(f.v, f.at, this.before);
      scale(f.v, f.v, 1 / dt);
      // A cut or a teleport is no reason to be fired out of a cannon.
      const speed = len(f.v);
      if (speed > 45) scale(f.v, f.v, 45 / speed);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The beats

/** Somebody's hat goes first. Then the man under it. */
function* loose(k: Stage, perigee: Actor, at: Spot): Flow {
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      const across = (forward: number, right: number) => k.places.floor(beside(at.point, at.ahead, forward, 0, right, v3()), scale(v3(), at.ahead, -1));
      const man = k.actor('person', across(9, 5.5), { seed: 12 });
      const other = k.actor('person', across(8, 7.6), { seed: 31 });
      k.cast('crowd1', man);
      const mayor = k.actor('mayor', across(7, -5));
      perigee.play('lookUp');
      k.cue('gust', at.point);
      yield* k.converse(perigee, () => perigee.play('panic'), 'friends.right');
      const lift = rising(k);
      k.cue('float', man.position(v3()));
      k.host.props.spawn('hat', man.head(v3()), scale(v3(), upAt(at.point), 3.4));
      man.play('panic', 0.8);
      const feet = v3();
      k.camera.cut(around(() => man.position(feet), () => sub(v3(), k.hero.at, feet), { distance: 7.2, yaw: 26, yawTo: 10, pitch: 4, pitchTo: -14, lift: 1.3, fov: 44, seconds: 3.6 }));
      yield* k.wait(0.55);
      lift(man, 2.1);
      man.play('float');
      yield* k.wait(0.5);
      lift(other, 1.7);
      other.play('float');
      yield* k.say('friends.upHereNow');
      lift(mayor, 0.5);
      mayor.play('float');
      k.camera.cut(k.closeUp(mayor, 1, { distance: 3.4, distanceTo: 3 }));
      yield* k.say('friends.panic');
      k.hero.feel('worried', 2);
      yield* k.answer('inspect', 1.3);
      yield* titleShot(k, friends, { pitch: -4, pitchTo: -7, distance: 9 });
    },
    { release: 0.4 },
  );
}

/** Things that go up and do not come down, one after another. */
function rising(k: Stage): (a: Actor, speed: number) => void {
  const up: { a: Actor; p: Vec3; v: number; to: number; turn: number }[] = [];
  const ahead = v3();
  k.each((gdt) => {
    for (const r of up) {
      r.v += (r.to - r.v) * Math.min(1, gdt * 1.4);
      addScaled(r.p, r.p, upAt(r.p), r.v * gdt);
      r.turn += gdt * 0.5;
      beside(r.p, k.hero.ahead, Math.cos(r.turn), 0, Math.sin(r.turn), ahead);
      r.a.place(r.p, normalizeTo(sub(ahead, ahead, r.p)));
    }
  });
  return (a, speed) => void up.push({ a, p: a.position(v3()), v: 0, to: speed, turn: 0 });
}

function normalizeTo(p: Vec3): Vec3 {
  normalize(p, p);
  return p;
}

/** What they say when somebody has hold of them, in the order in which they are held. */
const THANKS: readonly { line: string; who: SpeakerId }[] = [
  { line: 'friends.myHouse', who: 'crowd2' },
  { line: 'friends.queue', who: 'crowd3' },
  { line: 'friends.grabThem', who: 'pip' },
  { line: 'friends.foot', who: 'crowd4' },
];
const GOT = ['GOT YOU', 'ME TOO', 'HOLD TIGHT', 'AND YOU', 'ROOM FOR ONE MORE'];

function* catchThem(k: Stage, tail: Tail, track: Track, from: number, count: number, pip: Actor | null): Flow {
  k.music('float');
  const before = tail.length;
  const all: Friend[] = [];
  for (let i = 0; i < count; i++) {
    // One in every other gap between the houses, high and low by turns.
    const height = 11 + ((i * 11 + before * 3) % 19);
    const s = track.spot(k.places, from + i * 38, 0, i % 2 ? 3.4 : -3.4);
    // The third is nine years old and has been doing somersaults.
    const a = pip && i === 2 ? pip : tail.person(s, 40 + before * 7 + i * 3);
    a.play('float');
    all.push(friend(a, s, height));
  }
  const o = k.objective(before ? 'Catch the rest' : 'Hold on to people', before + count);
  o.add(before);
  drifting(k, all);
  for (const f of all) {
    k.marker(() => f.actor.head(v3()), { kind: 'person', hidden: () => f.state !== 'loose' });
    k.thing({
      kind: 'person',
      reach: 8.5,
      grab: true,
      at(out) {
        if (f.state !== 'loose') return false;
        lerpV(out, f.actor.position(out), f.actor.head(v3()), 0.55);
        return true;
      },
      slapped: () => caught(f),
    });
  }
  let said = 0;
  const caught = (f: Friend): void => {
    if (f.state !== 'loose') return;
    tail.take(f);
    o.add();
    k.cue('hug', f.at, 0.6);
    k.burst('hearts', f.at, 0.9);
    k.shout(GOT[tail.length % GOT.length], 'good');
    k.hero.feel('happy', 1.2);
    if (tail.length === 4) k.photograph();
    const t = THANKS[before ? THANKS.length : said++];
    if (!t) return;
    if (t.who !== 'pip') k.cast(t.who, f.actor);
    k.fork(k.speech.say(t.line, { at: t.who === 'pip' ? undefined : () => f.actor.head(v3()), patience: 2 }));
  };
  // Near enough is near enough: they have hands as well.
  k.each(() => {
    for (const f of all) if (f.state === 'loose' && k.hero.to(f.at) < 3.6) caught(f);
  });
  // Drive into something and the last one lets go.
  const oops = (): void => {
    const f = tail.lose();
    if (!f) return;
    o.add(-1);
    k.shout('OOPS', 'bad');
    k.cue('crowdGasp', f.at, 0.7);
    if (!all.includes(f)) {
      all.push(f);
      k.thing({ kind: 'person', reach: 8.5, grab: true, at: (out) => f.state === 'loose' && (f.actor.head(out), true), slapped: () => caught(f) });
      k.marker(() => f.actor.head(v3()), { kind: 'person', hidden: () => f.state !== 'loose' });
    }
  };
  k.on('trickBail', oops);
  k.on('stumble', oops);
  k.hint({ button: 'slap', action: 'tap', text: 'SLAP to catch them' }, () => tail.length < before + 2 && all.some((f) => f.state === 'loose' && k.hero.to(f.at) < 16));
  yield* k.until(() => tail.length >= before + count);
  yield* k.wait(1.6);
}

/** Up and round, in no hurry. */
function drifting(k: Stage, all: readonly Friend[]): void {
  const ahead = v3();
  let t = 0;
  k.each((gdt) => {
    t += gdt;
    all.forEach((f, i) => {
      if (f.state !== 'loose') return;
      f.h += (f.top - f.h) * Math.min(1, gdt * 0.02);
      above(f.home.point, f.h + 0.7 * Math.sin(t * 0.8 + i * 2), f.at);
      const a = t * (i % 2 ? 0.34 : -0.27) + i;
      beside(f.at, f.home.ahead, Math.cos(a), 0, Math.sin(a), ahead);
      f.actor.place(f.at, normalizeTo(sub(ahead, ahead, f.at)));
    });
  });
}

/** This is not normal. Neither is he. */
function* manWithWheels(k: Stage, tail: Tail, track: Track, s: number, norm: Actor, pip: Actor): Flow {
  const him = friend(norm, track.spot(k.places, s), 24);
  yield* k.part(function* (k) {
    k.objective('Catch the Inspector');
    norm.play('float');
    drifting(k, [him]);
    k.marker(() => norm.head(v3()), { kind: 'person', label: 'Norm' });
    let got = false;
    k.thing({
      kind: 'person',
      reach: 9,
      grab: true,
      at: (out) => (copy(out, above(him.at, 1.1)), !got),
      slapped: () => void (got = true),
    });
    k.each(() => {
      if (k.hero.to(him.at) < 4) got = true;
    });
    k.chat(0.4, 'friends.dontLook');
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP to catch him' }, () => k.hero.to(him.at) < 16);
    yield* k.until(() => got);
    k.cue('hug', him.at);
    k.slow(0.15, 0.05);
    k.shout('GOT YOU', 'good');
    yield* k.wait(0.5);
    k.slow(1, 0.2);
  });
  yield* k.scene(
    function* (k) {
      // A quiet roof, the Moon behind it, and everybody still holding on.
      const moon = k.moonward();
      const roof = k.places.roof(k.places.chart(him.at), { min: 14, max: 60, view: moon });
      const at: Spot = roof ?? track.spot(k.places, s);
      const level = projectOnPlane(v3(), moon, upAt(at.point));
      if (normalize(level, level) === 0) copy(level, at.ahead);
      k.hero.place({ ...at, ahead: level });
      tail.settle();
      k.music('sad');
      k.look({ wind: 0.7, moonSize: k.host.look.moonSize * 1.15 });
      // He hangs in the air before the car, by one glove, and the wind has his coat.
      const open = k.actor('norm', at, { variant: 'coatOpen' });
      norm.visible = false;
      k.own(() => void (norm.visible = true));
      open.play('float');
      const his = v3();
      const back = scale(v3(), level, -1);
      let turn = -2.2;
      let slowly = 0.9;
      const pose = (gdt: number) => {
        turn = Math.min(0, turn + slowly * gdt);
        beside(at.point, level, 4.4, 1.3 + 0.12 * Math.sin(k.time * 1.3), 0, his);
        const f = beside(his, back, Math.cos(turn), 0, Math.sin(turn), v3());
        open.place(his, normalizeTo(sub(f, f, his)));
      };
      pose(0);
      k.each(pose);
      k.hero.look(open.head(v3()));
      k.hero.feel('surprised');
      k.camera.cut(dolly(beside(at.point, level, -4.6, 0.7, 2.4, v3()), beside(at.point, level, -2.6, 0.9, 1.5, v3()), () => above(his, 1.3), { seconds: 5, fov: 46, fovTo: 38 }));
      k.cue('gust', his);
      yield* k.wait(1.9);
      k.cue('recordScratch');
      k.camera.cut(around(() => his, () => back, { distance: 4.2, distanceTo: 3.1, yaw: 8, yawTo: -4, pitch: -6, lift: 0.7, fov: 40, seconds: 3 }));
      yield* k.wait(1.5);
      yield* k.title({ lead: 'MAN WITH', word: 'WHEELS?', colour: 'mustard', kicker: '', finePrint: 'Everybody knew.' }, 'title.wheels');
      k.photograph();
      k.music('sad');
      k.hero.feel('worried');
      k.camera.cut(k.closeUp(open, 1));
      yield* k.say('friends.explain');
      yield* k.wait(0.6);
      // Two of the chain, upside down and very kind.
      const [first, second] = tail.people.map((f) => f.actor).filter((a) => a !== pip);
      if (first) {
        k.cast('crowd5', first);
        k.camera.cut(k.closeUp(first, 1, { distance: 3.4, distanceTo: 3 }));
      }
      yield* k.say('friends.weKnow');
      if (second) {
        k.cast('crowd6', second);
        k.camera.cut(k.closeUp(second, -1, { distance: 3.4, distanceTo: 3 }));
      }
      yield* k.say('friends.forty');
      yield* k.wait(0.5);
      k.camera.cut(k.closeUp(open, -1, { distance: 2.4, distanceTo: 1.9 }));
      yield* k.say('friends.nobodySaid');
      yield* k.wait(0.3);
      k.camera.cut(k.closeUp(pip, 1, { distance: 2.6, distanceTo: 2.2 }));
      yield* k.say('friends.youKnew');
      yield* k.wait(0.9);
      // The glove closes round his hand.
      slowly = 0;
      k.hero.feel('love');
      k.camera.cut(k.overCar(open, 1, { back: 4.4, up: 1.6, fov: 42 }));
      k.hero.gesture('offer', 1.8);
      k.cue('crowdAww', his);
      yield* k.wait(1.6);
      k.camera.cut(k.closeUp(open, 1, { distance: 2.2, distanceTo: 1.8 }));
      yield* k.say('friends.need');
      k.hero.look(null);
      k.hero.feel('neutral');
    },
    { release: 0.7 },
  );
  k.hero.place(track.spot(k.places, s + 14, 0, 3));
  tail.settle();
}

/** Everybody down, with something round one ankle. */
function* clamped(k: Stage, tail: Tail, track: Track, s: number, norm: Actor): Flow {
  const depot = track.spot(k.places, s);
  norm.place(track.spot(k.places, s + 6).point, scale(v3(), depot.ahead, -1));
  norm.play('point');
  yield* k.part(function* (k) {
    k.music('chase');
    k.objective('Everybody to Norm: he has clamps');
    k.marker(() => norm.head(v3()), { label: 'Norm’s clamps' });
    yield* k.until(() => k.hero.to(depot.point) < 24 && k.hero.now.altitude < 9);
  });
  const down = tail.people.splice(0);
  k.host.sim.setGravity(GRAVITY);
  yield* k.scene(
    function* (k) {
      k.hero.place(depot);
      norm.play('handsOnHips');
      k.camera.cut(around(depot.point, depot.ahead, { distance: 15, distanceTo: 12, yaw: 28, yawTo: 6, pitch: 9, lift: 1.4, fov: 44, seconds: 5 }));
      // Clang, clang, clang, down the line.
      for (let i = 0; i < down.length; i++) {
        const a = down[i].actor;
        const side = i % 2 ? 1 : -1;
        const spot = track.spot(k.places, s - 3 + (i >> 1) * 2.3, 0, side * (3.4 + 0.3 * (i % 3)));
        const to = spot.point;
        const from = copy(v3(), above(to, 7 + i * 0.6));
        down[i].state = 'down';
        const clamp = k.piece('clamp', null, { seed: i });
        clamp.scale(0.55);
        k.fork(
          (function* () {
            for (let t = 0; t < 0.5; t += k.gdt) {
              a.place(lerpV(v3(), from, to, smooth(t / 0.5)), sideways(spot, side));
              yield;
            }
            a.place(to, sideways(spot, side));
            clamp.place(beside(to, sideways(spot, side), 0.28, 0, 0.1, v3()), spot.ahead);
            k.cue('clampLock', to, 0.7);
            k.burst('dust', to, 0.5);
            a.play(i % 3 ? 'cheer' : 'wave');
          })(),
        );
        yield* k.wait(0.27);
      }
      yield* k.wait(1.1);
      k.cue('crowdCheer', depot.point);
      k.camera.cut(k.portrait({ distance: 5.4, distanceTo: 4.8 }));
      k.hero.gesture('thumbsUp', 1.3);
      yield* k.wait(1.4);
      // Their places are taken by people nobody has to hold.
      for (const f of down) f.actor.visible = f.actor.who === 'pip';
    },
    { release: 0 },
  );
}

function sideways(s: Spot, side: number): Vec3 {
  const p = beside(s.point, s.ahead, 0, 0, -side, v3());
  return normalizeTo(sub(p, p, s.point));
}

/** It is not falling. It is looking. */
function* somebodyHasTo(k: Stage, track: Track, s: number, perigee: Actor, norm: Actor, pip: Actor): Flow {
  yield* k.scene(
    function* (k) {
      const at = track.spot(k.places, s);
      k.music('moon');
      k.hero.place(at);
      const crowd = k.crowd({ center: at.point, count: 26, radius: 13, inner: 6, focus: above(at.point, 60), mood: 'watch' });
      const put = (a: Actor, forward: number, right: number) => {
        const p = k.places.floor(beside(at.point, at.ahead, forward, 0, right, v3()), scale(v3(), at.ahead, -1));
        a.place(p.point, p.ahead);
      };
      put(perigee, 5, -1.8);
      put(norm, 6.4, 1.8);
      put(pip, 4.6, 0.6);
      norm.play('lookUp');
      pip.play('lookUp');
      const legs = k.actor('legs', facing(k, at, 9, 3));
      perigee.play('lookUp');
      k.camera.cut(k.closeUp(perigee, 1));
      yield* k.wait(0.5);
      yield* k.say('friends.atYou');
      const moon = k.moonward();
      const size = k.host.look.moonSize;
      k.camera.cut((t, out) => {
        copy(out.up, k.hero.up);
        beside(k.hero.at, moon, -10, 1, 1.2, out.position);
        addScaled(out.target, out.position, moon, 60);
        out.fov = 48 - 10 * smooth(t / 5);
      });
      k.look({ moonSize: size * 1.25 });
      yield* k.wait(1);
      k.cue('moonStir');
      yield* k.turn('moonEyes', 1, 1.4);
      k.own(() => void (k.host.look.moonEyes = 0));
      k.cue('moonBlink');
      yield* k.wait(1.6);
      k.camera.cut(k.closeUp(perigee, -1));
      perigee.play('idle');
      yield* k.say('friends.askIt');
      // Everybody turns, one after another, to the only one with arms.
      copy(crowd.focus, k.hero.at);
      for (const a of [perigee, pip, norm]) {
        a.face(k.hero.at);
        a.play('point');
      }
      k.camera.cut(k.portrait({ distance: 7, distanceTo: 4.6, yaw: 0, yawTo: 0, seconds: 2.4 }));
      k.hero.feel('surprised');
      yield* k.wait(1.6);
      k.hero.gesture('point', 1.2);
      yield* k.wait(1.3);
      k.camera.cut(k.closeUp(legs, 1));
      legs.play('shrug');
      yield* k.say('friends.onlyLegs');
      k.camera.cut(k.portrait({ distance: 5, distanceTo: 4.4, yaw: 12, yawTo: 4 }));
      k.hero.feel('worried');
      yield* k.call('nana', 'friendsCall.doWhat', 0.6, 'friendsCall.nearly');
      k.hero.feel('focus');
      k.hero.gesture('salute', 1.4);
      yield* k.wait(1.1);
      const needle = k.places.landmark('needle', [at.x, at.z]);
      if (needle) {
        // There is only one thing in the city that goes nearly there.
        const eye = above(k.hero.at, 1.4);
        k.camera.cut(dolly(eye, above(eye, 3), needle.top, { seconds: 3.4, fov: 34, fovTo: 26 }));
        yield* k.wait(2.6);
      }
    },
    { release: 0.6 },
  );
}
