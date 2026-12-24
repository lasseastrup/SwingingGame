/**
 * 7. CAR WITH DISGUISE? The Normal Vehicle Test: two hundred metres at thirty, past everything a pair
 * of arms has ever wanted. Hold them in. Then somebody's melons get away.
 */
import { clamp, copy, scale, sub, v3 } from '../../sim/vec';
import type { Actor } from '../../contracts/story';
import type { CrowdGroup } from '../../contracts/life';
import { around, beside } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Places, Spot, Stretch } from '../places';
import type { Stage } from '../stage';
import { above, meet, titleShot, Track } from './kit';

/** Thirty kilometres an hour, as the crow does not fly. */
const NORMAL = 8.4;
const LENGTH = 200;
/** Where it begins (m down the street). */
const START = 10;

function street(p: Places): Stretch {
  return p.stretch([350, 110], LENGTH + 20, { maxWidth: 10, turn: 3 });
}

/** What is out there, and how much of it an arm can take. */
const TEMPTATIONS = [
  { at: 34, what: 'hand', line: 'disguise.five', itch: 0.75 },
  { at: 66, what: 'shame', line: 'disguise.shame', itch: 0.6 },
  { at: 96, what: 'dog', line: 'disguise.dog', itch: 0.95 },
  { at: 126, what: 'jar', line: 'disguise.jar', itch: 1 },
  { at: 153, what: 'ice', line: 'disguiseRadio.iceCream', itch: 1.05 },
  { at: 180, what: 'sneeze', line: 'disguiseRadio.sneeze', itch: 1.5 },
] as const;

export const disguise: Mission = {
  id: 'disguise',
  number: 7,
  title: { lead: 'CAR WITH', word: 'DISGUISE?', line: 'title.disguise', colour: 'mustard', finePrint: 'There is no car in this picture.' },
  giver: { who: 'norm' },
  where: (p) => p.kerb(street(p), 8, 'right', 0.2),
  hour: 10.8,
  place: 'A perfectly normal street',
  reward: { fans: 50_000, bolts: 400 },
  front: { headline: 'VEHICLE FAILS TEST, SAVES MELONS', subhead: 'Inspector “saw it, and wrote it down”' },
  scenes: ['disguise', 'disguiseRadio'],
  furniture: ['iceCream', 'pram'],
  beats: ['theBox', 'theTest', 'melons'],
  *play(k, giver) {
    const s = street(k.places);
    const { a: norm, at } = meet(k, disguise, giver, 5);
    k.traffic(0);
    k.clearRoad(at.point, 120, 200);
    const pip = k.actor('pip', k.places.floor(beside(at.point, at.ahead, 0.2, 0, -2, v3()), at.ahead));
    yield* k.beat('theBox', (k) => theBox(k, norm, pip));
    const untilPassed = (k: Stage) => k.attempt((k, tries) => theTest(k, s, norm, tries), (k) => again(k, s, norm));
    yield* k.beat('theTest', untilPassed, () => {
      putOn(k);
      k.hero.place(k.places.lane(s, START));
      alongside(k, s, norm, START);
    });
    yield* k.beat('melons', (k) => melons(k, s, norm, pip), () => {
      putOn(k);
      k.hero.place(k.places.on(k.places.reversed(s), s.length - LENGTH, laneBack(s)));
    });
  },
};

/** He strolls along on the other pavement, behind a clipboard, at the same normal speed. */
function alongside(k: Stage, s: Stretch, norm: Actor, at: number, looking = false): void {
  const here = clamp(at + 5, 0, s.length);
  const n = k.places.kerb(s, here, 'left', 0.5);
  norm.place(n.point, looking ? n.ahead : k.places.on(s, here).ahead);
}
/** The right-hand lane on the way back (m from the middle). */
const laneBack = (s: Stretch): number => Math.min(1.6, s.width * 0.2);

/** An ordinary car: no arms, nothing to see. */
function putOn(k: Stage): void {
  k.play.acts.out.disguise = true;
  k.armless(false);
}

function takeOff(k: Stage): void {
  k.play.acts.out.disguise = false;
  k.armed();
}

function* theBox(k: Stage, norm: Actor, pip: Actor): Flow {
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      norm.play('handsOnHips');
      yield* k.converse(norm, 'disguise.test');
      yield* k.answer('shrug', 1.2);
      k.camera.cut(k.closeUp(pip, 1));
      pip.play('point');
      yield* k.say('disguise.madeYou');
      // Tape, mostly.
      k.camera.cut(k.portrait({ distance: 5.6, yaw: -22, yawTo: -12 }));
      k.cue('paperShuffle', k.hero.at);
      k.burst('paper', k.hero.at, 1);
      k.hero.feel('surprised', 0.8);
      yield* k.wait(0.35);
      putOn(k);
      k.cue('equip', k.hero.at);
      yield* k.wait(1.3);
      k.camera.cut(k.closeUp(norm, -1));
      norm.play('think');
      yield* k.wait(0.7);
      yield* k.say('disguise.normally');
      yield* titleShot(k, disguise);
    },
    { release: 0.4 },
  );
}

function* theTest(k: Stage, s: Stretch, norm: Actor, tries = 1): Flow {
  // One gets used to people: they itch less every time.
  const ease = Math.max(0.55, 1 - 0.15 * (tries - 1));
  putOn(k);
  k.hero.speedLimit(NORMAL);
  k.own(() => k.hero.speedLimit(Infinity));
  k.hero.place(k.places.lane(s, START));
  k.music('sneak');
  k.hero.feel('neutral');
  const track = new Track(s.points);
  const o = k.objective('Drive normally');
  let normality = 1;
  let itch = 0;
  let breath = 1;
  let spent = false;
  let out = 0;
  let at = START;
  let slips = 0;
  let slow = 0;
  const groups = tempters(k, s);
  const p = v3();

  const slip = () => {
    slips++;
    out = 1.1;
    itch = 0;
    normality -= 0.35;
    k.cue('armPop', k.hero.at);
    k.cue('crowdGasp', k.hero.at, 0.6);
    k.hero.gesture('wave', 0.9);
    k.hero.feel('surprised', 1);
    k.shout('ARMS', 'bad');
    norm.play('write', 2);
    if (slips === 1) k.fork(k.speech.say('disguise.wave', { patience: 3 }));
  };

  k.each((gdt) => {
    if (gdt <= 0) return;
    const [x, z] = k.places.chart(k.hero.at);
    at = track.find(x, z, at, 40);
    alongside(k, s, norm, at, out > 0);

    let pull = 0;
    for (const t of TEMPTATIONS) {
      const d = t.at - at;
      if (d > 13 || d < -7) continue;
      pull = Math.max(pull, t.itch * (d > 0 ? 1 - d / 15 : 1 + d / 9));
    }
    const holding = k.bothDown && !spent && out <= 0;
    if (holding) {
      breath -= gdt / 3.4;
      if (breath <= 0) spent = true;
    } else {
      breath = Math.min(1, breath + gdt / 2.4);
      if (breath > 0.45) spent = false;
    }
    out = Math.max(0, out - gdt);
    if (holding) itch = Math.max(0, itch - 1.9 * gdt);
    else itch = clamp(itch + (pull > 0 ? pull * 0.95 * ease : -0.8) * gdt, 0, 1);
    if (itch >= 1 && out <= 0) slip();
    // What sticks out of the box says how it is going.
    k.play.acts.out.arms = out > 0 ? 1 : itch * 0.42 + (itch > 0.5 ? 0.05 * Math.sin(k.time * 38) : 0);
    k.hero.feel(out > 0 ? 'surprised' : holding ? 'focus' : itch > 0.35 ? 'worried' : 'neutral', 0.2);

    // Normal cars also keep to the road, and to getting on with it.
    const c = track.at(at);
    const off = Math.abs((x - c.x) * -c.dz + (z - c.z) * c.dx);
    slow = k.hero.speed < 2.5 ? slow + gdt : 0;
    if (off > s.width / 2 + 0.6 || slow > 4) normality -= 0.14 * gdt;
    else if (out <= 0 && itch < 0.2) normality = Math.min(1, normality + 0.012 * gdt);
    o.meter(clamp(normality, 0, 1), normality > 0.66 ? 'Normal' : normality > 0.33 ? 'Normal-ish' : 'Arms?', normality > 0.66 ? 'good' : normality > 0.33 ? 'warn' : 'bad');
    o.text(slow > 4 ? 'Not that slowly' : off > s.width / 2 + 0.6 ? 'On the road, normally' : 'Drive normally');
  });
  k.hint({ button: 'both', action: 'hold', text: 'Hold both to hold them in' }, () => itch > 0.22 && !spent && out <= 0);
  k.marker(() => k.places.on(s, LENGTH).point, { kind: 'course', label: 'Normal' });
  k.chat(1.4, 'disguiseRadio.dontWave');
  for (const t of TEMPTATIONS) {
    k.fork(
      (function* () {
        yield* k.until(() => at > t.at - 13);
        if (t.what === 'hand') groups.hand!.mood = 'handsUp';
        yield* k.say(t.line, { at: k.places.kerb(s, t.at, 'right', 0.4).point, patience: 1.6 });
      })(),
    );
  }
  yield* k.until(() => at > LENGTH - 3 || normality <= 0);
  if (normality <= 0) k.fail('arms');
  k.hero.speedLimit(0.5);
  k.play.acts.out.arms = 0;
  k.cue('bell', copy(p, k.hero.at));
  k.shout('NORMAL', 'good');
  yield* k.wait(0.9);
}

/** Everybody a car with arms would like to meet, at the kerb, just within reach. */
function tempters(k: Stage, s: Stretch): { hand: CrowdGroup | null } {
  let hand: CrowdGroup | null = null;
  for (const t of TEMPTATIONS) {
    const side = t.what === 'shame' || t.what === 'ice' ? 'left' : 'right';
    const at = k.places.kerb(s, t.at, side, 0.4);
    if (t.what === 'hand') {
      const end = k.places.kerb(s, t.at + 8, side, 0.4).point;
      hand = k.crowd({ center: at.point, count: 9, radius: 8, along: sub(v3(), end, at.point), focus: k.places.on(s, t.at).point, mood: 'watch' });
    } else if (t.what === 'shame') {
      k.crowd({ center: at.point, count: 7, radius: 4, focus: k.places.on(s, t.at).point, mood: 'shy' });
    } else if (t.what === 'dog') {
      // She is quite sure it is a dog.
      const owner = k.actor('person', at, { as: 'crowd3' });
      owner.play('wave');
      const dog = k.actor('cat', k.places.floor(beside(at.point, at.ahead, 0.7, 0, 0.8, v3()), at.ahead));
      dog.play('highFive');
    } else if (t.what === 'jar') {
      const who = k.actor('person', at, { as: 'crowd6' });
      who.play('panic');
      k.host.props.spawn('barrel', above(beside(at.point, at.ahead, 0.8, 0, 0.6, v3()), 0.4), v3());
    } else if (t.what === 'ice') {
      k.piece('iceCream', k.places.floor(beside(at.point, at.ahead, 1.6, 0, 0, v3()), at.ahead));
      k.actor('person', at, { seed: 5 }).play('facepalm');
    }
  }
  return { hand };
}

function* again(k: Stage, s: Stretch, norm: Actor): Flow {
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      k.play.acts.out.arms = 1;
      k.hero.feel('worried');
      norm.face(k.hero.at);
      norm.play('point');
      k.camera.cut(k.closeUp(norm, 1, { distance: 2.4, distanceTo: 1.6, seconds: 1 }));
      yield* k.say('disguise.armsNorm');
      yield* k.wait(0.4);
      yield* k.fade(1, 0.35);
      putOn(k);
      k.hero.feel('neutral');
      k.hero.place(k.places.lane(s, START));
      norm.face(null);
      norm.play('idle');
      k.ui.fade(0, 0.4);
    },
    { release: 0 },
  );
}

/** There is normal, and there is right. */
function* melons(k: Stage, s: Stretch, norm: Actor, pip: Actor): Flow {
  const back = k.places.reversed(s);
  const pram = k.piece('pram', null);
  const at = v3();
  const lane = laneBack(s);
  // From near the end of the street, downhill, the way the car has come.
  let along = s.length - LENGTH + 24;
  let speed = 0;
  let caught = false;
  let where: Spot = k.places.on(back, along, lane);
  const roll = (gdt: number) => {
    if (caught) return;
    along += speed * gdt;
    where = k.places.on(back, Math.min(back.length - 6, along), lane);
    pram.place(where.point, where.ahead);
    pram.turn(0.05 * Math.sin(k.time * 21), 0.08 * Math.sin(k.time * 3), 0.05 * Math.sin(k.time * 17));
    pram.set('roll', along);
    above(where.point, 0.7, at);
  };
  roll(0);
  k.each(roll);
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      const mark = k.places.on(back, s.length - LENGTH, lane);
      k.hero.place(mark);
      k.hero.feel('neutral');
      const n = k.places.kerb(back, s.length - LENGTH + 4.5, 'left', -0.4);
      norm.place(n.point, scale(v3(), mark.ahead, -1));
      norm.face(k.hero.at);
      k.camera.cut(k.closeUp(norm, 1));
      norm.play('write');
      yield* k.wait(0.5);
      yield* k.say('disguise.mostNormal');
      const owner = k.actor('person', k.places.kerb(back, along + 1, 'right', 0.3), { as: 'crowd4' });
      owner.play('panic');
      speed = 3.4;
      k.camera.cut(around(() => at, () => where.ahead, { distance: 6.4, yaw: 24, yawTo: 40, pitch: 8, fov: 44, seconds: 2 }));
      k.fork(k.say('disguise.melons'));
      yield* k.wait(1.9);
      k.camera.cut(k.portrait({ distance: 5, distanceTo: 4.2, yaw: 8, yawTo: 2, seconds: 2 }));
      k.hero.look(at);
      k.hero.feel('worried');
      yield* k.wait(1.5);
      k.camera.cut(k.closeUp(norm, -1));
      norm.play('idle');
      yield* k.wait(0.7);
      k.camera.cut(k.portrait({ distance: 4.4, yaw: -8, yawTo: 0 }));
      yield* k.say('disguiseRadio.goOn');
    },
    { release: 0.3 },
  );
  // The box has been a good box.
  const wait = k.own(k.hero.hold());
  k.slow(0.1, 0.2);
  k.prompt({ button: 'hand', action: 'tap', text: 'Oh, go on, then' });
  yield* k.until(() => k.handPressed);
  k.prompt(null);
  wait();
  takeOff(k);
  k.hero.look(null);
  k.slow(1, 0.5);
  k.cue('armPop', k.hero.at);
  k.burst('paper', k.hero.at, 4);
  k.burst('splinters', k.hero.at, 1.5);
  k.host.sim.punch(6, 0.6);
  k.hero.gesture('pop', 0.9);
  k.hero.feel('joy', 2);
  k.shout('CAR WITH ARMS', 'great');
  k.music('chase');
  speed = 10.5;
  for (const side of ['left', 'right'] as const) {
    const c = k.places.kerb(s, s.length * 0.45, side, 0.4).point;
    const e = k.places.kerb(s, s.length * 0.45 + 10, side, 0.4).point;
    k.crowd({ center: c, count: 18, radius: 70, along: sub(v3(), e, c), focus: k.places.on(s, s.length * 0.45).point, mood: 'handsUp' });
  }
  yield* k.part(function* (k) {
    k.objective('Save the melons');
    k.marker(() => at, { label: 'Melons' });
    k.hint({ button: 'slap', action: 'tap', text: 'SLAP to grab the pram' }, () => k.hero.to(at) < 14);
    // It has a head start, and no engine.
    k.each((gdt) => void (speed = Math.max(4.5, speed - 0.32 * gdt)));
    k.thing({
      kind: 'prop',
      reach: 7.5,
      grab: true,
      at(out) {
        copy(out, at);
        return !caught;
      },
      slapped: () => void (caught = true),
    });
    yield* k.until(() => caught);
  });
  k.slow(0.15, 0.04);
  k.photograph();
  k.cue('giantFive', at, 0.5);
  k.burst('stars', at, 1.2);
  k.shout('MELONS: SAVED', 'great');
  yield* k.wait(0.9);
  k.slow(1, 0.3);
  k.cue('crowdCheer', k.hero.at);
  yield* k.wait(0.5);
  yield* k.scene(function* (k) {
    const [x, z] = k.places.chart(k.hero.at);
    const t = new Track(back.points);
    const here = clamp(t.find(x, z), 14, back.length - 14);
    const mark = k.places.on(back, here, lane * 0.4);
    k.hero.place(mark);
    const safe = beside(mark.point, mark.ahead, 2.6, 0, 1.9, v3());
    pram.place(safe, mark.ahead);
    pram.turn(0, 0, 0);
    k.music('dialogue');
    k.crowd({ center: k.places.on(back, here - 6).point, count: 16, radius: 7, inner: 4.5, focus: mark.point, mood: 'cheer' });
    norm.place(beside(mark.point, mark.ahead, 5.4, 0, -1.2, v3()), scale(v3(), mark.ahead, -1));
    norm.face(k.hero.at);
    norm.play('point');
    k.camera.cut(k.closeUp(norm, 1));
    yield* k.say('disguise.knewIt');
    norm.play('write');
    pip.place(beside(mark.point, mark.ahead, 3.6, 0, -2.6, v3()), scale(v3(), mark.ahead, -1));
    pip.face(k.hero.at);
    pip.play('highFive');
    k.camera.cut(k.overCar(pip, 1));
    yield* k.wait(0.3);
    yield* k.say('disguise.worthIt');
    k.hero.gesture('wave', 1.6);
    k.camera.cut(around(() => k.hero.at, mark.ahead, { distance: 8, distanceTo: 10, yaw: -20, yawTo: -34, pitch: 6, lift: 0.8, fov: 42, seconds: 3 }));
    k.burst('confetti', above(k.hero.at, 2), 1.6);
    yield* k.wait(1.8);
  });
}
