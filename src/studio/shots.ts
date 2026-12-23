/**
 * The camera on a set, and things that change gradually.
 *
 * A shot says where the camera stands, what it looks at and through which lens, how it creeps while
 * it holds, what is sharp, and the light it was hung for: in a commercial every angle has its own.
 * Going from one to another is a cut, or a move round the car (never through it) while the light
 * blends.
 */
import * as THREE from 'three';
import { type Lamp, LAMPS, LampState, type StudioLight } from './light';
import type { Exposure } from './picture';

export type V3 = readonly [number, number, number];

export interface Shot {
  eye: V3;
  look: V3;
  /** Vertical angle (degrees) on a screen twice as wide as it is high; narrower screens open it up. */
  fov: number;
  roll?: number;
  /** How the camera and what it looks at creep (m/s). */
  drift?: V3;
  pan?: V3;
  /** What is sharp (default: what it looks at), how deep (m), and how soft the rest is (0 … 1). */
  focus?: V3;
  range?: number;
  blur?: number;
  /** The camera is on somebody's shoulder: how much (0 … 1). */
  hand?: number;
  /** The softboxes, in their order (null: off). Left out, the light stays as it is. */
  lamps?: readonly (Lamp | null)[];
  /** Light from nowhere in particular: overhead, level, from below (sRGB) and how much of it. */
  fill?: readonly [number, number, number, number];
  picture?: Partial<Exposure>;
  /** How far the front wheels are turned (−1 … 1, + to its left). */
  steer?: number;
}

export const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10));
export const easeOut = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 3);

/** A number on its way to another. */
export class Dial {
  private from = 0;
  private t = 1;
  private seconds = 0;
  constructor(public value = 0, public to = value) {}

  set(to: number, seconds = 0): void {
    if (!Number.isFinite(to)) return;
    this.to = to;
    this.from = this.value;
    this.seconds = seconds;
    this.t = 0;
    if (!(seconds > 0)) {
      this.value = to;
      this.t = 1;
    }
  }

  step(dt: number): number {
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.seconds);
      this.value = this.from + (this.to - this.from) * ease(this.t);
    }
    return this.value;
  }
}

/** Light as a whole: the softboxes and the room, in numbers that blend. */
export class Lighting {
  readonly lamps = Array.from({ length: LAMPS }, () => new LampState());
  readonly fill = [new THREE.Color(0), new THREE.Color(0), new THREE.Color(0)];

  set(shot: Shot): this {
    if (shot.lamps) for (let i = 0; i < LAMPS; i++) this.lamps[i].set(shot.lamps[i] ?? null);
    if (shot.fill) for (let i = 0; i < 3; i++) this.fill[i].set(shot.fill[i]).multiplyScalar(shot.fill[3]);
    return this;
  }

  copy(o: Lighting): this {
    for (let i = 0; i < LAMPS; i++) this.lamps[i].copy(o.lamps[i]);
    for (let i = 0; i < 3; i++) this.fill[i].copy(o.fill[i]);
    return this;
  }

  mix(a: Lighting, b: Lighting, t: number): this {
    for (let i = 0; i < LAMPS; i++) this.lamps[i].mix(a.lamps[i], b.lamps[i], t);
    for (let i = 0; i < 3; i++) this.fill[i].lerpColors(a.fill[i], b.fill[i], t);
    return this;
  }

  /** Into the shaders, each lamp turned up or down by its dimmer. */
  write(to: StudioLight, dim: ArrayLike<number>, room: number): void {
    for (let i = 0; i < LAMPS; i++) {
      to.lamp(i, this.lamps[i]);
      const l = to.uLampLight.value[i];
      l.x *= dim[i];
      l.y *= dim[i];
      l.z *= dim[i];
    }
    for (let i = 0; i < 3; i++) to.uFill.value[i].copy(this.fill[i]).multiplyScalar(room);
  }
}

/** Where a camera is: round the car rather than in a straight line. */
interface Framing {
  readonly eye: THREE.Vector3;
  readonly look: THREE.Vector3;
  readonly focus: THREE.Vector3;
  fov: number;
  roll: number;
  range: number;
  blur: number;
  hand: number;
  steer: number;
}

const framing = (): Framing => ({ eye: new THREE.Vector3(0, 1, 6), look: new THREE.Vector3(0, 0.6, 0), focus: new THREE.Vector3(), fov: 30, roll: 0, range: 2, blur: 0, hand: 0, steer: 0 });

const ZERO: V3 = [0, 0, 0];
const HUB = new THREE.Vector3(0, 0.7, 0);
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const eye = new THREE.Vector3();
const look = new THREE.Vector3();
const focus = new THREE.Vector3();
const q = new THREE.Quaternion();
const AHEAD = new THREE.Vector3(0, 0, 1);

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(30, 2, 0.06, 900);
  readonly light = new Lighting();
  /** Sideways and up, of half the picture: leaves room for a panel. */
  readonly shift = new THREE.Vector2();
  steer = 0;
  /** Knocks the camera about: a thud adds to it, and it dies down by itself. */
  shake = 0;
  /** What it looks at has moved by this much (m, world): it turns after it, and goes along a little. */
  readonly chase = new THREE.Vector3();
  private readonly now = framing();
  private readonly from = framing();
  private readonly to = framing();
  private readonly lightFrom = new Lighting();
  private readonly lightTo = new Lighting();
  private readonly drift = new THREE.Vector3();
  private readonly pan = new THREE.Vector3();
  private readonly crept = new THREE.Vector3();
  private readonly panned = new THREE.Vector3();
  private pictureFrom: Exposure;
  private pictureTo: Exposure;
  private t = 1;
  private seconds = 0;
  private time = 0;
  aspect = 2;

  constructor(private readonly picture: Exposure) {
    this.pictureFrom = { ...picture };
    this.pictureTo = { ...picture };
  }

  /** To a shot: a cut, or a move of so many seconds. */
  go(shot: Shot, seconds: number, rest: Readonly<Exposure>): void {
    const { now, from, to } = this;
    copyFraming(now, from);
    this.lightFrom.copy(this.light);
    this.pictureFrom = { ...this.picture };
    to.eye.set(shot.eye[0], shot.eye[1], shot.eye[2]);
    to.look.set(shot.look[0], shot.look[1], shot.look[2]);
    to.focus.set(...(shot.focus ?? shot.look));
    to.fov = shot.fov;
    to.roll = shot.roll ?? 0;
    to.range = shot.range ?? 2;
    to.blur = shot.blur ?? 0;
    to.hand = shot.hand ?? 0;
    to.steer = shot.steer ?? 0;
    this.lightTo.set(shot);
    this.pictureTo = { ...rest, ...shot.picture };
    this.seconds = seconds;
    this.t = seconds > 0 ? 0 : 1;
    this.drift.set(...(shot.drift ?? ZERO));
    this.pan.set(...(shot.pan ?? ZERO));
    this.crept.set(0, 0, 0);
    this.panned.set(0, 0, 0);
    if (this.t === 1) {
      copyFraming(to, now);
      this.light.copy(this.lightTo);
    }
  }

  update(dt: number): void {
    this.time += dt;
    const { now, from, to, camera } = this;
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.seconds);
      const k = ease(this.t);
      round(from.eye, to.eye, k, now.eye);
      now.look.lerpVectors(from.look, to.look, k);
      now.focus.lerpVectors(from.focus, to.focus, k);
      for (const f of ['fov', 'roll', 'range', 'blur', 'hand', 'steer'] as const) now[f] = from[f] + (to[f] - from[f]) * k;
      this.light.mix(this.lightFrom, this.lightTo, k);
      for (const f in this.picture) {
        const n = f as keyof Exposure;
        this.picture[n] = this.pictureFrom[n] + (this.pictureTo[n] - this.pictureFrom[n]) * k;
      }
    } else Object.assign(this.picture, this.pictureTo);
    this.steer = now.steer;
    // It creeps from the moment the move begins, so that arriving is never a stop.
    this.crept.addScaledVector(this.drift, dt);
    this.panned.addScaledVector(this.pan, dt);
    eye.copy(now.eye).add(this.crept);
    look.copy(now.look).add(this.panned);
    focus.copy(now.focus).add(this.panned);
    if (now.hand > 0) {
      const t = this.time;
      const far = eye.distanceTo(look);
      look.x += now.hand * far * 0.006 * (Math.sin(t * 1.9) + 0.6 * Math.sin(t * 3.7 + 1));
      look.y += now.hand * far * 0.006 * (Math.sin(t * 2.3 + 2) + 0.5 * Math.sin(t * 4.9));
      eye.y += now.hand * 0.012 * Math.sin(t * 1.4 + 1);
    }
    look.addScaledVector(this.chase, 0.92);
    focus.add(this.chase);
    eye.addScaledVector(this.chase, 0.55);
    if (this.shake > 1e-3) {
      const t = this.time * 31;
      const s = this.shake * eye.distanceTo(look) * 0.012;
      look.y += s * Math.sin(t);
      look.x += s * 0.6 * Math.sin(t * 0.77 + 1);
      this.shake *= Math.exp(-dt * 6.5);
    } else this.shake = 0;
    camera.position.copy(eye);
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
    if (now.roll) camera.quaternion.multiply(q.setFromAxisAngle(AHEAD, now.roll));
    // What fits across a screen twice as wide as high fits across a narrower one too.
    const t = Math.tan((now.fov * Math.PI) / 360) * Math.max(1, 2 / this.aspect);
    camera.fov = (Math.atan(t) * 360) / Math.PI;
    camera.aspect = this.aspect;
    camera.updateProjectionMatrix();
    const p = camera.projectionMatrix.elements;
    p[8] = -this.shift.x;
    p[9] = -this.shift.y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld(true);
    // Focus is measured along the lens.
    a.copy(focus).applyMatrix4(camera.matrixWorldInverse);
    this.picture.focus = Math.max(0.2, -a.z);
    this.picture.range = now.range;
    this.picture.blur = now.blur;
  }
}

function copyFraming(f: Framing, t: Framing): void {
  t.eye.copy(f.eye);
  t.look.copy(f.look);
  t.focus.copy(f.focus);
  t.fov = f.fov;
  t.roll = f.roll;
  t.range = f.range;
  t.blur = f.blur;
  t.hand = f.hand;
  t.steer = f.steer;
}

/** From one place to another on a curve about the middle of the car. */
function round(from: THREE.Vector3, to: THREE.Vector3, k: number, out: THREE.Vector3): void {
  a.subVectors(from, HUB);
  b.subVectors(to, HUB);
  const ra = Math.hypot(a.x, a.z);
  const rb = Math.hypot(b.x, b.z);
  const aa = Math.atan2(a.x, a.z);
  let d = Math.atan2(b.x, b.z) - aa;
  d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
  const an = aa + d * k;
  const r = ra + (rb - ra) * k;
  out.set(HUB.x + Math.sin(an) * r, HUB.y + a.y + (b.y - a.y) * k, HUB.z + Math.cos(an) * r);
}
