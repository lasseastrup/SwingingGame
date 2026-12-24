/**
 * Out of the way. The story says where somebody stands; a car that comes through there does not care.
 * So they hop aside, stay there while it is on their spot, and walk back when it has gone: only on the
 * picture, for the story they never moved. A cow does not go aside for anybody. It jumps over things.
 */
import type { CastId } from '../../contracts/story';
import type { LifeFocus } from '../../contracts/life';
import type { Vec3 } from '../../contracts/world';

const { hypot, min, max, abs, sin, PI } = Math;

/** Between the middle of the car and the middle of them (m). The cat is on the roof. */
const ROOM: Partial<Record<CastId, number>> = { cat: 0, cow: 1.9, moon: 0, legs: 2.5 };
const BODY = 1.65;
/** They see it coming (s), and hop when it does this much or more (m/s): what a parked car does is the story's business. */
const AHEAD = 0.42;
const COMING = 2.5;
const HOP = 0.4;
const HIGH = 0.3;
/** Over a car, all four legs of it: how long it takes and how high it goes. */
const OVER = 0.95;
const VAULT = 2.5;

export class Aside {
  /** How far from their spot, planet-local metres along the ground; and of a hop, up. */
  readonly off: Vec3 = { x: 0, y: 0, z: 0 };
  hop = 0;
  /** 0 on the ground … 1 at the top of the hop. */
  air = 0;
  private readonly v: Vec3 = { x: 0, y: 0, z: 0 };
  private left = 0;
  /** It is on their spot, or about to be; and they have hopped for it. */
  private away = false;
  private hopped = false;
  private readonly room: number;
  /** Over it rather than aside. */
  private readonly over: boolean;

  constructor(who: CastId) {
    this.room = ROOM[who] ?? BODY;
    this.over = who === 'cow';
  }

  /** `cut`: they have been put somewhere else, and are there already. */
  update(dt: number, at: Vec3, up: Vec3, upright: boolean, cut: boolean, f: LifeFocus): void {
    const { off, v } = this;
    if (cut || !upright || this.room === 0) {
      off.x = off.y = off.z = v.x = v.y = v.z = this.hop = this.air = this.left = 0;
      this.away = this.hopped = false;
      return;
    }
    const c = f.position;
    let x = at.x - c.x, y = at.y - c.y, z = at.z - c.z;
    const h = x * up.x + y * up.y + z * up.z;
    let wx = 0, wy = 0, wz = 0, near = false;
    // (There are cows that float, and one that rides on the roof.)
    if (abs(h) < 1.8 && x * x + y * y + z * z < 900 && !(this.over && (f.altitude > 2 || h > -0.4))) {
      x -= up.x * h;
      y -= up.y * h;
      z -= up.z * h;
      const g = f.velocity.x * up.x + f.velocity.y * up.y + f.velocity.z * up.z;
      const vx = f.velocity.x - up.x * g, vy = f.velocity.y - up.y * g, vz = f.velocity.z - up.z * g;
      const v2 = vx * vx + vy * vy + vz * vz;
      // As near as it is going to come.
      const s = v2 > 0.01 ? min(AHEAD, max(0, (x * vx + y * vy + z * vz) / v2)) : 0;
      x -= vx * s;
      y -= vy * s;
      z -= vz * s;
      let d = hypot(x, y, z);
      if (d < this.room && (this.away || v2 > COMING * COMING)) {
        near = true;
        if (d < 0.05 && v2 > 0.01) {
          // Exactly in front of its nose: to its left.
          const l = 1 / Math.sqrt(v2);
          x = (up.y * vz - up.z * vy) * l;
          y = (up.z * vx - up.x * vz) * l;
          z = (up.x * vy - up.y * vx) * l;
          d = hypot(x, y, z);
          wx = (x / d) * this.room;
          wy = (y / d) * this.room;
          wz = (z / d) * this.room;
        } else if (d >= 0.05) {
          const k = (this.room - d) / d;
          wx = x * k;
          wy = y * k;
          wz = z * k;
        }
      }
    }
    const time = this.over ? OVER : HOP;
    if (!near) this.hopped = false;
    else if (!this.hopped && hypot(wx, wy, wz) > 0.2) {
      this.hopped = true;
      this.left = time;
    }
    this.away = near;
    if (this.over) {
      wx = wy = wz = 0;
      // Down again and it is still there: once more.
      if (this.left <= dt) this.hopped = false;
    }
    // Quickly there, back at leisure.
    const w = near ? 15 : 3.4;
    const n = max(1, Math.ceil(dt / 0.01));
    const dtn = dt / n;
    for (let i = 0; i < n; i++) {
      v.x += ((wx - off.x) * w * w - v.x * 2 * w) * dtn;
      v.y += ((wy - off.y) * w * w - v.y * 2 * w) * dtn;
      v.z += ((wz - off.z) * w * w - v.z * 2 * w) * dtn;
      off.x += v.x * dtn;
      off.y += v.y * dtn;
      off.z += v.z * dtn;
    }
    this.left = max(0, this.left - dt);
    this.air = this.left > 0 ? sin((1 - this.left / time) * PI) : 0;
    this.hop = this.air * (this.over ? VAULT : HIGH);
  }
}
