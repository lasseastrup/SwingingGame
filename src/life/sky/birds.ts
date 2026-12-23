/**
 * Pigeons and gulls (VISION §6).
 *
 * Pigeons stand about in flocks, on the paving, on lawns and in rows along the edges of roofs, and
 * peck. Drive up to them slowly and they all stop and look at you; come any faster and they burst up,
 * wheel round between the houses and come down somewhere else. One of them usually can't be bothered.
 *
 * A flock flies after its leader: the leader follows a line through points that were found clear of
 * walls one by one, the others keep to where it was a moment ago, each a little to the side, on a
 * spring that takes a second to pull tight, which is what makes a flock out of a panic.
 *
 * Gulls go round the boats, or whatever part of the harbour is near, and hardly flap at all.
 */
import { Color } from 'three';
import type { DynamicBody, LifeContext, LifeFocus } from '../../contracts/life';
import type { AnchorFeature, GroundSample, RayHit, SphereContact, Vec3 } from '../../contracts/world';
import { mixSeed, mulberry32 } from '../../core/rng';
import type { QualityTier } from '../../render/quality';
import { GROUND_RADIUS, chartToLocal, frameAt, localToChart, newFrame } from '../../world/chart';
import { LOOK, type ToyBatch } from '../kit/toyBatch';
import { within, type Paving } from '../town';

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (t: number): number => {
  const f = clamp(t, 0, 1);
  return f * f * (3 - 2 * f);
};

/** By tier: how many flocks, how many in each, how many gulls. */
const COUNTS: Record<QualityTier, { flocks: number; each: number; gulls: number }> = {
  low: { flocks: 3, each: 8, gulls: 4 },
  medium: { flocks: 5, each: 10, gulls: 6 },
  high: { flocks: 7, each: 14, gulls: 10 },
  ultra: { flocks: 8, each: 16, gulls: 14 },
};
const FLOCKS = 8;
const EACH = 16;
const GULLS = 14;
const FEATHERS = 18;
/** Batch slots the birds need, one after the other. */
export const BIRD_SLOTS = FLOCKS * EACH + GULLS + FEATHERS;

/** Toy pigeons are a size larger than life, like everybody's heads. */
const SIZE = 1.45;
const GULL_SIZE = 1.35;
const PLUMAGE = [0x9aa6b4, 0x9aa6b4, 0x7f8ea0, 0x7f8ea0, 0x5d6272, 0xf1ede4, 0xa98b78] as const;

/** Shapes in the batch. */
export interface BirdShapes {
  sitting: number;
  flying: number;
  gull: number;
  feather: number;
}

/** Somewhere a flock can stand. */
interface Perch {
  /** Its middle, up, the way it runs, and the way out from the wall. */
  p: Vec3;
  up: Vec3;
  along: Vec3;
  out: Vec3;
  /** The row of a roof's edge, or a patch of ground. */
  edge: boolean;
  /** Half its length (m), and a place on it for each. */
  half: number;
  places: Float64Array;
  count: number;
}

const GONE = 0;
const SITS = 1;
const FLIES = 2;
const LANDS = 3;

interface Bird {
  slot: number;
  mode: number;
  p: Vec3;
  v: Vec3;
  /** Facing, as an angle from the perch's way out towards the way it runs; and where it turns to. */
  yaw: number;
  yawTo: number;
  /** Its place in the flock: seconds behind the leader, metres to the side and up. */
  lag: number;
  side: number;
  rise: number;
  /** Seconds until it has noticed; how long it has been up. */
  late: number;
  since: number;
  /** Wings: where in the beat, how wide. */
  beat: number;
  wave: number;
  /** Until it does something else, and what it is doing with its head (s left of a peck). */
  next: number;
  peck: number;
  /** Leaning into a turn, and back when it starts and lands. */
  bank: number;
  rear: number;
  /** 0…1, its own: how it differs from the next one. */
  own: number;
  /** Cannot be bothered. */
  calm: boolean;
}

const WAYS = 40;
const TRAIL = 80;
/** The leader's trail is kept this often (s). */
const NOTE = 1 / 30;

interface Flock {
  birds: Bird[];
  n: number;
  /** On its perch, in the air, or not in town. */
  state: 'none' | 'sits' | 'flies';
  at: Perch;
  to: Perch;
  /** `to` has been found; tries so far; it is on the way there. */
  found: boolean;
  tries: number;
  home: boolean;
  /** The leader's line: points it goes through, how far along it is, how fast (m/s). */
  way: Float64Array;
  ways: number;
  u: number;
  speed: number;
  /** Round what it wheels, which way, where on the circle it is, how high. */
  hub: Vec3;
  turn: number;
  angle: number;
  high: number;
  wheel: number;
  /** Where the leader was: a ring of places, one every `NOTE` seconds. */
  trail: Float64Array;
  noted: number;
  clock: number;
  /** When the leader reached the end, on the flock's clock. */
  ended: number;
  /** Everybody looks at the car. */
  stares: number;
  /** Seconds before it may be frightened again. */
  brave: number;
}

const v3 = (): Vec3 => ({ x: 0, y: 0, z: 0 });
const newPerch = (): Perch => ({ p: v3(), up: v3(), along: v3(), out: v3(), edge: false, half: 1, places: new Float64Array(EACH * 3), count: 0 });

// Scratch.
const a = v3();
const b = v3();
const d = v3();
const l = v3();
const u = v3();
const f = v3();
const c = v3();
/** Which way the last flying one faced: for one that has stopped in the air. */
const faced = { x: 1, y: 0, z: 0 };
const axes = newFrame();
const hit: RayHit = { point: v3(), normal: v3(), distance: 0, surface: 'ground', objectId: -1 };
const ground: GroundSample = { radius: 0, normal: v3(), water: false, surface: 'ground' };
const contacts: SphereContact[] = [{ point: v3(), normal: v3(), depth: 0, surface: 'wall', objectId: -1 }];

const set = (o: Vec3, x: number, y: number, z: number): Vec3 => {
  o.x = x;
  o.y = y;
  o.z = z;
  return o;
};
const dot = (p: Readonly<Vec3>, q: Readonly<Vec3>): number => p.x * q.x + p.y * q.y + p.z * q.z;
const unit = (o: Vec3): number => {
  const k = Math.hypot(o.x, o.y, o.z) || 1;
  o.x /= k;
  o.y /= k;
  o.z /= k;
  return k;
};
const away = (p: Readonly<Vec3>, q: Readonly<Vec3>): number => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

/** A gull's round. */
interface Gull {
  slot: number;
  /** What it goes round, eased; how wide, how high, how fast and which way (rad/s). */
  hub: Vec3;
  r: number;
  h: number;
  w: number;
  angle: number;
  own: number;
  beat: number;
  wave: number;
  /** Until it flaps, or stops. */
  next: number;
  flaps: boolean;
  shown: boolean;
}

interface Feather {
  slot: number;
  p: Vec3;
  v: Vec3;
  left: number;
  own: number;
}

export class Birds {
  readonly flocks: Flock[] = [];
  readonly gulls: Gull[] = [];
  readonly feathers: Feather[] = [];
  private shapes: BirdShapes | null = null;
  private paving: Paving | null = null;
  private counts: { flocks: number; each: number; gulls: number };
  private time = 0;
  private begun = false;
  private lift = 0;
  private readonly random: () => number;
  private readonly last = v3();
  private readonly features: AnchorFeature[] = Array.from({ length: 160 }, () => ({ position: v3(), normal: v3(), kind: 'other', objectId: -1 }));
  private readonly near: DynamicBody[];
  /** Water near the hero, when there is some. */
  private readonly sea = v3();
  private hasSea = false;
  private readonly boats: DynamicBody[] = [];
  private lookIn = 0;
  private feather = 0;

  constructor(
    private readonly ctx: LifeContext,
    private readonly batch: ToyBatch,
    private readonly first: number,
  ) {
    this.random = mulberry32(mixSeed(ctx.seed, 0x91e0));
    this.counts = COUNTS[ctx.quality.tier];
    const r = this.random;
    for (let i = 0; i < FLOCKS; i++) {
      const birds: Bird[] = [];
      for (let k = 0; k < EACH; k++) {
        birds.push({ slot: first + i * EACH + k, mode: GONE, p: v3(), v: v3(), yaw: 0, yawTo: 0, lag: 0, side: 0, rise: 0, late: 0, since: 0, beat: r() * TAU, wave: 0, next: 0, peck: 0, bank: 0, rear: 0, own: r(), calm: false });
      }
      this.flocks.push({
        birds, n: 0, state: 'none', at: newPerch(), to: newPerch(), found: false, tries: 0, home: false, way: new Float64Array(WAYS * 3), ways: 0, u: 0, speed: 0,
        hub: v3(), turn: 1, angle: 0, high: 0, wheel: 0, trail: new Float64Array(TRAIL * 3), noted: 0, clock: 0, ended: Infinity, stares: 0, brave: 0,
      });
    }
    for (let i = 0; i < GULLS; i++) {
      const own = r();
      const radius = 6 + 11 * r();
      this.gulls.push({ slot: first + FLOCKS * EACH + i, hub: v3(), r: radius, h: 4.5 + 9 * r(), w: ((r() < 0.8 ? 1 : -1) * (5 + 2 * r())) / radius, angle: r() * TAU, own, beat: r() * TAU, wave: 0, next: r() * 3, flaps: false, shown: false });
    }
    for (let i = 0; i < FEATHERS; i++) this.feathers.push({ slot: first + FLOCKS * EACH + GULLS + i, p: v3(), v: v3(), left: 0, own: r() });
    const none = { id: -1 } as DynamicBody;
    this.near = Array.from({ length: 64 }, () => none);
  }

  /** What they look like and what they stand on: known once those are made. */
  dress(shapes: BirdShapes, paving: Paving): void {
    this.shapes = shapes;
    this.paving = paving;
    const look = this.batch.look;
    const paint = new Color();
    for (let i = this.first; i < this.first + BIRD_SLOTS; i++) {
      const k = i * LOOK.size;
      paint.set(PLUMAGE[Math.floor(this.random() * PLUMAGE.length)]).toArray(look, k);
      look[k + LOOK.livery] = look[k + LOOK.plate] = -1;
    }
  }

  setTier(tier: QualityTier): void {
    this.counts = COUNTS[tier];
    this.flocks.forEach((o, i) => {
      if (i >= this.counts.flocks) this.dismiss(o);
      else for (let k = this.counts.each; k < o.n; k++) this.hide(o.birds[k]);
      o.n = Math.min(o.n, this.counts.each);
    });
    for (let i = this.counts.gulls; i < GULLS; i++) this.hideGull(this.gulls[i]);
  }

  /** How many are out: for the tests and the harness. */
  tally(): { flocks: number; sitting: number; flying: number; gulls: number; feathers: number } {
    const o = { flocks: 0, sitting: 0, flying: 0, gulls: 0, feathers: 0 };
    for (const k of this.flocks) {
      if (k.state !== 'none') o.flocks++;
      for (let i = 0; i < k.n; i++) {
        if (k.birds[i].mode === SITS) o.sitting++;
        else if (k.birds[i].mode !== GONE) o.flying++;
      }
    }
    for (const g of this.gulls) if (g.shown) o.gulls++;
    for (const g of this.feathers) if (g.left > 0) o.feathers++;
    return o;
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  update(dt: number, focus: LifeFocus): void {
    if (!this.shapes || dt <= 0) return;
    this.time += dt;
    this.lift = focus.lift;
    const p = focus.position;
    const jumped = away(p, this.last) > 60;
    set(this.last, p.x, p.y, p.z);
    if (jumped && this.begun) for (const o of this.flocks) if (o.state !== 'none' && away(o.at.p, p) > 150) this.dismiss(o);
    let looked = 0;
    for (let i = 0; i < this.counts.flocks; i++) {
      const o = this.flocks[i];
      if (o.state !== 'none' && this.lost(o, focus)) this.dismiss(o);
      if (o.state === 'none') {
        // The first time and after a jump they are simply there; otherwise one look a frame for a place.
        const fresh = !this.begun || jumped;
        const tries = fresh ? 7 : looked++ === 0 ? 1 : 0;
        for (let k = 0; k < tries && o.state === 'none'; k++) this.settle(o, focus, i, fresh);
      }
      if (o.state === 'sits') this.sit(o, dt, focus);
      else if (o.state === 'flies') this.fly(o, dt, focus);
    }
    this.begun = true;
    this.circle(dt, focus, jumped);
    this.drift(dt);
    this.batch.touch();
  }

  /** So far off that nobody would miss it. */
  private lost(o: Flock, focus: LifeFocus): boolean {
    const p = o.state === 'sits' ? o.at.p : o.birds[0].p;
    const far = away(p, focus.position);
    if (far > 140) return true;
    if (far < 95) return false;
    set(d, p.x - focus.camera.x, p.y - focus.camera.y, p.z - focus.camera.z);
    return dot(d, focus.cameraForward) < 0.4 * Math.hypot(d.x, d.y, d.z);
  }

  private hide(o: Bird): void {
    o.mode = GONE;
    this.batch.show(o.slot, -1);
  }

  private dismiss(o: Flock): void {
    for (const k of o.birds) this.hide(k);
    o.state = 'none';
    o.n = 0;
  }

  /** Puts a flock on a perch somewhere near the hero, if this look finds one. */
  private settle(o: Flock, focus: LifeFocus, i: number, fresh: boolean): void {
    const r = this.random;
    const p = focus.position;
    const least = fresh ? 11 + 6 * (i % 3) : 36;
    // Where the hero is going, rather than where it has been: somebody has to be driven up to.
    const quick = focus.speed > 5 && r() < 0.7;
    if (quick) {
      localToChart(p.x, p.y, p.z, c);
      frameAt(c.x, c.z, axes);
      this.ahead = Math.atan2(dot(focus.velocity, axes.south), dot(focus.velocity, axes.east));
    }
    const found = this.find(p, least, 86, o.at, quick);
    if (!found) return;
    const far = away(o.at.p, p);
    if (far < least) return;
    if (!fresh && far < 48) {
      set(d, o.at.p.x - focus.camera.x, o.at.p.y - focus.camera.y, o.at.p.z - focus.camera.z);
      if (dot(d, focus.cameraForward) > 0.5 * Math.hypot(d.x, d.y, d.z)) return;
    }
    // Not on top of another flock.
    for (const k of this.flocks) if (k !== o && k.state === 'sits' && away(k.at.p, o.at.p) < 9) return;
    o.state = 'sits';
    o.n = Math.min(this.counts.each, o.at.count);
    o.stares = 0;
    o.brave = 0;
    const lazy = r() < 0.55 ? Math.floor(r() * o.n) : -1;
    for (let k = 0; k < o.n; k++) {
      const q = o.birds[k];
      q.calm = k === lazy;
      this.place(o, q, k);
    }
    for (let k = o.n; k < EACH; k++) this.hide(o.birds[k]);
  }

  private place(o: Flock, q: Bird, k: number): void {
    const r = this.random;
    const s = o.at.places;
    set(q.p, s[k * 3], s[k * 3 + 1], s[k * 3 + 2]);
    set(q.v, 0, 0, 0);
    q.mode = SITS;
    q.yaw = q.yawTo = o.at.edge ? (r() < 0.8 ? 0 : Math.PI) + (r() - 0.5) * 1.1 : r() * TAU;
    q.next = 0.3 + r() * 3;
    q.peck = q.bank = q.rear = q.wave = 0;
    this.batch.show(q.slot, this.shapes!.sitting);
  }

  // -------------------------------------------------------------------------------------------
  // Somewhere to stand

  /** Which way the hero goes, over the chart (rad from the east towards the south). */
  private ahead = 0;

  /** One look for a perch between `least` and `most` metres from `p`, or down the road from it. */
  private find(p: Readonly<Vec3>, least: number, most: number, out: Perch, ahead = false): boolean {
    const r = this.random;
    const height = Math.hypot(p.x, p.y, p.z) - GROUND_RADIUS;
    const edge = height > 14 ? r() < 0.88 : r() < (ahead ? 0.25 : 0.42);
    if (!edge && height > 45) return false;
    localToChart(p.x, p.y, p.z, c);
    const w = ahead ? this.ahead + (r() - 0.5) * (edge ? 1.4 : 0.5) : r() * TAU;
    const far = least + (most - least) * (ahead ? r() : Math.sqrt(r()) * 0.8);
    c.x += Math.cos(w) * far;
    c.z += Math.sin(w) * far;
    return edge ? this.findEdge(c.x, c.y, c.z, out) : this.findGround(c.x, c.z, out);
  }

  /** The edge of a roof: two corners of one building at one height. */
  private findEdge(x0: number, y0: number, z0: number, out: Perch): boolean {
    const r = this.random;
    // Not lower than the street, and seldom higher than one can see from it.
    chartToLocal(x0, clamp(y0 + 8 + (r() - 0.6) * 24, 9, 150), z0, b);
    const n = this.ctx.query.anchorFeaturesNear(b, 26, this.features);
    if (n < 2) return false;
    const start = Math.floor(r() * n);
    for (let i = 0; i < Math.min(n, 12); i++) {
      const s = this.features[(start + i) % n];
      if (s.kind !== 'roofCorner') continue;
      const h = Math.hypot(s.position.x, s.position.y, s.position.z);
      for (let k = 1; k < n; k++) {
        const e = this.features[(start + i + k) % n];
        if (e.kind !== 'roofCorner' || e.objectId !== s.objectId || Math.abs(Math.hypot(e.position.x, e.position.y, e.position.z) - h) > 0.12) continue;
        set(out.along, e.position.x - s.position.x, e.position.y - s.position.y, e.position.z - s.position.z);
        const long = unit(out.along);
        if (long < 4.5 || long > 40) continue;
        set(out.up, s.position.x / h, s.position.y / h, s.position.z / h);
        // Out from the wall: both corners point that way, and each away from the other one.
        const { along, up } = out;
        set(out.out, up.y * along.z - up.z * along.y, up.z * along.x - up.x * along.z, up.x * along.y - up.y * along.x);
        unit(out.out);
        const x = dot(s.normal, out.out), y = dot(e.normal, out.out);
        if (x * y <= 0 || Math.abs(x) < 0.2 || Math.abs(y) < 0.2 || dot(s.normal, along) > -0.1 || dot(e.normal, along) < 0.1) continue;
        if (x < 0) set(out.out, -out.out.x, -out.out.y, -out.out.z);
        if (this.lineUp(s.position, long, out)) return true;
      }
    }
    return false;
  }

  /** Places in a row along an edge that starts at `s`, after making sure it is there and level. */
  private lineUp(s: Readonly<Vec3>, long: number, out: Perch): boolean {
    const r = this.random;
    const { along, up, out: o } = out;
    const IN = 0.13;
    for (const t of [0.15, 0.5, 0.85]) {
      const m = long * t;
      set(b, s.x + along.x * m - o.x * IN + up.x, s.y + along.y * m - o.y * IN + up.y, s.z + along.z * m - o.z * IN + up.z);
      set(d, -up.x, -up.y, -up.z);
      if (!this.ctx.query.raycast(b, d, 1.4, hit) || Math.abs(hit.distance - 1) > 0.05) return false;
    }
    const want = this.counts.each;
    let from = 0.5 + r() * Math.max(0, long - 1 - want * 0.42);
    const first = from;
    out.count = 0;
    for (let k = 0; k < want && from < long - 0.4; k++) {
      out.places.set([s.x + along.x * from - o.x * IN, s.y + along.y * from - o.y * IN, s.z + along.z * from - o.z * IN], k * 3);
      out.count++;
      // Shoulder to shoulder, with a gap where somebody is not on speaking terms.
      from += 0.34 + 0.12 * r() + (r() < 0.14 ? 0.3 + 0.7 * r() : 0);
    }
    const middle = (first + from) / 2;
    out.half = (from - first) / 2;
    out.edge = true;
    set(out.p, s.x + along.x * middle, s.y + along.y * middle, s.z + along.z * middle);
    return out.count >= Math.min(5, want);
  }

  /** A patch of paving or lawn with nothing over it and nobody's car on it. */
  private findGround(x: number, z: number, out: Perch): boolean {
    const r = this.random;
    const y = this.paving!.over(x, z);
    if (y === 0) return false;
    // Behind the houses nobody would see them.
    if (y < 0.1 && !this.ctx.layout.parks.some((q) => within(q, x, z))) return false;
    if (!within(this.ctx.layout.outline, x, z)) return false;
    frameAt(x, z, axes);
    set(out.up, axes.up.x, axes.up.y, axes.up.z);
    set(out.along, axes.east.x, axes.east.y, axes.east.z);
    set(out.out, axes.south.x, axes.south.y, axes.south.z);
    chartToLocal(x, y, z, out.p);
    const { up } = out;
    set(d, -up.x, -up.y, -up.z);
    set(b, out.p.x + up.x * 17, out.p.y + up.y * 17, out.p.z + up.z * 17);
    if (this.ctx.query.raycast(b, d, 16.4, hit)) return false;
    // Room to get away: not a corner between walls.
    set(b, out.p.x + up.x, out.p.y + up.y, out.p.z + up.z);
    let walls = 0;
    for (let i = 0; i < 4; i++) {
      const s = i < 2 ? 1 : -1, q = i % 2 ? out.along : out.out;
      set(a, q.x * s, q.y * s, q.z * s);
      if (this.ctx.query.raycast(b, a, 3.4, hit)) walls++;
    }
    if (walls > 1) return false;
    const spread = y > 0.1 ? 0.52 : 0.72;
    out.count = 0;
    out.edge = false;
    out.half = spread * Math.sqrt(this.counts.each);
    const turn = r() * TAU;
    for (let k = 0; k < this.counts.each * 2 && out.count < this.counts.each; k++) {
      const g = turn + k * 2.39996, m = spread * Math.sqrt(k + 0.5) * (0.85 + 0.3 * r());
      const px = x + Math.cos(g) * m, pz = z + Math.sin(g) * m;
      const h = this.paving!.over(px, pz);
      if (h === 0) continue;
      chartToLocal(px, h + 1.3, pz, b);
      if (this.ctx.query.raycast(b, d, 1.2, hit)) continue;
      chartToLocal(px, h, pz, a);
      out.places.set([a.x, a.y, a.z], out.count * 3);
      out.count++;
    }
    return out.count >= Math.min(5, this.counts.each);
  }

  // -------------------------------------------------------------------------------------------
  // Standing about

  private sit(o: Flock, dt: number, focus: LifeFocus): void {
    const p = focus.position;
    const { at } = o;
    const far = away(p, at.p);
    o.brave -= dt;
    if (far < 40) {
      // How near it may come depends on how fast it is.
      let near = Infinity;
      for (let k = 0; k < o.n; k += 2) near = Math.min(near, away(p, o.birds[k].p));
      const reach = Math.min(12.5, 2.3 + 0.36 * focus.speed);
      if (near < reach && this.lift < 0.2) {
        this.scatter(o, p, focus.speed);
        return;
      }
      if (near < 13 && focus.speed < 9) o.stares = Math.max(o.stares, 0.6);
    }
    o.stares -= dt;
    const float = smooth((this.lift - 0.08) * 1.4);
    for (let k = 0; k < o.n; k++) this.stand(o, at, o.birds[k], dt, p, float);
  }

  /** One pigeon with nothing to do. */
  private stand(o: Flock, on: Perch, q: Bird, dt: number, hero: Readonly<Vec3>, float: number): void {
    const { up, along, out, edge } = on;
    const r = this.random;
    if (o.stares > 0) {
      // All of them, at once, without a word.
      const x = hero.x - q.p.x, y = hero.y - q.p.y, z = hero.z - q.p.z;
      q.yawTo = Math.atan2(x * along.x + y * along.y + z * along.z, x * out.x + y * out.y + z * out.z);
      q.peck = 0;
      q.next = Math.max(q.next, 0.3 + q.own);
    } else {
      q.next -= dt;
      if (q.next <= 0) {
        const what = r();
        q.next = 0.4 + r() * 2.2;
        if (!edge && what < 0.62) q.peck = 0.34 * (1 + Math.floor(r() * 3));
        else if (what < 0.9) q.yawTo = q.yaw + (r() - 0.5) * (edge ? 1.2 : 2.6);
        else if (!edge) {
          // Two steps in the direction it happens to face.
          const m = 0.12 + 0.12 * r();
          const x = (out.x * Math.cos(q.yaw) + along.x * Math.sin(q.yaw)) * m, y = (out.y * Math.cos(q.yaw) + along.y * Math.sin(q.yaw)) * m, z = (out.z * Math.cos(q.yaw) + along.z * Math.sin(q.yaw)) * m;
          set(a, q.p.x + x, q.p.y + y, q.p.z + z);
          if (away(a, on.p) < on.half + 0.4) set(q.p, a.x, a.y, a.z);
        }
      }
    }
    q.peck = Math.max(0, q.peck - dt);
    // Heads turn in jerks: most of the way at once.
    let by = (q.yawTo - q.yaw) % TAU;
    if (by > Math.PI) by -= TAU;
    if (by < -Math.PI) by += TAU;
    q.yaw += by * Math.min(1, dt * 13);
    const beak = q.peck > 0 ? 0.42 * (0.5 - 0.5 * Math.cos((q.peck / 0.34) * TAU)) : 0;
    const k = q.slot * LOOK.size;
    this.batch.look[k + LOOK.lid] = beak;

    const s = Math.sin(q.yaw), t = Math.cos(q.yaw);
    set(f, out.x * t + along.x * s, out.y * t + along.y * s, out.z * t + along.z * s);
    set(u, up.x, up.y, up.z);
    let h = 0;
    if (float > 0) {
      // The Moon has them. They have not noticed, or are not going to mention it.
      h = float * (0.5 + 3.4 * q.own) + 0.12 * float * Math.sin(this.time * 0.8 + q.own * 40);
      q.yawTo += dt * float * (q.own - 0.5) * 0.9;
      const w = 0.45 * float * Math.sin(this.time * 0.37 + q.own * 90);
      const x = 0.45 * float * Math.cos(this.time * 0.29 + q.own * 50);
      u.x += f.x * w + along.x * x;
      u.y += f.y * w + along.y * x;
      u.z += f.z * w + along.z * x;
    }
    this.pose(q, h, up);
  }

  /** Draws one from `u` and `f`, `h` metres over where it is. */
  private pose(q: Bird, h: number, up: Readonly<Vec3>): void {
    unit(u);
    // left = up × forward, then forward again, square to both.
    set(l, u.y * f.z - u.z * f.y, u.z * f.x - u.x * f.z, u.x * f.y - u.y * f.x);
    unit(l);
    set(f, l.y * u.z - l.z * u.y, l.z * u.x - l.x * u.z, l.x * u.y - l.y * u.x);
    const { p } = q;
    this.batch.place(q.slot, p.x + up.x * h, p.y + up.y * h, p.z + up.z * h, l.x, l.y, l.z, u.x, u.y, u.z, f.x, f.y, f.z, SIZE);
  }

  // -------------------------------------------------------------------------------------------
  // Up

  /** Something loud, heavy or fast at `p`: every flock within `radius` takes off. */
  alarm(p: Readonly<Vec3>, radius: number, speed: number): void {
    if (this.lift > 0.2) return;
    for (const o of this.flocks) if (o.state === 'sits' && o.brave <= 0 && away(o.at.p, p) < radius + o.at.half) this.scatter(o, p, speed);
  }

  private scatter(o: Flock, p: Readonly<Vec3>, speed: number): void {
    const r = this.random;
    const { at } = o;
    const { up } = at;
    o.state = 'flies';
    o.found = o.home = false;
    o.tries = 0;
    o.u = 0;
    o.speed = 4.5;
    o.clock = 0;
    o.noted = 0;
    o.ended = Infinity;
    o.wheel = 0;
    o.turn = r() < 0.5 ? 1 : -1;
    o.high = 0;
    // Away from whatever it was, and up.
    set(d, at.p.x - p.x, at.p.y - p.y, at.p.z - p.z);
    const rise = dot(d, up);
    set(d, d.x - up.x * rise, d.y - up.y * rise, d.z - up.z * rise);
    if (unit(d) < 0.2) set(d, at.out.x, at.out.y, at.out.z);
    // From the edge of a roof there is only one way to go.
    if (at.edge) {
      set(d, d.x * 0.6 + at.out.x, d.y * 0.6 + at.out.y, d.z * 0.6 + at.out.z);
      unit(d);
    }
    o.angle = Math.atan2(dot(d, at.along), dot(d, at.out));
    set(o.hub, at.p.x + d.x * 5, at.p.y + d.y * 5, at.p.z + d.z * 5);
    o.ways = 0;
    this.addWay(o, at.p.x + up.x * 0.6, at.p.y + up.y * 0.6, at.p.z + up.z * 0.6);
    set(a, at.p.x + d.x * 4 + up.x * 3.4, at.p.y + d.y * 4 + up.y * 3.4, at.p.z + d.z * 4 + up.z * 3.4);
    this.addWay(o, a.x, a.y, a.z);
    for (let i = 0; i < 3; i++) this.plan(o);
    this.note(o);

    let down = 0;
    for (let k = 0; k < o.n; k++) {
      const q = o.birds[k];
      const far = away(q.p, p);
      const flying = q.mode !== SITS;
      q.since = 0;
      // A shock running through them, from the near side to the far.
      q.late = flying ? 0 : q.calm && speed < 15 && far > 1.7 ? 2.2 + 3 * r() : 0.01 + Math.min(0.55, far / 26) + 0.12 * r();
      q.lag = 0.12 + 1.15 * r() ** 1.3;
      q.side = (r() - 0.5) * 5.2;
      q.rise = (r() - 0.5) * 2.6;
      q.mode = FLIES;
      if (flying) continue;
      // Its first jump: away from the thing, up, and a little wherever.
      set(a, q.p.x - p.x, q.p.y - p.y, q.p.z - p.z);
      const h = dot(a, up);
      set(a, a.x - up.x * h, a.y - up.y * h, a.z - up.z * h);
      unit(a);
      const go = 2.2 + 2.2 * r() + Math.min(3, speed * 0.12), climb = 3.6 + 2.4 * r();
      set(q.v, a.x * go + up.x * climb + (r() - 0.5) * 2, a.y * go + up.y * climb + (r() - 0.5) * 2, a.z * go + up.z * climb + (r() - 0.5) * 2);
      if (down < 3 + Math.min(3, speed / 6) && r() < 0.5) {
        this.shed(q.p, up);
        down++;
      }
    }
    if (away(at.p, this.last) < 30) this.ctx.emit({ type: 'cue', cue: 'gust', position: { ...at.p }, strength: 0.4 });
  }

  /** A clear way from `p` to `q`, with room for the wings of those on the outside. */
  private clear(px: number, py: number, pz: number, q: Readonly<Vec3>): boolean {
    set(f, q.x - px, q.y - py, q.z - pz);
    const long = unit(f);
    const h = Math.hypot(px, py, pz);
    // Sideways, level.
    set(l, (py * f.z - pz * f.y) / h, (pz * f.x - px * f.z) / h, (px * f.y - py * f.x) / h);
    const m = Math.hypot(l.x, l.y, l.z) || 1;
    for (const s of [0, 1.9, -1.9]) {
      set(b, px + (l.x / m) * s, py + (l.y / m) * s, pz + (l.z / m) * s);
      if (this.ctx.query.raycast(b, f, long + 1, hit)) return false;
    }
    return this.ctx.query.collideSphere(q, 2.4, contacts) === 0;
  }

  private addWay(o: Flock, x: number, y: number, z: number): void {
    if (o.ways >= WAYS) return;
    o.way.set([x, y, z], o.ways * 3);
    o.ways++;
  }

  /** One more point for the leader. */
  private plan(o: Flock): void {
    if (o.ways >= WAYS - 2) return;
    const k = (o.ways - 1) * 3;
    const x = o.way[k], y = o.way[k + 1], z = o.way[k + 2];
    const { up, along, out } = o.at;
    // Down to the new place as soon as there is one and the way is clear.
    if (o.found && o.wheel >= 4) {
      const t = o.to;
      const side = t.edge ? 4.5 : 0;
      set(a, t.p.x + t.up.x * 4.2 + t.out.x * side, t.p.y + t.up.y * 4.2 + t.out.y * side, t.p.z + t.up.z * 4.2 + t.out.z * side);
      if (this.clear(x, y, z, a)) {
        this.addWay(o, a.x, a.y, a.z);
        // One more past it, for the line to end smoothly.
        this.addWay(o, t.p.x, t.p.y, t.p.z);
        o.home = true;
        return;
      }
      if (o.wheel % 4 === 3) o.found = false;
    }
    o.wheel++;
    // Round, and a little higher every time; closer in where there is no room.
    o.angle += o.turn * (0.95 + 0.3 * this.random());
    o.high = Math.min(o.high + 2.6, 15);
    const s = Math.sin(o.angle), t = Math.cos(o.angle);
    for (let i = 0; i < 5; i++) {
      const r = [14, 9.5, 6, 11, 4][i], h = 4.5 + o.high + (i > 2 ? 6 : 0);
      set(a, o.hub.x + (out.x * t + along.x * s) * r + up.x * h, o.hub.y + (out.y * t + along.y * s) * r + up.y * h, o.hub.z + (out.z * t + along.z * s) * r + up.z * h);
      if (away(a, set(b, x, y, z)) > 2.5 && this.clear(x, y, z, a)) {
        this.addWay(o, a.x, a.y, a.z);
        return;
      }
    }
    // Boxed in: straight up, and round the other way.
    o.turn = -o.turn;
    o.high += 5;
    this.addWay(o, x + up.x * 6, y + up.y * 6, z + up.z * 6);
  }

  /** The leader's place at `t` along its line, into `a`; how it goes there into `d` (per unit of `t`). */
  private along(o: Flock, t: number): void {
    const last = o.ways - 1;
    const i = clamp(Math.floor(t), 0, Math.max(0, last - 1)), w = clamp(t - i, 0, 1);
    const p0 = Math.max(0, i - 1) * 3, p1 = i * 3, p2 = Math.min(last, i + 1) * 3, p3 = Math.min(last, i + 2) * 3;
    const g = o.way;
    const w2 = w * w, w3 = w2 * w;
    for (let k = 0; k < 3; k++) {
      const m1 = (g[p2 + k] - g[p0 + k]) / 2, m2 = (g[p3 + k] - g[p1 + k]) / 2;
      const x = (2 * w3 - 3 * w2 + 1) * g[p1 + k] + (w3 - 2 * w2 + w) * m1 + (3 * w2 - 2 * w3) * g[p2 + k] + (w3 - w2) * m2;
      const y = (6 * w2 - 6 * w) * g[p1 + k] + (3 * w2 - 4 * w + 1) * m1 + (6 * w - 6 * w2) * g[p2 + k] + (3 * w2 - 2 * w) * m2;
      if (k === 0) {
        a.x = x;
        d.x = y;
      } else if (k === 1) {
        a.y = x;
        d.y = y;
      } else {
        a.z = x;
        d.z = y;
      }
    }
  }

  /** Where the leader is now goes into the trail. */
  private note(o: Flock): void {
    this.along(o, o.u);
    o.trail.set([a.x, a.y, a.z], (o.noted % TRAIL) * 3);
    o.noted++;
  }

  private fly(o: Flock, dt: number, focus: LifeFocus): void {
    // The leader.
    const end = o.home ? o.ways - 2 : o.ways;
    if (o.ended === Infinity) {
      if (!o.home && o.ways - o.u < 4) this.plan(o);
      o.speed += ((o.home && end - o.u < 1 ? 7.5 : 11) - o.speed) * Math.min(1, dt * 1.6);
      this.along(o, o.u);
      o.u = Math.min(o.u + (o.speed * dt) / Math.max(1, Math.hypot(d.x, d.y, d.z)), o.home ? end : o.ways - 1.05);
      if (o.home && o.u >= end) o.ended = o.clock;
    }
    o.clock += dt;
    while (o.noted * NOTE <= o.clock) this.note(o);
    // Somewhere to go: one look a frame, farther afield the longer it takes.
    if (!o.found && !o.home && o.clock > 0.5) {
      set(u, o.at.p.x, o.at.p.y, o.at.p.z);
      const wide = Math.min(75, 26 + o.tries * 0.8);
      o.tries++;
      if (this.find(u, 12, wide, o.to) && away(o.to.p, focus.position) > 20 && o.to.count >= Math.min(o.n, 6)) o.found = true;
    }

    let up = 0;
    for (let k = 0; k < o.n; k++) {
      const q = o.birds[k];
      if (q.mode === FLIES) this.follow(o, q, dt, focus);
      else if (q.mode === LANDS) this.comeDown(o, q, k, dt, focus);
      // Those who sit already sit on the new place.
      if (q.mode === SITS) this.stand(o, o.to, q, dt, focus.position, 0);
      else up++;
    }
    const down = o.ended < Infinity;
    if (up === 0 || (down && away(focus.position, o.to.p) < Math.min(10, 1.5 + 0.3 * focus.speed) + o.to.half)) {
      const old = o.at;
      o.at = o.to;
      o.to = old;
      o.state = 'sits';
      o.brave = 1;
      // Not even down yet, and there it is again.
      if (up > 0) this.scatter(o, focus.position, focus.speed);
    }
    if (o.clock > 40 && o.ended === Infinity) this.dismissQuietly(o, focus);
  }

  /** It found nowhere to go: it is not seen again, once nobody looks. */
  private dismissQuietly(o: Flock, focus: LifeFocus): void {
    const p = o.birds[0].p;
    set(d, p.x - focus.camera.x, p.y - focus.camera.y, p.z - focus.camera.z);
    if (dot(d, focus.cameraForward) < 0.3 * Math.hypot(d.x, d.y, d.z) || Math.hypot(d.x, d.y, d.z) > 90) this.dismiss(o);
  }

  /** Where the leader was `ago` seconds before now, into `b`; how fast it went, into `d`. */
  private before(o: Flock, ago: number): void {
    const t = clamp((o.clock - ago) / NOTE, Math.max(0, o.noted - TRAIL + 2), o.noted - 1.001);
    const i = Math.max(0, Math.floor(t)), w = t - i;
    const x = (i % TRAIL) * 3, y = (Math.min(i + 1, o.noted - 1) % TRAIL) * 3;
    const g = o.trail;
    set(b, g[x] + (g[y] - g[x]) * w, g[x + 1] + (g[y + 1] - g[x + 1]) * w, g[x + 2] + (g[y + 2] - g[x + 2]) * w);
    set(d, (g[y] - g[x]) / NOTE, (g[y + 1] - g[x + 1]) / NOTE, (g[y + 2] - g[x + 2]) / NOTE);
  }

  private follow(o: Flock, q: Bird, dt: number, focus: LifeFocus): void {
    if (q.late > 0) {
      // It has not noticed yet. Or it has, and is thinking about it.
      q.late -= dt;
      if (q.late <= 0) this.batch.show(q.slot, this.shapes!.flying);
      if (q.late > 0) {
        o.stares = 1;
        this.stand(o, o.at, q, dt, focus.position, 0);
        if (q.calm && away(q.p, focus.position) < 1.5) q.late = 0.01;
        return;
      }
    }
    q.since += dt;
    if (o.clock - q.lag >= o.ended) {
      q.mode = LANDS;
      q.since = 0;
      return;
    }
    const { up } = o.at;
    this.before(o, q.lag);
    // To its own side of the leader's way; the flock breathes.
    const m = 1 + 0.3 * Math.sin(this.time * 0.9 + q.own * 6);
    set(l, up.y * d.z - up.z * d.y, up.z * d.x - up.x * d.z, up.x * d.y - up.y * d.x);
    unit(l);
    const side = q.side * m, rise = q.rise * m;
    set(a, b.x + l.x * side + up.x * rise - q.p.x, b.y + l.y * side + up.y * rise - q.p.y, b.z + l.z * side + up.z * rise - q.p.z);
    const tight = smooth((q.since - 0.1) / 1.3);
    const k = 8 * tight, e = 5 * tight;
    let x = a.x * k + (d.x - q.v.x) * e, y = a.y * k + (d.y - q.v.y) * e, z = a.z * k + (d.z - q.v.z) * e;
    const hard = Math.hypot(x, y, z);
    if (hard > 36) {
      x *= 36 / hard;
      y *= 36 / hard;
      z *= 36 / hard;
    }
    this.shy(q, focus);
    x += c.x;
    y += c.y;
    z += c.z;
    this.move(q, x, y, z, dt, up, 17);
    // Hard work to begin with, then easier, with rests on the way down.
    const climbs = dot(q.v, up);
    const rests = q.since > 1.6 && climbs < 0.6 && Math.sin(this.time * 1.9 + q.own * 30) > 0.15;
    this.flap(q, dt, rests ? 0 : 1 - smooth((q.since - 0.3) / 1.6));
    q.rear += ((q.since < 0.5 ? 0.85 : 0.08) - q.rear) * Math.min(1, dt * 6);
    this.soar(q, up);
  }

  /** Pushes away from the car when it comes really close, into `c`. */
  private shy(q: Bird, focus: LifeFocus): void {
    set(c, 0, 0, 0);
    const x = q.p.x - focus.position.x, y = q.p.y - focus.position.y, z = q.p.z - focus.position.z;
    const far = Math.hypot(x, y, z);
    if (far > 3.4 || far < 0.01) return;
    const k = ((3.4 - far) * 26) / far;
    set(c, x * k, y * k, z * k);
  }

  private move(q: Bird, x: number, y: number, z: number, dt: number, up: Readonly<Vec3>, most: number): void {
    const { v, p } = q;
    // How hard it is pushed sideways is how far it leans.
    const quick = Math.hypot(v.x, v.y, v.z) || 1;
    set(l, (up.y * v.z - up.z * v.y) / quick, (up.z * v.x - up.x * v.z) / quick, (up.x * v.y - up.y * v.x) / quick);
    const lean = clamp((x * l.x + y * l.y + z * l.z) / 13, -0.95, 0.95);
    q.bank += (lean - q.bank) * Math.min(1, dt * 5);
    v.x += x * dt;
    v.y += y * dt;
    v.z += z * dt;
    const s = Math.hypot(v.x, v.y, v.z);
    if (s > most) {
      v.x *= most / s;
      v.y *= most / s;
      v.z *= most / s;
    }
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
  }

  /** The wings: `work` 1 taking off … 0 gliding. */
  private flap(q: Bird, dt: number, work: number): void {
    const glides = work <= 0;
    q.beat = (q.beat + dt * TAU * (glides ? 1.2 : 6.6 + 3.2 * work + q.own * 0.8)) % (TAU * 64);
    q.wave += ((glides ? 0.12 : 0.72 + 0.42 * work) - q.wave) * Math.min(1, dt * 9);
    const k = q.slot * LOOK.size;
    this.batch.look[k + LOOK.limb] = q.beat;
    this.batch.look[k + LOOK.wave] = q.wave;
    this.batch.look[k + LOOK.lid] = 0;
  }

  /** Draws a flying one: along its way, leaning into the turn, reared up while it starts and lands. */
  private soar(q: Bird, up: Readonly<Vec3>): void {
    const s = Math.hypot(q.v.x, q.v.y, q.v.z);
    if (s > 0.3) set(f, q.v.x / s, q.v.y / s, q.v.z / s);
    else set(f, faced.x, faced.y, faced.z);
    // Its nose stays nearer the level than its way does.
    const h = dot(f, up);
    set(f, f.x - up.x * h * 0.55, f.y - up.y * h * 0.55, f.z - up.z * h * 0.55);
    unit(f);
    set(l, up.y * f.z - up.z * f.y, up.z * f.x - up.x * f.z, up.x * f.y - up.y * f.x);
    if (unit(l) < 0.05) set(l, 1, 0, 0);
    set(u, f.y * l.z - f.z * l.y, f.z * l.x - f.x * l.z, f.x * l.y - f.y * l.x);
    // Reared up, but never on its tail: that would be a rocket.
    const rear = Math.min(q.rear, Math.max(0, 0.92 - Math.asin(clamp(dot(f, up), -1, 1))));
    const cr = Math.cos(rear), sr = Math.sin(rear), cb = Math.cos(q.bank), sb = Math.sin(q.bank);
    const fx = f.x * cr + u.x * sr, fy = f.y * cr + u.y * sr, fz = f.z * cr + u.z * sr;
    set(u, u.x * cr - f.x * sr, u.y * cr - f.y * sr, u.z * cr - f.z * sr);
    set(f, fx, fy, fz);
    set(faced, fx, fy, fz);
    set(u, u.x * cb + l.x * sb, u.y * cb + l.y * sb, u.z * cb + l.z * sb);
    this.pose(q, 0, up);
  }

  // -------------------------------------------------------------------------------------------
  // Down

  private comeDown(o: Flock, q: Bird, k: number, dt: number, focus: LifeFocus): void {
    const { to } = o;
    q.since += dt;
    const g = (k % to.count) * 3, s = to.places;
    // More birds than places: the last ones stand behind the first.
    const over = Math.floor(k / to.count) * 0.3;
    set(a, s[g] - to.out.x * over - q.p.x, s[g + 1] - to.out.y * over - q.p.y, s[g + 2] - to.out.z * over - q.p.z);
    const far = Math.hypot(a.x, a.y, a.z);
    if (far < 0.22 || q.since > 9) {
      set(q.p, q.p.x + a.x, q.p.y + a.y, q.p.z + a.z);
      set(q.v, 0, 0, 0);
      q.mode = SITS;
      q.yaw = Math.atan2(dot(f, to.along), dot(f, to.out));
      q.yawTo = to.edge ? (this.random() < 0.8 ? 0 : Math.PI) + (this.random() - 0.5) : q.yaw + (this.random() - 0.5);
      q.next = 0.5 + this.random() * 2;
      q.peck = 0;
      this.batch.show(q.slot, this.shapes!.sitting);
      return;
    }
    const up = to.up;
    // In over the edge, then down on to it.
    const h = dot(a, up);
    const flat = Math.sqrt(Math.max(0, far * far - h * h));
    const over_ = Math.min(2.2, flat * 0.36);
    set(b, a.x + up.x * over_, a.y + up.y * over_, a.z + up.z * over_);
    const m = unit(b);
    const quick = clamp(m * 1.9, 1.1, 9);
    const e = 5.5;
    this.shy(q, focus);
    this.move(q, (b.x * quick - q.v.x) * e + c.x, (b.y * quick - q.v.y) * e + c.y, (b.z * quick - q.v.z) * e + c.z, dt, up, 12);
    const flare = 1 - smooth((far - 0.4) / 3.4);
    this.flap(q, dt, 0.25 + 0.75 * flare);
    q.rear += (0.75 * flare - q.rear) * Math.min(1, dt * 8);
    this.soar(q, up);
  }

  // -------------------------------------------------------------------------------------------
  // Feathers

  private shed(p: Readonly<Vec3>, up: Readonly<Vec3>): void {
    const r = this.random;
    const o = this.feathers[this.feather++ % FEATHERS];
    set(o.p, p.x + up.x * (0.3 + r()), p.y + up.y * (0.3 + r()), p.z + up.z * (0.3 + r()));
    set(o.v, (r() - 0.5) * 3 + up.x * (2 + 2 * r()), (r() - 0.5) * 3 + up.y * (2 + 2 * r()), (r() - 0.5) * 3 + up.z * (2 + 2 * r()));
    o.left = 4 + 2 * r();
    this.batch.show(o.slot, this.shapes!.feather);
  }

  private drift(dt: number): void {
    for (const o of this.feathers) {
      if (o.left <= 0) continue;
      o.left -= dt;
      const h = Math.hypot(o.p.x, o.p.y, o.p.z);
      const low = h - this.paving!.radius(o.p) < 0.03;
      if (o.left <= 0) {
        this.batch.show(o.slot, -1);
        continue;
      }
      set(u, o.p.x / h, o.p.y / h, o.p.z / h);
      // Down like a feather: to and fro, always as if it might change its mind.
      const t = this.time * 2.6 + o.own * 50;
      const fall = low ? 0 : -0.62 - 0.35 * Math.cos(t * 2) + this.lift * 1.1;
      set(a, 1 - u.x * u.x, -u.x * u.y, -u.x * u.z);
      unit(a);
      const sway = low ? 0 : 1.1 * Math.cos(t);
      const e = Math.min(1, dt * 3.4);
      o.v.x += (a.x * sway + u.x * fall - o.v.x) * e;
      o.v.y += (a.y * sway + u.y * fall - o.v.y) * e;
      o.v.z += (a.z * sway + u.z * fall - o.v.z) * e;
      o.p.x += o.v.x * dt;
      o.p.y += o.v.y * dt;
      o.p.z += o.v.z * dt;
      set(b, u.y * a.z - u.z * a.y, u.z * a.x - u.x * a.z, u.x * a.y - u.y * a.x);
      const w = low ? 0 : 0.8 * Math.sin(t);
      const s = Math.sin(o.own * 6 + (low ? 0 : this.time * 0.7)), k = Math.cos(o.own * 6 + (low ? 0 : this.time * 0.7));
      set(f, a.x * k + b.x * s, a.y * k + b.y * s, a.z * k + b.z * s);
      set(u, u.x + a.x * w, u.y + a.y * w, u.z + a.z * w);
      unit(u);
      set(l, u.y * f.z - u.z * f.y, u.z * f.x - u.x * f.z, u.x * f.y - u.y * f.x);
      unit(l);
      set(f, l.y * u.z - l.z * u.y, l.z * u.x - l.x * u.z, l.x * u.y - l.y * u.x);
      this.batch.place(o.slot, o.p.x, o.p.y, o.p.z, l.x, l.y, l.z, u.x, u.y, u.z, f.x, f.y, f.z, SIZE * Math.min(1, o.left * 2));
    }
  }

  // -------------------------------------------------------------------------------------------
  // Gulls

  private hideGull(g: Gull): void {
    g.shown = false;
    this.batch.show(g.slot, -1);
  }

  private circle(dt: number, focus: LifeFocus, jumped: boolean): void {
    const p = focus.position;
    this.lookIn -= dt;
    if (this.lookIn <= 0 || jumped) {
      this.lookIn = 0.5;
      // Boats, for the crumbs.
      const n = this.ctx.bodies.near(p, 120, this.near);
      this.boats.length = 0;
      for (let i = 0; i < n; i++) if (this.near[i].kind === 'boat') this.boats.push(this.near[i]);
      if (this.hasSea && away(this.sea, p) > 120) this.hasSea = false;
      localToChart(p.x, p.y, p.z, c);
      const cx = c.x, cz = c.z;
      for (let i = 0; i < 6 && !this.hasSea; i++) {
        const w = this.random() * TAU, far = 20 + 65 * this.random();
        chartToLocal(cx + Math.cos(w) * far, 0, cz + Math.sin(w) * far, a);
        if (!this.ctx.query.groundAt(a, ground).water) continue;
        const h = Math.hypot(a.x, a.y, a.z);
        set(this.sea, (a.x / h) * ground.radius, (a.y / h) * ground.radius, (a.z / h) * ground.radius);
        this.hasSea = true;
      }
    }
    for (let i = 0; i < this.counts.gulls; i++) {
      const g = this.gulls[i];
      const boat = this.boats.length > 0 && i % 4 !== 3 ? this.boats[i % this.boats.length] : null;
      const goal = boat ? boat.position : this.hasSea ? this.sea : null;
      if (g.shown && away(g.hub, p) > 170) this.hideGull(g);
      if (!g.shown) {
        // There when one looks round, not when one watches.
        if (!goal || (this.begun && !jumped && away(goal, p) < 40)) continue;
        set(g.hub, goal.x, goal.y, goal.z);
        g.shown = true;
        this.batch.show(g.slot, this.shapes!.gull);
      } else if (goal) {
        set(a, goal.x - g.hub.x, goal.y - g.hub.y, goal.z - g.hub.z);
        const far = Math.hypot(a.x, a.y, a.z);
        if (far > 0.001) {
          const k = Math.min(1, (Math.min(far * 0.9, 7) * dt) / far);
          set(g.hub, g.hub.x + a.x * k, g.hub.y + a.y * k, g.hub.z + a.z * k);
        }
      }
      const h = Math.hypot(g.hub.x, g.hub.y, g.hub.z);
      set(u, g.hub.x / h, g.hub.y / h, g.hub.z / h);
      set(a, -u.z, 0, u.x);
      unit(a);
      set(b, u.y * a.z - u.z * a.y, u.z * a.x - u.x * a.z, u.x * a.y - u.y * a.x);
      g.angle = (g.angle + g.w * dt) % TAU;
      const r = g.r * (1 + 0.22 * Math.sin(g.angle * 2 + g.own * 9));
      const s = Math.sin(g.angle), t = Math.cos(g.angle);
      const high = g.h + 1.6 * Math.sin(this.time * 0.4 + g.own * 20) + this.lift * 5;
      const x = g.hub.x + (a.x * t + b.x * s) * r + u.x * high, y = g.hub.y + (a.y * t + b.y * s) * r + u.y * high, z = g.hub.z + (a.z * t + b.z * s) * r + u.z * high;
      const way = Math.sign(g.w);
      set(f, (b.x * t - a.x * s) * way, (b.y * t - a.y * s) * way, (b.z * t - a.z * s) * way);
      // Leaning into the round.
      const bank = 0.5;
      set(d, -(a.x * t + b.x * s), -(a.y * t + b.y * s), -(a.z * t + b.z * s));
      set(u, u.x + d.x * bank, u.y + d.y * bank, u.z + d.z * bank);
      unit(u);
      set(l, u.y * f.z - u.z * f.y, u.z * f.x - u.x * f.z, u.x * f.y - u.y * f.x);
      unit(l);
      set(f, l.y * u.z - l.z * u.y, l.z * u.x - l.x * u.z, l.x * u.y - l.y * u.x);
      this.batch.place(g.slot, x, y, z, l.x, l.y, l.z, u.x, u.y, u.z, f.x, f.y, f.z, GULL_SIZE);
      g.next -= dt;
      if (g.next <= 0) {
        g.flaps = !g.flaps;
        g.next = g.flaps ? 0.8 + g.own : 2.2 + 3.5 * this.random();
      }
      g.beat = (g.beat + dt * TAU * (g.flaps ? 2.7 : 0.5)) % (TAU * 64);
      g.wave += ((g.flaps ? 0.5 : 0.09) - g.wave) * Math.min(1, dt * 5);
      this.batch.look[g.slot * LOOK.size + LOOK.limb] = g.beat;
      this.batch.look[g.slot * LOOK.size + LOOK.wave] = g.wave;
    }
  }
}
