/**
 * The credits are a road with names on it. The names are as big as the car and fastened to nothing;
 * whoever they belong to stands beside them with a hand up. After the last one comes the Moon, and
 * after the Moon comes the morning, which has had an idea.
 */
import type { CastId } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import { newGroundSample } from '../contracts/world';
import { addScaled, copy, cross, dist, dot, len, normalize, projectOnPlane, scale, sub, v3 } from '../sim/vec';
import { around, beside, smooth } from './camera';
import type { Flow } from './flow';
import { above, hourAt, upAt } from './missions/kit';
import { homeOf, onTheWay, type Home } from './missions/nana';
import type { Piece } from './pieces';
import type { Spot } from './places';
import type { Stage } from './stage';

/** From Nana's gate to the first name, and from one to the next (m). */
const FIRST = 46;
const APART = 58;
/** From one letter to the next (m), and how tall they are. */
const LETTER = 2.2;

interface Credit {
  word: string;
  /** What for, along the bottom of the screen. */
  small: (count: (what: string) => number) => string;
  who?: CastId;
}

/** "1 bin", "12 bins", and something to say when there were none. */
const some = (n: number, one: string, many: string, none: string): string => (n <= 0 ? none : `${Math.round(n).toLocaleString('en')} ${n === 1 ? one : many}`);

const CREDITS: readonly Credit[] = [
  { word: 'CAR', small: () => 'As itself' },
  { word: 'PIP', who: 'pip', small: (n) => `As Pip. Hands shaken during filming: ${some(n('fives'), 'hand', 'hands', 'all of them')}.` },
  { word: 'OLIVE', who: 'olive', small: () => 'Catering. All pizzas were eaten by professionals.' },
  { word: 'MAYOR', who: 'mayor', small: () => 'The hat appears courtesy of the smaller hat.' },
  { word: 'LEGS', who: 'legs', small: () => 'Legs by Legs. Legs’ other films: Legs, Legs 2.' },
  { word: 'NORM', who: 'norm', small: (n) => `Man With Wheels. Dents recorded: ${some(n('bails'), 'dent', 'dents', 'none, suspiciously')}.` },
  { word: 'BO', who: 'bo', small: () => 'Cow wrangler. No cow was lifted that did not ask.' },
  { word: 'BINS', small: (n) => `${some(n('prop.bin'), 'bin was', 'bins were', 'No bins were')} knocked over in the making of this advert.` },
  { word: 'GARY', small: () => 'All the words. He would like it known that he did them in one take.' },
  { word: 'NANA', who: 'nana', small: () => 'Sleeves' },
  { word: 'MOON', small: () => 'Original arms' },
  { word: 'YOU', small: () => 'Hands' },
];
/** Every letter they are written in, for whoever has to make them. */
export const LETTERS = CREDITS.map((c) => c.word).join('');

export function* credits(k: Stage): Flow {
  const home = homeOf(k.places);
  yield* k.part((k) => names(k, home));
  yield* k.part((k) => theMoonWaves(k, home));
  yield* k.part((k) => stinger(k));
}

/** How far along the road the `i`th name stands. */
const at = (i: number): number => FIRST + i * APART;

function* names(k: Stage, home: Home): Flow {
  const { hero } = k;
  const { places } = k;
  const end = at(CREDITS.length - 1) + 52;
  hero.place(onTheWay(places, home, 12, Math.min(3, home.width * 0.22)));
  hero.feel('happy');
  k.camera.reset();
  k.ui.fade(0, 0.8);
  k.music('credits');
  for (let d = 0; d < end; d += 130) k.clearRoad(onTheWay(places, home, d).point, 90, 300);
  // Over the end of the road, low and enormous, until one gets there.
  const far = onTheWay(places, home, end + 40);
  const moon = addScaled(v3(), scale(v3(), far.ahead, Math.cos(0.3)), upAt(far.point), Math.sin(0.3));
  k.look({ moonToward: moon, moonSize: 3.2, moonFace: 1, moonEyes: 1, moonArms: true });
  const look = k.host.look;
  k.own(() => k.ui.finePrint(null));
  const words = CREDITS.map((c, i) => new Word(k, c.word, onTheWay(places, home, at(i))));
  CREDITS.forEach((c, i) => {
    if (c.who) {
      // They wait on the pavement just past their name, where whoever burst through it looks up.
      const s = onTheWay(places, home, at(i) + 11, home.width / 2 + (c.who === 'legs' ? 4 : -0.6));
      const back = scale(v3(), s.ahead, -1);
      const a = k.actor(c.who, { ...s, ahead: back });
      k.fork(k.five(a, { reach: 8 }));
    }
    const other = onTheWay(places, home, at(i) + 6, -(home.width / 2 + 1.6));
    k.crowd({ center: other.point, count: 7, radius: 3.6, inner: 0.3, focus: onTheWay(places, home, at(i) + 4).point, mood: i % 3 ? 'cheer' : 'dance' });
  });
  let next = 0;
  let shown = -1;
  const count = (what: string) => k.host.stat(what);
  // Through the name, not up to it.
  k.marker(() => above(onTheWay(places, home, Math.min(end, at(next) + 5)).point, 1.6), { hidden: () => next >= CREDITS.length, aside: true });
  const passed = (d: number): boolean => {
    const s = onTheWay(places, home, d);
    return dot(sub(v3(), hero.at, s.point), s.ahead) > 0 && hero.to(s.point) < APART;
  };
  k.each(() => {
    while (next < CREDITS.length && passed(at(next))) next++;
    // The evening ends with the road.
    look.hour = hourAt({ ...far, x: places.chart(hero.at)[0] }, 17.9 + (1.7 * next) / CREDITS.length);
    const i = Math.min(CREDITS.length - 1, next);
    if (i === shown || hero.to(words[i].spot.point) > 48) return;
    shown = i;
    k.ui.finePrint(CREDITS[i].small(count));
  });
  // Whoever goes for a swing instead has seen them all as well, after a while.
  yield* k.until(() => next >= CREDITS.length, 170);
  yield* k.until(() => hero.to(far.point) < 60 || !hero.grounded, 3);
  yield* k.wait(1);
}

/** A name on the road. */
class Word {
  private readonly letters: { piece: Piece; at: Vec3; v: Vec3; spin: Vec3; turn: Vec3; loose: boolean; rests: boolean }[] = [];
  private readonly d = v3();
  private readonly up = v3();
  private readonly ground = newGroundSample();
  private burst = false;

  constructor(
    private readonly k: Stage,
    word: string,
    readonly spot: Spot,
  ) {
    const back = scale(v3(), spot.ahead, -1);
    [...word].forEach((text, i) => {
      const p = beside(spot.point, spot.ahead, 0, 0, (i - (word.length - 1) / 2) * LETTER, v3());
      const s = k.places.floor(p, back);
      const piece = k.piece('letters', s, { text, seed: i });
      this.letters.push({ piece, at: copy(v3(), s.point), v: v3(), spin: v3(), turn: v3(), loose: false, rests: false });
    });
    k.each((gdt) => this.update(gdt));
  }

  private update(gdt: number): void {
    const { hero, host } = this.k;
    if (gdt <= 0) return;
    if (hero.to(this.spot.point) > 160) return;
    const back = scale(this.d, this.spot.ahead, -1);
    for (let i = 0; i < this.letters.length; i++) {
      const l = this.letters[i];
      if (!l.loose) {
        const near = dist(l.at, hero.at);
        if (near < 2.7 && hero.speed > 2) this.knock(i);
        continue;
      }
      if (l.rests) continue;
      normalize(this.up, l.at);
      addScaled(l.v, l.v, this.up, -20 * host.sim.current.gravityScale * gdt);
      addScaled(l.at, l.at, l.v, gdt);
      const floor = host.query.groundAt(l.at, this.ground).radius;
      const r = len(l.at);
      if (r < floor) {
        scale(l.at, l.at, floor / r);
        const down = dot(l.v, this.up);
        addScaled(l.v, l.v, this.up, -down * (down < -3 ? 1.38 : 1));
        scale(l.v, l.v, 0.72);
        scale(l.spin, l.spin, 0.6);
        if (len(l.v) < 0.8) l.rests = true;
      }
      addScaled(l.turn, l.turn, l.spin, gdt);
      l.piece.place(l.at, back);
      l.piece.turn(l.turn.x, l.turn.y, l.turn.z);
    }
  }

  /** The one that was hit goes the way of the car, the ones beside it go their own. */
  private knock(hit: number): void {
    const { k } = this;
    const { velocity } = k.hero.now;
    const fast = Math.min(26, k.hero.speed);
    this.letters.forEach((l, i) => {
      if (l.loose || Math.abs(i - hit) > 1 + fast / 9) return;
      const share = 1 / (1 + 0.55 * Math.abs(i - hit));
      l.loose = true;
      normalize(this.up, l.at);
      scale(l.v, velocity, 1.12 * share);
      addScaled(l.v, l.v, this.up, (3.5 + fast * 0.28) * share + 0.8 * ((i * 7) % 3));
      const side = sub(v3(), l.at, k.hero.at);
      projectOnPlane(side, side, this.up);
      normalize(side, side);
      addScaled(l.v, l.v, side, 2.5 + 0.18 * fast);
      l.spin.x = -(3 + fast * 0.3) * share;
      l.spin.y = ((i * 5) % 7) - 3;
      l.spin.z = (i % 2 ? 1 : -1) * (1 + ((i * 3) % 4));
    });
    const p = this.letters[hit].at;
    k.cue('boing', p, 0.8);
    k.burst('confetti', above(p, 1.2), 1.2);
    k.host.sim.punch(2, 0.2);
    if (this.burst) return;
    this.burst = true;
    k.cue('crowdCheer', p, 0.6);
    k.hero.feel('joy', 1.2);
  }
}

/** One of them has the arms and one has the sleeves. */
function* theMoonWaves(k: Stage, home: Home): Flow {
  yield* k.scene(
    function* (k) {
      const { hero } = k;
      const s = onTheWay(k.places, home, at(CREDITS.length - 1) + 92, 0);
      const up = upAt(s.point);
      const moon = addScaled(v3(), scale(v3(), s.ahead, Math.cos(0.32)), up, Math.sin(0.32));
      k.look({ hour: hourAt(s, 19.8), moonToward: moon, moonSize: 4, moonFace: 1, moonEyes: 1, moonArms: true });
      k.ui.finePrint(null);
      hero.place(s);
      hero.feel('love');
      hero.look(addScaled(v3(), hero.at, moon, 900));
      k.camera.cut((t, out) => {
        const f = smooth(t / 9);
        beside(s.point, s.ahead, -7.5 - 4 * f, 1.5 + 1.1 * f, 1.6 - 0.8 * f, out.position);
        addScaled(out.target, out.position, addScaled(v3(), s.ahead, up, 0.17), 60);
        copy(out.up, up);
        out.fov = 46;
      });
      yield* k.wait(1.6);
      hero.gesture('wave', 2.6);
      k.cue('moonBlink', moon);
      yield* k.wait(3);
      k.photograph();
      yield* k.wait(0.6);
      yield* k.title({ lead: '', word: 'THE END.', colour: 'night', finePrint: 'Batteries not included. Arms included.', seconds: 3.6 });
      yield* k.fade(1, 1.3, '#000000');
    },
    { release: 0 },
  );
}

/** After the credits, for those who are still there. */
function* stinger(k: Stage): Flow {
  yield* k.scene(
    function* (k) {
      k.ui.fade(1, 0, '#000000');
      k.music('advert');
      const s = k.places.meadow([1, 0.1], 60);
      const dawn = hourAt(s, 5.3);
      k.look({ hour: dawn, moonSize: 0.2, moonArms: false, wind: 0.1, snap: true });
      const look = k.host.look;
      k.hero.place(k.places.facing(s, 0, 0));
      const up = upAt(s.point);
      const eye = above(s.point, 30);
      const sun = v3();
      const level = v3();
      const side = v3();
      let t = 0;
      k.each((_gdt, dt) => {
        t += dt;
        look.hour = dawn + 1.35 * smooth(t / 9);
        look.snap = true;
        k.host.sunward(sun);
      });
      k.camera.cut((_t, out) => {
        projectOnPlane(level, sun, up);
        normalize(level, level);
        copy(out.position, eye);
        addScaled(out.target, eye, addScaled(v3(), level, up, 0.035), 100);
        copy(out.up, up);
        out.fov = 20;
      });
      yield* k.wait(0.4);
      yield* k.fade(0, 2, '#000000');
      yield* k.wait(1.6);
      yield* k.say('stinger.theSun', { gap: 0.9 });
      // It has seen what a pair of arms did for the Moon.
      const glasses = k.piece('sunglasses', null);
      let on = 0;
      k.each((_gdt, dt) => {
        on = Math.min(1, on + dt / 0.45);
        const fall = (1 - on) ** 2 * 0.16 - 0.012 * Math.sin(on * Math.PI);
        cross(side, sun, up);
        normalize(side, side);
        const p = addScaled(v3(), eye, sun, 900);
        addScaled(p, p, up, 900 * fall);
        glasses.place(p, scale(v3(), sun, -1), cross(v3(), side, sun));
      });
      yield* k.until(() => on >= 1);
      k.cue('equip');
      k.ui.flash('#fff2c4', 0.3);
      yield* k.wait(1);
      yield* k.title({ lead: 'SUN WITH', word: 'SUNGLASSES?', colour: 'mustard', seconds: 4.2, finePrint: 'We are not doing this again.' }, 'stinger.comeOn', 2);
      k.ui.fade(1, 0, '#000000');
      yield* k.wait(0.9);
    },
    { release: 0 },
  );
  k.camera.cut(around(k.hero.at, k.hero.ahead, { distance: 9, yaw: 30, pitch: 8 }));
  k.camera.release(0);
  k.ui.fade(0, 0.8, '#000000');
}
