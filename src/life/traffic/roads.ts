/**
 * The roads as the traffic drives them: a graph of junctions and stretches, and the lanes and turns
 * laid over it, built from the street centrelines every system is given (`CityLayout.streets`).
 *
 * The paint on the ground comes from the road generator, which is not handed to the living systems,
 * so the places where traffic must agree with the paint are derived here the way the generator
 * derives them: where a stretch ends at a junction (its *gate*: the corner of the two kerbs plus the
 * corner's radius and clearance), the crossing just inside the gate and the stop line a metre before
 * it. `tests/life/roads.test.ts` holds the two together on the shipped city.
 *
 * Everything a car drives along is a **track**: a polyline in planet-local metres with its running
 * length. A *lane* runs from gate to gate along a stretch; a *turn* crosses a junction from the end
 * of one lane to the start of another. Points are at most 3 m apart, so the chord never leaves the
 * ground by more than 2 mm. Points, lengths and lists are flat typed arrays: driving reads them
 * many times a frame.
 *
 * Which turns get in each other's way is worked out junction by junction, the first time a car comes
 * near one (`conflictsAt`): the whole city's would be wasted work at the start.
 */
import type { Point2, StreetLine } from '../../contracts/city';
import { mixSeed, mulberry32 } from '../../core/rng';
import { chartToLocal } from '../../world/chart';
import { CORNER_RADIUS, JUNCTION_CLEARANCE, ROAD_CLASSES, halfCarriageway, type RoadClassId } from '../../world/layout/params';

/** Junction points of different roads closer than this are one junction (the road generator's own figure). */
const CLUSTER = 4;
/** Longest chord of a track (m). */
const STEP = 3;
/** Points along a turn. */
const TURN_POINTS = 12;
/** Two turns closer than this (m, centre line to centre line) cannot be driven at once: two trucks abreast. */
const CONFLICT = 2.5;

/** How fast traffic drives on each class (m/s): a little under the limits, it is a city of dawdlers. */
const CRUISE: Record<RoadClassId, number> = { boulevard: 12.5, avenue: 12, street: 8.8, lane: 6 };
/**
 * Lane centres from the road's centreline (chart m), innermost first. On the one-lane roads traffic
 * keeps a hand's width to the middle: cars are parked half on the kerb there.
 */
const LANE_OFFSETS: Record<RoadClassId, readonly number[]> = { boulevard: [3.75, 7.25], avenue: [1.75, 5.25], street: [1.5], lane: [1.45] };

export interface RoadArm {
  /** The stretch it leads to, and whether the junction is at that stretch's start. */
  edge: number;
  atStart: boolean;
  /** Unit heading out of the junction, chart. */
  hx: number;
  hz: number;
  /** Centre of the junction to the gate, along the road (chart m). */
  trim: number;
  /** Half the carriageway (chart m). */
  half: number;
}

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  /** By heading, turning clockwise seen from above. */
  arms: RoadArm[];
  /** Turns across it (track ids). */
  turns: number[];
  /** Its place in planet-local metres. */
  px: number;
  py: number;
  pz: number;
}

export interface RoadEdge {
  id: number;
  street: number;
  cls: RoadClassId;
  /** Junctions at its start and end. */
  a: number;
  b: number;
  /** The centreline from junction to junction, chart metres, x and z interleaved, and its running length. */
  line: Float64Array;
  at: Float64Array;
  length: number;
  /** Where the carriageway starts and ends: the gates, as distances along the line. */
  from: number;
  to: number;
  /** Lane tracks from a to b and from b to a, innermost first. */
  ahead: number[];
  back: number[];
  /** Whether cars are parked along the right-hand kerb seen from a to b, and along the other. */
  parkRight: boolean;
  parkLeft: boolean;
}

/** What is asked for when two turns meet: until `clear` along this turn a car on it is in the other's way. */
export interface TurnConflict {
  other: number;
  /** Where, along this turn, the shared ground begins and ends (m). */
  from: number;
  clear: number;
}

export const LANE = 0;
export const TURN = 1;

/** The tracks: parallel arrays by track id. */
export class Tracks {
  count = 0;
  /** LANE or TURN. */
  kind: number[] = [];
  /** First point, number of points, length (m). */
  first: number[] = [];
  points: number[] = [];
  length: number[] = [];
  /** The speed it is driven at (m/s). */
  speed: number[] = [];
  /** A lane: the junction it runs into. A turn: the junction it crosses. */
  node: number[] = [];
  /** A lane's stretch; −1 for a turn. */
  edge: number[] = [];
  /** A lane: which one from the middle. */
  lane: number[] = [];
  /** A lane: the lane beside it in the same direction, or −1. */
  beside: number[] = [];
  /** A turn: the lanes it joins; −1 for a lane. */
  source: number[] = [];
  target: number[] = [];
  /** A turn: −1 to the left, 0 straight on, 1 to the right. */
  bend: number[] = [];
  /** A lane: the turns at its end. */
  exits: number[][] = [];
  /** A lane whose junction gives it priority over the roads that end there. */
  major: boolean[] = [];
  /** Wide enough for buses, trucks and limousines (the boulevard and the avenues). */
  wide: boolean[] = [];
  /** Points: planet-local metres and the running length. */
  x = new Float32Array(4096);
  y = new Float32Array(4096);
  z = new Float32Array(4096);
  s = new Float32Array(4096);
  used = 0;

  /** Starts a track; its points follow with `point`. */
  begin(kind: number): number {
    const id = this.count++;
    this.kind.push(kind);
    this.first.push(this.used);
    this.points.push(0);
    this.length.push(0);
    this.speed.push(8);
    this.node.push(-1);
    this.edge.push(-1);
    this.lane.push(0);
    this.beside.push(-1);
    this.source.push(-1);
    this.target.push(-1);
    this.bend.push(0);
    this.exits.push([]);
    this.major.push(false);
    this.wide.push(false);
    return id;
  }

  /** The next point of the track begun last, chart metres on the ground. */
  point(cx: number, cz: number): void {
    const id = this.count - 1;
    if (this.used === this.x.length) this.grow();
    const i = this.used++;
    chartToLocal(cx, 0, cz, tmp);
    this.x[i] = tmp.x;
    this.y[i] = tmp.y;
    this.z[i] = tmp.z;
    if (this.points[id] === 0) this.s[i] = 0;
    else {
      const d = Math.hypot(tmp.x - this.x[i - 1], tmp.y - this.y[i - 1], tmp.z - this.z[i - 1]);
      this.s[i] = this.s[i - 1] + d;
    }
    this.points[id]++;
    this.length[id] = this.s[i];
  }

  private grow(): void {
    const bigger = (a: Float32Array): Float32Array<ArrayBuffer> => {
      const b = new Float32Array(a.length * 2);
      b.set(a);
      return b;
    };
    this.x = bigger(this.x);
    this.y = bigger(this.y);
    this.z = bigger(this.z);
    this.s = bigger(this.s);
  }

  /** Index of the point before distance `s` along track `t` (its last-but-one at most). */
  private seat(t: number, s: number): number {
    const a = this.first[t];
    let lo = a;
    let hi = a + this.points[t] - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.s[m] <= s) lo = m;
      else hi = m;
    }
    return lo;
  }

  /** The place `s` metres along track `t` (past either end, straight on), planet-local. */
  at(t: number, s: number, out: { x: number; y: number; z: number }): void {
    const i = this.seat(t, s);
    const l = this.s[i + 1] - this.s[i];
    const k = l > 1e-6 ? (s - this.s[i]) / l : 0;
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * k;
    out.y = this.y[i] + (this.y[i + 1] - this.y[i]) * k;
    out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * k;
  }

  /** The unit direction of travel `s` metres along track `t`. */
  heading(t: number, s: number, out: { x: number; y: number; z: number }): void {
    const i = this.seat(t, s);
    const dx = this.x[i + 1] - this.x[i];
    const dy = this.y[i + 1] - this.y[i];
    const dz = this.z[i + 1] - this.z[i];
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    out.x = dx / l;
    out.y = dy / l;
    out.z = dz / l;
  }

  /** How far along track `t` the point nearest (px, py, pz) is; the distance to it in `near.d`. */
  nearest(t: number, px: number, py: number, pz: number, near: { d: number }): number {
    let best = Infinity;
    let where = 0;
    const a = this.first[t];
    const b = a + this.points[t] - 1;
    for (let i = a; i < b; i++) {
      const ex = this.x[i + 1] - this.x[i];
      const ey = this.y[i + 1] - this.y[i];
      const ez = this.z[i + 1] - this.z[i];
      const l2 = ex * ex + ey * ey + ez * ez || 1e-9;
      const wx = px - this.x[i];
      const wy = py - this.y[i];
      const wz = pz - this.z[i];
      const k = Math.max(0, Math.min(1, (wx * ex + wy * ey + wz * ez) / l2));
      const dx = wx - ex * k;
      const dy = wy - ey * k;
      const dz = wz - ez * k;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) {
        best = d;
        where = this.s[i] + (this.s[i + 1] - this.s[i]) * k;
      }
    }
    near.d = Math.sqrt(best);
    return where;
  }
}

const tmp = { x: 0, y: 0, z: 0 };

export class Roads {
  readonly nodes: RoadNode[] = [];
  readonly edges: RoadEdge[] = [];
  readonly tracks = new Tracks();
  /** By turn track id: what it crosses, and where the turns out of the same lane part from it; null until its junction is first asked for. */
  private readonly conflicts: (TurnConflict[] | null)[] = [];
  private readonly partings: ({ other: number; at: number }[] | null)[] = [];

  /** The other turns turn `t` gets in the way of. */
  conflictsOf(t: number): readonly TurnConflict[] {
    let c = this.conflicts[t];
    if (!c) {
      this.meet(this.nodes[this.tracks.node[t]]);
      c = this.conflicts[t]!;
    }
    return c;
  }

  /** How far along turn `other` a car is out of the way of one that takes turn `t` out of the same lane (m). */
  partsAt(t: number, other: number): number {
    if (!this.partings[t]) this.meet(this.nodes[this.tracks.node[t]]);
    for (const p of this.partings[t]!) if (p.other === other) return p.at;
    return 0;
  }

  private meet(node: RoadNode): void {
    const T = this.tracks;
    for (const t of node.turns) {
      this.conflicts[t] = [];
      this.partings[t] = [];
    }
    for (let i = 0; i < node.turns.length; i++) {
      for (let j = i + 1; j < node.turns.length; j++) {
        const a = node.turns[i];
        const b = node.turns[j];
        // Out of the same lane cars follow each other: the one ahead counts until the two turns have parted.
        if (T.source[a] === T.source[b]) {
          this.partings[a]!.push({ other: b, at: shared(T, b, a)?.[1] ?? 0 });
          this.partings[b]!.push({ other: a, at: shared(T, a, b)?.[1] ?? 0 });
          continue;
        }
        const ia = shared(T, a, b);
        if (!ia) continue;
        const ib = shared(T, b, a)!;
        this.conflicts[a]!.push({ other: b, from: ia[0], clear: ia[1] });
        this.conflicts[b]!.push({ other: a, from: ib[0], clear: ib[1] });
      }
    }
  }
}

/** The stretch of turn `a` that comes within CONFLICT of turn `b`, or null. */
function shared(T: Tracks, a: number, b: number): [number, number] | null {
  let from = Infinity;
  let to = -Infinity;
  const near = { d: 0 };
  const fa = T.first[a];
  for (let i = fa; i < fa + T.points[a]; i++) {
    T.nearest(b, T.x[i], T.y[i], T.z[i], near);
    if (near.d >= CONFLICT) continue;
    from = Math.min(from, T.s[i]);
    to = Math.max(to, T.s[i]);
  }
  // Points are a metre or so apart: the shared ground may begin just before the first and end just past the last.
  return to < from ? null : [Math.max(0, from - 0.8), Math.min(T.length[a], to + 0.8)];
}

/** Which class a street line is: its kind, and for a street its width (the old town's are narrower). */
export function classOf(s: StreetLine): RoadClassId {
  if (s.kind === 'boulevard') return 'boulevard';
  if (s.kind === 'avenue') return 'avenue';
  return s.width < 2 * halfCarriageway(ROAD_CLASSES.street) - 0.4 ? 'lane' : 'street';
}

/**
 * Builds the roads, a piece at a time: run the generator to the end at once, or a few milliseconds
 * a frame. The returned object is filled in as it goes.
 */
export function* buildRoads(streets: readonly StreetLine[], seed: number, out = new Roads()): Generator<void, Roads> {
  // The avenues' ends: where one meets the Edge Road the generator starts a new road, corner and all.
  const ends: Point2[] = [];
  for (const s of streets) if (s.role === 'radial') ends.push(s.points[0], s.points[s.points.length - 1]);
  const lines = streets.map((s) => new Centreline(s, ends));
  yield;
  const passes = yield* findJunctions(streets, lines, out);
  cutStretches(streets, lines, passes, out);
  yield;
  trimGates(lines, out);
  yield;
  decideParking(streets, seed, out);
  yield* layLanes(out);
  yield* layTurns(out);
  return out;
}

/** The roads all at once (tests, and a start that cannot wait). */
export function buildRoadsNow(streets: readonly StreetLine[], seed: number): Roads {
  const g = buildRoads(streets, seed);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

// ---------------------------------------------------------------------------------------------
// Centrelines

/**
 * A street's centreline with its corners rounded the way the road generator rounds them: nine
 * metres (or a third of the run) either side, a curve with handles of 0.55 of that. The layout's
 * points run straight between corners, so a corner is wherever they turn.
 */
class Centreline {
  readonly x: number[] = [];
  readonly z: number[] = [];
  readonly s: number[] = [];
  length = 0;
  readonly closed: boolean;

  constructor(line: StreetLine, sharp: readonly Point2[] = []) {
    this.closed = line.closed;
    const p = line.points;
    const n = p.length;
    // The corners proper: points where the line turns (and its ends).
    const corners: [number, number][] = [];
    const isEnd: boolean[] = [];
    for (let i = 0; i < n; i++) {
      // An avenue's end is a road's end for the generator, straight as the line may run there.
      const end = (!line.closed && (i === 0 || i === n - 1)) || sharp.some((e) => Math.hypot(e[0] - p[i][0], e[1] - p[i][1]) < 0.3);
      if (end) {
        corners.push([p[i][0], p[i][1]]);
        isEnd.push(true);
        continue;
      }
      const a = p[(i + n - 1) % n];
      const b = p[(i + 1) % n];
      const ux = p[i][0] - a[0], uz = p[i][1] - a[1];
      const vx = b[0] - p[i][0], vz = b[1] - p[i][1];
      const l = Math.hypot(ux, uz) * Math.hypot(vx, vz);
      if (l > 1e-9 && Math.abs(ux * vz - uz * vx) / l > 0.004) {
        corners.push([p[i][0], p[i][1]]);
        isEnd.push(false);
      }
    }
    const m = corners.length;
    const round = line.role === 'edge';
    const bend = (i: number): void => {
      const c = corners[i];
      const a = corners[(i + m - 1) % m];
      const b = corners[(i + 1) % m];
      const inLen = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const outLen = Math.hypot(b[0] - c[0], b[1] - c[1]);
      const rIn = Math.min(9, inLen / 3);
      const rOut = Math.min(9, outLen / 3);
      const ix = (c[0] - a[0]) / inLen, iz = (c[1] - a[1]) / inLen;
      const ox = (b[0] - c[0]) / outLen, oz = (b[1] - c[1]) / outLen;
      const x0 = c[0] - ix * rIn, z0 = c[1] - iz * rIn;
      const x3 = c[0] + ox * rOut, z3 = c[1] + oz * rOut;
      const x1 = x0 + ix * rIn * 0.55, z1 = z0 + iz * rIn * 0.55;
      const x2 = x3 - ox * rOut * 0.55, z2 = z3 - oz * rOut * 0.55;
      for (let k = 0; k <= 6; k++) {
        const t = k / 6, q = 1 - t;
        const w0 = q * q * q, w1 = 3 * q * q * t, w2 = 3 * q * t * t, w3 = t * t * t;
        this.add(w0 * x0 + w1 * x1 + w2 * x2 + w3 * x3, w0 * z0 + w1 * z1 + w2 * z2 + w3 * z3);
      }
    };
    for (let i = 0; i < m; i++) {
      if (round && !isEnd[i]) bend(i);
      else this.add(corners[i][0], corners[i][1]);
    }
    if (line.closed) this.add(this.x[0], this.z[0]);
    this.length = this.s[this.s.length - 1];
  }

  private add(x: number, z: number): void {
    const n = this.x.length;
    if (n > 0) {
      const d = Math.hypot(x - this.x[n - 1], z - this.z[n - 1]);
      if (d < 1e-6) return;
      this.s.push(this.s[n - 1] + d);
    } else this.s.push(0);
    this.x.push(x);
    this.z.push(z);
  }

  /** The point at distance s (a loop wraps), into `at.x`, `at.z`. */
  at(s: number, at: { x: number; z: number }): void {
    if (this.closed) s = ((s % this.length) + this.length) % this.length;
    let lo = 0;
    let hi = this.s.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.s[m] <= s) lo = m;
      else hi = m;
    }
    const l = this.s[hi] - this.s[lo];
    const k = l > 0 ? (s - this.s[lo]) / l : 0;
    at.x = this.x[lo] + (this.x[hi] - this.x[lo]) * k;
    at.z = this.z[lo] + (this.z[hi] - this.z[lo]) * k;
  }
}

// ---------------------------------------------------------------------------------------------
// Junctions

/** One road through one junction: which street, and how far along it. */
interface Pass {
  node: number;
  s: number;
}

function* findJunctions(streets: readonly StreetLine[], lines: readonly Centreline[], out: Roads): Generator<void, Pass[][]> {
  const n = streets.length;
  const box = lines.map((l) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < l.x.length; i++) {
      x0 = Math.min(x0, l.x[i]);
      x1 = Math.max(x1, l.x[i]);
      z0 = Math.min(z0, l.z[i]);
      z1 = Math.max(z1, l.z[i]);
    }
    return [x0 - 2, x1 + 2, z0 - 2, z1 + 2];
  });
  const passes: Pass[][] = lines.map(() => []);
  const meet = (x: number, z: number, i: number, si: number, j: number, sj: number): void => {
    let node = out.nodes.find((o) => Math.hypot(o.x - x, o.z - z) < CLUSTER);
    if (!node) {
      node = { id: out.nodes.length, x, z, arms: [], turns: [], px: 0, py: 0, pz: 0 };
      chartToLocal(x, 0, z, tmp);
      node.px = tmp.x;
      node.py = tmp.y;
      node.pz = tmp.z;
      out.nodes.push(node);
    }
    const pass = (k: number, s: number): void => {
      const id = node.id;
      const l = lines[k];
      if (passes[k].some((p) => p.node === id && (Math.abs(p.s - s) < 2 * CLUSTER || (l.closed && l.length - Math.abs(p.s - s) < 2 * CLUSTER)))) return;
      passes[k].push({ node: id, s });
    };
    pass(i, si);
    pass(j, sj);
  };
  // The ring roads meet nearly everything: a breath after so many pairs of segments, not of streets.
  let looked = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = box[i];
      const b = box[j];
      if (a[0] > b[1] || b[0] > a[1] || a[2] > b[3] || b[2] > a[3]) continue;
      const A = lines[i];
      const B = lines[j];
      looked += A.x.length * B.x.length;
      if (looked > 12000) {
        looked = 0;
        yield;
      }
      for (let p = 0; p + 1 < A.x.length; p++) {
        const ax = A.x[p], az = A.z[p];
        const ux = A.x[p + 1] - ax, uz = A.z[p + 1] - az;
        const al = Math.hypot(ux, uz);
        for (let q = 0; q + 1 < B.x.length; q++) {
          const bx = B.x[q], bz = B.z[q];
          const vx = B.x[q + 1] - bx, vz = B.z[q + 1] - bz;
          const det = ux * vz - uz * vx;
          const bl = Math.hypot(vx, vz);
          if (Math.abs(det) < 1e-6 * al * bl) continue;
          const wx = bx - ax, wz = bz - az;
          const t = (wx * vz - wz * vx) / det;
          const r = (wx * uz - wz * ux) / det;
          // A road that ends on another touches it to within a centimetre or so: a metre's grace.
          const et = 1 / al, er = 1 / bl;
          if (t < -et || t > 1 + et || r < -er || r > 1 + er) continue;
          const tt = Math.max(0, Math.min(1, t)), rr = Math.max(0, Math.min(1, r));
          meet(ax + ux * tt, az + uz * tt, i, A.s[p] + al * tt, j, B.s[q] + bl * rr);
        }
      }
    }
  }
  for (const p of passes) p.sort((a, b) => a.s - b.s);
  return passes;
}

function cutStretches(streets: readonly StreetLine[], lines: readonly Centreline[], passes: readonly Pass[][], out: Roads): void {
  const at = { x: 0, z: 0 };
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k];
    const p = passes[k];
    const n = p.length;
    for (let i = 0; i < (l.closed ? n : n - 1); i++) {
      const a = p[i];
      const b = p[(i + 1) % n];
      let length = b.s - a.s;
      if (length <= 0) length += l.length;
      if (length < 6) continue;
      const line: number[] = [];
      const run: number[] = [];
      const push = (s: number): void => {
        l.at(a.s + s, at);
        line.push(at.x, at.z);
        run.push(s);
      };
      // The line's own points in between, so its corners stay where they are.
      push(0);
      const inner: number[] = [];
      for (const s of l.s) {
        const d = l.closed ? (((s - a.s) % l.length) + l.length) % l.length : s - a.s;
        if (d > 0.05 && d < length - 0.05) inner.push(d);
      }
      inner.sort((x, y) => x - y);
      for (const d of inner) if (d - run[run.length - 1] > 0.05) push(d);
      push(length);
      const id = out.edges.length;
      out.edges.push({
        id,
        street: k,
        cls: classOf(streets[k]),
        a: a.node,
        b: b.node,
        line: Float64Array.from(line),
        at: Float64Array.from(run),
        length,
        from: 0,
        to: length,
        ahead: [],
        back: [],
        parkRight: false,
        parkLeft: false,
      });
      const half = halfCarriageway(ROAD_CLASSES[classOf(streets[k])]);
      const head = (s0: number, s1: number): [number, number] => {
        l.at(a.s + s0, at);
        const x0 = at.x, z0 = at.z;
        l.at(a.s + s1, at);
        const d = Math.hypot(at.x - x0, at.z - z0) || 1;
        return [(at.x - x0) / d, (at.z - z0) / d];
      };
      // The road's direction right at the junction, which is what its kerbs are drawn from.
      const [ax, az] = head(0, 0.5);
      const [bx, bz] = head(length, length - 0.5);
      out.nodes[a.node].arms.push({ edge: id, atStart: true, hx: ax, hz: az, trim: 0, half });
      out.nodes[b.node].arms.push({ edge: id, atStart: false, hx: bx, hz: bz, trim: 0, half });
    }
  }
}

/**
 * Where every carriageway stops short of its junctions: for each corner between two arms, the point
 * where their kerbs would meet, plus what the corner's arc needs, plus the clearance; each arm takes
 * the larger demand of its two corners. The rules, limits included, are the road generator's
 * (vendor graph/corners.ts and NetworkGraph.computeTrims).
 */
function trimGates(lines: readonly Centreline[], out: Roads): void {
  const THROUGH = (12 * Math.PI) / 180;
  for (const node of out.nodes) {
    node.arms.sort((p, q) => Math.atan2(p.hz, p.hx) - Math.atan2(q.hz, q.hx));
    const n = node.arms.length;
    for (const a of node.arms) a.trim = 1;
    if (n < 3) continue;
    const radius = CORNER_RADIUS * (n > 4 ? 1.3 : n === 3 && isFork(node.arms) ? 1.8 : 1);
    for (let i = 0; i < n; i++) {
      const a = node.arms[i];
      const b = node.arms[(i + 1) % n];
      // Heading (hx, hz), right of it (−hz, hx): a's right kerb and b's left kerb.
      const pax = -a.hz * a.half, paz = a.hx * a.half;
      const pbx = b.hz * b.half, pbz = -b.hx * b.half;
      const det = a.hx * b.hz - a.hz * b.hx;
      const angle = Math.acos(Math.max(-1, Math.min(1, a.hx * b.hx + a.hz * b.hz)));
      if (Math.abs(det) < 1e-6 || angle < 1e-3 || Math.PI - angle < THROUGH) continue;
      const wx = pbx - pax, wz = pbz - paz;
      const ta = (wx * b.hz - wz * b.hx) / det;
      const apx = pax + a.hx * ta, apz = paz + a.hz * ta;
      const tangent = Math.min(radius * 6, radius / Math.max(Math.tan(angle / 2), 1e-3));
      a.trim = Math.max(a.trim, apx * a.hx + apz * a.hz + tangent + JUNCTION_CLEARANCE);
      b.trim = Math.max(b.trim, apx * b.hx + apz * b.hz + tangent + JUNCTION_CLEARANCE);
    }
  }
  for (const e of out.edges) {
    const a = out.nodes[e.a].arms.find((r) => r.edge === e.id && r.atStart)!;
    const b = out.nodes[e.b].arms.find((r) => r.edge === e.id && !r.atStart)!;
    // Never more than a third of a street from one end, and two junctions close together share the
    // road between them, six metres of it kept.
    const third = lines[e.street].closed ? Infinity : lines[e.street].length * 0.33;
    a.trim = Math.min(a.trim, third);
    b.trim = Math.min(b.trim, third);
    const room = Math.max(0, e.length - Math.min(6, e.length * 0.5));
    const asked = a.trim + b.trim;
    if (asked > room) {
      a.trim *= room / asked;
      b.trim *= room / asked;
    }
    e.from = a.trim;
    e.to = e.length - b.trim;
  }
}

/**
 * Three roads that part like a fork, with no road running through or two of them close together:
 * the generator rounds their kerbs wider than a tee's (vendor graph/classify.ts).
 */
function isFork(arms: readonly RoadArm[]): boolean {
  let widest = 0;
  let narrowest = Infinity;
  for (let i = 0; i < 3; i++) {
    const a = arms[i];
    const b = arms[(i + 1) % 3];
    const angle = Math.acos(Math.max(-1, Math.min(1, a.hx * b.hx + a.hz * b.hz)));
    widest = Math.max(widest, angle);
    narrowest = Math.min(narrowest, angle);
  }
  return Math.PI - widest > (25 * Math.PI) / 180 || narrowest < Math.PI / 3;
}

/**
 * Which stretches have cars parked along them. The narrow streets take them half on the kerb; the
 * avenues give them their outer lane, and then only the inner one is driven. The old town's lanes
 * have no room.
 */
function decideParking(streets: readonly StreetLine[], seed: number, out: Roads): void {
  for (const e of out.edges) {
    const r = mulberry32(mixSeed(seed, 0x9a4c + e.id));
    const run = e.to - e.from;
    const a = r();
    const b = r();
    if (e.cls === 'lane' || run < 28) continue;
    if (e.cls === 'street') {
      const share = streets[e.street].district === 'harbour' ? 0.35 : 0.72;
      e.parkRight = a < share;
      e.parkLeft = b < share;
    } else if (run > 44) {
      const share = streets[e.street].role === 'edge' ? 0.18 : 0.42;
      e.parkRight = a < share;
      e.parkLeft = b < share;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Lanes and turns

function* layLanes(out: Roads): Generator<void, void> {
  const T = out.tracks;
  for (const e of out.edges) {
    const offsets = LANE_OFFSETS[e.cls];
    const multi = offsets.length > 1;
    for (const forward of [true, false]) {
      const list = forward ? e.ahead : e.back;
      const lanes = multi && (forward ? e.parkRight : e.parkLeft) ? 1 : offsets.length;
      for (let k = 0; k < lanes; k++) {
        const id = T.begin(LANE);
        layOffset(T, e, forward, offsets[k]);
        T.speed[id] = CRUISE[e.cls];
        T.node[id] = forward ? e.b : e.a;
        T.edge[id] = e.id;
        T.lane[id] = k;
        T.wide[id] = multi;
        list.push(id);
      }
      if (lanes > 1) {
        T.beside[list[0]] = list[1];
        T.beside[list[1]] = list[0];
      }
    }
    if (e.id % 12 === 11) yield;
  }
}

/** One lane: the stretch's centreline between its gates, moved `offset` to the right of travel. */
function layOffset(T: Tracks, e: RoadEdge, forward: boolean, offset: number): void {
  const n = e.at.length;
  // Distances to sample: the line's own points between the gates, and enough others to keep the chords short.
  const stops: number[] = [e.from];
  const to = (s: number): void => {
    const last = stops[stops.length - 1];
    const parts = Math.ceil((s - last) / STEP);
    for (let i = 1; i <= parts; i++) stops.push(last + ((s - last) * i) / parts);
  };
  for (let i = 0; i < n; i++) if (e.at[i] > e.from + 0.3 && e.at[i] < e.to - 0.3) to(e.at[i]);
  to(e.to);
  const m = stops.length;
  for (let i = 0; i < m; i++) {
    const s = stops[forward ? i : m - 1 - i];
    lineAt(e, s, here);
    // The mean of the directions just before and after, so an offset lane has no kinks at the line's points.
    lineAt(e, s - 0.4, before);
    lineAt(e, s + 0.4, after);
    let dx = after.x - before.x;
    let dz = after.z - before.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (!forward) {
      dx = -dx;
      dz = -dz;
    }
    T.point(here.x - dz * offset, here.z + dx * offset);
  }
}

const here = { x: 0, z: 0 };
const before = { x: 0, z: 0 };
const after = { x: 0, z: 0 };

/** The stretch's centreline at distance s, past its ends straight on (chart metres). */
export function lineAt(e: RoadEdge, s: number, out: { x: number; z: number }): void {
  const n = e.at.length;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (e.at[m] <= s) lo = m;
    else hi = m;
  }
  const k = (s - e.at[lo]) / (e.at[hi] - e.at[lo] || 1);
  out.x = e.line[lo * 2] + (e.line[hi * 2] - e.line[lo * 2]) * k;
  out.z = e.line[lo * 2 + 1] + (e.line[hi * 2 + 1] - e.line[lo * 2 + 1]) * k;
}

/** An end of a lane in the chart: where, and the direction of travel there. */
interface LaneEnd {
  track: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
}

function laneEnd(e: RoadEdge, forward: boolean, k: number, atEnd: boolean): LaneEnd {
  const s = forward === atEnd ? e.to : e.from;
  lineAt(e, s, here);
  lineAt(e, s - 0.4, before);
  lineAt(e, s + 0.4, after);
  let dx = after.x - before.x;
  let dz = after.z - before.z;
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  if (!forward) {
    dx = -dx;
    dz = -dz;
  }
  const o = LANE_OFFSETS[e.cls][k];
  return { track: (forward ? e.ahead : e.back)[k], x: here.x - dz * o, z: here.z + dx * o, dx, dz };
}

function* layTurns(out: Roads): Generator<void, void> {
  const T = out.tracks;
  for (const node of out.nodes) {
    // The road that runs through has the right of way over one that ends here or is of a lesser class.
    const rank = (a: RoadArm): number => {
      const c = out.edges[a.edge].cls;
      return c === 'boulevard' ? 3 : c === 'avenue' ? 2 : 1;
    };
    const top = Math.max(...node.arms.map(rank));
    const through = (a: RoadArm): boolean => node.arms.some((b) => b !== a && out.edges[b.edge].street === out.edges[a.edge].street);
    for (const a of node.arms) {
      const ea = out.edges[a.edge];
      // Arriving along arm a: the lanes that run towards the junction.
      const inForward = !a.atStart;
      const incoming = inForward ? ea.ahead : ea.back;
      const major = rank(a) === top && (through(a) || node.arms.filter((b) => rank(b) === top).length > 2);
      for (const t of incoming) T.major[t] = major;
      // What each way out is: the turn from travelling in (−h of a) to travelling out (h of b).
      const ways = node.arms
        .filter((b) => b !== a)
        .map((b) => {
          const ix = -a.hx, iz = -a.hz;
          const cross = ix * b.hz - iz * b.hx;
          const dot = ix * b.hx + iz * b.hz;
          return { arm: b, angle: Math.atan2(cross, dot) };
        })
        // Not back the way they came: arms closer than 30° are as good as a U-turn.
        .filter((w) => Math.abs(w.angle) < (150 * Math.PI) / 180);
      for (const w of ways) {
        const eb = out.edges[w.arm.edge];
        const outForward = w.arm.atStart;
        const outgoing = outForward ? eb.ahead : eb.back;
        const bend = Math.abs(w.angle) < 0.6 ? 0 : w.angle > 0 ? 1 : -1;
        for (let k = 0; k < incoming.length; k++) {
          const last = incoming.length - 1;
          // Left from the inner lane, right from the outer, straight on from either.
          if (bend < 0 && k !== 0) continue;
          if (bend > 0 && k !== last) continue;
          const m = bend < 0 ? 0 : bend > 0 ? outgoing.length - 1 : Math.min(k, outgoing.length - 1);
          const p = laneEnd(ea, inForward, k, true);
          const q = laneEnd(eb, outForward, m, false);
          const id = T.begin(TURN);
          curve(T, p, q);
          T.node[id] = node.id;
          T.source[id] = p.track;
          T.target[id] = q.track;
          T.bend[id] = bend;
          T.wide[id] = T.wide[p.track] && T.wide[q.track];
          T.speed[id] = turnSpeed(T, id, Math.min(T.speed[p.track], T.speed[q.track]));
          T.exits[p.track].push(id);
          node.turns.push(id);
        }
      }
    }
    if (node.id % 8 === 7) yield;
  }
}

/** A turn: a cubic from the end of one lane to the start of the next, along both. */
function curve(T: Tracks, p: LaneEnd, q: LaneEnd): void {
  const chord = Math.hypot(q.x - p.x, q.z - p.z);
  const det = p.dx * q.dz - p.dz * q.dx;
  let ha = chord * 0.36;
  let hb = ha;
  if (Math.abs(det) > 0.2) {
    // Towards the point where the two lanes would meet, as far as makes a circle's arc.
    const wx = q.x - p.x, wz = q.z - p.z;
    const ta = (wx * q.dz - wz * q.dx) / det;
    const tb = (wx * p.dz - wz * p.dx) / det;
    if (ta > 0 && tb < 0) {
      const k = 0.56;
      ha = Math.min(ta * k, chord * 0.6);
      hb = Math.min(-tb * k, chord * 0.6);
    }
  }
  const x1 = p.x + p.dx * ha, z1 = p.z + p.dz * ha;
  const x2 = q.x - q.dx * hb, z2 = q.z - q.dz * hb;
  for (let i = 0; i < TURN_POINTS; i++) {
    const t = i / (TURN_POINTS - 1), r = 1 - t;
    const a = r * r * r, b = 3 * r * r * t, c = 3 * r * t * t, d = t * t * t;
    T.point(a * p.x + b * x1 + c * x2 + d * q.x, a * p.z + b * z1 + c * z2 + d * q.z);
  }
}

/** As fast as its tightest bit allows: 3.4 m/s² sideways, a brisk town driver. */
function turnSpeed(T: Tracks, id: number, cruise: number): number {
  const a = T.first[id];
  const n = T.points[id];
  let k = 0;
  for (let i = a + 1; i + 1 < a + n; i++) {
    const ux = T.x[i] - T.x[i - 1], uy = T.y[i] - T.y[i - 1], uz = T.z[i] - T.z[i - 1];
    const vx = T.x[i + 1] - T.x[i], vy = T.y[i + 1] - T.y[i], vz = T.z[i + 1] - T.z[i];
    const ul = Math.hypot(ux, uy, uz) || 1, vl = Math.hypot(vx, vy, vz) || 1;
    const c = Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (ul * vl)));
    k = Math.max(k, Math.acos(c) / ((ul + vl) / 2));
  }
  return Math.max(3.2, Math.min(cruise, Math.sqrt(3.4 / Math.max(k, 1e-4))));
}
