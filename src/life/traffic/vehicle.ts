/**
 * One vehicle as it is seen and felt: where it is drawn, how it leans on its springs, what its lamps
 * and eyelids are doing, and what happens to it when somebody runs into it.
 *
 * It has a **seat**: the place it belongs (on its lane, as the traffic drives it, or at the kerb).
 * Small knocks only rock it there. A hard one tips it out: it slides, spins and hops as a loose thing
 * of its own, bouncing off walls and other vehicles, sits dazed for a moment with its hazards on, and
 * drives back to its seat in a small indignant curve.
 *
 * Engine-free, like the simulation: the traffic draws it (`index.ts`).
 */
import type { DynamicBody } from '../../contracts/life';
import type { GroundSample, SphereContact, WorldQuery } from '../../contracts/world';
import { GROUND_RADIUS } from '../../world/chart';
import type { Paving } from '../town';
import type { CarPose } from './sim';
import { SPECS, type VehicleSpec } from './specs';

export const ROLE = { none: 0, road: 1, parked: 2, boat: 3, hired: 4 } as const;
export const STATE = { seated: 0, loose: 1, dazed: 2, returning: 3 } as const;

/** Springs: how fast it wobbles (rad/s) and how soon it stops (toys take their time). */
const WOBBLE = 10.5;
const DAMP = 2.7;
/** Sliding on its tyres (m/s²), and how it falls: slower than life, everything hangs a little. */
const GRIP = 8.5;
const FALL = 15;
/** A shove harder than this (m/s, for a family car) tips it out of its seat. */
const HOLD = 3.4;

const contacts: SphereContact[] = Array.from({ length: 4 }, () => ({ point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, depth: 0, surface: 'wall', objectId: -1 }));
const ground: GroundSample = { radius: 700, normal: { x: 0, y: 1, z: 0 }, water: false, surface: 'ground' };
const C = { x: 0, y: 0, z: 0 };

export class Vehicle {
  role: number = ROLE.none;
  state: number = STATE.seated;
  kind = 0;
  spec: VehicleSpec = SPECS[0];
  version = 0;
  /** 0…1, its own: decides whatever has to be decided about it once. */
  hash = 0;
  /** The road car it is, its place at the kerb, or whichever boat. */
  index = -1;
  life = -1;

  /** The seat: the middle on the ground, unit forward, up and right. */
  readonly seat: CarPose = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0, rx: -1, ry: 0, rz: 0 };
  /** Where it is drawn, and how that moved over the last frame (m/s). */
  readonly at: CarPose = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0, rx: -1, ry: 0, rz: 0 };
  vx = 0;
  vy = 0;
  vz = 0;
  /** False until it has been drawn once: then there is no last place to measure from. */
  settled = false;

  // Springs: angles (rad), height (m), and how fast they change.
  roll = 0;
  pitch = 0;
  heave = 0;
  private rollV = 0;
  private pitchV = 0;
  private heaveV = 0;

  // Loose.
  private readonly slide = { x: 0, y: 0, z: 0 };
  private turning = 0;
  air = 0;
  private rise = 0;
  /** A barrel roll in the air: how far round, and how fast. */
  flip = 0;
  private flipV = 0;
  /** The radius of what it slides over: the road, a footway, somebody's lawn. */
  private floor = 0;
  private clock = 0;
  private span = 1;
  /** The way back: from here. */
  private readonly from = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1 };
  private reverse = 1;

  // What it shows.
  spin = 0;
  steer = 0;
  lid = 0.5;
  head = 0;
  tail = 0;
  /** Seconds of hazard lights left; seconds of being wide awake; until it may honk again. */
  hazards = 0;
  awake = 0;
  hush = 0;
  /** Seconds since its headlights were flashed. */
  flash = 9;
  blink = 0;
  /** 0…1: grown in, out of the haze. */
  grown = 1;
  leaving = false;
  /** Waving foam arms: 0…1, and where in the wave. */
  wave = 0;
  limb = 0;
  /** Afloat: how far round it has tumbled (rad). */
  tumble = 0;

  body: DynamicBody | null = null;
  /** Seconds since the hero last touched it. */
  touched = 99;
  /** Distance to the hero (m), as of the last frame. */
  away = 1e9;

  constructor(readonly slot: number) {}

  reset(role: number, kind: number, hash: number): void {
    this.role = role;
    this.state = STATE.seated;
    this.kind = kind;
    this.spec = SPECS[kind];
    this.hash = hash;
    this.settled = false;
    this.vx = this.vy = this.vz = 0;
    this.roll = this.pitch = this.heave = this.rollV = this.pitchV = this.heaveV = 0;
    this.air = this.rise = this.flip = this.flipV = this.turning = 0;
    this.spin = hash * 6;
    this.steer = 0;
    this.lid = 0.5;
    this.head = this.tail = 0;
    this.hazards = this.awake = this.hush = 0;
    this.flash = 9;
    this.blink = hash * 5;
    this.grown = 1;
    this.leaving = false;
    this.wave = 0;
    this.limb = hash * 9;
    this.tumble = 0;
    this.touched = 99;
  }

  /** Rocks it: a velocity change (m/s) in its own frame, to its left, up and forward. */
  rock(left: number, up: number, forward: number): void {
    const m = 1 / Math.sqrt(this.spec.mass);
    // Shoved at the bumper, the top of it stays behind.
    this.rollV += clamp(left * 0.42 * m, -4.2, 4.2);
    this.pitchV += clamp(-forward * 0.26 * m, -2.6, 2.6);
    this.heaveV += clamp(up * 0.3 * m, -3, 3.4);
  }

  /** The driving itself on the springs: braking dips the nose, a bend leans it out. */
  private swayBy(dt: number, dip: number, lean: number): void {
    const k = WOBBLE * WOBBLE;
    let left = dt;
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 90);
      left -= h;
      this.rollV += (-k * (this.roll - lean) - DAMP * this.rollV) * h;
      this.pitchV += (-k * (this.pitch - dip) - DAMP * this.pitchV) * h;
      this.heaveV += (-k * 1.3 * this.heave - DAMP * 1.3 * this.heaveV) * h;
      this.roll = clamp(this.roll + this.rollV * h, -0.42, 0.42);
      this.pitch = clamp(this.pitch + this.pitchV * h, -0.26, 0.26);
      this.heave = clamp(this.heave + this.heaveV * h, -0.17, 0.5);
    }
  }

  get still(): boolean {
    return Math.abs(this.rollV) + Math.abs(this.pitchV) + Math.abs(this.heaveV) < 0.004 && Math.abs(this.roll) + Math.abs(this.pitch) + Math.abs(this.heave) < 0.002;
  }

  /**
   * Somebody ran into it: (ix, iy, iz) is the velocity change for a family car, planet-local; at the
   * point (px, py, pz), or in the middle when that is where it is. True when it was knocked loose.
   */
  shove(ix: number, iy: number, iz: number, px: number, py: number, pz: number): boolean {
    const a = this.at;
    const up = ix * a.ux + iy * a.uy + iz * a.uz;
    const fore = ix * a.fx + iy * a.fy + iz * a.fz;
    const right = ix * a.rx + iy * a.ry + iz * a.rz;
    this.rock(-right, up + Math.hypot(fore, right) * 0.16, fore);
    if (this.role === ROLE.hired || this.role === ROLE.boat) return false;
    const share = 1 / this.spec.mass ** 0.8;
    const flat = Math.hypot(fore, right) * share;
    if (flat < HOLD && this.state === STATE.seated) return false;
    if (this.state !== STATE.loose) {
      this.state = STATE.loose;
      this.slide.x = this.vx;
      this.slide.y = this.vy;
      this.slide.z = this.vz;
      this.turning = 0;
      this.rise = 0;
      this.air = Math.max(0, this.air);
      this.flip = this.flipV = 0;
    }
    this.clock = 0;
    // Along the ground; the rest of it becomes a hop, a big one if the shove was.
    const k = share * 0.95;
    this.slide.x += (a.fx * fore + a.rx * right) * k;
    this.slide.y += (a.fy * fore + a.ry * right) * k;
    this.slide.z += (a.fz * fore + a.rz * right) * k;
    this.rise = Math.min(9, Math.max(this.rise, 0) + Math.max(0, up * share) * 0.8 + Math.max(0, flat - 3) * 0.42);
    // Off its middle it turns: the lever is the point of the shove along the car, and across it.
    const lx = px - a.x, ly = py - a.y, lz = pz - a.z;
    const along = clamp((lx * a.fx + ly * a.fy + lz * a.fz) / this.spec.length, -0.5, 0.5);
    const across = clamp((lx * a.rx + ly * a.ry + lz * a.rz) / this.spec.length, -0.4, 0.4);
    // Positive turns to the left. A dead centre hit still spins it a little, its own way.
    let spin = (-right * along + fore * across) * 1.5 * share;
    if (Math.abs(spin) < 0.9) spin += (this.hash < 0.5 ? -1 : 1) * Math.min(1.6, flat * 0.14);
    this.turning = clamp(this.turning + spin, -8, 8);
    // Hit hard enough, a light one goes all the way over, and lands on its wheels: this is that town.
    if (flat > 10.5 && this.flipV === 0 && this.spec.mass < 2) {
      const time = (2 * this.rise) / FALL;
      this.flipV = ((right > 0 ? 1 : -1) * Math.PI * 2) / Math.max(0.5, time);
    }
    return true;
  }

  /**
   * One frame. `seat` has been written (road, kerb or boat); this decides where the vehicle really is.
   * `dip` and `lean` are what driving does to the springs.
   */
  move(dt: number, dip: number, lean: number, query: WorldQuery, paving: Paving): void {
    const a = this.at;
    const ox = a.x, oy = a.y, oz = a.z;
    if (this.state === STATE.seated) copyPose(this.seat, a);
    else if (this.state === STATE.returning) this.goBack(dt);
    else this.slideOn(dt, query, paving);
    this.swayBy(dt, dip, lean);
    if (this.settled && dt > 0) {
      this.vx = (a.x - ox) / dt;
      this.vy = (a.y - oy) / dt;
      this.vz = (a.z - oz) / dt;
    } else this.vx = this.vy = this.vz = 0;
    this.settled = true;
  }

  private slideOn(dt: number, query: WorldQuery, paving: Paving): void {
    const a = this.at;
    const v = this.slide;
    let left = Math.min(dt, 0.1);
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 60);
      left -= h;
      // On its wheels again it slides; in the air it only falls.
      if (this.air <= 0 && this.rise <= 0) {
        const s = Math.hypot(v.x, v.y, v.z);
        const slow = s > 0 ? Math.max(0, s - GRIP * h) / s : 0;
        v.x *= slow;
        v.y *= slow;
        v.z *= slow;
        const t = Math.abs(this.turning);
        this.turning *= t > 0 ? Math.max(0, t - (2.4 + t * 1.2) * h) / t : 0;
      } else {
        this.rise -= FALL * h;
        this.air += this.rise * h;
        this.flip += this.flipV * h;
        if (this.air <= 0) {
          this.air = 0;
          this.heaveV -= Math.min(4, -this.rise * 0.45);
          this.flip = this.flipV = 0;
          this.rise = this.rise < -2.6 ? -this.rise * 0.36 : 0;
          this.landed = true;
        }
      }
      a.x += v.x * h;
      a.y += v.y * h;
      a.z += v.z * h;
      this.turnBy(this.turning * h);
      this.onGround(query, paving);
      this.offWalls(query);
    }
    const s = Math.hypot(v.x, v.y, v.z);
    if (this.state === STATE.loose && this.air <= 0 && this.rise <= 0 && s < 0.25 && Math.abs(this.turning) < 0.2) {
      this.state = STATE.dazed;
      this.clock = 0.7 + this.hash * 0.8;
    }
    if (this.state === STATE.dazed) {
      this.clock -= dt;
      if (this.clock <= 0) this.setOff();
    }
  }

  /** Set when it came down hard; whoever makes the dust clears it. */
  landed = false;

  private turnBy(angle: number): void {
    if (angle === 0) return;
    const a = this.at;
    const c = Math.cos(angle), s = Math.sin(angle);
    // To the left: forward goes towards −right.
    const fx = a.fx * c - a.rx * s, fy = a.fy * c - a.ry * s, fz = a.fz * c - a.rz * s;
    a.fx = fx;
    a.fy = fy;
    a.fz = fz;
    square(a);
  }

  /** Onto the ground under it, standing straight. */
  private onGround(query: WorldQuery, paving: Paving): void {
    const a = this.at;
    query.groundAt(a, ground);
    // Kerbs are taken in one's stride: a toy car's wheels are round enough for them.
    const floor = ground.water || ground.radius > GROUND_RADIUS + 0.2 ? ground.radius : paving.radius(a);
    this.floor += (floor - this.floor) * (Math.abs(floor - this.floor) > 0.5 ? 1 : 0.3);
    const l = Math.hypot(a.x, a.y, a.z);
    a.ux = a.x / l;
    a.uy = a.y / l;
    a.uz = a.z / l;
    const k = this.floor / l;
    a.x *= k;
    a.y *= k;
    a.z *= k;
    // What it slides with stays level with the ground.
    const v = this.slide;
    const d = v.x * a.ux + v.y * a.uy + v.z * a.uz;
    v.x -= a.ux * d;
    v.y -= a.uy * d;
    v.z -= a.uz * d;
    square(a);
  }

  /** Two balls, one at each end, against the buildings: it bounces, and turns with it. */
  private offWalls(query: WorldQuery): void {
    const a = this.at;
    const r = this.spec.width / 2 + 0.15;
    const reach = this.spec.length / 2 - r;
    const v = this.slide;
    for (let e = -1; e <= 1; e += 2) {
      const h = r + 0.35 + this.air;
      C.x = a.x + a.fx * reach * e + a.ux * h;
      C.y = a.y + a.fy * reach * e + a.uy * h;
      C.z = a.z + a.fz * reach * e + a.uz * h;
      const n = query.collideSphere(C, r, contacts);
      for (let i = 0; i < Math.min(n, 2); i++) {
        const c = contacts[i];
        const up = c.normal.x * a.ux + c.normal.y * a.uy + c.normal.z * a.uz;
        if (Math.abs(up) > 0.7) continue;
        a.x += c.normal.x * c.depth;
        a.y += c.normal.y * c.depth;
        a.z += c.normal.z * c.depth;
        const into = v.x * c.normal.x + v.y * c.normal.y + v.z * c.normal.z;
        if (into >= 0) continue;
        v.x -= c.normal.x * into * 1.5;
        v.y -= c.normal.y * into * 1.5;
        v.z -= c.normal.z * into * 1.5;
        const side = c.normal.x * a.rx + c.normal.y * a.ry + c.normal.z * a.rz;
        this.turning = clamp(this.turning + side * e * into * 0.35, -8, 8);
        this.rock(side * into * 0.6, 0, 0);
      }
    }
  }

  /** Back to where it belongs. */
  private setOff(): void {
    const a = this.at, s = this.seat, f = this.from;
    f.x = a.x;
    f.y = a.y;
    f.z = a.z;
    f.fx = a.fx;
    f.fy = a.fy;
    f.fz = a.fz;
    const dx = s.x - a.x, dy = s.y - a.y, dz = s.z - a.z;
    const far = Math.hypot(dx, dy, dz);
    // Whichever end is nearer to it goes first.
    this.reverse = far > 0.6 && dx * a.fx + dy * a.fy + dz * a.fz < -0.2 * far ? -1 : 1;
    this.state = STATE.returning;
    this.clock = 0;
    const turn = 1 - (a.fx * s.fx + a.fy * s.fy + a.fz * s.fz);
    this.span = clamp(0.6 + far / 3.4 + turn * 0.7, 0.8, 5.5);
  }

  private goBack(dt: number): void {
    this.clock = Math.min(this.span, this.clock + dt);
    const t = this.clock / this.span;
    const e = t * t * (3 - 2 * t);
    const f = this.from, s = this.seat, a = this.at;
    const reach = Math.hypot(s.x - f.x, s.y - f.y, s.z - f.z) * 0.9 * this.reverse;
    // A curve that leaves the way it stands and arrives the way it should.
    const h10 = e * (1 - e) * (1 - e) * reach;
    const h11 = e * e * (e - 1) * reach;
    const b = e * e * (3 - 2 * e);
    a.x = f.x + (s.x - f.x) * b + f.fx * h10 + s.fx * h11;
    a.y = f.y + (s.y - f.y) * b + f.fy * h10 + s.fy * h11;
    a.z = f.z + (s.z - f.z) * b + f.fz * h10 + s.fz * h11;
    const l = Math.hypot(a.x, a.y, a.z);
    const r0 = Math.hypot(f.x, f.y, f.z), r1 = Math.hypot(s.x, s.y, s.z);
    const k = (r0 + (r1 - r0) * b) / l;
    a.x *= k;
    a.y *= k;
    a.z *= k;
    // The heading: from the old to the new, by the shorter way; dead opposite, by the left.
    let fx = f.fx + (s.fx - f.fx) * e, fy = f.fy + (s.fy - f.fy) * e, fz = f.fz + (s.fz - f.fz) * e;
    const side = e * (1 - e) * Math.max(0, -(f.fx * s.fx + f.fy * s.fy + f.fz * s.fz));
    if (side > 0) {
      fx -= s.rx * side * 2;
      fy -= s.ry * side * 2;
      fz -= s.rz * side * 2;
    }
    const n = Math.hypot(fx, fy, fz) || 1;
    a.fx = fx / n;
    a.fy = fy / n;
    a.fz = fz / n;
    a.ux = a.ux + (s.ux - a.ux) * e;
    a.uy = a.uy + (s.uy - a.uy) * e;
    a.uz = a.uz + (s.uz - a.uz) * e;
    square(a);
    if (this.clock >= this.span) {
      this.state = STATE.seated;
      copyPose(s, a);
      this.cameBack = true;
    }
  }

  /** Set when it is back in its seat; whoever minds clears it. */
  cameBack = false;

  /** What it slides with (m/s), for whoever it runs into. */
  get momentum(): { x: number; y: number; z: number } {
    return this.slide;
  }

  /** Straight back into its seat, unseen. */
  sit(): void {
    this.state = STATE.seated;
    this.air = this.rise = this.flip = this.flipV = this.turning = 0;
    this.settled = false;
  }
}

export function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}

export function copyPose(a: CarPose, b: CarPose): void {
  b.x = a.x;
  b.y = a.y;
  b.z = a.z;
  b.fx = a.fx;
  b.fy = a.fy;
  b.fz = a.fz;
  b.ux = a.ux;
  b.uy = a.uy;
  b.uz = a.uz;
  b.rx = a.rx;
  b.ry = a.ry;
  b.rz = a.rz;
}

/** Makes the frame orthonormal again: up is trusted, forward bent to it, right = forward × up. */
export function square(a: CarPose): void {
  let l = 1 / (Math.sqrt(a.ux * a.ux + a.uy * a.uy + a.uz * a.uz) || 1);
  a.ux *= l;
  a.uy *= l;
  a.uz *= l;
  const d = a.fx * a.ux + a.fy * a.uy + a.fz * a.uz;
  a.fx -= a.ux * d;
  a.fy -= a.uy * d;
  a.fz -= a.uz * d;
  l = 1 / (Math.sqrt(a.fx * a.fx + a.fy * a.fy + a.fz * a.fz) || 1);
  a.fx *= l;
  a.fy *= l;
  a.fz *= l;
  a.rx = a.fy * a.uz - a.fz * a.uy;
  a.ry = a.fz * a.ux - a.fx * a.uz;
  a.rz = a.fx * a.uy - a.fy * a.ux;
}
