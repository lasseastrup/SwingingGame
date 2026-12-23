/**
 * Things that hang from, or stand on, somebody who moves: hats, scarves, coat tails, medals.
 *
 * The free end is one point on a spring, kept in the world's space rather than the wearer's: it lags
 * when they set off, swings on when they stop and flutters when they are thrown about, without
 * anybody having to say so. `step` reports how far it is from where it would rest, in the wearer's
 * own directions, and whoever draws the thing turns that into an angle.
 */
import type { Stand } from './rig';
import { hypot } from './hypot';

export class Dangle {
  /** How far the end is from its place (m): to the left, up and ahead. */
  l = 0;
  u = 0;
  f = 0;
  private x = 0;
  private y = 0;
  private z = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private px = 0;
  private py = 0;
  private pz = 0;
  private started = false;

  /**
   * `rate`: how fast it swings (rad/s); `damping`: 0 for ever … 1 not at all; `drag`: how much of the
   * wearer's own speed it feels as wind (0–1); `most`: how far it gets (m).
   */
  constructor(readonly rate: number, readonly damping: number, readonly drag: number, readonly most: number) {}

  /** Where its place is now (the mesh's space), and the frame of whoever wears it. */
  step(x: number, y: number, z: number, s: Stand, dt: number, cut = false): void {
    if (cut || !this.started || dt <= 0) {
      if (cut || !this.started) {
        this.x = this.px = x;
        this.y = this.py = y;
        this.z = this.pz = z;
        this.vx = this.vy = this.vz = 0;
        this.l = this.u = this.f = 0;
        this.started = true;
      }
      return;
    }
    const n = Math.max(1, Math.ceil(dt / 0.012));
    const h = dt / n;
    const ax = (x - this.px) / dt, ay = (y - this.py) / dt, az = (z - this.pz) / dt;
    const w2 = this.rate * this.rate;
    const c = 2 * this.damping * this.rate;
    const k = 1 - this.drag;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const tx = this.px + (x - this.px) * t, ty = this.py + (y - this.py) * t, tz = this.pz + (z - this.pz) * t;
      this.vx += ((tx - this.x) * w2 - c * (this.vx - ax * k)) * h;
      this.vy += ((ty - this.y) * w2 - c * (this.vy - ay * k)) * h;
      this.vz += ((tz - this.z) * w2 - c * (this.vz - az * k)) * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.z += this.vz * h;
      const dx = this.x - tx, dy = this.y - ty, dz = this.z - tz;
      const d = hypot(dx, dy, dz);
      if (d > this.most) {
        const q = this.most / d;
        this.x = tx + dx * q;
        this.y = ty + dy * q;
        this.z = tz + dz * q;
        this.vx += (ax - this.vx) * 0.5;
        this.vy += (ay - this.vy) * 0.5;
        this.vz += (az - this.vz) * 0.5;
      }
    }
    this.px = x;
    this.py = y;
    this.pz = z;
    const dx = this.x - x, dy = this.y - y, dz = this.z - z;
    this.l = dx * s.lx + dy * s.ly + dz * s.lz;
    this.u = dx * s.ux + dy * s.uy + dz * s.uz;
    this.f = dx * s.fx + dy * s.fy + dz * s.fz;
  }

  /** Give it a knock (m/s, in the wearer's directions). */
  knock(l: number, u: number, f: number, s: Stand): void {
    this.vx += s.lx * l + s.ux * u + s.fx * f;
    this.vy += s.ly * l + s.uy * u + s.fy * f;
    this.vz += s.lz * l + s.uz * u + s.fz * f;
  }
}

/** A number on a spring. */
export class Bob {
  x = 0;
  v = 0;
  constructor(readonly rate: number, readonly damping: number, start = 0) {
    this.x = start;
  }
  step(to: number, dt: number): number {
    const n = Math.max(1, Math.ceil(dt / 0.016));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((to - this.x) * this.rate * this.rate - 2 * this.damping * this.rate * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  set(x: number): void {
    this.x = x;
    this.v = 0;
  }
}
