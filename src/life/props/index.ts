/**
 * Loose things (contracts/life.ts, VISION §6): everything in the streets that is not screwed down,
 * and a few things that are.
 *
 * Who does what:
 * - `place.ts` where everything stands, `specs.ts` what it weighs and how it behaves, `models.ts`,
 *   `art.ts` and `dress.ts` what it looks like.
 * - `loose.ts` one thing in motion, `bits.ts` what comes out of it, `fountain.ts` the water.
 * - Here: thousands of them sleep where they belong, the ones near the hero drawn; a blow wakes them;
 *   they knock each other about; once nobody is looking they are put back, and nobody mentions it.
 *
 * Building it is spread over the frames after its creation (`Later`); whoever updates it before it is
 * done gets it finished on the spot.
 */
import { Group } from 'three';
import type { DynamicBody, LifeContext, LifeFocus, PropHit, PropKind, PropSystem } from '../../contracts/life';
import type { GameEvent } from '../../contracts/game';
import type { Vec3 } from '../../contracts/world';
import { mixSeed, mulberry32 } from '../../core/rng';
import type { GameQuality, QualityTier } from '../../render/quality';
import { GROUND_RADIUS, localToChart } from '../../world/chart';
import { Atlas } from '../kit/atlas';
import { Decals, MARK } from '../kit/decals';
import { Later } from '../kit/slices';
import { LOOK, ToyBatch } from '../kit/toyBatch';
import { toyShared } from '../kit/toyMaterial';
import { townOf, type Paving } from '../town';
import { paintPropsAtlas } from './art';
import { Bits } from './bits';
import { dress } from './dress';
import { DROPS, FOUNTAINS, Fountains, PER_FOUNTAIN } from './fountain';
import { DID, Loose } from './loose';
import { BITS, bitGeometry, propGeometry, versionsOf } from './models';
import { layProps, type Spot } from './place';
import { PROP, PROPS, REACH } from './specs';

/** By tier: how many asleep are drawn and out to where (m), how many may lie about and move, how many bits. */
const COUNTS: Record<QualityTier, { asleep: number; reach: number; loose: number; awake: number; bits: number; mid: number; far: number; shadow: number }> = {
  low: { asleep: 170, reach: 75, loose: 48, awake: 20, bits: 60, mid: 8, far: 22, shadow: 26 },
  medium: { asleep: 230, reach: 88, loose: 60, awake: 24, bits: 90, mid: 9, far: 26, shadow: 34 },
  high: { asleep: 460, reach: 118, loose: 120, awake: 48, bits: 200, mid: 14, far: 40, shadow: 62 },
  ultra: { asleep: 520, reach: 130, loose: 140, awake: 60, bits: 220, mid: 18, far: 52, shadow: 74 },
};
const ASLEEP_MAX = 520;
const LOOSE_MAX = 140;
const BITS_MAX = 220;
const LOOSE_AT = ASLEEP_MAX;
const BITS_AT = LOOSE_AT + LOOSE_MAX;
const WATER_AT = BITS_AT + BITS_MAX;
const INSTANCES = WATER_AT + FOUNTAINS * PER_FOUNTAIN;

/** Not hit twice by the same blow (s). */
const AGAIN = 0.32;
/** A loose thing is put back when it is farther than this from the hero and out of sight, or farther than that at all (m). */
const FORGET = 85;
const GONE = 150;
/** Shade on the ground is drawn out to here (m). */
const MARKS = 46;
const CELL = 8;
const SPINNING = 8;
/** What one frame may tell the rest of the game. */
const NEWS = 10;

/** Where a spot's thing is: in its place, somewhere else, or due back once nobody looks. */
const HOME = 0;
const OUT = 1;
const DUE = 2;

const c = { x: 0, y: 0, z: 0 };
const at = { x: 0, y: 0, z: 0 };
const STILL = { x: 0, y: 0, z: 0 };
/** Where a sleeping thing is drawn now: foot, left, up, forward. */
const F = { x: 0, y: 0, z: 0, lx: 1, ly: 0, lz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: 1 };

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** A sign turning on its post. */
interface Spin {
  spot: number;
  angle: number;
  speed: number;
}

export class CityProps implements PropSystem {
  readonly root = new Group();
  readonly batch: ToyBatch;
  readonly marks: Decals;
  readonly later = new Later();
  /** Every loose thing's place in town. */
  readonly spots: Spot[] = [];
  /** The ones that are not in their places. */
  readonly loose: Loose[] = [];
  readonly bits: Bits;
  readonly water: Fountains;
  private readonly atlas: Atlas;
  private readonly shapes: number[][] = PROPS.map(() => []);
  private readonly bitShapes: number[] = BITS.map(() => -1);
  private paving!: Paving;

  private tier: QualityTier;
  private built = false;
  private begun = false;
  private time = 0;
  private lift = 0;
  private night = 0;
  private chooseIn = 0;
  private quiet = 0;
  private news = 0;
  private lit = false;
  private floated = false;
  private readonly last = { x: 0, y: 0, z: 0 };
  private readonly random: () => number;
  private focus: LifeFocus | null = null;
  /** The ground shaking after a hard landing: from where, how far it has got (m), how hard (m/s). */
  private readonly thump = { x: 0, y: 0, z: 0, r: 0, hard: 0 };

  /** By spot: the batch slot it is drawn in or −1, and where its thing is. */
  private slotOf = new Int16Array(0);
  private away = new Uint8Array(0);
  /** By slot: which spot is drawn in it. */
  private readonly spotIn = new Int32Array(ASLEEP_MAX).fill(-1);
  private readonly free: number[] = [];
  private readonly rings = new Int32Array(40);
  private readonly spins: Spin[] = Array.from({ length: SPINNING }, () => ({ spot: -1, angle: 0, speed: 0 }));

  // The spots by 8 m squares of the chart: first in the square, next in the same.
  private side = 0;
  private origin = 0;
  private head = new Int32Array(0);
  private next = new Int32Array(0);
  /** Piles: the spots of each. */
  private readonly piles: number[][] = [];
  private readonly near: DynamicBody[] = [];
  private readonly found = new Int32Array(64);

  constructor(private readonly ctx: LifeContext) {
    this.root.name = 'props';
    this.tier = ctx.quality.tier;
    this.random = mulberry32(mixSeed(ctx.seed, 0x9a27));
    const small = this.tier === 'low' || this.tier === 'medium';
    this.atlas = new Atlas(small ? 1024 : 2048, 'props');
    this.batch = new ToyBatch('props', { instances: INSTANCES, vertices: 42000, indices: 130000, atlas: this.atlas.texture, smallest: 0.0052, ground: GROUND_RADIUS - 0.5 });
    this.marks = new Decals('props-marks', 260);
    this.root.add(this.batch, this.marks);
    this.bits = new Bits(this.batch, BITS_AT, this.bitShapes, BITS_MAX, this.random, ctx.query);
    this.water = new Fountains(this.batch, WATER_AT);
    for (let i = 0; i < LOOSE_MAX; i++) this.loose.push(new Loose(i));
    for (let i = ASLEEP_MAX - 1; i >= 0; i--) this.free.push(i);
    const none = { id: -1 } as DynamicBody;
    for (let i = 0; i < 48; i++) this.near.push(none);
    this.setQuality(ctx.quality);
    this.later.add(this.build());
  }

  /** Everything that takes time, a few milliseconds at a time. */
  private *build(): Generator<void> {
    const { layout, seed, query } = this.ctx;
    const town = yield* townOf(layout, seed);
    this.paving = town.ground;
    yield* layProps(town, layout, query, seed, this.spots);
    this.slotOf = new Int16Array(this.spots.length).fill(-1);
    this.away = new Uint8Array(this.spots.length);
    yield;
    this.index();
    yield;
    for (let kind = 0; kind < PROPS.length; kind++) {
      for (let v = 0; v < versionsOf(PROPS[kind].kind); v++) {
        this.shapes[kind].push(this.batch.addShape([0, 1, 2].map((d) => propGeometry(PROPS[kind].kind, d, v))));
        yield;
      }
    }
    for (let i = 0; i < BITS.length; i++) this.bitShapes[i] = this.batch.addShape([0, 1, 2].map((d) => bitGeometry(BITS[i], d)));
    yield;
    const water = (['jet', 'foam'] as const).map((kind) => this.batch.addShape([0, 1, 2].map((d) => bitGeometry(kind, d))));
    this.water.dress(this.bitShapes[BITS.indexOf('drop')], water[0], water[1]);
    yield* paintPropsAtlas(this.atlas);
    this.atlas.done();
    this.built = true;
  }

  /** Files every spot under its square. */
  private index(): void {
    let far = 0;
    for (const s of this.spots) {
      localToChart(s.x, s.y, s.z, c);
      far = Math.max(far, Math.abs(c.x), Math.abs(c.z));
    }
    this.origin = -Math.ceil(far / CELL + 1) * CELL;
    this.side = Math.ceil((-2 * this.origin) / CELL) + 1;
    this.head = new Int32Array(this.side * this.side).fill(-1);
    this.next = new Int32Array(this.spots.length).fill(-1);
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      localToChart(s.x, s.y, s.z, c);
      const k = this.square(c.z) * this.side + this.square(c.x);
      this.next[i] = this.head[k];
      this.head[k] = i;
      if (s.pile >= 0) (this.piles[s.pile] ??= []).push(i);
    }
  }

  private square(v: number): number {
    return clamp(Math.floor((v - this.origin) / CELL), 0, this.side - 1);
  }

  /** Spots whose things are home and may be within `r` of a point, into `found`. */
  private around(p: Readonly<Vec3>, r: number): number {
    localToChart(p.x, p.y, p.z, c);
    // A little wider than asked: the chart is not quite to scale.
    const w = r * 1.15 + 0.3;
    const x0 = this.square(c.x - w), x1 = this.square(c.x + w), z0 = this.square(c.z - w), z1 = this.square(c.z + w);
    // Tall things reach up to where the hero is; floating ones are looked at more closely later.
    const reach = r + 1.6 + (this.lift > 0 ? 9 : 0);
    let n = 0;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        for (let i = this.head[z * this.side + x]; i >= 0; i = this.next[i]) {
          if (this.away[i] !== HOME) continue;
          const s = this.spots[i];
          const dx = s.x - p.x, dy = s.y - p.y, dz = s.z - p.z;
          if (dx * dx + dy * dy + dz * dz > reach * reach || n >= this.found.length) continue;
          this.found[n++] = i;
        }
      }
    }
    return n;
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  update(dt: number, focus: LifeFocus): void {
    if (!this.built) this.later.finish();
    dt = Math.min(dt, 0.1);
    this.focus = focus;
    this.time += dt;
    this.quiet -= dt;
    this.news = 0;
    this.lift = focus.lift;
    this.night = focus.night;
    toyShared.night.value = focus.night;
    const p = focus.position;
    const jumped = Math.hypot(p.x - this.last.x, p.y - this.last.y, p.z - this.last.z) > 60;
    this.last.x = p.x;
    this.last.y = p.y;
    this.last.z = p.z;
    this.chooseIn -= dt;
    if (this.chooseIn <= 0 || jumped || !this.begun) {
      this.choose(p);
      this.chooseIn = 0.22;
    }
    this.begun = true;

    this.marks.begin();
    // At its fullest the Moon has a little more to say than the planet.
    const weight = clamp(1 - 1.06 * this.lift, -0.05, 1);
    this.ripple(dt);
    this.tumble(dt, weight, p);
    this.fromCars(p);
    this.bits.update(dt, weight, this.paving, STILL);
    this.water.update(dt, this.marks);
    this.turnSigns(dt);
    this.blink();
    this.drawAsleep(p);
    this.marks.commit();
    this.batch.commit();
  }

  /** Which of the sleeping ones are drawn: the nearest, as many as the tier has room for. */
  private choose(p: Readonly<Vec3>): void {
    const q = COUNTS[this.tier];
    // The higher up, the farther one sees.
    const reach = q.reach + clamp((Math.hypot(p.x, p.y, p.z) - GROUND_RADIUS - 6) * 1.2, 0, 70);
    const step = 200 / this.rings.length;
    this.rings.fill(0);
    const n = this.spots.length;
    for (let i = 0; i < n; i++) {
      const s = this.spots[i];
      const d = Math.sqrt((s.x - p.x) ** 2 + (s.y - p.y) ** 2 + (s.z - p.z) ** 2);
      if (this.away[i] === DUE && (d > 105 || (d > 22 && !this.inSight(s.x, s.y, s.z))) && !this.isKept(s)) this.away[i] = HOME;
      if (d < reach && this.away[i] === HOME) this.rings[(d / step) | 0]++;
    }
    let out = 0, sum = 0;
    while (out < this.rings.length && sum + this.rings[out] <= q.asleep) sum += this.rings[out++];
    const r = Math.min(reach, out * step);
    for (let pass = 0; pass < 2; pass++) {
      // First the ones that go, then the ones that come.
      for (let i = 0; i < n; i++) {
        const shown = this.slotOf[i] >= 0;
        if (shown !== (pass === 0) || this.away[i] !== HOME) continue;
        const s = this.spots[i];
        const inside = (s.x - p.x) ** 2 + (s.y - p.y) ** 2 + (s.z - p.z) ** 2 <= r * r;
        if (shown && !inside) this.hide(i);
        else if (!shown && inside && this.free.length > 0) this.show(i, this.free.pop()!);
      }
    }
  }

  /** Where nothing is put back for now. */
  private readonly kept = new Set<{ x: number; y: number; z: number; r: number }>();

  vacate(center: Vec3, radius: number): () => void {
    if (!this.built) this.later.finish();
    const zone = { x: center.x, y: center.y, z: center.z, r: radius };
    this.kept.add(zone);
    const n = this.around(center, radius);
    for (let k = 0; k < n; k++) {
      const i = this.found[k];
      if (!this.isKept(this.spots[i])) continue;
      this.away[i] = DUE;
      this.hide(i);
    }
    return () => void this.kept.delete(zone);
  }

  private isKept(s: { x: number; y: number; z: number }): boolean {
    for (const z of this.kept) if (Math.hypot(s.x - z.x, s.y - z.y, s.z - z.z) < z.r) return true;
    return false;
  }

  private show(i: number, slot: number): void {
    const s = this.spots[i];
    this.slotOf[i] = slot;
    this.spotIn[slot] = i;
    this.batch.show(slot, this.shapes[s.kind][s.version]);
    dress(this.batch.look, slot * LOOK.size, s.kind, s.version, s.turn, s.works);
    this.batch.look[slot * LOOK.size + LOOK.beacon] = this.lit && s.kind === PROP.barrier ? 1 : 0;
    this.batch.touch();
    this.placeAsleep(i, slot);
  }

  private hide(i: number): void {
    const slot = this.slotOf[i];
    if (slot < 0) return;
    this.batch.show(slot, -1);
    this.slotOf[i] = -1;
    this.spotIn[slot] = -1;
    this.free.push(slot);
  }

  /** Where a sleeping thing is right now, into `F`: in its place, unless the Moon is leaning in. */
  private pose(i: number): void {
    const s = this.spots[i];
    F.x = s.x;
    F.y = s.y;
    F.z = s.z;
    F.lx = -s.rx;
    F.ly = -s.ry;
    F.lz = -s.rz;
    F.ux = s.ux;
    F.uy = s.uy;
    F.uz = s.uz;
    F.fx = s.fx;
    F.fy = s.fy;
    F.fz = s.fz;
    if (this.lift <= 0) return;
    const a = (i * 0.618034) % 1, b = (i * 0.754878) % 1;
    const k = smooth(clamp((this.lift - 0.05 - 0.42 * a) / 0.5, 0, 1));
    if (k <= 0) return;
    const t = this.time;
    const l = Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z);
    const h = k * (0.7 + 5.2 * b * b) * (0.5 + 0.9 * this.lift) + k * 0.3 * Math.sin(t * 0.8 + a * 20);
    F.x += (s.x / l) * h;
    F.y += (s.y / l) * h;
    F.z += (s.z / l) * h;
    // Turning over, slowly, about its middle: to and fro, so that it finds its feet again.
    const lean = k * 1.5 * Math.sin(t * 0.37 + b * 9), yaw = k * 2.2 * Math.sin(t * 0.21 + a * 7);
    const com = PROPS[s.kind].com;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const fx = s.fx * cy + F.lx * sy, fy = s.fy * cy + F.ly * sy, fz = s.fz * cy + F.lz * sy;
    const cl = Math.cos(lean), sl = Math.sin(lean);
    F.fx = fx * cl - s.ux * sl;
    F.fy = fy * cl - s.uy * sl;
    F.fz = fz * cl - s.uz * sl;
    F.ux = s.ux * cl + fx * sl;
    F.uy = s.uy * cl + fy * sl;
    F.uz = s.uz * cl + fz * sl;
    F.x += (s.ux - F.ux) * com;
    F.y += (s.uy - F.uy) * com;
    F.z += (s.uz - F.uz) * com;
    F.lx = F.uy * F.fz - F.uz * F.fy;
    F.ly = F.uz * F.fx - F.ux * F.fz;
    F.lz = F.ux * F.fy - F.uy * F.fx;
  }

  private placeAsleep(i: number, slot: number): void {
    this.pose(i);
    this.batch.place(slot, F.x, F.y, F.z, F.lx, F.ly, F.lz, F.ux, F.uy, F.uz, F.fx, F.fy, F.fz);
  }

  /** The sleeping ones' shade, and their places while they float. */
  private drawAsleep(p: Readonly<Vec3>): void {
    const floats = this.lift > 0;
    const moves = floats || this.floated;
    this.floated = floats;
    for (let slot = 0; slot < ASLEEP_MAX; slot++) {
      const i = this.spotIn[slot];
      if (i < 0) continue;
      if (moves) this.placeAsleep(i, slot);
      const s = this.spots[i];
      const d2 = (s.x - p.x) ** 2 + (s.y - p.y) ** 2 + (s.z - p.z) ** 2;
      if (d2 > MARKS * MARKS) continue;
      const strength = Math.min(1, (1 - Math.sqrt(d2) / MARKS) * 3);
      const up = floats ? Math.max(0, Math.sqrt(F.x * F.x + F.y * F.y + F.z * F.z) - Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z)) : 0;
      this.shade(s, strength, up);
    }
  }

  /** The dark under a thing in its place, `up` metres off the ground; and what a lit lamp throws. */
  private shade(s: Spot, strength: number, up: number): void {
    const { kind, x, y, z, rx, ry, rz, fx, fy, fz } = s;
    const o = PROPS[kind].form;
    const spread = 1 + up * 0.12;
    const dark = (0.46 * strength) / (1 + up * 0.55);
    if (dark < 0.03) return;
    // On one leg, on a post, on a string.
    const thin = kind === PROP.flamingo || (kind === PROP.sign && s.version === 0) || kind === PROP.balloon;
    if (thin) this.marks.mark(MARK.round, x, y, z, rx, ry, rz, fx, fy, fz, 0.2 * spread, 0.2 * spread, 0, 0, 0, dark * 0.8);
    else if ('box' in o) this.marks.mark(MARK.box, x, y, z, rx, ry, rz, fx, fy, fz, (o.box[0] + 0.13) * spread, (o.box[2] + 0.13) * spread, 0, 0, 0, dark);
    else {
      const r = ('ball' in o ? o.ball * 0.95 : o.round[0]) * 1.55 * spread;
      this.marks.mark(MARK.round, x, y, z, rx, ry, rz, fx, fy, fz, r, r, 0, 0, 0, dark);
    }
    if (kind === PROP.lamp && this.night > 0.15) {
      // Somebody's sitting room, without the room.
      const n = this.night * strength * 0.34;
      this.marks.mark(MARK.glow, x, y, z, rx, ry, rz, fx, fy, fz, 2.6, 2.6, n, n * 0.62, n * 0.3, 0);
    } else if (kind === PROP.barrier && this.lit) {
      const n = strength * 0.3;
      this.marks.mark(MARK.glow, x, y, z, rx, ry, rz, fx, fy, fz, 2.2, 2.2, n, n * 0.36, n * 0.03, 0);
    }
  }

  /** The lamps on the barriers: on and off, all together. */
  private blink(): void {
    const on = this.night > 0.12 && this.time % 1.1 < 0.5;
    if (on === this.lit) return;
    this.lit = on;
    const look = this.batch.look;
    for (let slot = 0; slot < ASLEEP_MAX; slot++) {
      const i = this.spotIn[slot];
      if (i >= 0 && this.spots[i].kind === PROP.barrier) look[slot * LOOK.size + LOOK.beacon] = on ? 1 : 0;
    }
    for (const l of this.loose) if (l.on && l.kind === PROP.barrier) look[(LOOSE_AT + l.index) * LOOK.size + LOOK.beacon] = on ? 1 : 0;
    this.batch.touch();
  }

  private turnSigns(dt: number): void {
    for (const s of this.spins) {
      if (s.spot < 0) continue;
      const slot = this.slotOf[s.spot];
      if (slot < 0 || this.away[s.spot] !== HOME) {
        s.spot = -1;
        continue;
      }
      s.angle += s.speed * dt;
      s.speed *= Math.exp(-0.75 * dt);
      // Slow at last, it swings home to where it can be read; from the back it says the same.
      const home = Math.round(s.angle / Math.PI) * Math.PI;
      if (Math.abs(s.speed) < 2.4) {
        s.speed += (home - s.angle) * 22 * dt;
        s.speed *= Math.exp(-3.4 * dt);
      }
      let angle = s.angle;
      if (Math.abs(s.speed) < 0.05 && Math.abs(home - s.angle) < 0.02) {
        s.spot = -1;
        angle = 0;
      }
      this.batch.look[slot * LOOK.size + LOOK.turn] = angle;
      this.batch.touch();
    }
  }

  // -------------------------------------------------------------------------------------------
  // The loose ones

  private tumble(dt: number, weight: number, p: Readonly<Vec3>): void {
    const q = COUNTS[this.tier];
    let awake = 0;
    for (const l of this.loose) {
      if (!l.on) continue;
      l.away = Math.sqrt((l.x - p.x) ** 2 + (l.y - p.y) ** 2 + (l.z - p.z) ** 2);
      if (this.finished(l)) {
        this.giveBack(l);
        continue;
      }
      // Whatever lies about comes along when the Moon calls.
      if (weight < 0.4 && !l.awake && awake < q.awake) {
        const k = 6e-4 * this.random();
        l.kick(l.x * k, l.y * k, l.z * k, this.random() - 0.5, this.random() - 0.5, this.random() - 0.5);
      }
      const moved = l.awake || l.shake > 0 || l.squash !== 0 || l.squashing !== 0 || l.going;
      // Up, but not up and away.
      const w = weight < 0 ? weight * clamp(1 - (Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z) - GROUND_RADIUS) / 9, -1, 1) : weight;
      l.step(dt, w, this.ctx.query, this.paving);
      if (l.awake) awake++;
      if (l.did !== DID.nothing) this.landed(l);
      if (l.going) l.size -= dt * 2.2;
      if (moved) this.placeLoose(l);
      if (l.away < MARKS) this.shadeLoose(l);
    }
    this.jostle();
    // More than may move at once: the ones that have nearly finished finish now, farthest first.
    awake = 0;
    for (const l of this.loose) if (l.on && l.awake) awake++;
    while (awake > q.awake) {
      let who: Loose | null = null;
      let worst = -Infinity;
      for (const l of this.loose) {
        if (!l.on || !l.awake) continue;
        const score = (l.down ? 60 : 0) + l.away + l.age * 4 - l.speed * 3 - (l.kept ? 400 : 0) + (l.down || this.inSight(l.x, l.y, l.z) ? 0 : 80);
        if (score > worst) {
          worst = score;
          who = l;
        }
      }
      if (!who || (who.kept && !who.down)) break;
      awake--;
      if (who.down) {
        who.awake = false;
        who.vx = who.vy = who.vz = who.wx = who.wy = who.wz = 0;
      } else this.giveBack(who);
    }
  }

  /** Has everybody lost sight of it? */
  private finished(l: Loose): boolean {
    if (l.size <= 0.02 || !(l.away < 400)) return true;
    // Balloons are gone when they are gone.
    if (l.kind === PROP.balloon && l.age > 14 && Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z) > GROUND_RADIUS + 55) return true;
    if (l.kept) return l.age > 60 && l.away > GONE;
    return l.away > GONE || (l.away > FORGET && l.age > 5 && !this.inSight(l.x, l.y, l.z));
  }

  /** Gone from here; its place in town has it again once nobody is looking there. */
  private giveBack(l: Loose): void {
    l.on = l.awake = false;
    this.batch.show(LOOSE_AT + l.index, -1);
    if (l.spot >= 0) this.away[l.spot] = DUE;
    l.spot = -1;
  }

  private inSight(x: number, y: number, z: number): boolean {
    const f = this.focus;
    if (!f) return false;
    const e = f.camera, w = f.cameraForward;
    const dx = x - e.x, dy = y - e.y, dz = z - e.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return d < 8 || (dx * w.x + dy * w.y + dz * w.z) / d > 0.42;
  }

  /** A place for one more: an empty one, or that of whoever has been lying about longest unseen. */
  private room(): Loose | null {
    const max = COUNTS[this.tier].loose;
    let who: Loose | null = null;
    let worst = -1;
    for (let i = 0; i < max; i++) {
      const l = this.loose[i];
      if (!l.on) return l;
      if (l.kept && l.age < 25) continue;
      const score = (l.awake ? 0 : 300) + l.age + l.away * 2 + (this.inSight(l.x, l.y, l.z) ? 0 : 500);
      if (score > worst) {
        worst = score;
        who = l;
      }
    }
    if (who) this.giveBack(who);
    return who;
  }

  private wake(i: number): Loose | null {
    const l = this.room();
    if (!l) return null;
    const s = this.spots[i];
    this.pose(i);
    l.stand(s.kind, F.x, F.y, F.z, F.lx, F.ly, F.lz, F.ux, F.uy, F.uz, F.fx, F.fy, F.fz);
    l.version = s.version;
    l.turn = s.turn;
    l.works = s.works;
    l.spot = i;
    this.hide(i);
    this.away[i] = OUT;
    this.dressLoose(l);
    return l;
  }

  private dressLoose(l: Loose): void {
    const slot = LOOSE_AT + l.index;
    this.batch.show(slot, this.shapes[l.kind][l.version]);
    dress(this.batch.look, slot * LOOK.size, l.kind, l.version, l.turn, l.works);
    this.batch.touch();
    this.placeLoose(l);
  }

  private placeLoose(l: Loose): void {
    const slot = LOOSE_AT + l.index;
    const com = l.spec.com * l.size;
    let { lx, ly, lz, ux, uy, uz, fx, fy, fz } = l;
    let x = l.x - ux * com, y = l.y - uy * com, z = l.z - uz * com;
    if (l.shake > 0) {
      // Trembling, about its foot.
      const s = l.shake * Math.sin(l.shook * 26);
      ux += lx * s;
      uy += ly * s;
      uz += lz * s;
      const k = 1 / Math.sqrt(ux * ux + uy * uy + uz * uz);
      ux *= k;
      uy *= k;
      uz *= k;
      lx = uy * fz - uz * fy;
      ly = uz * fx - ux * fz;
      lz = ux * fy - uy * fx;
    }
    if (l.squash !== 0) {
      // Flatter along the ground's normal, wider across: whichever way up it is.
      const q = l.squash;
      const r = Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z);
      const nx = l.x / r, ny = l.y / r, nz = l.z / r;
      const wide = 1 + q * 0.5, less = 1.5 * q;
      let d = (lx * nx + ly * ny + lz * nz) * less;
      lx = lx * wide - nx * d;
      ly = ly * wide - ny * d;
      lz = lz * wide - nz * d;
      d = (ux * nx + uy * ny + uz * nz) * less;
      ux = ux * wide - nx * d;
      uy = uy * wide - ny * d;
      uz = uz * wide - nz * d;
      d = (fx * nx + fy * ny + fz * nz) * less;
      fx = fx * wide - nx * d;
      fy = fy * wide - ny * d;
      fz = fz * wide - nz * d;
      // What touches the ground goes on touching it: the middle comes down.
      const sink = l.down ? Math.max(0, r - l.floor) * q : 0;
      x = l.x - ux * com - nx * sink;
      y = l.y - uy * com - ny * sink;
      z = l.z - uz * com - nz * sink;
    }
    this.batch.place(slot, x, y, z, lx, ly, lz, ux, uy, uz, fx, fy, fz, l.size);
  }

  /** Its shadow keeps straight below it: how high a thing flies is read from that. */
  private shadeLoose(l: Loose): void {
    if (l.wet || l.size < 0.5) return;
    const r = Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z);
    const up = r - l.floor;
    if (up > 14) return;
    const k = l.floor / r;
    const flat = Math.min(REACH[l.kind], 0.62) * (1 + up * 0.1);
    const dark = (0.42 * Math.min(1, (1 - l.away / MARKS) * 3)) / (1 + up * 0.22);
    const nx = l.x / r, ny = l.y / r, nz = l.z / r;
    // Any two directions along the ground.
    let ax = ny - 0.3 * nz, ay = -nx, az = 0.3 * nx;
    const q = 1 / Math.sqrt(ax * ax + ay * ay + az * az);
    ax *= q;
    ay *= q;
    az *= q;
    const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax;
    this.marks.mark(MARK.round, l.x * k, l.y * k, l.z * k, ax, ay, az, bx, by, bz, flat, flat, 0, 0, 0, dark);
    if (l.kind === PROP.lamp && this.night > 0.15) {
      const n = this.night * 0.3;
      this.marks.mark(MARK.glow, l.x * k, l.y * k, l.z * k, ax, ay, az, bx, by, bz, 2.6, 2.6, n, n * 0.62, n * 0.3, 0);
    }
  }

  /** It has touched something hard, or water. */
  private landed(l: Loose): void {
    if (l.did === DID.splashed) {
      this.bits.burst('drop', 9, l.x, l.y, l.z, 0, 0, 0, 2.4, 5.2, 0xffffff, 1.3);
      return;
    }
    switch (l.spec.kind) {
      case 'melon':
        if (l.version === 0 && l.knock > 4.6) this.split(l);
        return;
      case 'flamingo': {
        // It was made to be stuck in the ground, and knows it.
        const r = Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z);
        const straight = (l.ux * l.x + l.uy * l.y + l.uz * l.z) / r;
        if (l.age > 0.4 && straight > 0.25 && Math.abs(r - l.floor) < 0.95) {
          l.plant();
          if (l.away < 40) this.cue('boing', l, 0.5);
        }
        return;
      }
      case 'duck':
      case 'mattress':
        if (l.knock > 3 && this.quiet <= 0 && l.away < 45) {
          this.quiet = 0.22;
          this.cue('boing', l, clamp(l.knock / 12, 0.2, 1));
        }
    }
  }

  private cue(cue: 'boing' | 'splat', p: Readonly<Vec3>, strength: number): void {
    this.ctx.emit({ type: 'cue', cue, position: { x: p.x, y: p.y, z: p.z }, strength });
  }

  /** One melon becomes two halves and a mess. */
  private split(l: Loose): void {
    l.version = 1;
    const other = this.room();
    if (other && other !== l) {
      const com = l.spec.com;
      other.stand(l.kind, l.x + l.ux * com, l.y + l.uy * com, l.z + l.uz * com, -l.lx, -l.ly, -l.lz, -l.ux, -l.uy, -l.uz, l.fx, l.fy, l.fz);
      other.version = 1;
      other.turn = l.turn;
      other.age = l.age;
      other.since = 0;
      other.kick(l.vx + l.lx * 2.6, l.vy + l.ly * 2.6, l.vz + l.lz * 2.6, l.wx * 0.7 + l.fx * 6, l.wy * 0.7 + l.fy * 6, l.wz * 0.7 + l.fz * 6);
      this.dressLoose(other);
    }
    l.kick(-l.lx * 2.6, -l.ly * 2.6, -l.lz * 2.6, -l.fx * 6, -l.fy * 6, -l.fz * 6);
    this.dressLoose(l);
    this.bits.burst('seed', 14, l.x, l.y, l.z, l.vx * 0.5, l.vy * 0.5, l.vz * 0.5, 3.4, 3.6);
    if (l.away < 60) this.cue('splat', l, 0.8);
  }

  /** The flying ones run into the others: that is how one bin becomes a drum roll. */
  private jostle(): void {
    const all = this.loose;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (!a.on || !a.awake || a.going) continue;
      const v2 = a.vx * a.vx + a.vy * a.vy + a.vz * a.vz;
      const ra = Math.min(REACH[a.kind], 0.7) * 0.72;
      // Each other.
      for (let k = 0; k < all.length; k++) {
        const b = all[k];
        if (k === i || !b.on || (b.awake && k < i)) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const reach = ra + Math.min(REACH[b.kind], 0.7) * 0.72;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > reach * reach || d2 < 1e-6) continue;
        this.collide(a, b, dx, dy, dz, Math.sqrt(d2), reach);
      }
      // And whoever is still asleep.
      if (v2 < 7 || a.age < 0.03) continue;
      const n = this.around(a, ra + 0.7);
      for (let k = 0; k < n; k++) {
        const s = this.found[k];
        if (this.away[s] !== HOME) continue;
        this.pose(s);
        const kind = this.spots[s].kind;
        if (this.gap(kind, a.x, a.y, a.z) > ra) continue;
        const com = PROPS[kind].com;
        const dx = F.x + F.ux * com - a.x, dy = F.y + F.uy * com - a.y, dz = F.z + F.uz * com - a.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        if ((a.vx * dx + a.vy * dy + a.vz * dz) / d < 1.4) continue;
        const b = this.wake(s);
        if (!b) return;
        const vx = a.vx * 0.22, vy = a.vy * 0.22, vz = a.vz * 0.22;
        this.collide(a, b, dx, dy, dz, d, d);
        b.since = 0;
        b.mine = a.mine;
        this.stir(s, vx, vy, vz, a.mine);
        if (a.mine && b.speed > 1.5) this.tell(b, false);
        this.burstOpen(b, b.speed);
      }
    }
  }

  private collide(a: Loose, b: Loose, dx: number, dy: number, dz: number, d: number, reach: number): void {
    const nx = dx / d, ny = dy / d, nz = dz / d;
    const into = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny + (a.vz - b.vz) * nz;
    if (into > 0.6) {
      const j = (into * 1.5) / (a.spec.mass + b.spec.mass);
      const ka = j * b.spec.mass, kb = j * a.spec.mass;
      // Whatever is hit hops, too.
      const r = Math.sqrt(b.x * b.x + b.y * b.y + b.z * b.z);
      const hop = (Math.min(3.4, into * 0.3) * b.spec.up) / r;
      const w = Math.min(9, into) * 0.6;
      const fresh = b.speed < 0.5;
      b.kick(
        nx * kb + b.x * hop,
        ny * kb + b.y * hop,
        nz * kb + b.z * hop,
        (ny * a.vz - nz * a.vy) * 0.2 + w * (this.random() - 0.5),
        (nz * a.vx - nx * a.vz) * 0.2 + w * (this.random() - 0.5),
        (nx * a.vy - ny * a.vx) * 0.2 + w * (this.random() - 0.5),
      );
      if (fresh) b.mine = a.mine;
      a.vx -= nx * ka;
      a.vy -= ny * ka;
      a.vz -= nz * ka;
      a.squashing += Math.min(into, 10) * a.spec.soft;
      b.squashing += Math.min(into, 10) * b.spec.soft;
    }
    // Out of each other, by and by.
    const push = Math.min(reach - d, 0.04) * 0.5;
    if (push <= 0 || !b.awake) return;
    a.x -= nx * push;
    a.y -= ny * push;
    a.z -= nz * push;
    b.x += nx * push;
    b.y += ny * push;
    b.z += nz * push;
  }

  /** Distance from a point to the thing standing as `F` says (m); 0 inside it. */
  private gap(kind: number, x: number, y: number, z: number): number {
    const s = PROPS[kind];
    const dx = x - F.x, dy = y - F.y, dz = z - F.z;
    const a = dx * F.lx + dy * F.ly + dz * F.lz, b = dx * F.ux + dy * F.uy + dz * F.uz, e = dx * F.fx + dy * F.fy + dz * F.fz;
    const o = s.form;
    if ('ball' in o) return Math.max(0, Math.sqrt(a * a + (b - s.com) ** 2 + e * e) - o.ball);
    if ('box' in o) {
      const p = Math.max(0, Math.abs(a) - o.box[0]), q = Math.max(0, Math.abs(b - o.box[1]) - o.box[1]), w = Math.max(0, Math.abs(e) - o.box[2]);
      return Math.sqrt(p * p + q * q + w * w);
    }
    const [low, high, tall] = o.round;
    const t = clamp(b / tall, 0, 1);
    const p = Math.max(0, Math.sqrt(a * a + e * e) - (low + (high - low) * t)), q = Math.max(0, Math.abs(b - tall / 2) - tall / 2);
    return Math.sqrt(p * p + q * q);
  }

  /** Copies a loose one's frame into `F`, for `gap`. */
  private frameOf(l: Loose): void {
    const p = l.foot(at);
    F.x = p.x;
    F.y = p.y;
    F.z = p.z;
    F.lx = l.lx;
    F.ly = l.ly;
    F.lz = l.lz;
    F.ux = l.ux;
    F.uy = l.uy;
    F.uz = l.uz;
    F.fx = l.fx;
    F.fy = l.fy;
    F.fz = l.fz;
  }

  /** Cars are hard and do not mean it: whatever is in their way goes, whatever falls on them bounces off. */
  private fromCars(p: Readonly<Vec3>): void {
    const n = this.ctx.bodies.near(p, 62, this.near);
    for (let i = 0; i < n; i++) {
      const b = this.near[i];
      if (!b.solid || b.kind === 'blimp' || b.kind === 'balloon' || b.kind === 'moon' || b.kind === 'platform') continue;
      const v = b.velocity;
      const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      for (const l of this.loose) if (l.on && l.away < 70 && (l.awake || speed > 0.6)) this.offCar(b, l);
      // One that is off its lane, or on the pavement, meets the ones that were minding their own business.
      if (speed > 1.8 && b.kind === 'vehicle') this.plough(b, speed);
    }
  }

  private offCar(b: DynamicBody, l: Loose): void {
    const { half: h, right: r, up: u, forward: f, velocity: v } = b;
    const dx = l.x - b.position.x, dy = l.y - b.position.y, dz = l.z - b.position.z;
    const own = Math.min(REACH[l.kind], 0.45) * 0.7;
    if (dx * dx + dy * dy + dz * dz > (Math.sqrt(h.x * h.x + h.y * h.y + h.z * h.z) + own) ** 2) return;
    const px = dx * r.x + dy * r.y + dz * r.z, py = dx * u.x + dy * u.y + dz * u.z, pz = dx * f.x + dy * f.y + dz * f.z;
    const ex = h.x + own - Math.abs(px), ey = h.y + own - Math.abs(py), ez = h.z + own - Math.abs(pz);
    if (ex <= 0 || ey <= 0 || ez <= 0) return;
    // Out through the nearest side; not through the floor.
    const top = py > 0 && ey < ex && ey < ez;
    const across = ex < ez;
    const axis = top ? u : across ? r : f;
    const s = top ? 1 : Math.sign(across ? px : pz) || 1;
    const nx = axis.x * s, ny = axis.y * s, nz = axis.z * s;
    const into = (l.vx - v.x) * nx + (l.vy - v.y) * ny + (l.vz - v.z) * nz;
    const out = Math.min(top ? ey : across ? ex : ez, 0.25);
    l.x += nx * out;
    l.y += ny * out;
    l.z += nz * out;
    if (into >= -0.3) {
      if (!l.awake) l.kick(0, 0, 0, 0, 0, 0);
      return;
    }
    const j = -into * 1.45;
    const hop = top ? 0 : Math.min(5, -into * 0.4) * l.spec.up;
    const w = Math.min(8, -into);
    l.kick(nx * j + u.x * hop, ny * j + u.y * hop, nz * j + u.z * hop, (this.random() - 0.5) * w, (this.random() - 0.5) * w, (this.random() - 0.5) * w);
    if (l.since > 1) l.mine = false;
  }

  private plough(b: DynamicBody, speed: number): void {
    const { half: h, right: r, up: u, forward: f, velocity: v } = b;
    const n = this.around(b.position, Math.sqrt(h.x * h.x + h.y * h.y + h.z * h.z) + 0.4);
    for (let k = 0; k < n; k++) {
      const i = this.found[k];
      if (this.away[i] !== HOME) continue;
      this.pose(i);
      const com = PROPS[this.spots[i].kind].com;
      const dx = F.x + F.ux * com - b.position.x, dy = F.y + F.uy * com - b.position.y, dz = F.z + F.uz * com - b.position.z;
      const px = dx * r.x + dy * r.y + dz * r.z;
      if (Math.abs(px) > h.x + 0.05 || Math.abs(dx * u.x + dy * u.y + dz * u.z) > h.y + 0.5 || Math.abs(dx * f.x + dy * f.y + dz * f.z) > h.z + 0.05) continue;
      const l = this.wake(i);
      if (!l) return;
      const side = px > 0 ? 1.5 : -1.5, up = (2 + speed * 0.3) * l.spec.up, w = l.spec.spin;
      l.kick(v.x * 1.1 + r.x * side + u.x * up, v.y * 1.1 + r.y * side + u.y * up, v.z * 1.1 + r.z * side + u.z * up, (this.random() - 0.5) * w, (this.random() - 0.5) * w, (this.random() - 0.5) * w);
      l.since = 0;
      this.stir(i, v.x * 0.2, v.y * 0.2, v.z * 0.2, false);
      this.burstOpen(l, speed);
    }
  }

  /** The ground shakes outwards from a hard landing: whatever is not bolted down hops as it passes. */
  private ripple(dt: number): void {
    const t = this.thump;
    if (t.hard <= 0) return;
    const from = t.r;
    t.r += 26 * dt;
    const reach = 2 + t.hard * 0.55;
    const n = this.around(t, Math.min(t.r, reach) + 0.2);
    for (let k = 0; k < n; k++) {
      const i = this.found[k];
      const s = this.spots[i];
      if (this.away[i] !== HOME || (PROPS[s.kind].rooted && s.version === 0)) continue;
      const d = Math.sqrt((s.x - t.x) ** 2 + (s.y - t.y) ** 2 + (s.z - t.z) ** 2);
      if (d < from || d >= t.r) continue;
      const l = this.wake(i);
      if (!l) break;
      const r = Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z);
      const up = clamp((t.hard * 0.2 * (1 - d / (reach + 1)) + 0.9) * (0.8 + 0.4 * this.random()), 0.8, 4.2);
      const w = up * 0.55;
      l.kick((l.x / r) * up, (l.y / r) * up, (l.z / r) * up, (this.random() - 0.5) * w, (this.random() - 0.5) * w, (this.random() - 0.5) * w);
      l.since = AGAIN;
    }
    if (t.r > reach) t.hard = 0;
  }

  // -------------------------------------------------------------------------------------------
  // Blows

  strike(center: Vec3, radius: number, velocity: Vec3, slapped: boolean, out: PropHit[]): number {
    if (!this.begun) return 0;
    const v = Math.sqrt(velocity.x * velocity.x + velocity.y * velocity.y + velocity.z * velocity.z);
    let n = 0;
    const found = this.around(center, radius + 0.5);
    for (let k = 0; k < found; k++) {
      const i = this.found[k];
      // The blow before may have taken it along.
      if (this.away[i] !== HOME) continue;
      this.pose(i);
      const s = this.spots[i];
      if (this.gap(s.kind, center.x, center.y, center.z) > radius) continue;
      if (slapped && s.kind === PROP.sign && s.version === 0 && this.lift <= 0) {
        // Signs turn on their posts: they have stood there for years and seen worse.
        const speed = this.spin(i, center, velocity);
        if (speed > 0) n = this.write(out, n, 'sign', s.x + s.ux * 1.9, s.y + s.uy * 1.9, s.z + s.uz * 1.9, speed, slapped);
        continue;
      }
      const l = this.wake(i);
      if (!l) break;
      if (!slapped && s.kind === PROP.mattress && this.lands(velocity, v, l)) {
        this.trampoline(l, v);
        n = this.write(out, n, 'mattress', l.x, l.y, l.z, v, slapped);
        continue;
      }
      this.launch(l, center, velocity, v, slapped);
      this.stir(i, velocity.x * 0.3, velocity.y * 0.3, velocity.z * 0.3, true);
      n = this.write(out, n, l.spec.kind, l.x, l.y, l.z, l.speed, slapped);
      this.burstOpen(l, v);
    }
    for (const l of this.loose) {
      if (!l.on || l.since < AGAIN || l.going) continue;
      if ((l.x - center.x) ** 2 + (l.y - center.y) ** 2 + (l.z - center.z) ** 2 > (radius + REACH[l.kind]) ** 2) continue;
      this.frameOf(l);
      if (this.gap(l.kind, center.x, center.y, center.z) > radius) continue;
      const fresh = l.since > 1.2 || !l.mine;
      if (!slapped && l.kind === PROP.mattress && l.down && this.lands(velocity, v, l)) this.trampoline(l, v);
      else {
        this.launch(l, center, velocity, v, slapped);
        this.burstOpen(l, v);
      }
      if (fresh) n = this.write(out, n, l.spec.kind, l.x, l.y, l.z, l.speed, slapped);
    }
    return n;
  }

  /** Coming down on it, rather than into it. */
  private lands(v: Readonly<Vec3>, speed: number, p: Readonly<Vec3>): boolean {
    const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
    return speed > 3 && (v.x * p.x + v.y * p.y + v.z * p.z) / r < -0.62 * speed;
  }

  /** What mattresses in the street are for. (Whoever landed is thrown back up by the play layer: `springs`.) */
  private trampoline(l: Loose, v: number): void {
    l.since = 0;
    l.mine = true;
    l.awake = false;
    l.down = true;
    l.squashing += Math.min(v, 22) * 0.9;
    this.cue('boing', l, clamp(v / 14, 0.3, 1));
  }

  /** Off it goes: along with whatever hit it, away from its middle, and up. */
  private launch(l: Loose, center: Readonly<Vec3>, velocity: Readonly<Vec3>, v: number, slapped: boolean): void {
    const s = l.spec;
    const r = Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z);
    const nx = l.x / r, ny = l.y / r, nz = l.z / r;
    const vary = 0.88 + 0.24 * this.random();
    // On along the ground, and out from the middle of whatever hit it.
    let { x: dx, y: dy, z: dz } = velocity;
    const rise = dx * nx + dy * ny + dz * nz;
    dx -= nx * rise;
    dy -= ny * rise;
    dz -= nz * rise;
    const along = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let ox = l.x - center.x, oy = l.y - center.y, oz = l.z - center.z;
    const oh = ox * nx + oy * ny + oz * nz;
    ox -= nx * oh;
    oy -= ny * oh;
    oz -= nz * oh;
    const o = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (along > 0.3) {
      dx /= along;
      dy /= along;
      dz /= along;
    }
    if (o > 0.05) {
      ox /= o;
      oy /= o;
      oz /= o;
      if (along <= 0.3) {
        dx = ox;
        dy = oy;
        dz = oz;
      }
    } else {
      ox = dx;
      oy = dy;
      oz = dz;
    }
    let go: number, aside: number, up: number, turn: number;
    if (slapped) {
      // The hand says exactly where.
      go = along * s.go * vary;
      aside = 0;
      up = Math.max(rise, 4.5) * s.up;
      turn = 1.25 + v / 40;
    } else {
      // Very fast is not twice as far: it should still be in the picture when it comes down.
      const fast = v < 24 ? v : 24 + Math.min(v - 24, 30) * 0.45;
      const gentle = clamp(v / 5, 0.25, 1);
      const full = Math.max(0, ox * dx + oy * dy + oz * dz);
      go = fast * (0.42 + 0.68 * full) * s.go * vary;
      aside = (1.6 * gentle + 0.2 * fast) * s.go;
      // High enough to be looked at: a second and a half at a brisk pace.
      up = (3.4 * gentle + 0.31 * fast + Math.max(0, rise) * 0.5) * s.up * (0.9 + 0.2 * this.random());
      turn = 0.55 * gentle + fast / 26;
    }
    l.vx = l.vy = l.vz = 0;
    // Head over heels, forwards, and a bit of everything else.
    const w = s.spin * turn;
    const wild = w * 0.45;
    l.wx = l.wy = l.wz = 0;
    l.kick(
      dx * go + ox * aside + nx * up,
      dy * go + oy * aside + ny * up,
      dz * go + oz * aside + nz * up,
      (ny * dz - nz * dy) * w + (this.random() - 0.5) * wild,
      (nz * dx - nx * dz) * w + (this.random() - 0.5) * wild,
      (nx * dy - ny * dx) * w + (this.random() - 0.5) * wild,
    );
    // Clear of the ground at once, so that the first thing it does is fly.
    l.x += nx * 0.06;
    l.y += ny * 0.06;
    l.z += nz * 0.06;
    l.squashing -= Math.min(up, 12) * (0.12 + s.soft * 0.8);
    l.age = Math.min(l.age, 0.02);
    l.since = 0;
    l.mine = true;
  }

  /** The rest of a pile, when one of it goes. */
  private stir(i: number, vx: number, vy: number, vz: number, mine: boolean): void {
    const pile = this.spots[i].pile;
    if (pile < 0) return;
    const from = this.spots[i];
    for (const k of this.piles[pile]) {
      if (this.away[k] !== HOME) continue;
      const l = this.wake(k);
      if (!l) return;
      const r = Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z);
      const dx = l.x - from.x, dy = l.y - from.y, dz = l.z - from.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const away = (1 + 2.4 * this.random()) / d, up = ((1.6 + 3 * this.random()) * l.spec.up) / r;
      const s = l.spec.spin * 0.8, go = 0.5 + this.random();
      l.kick(vx * go + dx * away + l.x * up, vy * go + dy * away + l.y * up, vz * go + dz * away + l.z * up, (this.random() - 0.5) * s, (this.random() - 0.5) * s, (this.random() - 0.5) * s);
      l.since = 0;
      l.mine = mine;
      if (mine) this.tell(l, false);
      this.burstOpen(l, 2);
    }
  }

  /** What was in it, once. `v`: how hard it was hit (m/s). */
  private burstOpen(l: Loose, v: number): void {
    if (l.spent) return;
    const { x, y, z } = l;
    const vx = l.vx * 0.55, vy = l.vy * 0.55, vz = l.vz * 0.55;
    const b = this.bits;
    l.spent = true;
    switch (l.spec.kind) {
      case 'bin':
        if (l.version === 1) return;
        l.version = 1;
        this.dressLoose(l);
        b.burst('lid', 1, x + l.ux * 0.4, y + l.uy * 0.4, z + l.uz * 0.4, vx * 1.2, vy * 1.2, vz * 1.2, 1.5, 5.5, this.paintOf(l));
        b.burst('scrap', 3, x, y, z, vx, vy, vz, 2.6, 4, [0xe0705c, 0x86b3d9, 0xf3ead2, 0x9db384][l.turn & 3]);
        b.burst('peel', 1, x, y, z, vx, vy, vz, 2, 5);
        if (l.turn % 3 === 0) b.burst('newspaper', 1, x, y, z, vx, vy, vz, 1.6, 5);
        return;
      case 'hydrant':
        if (l.spot < 0) return;
        this.water.burst(this.spots[l.spot].x, this.spots[l.spot].y, this.spots[l.spot].z);
        return;
      case 'mailbox':
        b.burst('letter', 9, x, y, z, vx, vy, vz, 2.8, 5.5);
        return;
      case 'newsbox':
        b.burst('newspaper', 7, x, y, z, vx, vy, vz, 2.6, 5);
        return;
      case 'parkingMeter':
        b.burst('coin', 12, x + l.ux * 0.4, y + l.uy * 0.4, z + l.uz * 0.4, vx, vy, vz, 2.6, 5.5);
        return;
      case 'planter':
        b.burst('petal', 14, x, y, z, vx * 0.7, vy * 0.7, vz * 0.7, 2.6, 3.6, this.paintOf(l), 1.2);
        b.burst('clod', 5, x, y, z, vx, vy, vz, 1.8, 3, 0x6b4a38);
        return;
      case 'binBag':
        b.burst('scrap', 5, x, y, z, vx, vy, vz, 2.6, 4, [0xf3ead2, 0x86b3d9, 0xe59aa9][l.turn % 3]);
        b.burst('peel', 1, x, y, z, vx, vy, vz, 2, 4);
        return;
      case 'cardboardBox':
        // Most are empty. Some have a duck in them; nobody has asked.
        if (l.turn % 6 === 1) this.loosen('duck', x, y, z, vx, vy, vz, 4);
        else b.burst('scrap', 3, x, y, z, vx, vy, vz, 2, 3, 0xe2bd8e, 0.8);
        return;
      case 'crate':
        b.burst('slat', 5, x, y, z, vx, vy, vz, 2.8, 4.2, 0xc49060);
        if (l.turn % 9 === 2) this.loosen('duck', x, y, z, vx, vy, vz, 5);
        return;
      case 'cafeTable':
        b.burst('scrap', 2, x, y, z, vx, vy, vz, 1.6, 4.5, 0xf6f3ec, 0.7);
        return;
      case 'melon':
        l.spent = false;
        if (l.version === 0 && v > 13) this.split(l);
        return;
      case 'balloon':
        l.spent = false;
        if (v < 11) return;
        // Pop.
        l.going = true;
        l.size = 0.02;
        b.burst('scrap', 7, x, y, z, vx, vy, vz, 4, 1.5, this.paintOf(l), 0.7);
    }
  }

  /** Its paint, as an sRGB number again. */
  private paintOf(l: Loose): number {
    const o = (LOOSE_AT + l.index) * LOOK.size + LOOK.paint;
    const k = this.batch.look;
    const s = (u: number): number => Math.round(255 * (u <= 0.0031308 ? u * 12.92 : 1.055 * u ** (1 / 2.4) - 0.055));
    return (s(k[o]) << 16) | (s(k[o + 1]) << 8) | s(k[o + 2]);
  }

  /** One more thing, where there was none: facing the way it goes. */
  private loosen(kind: PropKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, up: number): Loose | null {
    const l = this.room();
    if (!l) return null;
    const r = Math.sqrt(x * x + y * y + z * z);
    const nx = x / r, ny = y / r, nz = z / r;
    const rise = vx * nx + vy * ny + vz * nz;
    let fx = vx - nx * rise, fy = vy - ny * rise, fz = vz - nz * rise;
    let k = Math.sqrt(fx * fx + fy * fy + fz * fz);
    if (k < 0.2) {
      fx = ny - 0.3 * nz;
      fy = -nx;
      fz = 0.3 * nx;
      k = Math.sqrt(fx * fx + fy * fy + fz * fz);
    }
    fx /= k;
    fy /= k;
    fz /= k;
    const com = PROPS[PROP[kind]].com;
    l.stand(PROP[kind], x - nx * com, y - ny * com, z - nz * com, ny * fz - nz * fy, nz * fx - nx * fz, nx * fy - ny * fx, nx, ny, nz, fx, fy, fz);
    l.turn = Math.floor(this.random() * 64);
    l.since = 0;
    // What is only put down stays as it was put.
    const s = l.spec.spin * Math.min(1, (Math.sqrt(vx * vx + vy * vy + vz * vz) + up) / 7);
    l.kick(vx + nx * up, vy + ny * up, vz + nz * up, (this.random() - 0.5) * s, (this.random() - 0.5) * s, (this.random() - 0.5) * s);
    this.dressLoose(l);
    return l;
  }

  /** Sends a sign round on its post; how fast its edge goes (m/s), or 0 when it still turns from last time. */
  private spin(i: number, center: Readonly<Vec3>, v: Readonly<Vec3>): number {
    let slot: Spin | null = null;
    for (const q of this.spins) {
      if (q.spot === i) {
        slot = q;
        break;
      }
      if (q.spot < 0) slot ??= q;
    }
    if (!slot || this.slotOf[i] < 0 || (slot.spot === i && Math.abs(slot.speed) > 12)) return 0;
    if (slot.spot !== i) slot.angle = 0;
    // On which side of the post the hand goes by decides which way round.
    const s = this.spots[i];
    const ox = center.x - s.x, oy = center.y - s.y, oz = center.z - s.z;
    const side = (oy * v.z - oz * v.y) * s.ux + (oz * v.x - ox * v.z) * s.uy + (ox * v.y - oy * v.x) * s.uz;
    const speed = Math.min(30, 14 + 0.6 * Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z));
    slot.spot = i;
    slot.speed = side < 0 ? -speed : speed;
    return speed * 0.47;
  }

  private write(out: PropHit[], n: number, kind: PropKind, x: number, y: number, z: number, speed: number, slapped: boolean): number {
    if (n < out.length) {
      const o = out[n++];
      o.kind = kind;
      o.position.x = x;
      o.position.y = y;
      o.position.z = z;
      o.speed = speed;
    }
    this.emit(kind, x, y, z, speed, slapped);
    return n;
  }

  private tell(l: Loose, slapped: boolean): void {
    this.emit(l.spec.kind, l.x, l.y, l.z, l.speed, slapped);
  }

  private emit(prop: PropKind, x: number, y: number, z: number, speed: number, slapped: boolean): void {
    if (this.news >= NEWS) return;
    this.news++;
    this.ctx.emit({ type: 'propHit', prop, position: { x, y, z }, speed, slapped });
  }

  // -------------------------------------------------------------------------------------------
  // For the hands, the play layer and the story

  nearest(center: Vec3, radius: number, out: Vec3): boolean {
    if (!this.begun) return false;
    let best = radius;
    let found = false;
    const n = this.around(center, radius);
    for (let k = 0; k < n; k++) {
      const i = this.found[k];
      this.pose(i);
      const { kind, version } = this.spots[i];
      const d = this.gap(kind, center.x, center.y, center.z);
      if (d >= best) continue;
      best = d;
      found = true;
      // A sign is hit on its board, everything else in the middle.
      const h = kind === PROP.sign && version === 0 ? 1.55 : PROPS[kind].com;
      out.x = F.x + F.ux * h;
      out.y = F.y + F.uy * h;
      out.z = F.z + F.uz * h;
    }
    for (const l of this.loose) {
      if (!l.on || l.since < 0.5 || l.going) continue;
      if ((l.x - center.x) ** 2 + (l.y - center.y) ** 2 + (l.z - center.z) ** 2 > (radius + REACH[l.kind]) ** 2) continue;
      this.frameOf(l);
      const d = this.gap(l.kind, center.x, center.y, center.z);
      if (d >= best) continue;
      best = d;
      found = true;
      out.x = l.x;
      out.y = l.y;
      out.z = l.z;
    }
    return found;
  }

  spawn(kind: PropKind, position: Vec3, velocity: Vec3): number {
    if (!this.built) this.later.finish();
    const l = this.loosen(kind, position.x, position.y, position.z, velocity.x, velocity.y, velocity.z, 0);
    if (!l) return -1;
    l.kept = true;
    return l.life * LOOSE_MAX + l.index;
  }

  private held(handle: number): Loose | null {
    if (handle < 0) return null;
    const l = this.loose[handle % LOOSE_MAX];
    return l.on && l.kept && l.life === Math.floor(handle / LOOSE_MAX) ? l : null;
  }

  where(handle: number, out: Vec3): boolean {
    const l = this.held(handle);
    if (!l) return false;
    out.x = l.x;
    out.y = l.y;
    out.z = l.z;
    return true;
  }

  remove(handle: number): void {
    const l = this.held(handle);
    if (!l) return;
    // It shrinks away: not in front of everybody.
    l.kept = false;
    l.going = true;
  }

  /** The feet of the fountains running within `radius` of `center`: each lifts whoever drives into it. */
  fountains(center: Vec3, radius: number, out: Vec3[]): number {
    return this.water.list(center, radius, out);
  }

  /** The tops of things that throw one back up: mattresses that lie flat, parasols that stand. */
  springs(center: Vec3, radius: number, out: Vec3[]): number {
    if (!this.begun) return 0;
    let n = 0;
    const count = this.around(center, radius + 1);
    for (let k = 0; k < count && n < out.length; k++) {
      const s = this.spots[this.found[k]];
      const h = s.kind === PROP.mattress ? 0.25 : s.kind === PROP.parasol ? 2.4 : 0;
      if (h > 0) n = top(s.x + s.ux * h, s.y + s.uy * h, s.z + s.uz * h, center, radius, out, n);
    }
    for (const l of this.loose) {
      if (!l.on || l.awake || l.kind !== PROP.mattress || n >= out.length) continue;
      const r = Math.sqrt(l.x * l.x + l.y * l.y + l.z * l.z);
      if (Math.abs(l.ux * l.x + l.uy * l.y + l.uz * l.z) < 0.92 * r) continue;
      const h = 1 + 0.12 / r;
      n = top(l.x * h, l.y * h, l.z * h, center, radius, out, n);
    }
    return n;
  }

  /** What is going on, for the harness and the tests. */
  get counts(): { asleep: number; loose: number; awake: number; bits: number; fountains: number } {
    let loose = 0, awake = 0;
    for (const l of this.loose) {
      if (!l.on) continue;
      loose++;
      if (l.awake) awake++;
    }
    return { asleep: ASLEEP_MAX - this.free.length, loose, awake, bits: this.bits.alive, fountains: this.water.open };
  }

  onEvent(e: GameEvent): void {
    if (e.type !== 'landed' || e.impact < 11 || !this.focus || e.surface === 'roof') return;
    const p = this.focus.position, t = this.thump;
    t.x = p.x;
    t.y = p.y;
    t.z = p.z;
    t.r = 0;
    t.hard = Math.min(e.impact, 30);
  }

  setQuality(q: GameQuality): void {
    this.tier = q.tier;
    const o = COUNTS[q.tier];
    this.batch.mid = o.mid;
    this.batch.far = o.far;
    this.batch.shadow = o.shadow;
    this.bits.limit = o.bits;
    this.water.drops = q.tier === 'low' ? 18 : q.tier === 'medium' ? 26 : DROPS;
    for (let i = o.loose; i < LOOSE_MAX; i++) if (this.loose[i].on) this.giveBack(this.loose[i]);
    this.chooseIn = 0;
  }

  dispose(): void {
    this.later.cancel();
    this.batch.dispose();
    this.marks.dispose();
    this.atlas.dispose();
  }
}

/** Writes a point down if it is near enough. */
function top(x: number, y: number, z: number, center: Readonly<Vec3>, radius: number, out: Vec3[], n: number): number {
  if ((x - center.x) ** 2 + (y - center.y) ** 2 + (z - center.z) ** 2 > radius * radius) return n;
  const o = out[n];
  o.x = x;
  o.y = y;
  o.z = z;
  return n + 1;
}

export function createProps(ctx: LifeContext): CityProps {
  return new CityProps(ctx);
}
