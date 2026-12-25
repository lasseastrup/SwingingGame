/**
 * 1. CAR WITH ARMS? The high street has never seen anything unusual. A child puts a hand up, and then
 * so does everybody else. Also a cat. Teaches driving, the two buttons, letting go, and not letting go.
 */
import { around, beside } from '../camera';
import { UP_TO_IT } from './kit';
import type { Actor, BystanderId } from '../../contracts/story';
import type { Mission } from '../mission';
import type { Stage } from '../stage';
import { lerpV, sub, v3 } from '../../sim/vec';
import type { Places, Spot, Stretch } from '../places';

/** How high the car falls from (m): long enough for the title, short enough to want more. */
const FALL = 640;
const HANDS = 14;

export function highStreet(p: Places): Stretch {
  return p.stretch([0, 0], 150, { minWidth: 6 });
}

export const arms: Mission = {
  id: 'arms',
  number: 1,
  title: { lead: 'CAR WITH', word: 'ARMS?', line: 'title.arms', colour: 'coral', finePrint: 'Arms not included. Arms extremely included.' },
  // Whoever has walked out of it finds her where she was going to stand, and theirs is the first one she gets.
  giver: { who: 'pip', at: (p) => p.kerb(highStreet(p), 62, 'right', 0.5), beat: 'firstFive' },
  where: (p) => p.lane(highStreet(p), 30),
  hour: 16.9,
  place: 'The high street',
  reward: { fans: 500, bolts: 100 },
  front: { headline: 'CAR HAS ARMS, SAY ALL', subhead: 'Cat “satisfied with the arrangement”' },
  scenes: ['arms', 'armsRadio', 'armsCall'],
  furniture: ['deliveryBay'],
  beats: ['fall', 'firstLook', 'firstFive', 'streetOfHands', 'theCat', 'thePassenger'],
  *play(k, giver) {
    const street = highStreet(k.places);
    k.traffic(0.35);
    yield* k.beat('fall', (k) => fall(k, street), () => k.hero.place(k.places.lane(street, 24), FALL));
    const pip = giver ?? k.actor('pip', k.places.kerb(street, 62, 'right', 0.5));
    // Nobody has seen her yet, unless she has been asked for.
    pip.visible = giver !== null;
    /** Where the two of them are by then, for whoever comes in later. */
    const both = (hers: Spot, car: Spot) => {
      pip.visible = true;
      pip.place(hers.point, hers.ahead);
      k.hero.place(car);
    };
    yield* k.beat('firstLook', (k) => firstLook(k, street, pip), () => k.hero.place(k.places.on(street, 34)));
    yield* k.beat('firstFive', (k) => firstFive(k, street, pip, giver !== null), () => {
      if (!giver) both(k.places.kerb(street, 62, 'right', 0.5), k.places.on(street, 16));
    });
    yield* k.beat('streetOfHands', (k) => streetOfHands(k, street), () => both(k.places.kerb(street, 61, 'right', -0.6), k.places.on(street, 56)));
    const mid = k.places.on(street, street.length / 2);
    const roof = k.places.roof([mid.x, mid.z], { min: 16, max: 48, atLeast: 20, within: 190 }) ?? k.places.roofs[0];
    const ledge = k.places.edge(roof, mid.x, mid.z, 1.4);
    const cat = k.actor('cat', ledge);
    cat.play('sit');
    const home = k.places.kerb(street, 74, 'right', 0.3);
    yield* k.beat('theCat', (k) => theCat(k, street, pip, cat, ledge, home), () => both(home, k.places.on(street, 68)));
    yield* k.beat('thePassenger', (k) => thePassenger(k, street, pip, cat, home), () => {
      // Up there with him, where he got on.
      both(home, { ...roof, ahead: ledge.ahead });
      cat.visible = false;
      k.play.carry.take('cat', { roof: true });
    });
  },
  *after(k) {
    yield* k.call(
      'nana',
      'armsCall.myCar', 0.3,
      'armsCall.beige', 0.2,
      'armsCall.noRush', 0.4,
      'armsCall.toot',
    );
    // Whoever does not toot is on the way regardless.
    yield* k.teach({ button: 'slap', action: 'tap', text: 'Toot' }, () => k.slapPressed, 0, 7);
    k.host.horn();
    k.hero.feel('happy', 1.5);
    yield* k.wait(0.9);
    yield* k.say('armsCall.yes', { channel: 'radio' });
  },
};

/** Out of the sky, title first. */
function* fall(k: Stage, street: Stretch) {
  k.music('play');
  k.clearRoad(k.places.on(street, 60).point, 90, 60);
  k.hero.feel('surprised', 3);
  k.ui.fade(0, 0.5, '#ffffff');
  yield* k.wait(0.6);
  k.chat('advert.delivery');
  yield* k.wait(2.2);
  yield* k.title({ ...arms.title, kicker: undefined, seconds: 4 }, 'title.arms');
  k.music('play');
  k.marker(() => k.places.on(street, 34).point, { label: 'Deliveries' });
  k.piece('deliveryBay', k.places.on(street, 34));
  k.fork(k.teach({ button: 'hand', action: 'hold', text: 'Hold HAND to grab something' }, () => k.hero.swinging || k.hero.grounded, 0.2));
  const bay = k.places.stand(k.places.on(street, 34));
  yield* k.until(() => k.hero.grounded && k.hero.to(bay) < 22);
}

/** Nobody says it. Then somebody says it. */
function* firstLook(k: Stage, street: Stretch, pip: Actor) {
  yield* k.scene(function* (k) {
    const mark = k.places.on(street, 34);
    k.hero.place(mark);
    k.hero.feel('worried');
    const watching = k.crowd({ center: mark.point, count: 14, radius: 9.6, inner: 7.8, focus: k.hero.at, mood: 'watch' });
    // The three who see it first are in the front row.
    const first = (as: BystanderId, yaw: number) => {
      const p = beside(k.hero.at, k.hero.ahead, Math.cos(yaw) * 5.6, 0, Math.sin(yaw) * 5.6, v3());
      const a = k.actor('person', k.places.floor(p, sub(v3(), k.hero.at, p)), { as });
      a.face(k.hero.at);
      return a;
    };
    first('crowd1', -0.44);
    const hat = first('crowd3', -0.7);
    const hair = first('crowd2', -0.98);
    k.music('dialogue');
    k.camera.cut(around(k.hero.at, k.hero.ahead, { distance: 11, yaw: 168, yawTo: 150, pitch: 7, pitchTo: 5, fov: 40, seconds: 6 }));
    yield* k.wait(1.4);
    yield* k.say('arms.isThat');
    k.camera.cut(k.portrait({ yaw: -30, yawTo: -22, distance: 5 }));
    yield* k.say('arms.itsGot');
    k.hero.gesture('inspect', 1.8);
    yield* k.wait(0.6);
    // Nobody says it. Then somebody says it.
    k.camera.cut(k.closeUp(hat, -1, { distance: 3.7, distanceTo: 3.3, fov: 36 }));
    // Half round to her: he would rather not look at either.
    hat.face(lerpV(v3(), hair.head(v3()), k.hero.at, 0.4));
    yield* k.say('arms.dontSay');
    yield* k.wait(0.5);
    yield* k.say('arms.armsThen');
    yield* k.wait(0.4);
    k.camera.cut(around(k.hero.at, k.hero.ahead, { distance: 7.5, yaw: 0, pitch: 4, fov: 38, distanceTo: 7 }));
    k.hero.gesture('wave', 1.6);
    yield* k.wait(0.6);
    watching.mood = 'shy';
    k.cue('crowdGasp', mark.point);
    yield* k.wait(1.5);
    // One of them is nine years old and has been waiting for this all her life.
    pip.visible = true;
    const stand = k.places.kerb(street, 41, 'right', 0.2);
    pip.place(k.places.kerb(street, 46, 'right', 2).point, stand.ahead);
    k.camera.cut(k.overCar(pip, 1));
    yield* k.walk(pip, k.before(pip, 2.6), 2.4);
    pip.face(k.hero.at);
    k.camera.cut(k.closeUp(pip, 1));
    pip.play('highFive');
    yield* k.say('arms.highFive');
    k.camera.cut(k.portrait({ distance: 4.6 }));
    k.hero.gesture('inspect', 1.3);
    yield* k.wait(1.5);
    k.camera.cut(k.closeUp(pip, -1));
    yield* k.say('arms.holdIt');
    watching.disperse();
    // Back to the end of the street for a run at it.
    k.hero.feel('neutral');
    pip.place(k.places.kerb(street, 62, 'right', 0.5).point, k.places.kerb(street, 62, 'right').ahead);
    k.hero.place(k.places.on(street, 16));
  });
}

/** `given`: she has just had it. */
function* firstFive(k: Stage, street: Stretch, pip: Actor, given: boolean) {
  if (!given) {
    k.objective('High five Pip');
    k.marker(() => pip.head(v3()), { kind: 'person' });
    const patience = k.fork(
      (function* () {
        yield* k.wait(11);
        yield* k.say('arms.upHere');
      })(),
    );
    const hint = k.fork(k.teach({ button: 'slap', action: 'tap', text: 'SLAP as you pass' }, () => false, 0.6));
    yield* k.five(pip, { reach: 7 });
    patience.cancel();
    hint.cancel();
    k.prompt(null);
    k.noObjective();
  }
  // The first one is worth a good look, from more than one side.
  k.slow(0.12, 0.05);
  k.photograph();
  k.cue('giantFive', pip.palm(v3()), 0.7);
  k.burst('stars', pip.palm(v3()), 1.6);
  k.ui.flash('#fff6d8', 0.35);
  yield* k.wait(0.75);
  k.slow(1, 0.35);
  yield* k.scene(function* (k) {
    yield* theMoonNotices(k);
    k.hero.place(k.places.on(street, 56));
    pip.place(k.places.kerb(street, 61, 'right', -0.6).point, k.places.kerb(street, 61, 'right').ahead);
    k.music('dialogue');
    pip.play('jump');
    k.hero.feel('joy');
    yield* k.converse(pip, 'arms.best', 0.35, 'arms.castle');
    yield* k.answer('thumbsUp', 1.1);
    k.camera.cut(k.closeUp(pip, 1, { distance: 3, distanceTo: 5.5, pitch: -6, fov: 42 }));
    pip.play('cheer');
    yield* k.say('arms.everybody');
    k.hero.feel('neutral');
  });
}

/** Far above, something four and a half billion years old feels a small, warm tap. */
export function* theMoonNotices(k: Stage) {
  // Up past the roofs, to where the Moon hangs.
  k.camera.cut(k.moonView({ fov: 22, fovTo: 19.5, seconds: 1.6 }));
  yield* k.wait(0.45);
  k.cue('moonStir');
  const { moonEyes } = k.host.look;
  k.host.look.moonEyes = 0.45;
  yield* k.wait(0.5);
  k.host.look.moonEyes = moonEyes;
  yield* k.wait(0.65);
}

/** Both sides of the street, all at once. This is the game. */
function* streetOfHands(k: Stage, street: Stretch) {
  const half = street.length / 2;
  for (const side of ['left', 'right'] as const) {
    const c = k.places.kerb(street, half, side, 0.4);
    const end = k.places.kerb(street, half + 10, side, 0.4);
    k.crowd({
      center: c.point,
      count: 26,
      radius: half - 6,
      along: { x: end.point.x - c.point.x, y: end.point.y - c.point.y, z: end.point.z - c.point.z },
      focus: k.places.on(street, half).point,
      mood: 'handsUp',
    });
  }
  k.music('errand');
  const o = k.objective('Give the high street a high five', HANDS);
  let met = 0;
  k.on('highFive', () => {
    met++;
    o.add();
  });
  k.fork(k.teach({ button: 'slap', action: 'tap', text: 'SLAP as you pass a hand' }, () => met >= 2, 0.8));
  k.chat('arms.meNext', 1.2, 'arms.notTouching');
  yield* k.until(() => met >= 4, 40);
  k.chat('armsRadio.handbook');
  k.fork(k.teach({ button: 'slap', action: 'hold', text: 'Hold SLAP: arms out!' }, () => met >= 9 || k.slapDown, 0.3));
  yield* k.until(() => o.full);
  k.cue('crowdCheer', k.hero.at);
  k.burst('confetti', k.hero.at, 2);
  k.shout('HANDS SHAKEN: ALL', 'great');
  k.hero.feel('joy', 3);
  k.photograph();
  yield* k.talk(0.5, 'arms.touched', 0.2, 'armsRadio.quiteGood');
}

/** He went up for a meeting. */
function* theCat(k: Stage, street: Stretch, pip: Actor, cat: Actor, ledge: Spot, home: Spot) {
  yield* k.scene(function* (k) {
    pip.place(home.point, home.ahead);
    k.hero.place(k.places.on(street, 68));
    k.music('dialogue');
    k.camera.cut(k.closeUp(pip, 1));
    pip.play('point');
    yield* k.say('arms.cat');
    k.camera.cut(around(ledge.point, ledge.ahead, { distance: 13, distanceTo: 4.4, yaw: 24, yawTo: 10, pitch: -8, pitchTo: 2, lift: 0.4, seconds: 3.4, fov: 40 }));
    yield* k.wait(1.2);
    k.cue('meow', ledge.point);
    yield* k.say('arms.meeting');
    yield* k.wait(0.6);
    k.camera.cut(k.overCar(pip, -1));
    yield* k.say('arms.reach');
    yield* k.answer('flex', 1.3);
  });
  pip.play('idle');
  k.music('play');
  yield* k.part(function* (k) {
    k.objective('Fetch Mister Business from the roof');
    k.marker(() => cat.head(v3()), { label: 'Mister Business' });
    k.fork(
      (function* () {
        yield* k.teach({ button: 'hand', action: 'hold', text: 'Hold HAND to throw an arm and swing' }, () => k.hero.swinging, 0.5);
        yield* k.wait(0.5);
        yield* k.teach({ button: 'hand', action: 'release', text: 'Let go when HAND lights up' }, () => !k.hero.swinging, 0, 4);
        yield* k.teach(UP_TO_IT, () => k.hero.now.haul.on, 4, 12);
      })(),
    );
    const at = v3();
    yield* k.until(() => k.hero.to(cat.position(at)) < 5.5 && k.hero.grounded);
  });
  yield* k.scene(function* (k) {
    k.hero.place(k.before(cat, 4.2));
    k.music('dialogue');
    k.camera.cut(k.overCar(cat, 1, { fov: 44 }));
    yield* k.wait(0.9);
    k.camera.cut(k.closeUp(cat, 1, { distance: 2.4, distanceTo: 2 }));
    yield* k.wait(1.1);
    k.cue('meow', ledge.point);
    k.camera.cut(k.portrait({ distance: 5 }));
    k.hero.gesture('offer', 1.4);
    yield* k.wait(1);
    // He considers the hand. He takes the roof.
    cat.visible = false;
    k.play.carry.take('cat', { roof: true });
    k.cue('purr', k.hero.at);
    k.hero.feel('love', 3);
    yield* k.wait(1.8);
    k.photograph();
  });
}

/** He is a passenger, and passengers like an even ride. */
function* thePassenger(k: Stage, street: Stretch, pip: Actor, cat: Actor, home: Spot) {
  yield* k.part(function* (k) {
    k.music('errand');
    k.objective('Bring Mister Business back to Pip');
    k.marker(() => pip.head(v3()), { kind: 'person', label: 'Pip' });
    pip.play('wave');
    k.fork(
      (function* () {
        // Swing after swing, with nothing to do but say where to.
        yield* k.teach({ button: 'hand', action: 'hold', text: 'Keep HAND held: the arms take turns' }, () => k.hero.swinging, 1.5, 6);
        yield* k.until(() => k.hero.swinging);
        yield* k.wait(0.6);
        yield* k.teach({ button: 'stick', text: 'You go where the stick points' }, () => k.hero.grounded, 0, 5);
      })(),
    );
    const at = v3();
    yield* k.until(() => k.hero.to(pip.position(at)) < 9 && k.hero.grounded && k.hero.speed < 14);
  });
  yield* k.scene(
    function* (k) {
      k.hero.place(k.before(pip, 4.4));
      k.music('dialogue');
      k.hero.feel('happy');
      k.camera.cut(k.closeUp(pip, -1));
      pip.play('clap');
      yield* k.say('arms.likes');
      k.camera.cut(around(k.hero.at, k.hero.ahead, { distance: 5.4, yaw: 14, yawTo: -8, pitch: 6, lift: 0.7, fov: 36 }));
      k.cue('purr', k.hero.at);
      yield* k.wait(1.6);
      k.play.carry.free();
      cat.visible = true;
      cat.place(k.places.kerb(street, 75.6, 'right', 0.4).point, home.ahead);
      cat.play('sit');
      k.camera.cut(k.overCar(pip, 1, { back: 5, up: 2.6 }));
      pip.play('highFive');
      k.hero.gesture('thumbsUp', 1.4);
      yield* k.wait(1.6);
    },
    { release: 0 },
  );
}
