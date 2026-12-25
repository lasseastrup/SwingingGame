/**
 * The location scout: finds the spots a story needs in whatever city the seed has made. A straight
 * piece of high street, a kerb to stand on, a roof of the right height near by, its edge towards the
 * street, the square, somebody's garden, the quay. Everything is read off the layout and checked by
 * asking the world, so a mission is written once and plays on every planet.
 *
 * Spots are on the ground (or roof) for feet; the car's own centre stands `STAND_HEIGHT` above.
 */
import type { CityLayout, DistrictId, LandmarkKind, Lot, Point2, StreetLine } from '../contracts/city';
import { STAND_HEIGHT } from '../contracts/game';
import type { Vec3, WorldQuery } from '../contracts/world';
import { newAnchorFeature, newGroundSample, newRayHit, newSphereContact, OBJECT_IDS, type AnchorFeature } from '../contracts/world';
import { addScaled, copy, v3 } from '../sim/vec';
import { chartToLocal, frameAt, localToChart, newFrame } from '../world/chart';
import { chartDirection, chartLength, pointAlong, subRoute } from '../world/content/route';
import { roofAt } from '../world/content/sparks';
import { SAME } from '../world/layout/polygon';

export interface Spot {
  /** Where feet go (planet-local metres). */
  point: Vec3;
  /** The way one faces there: unit, along the ground. */
  ahead: Vec3;
  /** Chart metres. */
  x: number;
  z: number;
}

export interface RoofSpot extends Spot {
  /** Metres above the city's ground. */
  height: number;
  lot: Lot;
}

/** A piece of street without corners. */
export interface Stretch {
  street: StreetLine;
  /** The centreline, from its start to its end (chart metres). */
  points: Point2[];
  length: number;
  /** Kerb to kerb. */
  width: number;
}

/** From the kerb to where people stand on the pavement (m). */
const PAVEMENT = 1.1;
/** People on a roof stand this far in from its edge (m). */
const PARAPET = 0.9;

interface KnownStreet {
  street: StreetLine;
  line: readonly Point2[];
  total: number;
  x: number;
  z: number;
  r: number;
  /** Every `STEP` metres: where it is, and how far it has turned to get there, counted in double steps. */
  xs: Float64Array;
  zs: Float64Array;
  bends: Float64Array;
}
const STEP = 4;

export class Places {
  private streetList: readonly KnownStreet[] | null = null;
  private roofList: RoofSpot[] | null = null;
  private readonly ground = newGroundSample();
  private readonly hit = newRayHit();
  private readonly contacts = [newSphereContact()];
  private readonly frame = newFrame();
  private readonly anchors = Array.from({ length: 48 }, newAnchorFeature);
  private wood: AnchorFeature[] | null = null;

  constructor(
    readonly layout: CityLayout,
    readonly query: WorldQuery,
    /** Lamp posts: they stand in front of people when somebody points a camera at them. */
    readonly poles: readonly { readonly x: number; readonly z: number }[] = [],
  ) {}

  /** Walk the streets and the roofs once, before anybody is waiting for an answer. */
  survey(): void {
    void this.streets;
    void this.roofs;
  }

  /** On the ground at chart (x, z), facing the chart direction (dx, dz): whatever the ground is there. */
  spot(x: number, z: number, dx = 1, dz = 0, height = 0): Spot {
    const point = chartToLocal(x, 0, z, { x: 0, y: 0, z: 0 });
    const r = Math.hypot(point.x, point.y, point.z);
    const g = this.query.groundAt(point, this.ground).radius + height;
    point.x *= g / r;
    point.y *= g / r;
    point.z *= g / r;
    return { point, ahead: chartDirection(x, z, dx, dz), x, z };
  }

  /**
   * From at least `height` metres above `from`, a place with an open view in the direction `dir` (unit):
   * for looking at the sky. A little to one side if that does, higher up if it does not.
   */
  clearView(from: Vec3, dir: Vec3, height: number): Vec3 {
    const r = Math.hypot(from.x, from.y, from.z);
    const u = { x: from.x / r, y: from.y / r, z: from.z / r };
    const side = { x: u.y * dir.z - u.z * dir.y, y: u.z * dir.x - u.x * dir.z, z: u.x * dir.y - u.y * dir.x };
    const l = Math.hypot(side.x, side.y, side.z) || 1;
    const p = { x: 0, y: 0, z: 0 };
    const crowns = this.crowns(from);
    for (const h of [0, 8, 18, 32, 50, 75, 110, 160]) {
      for (const s of [0, -4, 4, -8, 8]) {
        const k = (r + height + h) / r;
        p.x = from.x * k + (side.x / l) * s;
        p.y = from.y * k + (side.y / l) * s;
        p.z = from.z * k + (side.z / l) * s;
        if (!behind(crowns, p, dir) && this.sees(p, dir, 0)) return p;
      }
    }
    return p;
  }

  /** The crowns of the trees outside the city round about (x, y, z, radius): not solid, so rays go through them, but eyes do not. */
  private crowns(at: Vec3): number[] {
    this.wood ??= Array.from({ length: 600 }, newAnchorFeature);
    const n = this.query.anchorFeaturesNear(at, 80, this.wood);
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const { position: p, kind, objectId } = this.wood[i];
      if (kind !== 'tree' || objectId < OBJECT_IDS.COUNTRYSIDE || objectId >= OBJECT_IDS.DYNAMIC) continue;
      // A palm's leaves are more than half as long as its trunk.
      out.push(p.x, p.y, p.z, 0.62 * Math.max(0, Math.hypot(p.x, p.y, p.z) - this.query.groundAt(p, this.ground).radius));
    }
    return out;
  }

  /** From at least `height` metres above `from`, a place that has a point elsewhere in the city in full view. */
  lookout(from: Vec3, at: Vec3, height: number): Vec3 {
    const r = Math.hypot(from.x, from.y, from.z);
    const p = { x: 0, y: 0, z: 0 };
    const d = { x: 0, y: 0, z: 0 };
    for (const h of [0, 6, 14, 24, 38, 56, 80, 110]) {
      const k = (r + height + h) / r;
      p.x = from.x * k;
      p.y = from.y * k;
      p.z = from.z * k;
      d.x = at.x - p.x;
      d.y = at.y - p.y;
      d.z = at.z - p.z;
      const far = Math.hypot(d.x, d.y, d.z) || 1;
      d.x /= far;
      d.y /= far;
      d.z /= far;
      if (!this.query.raycast(p, d, Math.max(1, far - 6), this.hit)) return p;
    }
    return p;
  }

  /** Whether something as large as the Moon can be seen in the direction `dir` (unit) by eyes this far above `from` (m). */
  sees(from: Vec3, dir: Vec3, eyes = 1.6): boolean {
    const r = Math.hypot(from.x, from.y, from.z);
    const u = { x: from.x / r, y: from.y / r, z: from.z / r };
    const p = { x: from.x + u.x * eyes, y: from.y + u.y * eyes, z: from.z + u.z * eyes };
    const side = { x: u.y * dir.z - u.z * dir.y, y: u.z * dir.x - u.x * dir.z, z: u.x * dir.y - u.y * dir.x };
    const l = Math.hypot(side.x, side.y, side.z) || 1;
    const d = { x: 0, y: 0, z: 0 };
    // Not just the one ray: the thing in the sky has a size.
    for (const [a, b] of [[0, 0], [0.09, 0], [-0.09, 0], [0, 0.07], [0, -0.05]]) {
      d.x = dir.x + (side.x / l) * a + u.x * b;
      d.y = dir.y + (side.y / l) * a + u.y * b;
      d.z = dir.z + (side.z / l) * a + u.z * b;
      const n = Math.hypot(d.x, d.y, d.z);
      d.x /= n;
      d.y /= n;
      d.z /= n;
      if (this.query.raycast(p, d, 900, this.hit)) return false;
    }
    return true;
  }

  /** On whatever floor there is just below a point (street, roof, quay), facing `ahead`. */
  floor(p: Vec3, ahead: Vec3): Spot {
    const r = Math.hypot(p.x, p.y, p.z);
    const [x, z] = this.chart(p);
    const from = { x: p.x * (1 + 2.5 / r), y: p.y * (1 + 2.5 / r), z: p.z * (1 + 2.5 / r) };
    const down = { x: -p.x / r, y: -p.y / r, z: -p.z / r };
    const s = this.spot(x, z);
    if (this.query.raycast(from, down, 9, this.hit)) s.point = { x: this.hit.point.x, y: this.hit.point.y, z: this.hit.point.z };
    s.ahead = { x: ahead.x, y: ahead.y, z: ahead.z };
    return s;
  }

  /** Turned to face chart (x, z). */
  facing(s: Spot, x: number, z: number): Spot {
    return { ...s, ahead: chartDirection(s.x, s.z, x - s.x, z - s.z) };
  }

  /** Where a point is on the chart. */
  chart(p: Vec3): Point2 {
    const c = localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
    return [c.x, c.z];
  }

  /**
   * The straightest piece of street at least `length` metres long near a chart point: what a parade of
   * raised hands, a chase or a quiet talk needs. `turn` is what a degree of bending costs in metres
   * farther away.
   */
  stretch(near: Point2, length: number, o: { district?: DistrictId; minWidth?: number; maxWidth?: number; turn?: number; avoid?: readonly Point2[]; clear?: number } = {}): Stretch {
    let best: Stretch | null = null;
    let bestCost = Infinity;
    for (const known of this.streets) {
      const { street, line, total } = known;
      if (total < length) continue;
      if (street.width < (o.minWidth ?? 0) || street.width > (o.maxWidth ?? Infinity)) continue;
      if (o.district && street.district !== o.district) continue;
      // Nowhere on it is it nearer than this: most of the city can be left alone.
      if (Math.hypot(known.x - near[0], known.z - near[1]) - known.r >= bestCost) continue;
      const half = Math.round(length / 2 / STEP);
      const whole = 2 * Math.floor(length / STEP / 2);
      for (let s = 0; s + length <= total + SAME; s += 12) {
        const i = s / STEP;
        const m = Math.min(known.xs.length - 1, i + half);
        if (Math.hypot(known.xs[m] - near[0], known.zs[m] - near[1]) - STEP >= bestCost) continue;
        const mid = pointAlong(line, s + length / 2);
        const far = Math.hypot(mid.x - near[0], mid.z - near[1]);
        if (far >= bestCost) continue;
        if (o.avoid?.some((a) => Math.hypot(a[0] - mid.x, a[1] - mid.z) < (o.clear ?? 80))) continue;
        const bend = known.bends[Math.min(known.bends.length - 1, i + whole)] - known.bends[i];
        const cost = far + ((bend * 180) / Math.PI) * (o.turn ?? 6);
        // (Of two that are the same, as in a city full of right angles, the first: in every engine.)
        if (cost >= bestCost - SAME) continue;
        bestCost = cost;
        const points = subRoute(line, s, s + length);
        best = { street, points, length: chartLength(points), width: street.width };
      }
    }
    if (best) return best;
    // Nothing that long, or not in that district: ask for less.
    if (o.district || o.minWidth || o.maxWidth || o.avoid) return this.stretch(near, length, { turn: o.turn });
    return this.stretch(near, length * 0.6, { turn: o.turn });
  }

  /** Every street with its length and the circle it fits in. */
  private get streets(): readonly KnownStreet[] {
    this.streetList ??= this.layout.streets
      .map((street): KnownStreet => {
        const line = street.closed ? [...street.points, ...street.points.slice(0, Math.min(street.points.length, 40))] : street.points;
        const x = line.reduce((n, p) => n + p[0], 0) / line.length;
        const z = line.reduce((n, p) => n + p[1], 0) / line.length;
        const total = chartLength(line);
        const n = Math.floor(total / STEP + SAME) + 1;
        const at = Array.from({ length: n }, (_, i) => pointAlong(line, i * STEP));
        const bends = new Float64Array(n);
        for (let i = 2; i < n; i++) bends[i] = bends[i - 2] + Math.acos(Math.min(1, Math.max(-1, at[i].dx * at[i - 2].dx + at[i].dz * at[i - 2].dz)));
        return { street, line, total, x, z, r: Math.max(...line.map((p) => Math.hypot(p[0] - x, p[1] - z))), xs: Float64Array.from(at, (p) => p.x), zs: Float64Array.from(at, (p) => p.z), bends };
      });
    return this.streetList;
  }

  /** The same street the other way. */
  reversed(s: Stretch): Stretch {
    return { ...s, points: [...s.points].reverse() };
  }

  /** `along` metres down a stretch, `right` of its middle, facing down it. */
  on(s: Stretch, along: number, right = 0): Spot {
    const p = pointAlong(s.points, along);
    return this.spot(p.x - p.dz * right, p.z + p.dx * right, p.dx, p.dz);
  }

  /** In the right-hand lane (traffic keeps right), for a car. */
  lane(s: Stretch, along: number): Spot {
    return this.on(s, along, Math.min(2.2, s.width * 0.25));
  }

  /** On the pavement `along` metres down a stretch, facing the street. */
  kerb(s: Stretch, along: number, side: 'left' | 'right', back = PAVEMENT): Spot {
    const k = side === 'right' ? 1 : -1;
    const p = pointAlong(s.points, along);
    const off = k * (s.width / 2 + back);
    return this.spot(p.x - p.dz * off, p.z + p.dx * off, p.dz * k, -p.dx * k);
  }

  /** The car's centre when it stands on a spot. */
  stand(s: Spot, lift = 0): Vec3 {
    const r = Math.hypot(s.point.x, s.point.y, s.point.z);
    const k = (r + STAND_HEIGHT + 0.02 + lift) / r;
    return { x: s.point.x * k, y: s.point.y * k, z: s.point.z * k };
  }

  /** Every lot with a flat roof in its middle. */
  get roofs(): readonly RoofSpot[] {
    if (this.roofList) return this.roofList;
    const out: RoofSpot[] = [];
    for (const lot of this.layout.lots) {
      if (lot.landmark) continue;
      const [x, z] = middle(lot.outline);
      const roof = roofAt(this.query, x, z);
      if (!roof || roof.height < 4) continue;
      let flat = true;
      for (const [dx, dz] of [[2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]] as const) {
        const r = roofAt(this.query, x + dx, z + dz);
        if (!r || Math.abs(r.height - roof.height) > 0.4) flat = false;
      }
      if (!flat) continue;
      out.push({ point: roof.point, ahead: chartDirection(x, z, 1, 0), x, z, height: roof.height, lot });
    }
    this.roofList = out;
    return out;
  }

  /**
   * The best roof near a chart point: between two heights, no farther than `within`, and with an open
   * `view` that way, if any has one. Null when there is none at all.
   */
  roof(near: Point2, o: { min: number; max: number; within?: number; atLeast?: number; district?: DistrictId; avoid?: readonly Point2[]; clear?: number; view?: Vec3 }): RoofSpot | null {
    if (o.view) {
      const { view, ...rest } = o;
      const taken: Point2[] = [...(o.avoid ?? [])];
      // The nearest dozen, one by one: a sight line costs more than a distance.
      for (let i = 0; i < 12; i++) {
        const r = this.roof(near, { ...rest, avoid: taken, clear: 6 });
        if (!r) break;
        if (this.sees(r.point, view)) return r;
        taken.push([r.x, r.z]);
      }
      return this.roof(near, rest);
    }
    let best: RoofSpot | null = null;
    let bestD = o.within ?? Infinity;
    for (const r of this.roofs) {
      if (r.height < o.min || r.height > o.max) continue;
      if (o.district && r.lot.district !== o.district) continue;
      const d = Math.hypot(r.x - near[0], r.z - near[1]);
      if (d >= bestD - SAME || d < (o.atLeast ?? 0)) continue;
      if (o.avoid?.some((a) => Math.hypot(a[0] - r.x, a[1] - r.z) < (o.clear ?? 30))) continue;
      best = r;
      bestD = d;
    }
    return best;
  }

  /** How far the roof goes on flat round its spot, at least, in every direction (m; looked at up to 14). */
  room(r: RoofSpot): number {
    for (let d = 2; d <= 14; d += 1.5) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const q = roofAt(this.query, r.x + Math.cos(a) * d, r.z + Math.sin(a) * d);
        if (!q || Math.abs(q.height - r.height) > 0.35) return d - 1.5;
      }
    }
    return 14;
  }

  /** The edge of a roof towards a chart point: where somebody leans out over the street. */
  edge(r: RoofSpot, x: number, z: number, inset = PARAPET): RoofSpot {
    const d = Math.hypot(x - r.x, z - r.z) || 1;
    const dx = (x - r.x) / d;
    const dz = (z - r.z) / d;
    let last = 0;
    for (let s = 0.5; s < Math.min(40, d); s += 0.5) {
      const p = roofAt(this.query, r.x + dx * s, r.z + dz * s);
      if (!p || Math.abs(p.height - r.height) > 0.5) break;
      last = s;
    }
    const s = Math.max(0, last - inset);
    const ex = r.x + dx * s;
    const ez = r.z + dz * s;
    const p = roofAt(this.query, ex, ez);
    return { point: p ? p.point : r.point, ahead: chartDirection(ex, ez, dx, dz), x: ex, z: ez, height: p ? p.height : r.height, lot: r.lot };
  }

  /** The top of a landmark, straight up its middle. */
  landmark(kind: LandmarkKind, near: Point2 = [0, 0]): { lot: Lot; x: number; z: number; top: Vec3; height: number } | null {
    let best: { lot: Lot; x: number; z: number; top: Vec3; height: number } | null = null;
    let bestD = Infinity;
    for (const lot of this.layout.lots) {
      if (lot.landmark !== kind) continue;
      const [x, z] = middle(lot.outline);
      const d = Math.hypot(x - near[0], z - near[1]);
      if (d >= bestD - SAME) continue;
      const above = chartToLocal(x, 600, z, { x: 0, y: 0, z: 0 });
      frameAt(x, z, this.frame);
      const down = { x: -this.frame.up.x, y: -this.frame.up.y, z: -this.frame.up.z };
      if (!this.query.raycast(above, down, 599, this.hit)) continue;
      bestD = d;
      // A spire stands where its builder put it, not quite over the middle: its tip is something to hold on to.
      const p = this.spire(this.hit.point) ?? this.hit.point;
      const g = this.query.groundAt(p, this.ground).radius;
      const c = localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
      best = { lot, x: c.x, z: c.z, top: { x: p.x, y: p.y, z: p.z }, height: Math.hypot(p.x, p.y, p.z) - g };
    }
    return best;
  }

  /**
   * Where a crane lets down its hook: a point under its jib, well out from the mast, with `room` round everything that hangs
   * `drop` metres below that; and which way the jib goes. Null if the jib is nowhere to be found, or nothing is free.
   */
  jib(crane: { x: number; z: number; height: number }, drop: number, room: number): { hook: Vec3; ahead: Vec3 } | null {
    const from = v3();
    const look = (a: number, r: number): number => {
      const x = crane.x + Math.cos(a) * r;
      const z = crane.z + Math.sin(a) * r;
      const f = frameAt(x, z, this.frame);
      chartToLocal(x, crane.height + 20, z, from);
      const down = { x: -f.up.x, y: -f.up.y, z: -f.up.z };
      return this.query.raycast(from, down, 20 + crane.height * 0.4, this.hit) ? crane.height + 20 - this.hit.distance : 0;
    };
    // (This far out there is only the jib: the counterweights are nearer the mast.)
    let sum = 0;
    let n = 0;
    const STEPS = 180;
    const on = Array.from({ length: STEPS }, (_, i) => look((i / STEPS) * Math.PI * 2, 14) > 0);
    const start = on.findIndex((is, i) => is && !on[(i + STEPS - 1) % STEPS]);
    if (start < 0) return null;
    for (let i = start; on[i % STEPS] && n < STEPS; i++, n++) sum += i;
    const a = ((sum / n) / STEPS) * Math.PI * 2;
    for (const r of [15, 17, 13, 19, 21]) {
      if (look(a, r) === 0) continue;
      const x = crane.x + Math.cos(a) * r;
      const z = crane.z + Math.sin(a) * r;
      const { up } = frameAt(x, z, this.frame);
      // Its underside, seen from below: the lattice is a good deal deeper than what it is made of.
      const hook = addScaled(v3(), this.hit.point, up, -5);
      copy(from, hook);
      addScaled(hook, hook, up, this.query.raycast(from, up, 5, this.hit) ? this.hit.distance : 3.3);
      const foot = addScaled(v3(), hook, up, -drop);
      if (this.query.collideSphere(foot, room, this.contacts) > 0) continue;
      return { hook, ahead: chartDirection(x, z, Math.cos(a), Math.sin(a)) };
    }
    return null;
  }

  /** The tip of the spire at a point on a roof, if there is one. */
  private spire(roof: Vec3): Vec3 | null {
    const n = this.query.anchorFeaturesNear(roof, 45, this.anchors);
    for (let i = 0; i < n; i++) if (this.anchors[i].kind === 'spire') return this.anchors[i].position;
    return null;
  }

  /** Open ground for a crowd: the middle of the park or square nearest a chart point, and how much room there is round it (m). */
  square(near: Point2 = [0, 0]): Spot & { room: number } {
    let best: (Spot & { room: number }) | null = null;
    let bestCost = Infinity;
    for (const outline of this.layout.parks) {
      const [x, z] = middle(outline);
      const room = insideBy(outline, x, z);
      if (room < 9) continue;
      const cost = Math.hypot(x - near[0], z - near[1]) - Math.min(40, room) * 2;
      if (cost >= bestCost - SAME) continue;
      if (this.blocked(x, z)) continue;
      bestCost = cost;
      best = { ...this.spot(x, z, near[0] - x, near[1] - z + 1e-6), room };
    }
    if (best) return best;
    const s = this.stretch(near, 60, { minWidth: 10 });
    return { ...this.on(s, 30), room: s.width / 2 };
  }

  /** Something stands over the ground at chart (x, z). */
  blocked(x: number, z: number, height = 60): boolean {
    const from = chartToLocal(x, height, z, { x: 0, y: 0, z: 0 });
    frameAt(x, z, this.frame);
    const down = { x: -this.frame.up.x, y: -this.frame.up.y, z: -this.frame.up.z };
    if (!this.query.raycast(from, down, height + 30, this.hit)) return false;
    return this.hit.surface !== 'ground' && this.hit.surface !== 'terrain' && this.hit.surface !== 'water';
  }

  /** Open country outside the city, in the direction of a chart point: grass, not sea, `beyond` metres out from the edge. */
  meadow(toward: Point2, beyond = 45): Spot {
    const a0 = Math.atan2(toward[1], toward[0]);
    for (let k = 0; k < 36; k++) {
      const a = a0 + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 18);
      const r = this.edgeRadius(a) + beyond;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const p = chartToLocal(x, 0, z, { x: 0, y: 0, z: 0 });
      const g = this.query.groundAt(p, this.ground);
      if (g.water || this.blocked(x, z)) continue;
      const n = g.normal;
      const up = Math.hypot(p.x, p.y, p.z);
      if ((n.x * p.x + n.y * p.y + n.z * p.z) / up < 0.93) continue; // a hillside
      return this.spot(x, z, -x, -z);
    }
    return this.spot(toward[0], toward[1], -toward[0], -toward[1]);
  }

  /** On the water off the quays nearest a chart point, `out` metres from the shore; null in a city without a sea. */
  water(near: Point2, out = 18): Spot | null {
    let best: Spot | null = null;
    let bestD = Infinity;
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2;
      const edge = this.edgeRadius(a);
      for (let r = edge - 10; r < edge + 90; r += 4) {
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const p = chartToLocal(x, 0, z, { x: 0, y: 0, z: 0 });
        if (!this.query.groundAt(p, this.ground).water) continue;
        const wx = Math.cos(a) * (r + out);
        const wz = Math.sin(a) * (r + out);
        const d = Math.hypot(wx - near[0], wz - near[1]);
        if (d < bestD - SAME && this.query.groundAt(chartToLocal(wx, 0, wz, p), this.ground).water) {
          bestD = d;
          best = this.spot(wx, wz, -Math.sin(a), Math.cos(a));
        }
        break;
      }
    }
    return best;
  }

  /** How far the city reaches in a direction from its centre (chart metres). */
  private edgeRadius(angle: number): number {
    let r = 330;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const o = this.layout.outline;
    for (let i = 0; i < o.length; i++) {
      const [ax, az] = o[i];
      const [bx, bz] = o[(i + 1) % o.length];
      const ex = bx - ax;
      const ez = bz - az;
      const det = dx * -ez + dz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = (ax * -ez + az * ex) / det;
      const u = (dx * az - dz * ax) / det;
      if (t > 0 && u >= 0 && u <= 1) r = t;
    }
    return r;
  }
}

/** The centroid of a polygon's area (chart metres). */
function middle(outline: readonly Point2[]): Point2 {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i];
    const [x1, z1] = outline[(i + 1) % outline.length];
    const c = x0 * z1 - x1 * z0;
    a += c;
    cx += (x0 + x1) * c;
    cz += (z0 + z1) * c;
  }
  return Math.abs(a) < 1e-9 ? [outline[0][0], outline[0][1]] : [cx / (3 * a), cz / (3 * a)];
}

/** How far inside a polygon a point is (m); negative outside. */
function insideBy(outline: readonly Point2[], x: number, z: number): number {
  let near = Infinity;
  let inside = false;
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i];
    const [bx, bz] = outline[(i + 1) % outline.length];
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l2 || 1)));
    near = Math.min(near, Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside ? near : -near;
}

/** Is something as large as the Moon, seen from `p` in the direction `dir`, behind one of these (x, y, z, radius)? */
function behind(crowns: readonly number[], p: Vec3, dir: Vec3): boolean {
  for (let i = 0; i < crowns.length; i += 4) {
    const x = crowns[i] - p.x, y = crowns[i + 1] - p.y, z = crowns[i + 2] - p.z;
    const along = x * dir.x + y * dir.y + z * dir.z;
    if (along <= 0) continue;
    if (x * x + y * y + z * z - along * along < (crowns[i + 3] + 0.09 * along) ** 2) return true;
  }
  return false;
}
