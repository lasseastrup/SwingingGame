/**
 * What the acting asks of the body: a place, a direction and a shape for each hand, a lean for the
 * body, an expression for the face. Written afresh every frame by the actor (actor.ts) from how the
 * car moves, what it is up to and what the story wants; the springs in carPose, arms and face turn it
 * into motion with weight. Everything is in the body's frame: x to the car's left, y up, z forward.
 */
import { Vector3 } from 'three';
import type { HandShape } from './hero/hands';

export interface HandWish {
  /** Where the wrist goes. */
  readonly wrist: Vector3;
  /** Where the fingers point, and which way the palm faces. */
  readonly point: Vector3;
  readonly palm: Vector3;
  shape: HandShape;
  /** How briskly the hand goes there (Hz), and how much it overshoots (damping ratio). */
  hz: number;
  zeta: number;
  /** Extra curl of the index, middle and little finger (rad): drumming, wiggling. */
  readonly curl: [number, number, number];
  /** A biceps, 0 … 1. */
  bulge: number;
  /** The way the arm leaves the window (zero: outwards and a little up). */
  readonly root: Vector3;
  /** How much longer the arm is than it need be: more bends the elbow further out. */
  slack: number;
  /** 1 out of the window … 0 still inside (on top of what the story says about both arms). */
  out: number;
  /** How much it matters (0 … 1): with no arm there, what is left in the socket tries this hard. */
  eager: number;
}

export function newHandWish(): HandWish {
  return {
    wrist: new Vector3(1, 0.8, 0.1),
    point: new Vector3(0, -1, 0),
    palm: new Vector3(0, 0, 1),
    shape: 'relaxed',
    hz: 3.8,
    zeta: 0.54,
    curl: [0, 0, 0],
    bulge: 0,
    root: new Vector3(),
    slack: 0,
    out: 1,
    eager: 0,
  };
}

export function resetHandWish(h: HandWish): void {
  h.shape = 'relaxed';
  h.hz = 3.8;
  h.zeta = 0.54;
  h.curl[0] = h.curl[1] = h.curl[2] = 0;
  h.bulge = 0;
  h.root.set(0, 0, 0);
  h.slack = 0;
  h.out = 1;
  h.eager = 0;
}

/**
 * The face, all of it, as an array of numbers (face.ts moves it there; the names are indices). Lids: 0
 * open … 1 shut. Tilts: + worried (inner ends up), − cross. The tail lamps are a second, smaller face
 * for whoever is behind, which is where the player is.
 */
export const F = {
  /** Upper lids, lower lids: left, right. */
  upL: 0, upR: 1, lowL: 2, lowR: 3,
  tilt: 4,
  /** The bow of a shut eye: + a contented arch, − a frown. */
  bow: 5,
  pupil: 6,
  /** Added to where the eyes look, and how far they turn in. */
  gazeX: 7, gazeY: 8, cross: 9,
  /** Brows: lift of each (−1 … 1), tilt of both. */
  browL: 10, browR: 11, browTilt: 12,
  smile: 13, open: 14, width: 15, skew: 16, round: 17, tongue: 18,
  /** Tail lamps: brightness, tilt, lid, smile. */
  tail: 19, tailTilt: 20, tailLid: 21, tailSmile: 22,
  /** Mirrors folded back like ears, 0 … 1 (+), pricked forward (−). */
  ears: 23,
  /** What is drawn in the eyes and in the tail lamps: 0 as usual, 1 hearts, 2 spirals, 3 stars. Not blended. */
  art: 24, tailArt: 25,
  count: 26,
} as const;

export type FaceKey = Exclude<keyof typeof F, 'count'>;
export type FacePart = Partial<Record<FaceKey, number>>;

const NEUTRAL: Record<FaceKey, number> = {
  upL: 0.05, upR: 0.05, lowL: 0, lowR: 0, tilt: 0, bow: 0, pupil: 1, gazeX: 0, gazeY: 0, cross: 0.06,
  browL: 0, browR: 0, browTilt: 0, smile: 0.5, open: 0.06, width: 0.27, skew: 0, round: 0, tongue: 1,
  tail: 0.5, tailTilt: 0, tailLid: 0, tailSmile: 0.2, ears: 0, art: 0, tailArt: 0,
};

/** A whole face from what is different about it. */
export function faceOf(p: FacePart): Float32Array {
  const out = new Float32Array(F.count);
  for (const k of Object.keys(NEUTRAL) as FaceKey[]) out[F[k]] = p[k] ?? NEUTRAL[k];
  return out;
}

/** out moves `w` of the way to `to`; what is drawn in the eyes changes half way. */
export function mixFace(out: Float32Array, to: Float32Array, w: number): void {
  if (!(w > 0)) return;
  const k = Math.min(1, w);
  for (let i = 0; i < F.art; i++) out[i] += (to[i] - out[i]) * k;
  if (k > 0.5) {
    out[F.art] = to[F.art];
    out[F.tailArt] = to[F.tailArt];
  }
}

/** Everything the actor writes. */
export class Wishes {
  readonly left = newHandWish();
  readonly right = newHandWish();
  readonly face = faceOf({});
  /** The body on its springs: nose down +, leaning to its right +, turned to its left + (rad), up + (m). */
  pitch = 0;
  roll = 0;
  yaw = 0;
  lift = 0;
  /** Squashed + (flat and wide), stretched upwards −. */
  squash = 0;
  /** The whole car off the ground (m). */
  hop = 0;
  /** A shiver (m). */
  shake = 0;
  /**
   * Taking an arm off: which one is being pulled (+1 the left, −1 the right, 0 none), how far it has
   * been stretched from its socket (m), and whether it has come away. `bite`: held in the mouth.
   */
  pull = 0;
  strain = 0;
  loose = false;
  bite = false;

  clear(): void {
    resetHandWish(this.left);
    resetHandWish(this.right);
    this.pitch = this.roll = this.yaw = this.lift = this.squash = this.hop = this.shake = 0;
    this.pull = this.strain = 0;
    this.loose = this.bite = false;
  }

  hand(side: number): HandWish {
    return side > 0 ? this.left : this.right;
  }
}
