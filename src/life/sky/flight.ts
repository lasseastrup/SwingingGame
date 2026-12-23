/**
 * How the big things fly: the blimp on its round over downtown, turning left, and the hot-air
 * balloons, each over its own part of town. Both are soft: whoever lands on one, hangs from it or
 * slaps it sees it give, lean and come back, and is carried along by it exactly, because what the
 * simulation is told (contracts/life.ts, `DynamicBody`) is what is drawn, difference for difference.
 *
 * Where they may fly is measured from above once, with rays, a few at a time.
 */
import type { CityLayout, DistrictId } from '../../contracts/city';
import type { BodyRegistry, DynamicBody, LifeFocus } from '../../contracts/life';
import type { AnchorFeature, RayHit, Vec3, WorldQuery } from '../../contracts/world';
import { mixSeed, mulberry32 } from '../../core/rng';
import { GROUND_RADIUS, chartToLocal, frameAt, localToChart, newFrame, scaleAt } from '../../world/chart';
import { LOOK, type ToyBatch } from '../kit/toyBatch';
import { within } from '../town';
import { BALLOON, BLIMP } from './models';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------------------------------------
// The town from above

/** Rays start here (m over the ground): over everything. */
const SKY = 340;
const hit: RayHit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, distance: 0, surface: 'ground', objectId: -1 };
const from = { x: 0, y: 0, z: 0 };
const down = { x: 0, y: 0, z: 0 };

/** How high the highest thing over a chart point is (m). */
export function topAt(query: WorldQuery, x: number, z: number): number {
  chartToLocal(x, SKY, z, from);
  const l = Math.hypot(from.x, from.y, from.z);
  down.x = -from.x / l;
  down.y = -from.y / l;
  down.z = -from.z / l;
  return query.raycast(from, down, SKY, hit) ? Math.max(0, SKY - hit.distance) : 0;
}

const CELL = 8;
const SIDE = 62;
const EDGE = (-SIDE * CELL) / 2;

/** The roofs of the middle of town, on a grid. */
class Roofs {
  readonly top = new Float32Array(SIDE * SIDE);

  *measure(query: WorldQuery): Generator<void> {
    for (let i = 0; i < SIDE * SIDE; i++) {
      this.top[i] = topAt(query, EDGE + ((i % SIDE) + 0.5) * CELL, EDGE + (Math.floor(i / SIDE) + 0.5) * CELL);
      if (i % 64 === 63) yield;
    }
    // Spires are thinner than the grid, and just as hard.
    const found: AnchorFeature[] = Array.from({ length: 256 }, () => ({ position: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, kind: 'other', objectId: -1 }));
    const c = { x: 0, y: 0, z: 0 };
    for (let x = -210; x <= 210; x += 70) {
      for (let z = -210; z <= 210; z += 70) {
        chartToLocal(x, 150, z, c);
        const n = query.anchorFeaturesNear(c, 62, found);
        for (let i = 0; i < n; i++) {
          const p = found[i].position;
          localToChart(p.x, p.y, p.z, from);
          const k = this.cell(from.x, from.z);
          if (k >= 0) this.top[k] = Math.max(this.top[k], from.y);
        }
        yield;
      }
    }
  }

  private cell(x: number, z: number): number {
    const i = Math.floor((x - EDGE) / CELL), j = Math.floor((z - EDGE) / CELL);
    return i < 0 || j < 0 || i >= SIDE || j >= SIDE ? -1 : j * SIDE + i;
  }

  at(x: number, z: number): number {
    const k = this.cell(x, z);
    return k < 0 ? 0 : this.top[k];
  }
}

// ---------------------------------------------------------------------------------------------
// The blimp's round

/** A circle over the chart, and how high the blimp's middle is on it (m). */
export interface Course {
  x: number;
  z: number;
  r: number;
  y: number;
}

/** From its middle down to the cabin's wheels, and how much air stays under those when nobody pulls (m). */
const UNDER = 12;
const AIR = 5.5;
/** It does not come lower than this, whatever the roofs allow (VISION §6: about 170 m). */
const LEAST = 166;

/**
 * Picks the round: as low as the roofs under it allow, and past as many tall ones as possible, since
 * it is from those that somebody might reach for the ring.
 */
export function* layCourse(query: WorldQuery): Generator<void, Course> {
  const roofs = new Roofs();
  yield* roofs.measure(query);
  let best: Course = { x: 0, z: 0, r: 130, y: LEAST };
  let least = Infinity;
  const STEPS = 90;
  for (let x = -48; x <= 48; x += 16) {
    for (let z = -48; z <= 48; z += 16) {
      for (let r = 96; r <= 168; r += 12) {
        let top = 0, reach = 0;
        for (let i = 0; i < STEPS; i++) {
          const a = (i / STEPS) * TAU, c = Math.cos(a), s = Math.sin(a);
          let beside = 0;
          for (let o = -36; o <= 36; o += 9) {
            const h = roofs.at(x + c * (r + o), z - s * (r + o));
            if (Math.abs(o) <= 14) top = Math.max(top, h);
            beside = Math.max(beside, h);
          }
          if (beside > 96) reach++;
        }
        const y = Math.max(LEAST, top + UNDER + AIR);
        const cost = y - (12 * reach) / STEPS + 0.03 * Math.hypot(x, z);
        if (cost < least) {
          least = cost;
          best = { x, z, r, y };
        }
      }
      yield;
    }
  }
  // The grid may have missed a mast: once more along the way, closely.
  const turns = Math.ceil((TAU * best.r) / 3);
  let top = 0;
  for (let i = 0; i < turns; i++) {
    const a = (i / turns) * TAU;
    for (let o = -9; o <= 9; o += 3) top = Math.max(top, topAt(query, best.x + Math.cos(a) * (best.r + o), best.z - Math.sin(a) * (best.r + o)));
    if (i % 10 === 9) yield;
  }
  best.y = Math.max(best.y, top + UNDER + AIR);
  return best;
}

// ---------------------------------------------------------------------------------------------
// Something soft

/** A weight on a spring: where it wants to be, how fast it gets there and how long it takes to calm down. */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly k: number,
    private readonly c: number,
  ) {}

  step(to: number, dt: number): void {
    // Two half steps: stiff enough for the longest frame.
    const h = dt / 2;
    for (let i = 0; i < 2; i++) {
      this.v += (this.k * (to - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
  }
}

/** A box of something that flies: where its middle is in the thing's own frame (x left), and how it is rolled. */
interface Box {
  half: readonly [number, number, number];
  at: readonly [number, number, number];
  roll: number;
  grab: boolean;
}

/** Left, up, forward and the middle of something that flies. */
interface Frame {
  p: Vec3;
  l: Vec3;
  u: Vec3;
  f: Vec3;
}
const newPose = (): Frame => ({ p: { x: 0, y: 0, z: 0 }, l: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } });

/** Its boxes in the registry: all of one make, so that touching any of them is touching it. */
class Solid {
  readonly bodies: DynamicBody[];
  private fresh = true;

  constructor(
    private readonly registry: BodyRegistry,
    kind: 'blimp' | 'balloon',
    private readonly boxes: readonly Box[],
    onTouch: NonNullable<DynamicBody['onTouch']>,
  ) {
    this.bodies = boxes.map((b) => {
      const o = registry.add(kind);
      o.half = { x: b.half[0], y: b.half[1], z: b.half[2] };
      o.grab = b.grab;
      o.surface = 'roof';
      o.onTouch = onTouch;
      return o;
    });
  }

  /** Puts them where the thing is now. The first time they are simply there. */
  follow(pose: Frame, dt: number): void {
    const { p, l, u, f } = pose;
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i], o = this.bodies[i];
      const [ax, ay, az] = b.at;
      const x = p.x + l.x * ax + u.x * ay + f.x * az, y = p.y + l.y * ax + u.y * ay + f.y * az, z = p.z + l.z * ax + u.z * ay + f.z * az;
      if (this.fresh || dt <= 0) o.velocity.x = o.velocity.y = o.velocity.z = 0;
      else {
        o.velocity.x = (x - o.position.x) / dt;
        o.velocity.y = (y - o.position.y) / dt;
        o.velocity.z = (z - o.position.z) / dt;
      }
      o.position.x = x;
      o.position.y = y;
      o.position.z = z;
      const c = Math.cos(b.roll), s = Math.sin(b.roll);
      o.up.x = u.x * c + l.x * s;
      o.up.y = u.y * c + l.y * s;
      o.up.z = u.z * c + l.z * s;
      o.right.x = -(l.x * c - u.x * s);
      o.right.y = -(l.y * c - u.y * s);
      o.right.z = -(l.z * c - u.z * s);
      o.forward.x = f.x;
      o.forward.y = f.y;
      o.forward.z = f.z;
      o.active = true;
    }
    this.fresh = false;
  }

  dispose(): void {
    for (const b of this.bodies) this.registry.remove(b);
  }
}

export type Touch = 'bump' | 'land' | 'slap' | 'grab';
/** Told when somebody touches it: how, how hard (m/s), where. */
export type Told = (how: Touch, speed: number, at: Vec3) => void;

const chart = { x: 0, y: 0, z: 0 };
const axes = newFrame();
const v = { x: 0, y: 0, z: 0 };

/** `p` in the frame of `o`: left, up, forward. */
function inside(o: Frame, p: Readonly<Vec3>, out: Vec3): Vec3 {
  const x = p.x - o.p.x, y = p.y - o.p.y, z = p.z - o.p.z;
  out.x = x * o.l.x + y * o.l.y + z * o.l.z;
  out.y = x * o.u.x + y * o.u.y + z * o.u.z;
  out.z = x * o.f.x + y * o.f.y + z * o.f.z;
  return out;
}

// ---------------------------------------------------------------------------------------------
// The blimp

const { deck, gondola } = BLIMP;
/**
 * The lawn and the ring in one box, then an octagon for the hull, its core as far as nose and tail,
 * the cheeks, the cabin and the fins. No more than that: the simulation has room for 48 bodies near
 * the hero (world/bodies.ts), and the street below wants its share.
 */
const HULL: readonly Box[] = [
  { half: [deck.half, (deck.top - BLIMP.ring) / 2, deck.length], at: [0, (deck.top + BLIMP.ring) / 2, 0], roll: 0, grab: true },
  { half: [3.2, 8.2, 13.5], at: [0, 0, 0], roll: Math.PI / 4, grab: false },
  { half: [3.2, 8.2, 13.5], at: [0, 0, 0], roll: -Math.PI / 4, grab: false },
  { half: [8.2, 3.2, 14], at: [0, 0, 0], roll: 0, grab: false },
  { half: [3.6, 3.6, 20.8], at: [0, 0, 0.6], roll: 0, grab: false },
  { half: [4.7, 4.7, 3], at: [0, 0, 17], roll: 0, grab: false },
  { half: [gondola.half, (gondola.top - gondola.floor) / 2, gondola.length], at: [0, (gondola.top + gondola.floor) / 2, gondola.z], roll: 0, grab: false },
  { half: [0.5, 11.75, 4], at: [0, 0.85, -24.6], roll: 0, grab: false },
  { half: [12.2, 0.5, 4], at: [0, 0, -24.6], roll: 0, grab: false },
];

/** Metres a second: a brisk walk. It has nowhere else to be. */
const CRUISE = 5.6;

export class Blimp {
  readonly pose = newPose();
  readonly solid: Solid;
  /** Where on its round it is (rad, from the east, turning left). */
  angle: number;
  /** Somebody is on its lawn, or hangs from it. */
  ridden = false;
  held = false;
  /** How far its eyes are shut (0 wide open … 1 shut), and how long it has been startled for. */
  lid = 0.42;
  private startled = 0;
  private blink = 3;
  private time = 0;
  private readonly sink = new Spring(2.6, 1.05);
  private readonly roll = new Spring(3.2, 1.1);
  private readonly pitch = new Spring(1.7, 0.85);
  /** The carrot, sideways and to and fro. */
  private readonly swingX = new Spring(1.35, 0.16);
  private readonly swingZ = new Spring(1.35, 0.16);
  private spin = 0;
  private readonly hero = { x: 0, y: 0, z: 0 };

  constructor(
    registry: BodyRegistry,
    public course: Course,
    seed: number,
    private readonly told: Told,
  ) {
    this.angle = mulberry32(mixSeed(seed, 0xb119))() * TAU;
    this.solid = new Solid(registry, 'blimp', HULL, (how, push) => this.touch(how, push));
  }

  get body(): DynamicBody {
    return this.solid.bodies[0];
  }

  /** Something surprises it. */
  startle(seconds: number): void {
    this.startled = Math.max(this.startled, seconds);
  }

  private touch(how: Touch, push: Readonly<Vec3>): void {
    const { l, u, f } = this.pose;
    const px = push.x * l.x + push.y * l.y + push.z * l.z;
    const py = push.x * u.x + push.y * u.y + push.z * u.z;
    const pz = push.x * f.x + push.y * f.y + push.z * f.z;
    const { x, y, z } = this.hero;
    // Fifty metres of air in a bag: it gives, and it is some time before it is done giving.
    this.sink.v = clamp(this.sink.v - py * 0.13, -3, 3.4);
    this.roll.v = clamp(this.roll.v + (-py * clamp(x, -8, 8) + px * clamp(y, -8, 8)) * 0.0011, -0.12, 0.12);
    this.pitch.v = clamp(this.pitch.v + (py * clamp(z, -20, 20) - pz * clamp(y, -8, 8)) * 0.00035, -0.07, 0.07);
    this.swingX.v += (px * 0.02 + 0.12) * (how === 'grab' ? 0.5 : 1);
    this.swingZ.v += 0.1;
    this.startle(how === 'grab' ? 2.2 : 1.6);
    if (how === 'grab') this.held = true;
    this.told(how, Math.hypot(push.x, push.y, push.z), this.at);
  }
  private readonly at = { x: 0, y: 0, z: 0 };

  update(dt: number, focus: LifeFocus): void {
    this.time += dt;
    const t = this.time;
    const { pose, course, hero } = this;
    inside(pose, focus.position, hero);
    this.at.x = focus.position.x;
    this.at.y = focus.position.y;
    this.at.z = focus.position.z;
    const far = hero.x * hero.x + hero.y * hero.y + hero.z * hero.z;
    this.ridden = focus.supported && Math.abs(hero.x) < 8 && Math.abs(hero.z) < 24 && hero.y > 3 && hero.y < deck.top + 2.2;
    if (!focus.swinging || far > 90 * 90) this.held = false;

    // What weighs on it, and where.
    const load = this.ridden ? 1 : this.held ? 0.8 : 0;
    this.sink.step(load * 0.75, dt);
    this.roll.step(this.ridden ? clamp(hero.x / deck.half, -1.6, 1.6) * 0.05 : this.held ? -clamp(hero.x / 30, -1, 1) * 0.035 : 0, dt);
    this.pitch.step(this.ridden ? -clamp(hero.z / deck.length, -1.2, 1.2) * 0.04 : this.held ? -clamp(hero.z / 40, -1, 1) * 0.02 : 0, dt);
    const roll = clamp(this.roll.x, -0.13, 0.13) + 0.014 + 0.008 * Math.sin(t * 0.31);
    const pitch = clamp(this.pitch.x, -0.09, 0.09) + 0.01 * Math.sin(t * 0.23 + 1);
    const y = course.y + 0.5 * Math.sin(t * 0.43) - clamp(this.sink.x, -1.6, 3.2);

    // Along the round, to the left: over the ground by the chart, and faster up here than its shadow is down there.
    const scale = scaleAt(course.x + Math.cos(this.angle) * course.r, course.z - Math.sin(this.angle) * course.r) * (1 + y / GROUND_RADIUS);
    this.angle = (this.angle + (CRUISE * dt) / (course.r * scale)) % TAU;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    const x = course.x + c * course.r, z = course.z - s * course.r;
    chartToLocal(x, y, z, pose.p);
    frameAt(x, z, axes);
    // It follows its nose, which follows the carrot, not quite straight.
    const yaw = 0.022 * Math.sin(t * 0.37);
    const dx = -s - yaw * c, dz = -c + yaw * s;
    this.aim(dx, dz, roll, pitch);
    this.solid.follow(pose, dt);

    // The carrot swings by what the gnome's hands do.
    this.swingX.step(-roll * 0.9, dt);
    this.swingZ.step(pitch * 0.9 - 0.02, dt);
    this.spin = (this.spin + dt * 7.5) % TAU;

    this.startled -= dt;
    this.blink -= dt;
    if (this.blink < -0.16) this.blink = 2.6 + ((t * 7.77) % 1) * 5;
    const sleepy = this.blink < 0 ? 1 : 0.42 + 0.05 * Math.sin(t * 0.19);
    const lid = this.startled > 0 ? 0 : sleepy;
    // Wide open at once, sleepy again by and by.
    this.lid += (lid - this.lid) * Math.min(1, dt * (lid < this.lid ? 16 : this.blink < 0 ? 22 : 1.5));
  }

  /** Its frame from the way it goes (chart), leaning by `roll` (left side down) and `pitch` (nose up). */
  private aim(dx: number, dz: number, roll: number, pitch: number): void {
    const { l, u, f } = this.pose;
    const k = 1 / Math.hypot(dx, dz);
    const { east, up, south } = axes;
    f.x = (east.x * dx + south.x * dz) * k;
    f.y = (east.y * dx + south.y * dz) * k;
    f.z = (east.z * dx + south.z * dz) * k;
    u.x = up.x;
    u.y = up.y;
    u.z = up.z;
    lean(l, u, f, roll, pitch);
  }

  draw(batch: ToyBatch, slot: number, night: number): void {
    const { p, l, u, f } = this.pose;
    batch.place(slot, p.x, p.y, p.z, l.x, l.y, l.z, u.x, u.y, u.z, f.x, f.y, f.z, BLIMP.scale);
    const look = batch.look, k = slot * LOOK.size;
    look[k + LOOK.lid] = this.lid;
    look[k + LOOK.turn] = this.spin;
    look[k + LOOK.limb] = this.swingX.x;
    look[k + LOOK.wave] = this.swingZ.x;
    // Red lamps on the fins, as is required of anything this size: one flash a second and a half.
    look[k + LOOK.tail] = 0.25 + 1.6 * Math.max(0, 1 - 5 * (this.time % 1.5));
    look[k + LOOK.head] = 0.1 + 0.3 * night;
    look[k + LOOK.beacon] = 0.62;
    look[k + LOOK.window] = 1.1;
    batch.touch();
  }

  /** The matrix for something drawn in its frame in metres. */
  matrix(out: { elements: number[] }): void {
    const { p, l, u, f } = this.pose, e = out.elements;
    e[0] = l.x;
    e[1] = l.y;
    e[2] = l.z;
    e[4] = u.x;
    e[5] = u.y;
    e[6] = u.z;
    e[8] = f.x;
    e[9] = f.y;
    e[10] = f.z;
    e[12] = p.x;
    e[13] = p.y;
    e[14] = p.z;
    e[3] = e[7] = e[11] = 0;
    e[15] = 1;
  }

  dispose(): void {
    this.solid.dispose();
  }
}

/** Leans an upright frame (up and forward given): left side down by `roll`, nose up by `pitch`. */
function lean(l: Vec3, u: Vec3, f: Vec3, roll: number, pitch: number): void {
  // left = up × forward.
  l.x = u.y * f.z - u.z * f.y;
  l.y = u.z * f.x - u.x * f.z;
  l.z = u.x * f.y - u.y * f.x;
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const fx = f.x * cp + u.x * sp, fy = f.y * cp + u.y * sp, fz = f.z * cp + u.z * sp;
  const ux = u.x * cp - f.x * sp, uy = u.y * cp - f.y * sp, uz = u.z * cp - f.z * sp;
  f.x = fx;
  f.y = fy;
  f.z = fz;
  u.x = ux * cr + l.x * sr;
  u.y = uy * cr + l.y * sr;
  u.z = uz * cr + l.z * sr;
  l.x = l.x * cr - ux * sr;
  l.y = l.y * cr - uy * sr;
  l.z = l.z * cr - uz * sr;
}

// ---------------------------------------------------------------------------------------------
// The balloons

/** Where a balloon belongs (chart m), and how high its basket hangs there. */
export interface Mooring {
  x: number;
  z: number;
  y: number;
}

/** How far a balloon wanders about its place, and how far round it nothing may stand in its way (m). */
const WANDER = 13;
const CLEAR = 22;
const HOMES: readonly DistrictId[] = ['park', 'oldtown', 'harbour', 'residential'];

/** One balloon over each of the low parts of town, where there is room for it. */
export function* moor(layout: CityLayout, query: WorldQuery, seed: number): Generator<void, Mooring[]> {
  const r = mulberry32(mixSeed(seed, 0xba11));
  const out: Mooring[] = [];
  for (const id of HOMES) {
    const area = layout.districts.find((d) => d.id === id);
    const polygon = area?.polygons.reduce((a, b) => (Math.abs(size(a)) >= Math.abs(size(b)) ? a : b));
    if (!polygon) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of polygon) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    let best: Mooring | null = null, least = Infinity;
    for (let tries = 0; tries < 40; tries++) {
      const x = x0 + (x1 - x0) * r(), z = z0 + (z1 - z0) * r();
      if (!within(polygon, x, z) || out.some((m) => Math.hypot(m.x - x, m.z - z) < 150)) continue;
      let top = topAt(query, x, z), beside = 0;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU;
        const d = i % 2 ? CLEAR : CLEAR * 0.55;
        top = Math.max(top, topAt(query, x + Math.cos(a) * d, z + Math.sin(a) * d));
        if (i % 4 === 0) beside = Math.max(beside, topAt(query, x + Math.cos(a) * 45, z + Math.sin(a) * 45));
      }
      yield;
      // Low enough for a line from the street, high enough for a swing under it, and near something to set off from.
      const y = clamp(top + 13, 33, 52) + r() * 3;
      const cost = top + Math.max(0, top - 24) * 6 - Math.min(beside, 25) * 0.4 + Math.hypot(x, z) * 0.02;
      if (cost < least && top + 9 < y) {
        least = cost;
        best = { x, z, y };
      }
    }
    if (best) out.push(best);
  }
  return out;
}

const size = (p: readonly (readonly [number, number])[]): number => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, z0] = p[i], [x1, z1] = p[(i + 1) % p.length];
    a += x0 * z1 - x1 * z0;
  }
  return a;
};

const { height, crown, belly, from: low, to: high } = BALLOON;
/** The basket and the crown in one box, and the silk: the right way up, and for the one that is not. */
const boxesOf = (kind: number): readonly Box[] => {
  const middle = (low + high) / 2;
  return [
    { half: [crown, height / 2, crown], at: [0, height / 2, 0], roll: 0, grab: true },
    { half: [belly, (high - low) / 2, belly], at: [0, kind === 3 ? height - middle : middle, 0], roll: 0, grab: false },
  ];
};

export class Balloon {
  readonly pose = newPose();
  readonly solid: Solid;
  held = false;
  ridden = false;
  /** The flame: seconds it still burns, seconds until the next. */
  private burn = 0;
  private wait: number;
  /** How bright the silk is with it. */
  private warmth = 0.4;
  private time: number;
  private readonly east = new Spring(0.5, 0.75);
  private readonly south = new Spring(0.5, 0.75);
  private readonly sink = new Spring(2.2, 1.0);
  /** Its lean towards the east and the south. */
  private readonly leanE = new Spring(2.4, 0.55);
  private readonly leanS = new Spring(2.4, 0.55);
  private readonly hero = { x: 0, y: 0, z: 0 };
  private readonly at = { x: 0, y: 0, z: 0 };
  private readonly turn: number;

  constructor(
    registry: BodyRegistry,
    readonly home: Mooring,
    readonly kind: number,
    seed: number,
    private readonly told: Told,
  ) {
    const r = mulberry32(mixSeed(seed, 0xba00 + kind));
    this.time = r() * 200;
    this.turn = r() * TAU;
    this.wait = 2 + r() * 6;
    this.solid = new Solid(registry, 'balloon', boxesOf(kind), (how, push) => this.touch(how, push));
  }

  get flame(): boolean {
    return this.burn > 0;
  }

  private touch(how: Touch, push: Readonly<Vec3>): void {
    const { east, up, south } = axes;
    localToChart(this.pose.p.x, this.pose.p.y, this.pose.p.z, chart);
    frameAt(chart.x, chart.z, axes);
    const e = push.x * east.x + push.y * east.y + push.z * east.z;
    const s = push.x * south.x + push.y * south.y + push.z * south.z;
    const down = push.x * up.x + push.y * up.y + push.z * up.z;
    this.east.v += e * 0.3;
    this.south.v += s * 0.3;
    this.sink.v = clamp(this.sink.v - down * 0.32, -4, 7);
    // Pushed at the basket it leans back, at the crown it leans over.
    const above = this.hero.y > height / 2 ? 1 : -1;
    this.leanE.v = clamp(this.leanE.v + above * e * 0.035, -0.7, 0.7);
    this.leanS.v = clamp(this.leanS.v + above * s * 0.035, -0.7, 0.7);
    if (how === 'grab') this.held = true;
    // More fire, quickly.
    this.burn = Math.max(this.burn, 1.1);
    this.told(how, Math.hypot(push.x, push.y, push.z), this.at);
  }

  update(dt: number, focus: LifeFocus): void {
    this.time += dt;
    const t = this.time;
    const { pose, home, hero } = this;
    inside(pose, focus.position, hero);
    this.at.x = focus.position.x;
    this.at.y = focus.position.y;
    this.at.z = focus.position.z;
    const far = Math.hypot(hero.x, hero.y, hero.z);
    this.ridden = focus.supported && Math.abs(hero.x) < belly + 1 && Math.abs(hero.z) < belly + 1 && hero.y > high - 1.5 && hero.y < height + 2.5;
    if (!focus.swinging || far > 85) this.held = false;

    frameAt(home.x, home.z, axes);
    const { east, south } = axes;
    let pullE = 0, pullS = 0;
    if (this.held && far > 1) {
      // It goes where it is swung.
      const x = focus.position.x - pose.p.x, y = focus.position.y - pose.p.y, z = focus.position.z - pose.p.z;
      pullE = (x * east.x + y * east.y + z * east.z) / far;
      pullS = (x * south.x + y * south.y + z * south.z) / far;
    }
    const weight = this.held ? 1.5 : this.ridden ? 1.1 : 0;
    this.east.step(pullE * 7, dt);
    this.south.step(pullS * 7, dt);
    this.sink.step(weight, dt);
    this.leanE.step(clamp(-this.east.v * 0.035 - pullE * 0.12, -0.24, 0.24), dt);
    this.leanS.step(clamp(-this.south.v * 0.035 - pullS * 0.12, -0.24, 0.24), dt);
    // The Moon takes it up a little way, not far: it is needed.
    const lift = clamp(focus.lift, 0, 1);
    const w = t * 0.045;
    const x = home.x + Math.cos(w) * WANDER + this.east.x, z = home.z + Math.sin(w * 1.31) * WANDER * 0.8 + this.south.x;
    const y = home.y + 1.3 * Math.sin(t * 0.27) + lift * 16 - clamp(this.sink.x, -3, 6);
    chartToLocal(x, y, z, pose.p);
    frameAt(x, z, axes);
    const a = this.turn + t * 0.03;
    const c = Math.cos(a), s = Math.sin(a);
    const { l, u, f } = pose;
    for (const k of ['x', 'y', 'z'] as const) {
      f[k] = axes.east[k] * c + axes.south[k] * s;
      u[k] = axes.up[k];
    }
    // Towards the east by leanE and the south by leanS, seen from its own front.
    const le = clamp(this.leanE.x, -0.35, 0.35) + 0.012 * Math.sin(t * 0.9), ls = clamp(this.leanS.x, -0.35, 0.35) + 0.012 * Math.sin(t * 0.71);
    lean(l, u, f, le * s - ls * c, -(le * c + ls * s));
    this.solid.follow(pose, dt);

    this.burn -= dt;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.burn = 0.7 + ((t * 3.7) % 1) * 1.1;
      this.wait = this.held || this.ridden ? 2.2 : 5 + ((t * 5.3) % 1) * 8;
    }
    const lit = this.burn > 0 ? 1 : 0.42;
    this.warmth += (lit - this.warmth) * Math.min(1, dt * (lit > this.warmth ? 9 : 1.4));
  }

  draw(batch: ToyBatch, slot: number, flame: number, shape: number): void {
    const { p, l, u, f } = this.pose;
    batch.place(slot, p.x, p.y, p.z, l.x, l.y, l.z, u.x, u.y, u.z, f.x, f.y, f.z);
    const look = batch.look;
    look[slot * LOOK.size + LOOK.beacon] = this.warmth;
    // The flame stands in the mouth of the silk, which for one of them is the wrong way round.
    batch.show(flame, this.burn > 0 ? shape : -1);
    if (this.burn > 0) {
      const wild = 0.85 + 0.25 * Math.sin(this.time * 41) + 0.12 * Math.sin(this.time * 67);
      const s = this.kind === 3 ? -1 : 1, h = this.kind === 3 ? height : 0;
      batch.place(flame, p.x + u.x * h, p.y + u.y * h, p.z + u.z * h, l.x * s, l.y * s, l.z * s, u.x * s, u.y * s, u.z * s, f.x, f.y, f.z);
      look[flame * LOOK.size + LOOK.head] = wild;
    }
    batch.touch();
  }

  dispose(): void {
    this.solid.dispose();
  }
}

/** Free for whoever needs the hero's place in the frame of something that flies. */
export const insideOf = (o: { pose: Frame }, p: Readonly<Vec3>): Vec3 => inside(o.pose, p, v);
