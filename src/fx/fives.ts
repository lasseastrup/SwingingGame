/**
 * The high five. It is what the car has arms for, so it gets the best effect in the game: the star of a
 * comic's POW behind the hands, strokes flying off it, a ring that wipes the air, stars. How square the
 * hands met says how large and how golden; how many there have been in a row says how much of everything.
 */
import * as THREE from 'three';
import type { Vec3 } from '../contracts/world';
import { BURSTS, type Ink, type Recipe, type Thrower } from './bursts';
import { LOOK } from './looks';
import type { Particles } from './particles';
import { linearRgb } from './ribbon';

/** The colour of each in a row; after that they come round again. */
const TURNS: readonly Ink[] = [0xff6b2c, 0xff3f7f, 0x9b4dff, 0x1f8bff, 0x10b894, 0xffb300].map((h) => linearRgb(h));
const WHITE: Ink = [1, 1, 1];
const GOLD: Ink = linearRgb(0xffc52e);

const STARS: Recipe = [
  { look: LOOK.star, n: 7, speed: [3.5, 8.5], cone: 1.9, from: 0.1, size: [0.08, 0.15], life: [0.6, 1.15], inks: [linearRgb(0xffd23f), linearRgb(0xffb224), linearRgb(0xffe27a)], own: 0.85, fall: 6, drag: 2, spin: 8, carry: 0.86, swell: 0.6 },
  { look: LOOK.spark, n: 14, speed: [5, 13], cone: Math.PI, size: [0.022, 0.04], grow: 0.3, life: [0.2, 0.45], inks: [WHITE, GOLD], drag: 3, stretch: 0.03, carry: 0.86, swell: 0.6 },
];
/** Both hands were there, more or less. */
const SCUFF: Recipe = [{ look: LOOK.puff, n: 6, speed: [0.5, 2], cone: Math.PI, size: [0.06, 0.1], grow: 2.8, life: [0.3, 0.55], inks: [linearRgb(0xf3ead6)], alpha: 0.55, drag: 4, carry: 0.8 }];

const up = new THREE.Vector3();

/** `quality` 0…1, `chain` how many in a row, this one included; `size` 1 for hands of the usual size (the Moon's are not). */
export function highFive(particles: Particles, thrower: Thrower, at: Vec3, quality: number, chain: number, size = 1): void {
  const q = Math.min(1, Math.max(0, Number.isFinite(quality) ? quality : 0.5));
  const c = Math.max(1, Math.min(20, Number.isFinite(chain) ? chain : 1));
  const perfect = q >= 0.8;
  const ink = TURNS[(c - 1) % TURNS.length];
  const k = size * (0.72 + 0.34 * q + 0.03 * Math.min(12, c - 1));

  const one = (look: number, from: number, to: number, life: number, color: Ink, alpha: number, own: number, delay = 0) => {
    const p = particles.fresh();
    const v = thrower.velocity;
    // Most of the way along with the car, or it would be behind the camera before anybody saw it. (What
    // comes a little later comes where the others have got to by then: one middle for all of them.)
    p.vx = v.x * 0.88;
    p.vy = v.y * 0.88;
    p.vz = v.z * 0.88;
    p.x = at.x + p.vx * delay;
    p.y = at.y + p.vy * delay;
    p.z = at.z + p.vz * delay;
    p.drag = 1.1;
    p.look = look;
    p.size0 = from * k;
    p.size1 = to * k;
    p.life = life;
    p.delay = delay;
    p.r = color[0];
    p.g = color[1];
    p.b = color[2];
    p.a = alpha;
    p.own = own;
    p.always = true;
    particles.spawn(p);
  };

  one(LOOK.glow, 1.5, 0.7, 0.13, WHITE, 0.85, 1);
  one(LOOK.burst, 0.55, 1.16, 0.42, ink, 1, 1);
  one(LOOK.rays, 0.85, 2.0, 0.36, perfect ? GOLD : WHITE, 0.95, 1);
  one(LOOK.ring, 0.5, 1.9, 0.3, WHITE, 0.6, 1);
  if (perfect) {
    // Square on: a second ring in the colour of the row, and a glint one could cut oneself on.
    one(LOOK.ring, 0.4, 2.7, 0.5, ink, 0.9, 1, 0.06);
    one(LOOK.twinkle, 1.25, 1.25, 0.34, WHITE, 1, 1, 0.03);
  }
  thrower.upAt(at, up);
  if (q < 0.35) thrower.throw(SCUFF, at, up, size);
  thrower.throw(STARS, at, up, size * (0.45 + 0.75 * q + 0.09 * Math.min(10, c - 1)));
  if (c >= 3) thrower.throw(BURSTS.hearts, at, up, size * Math.min(1, 0.22 * (c - 2)));
  if (c >= 5) thrower.throw(BURSTS.confetti, at, up, size * Math.min(1.2, 0.2 * (c - 3)));
}
