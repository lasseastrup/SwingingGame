/** B. What one does with arms: the city at every hour of the day, at the end of a line. */
import type { Point2 } from '../../../src/contracts/city';
import { addScaled, along, beside, copy, cross, fly, frames, hand, hang, Late, lerpV, light, normalize, pan, projectOnPlane, rotateAround, scale, smooth, upAt, v3, type Stage } from '../kit';
import { forever, type FilmShot } from './shot';

/** Up the high street, from the ring road past the Needle to the other end. */
const HIGH: Point2[] = [[-52, 171], [-26, 85], [0, 0], [28, -92], [53, -177]];
/** Across it, west: into the evening sun. */
const WEST: Point2[] = [[174, 54], [88, 27], [0, 0], [-88, -27], [-170, -52]];

/** Down the high street from the foot of the Needle. */
const DOWN: Point2[] = [[-20, -30], [0, 0], [-26, 85], [-52, 171]];

/** What is behind the title when the hand takes it away. */
export function FIRST_FLIGHT(k: Stage): void {
  light(k, { x: 0 }, 17.6);
  fly(k, { route: WEST, height: (i) => (i % 2 ? 16 : 9), up: 14, speed: 16 });
}

/** From the lens to the middle of a car whose nose is on the glass in front of it (m). */
const GLASS = 2.62;
/** Its face is lower than its middle: so much higher it flies (m). */
const LOW = 0.32;

export const FLYING: Record<string, FilmShot> = {
  /** From the pavement as it comes over. */
  over: {
    lead: 50,
    frames: 62,
    *play(k) {
      light(k, { x: 0 }, 17.2);
      const f = fly(k, { route: WEST, height: 9, up: 10, speed: 16 });
      k.camera.cut(pan(k, f.along(150, 3.4, 1.1), { fov: 62, late: 20 }));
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
      const [x] = k.places.chart(blimp.position);
      light(k, { x }, 17.9);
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
      light(k, { x: 60 }, 16.4);
      const free = k.hero.hold();
      k.own(free);
      const from = k.places.spot(140, 43, -1, -0.32, 34);
      const way = scale(v3(), from.ahead, 1);
      const up = upAt(from.point);
      // The lens hangs in the air over the crossing, and so does the glass in front of it.
      const lens = beside(from.point, way, 62, 6, 0, v3());
      const start = beside(from.point, way, 27, 13, -5, v3());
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
