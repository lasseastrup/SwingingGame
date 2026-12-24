/**
 * What goes on in the streets when nothing is going on: small scenes for whoever comes by. A bus queue
 * that would rather have a high five; somebody who has been at the same junction since Thursday; the
 * people from the missions, getting on with things. One at a time, somewhere ahead of the car. They
 * take half a minute, nobody is sent to them, and they do not mind being driven past.
 *
 * A moment is written like a mission: a flow on a stage of its own. It returns whether it went well.
 */
import type { Point2 } from '../contracts/city';
import type { Actor, BystanderId, HeroGesture, PromptView } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import { Rng } from '../core/rng';
import { addScaled, copy, cross, dist, normalize, scale, v3 } from '../sim/vec';
import { around, beside, dolly } from './camera';
import type { Flow } from './flow';
import { above, laneOf, upAt } from './missions/kit';
import type { Places, Spot, Stretch } from './places';
import type { Stage } from './stage';

export interface Moment {
  readonly id: string;
  /** Not before this mission: one has to have met them. */
  readonly after?: string;
  /** What it says over the street when it has gone well. */
  readonly won: string;
  /** How near one has to come for it to go on (m): until then it is marked. */
  readonly near?: number;
  /** Its picture goes up on every screen in the city, over these words. */
  readonly headline?: string;
  /** The place for it nearest to chart `near`; the same one every time for the same `n`. Null when there is none. */
  where(p: Places, near: Point2, n: number): Spot | null;
  /**
   * `lost`: the car was here, and has shot past; until it is back the place is marked again. `rides`: from now on it
   * goes along with the car, and is not over because that is far from where it began.
   */
  play(k: Stage, at: Spot, lost: () => void, rides: () => void): Flow<boolean>;
}

/** Near enough to be spoken to, over the noise of the traffic (m). */
const HAIL = 30;

/** On the pavement, half way down a straight piece of street. */
const pavement = (length: number, o: Parameters<Places['stretch']>[2] = {}) => (p: Places, near: Point2, n: number): Spot => {
  const s = p.stretch(near, length, o);
  return p.kerb(s, s.length / 2, n % 2 ? 'left' : 'right', 0.25);
};

/** The street a spot is on, again: the same piece of it. */
const streetAt = (k: Stage, at: Spot, length: number, o: Parameters<Places['stretch']>[2] = {}): Stretch => k.places.stretch([at.x, at.z], length, o);

/** To the right of somebody who faces the street: along it (unit). */
function along(at: Spot): Vec3 {
  const d = cross(v3(), at.ahead, upAt(at.point));
  normalize(d, d);
  return d;
}

function back(d: Vec3): Vec3 {
  return scale(v3(), d, -1);
}

const person = (k: Stage, as: BystanderId, at: Spot): Actor => k.actor('person', at, { as });

/** The car has come near, whether it meant to or not. */
function* passes(k: Stage, at: Vec3 | (() => Vec3), within = HAIL): Flow {
  yield* k.until(() => k.hero.to(typeof at === 'function' ? at() : at) < within);
}

/** The car has come over, and means it. It may take a second go: nothing with this much way on stops at once. */
function* stops(k: Stage, at: Vec3, lost: () => void, within = 9, speed = 8): Flow {
  yield* k.until(() => {
    const d = k.hero.to(at);
    if (d > 2 * within + 6) lost();
    return d < within && k.hero.speed < speed && k.hero.grounded;
  });
}

// ---------------------------------------------------------------------------------------------

/** Pip has let go of something. It goes up about as fast as somebody can make up their mind. */
const balloon: Moment = {
  id: 'balloon',
  won: 'KEVIN IS SAFE',
  where: pavement(26),
  *play(k, at) {
    const pip = k.actor('pip', at);
    pip.play('jump');
    const start = above(at.point, 2);
    const hung = k.play.throws.hang('balloon', start);
    k.own(() => hung.remove());
    const kevin = hung.at.position;
    let rise = 0;
    let t = 0;
    let held = false;
    k.each((gdt) => {
      if (held) return;
      t += gdt;
      if (k.hero.to(at.point) < 60) rise = Math.min(17, rise + 1.15 * gdt);
      above(start, rise + 0.3 * Math.sin(t * 1.4), kevin);
      addScaled(kevin, kevin, at.ahead, Math.min(4.5, rise * 0.5) + 0.4 * Math.sin(t * 0.7));
      hung.at.spin = t * 0.5;
      pip.face(kevin);
    });
    k.marker(() => above(kevin, 0.9), { kind: 'person', hidden: () => held || k.hero.to(at.point) > 60 });
    yield* passes(k, at.point, 36);
    k.fork(k.say('moment.balloon1'));
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP to take it' }, () => !held && k.hero.to(kevin) < 9);
    k.thing({ at: (out) => (copy(out, kevin), !held), kind: 'air', reach: 6.2, grab: true, slapped: () => void (held = true) });
    k.wish('balloon', () => !held && k.hero.to(at.point) < 60, () => void (held = true));
    yield* k.until(() => held);
    hung.remove();
    k.play.carry.take('balloon', { hand: 'left' });
    k.own(() => k.play.carry.free());
    k.hero.feel('happy', 2);
    k.marker(() => pip.head(v3()), { label: 'Pip' });
    pip.play('cheer');
    yield* k.until(() => k.hero.to(at.point) < 6.5 && k.hero.speed < 14);
    k.play.carry.free();
    // Pip has it, on a short string this time.
    const again = k.play.throws.hang('balloon', above(at.point, 2));
    k.own(() => again.remove());
    k.each(() => {
      pip.palm(again.at.position);
      above(again.at.position, 0.9, again.at.position);
    });
    pip.face(k.hero.at);
    pip.play('highFive');
    k.cue('crowdAww', at.point);
    yield* k.say('moment.balloon2');
    return true;
  },
};

/** Eleven people and no bus. */
const queue: Moment = {
  id: 'queue',
  won: 'EVERYBODY GOT ONE',
  where: pavement(40, { minWidth: 6 }),
  *play(k, at) {
    const group = k.crowd({ center: at.point, count: 11, radius: 8.5, along: scale(v3(), along(at), 10), focus: beside(at.point, at.ahead, 4, 1, 0, v3()), mood: 'handsUp' });
    let met = 0;
    k.on('highFive', (e) => {
      if (!e.who && dist(e.position, at.point) < 13) met++;
    });
    k.wish('queue', () => met < 7 && k.hero.to(at.point) < 40, () => void met++);
    yield* passes(k, at.point, 38);
    k.fork(k.say('moment.queue1', { at: above(at.point, 1.4) }));
    k.hint({ button: 'slap', action: 'hold', text: 'Hold SLAP and drive along them' }, () => met < 3 && k.hero.to(at.point) < 22);
    const o = k.objective('The whole queue', 7);
    k.each(() => {
      if (o.value < met) o.add(met - o.value);
    });
    yield* k.until(() => met >= 7);
    k.noObjective();
    group.mood = 'cheer';
    k.cue('crowdCheer', at.point);
    yield* k.say('moment.queue2', { at: above(at.point, 1.4) });
    return true;
  },
};

/** The lights have changed eleven thousand times. */
const learner: Moment = {
  id: 'learner',
  won: 'PASSED',
  where: (p, near) => {
    const s = p.stretch(near, 44, { minWidth: 6 });
    return p.lane(s, s.length * 0.35);
  },
  *play(k, at) {
    const r = k.hire('hatchback', at);
    if (!r) return false;
    k.clearRoad(at.point, 18, 90);
    const plate = k.piece('letters', at, { text: 'L', colour: 0xff6b57 });
    plate.scale(0.26);
    const roof = v3();
    const way = v3();
    k.each(() => plate.place(r.roof(roof), r.heading(way)));
    // Every now and then it means to.
    let next = 1;
    let gone = false;
    k.each((gdt) => {
      next -= gdt;
      if (gone || next > 0 || k.hero.to(at.point) > 70) return;
      next = 2.3;
      k.cue('boing', r.body.position, 0.25);
      k.burst('smoke', beside(r.body.position, r.body.forward, -2.2, -0.4, 0.4, v3()), 0.5, back(r.body.forward));
    });
    yield* passes(k, r.body.position);
    k.fork(k.say('moment.learner1', { at: () => r.roof(roof) }));
    let pushed = false;
    k.on('vehicleHit', (e) => {
      // Whoever drives through it has pushed it too.
      if ((e.how === 'slap' || e.how === 'crash') && dist(e.position, r.body.position) < 4.5) pushed = true;
    });
    k.wish('push', () => !pushed && k.hero.to(r.body.position) < 40, () => void (pushed = true));
    k.hint({ button: 'slap', action: 'tap', text: 'A friendly push' }, () => !pushed && k.hero.to(r.body.position) < 7);
    yield* k.until(() => pushed);
    gone = true;
    k.host.traffic.honk(r.body.id);
    k.burst('smoke', r.body.position, 1.4);
    r.pull = 9;
    r.join(laneOf(streetAt(k, at, 44, { minWidth: 6 }).street, [at.x, at.z], 240), 3);
    k.fork(k.say('moment.learner2', { at: () => r.roof(roof) }));
    // First gear, no gear, first gear, all of them.
    for (const [speed, seconds] of [[6, 0.7], [0.4, 0.5], [8, 0.9], [2, 0.6], [15, 4]] as const) {
      r.want = speed;
      yield* k.wait(seconds);
    }
    return true;
  },
};

/** They have come all the way from the other side of the planet. It is eleven minutes. */
const photo: Moment = {
  id: 'photo',
  won: 'A GOOD THUMB',
  near: 9,
  headline: 'Local car takes picture',
  where: pavement(24),
  *play(k, at, lost) {
    const side = along(at);
    const beside1 = (d: number): Spot => ({ ...at, point: k.places.floor(addScaled(v3(), at.point, side, d), at.ahead).point });
    const a = person(k, 'crowd1', beside1(-0.55));
    const b = person(k, 'crowd5', beside1(0.6));
    a.play('wave');
    yield* passes(k, at.point, 24);
    k.fork(k.say('moment.photo1'));
    yield* stops(k, at.point, lost);
    yield* k.scene(
      function* (k) {
        a.play('cheer');
        b.play('wave');
        k.hero.place(k.places.floor(beside(at.point, at.ahead, 5.4, 0, 0, v3()), back(at.ahead)));
        // Through the viewfinder, with the photographer's hand where photographers' hands go.
        const eye = beside(at.point, at.ahead, 4.3, 1.2, 0.1, v3());
        const near = beside(at.point, at.ahead, 3.9, 1.16, 0.1, v3());
        k.camera.cut(dolly(eye, near, above(at.point, 1.02), { seconds: 5, fov: 38 }));
        const hand = k.play.acts.out.right;
        const target = v3();
        let creep = 0;
        k.each((gdt) => {
          creep = Math.min(1, creep + gdt * 0.4);
          beside(eye, back(at.ahead), 0.62, -0.02, 0.52 - 0.2 * creep, target);
          copy(hand.target, target);
          copy(hand.palm, at.ahead);
          hand.shape = 'open';
          hand.weight = 1;
        });
        k.own(() => void (hand.weight = 0));
        yield* k.wait(0.7);
        k.prompt({ button: 'slap', action: 'tap', text: 'Click' });
        yield* k.until(() => k.slapPressed || k.handPressed || k.fast, 8);
        k.prompt(null);
        k.cue('camera', eye);
        k.ui.flash('#ffffff', 0.4);
        k.photograph();
        yield* k.wait(1.3);
        k.camera.cut(around(above(at.point, 1), at.ahead, { distance: 4.9, distanceTo: 4.3, yaw: -22, yawTo: -14, pitch: 4, fov: 36, seconds: 5 }));
        a.play('phone');
        b.face(a.head(v3()));
        yield* k.wait(0.5);
        yield* k.say('moment.photo2');
        k.camera.cut(k.portrait({ distance: 4.6 }));
        k.hero.gesture('shrug', 1.2);
        k.hero.feel('worried', 1.4);
        yield* k.wait(1.3);
        k.camera.cut(k.closeUp(b, 1));
        b.face(k.hero.at);
        b.play('talk');
        yield* k.say('moment.photo3');
      },
      { release: 0.7 },
    );
    return true;
  },
};

/** What they do about it when it is asked of them: a button, and the pose that goes with it. */
const STEPS: readonly { button: PromptView['button']; text: string; pose: HeroGesture }[] = [
  { button: 'hand', text: 'Left!', pose: 'point' },
  { button: 'slap', text: 'Right!', pose: 'flex' },
  { button: 'hand', text: 'Left!', pose: 'dance' },
  { button: 'hand', text: 'Left again!', pose: 'bow' },
  { button: 'slap', text: 'Right!', pose: 'wave' },
  { button: 'both', text: 'Everything!', pose: 'jazz' },
];

const dance: Moment = {
  id: 'dance',
  won: 'ALL ELBOWS',
  near: 6,
  where: (p, near) => {
    const s = p.stretch(near, 30, { minWidth: 7, maxWidth: 14 });
    return p.on(s, s.length / 2);
  },
  *play(k, at, lost) {
    k.clearRoad(at.point, 24, 120);
    const ring = k.crowd({ center: at.point, count: 10, radius: 5, inner: 4.1, focus: above(at.point, 1), mood: 'dance' });
    yield* passes(k, at.point, 34);
    k.fork(k.say('moment.dance1', { at: above(at.point, 1.4) }));
    yield* stops(k, at.point, lost, 5, 12);
    let good = 0;
    yield* k.scene(
      function* (k) {
        k.hero.place(at);
        k.music('credits');
        // The street has a tune of its own to go back to.
        k.own(() => k.music('play'));
        k.camera.cut(around(k.hero.at, at.ahead, { distance: 8.6, distanceTo: 7.2, yaw: -40, yawTo: 50, pitch: 11, lift: 0.5, fov: 42, seconds: 11 }));
        yield* k.wait(0.8);
        for (const s of STEPS) {
          k.prompt({ button: s.button, action: 'tap', text: s.text });
          const right = () => (s.button === 'both' ? k.handDown && k.slapDown : s.button === 'hand' ? k.handPressed : k.slapPressed);
          const wrong = () => (s.button === 'hand' ? k.slapPressed : s.button === 'slap' ? k.handPressed : false);
          let ok = k.fast;
          yield* k.until(() => (ok ||= right()) || wrong(), 1.7);
          k.prompt(null);
          if (ok) {
            good++;
            k.hero.gesture(s.pose, 0.85);
            k.hero.feel('joy', 0.8);
            k.cue('crowdClap', at.point, 0.8);
            k.burst('confetti', above(k.hero.at, 1.6), 0.7);
          } else {
            k.hero.gesture('facepalm', 0.7);
            k.cue('crowdLaugh', at.point, 0.8);
          }
          yield* k.wait(0.8);
        }
        ring.mood = good > 3 ? 'cheer' : 'watch';
        k.cue(good > 3 ? 'crowdCheer' : 'crowdAww', at.point);
        if (good > 3) k.burst('confetti', above(k.hero.at, 2), 3);
        yield* k.say('moment.dance2', { at: above(at.point, 1.4) });
      },
      { bars: false, release: 0.6 },
    );
    return good > 3;
  },
};

/** He has a bucket up there, and nothing under it. */
const cleaner: Moment = {
  id: 'cleaner',
  won: 'BACK ON THE GROUND',
  where: (p, near) => {
    const r = p.roof(near, { min: 10, max: 26, within: 130 });
    return r && p.edge(r, near[0], near[1], 0);
  },
  *play(k, at, _lost, rides) {
    const up = upAt(at.point);
    const foot = beside(at.point, at.ahead, 0.42, -1.85, 0, v3());
    const man = person(k, 'crowd6', { ...at, point: foot });
    man.place(foot, back(at.ahead));
    man.play('hang');
    let t = 0;
    let held = false;
    k.each((gdt) => {
      if (held) return;
      // His feet have ideas of their own.
      t += gdt;
      man.place(foot, back(at.ahead), normalized(addScaled(v3(), up, along(at), 0.07 * Math.sin(t * 2.6))));
    });
    k.marker(() => man.head(v3()), { kind: 'person', hidden: () => held || k.hero.to(at.point) > 90 });
    yield* passes(k, at.point, 46);
    k.fork(k.say('moment.cleaner1', { gap: 0 }));
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP to take him along' }, () => !held && k.hero.to(foot) < 11);
    k.thing({ at: (out) => (man.head(out), !held), kind: 'person', reach: 6.4, grab: true, slapped: () => void (held = true) });
    k.wish('cleaner', () => !held && k.hero.to(at.point) < 90, () => void (held = true));
    yield* k.until(() => held);
    // He rides on the roof, with his eyes shut.
    rides();
    const seat = v3();
    const ride = k.each(() => man.place(beside(k.hero.at, k.hero.ahead, -0.35, 0.39, 0, seat), k.hero.ahead, k.hero.up));
    man.play('panic');
    k.cue('crowdGasp', foot, 0.6);
    k.hero.feel('focus', 2);
    const o = k.objective('Find him some ground');
    let calm = 0;
    k.each((gdt) => void (calm += gdt));
    k.fork(
      (function* () {
        yield* k.until(() => calm > 2.5);
        if (man.visible) man.play('sit');
      })(),
    );
    const down = () => k.hero.grounded && k.hero.now.altitude < 3.5 && k.hero.speed < 9;
    k.wish('ground', () => !down(), () => k.hero.place(k.places.lane(k.places.stretch(k.places.chart(k.hero.at), 30), 10)));
    yield* k.until(down);
    o.text('Ground');
    ride();
    const s = k.places.floor(beside(k.hero.at, k.hero.ahead, 0.4, 0, 2.3, v3()), along({ ...at, point: k.hero.at, ahead: k.hero.ahead }));
    man.place(s.point, s.ahead);
    man.face(k.hero.at);
    man.play('bow');
    k.noObjective();
    yield* k.say('moment.cleaner2');
    return true;
  },
};

/** He is practising. */
const mayor: Moment = {
  id: 'mayor',
  after: 'hat',
  won: 'A STANDING OVATION',
  near: 10,
  where: pavement(24, { minWidth: 6 }),
  *play(k, at, lost) {
    const biggs = k.actor('mayor', at);
    biggs.play('point');
    k.host.props.spawn('crate', beside(at.point, at.ahead, 0.2, 0.3, 1.3, v3()), v3());
    yield* passes(k, at.point, 26);
    yield* k.say('moment.mayor1');
    biggs.play('shrug');
    yield* stops(k, at.point, lost, 10, 9);
    k.hero.look(biggs.head(v3()));
    k.hero.gesture('clap', 2.4);
    k.cue('crowdClap', k.hero.at, 0.4);
    biggs.face(k.hero.at);
    yield* k.wait(1.1);
    biggs.play('cheer');
    yield* k.say('moment.mayor2');
    k.hero.look(null);
    return true;
  },
};

/** She has seen how it lands. She has seen how it eats. */
const olive: Moment = {
  id: 'olive',
  after: 'pizza',
  won: 'ON THE HOUSE',
  where: pavement(24),
  *play(k, at) {
    const chef = k.actor('olive', at);
    chef.play('handsOnHips');
    yield* passes(k, at.point, 24);
    chef.face(k.hero.at);
    chef.play('wave');
    k.fork(k.say('moment.olive1'));
    yield* k.wait(0.7);
    let landed = false;
    let pressed = -9;
    k.each(() => {
      if (k.slapPressed || k.handPressed) pressed = k.time;
    });
    k.wish('catch', () => !landed, () => void (pressed = k.time));
    const roof = v3();
    k.play.throws.throwTo('pizza', above(at.point, 1.1), upAt(at.point), { reach: 99, at: (out) => (above(k.hero.at, 1.15, out), true), caught: () => void (landed = true) }, false, 1.35);
    k.cue('gust', at.point, 0.3);
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP when it is here' }, () => !landed);
    yield* k.until(() => landed);
    yield* k.until(() => k.time - pressed < 0.42, 0.24);
    if (k.time - pressed < 0.46 || k.fast) {
      k.play.carry.take('pizza', { hand: 'right', count: 1 });
      k.own(() => k.play.carry.free());
      k.shout('CAUGHT IT', 'great');
      k.hero.feel('joy', 2.4);
      yield* k.say('moment.olive2');
      // Nobody has ever seen where it goes.
      k.burst('pizza', k.play.carry.top(roof), 1.4);
      k.cue('splat', roof, 0.35);
      k.play.carry.free();
      k.hero.gesture('thumbsUp', 1.1);
      yield* k.wait(1);
      return true;
    }
    k.burst('pizza', above(k.hero.at, 1.1, roof), 2);
    k.cue('splat', roof, 0.8);
    k.hero.feel('dizzy', 1.6);
    chef.play('facepalm');
    yield* k.say('moment.olive3');
    return false;
  },
};

/** He has thought about it a good deal since. */
const norm: Moment = {
  id: 'norm',
  after: 'ticket',
  won: 'THAT DID NOT HAPPEN',
  near: 8,
  where: pavement(20, { maxWidth: 9 }),
  *play(k, at) {
    const him = k.actor('norm', at);
    him.play('write');
    yield* passes(k, at.point, 20);
    const side = along(at);
    // Left. Right. Left.
    for (const s of [1, -1, 1]) {
      him.face(addScaled(v3(), at.point, side, 9 * s));
      yield* k.wait(0.45);
    }
    him.face(k.hero.at);
    k.fork(k.say('moment.norm1'));
    k.each(() => him.face(k.hero.at));
    yield* k.five(him, { reach: 7 });
    him.play('write');
    yield* k.wait(0.5);
    yield* k.say('moment.norm2');
    return true;
  },
};

/** She measures it with what she has on her. */
const perigee: Moment = {
  id: 'perigee',
  after: 'cow',
  won: 'IT WAVED BACK*',
  near: 11,
  where: pavement(24, { minWidth: 6 }),
  *play(k, at, lost) {
    const her = k.actor('perigee', at);
    her.play('lookUp');
    yield* passes(k, at.point, 26);
    k.fork(k.say('moment.perigee1'));
    yield* stops(k, at.point, lost, 11, 9);
    const moon = addScaled(v3(), k.hero.at, k.moonward(), 400);
    k.hero.look(moon);
    yield* k.wait(0.5);
    k.hero.gesture('wave', 2);
    k.fork(k.say('moment.perigee2'));
    yield* k.wait(1.2);
    // It may have been a cloud.
    k.cue('moonBlink');
    const { look } = k.host;
    const { moonEyes } = look;
    look.moonEyes = Math.max(moonEyes, 0.8);
    yield* k.wait(0.5);
    look.moonEyes = moonEyes;
    her.play('wave');
    yield* k.wait(2);
    k.hero.look(null);
    return true;
  },
};

/** She knows her rights. */
const cow: Moment = {
  id: 'cow',
  after: 'cow',
  won: 'GREEN MAN',
  where: (p, near) => {
    const s = p.stretch(near, 60, { minWidth: 6, maxWidth: 12 });
    return p.lane(s, s.length * 0.6);
  },
  *play(k, at) {
    const side = cross(v3(), at.ahead, upAt(at.point));
    normalize(side, side);
    const her = k.actor('cow', { ...at, ahead: side }, { seed: 41 });
    her.play('idle');
    const s = streetAt(k, at, 60, { minWidth: 6, maxWidth: 12 });
    const kerb = k.places.kerb(s, s.length * 0.6, 'right', 0.6);
    const bo = k.actor('bo', k.places.kerb(s, s.length * 0.6 - 2.4, 'right', 0.3));
    bo.play('handsOnHips');
    k.clearRoad(at.point, 34, 120);
    const waiting = (['taxi', 'hatchback', 'van'] as const).map((kind, i) => k.hire(kind, k.places.lane(s, s.length * 0.6 - 5.5 - i * 5.4)));
    let horn = 1.5;
    let crossed = false;
    k.each((gdt) => {
      horn -= gdt;
      if (crossed || horn > 0 || k.hero.to(at.point) > 80) return;
      horn = 2.6;
      const r = waiting[Math.floor(k.time * 7) % waiting.length];
      if (r) k.host.traffic.honk(r.body.id);
    });
    yield* passes(k, at.point, 34);
    k.fork(k.say('moment.bo1'));
    k.hint({ button: 'slap', action: 'tap', text: 'A pat' }, () => !crossed && k.hero.to(at.point) < 9);
    k.thing({ at: (out) => (above(her.position(out), 1.1, out), !crossed), kind: 'person', reach: 5.6, slapped: () => void (crossed = true) });
    k.wish('pat', () => !crossed && k.hero.to(at.point) < 60, () => void (crossed = true));
    yield* k.until(() => crossed);
    k.cue('moo', at.point);
    k.burst('hearts', above(at.point, 1.8), 1);
    yield* k.wait(0.7);
    her.goTo(kerb.point, 2.1);
    yield* k.until(() => her.arrived, 6);
    k.cue('bell', at.point, 0.5);
    waiting.forEach((r, i) => {
      if (!r) return;
      r.join(laneOf(s.street, k.places.chart(r.body.position), 160), 9 - i);
    });
    bo.face(k.hero.at);
    bo.play('shrug');
    yield* k.say('moment.bo2');
    return true;
  },
};

/** They keep fit. */
const legs: Moment = {
  id: 'legs',
  after: 'legs',
  won: 'FIRST BY A BUMPER',
  where: (p, near) => {
    const s = p.stretch(near, 130, { minWidth: 6, turn: 10 });
    return p.kerb(s, 14, 'right', 0.3);
  },
  *play(k, at) {
    const s = streetAt(k, at, 130, { minWidth: 6, turn: 10 });
    // Whichever way the street runs from here, it is the long way.
    const [hx, hz] = [at.x, at.z];
    const far = k.places.kerb(s, s.length - 10, 'right', 0.3);
    const near = k.places.kerb(s, 14, 'right', 0.3);
    const home = Math.hypot(near.x - hx, near.z - hz) < Math.hypot(far.x - hx, far.z - hz);
    const goal = home ? far : near;
    const them = k.actor('legs', at);
    them.play('jump');
    yield* passes(k, at.point, 22);
    k.fork(k.say('moment.legs1'));
    k.clearRoad(goal.point, 20, 60);
    const post = k.piece('beacon', goal);
    const line = k.marker(above(goal.point, 2), { label: 'The corner' });
    them.goTo(goal.point, 9.5);
    k.wish('race', () => k.hero.to(goal.point) > 9, () => k.hero.place(goal));
    let first: boolean | null = null;
    yield* k.until(() => {
      if (k.hero.to(goal.point) < 9) first = true;
      else if (them.arrived || dist(them.position(v3()), goal.point) < 3) first = false;
      return first !== null;
    });
    line.remove();
    k.cue(first ? 'crowdCheer' : 'crowdLaugh', goal.point, 0.8);
    if (first) k.burst('confetti', above(goal.point, 2), 1.6);
    yield* k.until(() => dist(them.position(v3()), goal.point) < 4, 14);
    them.face(k.hero.at);
    them.play('highFive');
    yield* k.say('moment.legs2');
    post.visible = true;
    return first === true;
  },
};

export const MOMENTS: readonly Moment[] = [queue, learner, balloon, olive, photo, legs, cleaner, mayor, dance, norm, cow, perigee];

function normalized(v: Vec3): Vec3 {
  normalize(v, v);
  return v;
}

// ---------------------------------------------------------------------------------------------
// When and where

/** Between one and the next (s), after one that was seen and after one that was not. */
const PAUSE = { seen: 34, missed: 12, first: 16 } as const;
/** They set themselves up this far ahead (m), and this far from the car nobody is waiting any more. */
const AHEAD = 110;
const NEAREST = 55;
const GONE = 240;
/** Nobody waits longer than this for a car that is not coming (s). */
const PATIENCE = 100;
/** Not on top of whoever is waiting with a mission (m). */
const ELBOWS = 45;

export interface MomentHost {
  isDone(mission: string): boolean;
  /** How often it has gone well before. */
  seen(id: string): number;
  won(m: Moment, k: Stage): void;
  /** Somebody is ringing about the last mission: nobody in the street wants to talk over them. */
  onThePhone(): boolean;
  /** This one next, and now, whether it is its turn or not. Forgotten once it is on. */
  asked: string | null;
}

/** The streets between missions, for as long as nobody has anything better to do. `taken` is where not to be. */
export function* streets(k: Stage, host: MomentHost, taken: Point2 | null, moments = MOMENTS): Flow {
  const rng = new Rng(0x57ee7 ^ Math.round((taken?.[0] ?? 0) * 7));
  const lately: string[] = [];
  let n = 0;
  const breather = (seconds: number) => k.until(() => host.asked !== null, seconds);
  yield* breather(PAUSE.first);
  yield* k.until(() => host.asked !== null || !host.onThePhone());
  for (;;) {
    const m = moments.find((x) => x.id === host.asked) ?? choose(moments, host, lately, rng);
    const at = m && (yield* somewhere(k, m, taken, n++));
    if (!m || !at) {
      yield* k.wait(4);
      continue;
    }
    host.asked = null;
    lately.push(m.id);
    if (lately.length > 5) lately.shift();
    let good: boolean | null = null;
    let came = false;
    let near = false;
    let along = false;
    yield* k.part(function* (k) {
      k.marker(above(at.point, 2.7), { kind: 'person', hidden: () => came && (near || k.hero.held) });
      const scene = k.fork(
        (function* () {
          good = yield* k.part((k) => m.play(k, at, () => (near = false), () => (along = true)));
        })(),
      );
      let waited = 0;
      yield* k.until(() => {
        const d = k.hero.to(at.point);
        if (d < HAIL) came = true;
        near ||= d < (m.near ?? HAIL);
        waited += k.gdt;
        return scene.done || (d > GONE && !along) || (!came && waited > PATIENCE && d > 70);
      });
    });
    if (good) host.won(m, k);
    yield* breather(came ? PAUSE.seen : PAUSE.missed);
  }
}

/** The one seen least, of those whose people have been met; not one of the last few. */
function choose(moments: readonly Moment[], host: MomentHost, lately: readonly string[], rng: Rng): Moment | null {
  let best: Moment | null = null;
  let bestScore = Infinity;
  for (const m of moments) {
    if (lately.includes(m.id) || (m.after && !host.isDone(m.after))) continue;
    const score = host.seen(m.id) + rng.next() * 0.9;
    if (score >= bestScore) continue;
    best = m;
    bestScore = score;
  }
  return best;
}

/** Somewhere in the way of where the car is going, and out of everybody else's. */
function* somewhere(k: Stage, m: Moment, taken: Point2 | null, n: number): Flow<Spot | null> {
  const { hero, places } = k;
  if (hero.now.altitude > 120) return null;
  const [x, z] = places.chart(hero.at);
  const ahead = v3();
  if (hero.speed > 3) scale(ahead, hero.now.velocity, 1 / hero.speed);
  else copy(ahead, hero.ahead);
  const p = places.chart(addScaled(v3(), hero.at, ahead, AHEAD));
  // A corner either way when straight on will not do.
  for (const turn of [0, 0.8, -0.8, 1.8, -1.8]) {
    // One look at the map a frame.
    yield;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const dx = p[0] - x;
    const dz = p[1] - z;
    const near: Point2 = [x + dx * c - dz * s, z + dx * s + dz * c];
    const at = m.where(places, near, n);
    if (!at) continue;
    const d = Math.hypot(at.x - x, at.z - z);
    if (d < NEAREST || d > GONE * 0.75) continue;
    if (taken && Math.hypot(at.x - taken[0], at.z - taken[1]) < ELBOWS) continue;
    return at;
  }
  return null;
}
