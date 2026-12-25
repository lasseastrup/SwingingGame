/**
 * 3. CAR WITH HAT? The Mayor is a tall man for as long as he is wearing it. Then the wind has it. A
 * chase after something with a mind of its own, and the best speech the town has ever been given.
 */
import { addScaled, copy, dist, v3 } from '../../sim/vec';
import type { HeroGesture } from '../../contracts/story';
import type { Vec3 } from '../../contracts/world';
import { around, beside, over, type AroundOptions, type Shot } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Piece } from '../pieces';
import type { Places, Spot, Stretch } from '../places';
import type { Stage } from '../stage';
import { above, block, facing, meet, ringRoad, titleShot, Track, upAt } from './kit';

/** The podium's top (m). */
const PODIUM = 1.15;
/** How long the speech is (gestures). */
const SENTENCES = 5;

function square(p: Places): Stretch {
  return p.stretch([-48, 172], 60, { minWidth: 12 });
}

export const hat: Mission = {
  id: 'hat',
  number: 3,
  title: { lead: 'CAR WITH', word: 'HAT?', line: 'title.hat', colour: 'sky', finePrint: 'Hat may contain further hat.' },
  giver: { who: 'mayor' },
  where: (p) => p.kerb(square(p), 30, 'right', 0.2),
  hour: 9.4,
  place: 'Outside the town hall',
  reward: { fans: 3000, bolts: 200 },
  front: { headline: 'MAYOR SPEAKS SENSE AT LAST', subhead: 'Promises more benches; has grown wheels' },
  scenes: ['hat', 'hatRadio'],
  furniture: ['podium', 'lectern', 'hat', 'smallHat'],
  beats: ['aTallMan', 'chase', 'theSpeech'],
  *play(k, giver) {
    const { a: mayor, at } = meet(k, hat, giver, 8);
    k.traffic(0.3);
    k.clearRoad(at.point, 40, 90);
    k.piece('podium', at);
    block(k, at.point, at.ahead, { x: 1.32, y: PODIUM / 2, z: 1.08 });
    const stand = above(at.point, PODIUM);
    const lectern = k.piece('lectern', { ...at, point: beside(at.point, at.ahead, 0.72, PODIUM, 0, v3()) });
    const bare = k.actor('mayor', { ...at, point: stand }, { variant: 'hatless' });
    bare.visible = false;
    k.cast('mayor', mayor);
    mayor.place(stand, at.ahead);
    const tall = k.piece('hat', null);
    tall.visible = false;
    const flight = new Flight(k, tall, at);
    yield* k.beat('aTallMan', (k) => aTallMan(k, at, stand, mayor, bare, flight));
    k.cast('mayor', bare);
    const windy = () => {
      mayor.visible = false;
      bare.visible = true;
    };
    yield* k.beat('chase', (k) => chase(k, flight), () => {
      windy();
      off(k, at, flight);
    });
    yield* k.beat('theSpeech', (k) => theSpeech(k, at, mayor, bare, lectern), () => {
      windy();
      // Back with it, and not quite there yet.
      k.hero.place(k.places.lane(square(k.places), 3));
      k.play.carry.take('hat', { roof: true });
    });
  },
};

/** The hat on the wind, along the ring road: just ahead of whoever is after it, until it is bored. */
class Flight {
  readonly at = v3();
  readonly velocity = v3();
  private readonly track: Track;
  private s = 0;
  private hero = 0;
  private speed = 0;
  private t = 0;
  private leg = 0;
  /** Blown away from here (it glides over to its track from there). */
  private readonly from = v3();
  private glide = 1;
  on = false;

  constructor(
    private readonly k: Stage,
    private readonly piece: Piece,
    near: Spot,
  ) {
    this.track = Track.of(ringRoad(k.places, [near.x, near.z]));
    this.s = this.track.find(near.x, near.z);
    k.each((gdt) => this.update(gdt));
  }

  /** Off it goes, from `p`, to `ahead` metres in front of the car. */
  gust(p: Vec3, ahead: number): void {
    const [x, z] = this.k.places.chart(this.k.hero.at);
    this.hero = this.track.find(x, z);
    this.s = this.hero + ahead;
    this.speed = 16;
    this.leg = 0;
    copy(this.from, p);
    copy(this.at, p);
    this.glide = 0;
    this.on = true;
    this.piece.visible = true;
  }

  hide(): void {
    this.on = false;
    this.piece.visible = false;
  }

  private update(gdt: number): void {
    if (!this.on || gdt <= 0) return;
    const { k } = this;
    this.t += gdt;
    this.leg += gdt;
    const [x, z] = k.places.chart(k.hero.at);
    this.hero = this.track.find(x, z, this.hero);
    const gap = this.s - this.hero;
    // It keeps its distance, less and less of it: by and by anybody will catch it.
    const want = Math.max(-4, 24 - 0.62 * this.leg);
    const pace = Math.min(25, Math.max(2.5, k.hero.speed * 0.72 + (want - gap) * 0.9));
    this.speed += (pace - this.speed) * Math.min(1, gdt * 2.2);
    this.s += this.speed * gdt;
    const height = 11 + 4.5 * Math.sin(this.t * 0.62) + 1.6 * Math.sin(this.t * 1.9);
    const side = 3.4 * Math.sin(this.t * 0.83 + 1) + 1.2 * Math.sin(this.t * 2.3);
    const to = this.track.spot(k.places, this.s, height, side);
    this.glide = Math.min(1, this.glide + gdt / 1.5);
    const g = this.glide * this.glide * (3 - 2 * this.glide);
    const px = this.at.x;
    const py = this.at.y;
    const pz = this.at.z;
    this.at.x = this.from.x + (to.point.x - this.from.x) * g;
    this.at.y = this.from.y + (to.point.y - this.from.y) * g;
    this.at.z = this.from.z + (to.point.z - this.from.z) * g;
    this.velocity.x = (this.at.x - px) / gdt;
    this.velocity.y = (this.at.y - py) / gdt;
    this.velocity.z = (this.at.z - pz) / gdt;
    this.piece.place(this.at, to.ahead);
    this.piece.turn(0.35 * Math.sin(this.t * 2.6), this.t * 3.1, 0.4 * Math.sin(this.t * 1.7));
  }
}

/** From the wings, where one sees past the lectern: him, and whatever he has on his head. */
function wings(at: Spot): (who: ReturnType<Stage['actor']>, side: number, o: Partial<AroundOptions>) => Shot {
  return (who, side, o) => around(() => who.head(v3()), at.ahead, { distance: 4, yaw: 66 * side, yawTo: 58 * side, pitch: 0, fov: 36, seconds: 5, ...o });
}

function* aTallMan(k: Stage, at: Spot, stand: Vec3, mayor: ReturnType<Stage['actor']>, bare: ReturnType<Stage['actor']>, flight: Flight): Flow {
  const fromTheWings = wings(at);
  yield* k.scene(
    function* (k) {
      k.music('dialogue');
      const front = facing(k, at, 9);
      k.hero.place({ ...facing(k, at, 9, 7), ahead: front.ahead });
      const people = k.crowd({ center: front.point, count: 34, radius: 8.5, inner: 2, focus: stand, mood: 'watch' });
      // All there is to be seen of him from the front is the hat, and the hat is magnificent.
      k.camera.cut(around(() => stand, at.ahead, { distance: 9.5, distanceTo: 6.4, yaw: 7, yawTo: 2, pitch: -9, pitchTo: -7, lift: 1.25, fov: 36, seconds: 4.5, exact: true }));
      yield* k.wait(0.9);
      mayor.play('talk');
      yield* k.say('hat.tall');
      yield* k.wait(0.35);
      // From the side there is the rest of him.
      k.camera.cut(fromTheWings(mayor, 1, { distance: 5.2, distanceTo: 4.6, lift: 0.3 }));
      mayor.play('bow');
      yield* k.wait(1.4);
      people.mood = 'cheer';
      k.cue('crowdClap', front.point, 0.5);
      yield* k.wait(0.7);
      // The wind has been waiting for this.
      k.cue('gust', stand);
      k.look({ wind: 1 });
      k.burst('leaves', stand, 1.6, beside(v3(), at.ahead, 0, 0, 1, v3()));
      mayor.visible = false;
      bare.visible = true;
      bare.play('panic', 1);
      flight.gust(above(stand, 1.6), 30);
      people.mood = 'panic';
      k.camera.cut(around(() => flight.at, at.ahead, { distance: 12, yaw: -30, pitch: -14, fov: 46, seconds: 3 }));
      k.cue('crowdGasp', front.point);
      yield* k.wait(1.5);
      people.mood = 'shy';
      k.camera.cut(fromTheWings(bare, 1, { distance: 5.2, distanceTo: 4.6, lift: 0.3 }));
      bare.play('idle');
      yield* k.wait(0.9);
      bare.play('shrug');
      yield* k.say('hat.aMan');
      yield* k.wait(0.5);
      k.camera.cut(fromTheWings(bare, -1, { distance: 2.5, distanceTo: 2.1 }));
      bare.play('panic');
      yield* k.say('hat.building');
      k.camera.cut(k.overThem(bare, 1, { back: 2.6, side: 1.2 }));
      bare.play('point');
      yield* k.say('hat.afterIt');
      k.hero.gesture('salute', 1.3);
      yield* k.wait(1.2);
      yield* titleShot(k, hat);
      off(k, at, flight);
    },
    { release: 0.6 },
  );
}

/** Off it goes, and the car is turned the right way to go after it. */
function off(k: Stage, at: Spot, flight: Flight): void {
  const { x, z } = facing(k, at, 9, 7);
  k.hero.place(k.places.facing(k.places.spot(x, z), ...along(k, x, z)));
  flight.gust(above(k.hero.at, 9), 26);
}

/** A point down the ring road from (x, z): the way the hat went. */
function along(k: Stage, x: number, z: number): [number, number] {
  const t = Track.of(ringRoad(k.places, [x, z]));
  const p = t.at(t.find(x, z) + 24);
  return [p.x, p.z];
}

function* chase(k: Stage, flight: Flight): Flow {
  k.music('chase');
  k.look({ wind: 0.9 });
  const o = k.objective('Catch the hat', 3);
  // (HAND does not go straight to it: it is a chase.)
  k.marker(() => flight.at, { label: 'Hat', hidden: () => !flight.on, aside: true });
  k.hint({ button: 'slap', action: 'tap', text: 'SLAP to grab it' }, () => flight.on && dist(k.hero.at, flight.at) < 13);
  k.chat(5, 'hatRadio.corner', 9, 'hatRadio.firstHat');
  for (let n = 1; n <= 3; n++) {
    yield* grab(k, flight);
    o.add();
    k.slow(0.22, 0.04);
    k.cue('boing', k.hero.at);
    k.shout(n < 3 ? 'GOT IT' : 'CAR WITH HAT', n < 3 ? 'good' : 'great');
    k.play.carry.take('hat', { roof: true });
    if (n === 3) {
      k.photograph();
      k.burst('stars', k.hero.at, 1.4);
      yield* k.wait(0.6);
      k.slow(1, 0.4);
      break;
    }
    yield* k.wait(0.55);
    k.slow(1, 0.3);
    yield* k.wait(0.7);
    // It was a nice hat to have had.
    k.cue('gust', k.hero.at);
    k.burst('leaves', k.hero.at, 1.4);
    k.play.carry.free();
    k.hero.feel('surprised', 1.4);
    flight.gust(above(k.hero.at, 1.4), 34);
    k.shout('HASN’T GOT IT', 'bad');
    k.chat(n === 1 ? 'hatRadio.gotIt' : 'hatRadio.disagrees');
    if (n === 1) k.fork(aside(k));
  }
  flight.hide();
  k.noObjective();
  yield* k.say('hatRadio.suits');
}

/** Somebody else is looking up, at something else. */
function* aside(k: Stage): Flow {
  yield* k.wait(7);
  yield* k.say('hatRadio.justHat', { patience: 8 });
}

function* grab(k: Stage, flight: Flight): Flow {
  yield* k.part(function* (k) {
    let got = false;
    yield* k.wait(1.2);
    k.thing({
      kind: 'prop',
      reach: 7.5,
      grab: true,
      at(out) {
        if (!flight.on) return false;
        copy(out, flight.at);
        return true;
      },
      slapped: () => void (got = true),
    });
    yield* k.until(() => got);
  });
  flight.hide();
}

/** Nobody asked for the Mayor. They asked for the hat. */
function* theSpeech(k: Stage, at: Spot, mayor: ReturnType<Stage['actor']>, bare: ReturnType<Stage['actor']>, lectern: Piece): Flow {
  const stand = above(at.point, PODIUM);
  // A car needs the whole platform, and is no judge of microphones: they come down to meet it.
  const low = k.places.floor(beside(at.point, at.ahead, 2.5, 0, 0, v3()), at.ahead);
  lectern.place(low.point, low.ahead);
  const side = k.places.floor(beside(at.point, at.ahead, 0.4, 0, 3.4, v3()), at.ahead);
  bare.place(side.point, side.ahead);
  bare.play('think');
  const front = facing(k, at, 9);
  const people = k.crowd({ center: front.point, count: 40, radius: 9, inner: 2, focus: stand, mood: 'watch' });
  yield* k.part(function* (k) {
    k.music('errand');
    k.objective('Take the Mayor his hat');
    yield* k.reach(at.point, 13, 'Town hall');
  });
  const presses = { n: 0 };
  yield* k.scene(function* (k) {
    k.hero.place(at, PODIUM);
    k.music('dialogue');
    const face = () => k.hero.at;
    k.camera.cut(around(face, at.ahead, { distance: 14, distanceTo: 10, yaw: 20, yawTo: 8, pitch: 2, lift: 1, fov: 40, seconds: 5 }));
    const inFront = (right: number) => beside(front.point, front.ahead, -2, 1.5, right, v3());
    people.mood = 'film';
    yield* k.say('hat.itsMayor', { at: inFront(-3) });
    yield* k.say('hat.looksWell', { at: inFront(2) });
    k.camera.cut(around(() => bare.head(v3()), at.ahead, { distance: 3.4, distanceTo: 3, yaw: -20, yawTo: -14, pitch: 1, fov: 36, seconds: 4 }));
    bare.play('shrug');
    yield* k.wait(1);
    k.camera.cut(around(face, at.ahead, { distance: 8, distanceTo: 6.6, yaw: -12, yawTo: 0, pitch: 4, lift: 0.9, fov: 38, seconds: 4 }));
    k.hero.feel('worried');
    yield* k.say('hat.speech', { at: inFront(4) });
    yield* k.wait(0.3);
  }, { release: 0 });
  yield* k.scene(
    function* (k) {
      k.hero.place(at, PODIUM);
      yield* gestures(k, at, front, people, presses);
    },
    { bars: false, release: 0 },
  );
  yield* k.scene(function* (k) {
    k.hero.place(at, PODIUM);
    people.mood = 'cheer';
    k.camera.cut(k.overCar(bare, 1, { back: 5, up: 3 }));
    yield* k.wait(0.8);
    k.camera.cut(k.closeUp(bare, 1, { distance: 2.8 }));
    bare.play('talk');
    yield* k.say('hat.mySpeech');
    k.hero.gesture('shrug', 1.2);
    yield* k.wait(0.7);
    bare.play('idle');
    yield* k.say('hat.better');
    yield* k.wait(0.3);
    // The hat goes back where it belongs. Under it there was another one.
    k.play.carry.free();
    bare.visible = false;
    mayor.visible = true;
    mayor.place(side.point, side.ahead);
    k.cast('mayor', mayor);
    const small = k.piece('smallHat', null);
    k.each(() => small.place(addScaled(v3(), k.hero.at, upAt(k.hero.at), 0.78), k.hero.ahead));
    k.cue('boing', k.hero.at, 0.6);
    k.camera.cut(around(() => k.hero.at, at.ahead, { distance: 6.4, distanceTo: 5.4, yaw: -26, yawTo: -14, pitch: 6, lift: 0.7, fov: 36, seconds: 5 }));
    k.hero.look(above(k.hero.at, 3));
    k.hero.feel('surprised', 1.5);
    yield* k.wait(1.3);
    k.hero.look(null);
    k.camera.cut(around(() => mayor.head(v3()), at.ahead, { distance: 4.2, distanceTo: 3.5, yaw: 16, yawTo: 10, pitch: -4, fov: 38, seconds: 4 }));
    mayor.play('talk');
    yield* k.say('hat.spare');
    k.camera.cut(around(() => k.hero.at, at.ahead, { distance: 9, distanceTo: 12, yaw: 10, yawTo: 24, pitch: 5, lift: 1, fov: 40, seconds: 4 }));
    mayor.play('bow');
    k.hero.gesture('bow', 1.6);
    k.cue('crowdCheer', front.point);
    k.burst('confetti', stand, 2.4);
    yield* k.wait(1.9);
  });
}

/** What the car has to say. Every press is a sentence. */
function* gestures(k: Stage, at: Spot, front: Spot, people: { mood: string }, presses: { n: number }): Flow {
  const said: Record<'hand' | 'slap', HeroGesture[]> = {
    hand: ['point', 'flex', 'heart', 'salute', 'jazz'],
    slap: ['thumbsUp', 'clap', 'think', 'wave', 'dance'],
  };
  const lines: Record<number, string> = { 1: 'hat.right', 3: 'hat.taxes', 5: 'hat.nothing' };
  const inFront = (right: number) => beside(front.point, front.ahead, -2, 1.5, right, v3());
  const o = k.objective('Say something', SENTENCES);
  o.meter(0.15, 'Approval');
  k.prompt({ button: 'both', action: 'tap', text: 'Say something. Anything.' });
  const speaker = (n: number) => around(() => k.hero.at, at.ahead, { distance: 8.4 - 0.35 * n, distanceTo: 7.6 - 0.35 * n, yaw: n % 2 ? -13 : 13, yawTo: n % 2 ? -7 : 7, pitch: 1 - n, lift: 0.75, fov: 39, seconds: 5 });
  const audience = over(() => k.hero.at, () => above(front.point, 1.2), { side: 3.1, back: 4.6, up: 2.6, fov: 50, creep: 0.08 });
  k.camera.cut(speaker(0));
  while (presses.n < SENTENCES) {
    yield* k.until(() => k.handPressed || k.slapPressed);
    const g = said[k.handPressed ? 'hand' : 'slap'][presses.n];
    presses.n++;
    k.prompt(null);
    k.hero.feel(presses.n < 3 ? 'neutral' : 'smug');
    k.hero.gesture(g, 1.25);
    yield* k.wait(0.75);
    o.add();
    o.meter(0.15 + (0.85 * presses.n) / SENTENCES, 'Approval', 'good');
    people.mood = presses.n < 2 ? 'watch' : presses.n < 4 ? 'cheer' : 'dance';
    k.cue(presses.n < 3 ? 'crowdClap' : 'crowdCheer', front.point, 0.3 + 0.14 * presses.n);
    if (presses.n >= 3) k.burst('confetti', above(front.point, 4), 0.5 * presses.n);
    if (presses.n === 4) k.photograph();
    const line = lines[presses.n];
    yield* k.wait(0.35);
    // They have never heard it put like that.
    k.camera.cut(audience);
    if (line) yield* k.say(line, { at: inFront(presses.n * 1.6 - 5) });
    else yield* k.wait(1);
    if (presses.n < SENTENCES) k.camera.cut(speaker(presses.n));
    if (presses.n < SENTENCES) k.prompt({ button: 'both', action: 'tap', text: ['', 'Go on.', 'They like it.', 'Bigger.', 'Finish strong.'][presses.n] });
  }
  k.prompt(null);
  k.cue('crowdCheer', front.point);
  yield* k.wait(0.7);
}
