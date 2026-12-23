/**
 * What comes out of things: letters, coins, petals, a lid, the news. They fly up, flutter or bounce as
 * their kind does, lie about for a while and shrink away. No two of them ever meet.
 */
import { Color } from 'three';
import type { Vec3, WorldQuery, GroundSample } from '../../contracts/world';
import { GROUND_RADIUS } from '../../world/chart';
import { LOOK, type ToyBatch } from '../kit/toyBatch';
import type { Paving } from '../town';
import { BITS, type BitKind } from './models';

interface Nature {
  /** Share of gravity, hold of the air (1/s), how far it sails from side to side (m/s). */
  fall: number;
  drag: number;
  flutter: number;
  bounce: number;
  /** Turning at the start (rad/s), and how long it is about (s). */
  spin: number;
  life: number;
}

const NATURE: Record<BitKind, Nature> = {
  lid: { fall: 0.75, drag: 0.2, flutter: 0, bounce: 0.5, spin: 13, life: 15 },
  newspaper: { fall: 0.2, drag: 1.5, flutter: 2.6, bounce: 0, spin: 2.6, life: 12 },
  letter: { fall: 0.24, drag: 1.4, flutter: 2.4, bounce: 0, spin: 5, life: 12 },
  petal: { fall: 0.15, drag: 1.8, flutter: 1.7, bounce: 0, spin: 6, life: 7 },
  coin: { fall: 1, drag: 0.05, flutter: 0, bounce: 0.55, spin: 24, life: 9 },
  drop: { fall: 1, drag: 0.05, flutter: 0, bounce: 0, spin: 0, life: 2.5 },
  peel: { fall: 0.8, drag: 0.4, flutter: 0, bounce: 0.2, spin: 8, life: 15 },
  scrap: { fall: 0.9, drag: 0.4, flutter: 0, bounce: 0.35, spin: 14, life: 8 },
  seed: { fall: 1, drag: 0.15, flutter: 0, bounce: 0.25, spin: 12, life: 7 },
  clod: { fall: 1, drag: 0.1, flutter: 0, bounce: 0.15, spin: 7, life: 8 },
  slat: { fall: 0.85, drag: 0.5, flutter: 0, bounce: 0.35, spin: 15, life: 9 },
};
const GRAVITY = 13;

interface Bit {
  on: boolean;
  kind: number;
  nature: Nature;
  age: number;
  life: number;
  size: number;
  lies: boolean;
  floor: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  ux: number;
  uy: number;
  uz: number;
  fx: number;
  fy: number;
  fz: number;
}

const colour = new Color();
const from = { x: 0, y: 0, z: 0 };
const ground: GroundSample = { radius: 700, normal: { x: 0, y: 1, z: 0 }, water: false, surface: 'ground' };

export class Bits {
  /** How many may be about at once. */
  limit: number;
  /** In the air or lying about now. */
  alive = 0;
  private readonly list: Bit[] = [];
  private next = 0;

  constructor(
    private readonly batch: ToyBatch,
    private readonly first: number,
    private readonly shapes: readonly number[],
    capacity: number,
    private readonly random: () => number,
    private readonly query: WorldQuery,
  ) {
    this.limit = capacity;
    for (let i = 0; i < capacity; i++)
      this.list.push({ on: false, kind: 0, nature: NATURE.scrap, age: 0, life: 1, size: 1, lies: false, floor: 700, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: 1 });
  }

  /**
   * `n` of a kind from round (x, y, z): thrown with (vx, vy, vz), each a little differently (`spread`,
   * m/s) and up by `lift`. The oldest make room.
   */
  burst(kind: BitKind, n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, spread: number, lift: number, hex = 0xffffff, size = 1): void {
    const r = this.random;
    const l = Math.sqrt(x * x + y * y + z * z);
    const nx = x / l, ny = y / l, nz = z / l;
    // Where the city is not paved the ground is wherever it is.
    from.x = x;
    from.y = y;
    from.z = z;
    this.query.groundAt(from, ground);
    const floor = Math.abs(ground.radius - GROUND_RADIUS) < 0.02 && !ground.water ? 0 : ground.radius;
    const nature = NATURE[kind];
    const id = BITS.indexOf(kind);
    colour.setHex(hex);
    const count = Math.max(1, Math.round((n * this.limit) / this.list.length));
    for (let i = 0; i < count; i++) {
      const slot = this.next;
      this.next = (this.next + 1) % this.limit;
      const b = this.list[slot];
      if (!b.on) this.alive++;
      b.on = true;
      b.kind = id;
      b.nature = nature;
      b.age = 0;
      b.life = nature.life * (0.75 + 0.5 * r());
      b.size = size * (0.85 + 0.3 * r());
      b.lies = false;
      b.floor = floor;
      const a = r() * 6.283, s = spread * Math.sqrt(r());
      // Two directions along the ground.
      let ex = ny - nz * 0.3, ey = -nx, ez = nx * 0.3;
      const k = 1 / (Math.sqrt(ex * ex + ey * ey + ez * ez) || 1);
      ex *= k;
      ey *= k;
      ez *= k;
      const gx = ny * ez - nz * ey, gy = nz * ex - nx * ez, gz = nx * ey - ny * ex;
      const c = Math.cos(a) * s, d = Math.sin(a) * s;
      const h = lift * (0.6 + 0.8 * r());
      b.x = x + (ex * c + gx * d) * 0.06 + nx * r() * 0.25;
      b.y = y + (ey * c + gy * d) * 0.06 + ny * r() * 0.25;
      b.z = z + (ez * c + gz * d) * 0.06 + nz * r() * 0.25;
      b.vx = vx + ex * c + gx * d + nx * h;
      b.vy = vy + ey * c + gy * d + ny * h;
      b.vz = vz + ez * c + gz * d + nz * h;
      const w = nature.spin * (0.6 + 0.8 * r());
      // A lid turns like a plate that has been thrown; the rest as they please.
      const flat = kind === 'lid' ? 0.92 : 0;
      const wa = r() * 2 - 1, wb = r() * 2 - 1, wc = r() * 2 - 1;
      const wl = w / (Math.hypot(wa, wb, wc) || 1);
      b.wx = nx * w * flat + wa * wl * (1 - flat);
      b.wy = ny * w * flat + wb * wl * (1 - flat);
      b.wz = nz * w * flat + wc * wl * (1 - flat);
      b.ux = nx;
      b.uy = ny;
      b.uz = nz;
      b.fx = ex;
      b.fy = ey;
      b.fz = ez;
      const at = this.first + slot;
      this.batch.show(at, this.shapes[id]);
      const o = at * LOOK.size;
      const look = this.batch.look;
      look[o + LOOK.paint] = colour.r;
      look[o + LOOK.paint + 1] = colour.g;
      look[o + LOOK.paint + 2] = colour.b;
      look[o + LOOK.livery] = look[o + LOOK.plate] = -1;
      this.batch.touch();
      this.draw(b, slot);
    }
  }

  update(dt: number, weight: number, paving: Paving, wind: Readonly<Vec3>): void {
    if (this.alive === 0) return;
    for (let i = 0; i < this.list.length; i++) {
      const b = this.list[i];
      if (!b.on) continue;
      b.age += dt;
      const left = b.life - b.age;
      if (left <= 0) {
        b.on = false;
        this.alive--;
        this.batch.show(this.first + i, -1);
        continue;
      }
      if (b.lies && left > 0.5) continue;
      if (!b.lies) this.fly(b, dt, weight, paving, wind);
      if (b.on) this.draw(b, i);
    }
  }

  private fly(b: Bit, dt: number, weight: number, paving: Paving, wind: Readonly<Vec3>): void {
    const o = b.nature;
    const l = Math.sqrt(b.x * b.x + b.y * b.y + b.z * b.z);
    const nx = b.x / l, ny = b.y / l, nz = b.z / l;
    const g = GRAVITY * o.fall * weight * dt;
    b.vx -= nx * g;
    b.vy -= ny * g;
    b.vz -= nz * g;
    const k = Math.exp(-(o.drag + (1 - weight) * 0.6) * dt);
    b.vx *= k;
    b.vy *= k;
    b.vz *= k;
    if (o.flutter > 0) {
      // Paper sails on its own edge, one way and then the other.
      const s = Math.sin(b.age * 5.2 + b.life * 7) * o.flutter * 2.2 * dt;
      b.vx += b.fx * s + wind.x * dt;
      b.vy += b.fy * s + wind.y * dt;
      b.vz += b.fz * s + wind.z * dt;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    turn(b, dt);
    const h = Math.sqrt(b.x * b.x + b.y * b.y + b.z * b.z);
    if (h > (b.floor || GROUND_RADIUS) + 0.4) return;
    const floor = (b.floor || paving.radius(b)) + 0.02;
    if (h > floor) return;
    if (b.kind === DROP) {
      b.life = b.age;
      return;
    }
    const up = b.vx * nx + b.vy * ny + b.vz * nz;
    const lift = floor / h;
    b.x *= lift;
    b.y *= lift;
    b.z *= lift;
    const hop = -up * o.bounce;
    const grip = o.bounce > 0 ? 0.65 : 0.2;
    b.vx = (b.vx - nx * up) * grip + nx * hop;
    b.vy = (b.vy - ny * up) * grip + ny * hop;
    b.vz = (b.vz - nz * up) * grip + nz * hop;
    b.wx *= 0.6;
    b.wy *= 0.6;
    b.wz *= 0.6;
    if (hop > 0.8) return;
    // Down, and flat on whichever face is nearer.
    b.lies = true;
    const side = b.ux * nx + b.uy * ny + b.uz * nz < 0 && b.kind !== LID ? -1 : 1;
    b.ux = nx * side;
    b.uy = ny * side;
    b.uz = nz * side;
    const d = b.fx * nx + b.fy * ny + b.fz * nz;
    b.fx -= nx * d;
    b.fy -= ny * d;
    b.fz -= nz * d;
    const fl = Math.sqrt(b.fx * b.fx + b.fy * b.fy + b.fz * b.fz);
    if (fl < 0.05) {
      // It stood on its edge: any direction along the ground will do.
      b.fx = ny;
      b.fy = -nx;
      b.fz = 0;
    }
    const q = 1 / (Math.sqrt(b.fx * b.fx + b.fy * b.fy + b.fz * b.fz) || 1);
    b.fx *= q;
    b.fy *= q;
    b.fz *= q;
    if (b.kind === LID) {
      // Its rim, not its middle, is on the ground.
      b.x += nx * 0.04;
      b.y += ny * 0.04;
      b.z += nz * 0.04;
    }
  }

  private draw(b: Bit, i: number): void {
    const grow = Math.min(1, b.age * 14) * Math.min(1, (b.life - b.age) * 2.4) * b.size;
    this.batch.place(this.first + i, b.x, b.y, b.z, b.uy * b.fz - b.uz * b.fy, b.uz * b.fx - b.ux * b.fz, b.ux * b.fy - b.uy * b.fx, b.ux, b.uy, b.uz, b.fx, b.fy, b.fz, Math.max(0.001, grow));
  }

  clear(): void {
    for (let i = 0; i < this.list.length; i++) {
      if (!this.list[i].on) continue;
      this.list[i].on = false;
      this.batch.show(this.first + i, -1);
    }
    this.alive = 0;
  }
}

const LID = BITS.indexOf('lid');
const DROP = BITS.indexOf('drop');

/** Turns a frame (up, forward) about its (wx, wy, wz) for `h` seconds, and squares it up. */
function turn(b: Bit, h: number): void {
  const w = Math.sqrt(b.wx * b.wx + b.wy * b.wy + b.wz * b.wz);
  if (w < 1e-4) return;
  const a = w * h;
  const c = Math.cos(a), s = Math.sin(a), k = 1 - c;
  const x = b.wx / w, y = b.wy / w, z = b.wz / w;
  const { ux, uy, uz, fx, fy, fz } = b;
  const du = (x * ux + y * uy + z * uz) * k, df = (x * fx + y * fy + z * fz) * k;
  b.ux = ux * c + (y * uz - z * uy) * s + x * du;
  b.uy = uy * c + (z * ux - x * uz) * s + y * du;
  b.uz = uz * c + (x * uy - y * ux) * s + z * du;
  b.fx = fx * c + (y * fz - z * fy) * s + x * df;
  b.fy = fy * c + (z * fx - x * fz) * s + y * df;
  b.fz = fz * c + (x * fy - y * fx) * s + z * df;
  const d = b.fx * b.ux + b.fy * b.uy + b.fz * b.uz;
  b.fx -= b.ux * d;
  b.fy -= b.uy * d;
  b.fz -= b.uz * d;
  const l = 1 / (Math.sqrt(b.fx * b.fx + b.fy * b.fy + b.fz * b.fz) || 1);
  b.fx *= l;
  b.fy *= l;
  b.fz *= l;
}
