/**
 * One loose thing in motion: a small rigid body with the manners of a toy. It tumbles, bounces off
 * the ground on whichever corner comes first, slides, rolls if it is made for it, runs into walls,
 * and comes to rest on a side it can lie on. Some have opinions about how they land.
 *
 * What it is not: exact. Its inertia is the same about every axis, walls see it as a ball, and the
 * ground under it is level. Nobody has ever sent a bin back over that.
 *
 * Engine-free: tests run it in Node.
 */
import type { GroundSample, RayHit, SphereContact, Vec3, WorldQuery } from '../../contracts/world';
import { GROUND_RADIUS } from '../../world/chart';
import type { Paving } from '../town';
import { PROPS, REACH, type PropSpec } from './specs';

/** Gravity for loose things (m/s²): softer than the hero's, so there is time to look. */
export const FALLING = 13;
/** Slower than this against the ground nothing bounces (m/s). */
const SOFT = 1.1;

const ground: GroundSample = { radius: 700, normal: { x: 0, y: 1, z: 0 }, water: false, surface: 'ground' };
const hit: RayHit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, distance: 0, surface: 'wall', objectId: -1 };
const contacts: SphereContact[] = Array.from({ length: 3 }, () => ({ point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, depth: 0, surface: 'wall', objectId: -1 }));
const dir = { x: 0, y: 0, z: 0 };

/** What just happened to it, for whoever makes the noise and the mess. */
export const DID = { nothing: 0, bounced: 1, splashed: 2 } as const;

export class Loose {
  on = false;
  kind = 0;
  spec: PropSpec = PROPS[0];
  version = 0;
  turn = 0;
  works = false;
  /** Where it belongs, or −1. */
  spot = -1;
  /** Belongs to the story: stays until it is taken away. */
  kept = false;
  /** The hero set it in motion, or something the hero did. */
  mine = false;
  /** What was in it is out. */
  spent = false;
  /** Counts the things that have lived in this place, so an old handle finds nobody. */
  life = 0;

  // Centre of mass, velocity, turning (rad/s).
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  wx = 0;
  wy = 0;
  wz = 0;
  /** Its frame: left, up, forward (left × up = forward). */
  lx = 1;
  ly = 0;
  lz = 0;
  ux = 0;
  uy = 1;
  uz = 0;
  fx = 0;
  fy = 0;
  fz = 1;

  awake = false;
  /** Lies, or stands, on something. */
  down = false;
  /** Seconds since it was sent off, since it was last hit, since it stopped moving. */
  age = 0;
  since = 9;
  calm = 0;
  hops = 0;
  /** In the water. */
  wet = false;
  /** Stuck in the ground by one leg. */
  planted = false;
  /** How much it trembles, and for how long it has. */
  shake = 0;
  shook = 0;
  /** How flat it is just now (share of its height; negative: stretched), and how fast that changes. */
  squash = 0;
  squashing = 0;
  /** 0…1 while it goes. */
  size = 1;
  going = false;
  /** Distance to the hero (m). */
  away = 0;
  /** The hardest knock of the last step (m/s), and what it was. */
  knock = 0;
  did: number = DID.nothing;

  /** Radius of whatever is under it. */
  floor = 700;
  private grip2 = 1;
  /** Up, where it is. */
  private nx = 0;
  private ny = 1;
  private nz = 0;

  constructor(readonly index: number) {}

  /** A thing standing with its foot at (x, y, z) in a frame of unit vectors. */
  stand(kind: number, x: number, y: number, z: number, lx: number, ly: number, lz: number, ux: number, uy: number, uz: number, fx: number, fy: number, fz: number): void {
    this.on = true;
    this.life++;
    this.kind = kind;
    const s = (this.spec = PROPS[kind]);
    this.x = x + ux * s.com;
    this.y = y + uy * s.com;
    this.z = z + uz * s.com;
    this.lx = lx;
    this.ly = ly;
    this.lz = lz;
    this.ux = ux;
    this.uy = uy;
    this.uz = uz;
    this.fx = fx;
    this.fy = fy;
    this.fz = fz;
    this.vx = this.vy = this.vz = this.wx = this.wy = this.wz = 0;
    this.version = 0;
    this.turn = 0;
    this.works = false;
    this.spot = -1;
    this.kept = this.mine = this.spent = this.going = this.wet = this.planted = this.down = false;
    this.squash = this.squashing = 0;
    this.size = 1;
    this.age = this.calm = this.hops = this.shake = this.shook = 0;
    this.since = 9;
    this.awake = true;
    this.did = DID.nothing;
    const f = s.form;
    // The mean of the three moments of inertia, per unit of mass.
    this.grip2 = 'ball' in f ? 0.4 * f.ball * f.ball : 'box' in f ? 0.222 * (f.box[0] ** 2 + f.box[1] ** 2 + f.box[2] ** 2) : 0.25 * Math.max(f.round[0], f.round[1]) ** 2 + 0.083 * f.round[2] ** 2 * 0.8;
    this.floor = Math.hypot(x, y, z);
  }

  get speed(): number {
    return Math.sqrt(this.vx * this.vx + this.vy * this.vy + this.vz * this.vz);
  }

  /** The point its model stands on, in `out`. */
  foot(out: Vec3): Vec3 {
    const c = this.spec.com;
    out.x = this.x - this.ux * c;
    out.y = this.y - this.uy * c;
    out.z = this.z - this.uz * c;
    return out;
  }

  /** Wakes it with a velocity change (m/s) and a turning to go with it. */
  kick(vx: number, vy: number, vz: number, wx: number, wy: number, wz: number): void {
    this.vx += vx;
    this.vy += vy;
    this.vz += vz;
    this.wx += wx;
    this.wy += wy;
    this.wz += wz;
    this.awake = true;
    this.planted = false;
    this.down = false;
    this.calm = 0;
    this.hops = 0;
  }

  /** One frame. `weight` 1…0 as gravity goes. */
  step(dt: number, weight: number, query: WorldQuery, paving: Paving): void {
    this.did = DID.nothing;
    this.knock = 0;
    this.age += dt;
    this.since += dt;
    if (this.shake > 0) {
      this.shook += dt;
      this.shake *= Math.exp(-2.6 * dt);
      if (this.shake < 0.004) this.shake = this.shook = 0;
    }
    if (this.squash !== 0 || this.squashing !== 0) {
      // A stiff spring, let go.
      const h = Math.min(dt, 0.02);
      this.squashing += (-1100 * this.squash - 13 * this.squashing) * h;
      this.squash = Math.max(-0.4, Math.min(0.5, this.squash + this.squashing * h));
      if (Math.abs(this.squash) < 0.004 && Math.abs(this.squashing) < 0.2) this.squash = this.squashing = 0;
    }
    if (!this.awake) return;
    const s = this.spec;
    let l = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
    const nx = (this.nx = this.x / l), ny = (this.ny = this.y / l), nz = (this.nz = this.z / l);

    // The air: gravity, its hold on light things, gliders.
    let fall = FALLING * s.fall * weight;
    let drag = s.drag + (1 - weight) * 0.5;
    const climb = this.vx * nx + this.vy * ny + this.vz * nz;
    if (s.glides && climb < 1 && !this.down) {
      // It has opened: hangs from its own canopy, swinging, and drifts.
      fall *= 0.75;
      drag = 2.6;
      const t = this.age * 2.1 + this.index;
      this.upright(dt, 7, Math.sin(t) * 0.35, Math.cos(t * 0.8) * 0.3);
      this.vx += (this.fx * Math.sin(t) + this.lx * Math.cos(t * 0.8)) * 2.4 * dt;
      this.vy += (this.fy * Math.sin(t) + this.ly * Math.cos(t * 0.8)) * 2.4 * dt;
      this.vz += (this.fz * Math.sin(t) + this.lz * Math.cos(t * 0.8)) * 2.4 * dt;
    } else if (s.fall < 0) {
      // A balloon: up it goes, its string below it.
      this.upright(dt, 9, Math.sin(this.age * 1.7) * 0.2, 0);
    }
    this.vx -= nx * fall * dt;
    this.vy -= ny * fall * dt;
    this.vz -= nz * fall * dt;
    const keep = Math.exp(-drag * dt);
    this.vx *= keep;
    this.vy *= keep;
    this.vz *= keep;
    const spin = Math.exp(-(0.12 + drag * 0.6) * dt);
    this.wx *= spin;
    this.wy *= spin;
    this.wz *= spin;

    // What is under it.
    query.groundAt(this, ground);
    const water = ground.water;
    this.floor = !water && Math.abs(ground.radius - GROUND_RADIUS) < 0.02 ? paving.radius(this) : ground.radius;
    this.walls(dt, query);

    const steps = Math.max(1, Math.min(4, Math.ceil(dt / (1 / 90))));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.z += this.vz * h;
      this.turnBy(h);
      if (water) this.swim(h);
      else this.touchGround(h);
    }
    // Round and proud is a weeble: it rocks itself upright on its heavy bottom.
    if (s.proud && 'ball' in s.form && this.down && !water && weight > 0.6 && this.vx * this.vx + this.vy * this.vy + this.vz * this.vz < 5) this.upright(dt, 14, 0, 0);
    this.square();
    if (this.knock > 1.2) this.squashing += Math.min(this.knock, 12) * s.soft * 1.15;

    l = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
    if (!(l > 0)) this.on = false;
    this.settle(dt, weight);
  }

  /** Buildings and trees: a ray ahead when it is fast, a ball round it when it is not. */
  private walls(dt: number, query: WorldQuery): void {
    const v = this.speed;
    const reach = REACH[this.kind];
    const r = Math.min(reach, 0.5) * 0.8;
    const way = v * dt;
    if (way > r * 0.6) {
      dir.x = this.vx / v;
      dir.y = this.vy / v;
      dir.z = this.vz / v;
      if (query.raycast(this, dir, way + r, hit) && hit.surface !== 'ground' && hit.surface !== 'water') {
        const n = hit.normal;
        const into = this.vx * n.x + this.vy * n.y + this.vz * n.z;
        if (into < 0) {
          this.x = hit.point.x + n.x * r;
          this.y = hit.point.y + n.y * r;
          this.z = hit.point.z + n.z * r;
          this.rebound(n.x, n.y, n.z, into);
        }
      }
    }
    const count = query.collideSphere(this, r, contacts);
    for (let i = 0; i < count; i++) {
      const c = contacts[i];
      const n = c.normal;
      const up = n.x * this.nx + n.y * this.ny + n.z * this.nz;
      if (up > 0.6) {
        // A roof, an awning, somebody's balcony: floor, for now.
        this.floor = Math.max(this.floor, Math.sqrt(c.point.x ** 2 + c.point.y ** 2 + c.point.z ** 2));
        continue;
      }
      this.x += n.x * c.depth;
      this.y += n.y * c.depth;
      this.z += n.z * c.depth;
      const into = this.vx * n.x + this.vy * n.y + this.vz * n.z;
      if (into < 0) this.rebound(n.x, n.y, n.z, into);
    }
  }

  private rebound(nx: number, ny: number, nz: number, into: number): void {
    const e = 1.25 + this.spec.bounce * 0.7;
    this.vx -= nx * into * e;
    this.vy -= ny * into * e;
    this.vz -= nz * into * e;
    // The wall takes hold of its edge: it comes off it spinning.
    const k = Math.min(9, -into) * 0.7;
    this.wx += (ny * this.nz - nz * this.ny) * k;
    this.wy += (nz * this.nx - nx * this.nz) * k;
    this.wz += (nx * this.ny - ny * this.nx) * k;
    this.report(-into);
  }

  private report(knock: number): void {
    if (knock > this.knock) this.knock = knock;
    if (knock > 1.6 && this.did === DID.nothing) this.did = DID.bounced;
  }

  /** Where its lowest corners are under the floor, the floor pushes back. */
  private touchGround(h: number): void {
    const f = this.spec.form;
    const { nx, ny, nz } = this;
    const high = this.x * nx + this.y * ny + this.z * nz - this.floor;
    if (high > REACH[this.kind] + 0.02) {
      this.down = false;
      return;
    }
    let deepest = 0;
    let touching = 0;
    const com = this.spec.com;
    if ('ball' in f) {
      // (A balloon's middle hangs far over its string: only the ball itself counts.)
      const sink = f.ball - high;
      if (sink > 0) {
        deepest = sink;
        touching = 1;
        this.push(-nx * f.ball, -ny * f.ball, -nz * f.ball);
      }
    } else if ('box' in f) {
      const [hx, hy, hz] = f.box;
      for (let i = 0; i < 8; i++) {
        const a = i & 1 ? hx : -hx, b = i & 2 ? 2 * hy - com : -com, c = i & 4 ? hz : -hz;
        const ox = this.lx * a + this.ux * b + this.fx * c, oy = this.ly * a + this.uy * b + this.fy * c, oz = this.lz * a + this.uz * b + this.fz * c;
        const sink = -(high + ox * nx + oy * ny + oz * nz);
        if (sink <= 0) continue;
        if (sink > deepest) deepest = sink;
        touching++;
        this.push(ox, oy, oz);
      }
    } else {
      const [low, top, tall] = f.round;
      // Downwards as its own middle plane sees it; standing straight there is no such direction, and any will do.
      const along = -(this.ux * nx + this.uy * ny + this.uz * nz);
      let dx = -nx - this.ux * along, dy = -ny - this.uy * along, dz = -nz - this.uz * along;
      let d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 0.02) {
        dx = this.lx;
        dy = this.ly;
        dz = this.lz;
        d = 1;
      }
      dx /= d;
      dy /= d;
      dz /= d;
      // To the side of it: down × axis.
      const sx = dy * this.uz - dz * this.uy, sy = dz * this.ux - dx * this.uz, sz = dx * this.uy - dy * this.ux;
      for (let end = 0; end < 2; end++) {
        const b = end === 0 ? -com : tall - com;
        const r = end === 0 ? low : top;
        for (let q = 0; q < 3; q++) {
          const c = q === 0 ? 1 : -0.5, k = q === 0 ? 0 : q === 1 ? 0.866 : -0.866;
          const ox = this.ux * b + (dx * c + sx * k) * r, oy = this.uy * b + (dy * c + sy * k) * r, oz = this.uz * b + (dz * c + sz * k) * r;
          const sink = -(high + ox * nx + oy * ny + oz * nz);
          if (sink <= 0) continue;
          if (sink > deepest) deepest = sink;
          touching++;
          this.push(ox, oy, oz);
        }
      }
    }
    this.down = touching > 0 || (this.down && high < REACH[this.kind]);
    if (touching === 0) return;
    this.x += nx * deepest * 0.8;
    this.y += ny * deepest * 0.8;
    this.z += nz * deepest * 0.8;
    // Rolling, and lying on something rough, costs it.
    const roll = Math.exp(-this.spec.roll * h);
    this.wx *= roll;
    this.wy *= roll;
    this.wz *= roll;
    const slow = Math.exp(-this.spec.roll * 0.5 * h);
    this.vx *= slow;
    this.vy *= slow;
    this.vz *= slow;
  }

  /** The floor's answer at a corner (offset from the middle): bounce and grip. */
  private push(ox: number, oy: number, oz: number): void {
    const { nx, ny, nz, grip2 } = this;
    // The corner's own velocity.
    const cx = this.vx + this.wy * oz - this.wz * oy, cy = this.vy + this.wz * ox - this.wx * oz, cz = this.vz + this.wx * oy - this.wy * ox;
    const into = cx * nx + cy * ny + cz * nz;
    if (into >= 0) return;
    let ax = oy * nz - oz * ny, ay = oz * nx - ox * nz, az = ox * ny - oy * nx;
    const j = (-into * (into < -SOFT ? 1 + this.spec.bounce : 1)) / (1 + (ax * ax + ay * ay + az * az) / grip2);
    this.vx += nx * j;
    this.vy += ny * j;
    this.vz += nz * j;
    this.wx += (ax * j) / grip2;
    this.wy += (ay * j) / grip2;
    this.wz += (az * j) / grip2;
    this.report(-into);
    // Along the ground.
    let tx = cx - nx * into, ty = cy - ny * into, tz = cz - nz * into;
    const t = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (t < 1e-5) return;
    tx /= t;
    ty /= t;
    tz /= t;
    ax = oy * tz - oz * ty;
    ay = oz * tx - ox * tz;
    az = ox * ty - oy * tx;
    const g = -Math.min(this.spec.grip * j, t / (1 + (ax * ax + ay * ay + az * az) / grip2));
    this.vx += tx * g;
    this.vy += ty * g;
    this.vz += tz * g;
    this.wx += (ax * g) / grip2;
    this.wy += (ay * g) / grip2;
    this.wz += (az * g) / grip2;
  }

  /** In the harbour: floats, bobbing, or goes under. */
  private swim(h: number): void {
    const { nx, ny, nz } = this;
    const deep = this.floor - (this.x * nx + this.y * ny + this.z * nz);
    if (deep < 0) return;
    if (!this.wet) {
      this.wet = true;
      this.did = DID.splashed;
    }
    const lift = this.spec.floats ? Math.min(1, deep * 5) * FALLING * 1.6 : FALLING * 0.72;
    this.vx += nx * lift * h;
    this.vy += ny * lift * h;
    this.vz += nz * lift * h;
    const k = Math.exp(-2.6 * h);
    this.vx *= k;
    this.vy *= k;
    this.vz *= k;
    this.wx *= k;
    this.wy *= k;
    this.wz *= k;
    if (this.spec.floats) this.upright(h, 5, 0, 0);
    else if (deep > 2.2) this.going = true;
  }

  /** Turns it towards standing straight, leaning by (a, b) to its left and ahead. */
  private upright(dt: number, k: number, a: number, b: number): void {
    const tx = this.nx + this.lx * a + this.fx * b, ty = this.ny + this.ly * a + this.fy * b, tz = this.nz + this.lz * a + this.fz * b;
    const cx = this.uy * tz - this.uz * ty, cy = this.uz * tx - this.ux * tz, cz = this.ux * ty - this.uy * tx;
    this.wx += (cx * k * 2.2 - this.wx * 2.4) * dt * 2;
    this.wy += (cy * k * 2.2 - this.wy * 2.4) * dt * 2;
    this.wz += (cz * k * 2.2 - this.wz * 2.4) * dt * 2;
  }

  /** Has it come to rest? And if so, is that how it wants to be seen? */
  private settle(dt: number, weight: number): void {
    const w2 = this.wx * this.wx + this.wy * this.wy + this.wz * this.wz;
    const e = this.vx * this.vx + this.vy * this.vy + this.vz * this.vz + w2 * this.grip2;
    if ((this.down || this.wet) && e < 0.09) this.calm += dt;
    else this.calm = Math.max(0, this.calm - dt * 2);
    if (this.calm < 0.3 || weight < 0.6) return;
    const straight = this.ux * this.nx + this.uy * this.ny + this.uz * this.nz;
    if (this.spec.proud && !this.wet && straight < 0.96 && this.hops < 4) {
      // Up again, in one hop.
      this.hops++;
      this.calm = 0;
      const lift = 2.4 + 0.3 * this.hops;
      const time = (2 * lift) / (FALLING * this.spec.fall);
      let ax = this.uy * this.nz - this.uz * this.ny, ay = this.uz * this.nx - this.ux * this.nz, az = this.ux * this.ny - this.uy * this.nx;
      const l = Math.hypot(ax, ay, az);
      const angle = Math.atan2(l, straight);
      if (l < 0.05) {
        ax = this.lx;
        ay = this.ly;
        az = this.lz;
      } else {
        ax /= l;
        ay /= l;
        az /= l;
      }
      this.vx = this.nx * lift;
      this.vy = this.ny * lift;
      this.vz = this.nz * lift;
      const k = (angle / time) * 1.04;
      this.wx = ax * k;
      this.wy = ay * k;
      this.wz = az * k;
      this.down = false;
      return;
    }
    if (this.wet && this.spec.floats) {
      this.calm = 0;
      return;
    }
    this.awake = false;
    this.vx = this.vy = this.vz = this.wx = this.wy = this.wz = 0;
  }

  /** Sticks in the ground where it is, leaning the way it came. */
  plant(): void {
    const { nx, ny, nz } = this;
    const v = this.speed || 1;
    // Head over: it leans on, the way it was going.
    const k = 0.35 / v;
    let ux = nx + (this.vx - nx * 0) * k, uy = ny + this.vy * k, uz = nz + this.vz * k;
    const d = (this.vx * nx + this.vy * ny + this.vz * nz) * k;
    ux -= nx * d;
    uy -= ny * d;
    uz -= nz * d;
    const l = Math.hypot(ux, uy, uz);
    this.ux = ux / l;
    this.uy = uy / l;
    this.uz = uz / l;
    this.square();
    const foot = this.floor - 0.06;
    const r = 1 / Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
    this.x = this.x * r * foot + this.ux * this.spec.com;
    this.y = this.y * r * foot + this.uy * this.spec.com;
    this.z = this.z * r * foot + this.uz * this.spec.com;
    this.vx = this.vy = this.vz = this.wx = this.wy = this.wz = 0;
    this.awake = false;
    this.planted = this.down = true;
    this.shake = 0.3;
    this.shook = 0;
  }

  private turnBy(h: number): void {
    const w = Math.sqrt(this.wx * this.wx + this.wy * this.wy + this.wz * this.wz);
    if (w < 1e-6) return;
    const fast = Math.min(1, 24 / w);
    const a = w * h * fast;
    const c = Math.cos(a), s = Math.sin(a), k = 1 - c;
    const x = this.wx / w, y = this.wy / w, z = this.wz / w;
    const m0 = c + x * x * k, m1 = x * y * k - z * s, m2 = x * z * k + y * s;
    const m3 = y * x * k + z * s, m4 = c + y * y * k, m5 = y * z * k - x * s;
    const m6 = z * x * k - y * s, m7 = z * y * k + x * s, m8 = c + z * z * k;
    const { ux, uy, uz, fx, fy, fz } = this;
    this.ux = m0 * ux + m1 * uy + m2 * uz;
    this.uy = m3 * ux + m4 * uy + m5 * uz;
    this.uz = m6 * ux + m7 * uy + m8 * uz;
    this.fx = m0 * fx + m1 * fy + m2 * fz;
    this.fy = m3 * fx + m4 * fy + m5 * fz;
    this.fz = m6 * fx + m7 * fy + m8 * fz;
    // Left = up × forward.
    this.lx = this.uy * this.fz - this.uz * this.fy;
    this.ly = this.uz * this.fx - this.ux * this.fz;
    this.lz = this.ux * this.fy - this.uy * this.fx;
  }

  private square(): void {
    let l = 1 / (Math.hypot(this.ux, this.uy, this.uz) || 1);
    this.ux *= l;
    this.uy *= l;
    this.uz *= l;
    const d = this.fx * this.ux + this.fy * this.uy + this.fz * this.uz;
    this.fx -= this.ux * d;
    this.fy -= this.uy * d;
    this.fz -= this.uz * d;
    l = 1 / (Math.hypot(this.fx, this.fy, this.fz) || 1);
    this.fx *= l;
    this.fy *= l;
    this.fz *= l;
    this.lx = this.uy * this.fz - this.uz * this.fy;
    this.ly = this.uz * this.fx - this.ux * this.fz;
    this.lz = this.ux * this.fy - this.uy * this.fx;
  }

  /** How high its lowest corner is over the floor (m); below nothing it is in it. For the tests. */
  clearance(): number {
    const r = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
    const nx = this.x / r, ny = this.y / r, nz = this.z / r;
    const f = this.spec.form, com = this.spec.com;
    const up = this.ux * nx + this.uy * ny + this.uz * nz;
    const high = r - this.floor;
    if ('ball' in f) return high - f.ball;
    if ('box' in f) {
      const [hx, hy, hz] = f.box;
      return high + (hy - com) * up - hx * Math.abs(this.lx * nx + this.ly * ny + this.lz * nz) - hy * Math.abs(up) - hz * Math.abs(this.fx * nx + this.fy * ny + this.fz * nz);
    }
    const [low, top, tall] = f.round;
    const flat = Math.sqrt(Math.max(0, 1 - up * up));
    return high + Math.min(-com * up - low * flat, (tall - com) * up - top * flat);
  }
}

