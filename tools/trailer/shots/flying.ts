/** B. What one does with arms: the city at every hour of the day, at the end of a line. */
import type { Point2 } from '../../../src/contracts/city';
import { above, addScaled, along, beside, copy, cross, empty, fly, frames, hand, hang, heard, hold, hook, Late, len, letGo, lerpV, light, normalize, pan, projectOnPlane, rotateAround, scale, smooth, sub, swing, upAt, v3, type Flow, type Spot, type Stage } from '../kit';
import { forever, type FilmShot } from './shot';

/** Up the high street, from the ring road past the Needle to the other end. */
const HIGH: Point2[] = [[-52, 171], [-26, 85], [0, 0], [28, -92], [53, -177]];

/** Down the high street from the foot of the Needle. */
const DOWN: Point2[] = [[-20, -30], [0, 0], [-26, 85], [-52, 171]];

/** On the street across, `x` metres east of the middle of town: `along` it to the west, so high above it. */
function west(k: Stage, x: number, height = 0): Spot {
  return k.places.spot(x, x * 0.31, -0.955, -0.296, height);
}

/** Those who are about, on both pavements, looking up: `from` and `to` in metres along from `s`. */
function lookers(k: Stage, s: Spot, places: readonly (readonly [along: number, side: 1 | -1, count: number])[]): void {
  for (const [along, side, count] of places) {
    const p = k.places.floor(beside(s.point, s.ahead, along, 0, side * 6.4, v3()), s.ahead);
    k.crowd({ center: p.point, count, radius: 2.2, inner: 0, focus: k.hero.at, mood: along % 2 ? 'handsUp' : 'cheer' });
  }
}

/**
 * What is behind the title when the hand takes it away: down off the end of a line, along over the
 * roofs of the taxis, and up into the evening sun. `until` counts the frames of the film.
 */
export function* FIRST_FLIGHT(k: Stage, until: (f: number) => Flow, seen: number): Flow {
  const low = west(k, 34);
  light(k, low, 17.55);
  const L = 26;
  const free = k.hero.hold();
  k.own(free);
  const top = above(low.point, L + 3.6);
  const start = addScaled(v3(), addScaled(v3(), top, upAt(low.point), -L * Math.cos(1.17)), low.ahead, -L * Math.sin(1.17));
  let waits = true;
  k.each(() => {
    if (waits) k.host.sim.teleport({ ...start }, low.ahead);
  });
  k.clearRoad(low.point, 60, 60);
  lookers(k, low, [[-9, 1, 6], [-2, -1, 7], [7, 1, 7], [16, -1, 6], [25, 1, 6], [34, -1, 6]]);
  k.hero.feel('joy', 9);
  yield* until(seen - 27);
  waits = false;
  swing(k, 'right', { low: above(low.point, 3.6), way: low.ahead, length: L, angle: 67, speed: 3 });
  k.camera.handheld = 0.006;
  k.camera.cut(along(k, { ahead: -6.8, up: 1.9, right: 2.1, to: { ahead: -5.4, up: 0.2, right: -1.5 }, seconds: 2.6, fov: 74, fovTo: 80, roll: 5, look: 4 }));
  // Hand over hand.
  yield* until(seen + 39);
  letGo(k, 'right');
  yield* frames(4);
  const next = above(beside(k.hero.at, low.ahead, 15, 0, -7, v3()), 19);
  k.own(hold(k, 'left', hook(k, next), next));
}

/** From the lens to the middle of a car whose nose is on the glass in front of it (m). */
const GLASS = 2.62;
/** Its face is lower than its middle: so much higher it flies (m). */
const LOW = 0.32;

export const FLYING: Record<string, FilmShot> = {
  /** From the middle of the road. Here comes a car. And here comes a car. */
  over: {
    lead: 40,
    frames: 62,
    *play(k) {
      heard(k, 40, [[27, 'gust', 1], [35, 'crowdCheer', 0.7]]);
      const here = west(k, 30);
      light(k, here, 17);
      empty(k, beside(here.point, here.ahead, -26, 0, 0, v3()), 44, { people: true });
      lookers(k, here, [[-17, 1, 7], [-12, -1, 7], [-6, 1, 5], [9, -1, 6], [18, 1, 6]]);
      const free = k.hero.hold();
      k.own(free);
      // The one that is as it should be keeps to the right, and to the speed limit.
      const dull = k.hire('dnv', west(k, 60));
      const lane = [54, 20, -10].map((x) => west(k, x)).map((s) => k.places.chart(beside(s.point, s.ahead, 0, 0, 1.75, v3())));
      dull?.drive(lane, 11);
      k.hero.feel('joy', 9);
      yield* frames(26);
      const side = beside(here.point, here.ahead, 2, 0, -1.5, v3());
      swing(k, 'left', { low: above(side, 3.3), way: here.ahead, length: 24, angle: 68, speed: 1.5 });
      k.camera.handheld = 0.004;
      // Both of them to begin with, one above the other; then the one that is worth turning round for.
      const eye = beside(here.point, here.ahead, 0, 0.55, 0.3, v3());
      const whole = pan(k, eye, { fov: 46, fovTo: 72, seconds: 1.4, late: 24, lead: 0.03 });
      k.camera.cut((t, out) => {
        whole(t, out);
        const both = 1 - smooth((t - 0.45) / 0.55);
        addScaled(out.target, out.target, out.up, -0.21 * both * len(sub(v3(), out.target, eye)));
      });
      yield* forever();
    },
  },
  /** Off the Needle, and down. */
  dive: {
    lead: 34,
    frames: 62,
    *play(k) {
      light(k, { x: 0 }, 11.2);
      fly(k, { route: DOWN, height: (i) => (i ? 18 : 30), up: 172, speed: 8 });
      k.hero.feel('joy', 9);
      const way = new Late(4);
      const eye = new Late(16);
      const f = v3();
      const p = v3();
      let last = 0;
      k.camera.handheld = 0;
      k.camera.cut((t, out) => {
        const dt = t - last;
        last = t;
        const up = upAt(k.hero.at);
        projectOnPlane(f, k.hero.now.velocity, up);
        normalize(f, f);
        const w = way.to(f, dt);
        // Over it, and as much of the town under it as there is.
        beside(k.hero.at, w, -2.3, 5.2, 0.9, p);
        addScaled(p, p, k.hero.now.velocity, 1 / 26);
        copy(out.position, eye.to(p, dt));
        beside(k.hero.at, w, 1.5, -1.2, 0, out.target);
        copy(out.up, w);
        out.fov = 88 - 10 * smooth(t / 3);
      });
      yield* forever();
    },
  },
  /** One hand for the blimp, one for us. */
  blimp: {
    lead: 60,
    frames: 62,
    *play(k) {
      const { blimp } = k.host.sky;
      heard(k, 60, [[2, 'gust', 0.4], [30, 'gust', 0.5]]);
      const [x] = k.places.chart(blimp.position);
      // The camera hangs from the same thing as the car: what goes by behind them should not be a smear.
      light(k, { x }, 17.9, { motionBlur: 0.2 });
      k.own(k.hero.hold());
      const under = beside(blimp.position, blimp.forward, 2.4, -blimp.half.y * 0.96, 0, v3());
      // It looks our way.
      hang(k, 'right', blimp, under, 6.6, { ahead: rotateAround(v3(), blimp.forward, blimp.up, (76 * Math.PI) / 180) });
      k.hero.feel('joy');
      const p = v3();
      yield* frames(50);
      // (Its text goes off between two readings: it starts one now.)
      k.host.sky.blimpText('LET GO', 60);
      k.hero.gesture('wave', 0);
      k.camera.handheld = 0.008;
      const near = v3();
      const far = v3();
      k.camera.cut((t, out) => {
        const e = smooth((t - 0.95) / 0.85);
        copy(out.up, blimp.up);
        // It is having a lovely time. Now what it says up there.
        beside(k.hero.at, blimp.forward, 1.2, -0.5, -7.2, near);
        beside(blimp.position, blimp.forward, 15, -12, -29, far);
        lerpV(out.position, near, far, e);
        addScaled(near, k.hero.at, blimp.up, 0.7);
        beside(blimp.position, blimp.forward, 0.4, -3.4, 0, far);
        lerpV(p, near, far, e);
        copy(out.target, p);
        out.fov = 50;
      });
      yield* forever();
    },
  },
  /** Low, wet and late: all the signs of the city twice. */
  neon: {
    lead: 84,
    frames: 62,
    *play(k) {
      light(k, { x: 0 }, 21.6, { rain: 1, wet: 1, bloom: 1.25 });
      fly(k, { route: [...HIGH].reverse(), height: 7, up: 8, speed: 20 });
      k.camera.cut(along(k, { ahead: -6.4, up: 0.5, right: 1.5, to: { ahead: -5.2, up: 0.9, right: -0.6 }, seconds: 2, fov: 74, roll: 5, look: 3 }));
      yield* forever();
    },
  },
  /** Straight at us, and looking the other way. */
  splat: {
    lead: 30,
    frames: 60,
    *play(k) {
      light(k, { x: 60 }, 15.5);
      const free = k.hero.hold();
      k.own(free);
      const from = k.places.spot(140, 43, -1, -0.32, 34);
      const way = scale(v3(), from.ahead, 1);
      const up = upAt(from.point);
      // The lens hangs in the air over the crossing, and so does the glass in front of it.
      const lens = beside(from.point, way, 62, 6, 0, v3());
      const start = beside(from.point, way, 35, 12, -4, v3());
      const p = v3();
      let f = -30;
      const HIT = 42;
      k.camera.handheld = 0;
      k.each(() => {
        f++;
        const u = f / HIT;
        if (u < 1) {
          // On the end of a line: down, along, and up into the picture.
          lerpV(p, start, lens, u);
          addScaled(p, p, way, -GLASS * Math.max(0, u));
          addScaled(p, p, up, LOW * Math.max(0, u) - 6 * Math.sin(Math.PI * Math.min(1, Math.max(0, u))));
        } else {
          // And there it stays, going down slowly, with a squeak.
          addScaled(p, lens, way, -GLASS);
          addScaled(p, p, up, LOW - 0.012 * Math.max(0, f - HIT - 6));
        }
        k.host.sim.teleport({ ...p }, way);
        if (u < 1) k.host.sim.push(scale(v3(), way, 24));
      });
      k.hero.feel('joy');
      k.hero.look(addScaled(v3(), lens, cross(v3(), way, up), 14));
      k.camera.cut((_t, out) => {
        copy(out.position, lens);
        addScaled(out.target, lens, way, -10);
        copy(out.up, up);
        const hit = f >= HIT ? Math.exp(-(f - HIT) / 3) : 0;
        addScaled(out.target, out.target, up, 0.35 * hit * Math.sin(f * 2.2));
        out.fov = 38 + 36 * smooth((f - 8) / (HIT - 8)) - 5 * hit;
      });
      const side = cross(v3(), way, up);
      normalize(side, side);
      for (const s of ['left', 'right'] as const) {
        hand(k, s, (_t, target, palm) => {
          if (f < HIT - 9) return 0;
          const w = s === 'right' ? 1 : -1;
          // Both hands out in front, too late.
          copy(target, lens);
          addScaled(target, target, way, -0.86);
          addScaled(target, target, side, 0.98 * w);
          addScaled(target, target, up, 0.3 + 0.07 * w - 0.012 * Math.max(0, f - HIT - 6));
          copy(palm, way);
          return smooth((f - (HIT - 9)) / 7);
        });
      }
      yield* frames(30 + HIT - 11);
      k.hero.look(null);
      k.hero.feel('surprised');
      yield* frames(11);
      k.cue('splat', lens);
      k.hero.feel('dizzy');
      yield* forever();
    },
  },
};
