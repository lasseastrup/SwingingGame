/**
 * Where people walk: footways along every street, corners, crossings and the paths of the park, made
 * from the layout's street lines alone (chart metres).
 *
 * A footway is its street's centreline pushed out to the middle of the pavement and cut where it
 * comes nearer to another street than that street's own pavement: two footways meet exactly at a
 * block's corner, and a crossing joins the two sides of a street a little way back from it, where
 * the roads generator paints its stripes. The vendored pedestrian network (vendor/roads/walknet)
 * does this from the road network's own geometry, with signals, kerb ramps and routes across town;
 * a crowd that only ever exists within a hundred metres of the hero needs none of that, and the
 * network it is baked from is not part of the city's layout.
 */
import type { CityLayout, Point2, StreetLine } from '../../contracts/city';
import type { RayHit, WorldQuery } from '../../contracts/world';
import { chartToLocal } from '../../world/chart';
import { CURB_WIDTH, ROAD_CLASSES } from '../../world/layout/params';

export const PATH = { footway: 0, crossing: 1, park: 2 } as const;

export interface Path {
  kind: number;
  /** Points (chart m) and the distance along at each. */
  x: Float32Array;
  z: Float32Array;
  s: Float32Array;
  length: number;
  /** Half the width people spread over, round the line. */
  half: number;
  /** The street it runs along or across, and which side of it (+1 left of the street's own direction, −1 right). */
  street: number;
  side: number;
  /** For footways: the distance along the street's centreline at each point. */
  u: Float32Array | null;
  /** What one can go on to: at the start (0) and at the end (1), and on the way (crossings). */
  links: [Link[], Link[]];
  portals: Portal[];
}

export interface Link {
  path: number;
  /** The end of it one enters at: 0 its start, 1 its end; or somewhere along it. */
  end: 0 | 1 | 2;
  s: number;
}

/** A crossing that starts part of the way along a footway. */
export interface Portal {
  s: number;
  path: number;
  end: 0 | 1;
}

/** Sidewalk width by the street's kerb-to-kerb width (the layout does not say which class a street is). */
export function sidewalkOf(s: StreetLine): number {
  if (s.kind !== 'street') return ROAD_CLASSES[s.kind].sidewalkWidth;
  return s.width < 7.1 ? ROAD_CLASSES.lane.sidewalkWidth : ROAD_CLASSES.street.sidewalkWidth;
}

/** How far a crossing's middle is from where the footways of a square corner meet (m): the kerb's arc, clearance, half the stripes. */
const CROSSING_BACK = 4.45;
const CELL = 20;

/** A street's centreline with its length along, and a grid of all of them to ask about distances. */
export class Streets {
  readonly half: Float32Array;
  readonly walk: Float32Array;
  readonly u: Float32Array[] = [];
  readonly length: Float32Array;
  private readonly cells = new Map<number, number[]>();
  /** Segments: street, ax, az, dx, dz, length, u at the start. */
  private readonly seg: number[] = [];

  constructor(readonly lines: readonly StreetLine[]) {
    this.half = new Float32Array(lines.length);
    this.walk = new Float32Array(lines.length);
    this.length = new Float32Array(lines.length);
    lines.forEach((line, i) => {
      this.half[i] = line.width / 2;
      this.walk[i] = sidewalkOf(line);
      const pts = line.points;
      const n = pts.length + (line.closed ? 1 : 0);
      const u = new Float32Array(n);
      for (let k = 1; k < n; k++) {
        const a = pts[k - 1];
        const b = pts[k % pts.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        u[k] = u[k - 1] + l;
        if (l < 1e-6) continue;
        const id = this.seg.length;
        this.seg.push(i, a[0], a[1], (b[0] - a[0]) / l, (b[1] - a[1]) / l, l, u[k - 1]);
        const r = this.half[i] + 12;
        for (let cz = Math.floor((Math.min(a[1], b[1]) - r) / CELL); cz <= Math.floor((Math.max(a[1], b[1]) + r) / CELL); cz++) {
          for (let cx = Math.floor((Math.min(a[0], b[0]) - r) / CELL); cx <= Math.floor((Math.max(a[0], b[0]) + r) / CELL); cx++) {
            const key = cx * 4096 + cz;
            const list = this.cells.get(key);
            if (list) list.push(id);
            else this.cells.set(key, [id]);
          }
        }
      }
      this.u.push(u);
      this.length[i] = u[n - 1];
    });
  }

  /**
   * How far (x, z) is outside the kerbs of the nearest carriageway (negative on it), less `walks`
   * times that street's sidewalk; `not` leaves a street out. Infinity away from all of them.
   */
  clearance(x: number, z: number, not = -1, walks = 0): number {
    const list = this.cells.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    let best = Infinity;
    if (!list) return best;
    const s = this.seg;
    for (let n = 0; n < list.length; n++) {
      const o = list[n];
      const i = s[o];
      if (i === not) continue;
      const rx = x - s[o + 1];
      const rz = z - s[o + 2];
      const t = Math.max(0, Math.min(s[o + 5], rx * s[o + 3] + rz * s[o + 4]));
      const d = Math.hypot(rx - s[o + 3] * t, rz - s[o + 4] * t) - this.half[i] - walks * (CURB_WIDTH + this.walk[i] / 2);
      if (d < best) best = d;
    }
    return best;
  }

  /** The street whose carriageway or pavement (x, z) is on or next to and which runs nearest along (dx, dz); −1 for none. Fills `at`. */
  find(x: number, z: number, dx: number, dz: number, reach: number, at: StreetPoint): number {
    const list = this.cells.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    if (!list) return -1;
    const s = this.seg;
    let best = -1;
    let score = -Infinity;
    for (let n = 0; n < list.length; n++) {
      const o = list[n];
      const rx = x - s[o + 1];
      const rz = z - s[o + 2];
      const t = Math.max(0, Math.min(s[o + 5], rx * s[o + 3] + rz * s[o + 4]));
      const ex = rx - s[o + 3] * t;
      const ez = rz - s[o + 4] * t;
      const d = Math.hypot(ex, ez);
      if (d > this.half[s[o]] + reach) continue;
      const along = dx * s[o + 3] + dz * s[o + 4];
      const v = Math.abs(along) - 0.05 * d;
      if (v <= score) continue;
      score = v;
      best = s[o];
      at.street = best;
      at.u = s[o + 6] + t;
      at.dx = s[o + 3];
      at.dz = s[o + 4];
      // + to the left of the street's direction: (dz, −dx) on the chart.
      at.offset = ex * s[o + 4] - ez * s[o + 3];
      at.along = along;
    }
    return best;
  }

  /** The point `offset` to the left of street `i`'s centreline at distance `u` along it. False past its ends. */
  point(i: number, u: number, offset: number, at: StreetPoint): boolean {
    const line = this.lines[i];
    const us = this.u[i];
    const L = this.length[i];
    if (line.closed) u = ((u % L) + L) % L;
    else if (u < 0 || u > L) return false;
    // Binary search for the segment.
    let lo = 0;
    let hi = us.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (us[mid] <= u) lo = mid;
      else hi = mid;
    }
    const a = line.points[lo];
    const b = line.points[(lo + 1) % line.points.length];
    const l = us[lo + 1] - us[lo] || 1;
    const t = (u - us[lo]) / l;
    at.street = i;
    at.u = u;
    at.dx = (b[0] - a[0]) / l;
    at.dz = (b[1] - a[1]) / l;
    at.offset = offset;
    at.x = a[0] + (b[0] - a[0]) * t + at.dz * offset;
    at.z = a[1] + (b[1] - a[1]) * t - at.dx * offset;
    return true;
  }
}

export interface StreetPoint {
  street: number;
  u: number;
  /** Direction of the street there. */
  dx: number;
  dz: number;
  /** Metres to the left of the centreline. */
  offset: number;
  /** Cosine between the direction asked for and the street's. */
  along: number;
  x: number;
  z: number;
}

export function newStreetPoint(): StreetPoint {
  return { street: -1, u: 0, dx: 1, dz: 0, offset: 0, along: 1, x: 0, z: 0 };
}

export interface PathPoint {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** The point at distance `s` along a path, and its direction. */
export function pathPoint(p: Path, s: number, out: PathPoint): PathPoint {
  const t = Math.max(0, Math.min(p.length, s));
  let lo = 0;
  let hi = p.s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.s[mid] <= t) lo = mid;
    else hi = mid;
  }
  const l = p.s[hi] - p.s[lo] || 1;
  const k = (t - p.s[lo]) / l;
  out.dx = (p.x[hi] - p.x[lo]) / l;
  out.dz = (p.z[hi] - p.z[lo]) / l;
  out.x = p.x[lo] + (p.x[hi] - p.x[lo]) * k;
  out.z = p.z[lo] + (p.z[hi] - p.z[lo]) * k;
  return out;
}

export interface WalkNetwork {
  paths: Path[];
  /** The footways of each street: on its left, on its right. */
  footways: number[][][];
  streets: Streets;
  /** Places to put somebody: path and distance along it, by grid cell (see `near`). */
  spots: SpotGrid;
}

/** A stretch of the planted strip down the middle of a boulevard, by the distance along it (m); on a loop it may run past the seam. */
export interface Strip {
  from: number;
  to: number;
}

/** How far apart two trees of one strip can stand, how far it goes on past the last, and past the only one of a short strip (m). */
const TREES_APART = 20.3;
const PAST_THE_LAST = 2.4;
const PAST_THE_ONLY = 1.5;

/**
 * Where the planted strip down the middle of a boulevard really is.
 *
 * It stops short of every junction and bend, how far only the roads generator knows, and beyond its end the
 * middle of the street is nothing but that. It has a tree 3 m from either end, though, and others in between,
 * and rays down the middle of the street find those.
 */
export function plantedStrips(streets: Streets, street: number, query: Pick<WorldQuery, 'raycast'>, hit: RayHit): Strip[] {
  const { points, closed } = streets.lines[street];
  const us = streets.u[street];
  const L = streets.length[street];
  const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
  const trees: number[] = [];
  for (let k = 0; k + 1 < us.length; k++) {
    const p = points[k], q = points[(k + 1) % points.length];
    const long = us[k + 1] - us[k];
    // Half a metre over the end: a trunk that stands on the next point is met before it.
    const over = long + 0.5;
    for (let t = 0; t < long; ) {
      chartToLocal(p[0] + ((q[0] - p[0]) * t) / long, 1, p[1] + ((q[1] - p[1]) * t) / long, a);
      chartToLocal(p[0] + ((q[0] - p[0]) * over) / long, 1, p[1] + ((q[1] - p[1]) * over) / long, b);
      const d = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2 + (b.z - a.z) ** 2);
      b.x = (b.x - a.x) / d;
      b.y = (b.y - a.y) / d;
      b.z = (b.z - a.z) / d;
      if (!query.raycast(a, b, d, hit)) break;
      t += ((over - t) * hit.distance) / d;
      const u = us[k] + t + 0.2;
      if (hit.surface === 'tree' && !(u - trees[trees.length - 1] < 1.5)) trees.push(u);
      t += 0.9;
    }
  }
  // On a loop begin behind the widest gap, which no strip goes across.
  let first = 0;
  for (let k = 1; closed && k < trees.length; k++) {
    if (trees[k] - trees[k - 1] > trees[first] - (first > 0 ? trees[first - 1] : trees[trees.length - 1] - L)) first = k;
  }
  const strips: Strip[] = [];
  let from = 0, last = 0, count = 0;
  for (let k = 0; k <= trees.length; k++) {
    const u = k < trees.length ? trees[(first + k) % trees.length] + (first + k >= trees.length ? L : 0) : Infinity;
    if (count > 0 && u - last > TREES_APART) {
      const more = count > 1 ? PAST_THE_LAST : PAST_THE_ONLY;
      strips.push({ from: from - more, to: last + more });
      count = 0;
    }
    if (count++ === 0) from = u;
    last = u;
  }
  return strips;
}

/** Points along the footways and paths every few metres, in a grid, for finding places near one. */
export class SpotGrid {
  static readonly CELL = 24;
  private readonly cells = new Map<number, number[]>();
  readonly path: number[] = [];
  readonly s: number[] = [];

  add(x: number, z: number, path: number, s: number): void {
    const id = this.path.length;
    this.path.push(path);
    this.s.push(s);
    const key = Math.floor(x / SpotGrid.CELL) * 4096 + Math.floor(z / SpotGrid.CELL);
    const list = this.cells.get(key);
    if (list) list.push(id);
    else this.cells.set(key, [id]);
  }

  /** The spots in the cell (x, z) is in. */
  at(x: number, z: number): readonly number[] | undefined {
    return this.cells.get(Math.floor(x / SpotGrid.CELL) * 4096 + Math.floor(z / SpotGrid.CELL));
  }
}

function makePath(kind: number, x: number[], z: number[], half: number, street: number, side: number, u: number[] | null): Path {
  const s = new Float32Array(x.length);
  for (let i = 1; i < x.length; i++) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  return {
    kind, x: Float32Array.from(x), z: Float32Array.from(z), s, length: s[s.length - 1], half, street, side,
    u: u ? Float32Array.from(u) : null, links: [[], []], portals: [],
  };
}

/** Make the network in one go (tests, tools). */
export function buildNetwork(layout: CityLayout): WalkNetwork {
  const steps = networkSteps(layout);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** Make the network a little at a time: each step takes well under a millisecond or two. */
export function* networkSteps(layout: CityLayout): Generator<void, WalkNetwork> {
  const streets = new Streets(layout.streets);
  yield;
  const paths: Path[] = [];
  const at = newStreetPoint();
  /** Footways by street and side. */
  const along: number[][][] = layout.streets.map(() => [[], []]);

  for (let i = 0; i < layout.streets.length; i++) {
    const line = layout.streets[i];
    yield;
    for (const side of [1, -1]) {
      const off = side * (streets.half[i] + CURB_WIDTH + streets.walk[i] / 2);
      const L = streets.length[i];
      const n = Math.max(2, Math.ceil(L / 2.5));
      const inside = (u: number): number => {
        streets.point(i, Math.min(u, line.closed ? u : L), off, at);
        return streets.clearance(at.x, at.z, i, 1);
      };
      let x: number[] = [];
      let z: number[] = [];
      let us: number[] = [];
      const flush = () => {
        if (x.length > 1 && us[us.length - 1] - us[0] > 7) {
          along[i][side > 0 ? 0 : 1].push(paths.length);
          paths.push(makePath(PATH.footway, x, z, streets.walk[i] / 2 - 0.35, i, side, us));
        }
        x = [];
        z = [];
        us = [];
      };
      const put = (u: number, bend = true) => {
        if (!streets.point(i, u, off, at)) return;
        // On the inside of a bend the offset line loops back over the road: leave the loop out.
        if (bend && Math.abs(streets.clearance(at.x, at.z) - (Math.abs(off) - streets.half[i])) > 0.3) return;
        x.push(at.x);
        z.push(at.z);
        us.push(u);
      };
      /** Where the footway crosses into (or out of) the other street's, between two samples. */
      const edge = (a: number, b: number): number => {
        const from = inside(a) >= 0;
        for (let k = 0; k < 12; k++) {
          const m = (a + b) / 2;
          if (inside(m) >= 0 === from) a = m;
          else b = m;
        }
        return (a + b) / 2;
      };
      let was = inside(0) >= 0;
      if (was) put(0);
      for (let k = 1; k <= n; k++) {
        const u = (L * k) / n;
        const p = (L * (k - 1)) / n;
        const is = inside(u) >= 0;
        if (is && !was) put(edge(p, u), false);
        if (!is && was) {
          put(edge(p, u), false);
          flush();
        }
        if (is) put(u);
        was = is;
      }
      flush();
    }
  }

  const footways = paths.length;
  yield;

  // Corners: ends that meet.
  const ends: { path: number; end: 0 | 1; x: number; z: number }[] = [];
  for (let p = 0; p < footways; p++) {
    const q = paths[p];
    const n = q.x.length - 1;
    ends.push({ path: p, end: 0, x: q.x[0], z: q.z[0] }, { path: p, end: 1, x: q.x[n], z: q.z[n] });
  }
  for (const a of ends) {
    let best: (typeof ends)[number] | null = null;
    let d = 9;
    for (const b of ends) {
      if (a === b || (a.path === b.path && paths[a.path].length < 40)) continue;
      const e = Math.hypot(a.x - b.x, a.z - b.z);
      if (e >= d) continue;
      // Not across a carriageway.
      if (e > 1 && streets.clearance((a.x + b.x) / 2, (a.z + b.z) / 2) < 0.4) continue;
      d = e;
      best = b;
    }
    if (best) paths[a.path].links[a.end].push({ path: best.path, end: best.end, s: best.end === 0 ? 0 : paths[best.path].length });
  }

  // Crossings: back from each corner, over to the footway on the other side.
  const seen = new Set<string>();
  for (let p = 0; p < footways; p++) {
    if (p % 24 === 0) yield;
    const q = paths[p];
    const other = along[q.street][q.side > 0 ? 1 : 0];
    for (const end of [0, 1] as const) {
      // Only at corners, not where a street just stops.
      if (q.links[end].length === 0) continue;
      const u0 = q.u![end === 0 ? 0 : q.u!.length - 1];
      const away = end === 0 ? 1 : -1;
      let u = u0 + away * CROSSING_BACK;
      // If the other side has its corner further back, the stripes are back there too.
      for (const o of other) {
        const r = paths[o].u!;
        const v = r[end === 0 ? 0 : r.length - 1];
        if (Math.abs(v - u0) < 22 && paths[o].links[end].length > 0) u = away > 0 ? Math.max(u, v + CROSSING_BACK) : Math.min(u, v - CROSSING_BACK);
      }
      const s0 = alongPath(q, u);
      if (s0 < 0) continue;
      const key = `${q.street}:${Math.round(u / 3)}`;
      if (seen.has(key) || seen.has(`${q.street}:${Math.round(u / 3) + 1}`) || seen.has(`${q.street}:${Math.round(u / 3) - 1}`)) continue;
      for (const o of other) {
        const s1 = alongPath(paths[o], u);
        if (s1 < 0) continue;
        seen.add(key);
        const a = pathPoint(q, s0, { x: 0, z: 0, dx: 0, dz: 0 });
        const b = pathPoint(paths[o], s1, { x: 0, z: 0, dx: 0, dz: 0 });
        const id = paths.length;
        const c = makePath(PATH.crossing, [a.x, b.x], [a.z, b.z], 0.9, q.street, 0, null);
        c.links[0].push({ path: p, end: 2, s: s0 });
        c.links[1].push({ path: o, end: 2, s: s1 });
        paths.push(c);
        q.portals.push({ s: s0, path: id, end: 0 });
        paths[o].portals.push({ s: s1, path: id, end: 1 });
        break;
      }
    }
  }

  // The park: the paths the roads workstream lays there, both diagonals and one straight through.
  for (const park of layout.parks) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of park) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    const cx = (x0 + x1) / 2;
    for (const [a, b] of [[[x0, z0], [x1, z1]], [[x0, z1], [x1, z0]], [[cx, z0], [cx, z1]]] as [Point2, Point2][]) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const xs: number[] = [];
      const zs: number[] = [];
      for (let t = 0; t <= L; t += 4) {
        const x = a[0] + ((b[0] - a[0]) * t) / L;
        const z = a[1] + ((b[1] - a[1]) * t) / L;
        if (!inPolygon(park, x, z)) {
          if (xs.length > 0) break;
          continue;
        }
        xs.push(x);
        zs.push(z);
      }
      if (xs.length > 4) paths.push(makePath(PATH.park, xs, zs, 1.1, -1, 0, null));
    }
  }
  // Join the ends of the park's paths to the footway outside.
  for (let p = footways; p < paths.length; p++) {
    const q = paths[p];
    if (q.kind !== PATH.park) continue;
    for (const end of [0, 1] as const) {
      const i = end === 0 ? 0 : q.x.length - 1;
      let best = -1;
      let bs = 0;
      let d = 12;
      for (let f = 0; f < footways; f++) {
        const r = paths[f];
        for (let k = 0; k < r.x.length; k++) {
          const e = Math.hypot(r.x[k] - q.x[i], r.z[k] - q.z[i]);
          if (e < d) {
            d = e;
            best = f;
            bs = r.s[k];
          }
        }
      }
      if (best < 0) continue;
      q.links[end].push({ path: best, end: 2, s: bs });
      paths[best].portals.push({ s: bs, path: p, end });
    }
  }
  for (const p of paths) p.portals.sort((a, b) => a.s - b.s);

  const spots = new SpotGrid();
  const w: PathPoint = { x: 0, z: 0, dx: 0, dz: 0 };
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    if (i % 64 === 0) yield;
    if (p.kind === PATH.crossing) continue;
    for (let s = 2; s < p.length - 2; s += 3.5) {
      pathPoint(p, s, w);
      spots.add(w.x, w.z, i, s);
    }
  }
  return { paths, footways: along, streets, spots };
}

/** Distance along a footway where its street's distance is `u`, or −1 when it does not reach there. */
export function alongPath(p: Path, u: number): number {
  const us = p.u;
  if (!us || u < us[0] || u > us[us.length - 1]) return -1;
  let lo = 0;
  let hi = us.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (us[mid] <= u) lo = mid;
    else hi = mid;
  }
  const k = (u - us[lo]) / (us[hi] - us[lo] || 1);
  return p.s[lo] + (p.s[hi] - p.s[lo]) * k;
}

export function inPolygon(poly: readonly Point2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
