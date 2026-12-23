/** B. What one does with arms: the city at every hour of the day, at the end of a line. */
import type { Point2 } from '../../../src/contracts/city';
import { along, fly, light, pan, type Stage } from '../kit';
import { forever, type FilmShot } from './shot';

/** Up the high street, from the ring road past the Needle to the other end. */
const HIGH: Point2[] = [[-52, 171], [-26, 85], [0, 0], [28, -92], [53, -177]];
/** Across it, west: into the evening sun. */
const WEST: Point2[] = [[174, 54], [88, 27], [0, 0], [-88, -27], [-170, -52]];

/** What is behind the title when the hand takes it away. */
export function FIRST_FLIGHT(k: Stage): void {
  light(k, { x: 0 }, 17.6);
  fly(k, { route: WEST, height: (i) => (i % 2 ? 16 : 9), up: 14, speed: 16 });
}

export const FLYING: Record<string, FilmShot> = {
  /** Behind it, down the canyon, into the sun. */
  canyon: {
    lead: 60,
    frames: 112,
    *play(k) {
      light(k, { x: 0 }, 17.6);
      fly(k, { route: WEST, height: (i) => (i % 2 ? 16 : 9), up: 14, speed: 16 });
      yield* forever();
    },
  },
  /** From the pavement as it comes over. */
  over: {
    lead: 50,
    frames: 84,
    *play(k) {
      light(k, { x: 0 }, 17.2);
      const f = fly(k, { route: WEST, height: 9, up: 10, speed: 16 });
      k.camera.cut(pan(k, f.along(150, 3.4, 1.1), { fov: 62, late: 20 }));
      yield* forever();
    },
  },
  /** Its face, with all of downtown behind it. */
  face: {
    lead: 60,
    frames: 84,
    *play(k) {
      light(k, { x: 0 }, 10.5);
      fly(k, { route: HIGH, height: (i) => (i % 2 ? 30 : 20), up: 24, speed: 18 });
      k.hero.feel('joy', 9);
      k.camera.cut(along(k, { ahead: 7.5, up: 1.2, right: -2.2, to: { ahead: 6, right: -1 }, seconds: 2.6, fov: 52 }));
      yield* forever();
    },
  },
};

