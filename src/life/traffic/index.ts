/**
 * Traffic (contracts/life.ts, VISION §6): everything with wheels, and the harbour's boats.
 *
 * Who does what:
 * - `roads.ts` the streets as tracks to drive on, `sim.ts` how they are driven (twenty times a
 *   second), `population.ts` who comes and goes, `parking.ts` who stands at the kerb, `boats.ts`.
 * - `vehicle.ts` one vehicle's springs, what a knock does to it, and how it flies when it is driven through.
 * - Here: they are drawn (one batch, one sheet of ground marks), given bodies near the hero, and a
 *   character: they wake up, stare, honk, take offence, wave, float.
 *
 * Building it is spread over the frames after its creation (`Later`); whoever updates it before it is
 * done gets it finished on the spot.
 */
import { Color, Group } from 'three';
import type { DynamicBody, LifeContext, LifeFocus, TouchHow, TrafficSystem, VehicleKind } from '../../contracts/life';
import type { GameEvent } from '../../contracts/game';
import type { RayHit, Vec3 } from '../../contracts/world';
import { mixSeed, mulberry32 } from '../../core/rng';
import type { GameQuality, QualityTier } from '../../render/quality';
import { GROUND_RADIUS } from '../../world/chart';
import { Atlas } from '../kit/atlas';
import { KeptClear } from '../kit/clear';
import { Decals, MARK } from '../kit/decals';
import { Later } from '../kit/slices';
import { LOOK, ToyBatch, layShape } from '../kit/toyBatch';
import { toyShared } from '../kit/toyMaterial';
import { townOf, type Paving } from '../town';
import { BOARDS, BOATS, PLATES, WEAR, paintTrafficAtlas } from './art';
import { layCourses, sail, type Course } from './boats';
import { armsGeometry, vehicleGeometry, versionsOf } from './models/index';
import { layParking, type Slot } from './parking';
import { Population } from './population';
import type { Roads } from './roads';
import { TICK, TrafficSim, newPose, type Car, type CarPose } from './sim';
import { KIND, SPECS } from './specs';
import { ROLE, STATE, Vehicle, clamp, copyPose } from './vehicle';

/**
 * Moving, parked, and bodies, by tier; and how far from the hero the moving ones live (m): from the
 * street the planet hides everything farther off anyway. Bodies stay well under what the simulation
 * looks at (48, everybody's together).
 */
const CROWD: Record<QualityTier, { moving: number; parked: number; bodies: number; radius: number }> = {
  low: { moving: 18, parked: 40, bodies: 24, radius: 95 },
  medium: { moving: 26, parked: 60, bodies: 26, radius: 100 },
  high: { moving: 60, parked: 140, bodies: 34, radius: 130 },
  ultra: { moving: 70, parked: 160, bodies: 34, radius: 135 },
};
const MOVING_MAX = 72;
const PARKED_MAX = 160;
const BOATS_MAX = 5;
/** The stair of things on the way to the Moon is thirteen vehicles, and the last of them is the one that counts. */
const HIRED_MAX = 16;
const VEHICLES = MOVING_MAX + PARKED_MAX + BOATS_MAX + HIRED_MAX;
const ARMS = 40;
const BODIES_MAX = 34;
/** So many cars right here (those further off count for less) are as loud as a street gets. */
const STREET_FULL = 13;

/** Parked cars live within this of the hero (m), boats always. */
const PARKED_REACH = 230;
/** A vehicle gets a body inside the first distance and keeps it out to the second (m). */
const BODY_IN = 72;
const BODY_OUT = 96;
/** Ground marks are drawn out to here (m). */
const MARKS = 130;
/** One that was driven through is out of the hero's way, and out of the world's, while it is higher than this (m). */
const OVERHEAD = 0.45;
/** Nobody drives back into a place with the hero this near to it; and nobody has to who is farther off than UNSEEN and not in sight (m). */
const TAKEN = 5;
const UNSEEN = 26;
/**
 * And it stays out of the picture between the camera and the hero, with VIEW (m) to spare: what comes in there, or is about
 * to (this far ahead of the hero, m), is carried off to its side, to be out of it in VIEW_TIME (s), at VIEW_MOST (m/s) at the
 * most, and gets there at VIEW_PUSH (m/s²).
 */
const VIEW = 0.9;
const VIEW_AHEAD = 2.5;
const VIEW_TIME = 0.16;
const VIEW_MOST = 12;
const VIEW_PUSH = 90;
/** Down again harder than this (m/s) it is heard. */
const THUD = 2.5;
/** From here on the city starts to come off the ground. */
const LIFTED = 0.02;

/** What colours they come in, sRGB. Nobody wears the hero's. */
const COATS: Partial<Record<VehicleKind, readonly number[]>> = {
  taxi: [0x7cc4b4],
  bus: [0xd4544e, 0xd4544e, 0x2f8f8a],
  truck: [0x35577d, 0x4d7f5e, 0x6e4d80, 0xb8324c, 0x86b3d9],
  pizza: [0xc9333f],
  icecream: [0xeba6b4],
  garbage: [0x7fa67a],
  hotdog: [0xb5503f],
  limo: [0xf1ede2, 0x3f3850, 0xe59aa9],
  tractor: [0x4d7f5e, 0xa8453c, 0x35577d],
  dnv: [0xcdbf9f],
  scooter: [0xa9d5c4, 0xe0705c, 0x9fc3e3, 0xf0e6cc, 0xe9a3b1, 0x6e4d80],
  pickup: [0xa8453c, 0x35577d, 0x9db384, 0xefe4c6, 0x5a4a6e, 0x3f8f88],
  van: [0xf1ede2, 0x9fc3e3, 0x9db384, 0xe0705c, 0x35577d, 0xefe4c6, 0x3f8f88],
  boat: [0xb8324c, 0x2f8f8a, 0x35577d, 0xe0705c, 0x4d7f5e],
};
const COATS_ANY: readonly number[] = [0xd8574a, 0x2f9c95, 0x9fc3e3, 0xefe4c6, 0x9db384, 0xb8324c, 0x6e4d80, 0xe59aa9, 0x4d7f5e, 0x35577d, 0xf1ede2, 0xa8c7b8, 0xb9a6d3];

/** Who wears foam arms, once there is a reason to. The Department does not. */
const FANS = new Set<VehicleKind>(['hatchback', 'sedan', 'taxi', 'van', 'pickup', 'pizza', 'icecream']);

const colour = new Color();
const dirTo = { x: 0, y: 0, z: 0 };
const hit: RayHit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, distance: 0, surface: 'wall', objectId: -1 };
const D: CarPose = newPose();

/** Honks that are about to happen. */
interface Due {
  who: number;
  life: number;
  left: number;
  strength: number;
}

export class CityTraffic implements TrafficSystem {
  readonly root = new Group();
  readonly batch: ToyBatch;
  readonly marks: Decals;
  readonly vehicles: Vehicle[] = [];
  readonly later = new Later();
  roads!: Roads;
  sim!: TrafficSim;
  private paving!: Paving;
  people!: Population;
  readonly slots: Slot[] = [];
  readonly courses: Course[] = [];

  private readonly atlas: Atlas;
  /** The batch's shapes, by kind and version. */
  private readonly shapes: number[][] = SPECS.map(() => []);
  private armsShape = -1;
  private tier: QualityTier;
  private density = 1;
  private built = false;
  private begun = false;
  private time = 0;
  private late = 0;
  private turn = 0;
  private lift = 0;
  private fame = 0;
  private readonly random: () => number;
  /** Which vehicle stands in a parking place, or −1. */
  private owner = new Int16Array(0);
  private chooseIn = 0;
  private readonly last = { x: 0, y: 0, z: 0 };
  private readonly bins = new Int32Array(32);
  private focus: LifeFocus | null = null;

  private readonly bodies: DynamicBody[] = [];
  private readonly free: DynamicBody[] = [];
  /** Other systems' bodies near the hero: cows on the road. */
  private readonly others: DynamicBody[] = [];
  private dressed = 0;
  private readonly due: Due[] = Array.from({ length: 16 }, () => ({ who: -1, life: 0, left: 0, strength: 0 }));
  /** Seconds until anybody may honk again just for being held up. */
  private quiet = 0;
  /** How many have been driven through lately. */
  private uproar = 0;
  private readonly seen = (x: number, y: number, z: number): boolean => this.inSight(x, y, z);
  private readonly keep = (c: Car): boolean => {
    const v = this.vehicles[c.index];
    return v.state !== STATE.seated || v.touched < 8;
  };
  private readonly arrived = (c: Car, faded: boolean): void => this.welcome(c, faded);

  constructor(private readonly ctx: LifeContext) {
    this.root.name = 'traffic';
    this.tier = ctx.quality.tier;
    this.random = mulberry32(mixSeed(ctx.seed, 0x7a1f));
    const small = this.tier === 'low' || this.tier === 'medium';
    this.atlas = new Atlas(small ? 1024 : 2048, 'traffic');
    this.batch = new ToyBatch('traffic', { instances: VEHICLES + ARMS, vertices: 155000, indices: 545000, atlas: this.atlas.texture, ground: GROUND_RADIUS - 2 });
    this.marks = new Decals('traffic-marks', 460);
    this.root.add(this.batch, this.marks);
    for (let i = 0; i < VEHICLES; i++) this.vehicles.push(new Vehicle(i));
    for (let i = 0; i < BODIES_MAX; i++) {
      const b = ctx.bodies.add('vehicle');
      b.onTouch = (how, impulse) => this.touched(b, how, impulse);
      this.bodies.push(b);
      this.free.push(b);
    }
    const none = { id: -1 } as DynamicBody;
    for (let i = 0; i < 16; i++) this.others.push(none);
    this.setQuality(ctx.quality);
    this.later.add(this.build());
  }

  /** Everything that takes time, a few milliseconds at a time. */
  private *build(): Generator<void> {
    const { layout, seed, query } = this.ctx;
    const town = yield* townOf(layout, seed);
    this.roads = town.roads;
    this.paving = town.ground;
    this.sim = new TrafficSim(this.roads, MOVING_MAX, mixSeed(seed, 0x51b));
    this.sim.onHonk = (c, atHero) => {
      const v = this.vehicles[c.index];
      if (atHero) v.flash = 0;
      else if (this.quiet > 0) return;
      this.quiet = 1.5;
      this.sound(v, atHero ? 1 : 0.7);
    };
    yield;
    this.people = new Population(this.sim, this.roads, mixSeed(seed, 0x90b));
    this.applyPopulation();
    yield;
    yield* layParking(this.roads, seed, this.slots, town.works);
    this.owner = new Int16Array(this.slots.length).fill(-1);
    yield* layCourses(layout, query, seed, BOATS_MAX, this.courses);
    for (let kind = 0; kind < SPECS.length; kind++) {
      for (let v = 0; v < versionsOf(SPECS[kind].kind); v++) {
        this.shapes[kind].push(yield* layShape(this.batch, (d) => vehicleGeometry(SPECS[kind].kind, d, v)));
      }
    }
    this.armsShape = yield* layShape(this.batch, armsGeometry);
    yield* paintTrafficAtlas(this.atlas);
    this.atlas.done();
    this.built = true;
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  update(dt: number, focus: LifeFocus): void {
    if (!this.built) this.later.finish();
    dt = Math.min(dt, 0.1);
    this.focus = focus;
    this.time += dt;
    this.lift = focus.lift;
    this.fame = focus.fame;
    toyShared.night.value = focus.night;
    const p = focus.position;
    const jumped = Math.hypot(p.x - this.last.x, p.y - this.last.y, p.z - this.last.z) > 90;
    this.last.x = p.x;
    this.last.y = p.y;
    this.last.z = p.z;
    if (!this.begun || jumped) {
      this.people.fill = true;
      this.chooseIn = 0;
    }
    this.drive(dt, focus, jumped || !this.begun);
    this.chooseIn -= dt;
    if (this.chooseIn <= 0) {
      this.chooseParked(p, jumped || !this.begun);
      this.chooseIn = 0.3;
    }
    if (!this.begun) this.launchBoats();
    this.begun = true;
    this.quiet -= dt;
    this.uproar = Math.max(0, this.uproar - dt * 0.7);
    this.honkDue(dt);

    this.marks.begin();
    let armed = 0;
    for (const v of this.vehicles) {
      if (v.role === ROLE.none) continue;
      // One that has only just come has not been anywhere yet.
      const at = v.settled ? v.at : v.seat;
      v.away = Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z);
      this.live(v, dt, focus);
      if (v.role === ROLE.none) continue;
      this.draw(v, dt, focus);
      if (v.wave > 0 && v.away < 95 && armed < ARMS) this.drawArms(v, armed++);
    }
    for (let i = armed; i < ARMS; i++) this.batch.show(VEHICLES + i, -1);
    this.collide();
    this.marks.commit();
    this.batch.touch();
    this.batch.commit();
  }

  /** The simulation's ticks, and the road cars' seats between them. */
  private drive(dt: number, focus: LifeFocus, now: boolean): void {
    const sim = this.sim;
    const p = focus.position;
    // Off the ground there is no traffic, only cars.
    const driving = this.lift < 0.1;
    sim.heart.x = p.x + focus.velocity.x * 1.5;
    sim.heart.y = p.y + focus.velocity.y * 1.5;
    sim.heart.z = p.z + focus.velocity.z * 1.5;
    // The higher up, the farther one sees.
    this.people.radius = CROWD[this.tier].radius + clamp(Math.hypot(p.x, p.y, p.z) - GROUND_RADIUS - 8, 0, 60);
    if (now) {
      this.people.update(focus, this.seen, this.keep, this.arrived);
      // Let them find their distances before anybody looks.
      for (let i = 0; i < 40; i++) sim.tick();
      this.late = 0;
    } else if (driving) {
      this.late = Math.min(this.late + dt, TICK * 4);
      while (this.late >= TICK) {
        this.late -= TICK;
        this.setHazards(focus);
        sim.tick();
        if (++this.turn % 3 === 0) this.people.update(focus, this.seen, this.keep, this.arrived);
      }
    }
    const alpha = this.late / TICK;
    for (const c of sim.cars) {
      const v = this.vehicles[c.index];
      if (!c.on) {
        if (v.role === ROLE.road && !v.leaving) v.leaving = true;
        continue;
      }
      if (v.role !== ROLE.road || v.life !== c.life) this.welcome(c, false);
      sim.pose(c, alpha, v.seat);
    }
  }

  /** What else is on the road: the hero down there, vehicles that have been knocked about, livestock. */
  private setHazards(focus: LifeFocus): void {
    const sim = this.sim;
    let n = 0;
    const p = focus.position;
    // The hero rides a metre above its wheels; on a roof or over their heads it is nobody's concern.
    const high = Math.hypot(p.x, p.y, p.z) - GROUND_RADIUS - 1.02;
    if (high < 1.1 && high > -3) n = this.hazard(n, p, focus.velocity, 1.25, true, -1);
    for (const v of this.vehicles) {
      if (n >= sim.hazards.length - 6) break;
      if (v.role === ROLE.none || v.state === STATE.seated || v.air > 2) continue;
      n = this.hazard(n, v.at, v.momentum, v.spec.length * 0.42, false, v.role === ROLE.road ? v.index : -1);
    }
    const found = this.ctx.bodies.near(p, 70, this.others);
    for (let i = 0; i < found && n < sim.hazards.length; i++) {
      const b = this.others[i];
      if (b.kind !== 'cow' && b.kind !== 'person' && b.kind !== 'crate' && b.kind !== 'clamp') continue;
      if (Math.hypot(b.position.x, b.position.y, b.position.z) - b.half.y > GROUND_RADIUS + 1.6) continue;
      n = this.hazard(n, b.position, b.velocity, Math.max(b.half.x, b.half.z) + 0.2, false, -1);
    }
    sim.hazardCount = n;
  }

  private hazard(n: number, p: Readonly<Vec3>, v: Readonly<Vec3>, r: number, hero: boolean, car: number): number {
    const h = this.sim.hazards[n];
    h.x = p.x;
    h.y = p.y;
    h.z = p.z;
    h.vx = v.x;
    h.vy = v.y;
    h.vz = v.z;
    h.r = r;
    h.hero = hero;
    const look = this.focus!.cameraForward;
    h.lx = look.x;
    h.ly = look.y;
    h.lz = look.z;
    h.car = car;
    return n + 1;
  }

  /** Whether the camera could see something the size of a car there. */
  private inSight(x: number, y: number, z: number): boolean {
    const f = this.focus;
    if (!f) return false;
    const c = f.camera, w = f.cameraForward;
    const l = Math.hypot(x, y, z);
    // The middle of a car, not its tyres.
    const k = (l + 1.2) / l;
    const dx = x * k - c.x, dy = y * k - c.y, dz = z * k - c.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 6) return true;
    if ((dx * w.x + dy * w.y + dz * w.z) / d < 0.42) return false;
    dirTo.x = dx / d;
    dirTo.y = dy / d;
    dirTo.z = dz / d;
    return !this.ctx.query.raycast(c, dirTo, d - 2.5, hit);
  }

  // -------------------------------------------------------------------------------------------
  // Coming and going

  /** A car the population has put on the road. */
  private welcome(c: Car, faded: boolean): void {
    const v = this.vehicles[c.index];
    if (v.role !== ROLE.none) this.dismiss(v);
    v.reset(ROLE.road, c.kind, this.random());
    v.index = c.index;
    v.life = c.life;
    v.grown = faded ? 0 : 1;
    if (c.kind === KIND.scooter) v.version = v.hash < 0.35 ? 2 : 1;
    else v.version = Math.floor(v.hash * 0.999 * Math.max(1, this.shapes[c.kind].length));
    this.dress(v);
  }

  /** The nearest parked cars, as many as there may be. */
  private chooseParked(p: Readonly<Vec3>, now: boolean): void {
    const max = CROWD[this.tier].parked;
    const slots = this.slots;
    const bins = this.bins.fill(0);
    const step = PARKED_REACH / (bins.length - 1);
    for (const s of slots) {
      const d = Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z);
      if (d < PARKED_REACH) bins[Math.floor(d / step)]++;
    }
    let cut = 0;
    let n = 0;
    while (cut < bins.length - 1 && n + bins[cut] <= max) n += bins[cut++];
    const reach = Math.max(40, cut * step);
    const first = MOVING_MAX, end = MOVING_MAX + PARKED_MAX;
    for (let i = first; i < end; i++) {
      const v = this.vehicles[i];
      if (v.role !== ROLE.parked) continue;
      const s = slots[v.index];
      const d = Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z);
      if (d < reach + 14 || v.state !== STATE.seated || v.touched < 8) continue;
      if (now) this.dismiss(v);
      else v.leaving = true;
    }
    let next = first;
    for (let i = 0; i < slots.length; i++) {
      if (this.owner[i] >= 0) continue;
      const s = slots[i];
      if (Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) > reach || (this.kept.any && this.kept.holds(s, () => this.inSight(s.x, s.y, s.z)))) continue;
      while (next < end && this.vehicles[next].role !== ROLE.none) next++;
      if (next === end) break;
      const v = this.vehicles[next];
      v.reset(ROLE.parked, s.kind, s.hash);
      v.index = i;
      this.owner[i] = next;
      v.version = s.kind === KIND.scooter ? 0 : Math.floor(((s.hash * 7.31) % 1) * Math.max(1, this.shapes[s.kind].length));
      v.lid = 0.9;
      v.grown = now ? 1 : 0;
      const q = v.seat;
      q.x = s.x;
      q.y = s.y;
      q.z = s.z;
      q.fx = s.fx;
      q.fy = s.fy;
      q.fz = s.fz;
      q.ux = s.ux;
      q.uy = s.uy;
      q.uz = s.uz;
      q.rx = s.fy * s.uz - s.fz * s.uy;
      q.ry = s.fz * s.ux - s.fx * s.uz;
      q.rz = s.fx * s.uy - s.fy * s.ux;
      this.dress(v);
    }
  }

  private launchBoats(): void {
    this.courses.forEach((c, i) => {
      const v = this.vehicles[MOVING_MAX + PARKED_MAX + i];
      v.reset(ROLE.boat, KIND.boat, (c.phase * 1.7) % 1);
      v.index = i;
      this.dress(v);
    });
  }

  private dismiss(v: Vehicle): void {
    if (v.role === ROLE.parked && this.owner[v.index] === v.slot) this.owner[v.index] = -1;
    if (v.role !== ROLE.hired) this.dropBody(v);
    v.role = ROLE.none;
    v.life = -1;
    this.batch.show(v.slot, -1);
  }

  /** Paint, livery, plate: once, when it comes. */
  private dress(v: Vehicle): void {
    const look = this.batch.look;
    const k = v.slot * LOOK.size;
    const name = v.spec.kind;
    const coats = COATS[name] ?? COATS_ANY;
    // By turns, so that no two that stand or drive together have the same coat, or the same joke.
    const turn = v.role === ROLE.parked ? v.index : this.dressed++;
    colour.setHex(coats[(turn + (turn >> 4)) % coats.length]);
    look[k + LOOK.paint] = colour.r;
    look[k + LOOK.paint + 1] = colour.g;
    look[k + LOOK.paint + 2] = colour.b;
    const wear = (WEAR as Partial<Record<VehicleKind, readonly number[]>>)[name];
    look[k + LOOK.livery] = wear ? wear[(turn + (turn >> 3)) % wear.length] : -1;
    const names = name === 'bus' ? BOARDS.length : name === 'boat' ? BOATS.length : PLATES.length;
    const from = name === 'bus' ? PLATES.length : name === 'boat' ? PLATES.length + BOARDS.length : 0;
    look[k + LOOK.plate] = from + ((turn * 7 + (turn >> 4)) % names);
    this.batch.show(v.slot, this.shapes[v.kind][v.version] ?? -1);
  }

  // -------------------------------------------------------------------------------------------
  // One vehicle's frame

  private live(v: Vehicle, dt: number, focus: LifeFocus): void {
    if (v.leaving) {
      v.grown -= dt * 3;
      // Near by nothing shrinks away: it is out of sight, or it would not be leaving.
      if (v.grown <= 0 || v.away < 60) return this.dismiss(v);
    } else if (v.grown < 1) v.grown = Math.min(1, v.grown + dt * 1.6);
    v.touched += dt;
    v.hush -= dt;
    v.flash += dt;
    const near = v.away < 17 && focus.speed > 2;
    let dip = 0, lean = 0, forward = 0, steer = 0;
    let car: Car | null = null;
    if (v.role === ROLE.road) {
      car = this.sim.cars[v.index];
      dip = clamp(-car.a * 0.011, -0.05, 0.07);
      car.frozen = v.state !== STATE.seated;
    } else if (v.role === ROLE.boat) sail(this.courses[v.index], this.time, this.ctx.query, v.seat);
    else if (v.role === ROLE.hired) this.follow(v);
    if (v.state === STATE.dazed || v.state === STATE.returning) this.homeward(v, focus.position);
    else if (v.flung && v.away < 24) this.outOfThePicture(v, dt, focus);
    const a = v.at;
    const fx = a.fx, fy = a.fy, fz = a.fz;
    const before = v.settled;
    if (v.role !== ROLE.parked || v.state !== STATE.seated || !before || !v.still || v.awake > 0) v.move(dt, dip, 0, this.ctx.solid, this.paving);
    else v.vx = v.vy = v.vz = 0;
    if (v.landed > 0) {
      if (v.landed > THUD && v.away < MARKS) this.ctx.emit({ type: 'vehicleDown', vehicle: v.spec.kind, position: { x: a.x, y: a.y, z: a.z }, speed: v.landed });
      v.landed = 0;
    }
    if (v.state === STATE.loose || v.state === STATE.dazed) v.hazards = Math.max(v.hazards, 0.6);
    if (v.cameBack) {
      v.cameBack = false;
      v.hazards = Math.min(v.hazards, 0.4);
      // A last word.
      if (v.away < 70) this.honkSoon(v, 0.25, 0.8);
    }
    if (before && dt > 0) {
      forward = v.vx * a.fx + v.vy * a.fy + v.vz * a.fz;
      // How fast it is turning, from how its nose moved: positive to the left.
      const cx = fy * a.fz - fz * a.fy, cy = fz * a.fx - fx * a.fz, cz = fx * a.fy - fy * a.fx;
      const yaw = (cx * a.ux + cy * a.uy + cz * a.uz) / dt;
      if (v.state !== STATE.loose) steer = clamp(Math.atan((yaw * (v.spec.front + v.spec.rear)) / Math.max(1.4, Math.abs(forward))), -0.6, 0.6) * Math.sign(forward || 1);
      if (v.state === STATE.seated && v.role === ROLE.road) lean = clamp(yaw * forward * 0.0085, -0.07, 0.07);
      if (lean !== 0) v.rock(-lean * dt * 260, 0, 0);
    }
    v.steer += (steer - v.steer) * Math.min(1, dt * 9);
    v.spin = (v.spin + (forward * dt) / v.spec.wheel) % (Math.PI * 2);

    // Awake or not, and how much of the eye shows.
    v.awake -= dt;
    v.hazards -= dt;
    v.blink -= dt;
    if (v.blink < 0) v.blink = 2.2 + this.random() * 5;
    let lid = v.role === ROLE.parked ? 0.93 : 0.42 + v.hash * 0.16;
    if (v.role === ROLE.parked && near) lid = 0.45;
    if (v.awake > 0) lid = 0.08;
    if (this.lift > LIFTED) lid = 0.05;
    if (car && car.stare > 0) lid = 0;
    if (v.role === ROLE.parked && v.awake <= 0 && !near && v.lid > 0.92) lid = v.lid;
    else if (v.blink < 0.12 && v.lid < 0.9) lid = 1;
    v.lid += (lid - v.lid) * Math.min(1, dt * (lid > 0.95 ? 40 : lid < v.lid ? 14 : 3.5));

    // Arms, for those who have understood.
    const fan = this.fame > 0.85 && v.hash < 0.5 && v.role !== ROLE.boat && FANS.has(v.spec.kind);
    v.wave += ((fan ? 1 : 0) - v.wave) * Math.min(1, dt * 2.5);
    if (v.wave < 0.01) v.wave = 0;
    if (v.wave > 0) v.limb += dt * (3.6 + v.hash * 5 + (v.awake > 0 || near ? 4 : 0));
  }

  /** Back to its place: not while the hero is there, and by magic when nobody is looking. */
  private homeward(v: Vehicle, hero: Readonly<Vec3>): void {
    const { seat: s, at: a } = v;
    if (Math.hypot(s.x - hero.x, s.y - hero.y, s.z - hero.z) < TAKEN) v.linger();
    if (v.away < UNSEEN || v.role === ROLE.boat || (this.turn + v.slot) % 8 !== 0) return;
    if (!this.inSight(a.x, a.y, a.z) && !this.inSight(s.x, s.y, s.z)) v.sit();
  }

  /** A flying bus fills the screen, and for as long as it does nobody sees where they are driving. */
  private outOfThePicture(v: Vehicle, dt: number, focus: LifeFocus): void {
    const { at: a, momentum: m, spec } = v;
    const p = focus.position, c = focus.camera;
    // From the hero back to the camera, along the ground; how high the camera is over them; and to the left of that line.
    let bx = c.x - p.x, by = c.y - p.y, bz = c.z - p.z;
    const over = bx * a.ux + by * a.uy + bz * a.uz;
    bx -= a.ux * over;
    by -= a.uy * over;
    bz -= a.uz * over;
    const long = Math.hypot(bx, by, bz);
    if (long < 1 || long > 30) return;
    bx /= long;
    by /= long;
    bz /= long;
    const lx = a.uy * bz - a.uz * by, ly = a.uz * bx - a.ux * bz, lz = a.ux * by - a.uy * bx;
    const dx = a.x - p.x, dy = a.y - p.y, dz = a.z - p.z;
    const back = dx * bx + dy * by + dz * bz, off = dx * lx + dy * ly + dz * lz;
    const deep = (Math.abs(a.fx * bx + a.fy * by + a.fz * bz) * spec.length + Math.abs(a.rx * bx + a.ry * by + a.rz * bz) * spec.width) / 2;
    const wide = (Math.abs(a.fx * lx + a.fy * ly + a.fz * lz) * spec.length + Math.abs(a.rx * lx + a.ry * ly + a.rz * lz) * spec.width) / 2;
    const into = wide + VIEW - Math.abs(off);
    if (into <= 0 || back < -deep - VIEW_AHEAD || back > long + deep) return;
    // Under the line of sight it hides nothing, and nor does it over it. (On its side it is as tall as it was wide.)
    const middle = v.air + spec.height / 2;
    const tall = v.flip === 0 ? spec.height / 2 : (spec.height + Math.abs(v.flipAlong) * spec.width + Math.abs(v.flipAcross) * spec.length) / 3;
    if (middle + tall < 0.8 + over * clamp((back - deep) / long, 0, 1) || middle - tall > 1.6 + over * clamp((back + deep) / long, 0, 1)) return;
    const across = m.x * lx + m.y * ly + m.z * lz;
    const side = Math.sign(Math.abs(off) > 0.2 ? off : across) || 1;
    const more = Math.min(Math.min(VIEW_MOST, into / VIEW_TIME) - side * across, VIEW_PUSH * dt);
    if (more <= 0) return;
    m.x += lx * side * more;
    m.y += ly * side * more;
    m.z += lz * side * more;
  }

  /** A hired one is where its hirer has put its body. */
  private follow(v: Vehicle): void {
    const b = v.body!;
    const s = v.seat;
    const h = b.half.y;
    s.fx = b.forward.x;
    s.fy = b.forward.y;
    s.fz = b.forward.z;
    s.ux = b.up.x;
    s.uy = b.up.y;
    s.uz = b.up.z;
    s.rx = b.right.x;
    s.ry = b.right.y;
    s.rz = b.right.z;
    s.x = b.position.x - b.up.x * h;
    s.y = b.position.y - b.up.y * h;
    s.z = b.position.z - b.up.z * h;
  }

  /** Where it floats when the Moon pulls: up, adrift, and slowly head over heels. */
  private float(v: Vehicle, dt: number, d: CarPose): void {
    const L = this.lift;
    const h = v.hash;
    // A third of them hang low, where a climb begins; the rest are strewn all the way up.
    const q = (h * 7.77) % 1;
    const high = q < 0.35 ? 4 + q * 26 : 13 + (q - 0.35) * 105;
    const e = L * L * (3 - 2 * L);
    const rise = e * high + Math.min(1, L * 6) * (0.35 + 0.25 * Math.sin(this.time * 0.8 + h * 40));
    const drift = e * 6.5;
    const side = Math.sin(this.time * 0.09 + h * 90) * drift, ahead = Math.cos(this.time * 0.075 + h * 50) * drift;
    v.tumble += dt * L * L * (0.14 + 0.2 * ((h * 3.3) % 1));
    if (L < 0.3) {
      // Coming down it finds its feet again.
      const round = Math.PI * 2;
      const upright = Math.round(v.tumble / round) * round;
      v.tumble += clamp(upright - v.tumble, -1.6 * dt, 1.6 * dt);
    }
    d.x += d.ux * rise + d.rx * side + d.fx * ahead;
    d.y += d.uy * rise + d.ry * side + d.fy * ahead;
    d.z += d.uz * rise + d.rz * side + d.fz * ahead;
    if (v.tumble !== 0) {
      // About an axis of its own between its nose and its door, through its middle.
      const w = (h * 5.1) % 1;
      const m = v.spec.height / 2;
      const cx = Math.cos(w * 2.4), sx = Math.sin(w * 2.4);
      const ax = d.fx * cx + d.rx * sx, ay = d.fy * cx + d.ry * sx, az = d.fz * cx + d.rz * sx;
      const mx = d.x + d.ux * m, my = d.y + d.uy * m, mz = d.z + d.uz * m;
      turnAbout(d, ax, ay, az, v.tumble);
      d.x = mx - d.ux * m;
      d.y = my - d.uy * m;
      d.z = mz - d.uz * m;
    }
  }

  private draw(v: Vehicle, dt: number, focus: LifeFocus): void {
    copyPose(v.at, D);
    let clear = v.air + Math.max(0, v.heave);
    if (v.air > 0) {
      D.x += D.ux * v.air;
      D.y += D.uy * v.air;
      D.z += D.uz * v.air;
    }
    if (this.lift > LIFTED && v.role !== ROLE.hired) {
      this.float(v, dt, D);
      clear += Math.hypot(D.x, D.y, D.z) - Math.hypot(v.at.x, v.at.y, v.at.z);
    } else v.tumble = 0;
    // The body is where the vehicle is, whatever the springs and the barrel rolls do.
    if (v.role !== ROLE.hired) this.carry(v, dt);
    if (v.flip !== 0) {
      const m = v.spec.height / 2;
      const mx = D.x + D.ux * m, my = D.y + D.uy * m, mz = D.z + D.uz * m;
      const c = v.flipAlong, s = v.flipAcross;
      turnAbout(D, D.fx * c + D.rx * s, D.fy * c + D.ry * s, D.fz * c + D.rz * s, v.flip);
      D.x = mx - D.ux * m;
      D.y = my - D.uy * m;
      D.z = mz - D.uz * m;
    }
    const g = v.grown;
    this.batch.place(v.slot, D.x, D.y, D.z, -D.rx, -D.ry, -D.rz, D.ux, D.uy, D.uz, D.fx, D.fy, D.fz, g < 1 ? 0.001 + g * g * (3 - 2 * g) : 1);

    const look = this.batch.look;
    const k = v.slot * LOOK.size;
    const night = focus.night;
    const driving = v.role === ROLE.road || v.role === ROLE.hired;
    const car = v.role === ROLE.road ? this.sim.cars[v.index] : null;
    const on = driving || v.role === ROLE.boat ? clamp((night - 0.25) * 4, 0, 1) : 0;
    // Two quick flashes at whoever is in the way.
    const flash = v.flash < 0.5 && v.flash % 0.24 < 0.13 ? 1.5 : 0;
    v.head = Math.max(on, flash);
    const brakes = car && car.braking && v.state === STATE.seated ? 1 : 0;
    v.tail += (Math.max(on * 0.42, brakes) - v.tail) * Math.min(1, dt * 14);
    const beat = (this.time * 1.45 + v.hash) % 1 < 0.5 ? 1 : 0;
    const which = car && v.hazards <= 0 && this.lift < 0.1 ? this.sim.indicating(car) : 0;
    const both = v.hazards > 0 || (car && car.stare > 0) ? beat : 0;
    look[k + LOOK.head] = v.head;
    look[k + LOOK.tail] = v.tail;
    look[k + LOOK.left] = which < 0 ? beat : both;
    look[k + LOOK.right] = which > 0 ? beat : both;
    look[k + LOOK.spin] = v.spin;
    look[k + LOOK.steer] = v.steer;
    look[k + LOOK.lid] = v.lid;
    look[k + LOOK.roll] = v.roll;
    look[k + LOOK.pitch] = v.pitch;
    look[k + LOOK.heave] = v.heave;
    const kind = v.spec.kind;
    // The Department's lamp comes on when it has seen something. It has usually seen something.
    const beacon = kind === 'garbage' || (kind === 'dnv' && (v.away < 45 || v.awake > 0)) ? 1 : 0;
    look[k + LOOK.beacon] = beacon && driving ? Math.max(0, Math.sin(this.time * 7 + v.hash * 6)) ** 3 : 0;
    look[k + LOOK.window] = driving || v.role === ROLE.boat ? 1 : v.awake > 0 ? 0.6 : 0;
    if (v.away < MARKS) this.markGround(v, clear, on);
  }

  /** The shade under it and the light before it. */
  private markGround(v: Vehicle, clear: number, on: number): void {
    const a = v.at;
    if (v.role === ROLE.boat) return;
    const far = clamp((MARKS - v.away) / 30, 0, 1) * v.grown;
    const s = v.spec;
    const shade = 0.62 * far * clamp(1 - clear / 5, 0, 1);
    if (shade > 0.02) this.marks.mark(MARK.box, a.x, a.y, a.z, a.rx, a.ry, a.rz, a.fx, a.fy, a.fz, s.width / 2 + 0.34 + clear * 0.2, s.length / 2 + 0.36 + clear * 0.2, 0, 0, 0, shade);
    const lamp = Math.max(on, v.head > 1 ? 0.6 : 0) * far * clamp(1 - clear / 3, 0, 1);
    if (lamp <= 0.02) return;
    const reach = s.kind === 'scooter' ? 4 : 5.6;
    const mid = s.length / 2 + reach - 0.35;
    this.marks.mark(MARK.beams, a.x + a.fx * mid, a.y + a.fy * mid, a.z + a.fz * mid, a.rx, a.ry, a.rz, a.fx, a.fy, a.fz, s.width * 1.5, reach, 0.3 * lamp, 0.225 * lamp, 0.125 * lamp, 0);
    const back = s.length / 2 + 0.7;
    const red = v.tail * far * 0.16;
    this.marks.mark(MARK.glow, a.x - a.fx * back, a.y - a.fy * back, a.z - a.fz * back, a.rx, a.ry, a.rz, a.fx, a.fy, a.fz, s.width * 0.95, 1.5, red, red * 0.06, red * 0.03, 0);
  }

  private drawArms(v: Vehicle, i: number): void {
    const slot = VEHICLES + i;
    const s = v.spec;
    // Worn out of the front windows, however high those are.
    const scale = s.width / 1.62;
    const up = Math.max(0, s.height * 0.72 - 1.08 * scale);
    const fore = s.kind === 'van' || s.kind === 'icecream' || s.kind === 'pizza' ? s.length * 0.16 : s.kind === 'pickup' ? 0.3 : 0.05;
    this.batch.show(slot, this.armsShape);
    this.batch.place(slot, D.x + D.ux * up + D.fx * fore, D.y + D.uy * up + D.fy * fore, D.z + D.uz * up + D.fz * fore, -D.rx, -D.ry, -D.rz, D.ux, D.uy, D.uz, D.fx, D.fy, D.fz, scale * (0.2 + 0.8 * v.wave) * v.grown);
    const look = this.batch.look;
    const k = slot * LOOK.size;
    look[k + LOOK.limb] = v.limb;
    look[k + LOOK.wave] = 0.55 + 0.45 * Math.min(1, v.wave + (v.awake > 0 ? 0.4 : 0));
    look[k + LOOK.roll] = v.roll;
    look[k + LOOK.pitch] = v.pitch;
    look[k + LOOK.heave] = v.heave;
    look[k + LOOK.livery] = look[k + LOOK.plate] = -1;
  }

  // -------------------------------------------------------------------------------------------
  // Bodies

  /** Gives it a body near the hero, and writes there where it is: `D`, as drawn but for the springs. */
  private carry(v: Vehicle, dt: number): void {
    if (v.body) {
      if ((v.away > BODY_OUT && v.touched > 3) || v.grown < 0.5) return this.dropBody(v);
    } else {
      if (v.away > BODY_IN || v.grown < 1) return;
      const b = this.takeBody(v);
      if (!b) return;
      v.body = b;
      b.kind = v.role === ROLE.boat ? 'boat' : 'vehicle';
      b.tag = v.slot;
      b.half.x = v.spec.width / 2;
      b.half.y = v.spec.height / 2;
      b.half.z = v.spec.length / 2;
      b.solid = true;
      b.grab = true;
      b.mass = v.spec.mass;
      b.surface = 'prop';
      b.active = true;
      b.velocity.x = v.vx;
      b.velocity.y = v.vy;
      b.velocity.z = v.vz;
      this.writeBody(b, v);
      return;
    }
    const b = v.body;
    const ox = b.position.x, oy = b.position.y, oz = b.position.z;
    this.writeBody(b, v);
    if (dt > 0) {
      // As it is drawn, turns and hops and all: whoever rides on it is carried by this.
      b.velocity.x = (b.position.x - ox) / dt;
      b.velocity.y = (b.position.y - oy) / dt;
      b.velocity.z = (b.position.z - oz) / dt;
    }
  }

  private writeBody(b: DynamicBody, v: Vehicle): void {
    b.solid = !(v.flung && v.air > OVERHEAD);
    const h = v.spec.height / 2;
    b.position.x = D.x + D.ux * h;
    b.position.y = D.y + D.uy * h;
    b.position.z = D.z + D.uz * h;
    b.right.x = D.rx;
    b.right.y = D.ry;
    b.right.z = D.rz;
    b.up.x = D.ux;
    b.up.y = D.uy;
    b.up.z = D.uz;
    b.forward.x = D.fx;
    b.forward.y = D.fy;
    b.forward.z = D.fz;
  }

  /** A free one, or that of somebody a good deal farther off. */
  private takeBody(v: Vehicle): DynamicBody | null {
    const spare = BODIES_MAX - CROWD[this.tier].bodies;
    if (this.free.length > spare) return this.free.pop()!;
    let far: Vehicle | null = null;
    for (const o of this.vehicles) if (o.body && o.role !== ROLE.hired && o.touched > 3 && o.away > v.away + 14 && (!far || o.away > far.away)) far = o;
    if (!far) return null;
    this.dropBody(far);
    return this.free.pop() ?? null;
  }

  private dropBody(v: Vehicle): void {
    const b = v.body;
    if (!b) return;
    b.active = false;
    b.velocity.x = b.velocity.y = b.velocity.z = 0;
    b.tag = -1;
    v.body = null;
    this.free.push(b);
  }

  // -------------------------------------------------------------------------------------------
  // Being run into

  private touched(b: DynamicBody, how: TouchHow, impulse: Vec3): void {
    const v = this.vehicles[b.tag];
    if (!v || v.body !== b) return;
    const f = this.focus;
    const speed = Math.hypot(impulse.x, impulse.y, impulse.z);
    const known = v.touched < 1.2;
    v.touched = 0;
    v.awake = Math.max(v.awake, how === 'grab' ? 1.6 : 2.6);
    const at = f ? f.position : v.at;
    if (how === 'grab') {
      v.rock((this.random() - 0.5) * 5, 2, -1.5);
      if (!known && this.random() < 0.4) this.honkSoon(v, 0.2, 0.6);
    } else if (how === 'land') {
      v.rock((this.random() - 0.5) * 3, -Math.min(speed, 14) * 0.95, (this.random() - 0.5) * 3);
      if (speed > 5) {
        this.sound(v, 0.8);
        v.hazards = Math.max(v.hazards, 1.4);
      }
    } else if (how === 'crash') {
      v.fling(impulse.x, impulse.y, impulse.z, at.x, at.y, at.z);
      v.hazards = Math.max(v.hazards, 3.2);
      // First it flies, then it has an opinion; one that was asleep goes off like the alarm it is. The street joins in for
      // the first of them: by the fifth it has understood.
      this.honkSoon(v, 0.12, 1);
      if (v.role === ROLE.parked) for (let i = 1; i < (this.uproar > 2 ? 2 : 4); i++) this.honkSoon(v, 0.12 + i * 0.42, 0.7);
      if (speed > 14 && this.uproar < 1) this.chord(v, 2);
      this.uproar++;
    } else if (how === 'glance') {
      v.comeOff(impulse.x, impulse.y, impulse.z, at.x, at.y, at.z);
      v.hazards = Math.max(v.hazards, 2);
      this.sound(v, 0.8);
    } else {
      // A slap is a flick of the wrist, but what a wrist.
      const k = how === 'slap' ? 1.25 : 1;
      const loose = v.shove(impulse.x * k, impulse.y * k, impulse.z * k, at.x, at.y, at.z);
      v.hazards = Math.max(v.hazards, loose ? 3.2 : 2);
      this.sound(v, 1);
      if (v.role === ROLE.parked) for (let i = 1; i < 4; i++) this.honkSoon(v, i * 0.42, 0.7);
      if (how === 'slap' || speed > 9) this.chord(v, how === 'slap' ? 3 : 2);
    }
    this.ctx.emit({ type: 'vehicleHit', vehicle: v.spec.kind, position: { x: b.position.x, y: b.position.y, z: b.position.z }, speed, how });
  }

  push(bodyId: number, impulse: Vec3, point: Vec3): void {
    const v = this.vehicleOf(bodyId);
    if (!v) return;
    v.touched = 0;
    v.awake = Math.max(v.awake, 2.6);
    if (v.shove(impulse.x, impulse.y, impulse.z, point.x, point.y, point.z)) {
      v.hazards = Math.max(v.hazards, 3);
      this.sound(v, 0.9);
    }
  }

  private vehicleOf(bodyId: number): Vehicle | null {
    for (const v of this.vehicles) if (v.body && v.body.id === bodyId) return v;
    return null;
  }

  /** The loose ones run into the others, who then are loose too, as a rule. */
  private collide(): void {
    for (const v of this.vehicles) {
      if (v.role === ROLE.none || v.state !== STATE.loose || v.air > 1.6) continue;
      const a = v.at;
      const m = v.momentum;
      const r = v.spec.width / 2 + 0.05;
      const reach = v.spec.length / 2 - r;
      for (const o of this.vehicles) {
        if (o === v || o.role === ROLE.none || o.role === ROLE.boat || o.air > 1.6) continue;
        const b = o.at;
        const near = v.spec.length / 2 + o.spec.length / 2 + 0.4;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        if (dx * dx + dy * dy + dz * dz > near * near) continue;
        const q = o.spec.width / 2 + 0.05;
        const long = o.spec.length / 2 - q;
        for (let e = -1; e <= 1; e += 2) {
          // The ball at this end of it against the capsule the other one is.
          const px = a.x + a.fx * reach * e, py = a.y + a.fy * reach * e, pz = a.z + a.fz * reach * e;
          const t = clamp((px - b.x) * b.fx + (py - b.y) * b.fy + (pz - b.z) * b.fz, -long, long);
          const cx = b.x + b.fx * t, cy = b.y + b.fy * t, cz = b.z + b.fz * t;
          let nx = cx - px, ny = cy - py, nz = cz - pz;
          const d = Math.hypot(nx, ny, nz);
          if (d > r + q || d < 1e-3) continue;
          nx /= d;
          ny /= d;
          nz /= d;
          const apart = r + q - d;
          a.x -= nx * apart * 0.6;
          a.y -= ny * apart * 0.6;
          a.z -= nz * apart * 0.6;
          const w = o.state === STATE.loose ? o.momentum : ZERO;
          const into = (m.x - w.x) * nx + (m.y - w.y) * ny + (m.z - w.z) * nz;
          if (into < 0.6) continue;
          // Bumper cars: most of it is handed on.
          const mine = v.spec.mass ** 0.8, theirs = o.spec.mass ** 0.8;
          const give = (1.55 * into * mine) / (mine + theirs);
          const k = give * theirs;
          o.shove(nx * k, ny * k, nz * k, px + nx * r, py + ny * r, pz + nz * r);
          // (What the hero has sent flying clears the way for them, and is not stopped by the next in the queue.)
          const back = ((v.flung ? 0.6 : 1.55) * into * theirs) / (mine + theirs);
          m.x -= nx * back;
          m.y -= ny * back;
          m.z -= nz * back;
          v.rock(-(nx * a.rx + ny * a.ry + nz * a.rz) * -into * 0.5, into * 0.1, 0);
          o.awake = Math.max(o.awake, 2.5);
          o.hazards = Math.max(o.hazards, 2.4);
          this.honkSoon(o, 0.05 + this.random() * 0.2, 0.9);
        }
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Horns

  hurtling(each: (at: Readonly<Vec3>, velocity: Readonly<Vec3>) => void): void {
    for (const v of this.vehicles) {
      if (v.role === ROLE.none || v.role === ROLE.boat || v.state !== STATE.loose || v.air > 2.2) continue;
      const m = v.momentum;
      if (m.x * m.x + m.y * m.y + m.z * m.z > 16) each(v.at, m);
    }
  }

  honk(bodyId: number): void {
    const v = this.vehicleOf(bodyId);
    if (!v) return;
    this.sound(v, 1);
    this.chord(v, 2);
  }

  /** Its horn, now, unless it has only just. The whole car jumps a little with it. */
  private sound(v: Vehicle, strength: number): void {
    if (v.hush > 0 || v.role === ROLE.none || v.spec.kind === 'boat') return;
    v.hush = 0.3;
    v.rock(0, 3.2, 0);
    v.awake = Math.max(v.awake, 0.5);
    const a = v.at;
    this.ctx.emit({ type: 'cue', cue: 'honk', position: { x: a.x + a.ux, y: a.y + a.uy, z: a.z + a.uz }, strength: clamp(strength * v.spec.horn * 1.4, 0.2, 1) });
  }

  /** Others near by take it up, one after the other: a chord. */
  private chord(v: Vehicle, voices: number): void {
    let last: Vehicle | null = null;
    for (let i = 0; i < voices; i++) {
      let best: Vehicle | null = null;
      let near = 42;
      for (const o of this.vehicles) {
        if (o === v || o === last || o.role === ROLE.none || o.role === ROLE.boat || o.kind === v.kind || o.hush > 0) continue;
        const d = Math.hypot(o.at.x - v.at.x, o.at.y - v.at.y, o.at.z - v.at.z) + o.hash * 14;
        if (d < near) {
          near = d;
          best = o;
        }
      }
      if (!best) return;
      this.honkSoon(best, 0.09 * (i + 1) + this.random() * 0.05, 0.75);
      last = best;
    }
  }

  private honkSoon(v: Vehicle, seconds: number, strength: number): void {
    for (const d of this.due) {
      if (d.who >= 0) continue;
      d.who = v.slot;
      d.life = v.index;
      d.left = seconds;
      d.strength = strength;
      return;
    }
  }

  private honkDue(dt: number): void {
    for (const d of this.due) {
      if (d.who < 0) continue;
      d.left -= dt;
      if (d.left > 0) continue;
      const v = this.vehicles[d.who];
      d.who = -1;
      if (v.index !== d.life) continue;
      v.hush = 0;
      this.sound(v, d.strength);
    }
  }

  // -------------------------------------------------------------------------------------------
  // What they make of it all

  onEvent(e: GameEvent): void {
    if (!this.begun) return;
    if (e.type === 'chainBanked') {
      if (e.multiplier >= 3 || e.fans >= 400) this.gape(3 + Math.min(4, e.multiplier * 0.3), 55);
    } else if (e.type === 'fame') {
      if (e.level > e.previous) this.gape(5, 80);
    } else if (e.type === 'trickEnd') {
      if (e.turns >= 2 && this.focus && this.focus.altitude < 45) this.gape(2.2, 38);
    } else if (e.type === 'respawned') this.last.x = 1e9;
  }

  /** Those who saw it pull over, put their hazards on and stare. */
  private gape(seconds: number, radius: number): void {
    let n = 0;
    for (const v of this.vehicles) {
      if (v.role === ROLE.none || v.away > radius) continue;
      v.awake = Math.max(v.awake, seconds * (0.7 + v.hash * 0.5));
      if (v.role !== ROLE.road || v.state !== STATE.seated) continue;
      const c = this.sim.cars[v.index];
      if (n < 7 && v.hash < 0.75) {
        c.stare = Math.max(c.stare, seconds * (0.7 + v.hash * 0.6));
        n++;
      }
      if (n % 3 === 1) this.honkSoon(v, 0.3 + this.random() * 1.2, 0.8);
    }
  }

  // -------------------------------------------------------------------------------------------
  // For the missions

  setDensity(density: number): void {
    this.density = clamp(density, 0, 1);
    this.applyPopulation();
  }

  private applyPopulation(): void {
    if (this.people) this.people.target = Math.round(CROWD[this.tier].moving * this.density);
  }

  clear(center: Vec3, radius: number, seconds: number): void {
    if (!this.built) this.later.finish();
    this.sim.zones.push({ x: center.x, y: center.y, z: center.z, r: radius, left: seconds });
  }

  busy(center: Vec3, radius: number): number {
    if (!this.built) return 0;
    let n = 0;
    for (const { role, at } of this.vehicles) if (role === ROLE.road) n += Math.max(0, 1 - Math.hypot(at.x - center.x, at.y - center.y, at.z - center.z) / radius);
    return Math.min(1, n / STREET_FULL);
  }

  /** Where nobody may park for now. */
  private readonly kept = new KeptClear();

  vacate(a: Vec3, b: Vec3, radius: number): () => void {
    if (!this.built) this.later.finish();
    const zone = this.kept.add(a, b, radius);
    for (const v of this.vehicles) {
      if (v.role === ROLE.parked ? !zone.holds(v.seat) : v.role !== ROLE.road || !zone.holds(v.at)) continue;
      if (v.role === ROLE.road) this.sim.despawn(this.sim.cars[v.index]);
      this.dismiss(v);
    }
    return () => this.kept.open(zone);
  }

  hire(kind: VehicleKind): DynamicBody | null {
    if (!this.built) this.later.finish();
    if (versionsOf(kind) === 0) return null;
    for (let i = VEHICLES - HIRED_MAX; i < VEHICLES; i++) {
      const v = this.vehicles[i];
      if (v.role !== ROLE.none) continue;
      const b = this.ctx.bodies.add(kind === 'boat' ? 'boat' : 'vehicle');
      b.half.x = SPECS[KIND[kind]].width / 2;
      b.half.y = SPECS[KIND[kind]].height / 2;
      b.half.z = SPECS[KIND[kind]].length / 2;
      b.mass = SPECS[KIND[kind]].mass;
      b.tag = i;
      b.onTouch = (how, impulse) => this.touched(b, how, impulse);
      b.active = true;
      v.reset(ROLE.hired, KIND[kind], this.random());
      v.index = i;
      v.version = kind === 'scooter' ? 1 : 0;
      v.body = b;
      this.dress(v);
      return b;
    }
    return null;
  }

  release(body: DynamicBody): void {
    const v = this.vehicles[body.tag];
    if (!v || v.body !== body || v.role !== ROLE.hired) return;
    v.body = null;
    this.dismiss(v);
    this.ctx.bodies.remove(body);
  }

  setQuality(q: GameQuality): void {
    this.tier = q.tier;
    this.applyPopulation();
    const phone = q.tier === 'low' || q.tier === 'medium';
    this.batch.mid = phone ? 20 : 30;
    this.batch.far = phone ? 52 : 82;
    this.batch.shadow = phone ? 60 : 95;
  }

  dispose(): void {
    this.later.cancel();
    for (const v of this.vehicles) if (v.role === ROLE.hired && v.body) this.ctx.bodies.remove(v.body);
    for (const b of this.bodies) this.ctx.bodies.remove(b);
    this.batch.dispose();
    this.marks.dispose();
    this.atlas.dispose();
  }
}

const ZERO = { x: 0, y: 0, z: 0 };

/** Turns a pose's frame about a unit axis by `angle` (its place stays). */
function turnAbout(d: CarPose, ax: number, ay: number, az: number, angle: number): void {
  const c = Math.cos(angle), s = Math.sin(angle);
  turned(d.fx, d.fy, d.fz, ax, ay, az, c, s);
  d.fx = T.x;
  d.fy = T.y;
  d.fz = T.z;
  turned(d.ux, d.uy, d.uz, ax, ay, az, c, s);
  d.ux = T.x;
  d.uy = T.y;
  d.uz = T.z;
  d.rx = d.fy * d.uz - d.fz * d.uy;
  d.ry = d.fz * d.ux - d.fx * d.uz;
  d.rz = d.fx * d.uy - d.fy * d.ux;
}

function turned(x: number, y: number, z: number, ax: number, ay: number, az: number, c: number, s: number): void {
  const q = (ax * x + ay * y + az * z) * (1 - c);
  T.x = x * c + (ay * z - az * y) * s + ax * q;
  T.y = y * c + (az * x - ax * z) * s + ay * q;
  T.z = z * c + (ax * y - ay * x) * s + az * q;
}
const T = { x: 0, y: 0, z: 0 };

export function createTraffic(ctx: LifeContext): TrafficSystem {
  return new CityTraffic(ctx);
}
