/**
 * The commercial. A CAR.
 *
 * For fifteen seconds it is the most expensive-looking thing in the game: a black void, a car that is
 * only a car (`face.asleep`), and light sliding over it. Each angle is lit for itself, as they are on
 * a real one: a white box overhead for the shoulders, a box behind through haze for the outline,
 * strips where a line is wanted. Then the light flickers, and there is a studio round it.
 */
import * as THREE from 'three';
import type { Lamp } from './light';
import { type Exposure, EXPOSURE } from './picture';
import type { Backlot, StageSet } from './set';
import { type Shot, easeOut } from './shots';

const WHITE = 0xfff6ea;
const COOL = 0xdfeaff;
const WARM = 0xffe2bd;

const lamp = (o: Partial<Lamp> & Pick<Lamp, 'at' | 'aim' | 'w' | 'h'>): Lamp => ({ color: WHITE, power: 1, ...o });

/** The hoop of light that runs over the car: top, left, right. Its place along the car is a dial. */
const HOOP = 1;

/** Hardly any light but the lamps': enough for black to have a shape. */
const NIGHT: Shot['fill'] = [0x141a26, 0x0a0d14, 0x020204, 0.4];
/** What stands behind the car in the smoke. */
const BLUE = 0x7296f0;

/** The horizon: a bank of smoke far behind, lit from below. It draws the outline and nothing else. */
const horizon = (x: number, z: number, power: number, y = 0.7, w = 5): Lamp => lamp({ at: [x, y, z], aim: [0, y, 0], w, h: 2.1, color: BLUE, power, soft: 0.95, spill: 0.12 });
/** A white card by the camera, so that chrome has something to be bright with. */
const card = (x: number, y: number, z: number, w: number, h: number, power: number, color = WHITE): Lamp => lamp({ at: [x, y, z], aim: [0, 0.6, 0], w, h, power, color, soft: 0.6, spill: 0.4, fade: [0.5, 0] });
/**
 * A box for the paint to mirror. Lacquer gives back a twelfth of what it sees, so what draws a white
 * line on a wing is a dozen times brighter than white; `lit` is how much of that the colour under the
 * lacquer gets, which is what decides between a lit car and a drawn one.
 */
const box = (l: Omit<Lamp, 'color'> & { color?: number }, lit = 0.24): Lamp => lamp({ color: WHITE, soft: 0.25, spill: lit, ...l });

const SHOTS: Record<string, Shot> = {
  silhouette: {
    eye: [5.7, 0.6, 2.3],
    look: [0, 0.6, 0.02],
    fov: 19,
    drift: [-0.05, 0.01, 0.1],
    range: 5,
    lamps: [null, null, null, null, horizon(-5.4, -2.2, 0.26, 0.75, 6), null],
    fill: NIGHT,
    picture: { haze: 0.9 },
  },
  wheel: {
    eye: [2.5, 0.42, 2.3],
    look: [0.66, 0.37, 0.8],
    focus: [0.74, 0.34, 0.82],
    fov: 18,
    drift: [-0.12, 0.014, -0.06],
    range: 0.5,
    blur: 0.75,
    steer: -0.42,
    lamps: [
      box({ at: [2.1, 3.0, 0.4], aim: [0.5, 0.4, 0.7], w: 3.8, h: 0.9, power: 15 }, 0.12),
      card(3.8, 0.7, 3.4, 1.4, 2.2, 1.6),
      box({ at: [4.0, 1.1, -0.9], aim: [0.7, 0.4, 0.8], w: 0.3, h: 2.8, power: 26, color: COOL }, 0.3),
      null,
      horizon(-4.4, -3.6, 0.3),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.5 },
  },
  roofline: {
    eye: [2.5, 1.66, -3.2],
    look: [0.0, 1.03, -0.12],
    focus: [0.35, 1.25, -0.6],
    fov: 18,
    drift: [-0.18, 0.02, 0.05],
    range: 1.2,
    blur: 0.55,
    lamps: [
      box({ at: [0.4, 3.4, 1.8], aim: [0, 1.1, 0], w: 0.5, h: 6.2, power: 18 }, 0.3),
      box({ at: [3.8, 2.0, -1.6], aim: [0, 0.9, -0.4], w: 2.2, h: 0.5, power: 9 }, 0.3),
      null,
      null,
      horizon(-2.6, 6, 0.3, 1.0),
      box({ at: [-3.4, 1.4, -2.8], aim: [0, 0.9, -0.6], w: 0.35, h: 3.2, power: 12, color: COOL }, 0.25),
    ],
    fill: NIGHT,
    picture: { haze: 0.6 },
  },
  headlight: {
    eye: [1.42, 0.76, 2.95],
    look: [0.36, 0.66, 1.1],
    focus: [0.45, 0.67, 1.24],
    fov: 18,
    drift: [-0.09, 0, -0.08],
    range: 0.45,
    blur: 0.7,
    lamps: [
      box({ at: [0.5, 2.8, 1.5], aim: [0.2, 0.6, 0.8], w: 3.2, h: 0.8, power: 10 }, 0.2),
      card(3.0, 0.4, 3.6, 1.0, 2.2, 1.2),
      box({ at: [3.5, 1.1, 0.3], aim: [0.4, 0.7, 1.1], w: 0.3, h: 2.6, power: 16, color: COOL }, 0.35),
      null,
      horizon(-4.6, -2.8, 0.28),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.5, bloom: 0.2, flare: 0.3 },
  },
  badge: {
    eye: [-0.62, 0.95, 3.05],
    look: [-0.02, 0.73, 1.1],
    focus: [0, 0.79, 1.17],
    fov: 13,
    drift: [0.14, -0.01, 0],
    range: 0.35,
    blur: 0.6,
    lamps: [
      box({ at: [-0.6, 3.0, 1.7], aim: [0, 0.7, 1], w: 3.4, h: 0.6, power: 16 }, 0.2),
      card(-2.6, 0.9, 3.9, 1.1, 2.0, 1.4, WARM),
      box({ at: [3.2, 1.1, 1.3], aim: [0, 0.7, 1.1], w: 0.35, h: 2.4, power: 12, color: COOL }, 0.3),
      null,
      horizon(1.5, -5, 0.24, 1.2),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.4 },
  },
  hero: {
    eye: [3.7, 0.92, 5.5],
    look: [0.1, 0.62, 0.1],
    focus: [0.5, 0.65, 1.1],
    fov: 20.5,
    drift: [-0.1, 0.006, 0.03],
    range: 3,
    blur: 0.25,
    steer: -0.45,
    lamps: [
      box({ at: [0.2, 3.5, 0.2], aim: [0, 0, 0.2], w: 2.4, h: 5.6, power: 12 }, 0.24),
      card(5.0, 1.0, 5.2, 2.6, 1.4, 1.8),
      // A long low strip for the line along its flank.
      box({ at: [4.6, 1.0, -1.4], aim: [0.4, 0.6, 0], w: 5.4, h: 0.34, power: 13, color: COOL }, 0.2),
      box({ at: [-3.6, 1.5, 2.6], aim: [0, 0.6, 0.6], w: 0.8, h: 2.4, power: 8, color: WARM }, 0.3),
      horizon(-3.6, -6.2, 0.34, 0.9, 6.5),
      null,
    ],
    fill: NIGHT,
    picture: { haze: 0.8 },
  },
};

export class AdvertSet implements StageSet {
  readonly root = new THREE.Group();
  readonly shots = SHOTS;
  readonly directs = false;
  readonly exposure: Readonly<Exposure> = { ...EXPOSURE, haze: 0.4, vignette: 0.4, grain: 0.09, contrast: 1.08, saturation: 1.16 };
  /** Seconds since the hoop started over the car; since the headlights were woken; −1: not yet. */
  private sweep = -1;
  private lit = -1;

  constructor(private readonly lot: Backlot) {
    this.root.name = 'advert';
  }

  enter(): void {
    const { lot } = this;
    this.sweep = this.lit = -1;
    lot.hero.face.asleep = 1;
    lot.hero.face.beams = 0;
    lot.floor.uFloorKind.value = 0;
    lot.floor.uReveal.value = 0;
    lot.dim.fill(1);
  }

  leave(): void {}

  onShot(name: string): void {
    if (name === 'headlight') this.lit = 0;
    else if (name === 'badge' || name === 'hero') this.lit = 99;
    if (name !== 'silhouette') this.sweep = -1;
  }

  cue(name: string): void {
    if (name === 'sweep') this.sweep = 0;
  }

  update(dt: number): void {
    const { lot } = this;
    if (this.sweep >= 0) {
      this.sweep += dt;
      this.hoop(this.sweep);
    }
    if (this.lit >= 0) {
      this.lit += dt;
      // A filament: it glows, thinks about it, and is on.
      const t = this.lit - 0.35;
      lot.hero.face.beams = t < 0 ? 0 : t < 0.5 ? 0.25 * easeOut(t / 0.5) : 0.25 + 0.95 * easeOut((t - 0.5) / 0.5);
    }
  }

  dispose(): void {}

  /** A tunnel's worth of light, run over the car from its tail to its nose; then the big box fades up. */
  private hoop(t: number): void {
    const lamps = this.lot.camera.light.lamps;
    const k = Math.min(1, t / 2.5);
    const z = -3.4 + 7.4 * (k * k * (3 - 2 * k));
    const on = Math.sin(Math.PI * Math.min(1, Math.max(0, k))) ** 0.6;
    lamps[HOOP].set(lamp({ at: [0, 2.7, z], aim: [0, 0, z], w: 6.4, h: 0.22, power: 20 * on, soft: 0.35, spill: 0.16 }));
    lamps[HOOP + 1].set(lamp({ at: [3.3, 1.2, z], aim: [0, 1.2, z], w: 0.22, h: 3.0, power: 20 * on, soft: 0.35, spill: 0.16 }));
    lamps[HOOP + 2].set(lamp({ at: [-3.3, 1.2, z], aim: [0, 1.2, z], w: 0.22, h: 3.0, power: 20 * on, soft: 0.35, spill: 0.16 }));
    const up = easeOut((t - 1.3) / 1.7);
    lamps[0].set(up > 0 ? lamp({ at: [0, 3.7, 0], aim: [0, 0, 0], w: 2.4, h: 5.6, power: 12 * up, soft: 0.25, spill: 0.22 }) : null);
  }
}
