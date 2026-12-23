/**
 * What a hydrant leaves behind: a column of water as tall as a house, for as long as the city takes to
 * notice. Fat drops on their arcs, stretched along their way, a ring of foam where they come down and
 * a wet patch that grows. Four at once; the hero may ride on any of them (`list`).
 */
import type { Vec3 } from '../../contracts/world';
import type { Decals } from '../kit/decals';
import { MARK } from '../kit/decals';
import { LOOK, type ToyBatch } from '../kit/toyBatch';

export const FOUNTAINS = 4;
export const DROPS = 34;
/** Instances one fountain needs: its drops and its foam. */
export const PER_FOUNTAIN = DROPS + 1;
const LASTS = 26;
/** How high it goes (m), and the gravity its drops fall with. */
const HIGH = 7.6;
const FALL = 13;

interface Jet {
  on: boolean;
  age: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  ex: number;
  ey: number;
  ez: number;
  gx: number;
  gy: number;
  gz: number;
}

export class Fountains {
  /** Drops of each that are drawn. */
  drops = DROPS;
  private readonly jets: Jet[] = Array.from({ length: FOUNTAINS }, () => ({ on: false, age: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, ex: 1, ey: 0, ez: 0, gx: 0, gy: 0, gz: 1 }));

  private drop = -1;
  private foam = -1;

  constructor(
    private readonly batch: ToyBatch,
    private readonly first: number,
  ) {}

  /** The batch's shapes for a drop and for the foam, once there are any. */
  dress(drop: number, foam: number): void {
    this.drop = drop;
    this.foam = foam;
  }

  get open(): number {
    let n = 0;
    for (const j of this.jets) if (j.on) n++;
    return n;
  }

  /** Water, from here on, out of the ground at (x, y, z). The oldest runs dry for it. */
  burst(x: number, y: number, z: number): void {
    let at = 0;
    for (let i = 0; i < FOUNTAINS; i++) {
      if (!this.jets[i].on) {
        at = i;
        break;
      }
      if (this.jets[i].age > this.jets[at].age) at = i;
    }
    const j = this.jets[at];
    const l = Math.hypot(x, y, z);
    j.on = true;
    j.age = 0;
    j.x = x;
    j.y = y;
    j.z = z;
    j.nx = x / l;
    j.ny = y / l;
    j.nz = z / l;
    let ex = j.ny - j.nz * 0.3, ey = -j.nx, ez = j.nx * 0.3;
    const k = 1 / Math.hypot(ex, ey, ez);
    j.ex = ex *= k;
    j.ey = ey *= k;
    j.ez = ez *= k;
    j.gx = j.ny * ez - j.nz * ey;
    j.gy = j.nz * ex - j.nx * ez;
    j.gz = j.nx * ey - j.ny * ex;
    const b = this.first + at * PER_FOUNTAIN;
    for (let i = 0; i < PER_FOUNTAIN; i++) {
      const o = (b + i) * LOOK.size;
      this.batch.look[o + LOOK.paint] = this.batch.look[o + LOOK.paint + 1] = this.batch.look[o + LOOK.paint + 2] = 1;
      this.batch.look[o + LOOK.livery] = this.batch.look[o + LOOK.plate] = -1;
    }
    this.batch.touch();
  }

  update(dt: number, marks: Decals): void {
    for (let f = 0; f < FOUNTAINS; f++) {
      const j = this.jets[f];
      if (!j.on) continue;
      j.age += dt;
      const b = this.first + f * PER_FOUNTAIN;
      if (j.age > LASTS) {
        j.on = false;
        for (let i = 0; i < PER_FOUNTAIN; i++) this.batch.show(b + i, -1);
        continue;
      }
      const p = pressure(j.age);
      // It breathes: water in old pipes does.
      const high = HIGH * p * (1 + 0.07 * Math.sin(j.age * 3.1) + 0.05 * Math.sin(j.age * 7.7));
      const v0 = Math.sqrt(2 * FALL * Math.max(0.05, high));
      const time = (2 * v0) / FALL;
      for (let i = 0; i < DROPS; i++) {
        const slot = b + i;
        const beat = j.age / time + i / DROPS;
        const round = Math.floor(beat);
        const t = (beat - round) * time;
        // Nothing has come down yet that has not gone up.
        if (i >= this.drops || t > j.age + 0.02) {
          this.batch.show(slot, -1);
          continue;
        }
        const h = hash(i * 31 + round * 57 + f * 13), q = hash(i * 17 + round * 91 + f * 7);
        const a = h * 6.283;
        // Most go nearly straight up; some lean out on purpose.
        const out = (0.35 + 1.15 * q * q) * (0.4 + 0.6 * p);
        const v = v0 * (0.8 + 0.2 * hash(i * 7 + round * 3));
        const up = v - FALL * t;
        const y = v * t - 0.5 * FALL * t * t;
        if (y < -0.05) {
          this.batch.show(slot, -1);
          continue;
        }
        const c = Math.cos(a), s = Math.sin(a);
        const rx = j.ex * c + j.gx * s, ry = j.ey * c + j.gy * s, rz = j.ez * c + j.gz * s;
        const d = out * t;
        const vl = Math.sqrt(up * up + out * out) || 1;
        // Along its way it is long, across it is round, and bigger the slower it gets.
        const ax = (j.nx * up + rx * out) / vl, ay = (j.ny * up + ry * out) / vl, az = (j.nz * up + rz * out) / vl;
        const sx = j.gx * c - j.ex * s, sy = j.gy * c - j.ey * s, sz = j.gz * c - j.ez * s;
        const fx = sy * az - sz * ay, fy = sz * ax - sx * az, fz = sx * ay - sy * ax;
        const fat = (1.25 + 0.9 * Math.min(1, t * 1.2)) * (0.75 + 0.5 * q) * Math.min(1, 0.35 + p);
        const long = fat * (1 + vl * 0.2);
        this.batch.show(slot, this.drop);
        this.batch.place(slot, j.x + j.nx * y + rx * d, j.y + j.ny * y + ry * d, j.z + j.nz * y + rz * d, sx * fat, sy * fat, sz * fat, ax * long, ay * long, az * long, fx * fat, fy * fat, fz * fat);
      }
      const ring = (0.95 + 0.12 * Math.sin(j.age * 9)) * p;
      this.batch.show(b + DROPS, ring > 0.05 ? this.foam : -1);
      const c = Math.cos(j.age * 2.3), s = Math.sin(j.age * 2.3);
      const lx = j.ex * c + j.gx * s, ly = j.ey * c + j.gy * s, lz = j.ez * c + j.gz * s;
      const fx = j.gx * c - j.ex * s, fy = j.gy * c - j.ey * s, fz = j.gz * c - j.ez * s;
      this.batch.place(b + DROPS, j.x, j.y, j.z, -lx * ring, -ly * ring, -lz * ring, j.nx * ring * 1.6, j.ny * ring * 1.6, j.nz * ring * 1.6, fx * ring, fy * ring, fz * ring);
      const wet = Math.min(3.4, 0.8 + j.age * 0.5);
      const dark = 0.42 * Math.min(1, (LASTS - j.age) * 0.5);
      marks.mark(MARK.round, j.x, j.y, j.z, j.ex, j.ey, j.ez, j.gx, j.gy, j.gz, wet, wet * 0.92, 0, 0, 0, dark);
    }
  }

  /** Feet of the ones running within `radius` (m) of `center`. */
  list(center: Readonly<Vec3>, radius: number, out: Vec3[]): number {
    let n = 0;
    for (const j of this.jets) {
      if (!j.on || n >= out.length || pressure(j.age) < 0.45) continue;
      if ((j.x - center.x) ** 2 + (j.y - center.y) ** 2 + (j.z - center.z) ** 2 > radius * radius) continue;
      const o = out[n++];
      o.x = j.x;
      o.y = j.y;
      o.z = j.z;
    }
    return n;
  }

  clear(): void {
    for (let f = 0; f < FOUNTAINS; f++) {
      this.jets[f].on = false;
      for (let i = 0; i < PER_FOUNTAIN; i++) this.batch.show(this.first + f * PER_FOUNTAIN + i, -1);
    }
  }
}

/** Up in a moment, then steady, then a sad gurgle. */
function pressure(age: number): number {
  const up = Math.min(1, age * 3.2);
  const down = Math.max(0, Math.min(1, (LASTS - age) / 3.5));
  return up * (0.08 + 0.92 * down * down * (3 - 2 * down));
}

function hash(n: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}
