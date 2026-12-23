/**
 * The challenge courses (DESIGN §11): five ring runs, the City Circuit and the Summit, plus the
 * starts of the two flow trials. Every course is laid along the streets of the layout it is given,
 * so it is the same for a seed every time, and it adapts to a seed's own streets and Needle.
 *
 * **Ring runs.** A route is a list of corners on street centrelines, found on the street graph:
 * along a radial, round the Ring, or a walk through a district's streets with a given pattern of
 * turns. Rings go on the straight legs only, `exit` metres after a corner and up to `entry` metres
 * before the next, so every turn happens between two rings: the straight line between consecutive
 * rings on one leg is clear of buildings, and across a corner it is meant to cut the corner building
 * (you swing round it). Each ring is checked against the world: its hoop and the line to the next
 * ring must be clear, or it is nudged up, down or toward the middle of the street until it is; one
 * that cannot be cleared is dropped and reported in `warnings`.
 *
 * **The City Circuit** runs once round downtown along the Ring, from a line across it in the middle
 * of one side, with a hidden gate in the middle of every side; the finish is the start line again.
 * **The Summit** starts on the street in front of the Needle and ends at its spire's tip.
 */
import type { CityLayout, Point2, RoadRole } from '../../contracts/city';
import type { Vec3, WorldQuery } from '../../contracts/world';
import { newAnchorFeature, newRayHit } from '../../contracts/world';
import { chartToLocal, localToChart } from '../chart';
import { SAME, steps } from '../layout/polygon';
import {
  chartDirection,
  chartLength,
  cumulative,
  densify,
  groundPlacement,
  kerbWidth,
  pointAlong,
  streetGraph,
  subRoute,
  toLocal,
  walkStreets,
  type ChartRoute,
  type StreetEdge,
  type StreetGraph,
} from './route';
import type { Course, FlowCourse, Gate, LapCourse, Ring, RingCourse, SummitCourse } from './types';

/** Path points are at most this far apart (chart metres). */
const PATH_STEP = 5;
/** A bend sharper than this (deg) is a corner: no ring right at it. */
const CORNER_ANGLE = 30;

export interface RingRunSpec {
  id: string;
  /** Corners of the route in chart metres; the start is the first. Null if the layout has no room for it. */
  route(layout: CityLayout, graph: StreetGraph): ChartRoute | null;
  /** Aimed-for distance between rings (chart m). */
  spacing: number;
  /** The first ring this far from the start (chart m). */
  first: number;
  /** After a corner, the next ring this far on; before a corner, none closer than `entry` (chart m). */
  exit: number;
  entry: number;
  /** The last ring at least this far before the end of the route (chart m). */
  last: number;
  radius: number;
  /** Height of ring i above the street (m). */
  height(i: number): number;
  /** Ring i's offset from the centreline to the left of travel (m): the slalom. */
  offset?(i: number): number;
  /** How far right of the centreline the hero starts (m): off a boulevard's planted median. */
  startSide?(layout: CityLayout): number;
}

/** Ring runs shorter than this many rings at their spacing get their rings closer, down to MIN_SPACING (chart m). */
const MIN_RINGS = 6;
const MIN_SPACING = 42;
/** The first ring hangs no higher than this (m): a car that has just left the road is still low when it gets there. */
const FIRST_HEIGHT = 9;

/** A wave of heights round `base`, so consecutive rings ask for a little climb or drop. */
function wave(base: number, amp: number, pattern: readonly number[]): (i: number) => number {
  return (i) => base + amp * pattern[i % pattern.length];
}

const L = Math.PI / 2;
const R = -Math.PI / 2;

/** The old town's turns, longest first: the district is two small neighbourhoods. */
const OLD_TOWN_TURNS: readonly (readonly number[])[] = [
  [0, L, R, 0],
  [0, R, L, 0],
  [L, R, L],
  [R, L, R],
  [0, L, R],
  [0, R, L],
  [L, R],
  [R, L],
  [L],
  [R],
];

export const RING_RUNS: readonly RingRunSpec[] = [
  {
    // Out along the longest radial avenue, from the Ring to the Edge Road: straight, wide, towers
    // and then blocks on both sides.
    id: 'rings-avenue',
    route: (layout) => {
      const radials = layout.streets.filter((s) => s.role === 'radial').sort((a, b) => steps(chartLength(b.points)) - steps(chartLength(a.points)));
      return radials.length > 0 ? radials[0].points.map((p) => [p[0], p[1]] as Point2) : null;
    },
    spacing: 70,
    first: 55,
    exit: 45,
    entry: 20,
    last: 30,
    radius: 7.5,
    height: wave(14, 2, [-0.5, 1, -1, 1.5, 0, 1, -1, 0.5]),
  },
  {
    // An S through the residential blocks: along a street, round a corner, along, round the other
    // way, and on, on the residential streets and the avenues and streets next to them. Up to four
    // corner whips round residential towers, as many as the blocks have room for.
    id: 'rings-corners',
    route: (_layout, graph) =>
      districtWalk(graph, 'residential', ['radial', 'street'], [
        [R, L, L, R],
        [L, R, R, L],
        [R, L, R],
        [L, R, L],
        [R, L],
        [L, R],
      ], 300),
    spacing: 70,
    first: 60,
    exit: 40,
    entry: 20,
    last: 15,
    radius: 7,
    height: wave(14, 2, [0, 1, -1, 0.5, 1, -0.5]),
  },
  {
    // Half way round the Ring: a planted median and a 45° bend at every corner. High enough to clear
    // the median's trees.
    id: 'rings-ring',
    route: (layout) => {
      const ring = layout.streets.find((s) => s.role === 'ring');
      if (!ring) return null;
      const loop = [...ring.points, ring.points[0]];
      const total = chartLength(loop);
      // From the middle of a side (an eighth of the way round, about) to half way round.
      return subRoute([...loop, ...loop.slice(1)], total / 16, total / 16 + total / 2);
    },
    spacing: 80,
    first: 60,
    exit: 48,
    entry: 20,
    last: 25,
    radius: 7,
    height: wave(17, 2, [0, 1, -0.5, 1, 0, -0.5]),
    startSide: (layout) => ringStartSide(layout),
  },
  {
    // The old town's low roofs: along its narrow lanes, round a corner or two, onto the shore road,
    // an avenue or a neighbour's street where the lanes run out. Low rings: the anchors here are low
    // too.
    id: 'rings-oldtown',
    route: (_layout, graph) => districtWalk(graph, 'oldtown', ['radial', 'edge', 'street'], OLD_TOWN_TURNS, 300) ?? districtWalk(graph, 'oldtown', ['radial', 'edge', 'street'], OLD_TOWN_TURNS, 220),
    // Short legs: rings closer together, and closer before a corner, than elsewhere. Not after one: the lanes are
    // narrow, and a fast car comes out along the far wall and needs some forty metres to be in the middle again.
    spacing: 55,
    first: 45,
    exit: 42,
    entry: 15,
    last: 15,
    radius: 6.5,
    height: wave(10, 1, [0, 1, -1, 0.5, 1, 0]),
  },
  {
    // Downtown between the towers, past the Needle: a staircase of streets with rings weaving from
    // side to side and up and down.
    id: 'rings-slalom',
    route: (_layout, graph) =>
      districtWalk(graph, 'downtown', [], [
        [L, R, L, R],
        [R, L, R, L],
        [L, R, L],
        [R, L, R],
      ], 330),
    spacing: 60,
    first: 55,
    exit: 48,
    entry: 22,
    last: 15,
    radius: 7,
    // About half way up an arc, where the car comes through twice in every swing: the thumb has enough to do with the
    // corners and the weaving. (At twenty metres, only the very top of a good one got there.)
    height: wave(12, 2, [0, 1, -0.5, 1.5, 0.5, -1, 1, 0]),
    offset: (i) => [3.5, -3.5][i % 2],
  },
];

/**
 * A walk through a district with one of the given patterns of turns (the first pattern that fits
 * anywhere), at least `minLength` long: from one of the district's own streets, on roads of the
 * `also` roles too (a radial through the residential blocks, the shore road along the old town, a
 * neighbouring district's street), as long as at least half of it is on the district's streets. The
 * longest that fits, for the most rings; ties go to the first in the graph's order, so it is the
 * same every time.
 */
function districtWalk(graph: StreetGraph, district: string, also: readonly RoadRole[], patterns: readonly (readonly number[])[], minLength: number): ChartRoute | null {
  const own = (e: StreetEdge) => e.role === 'street' && e.district === district;
  const ok = (e: StreetEdge) => own(e) || also.includes(e.role);
  const starts: { node: number; edge: number }[] = [];
  graph.edges.forEach((e, i) => {
    if (!own(e)) return;
    starts.push({ node: e.a, edge: i }, { node: e.b, edge: i });
  });
  for (const turns of patterns) {
    let best: ChartRoute | null = null;
    let bestLength = 0;
    for (const s of starts) {
      const walk = walkStreets(graph, s.node, s.edge, turns, ok);
      if (!walk || new Set(walk.nodes).size !== walk.nodes.length) continue;
      const length = walk.edges.reduce((sum, e) => sum + graph.edges[e].length, 0);
      const ownLength = walk.edges.reduce((sum, e) => sum + (own(graph.edges[e]) ? graph.edges[e].length : 0), 0);
      if (length < minLength || ownLength < length / 2) continue;
      if (length > bestLength + SAME) {
        best = walk.route;
        bestLength = length;
      }
    }
    if (best) return best;
  }
  return null;
}

/** Right of the Ring's centreline, on its inner carriageway: clear of the trees on its median. */
function ringStartSide(layout: CityLayout): number {
  return kerbWidth(layout, 'ring') * 0.3;
}

export const LAP_ID = 'circuit';
export const SUMMIT_ID = 'summit';
export const FLOW_LEVEL_ID = 'flow-level3';
export const FLOW_PERFECT_ID = 'flow-perfect10';
/** Hidden checkpoints of the City Circuit: one in the middle of every side of the Ring. */
export const LAP_SECTIONS = 8;
/** A gate counts where the hero crosses it this far from the centre and no further (chart m). */
export const GATE_RADII: readonly [number, number] = [120, 340];
/** The finish of the Summit: within this distance of the spire's tip (m). */
export const SUMMIT_RADIUS = 6;

export interface CourseBuild {
  courses: Record<string, Course>;
  warnings: string[];
}

export function buildCourses(layout: CityLayout, query: WorldQuery): CourseBuild {
  const warnings: string[] = [];
  const courses: Record<string, Course> = {};
  const graph = streetGraph(layout);
  for (const spec of RING_RUNS) {
    const c = ringCourse(spec, layout, graph, query, warnings);
    if (c) courses[c.id] = c;
  }
  courses[LAP_ID] = lapCourse(layout);
  const summit = summitCourse(layout, query, warnings);
  if (summit) courses[SUMMIT_ID] = summit;
  courses[FLOW_LEVEL_ID] = flowCourse(layout, FLOW_LEVEL_ID, { kind: 'flowLevel', level: 3 });
  courses[FLOW_PERFECT_ID] = flowCourse(layout, FLOW_PERFECT_ID, { kind: 'perfectStreak', count: 10 });
  return { courses, warnings };
}

// ---------------------------------------------------------------------------------------------
// Ring runs

interface ChartPath {
  /** Densified chart points and the chart distance at each. */
  points: Point2[];
  s: number[];
  /** Planet-local ground points and the planet distance at each. */
  local: Vec3[];
  along: number[];
}

function chartPath(route: ChartRoute): ChartPath {
  const points = densify(route, PATH_STEP);
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const local = toLocal(points);
  return { points, s, local, along: cumulative(local) };
}

/** Planet distance along the path at chart distance `s`. */
function alongAt(path: ChartPath, s: number): number {
  const { s: cs, along } = path;
  let i = 1;
  while (i < cs.length - 1 && cs[i] < s) i++;
  const f = cs[i] > cs[i - 1] ? (s - cs[i - 1]) / (cs[i] - cs[i - 1]) : 0;
  return along[i - 1] + (along[i] - along[i - 1]) * Math.min(1, Math.max(0, f));
}

/**
 * Chart distances of the route's corners: bends sharper than CORNER_ANGLE, measured between the
 * directions 15 m before and 15 m after each point, so a curve sampled finely (the boulevard's
 * spline) is found as one corner at the middle of its bend.
 */
function cornerDistances(route: ChartRoute): number[] {
  const pts = densify(route, PATH_STEP);
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const at = (d: number): Point2 => {
    let i = 1;
    while (i < s.length - 1 && s[i] < d) i++;
    const f = s[i] > s[i - 1] ? Math.min(1, Math.max(0, (d - s[i - 1]) / (s[i] - s[i - 1]))) : 0;
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
  };
  const W = 15;
  const total = s[s.length - 1];
  const limit = (CORNER_ANGLE * Math.PI) / 180;
  const out: number[] = [];
  let best = -1;
  let bestTurn = 0;
  for (let i = 0; i < pts.length; i++) {
    const d = s[i];
    let turn = 0;
    if (d > 1 && d < total - 1) {
      const a = at(d - W);
      const b = pts[i];
      const c = at(d + W);
      const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
      turn = Math.abs(a2 - a1);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
    }
    if (turn > limit) {
      if (turn > bestTurn + SAME) {
        bestTurn = turn;
        best = d;
      }
    } else if (best >= 0) {
      out.push(best);
      best = -1;
      bestTurn = 0;
    }
  }
  if (best >= 0) out.push(best);
  return out;
}

/**
 * Where the rings go along the route (chart distances), and which ones follow a corner: at the
 * spec's spacing, or closer on a route too short for MIN_RINGS at it.
 */
function ringStations(spec: RingRunSpec, route: ChartRoute): { s: number; afterCorner: boolean }[] {
  let out = stationsAt(spec, route, spec.spacing);
  for (let spacing = spec.spacing * 0.9; out.length < MIN_RINGS && spacing >= MIN_SPACING; spacing *= 0.9) out = stationsAt(spec, route, spacing);
  if (out.length < MIN_RINGS) {
    const closest = stationsAt(spec, route, MIN_SPACING);
    if (closest.length > out.length) out = closest;
  }
  return out;
}

function stationsAt(spec: RingRunSpec, route: ChartRoute, spacing: number): { s: number; afterCorner: boolean }[] {
  const total = chartLength(route);
  const corners = cornerDistances(route);
  const windows: [number, number][] = [];
  let from = spec.first;
  for (const c of corners) {
    windows.push([from, c - spec.entry]);
    from = c + spec.exit;
  }
  windows.push([from, total - spec.last]);
  const out: { s: number; afterCorner: boolean }[] = [];
  windows.forEach(([a, b], w) => {
    if (b < a) return;
    // As near the spacing as fits, but never closer than three quarters of it.
    let gaps = Math.round((b - a) / spacing);
    while (gaps > 0 && (b - a) / gaps < 0.75 * spacing) gaps--;
    const n = gaps + 1;
    for (let k = 0; k < n; k++) out.push({ s: n === 1 ? (a + b) / 2 : a + ((b - a) * k) / (n - 1), afterCorner: k === 0 && w > 0 });
  });
  return out;
}

export function ringCourse(spec: RingRunSpec, layout: CityLayout, graph: StreetGraph, query: WorldQuery, warnings: string[]): RingCourse | null {
  const route = spec.route(layout, graph);
  if (!route || route.length < 2) {
    warnings.push(`${spec.id}: no room for the route on this layout`);
    return null;
  }
  const path = chartPath(route);
  const stations = ringStations(spec, route);
  const rings: Ring[] = [];
  const startAt = pointAlong(route, 0);
  // Right of travel in the chart (x east, z south) is (−dz, dx).
  const side = spec.startSide?.(layout) ?? 0;
  const sx = startAt.x - startAt.dz * side;
  const sz = startAt.z + startAt.dx * side;
  const start = groundPlacement(sx, sz, startAt.dx, startAt.dz);
  // The point the line to the next ring is checked from: the start (a little up), then each ring.
  let from: Vec3 | null = chartToLocal(sx, 3, sz, { x: 0, y: 0, z: 0 });
  // A turn since the last ring placed: the line from it to the next is meant to cut the corner.
  let turn = false;
  stations.forEach((st, i) => {
    turn ||= st.afterCorner;
    const p = pointAlong(route, st.s);
    const height = i === 0 ? Math.min(FIRST_HEIGHT, spec.height(i)) : spec.height(i);
    const tries = clearanceTries(height, spec.offset?.(i) ?? 0);
    for (const [h, off] of tries) {
      // Left of travel in the chart (x east, z south) is (dz, −dx).
      const x = p.x + p.dz * off;
      const z = p.z - p.dx * off;
      const center = chartToLocal(x, h, z, { x: 0, y: 0, z: 0 });
      const normal = chartDirection(x, z, p.dx, p.dz);
      if (!hoopClear(query, center, normal, spec.radius) || (!turn && from && !lineClear(query, from, center))) continue;
      rings.push({ index: rings.length, center, normal, radius: spec.radius, along: alongAt(path, st.s), turnBefore: turn });
      from = center;
      turn = false;
      return;
    }
    warnings.push(`${spec.id}: ring ${i} at chart (${p.x.toFixed(0)}, ${p.z.toFixed(0)}) is blocked and was left out`);
  });
  tiltRings(rings);
  return { id: spec.id, kind: 'rings', start, path: path.local, length: path.along[path.along.length - 1], rings };
}

/** Heights and offsets to try for a ring, the asked-for one first, then nearby and centred, and a good deal higher or lower last. */
function clearanceTries(h: number, off: number): [number, number][] {
  const out: [number, number][] = [];
  for (const high of [[0, 2, -2], [4, -4, 7]]) for (const o of off === 0 ? [0] : [off, off * 0.5, 0]) for (const dh of high) if (h + dh >= 6) out.push([h + dh, o]);
  return out;
}

/** Tilt each ring's normal toward the climb or drop between its neighbours, so it faces the way through. */
function tiltRings(rings: Ring[]): void {
  for (let i = 0; i < rings.length; i++) {
    const a = rings[Math.max(0, i - 1)];
    const b = rings[Math.min(rings.length - 1, i + 1)];
    if (a === b) continue;
    const r = rings[i];
    const ha = Math.hypot(a.center.x, a.center.y, a.center.z);
    const hb = Math.hypot(b.center.x, b.center.y, b.center.z);
    const ds = b.along - a.along;
    if (ds < 1) continue;
    const slope = Math.max(-0.3, Math.min(0.3, (hb - ha) / ds));
    const rr = Math.hypot(r.center.x, r.center.y, r.center.z);
    const n = r.normal;
    n.x += (r.center.x / rr) * slope;
    n.y += (r.center.y / rr) * slope;
    n.z += (r.center.z / rr) * slope;
    const l = Math.hypot(n.x, n.y, n.z);
    n.x /= l;
    n.y /= l;
    n.z /= l;
  }
}

const hit = newRayHit();
const dir = { x: 0, y: 0, z: 0 };

/** No geometry within the hoop (plus a metre round it), in the hoop's plane. */
export function hoopClear(query: WorldQuery, center: Vec3, normal: Vec3, radius: number): boolean {
  const { e1, e2 } = basis(normal);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    dir.x = e1.x * Math.cos(a) + e2.x * Math.sin(a);
    dir.y = e1.y * Math.cos(a) + e2.y * Math.sin(a);
    dir.z = e1.z * Math.cos(a) + e2.z * Math.sin(a);
    if (query.raycast(center, dir, radius + 1, hit)) return false;
  }
  return true;
}

/** Nothing solid on the straight line from a to b (the ground included). */
export function lineClear(query: WorldQuery, a: Vec3, b: Vec3): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (d < 1e-6) return true;
  dir.x = (b.x - a.x) / d;
  dir.y = (b.y - a.y) / d;
  dir.z = (b.z - a.z) / d;
  return !query.raycast(a, dir, d, hit);
}

/** Two unit vectors perpendicular to `n` and to each other. */
export function basis(n: Vec3): { e1: Vec3; e2: Vec3 } {
  // Any vector not parallel to n: the planet's axis unless n is close to it.
  const ax = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const e1 = { x: ax.y * n.z - ax.z * n.y, y: ax.z * n.x - ax.x * n.z, z: ax.x * n.y - ax.y * n.x };
  const l1 = Math.hypot(e1.x, e1.y, e1.z);
  e1.x /= l1;
  e1.y /= l1;
  e1.z /= l1;
  const e2 = { x: n.y * e1.z - n.z * e1.y, y: n.z * e1.x - n.x * e1.z, z: n.x * e1.y - n.y * e1.x };
  return { e1, e2 };
}

// ---------------------------------------------------------------------------------------------
// The City Circuit

/** The hero starts this far behind the line (chart m). */
const LAP_RUNUP = 12;

/**
 * Once round the Ring in the direction its points run, from the middle of its first side. Gates
 * stand at the middle of every side; the first and the last are the start line.
 */
function lapCourse(layout: CityLayout): LapCourse {
  const ring = layout.streets.find((s) => s.role === 'ring')!;
  const loop = [...ring.points, ring.points[0]];
  const total = chartLength(loop);
  const twice = [...loop, ...loop.slice(1)];
  // The middles of the sides: the Ring's points are its corners and every 10 m between, so a side's
  // middle is half way between two corners. Corners are where the direction turns.
  const corners: number[] = [];
  let s = 0;
  for (let i = 0; i + 1 < loop.length; i++) {
    const a = loop[(i - 1 + loop.length - 1) % (loop.length - 1)];
    const b = loop[i];
    const c = loop[i + 1];
    const turn = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
    if (turn > 0.2) corners.push(s);
    s += Math.hypot(c[0] - b[0], c[1] - b[1]);
  }
  const mids = corners.map((c, k) => {
    const next = k + 1 < corners.length ? corners[k + 1] : corners[0] + total;
    return ((c + next) / 2) % total;
  });
  const s0 = mids[0];
  const sAt = (k: number) => (mids[k % mids.length] < s0 ? mids[k % mids.length] + total : mids[k % mids.length]);
  const gates: Gate[] = [];
  for (let k = 0; k <= mids.length; k++) {
    const sk = k === mids.length ? s0 + total : sAt(k);
    const p = pointAlong(twice, sk);
    gates.push({ index: k, angle: Math.atan2(p.z, p.x), minRadius: GATE_RADII[0], maxRadius: GATE_RADII[1], marker: chartToLocal(p.x, 0, p.z, { x: 0, y: 0, z: 0 }) });
  }
  const route = subRoute(twice, s0 - LAP_RUNUP, s0 + total + 30);
  const local = toLocal(densify(route, PATH_STEP));
  const along = cumulative(local);
  const start = pointAlong(twice, s0 - LAP_RUNUP);
  const at = pointAlong(twice, s0);
  const half = kerbWidth(layout, 'ring') / 2;
  const side = ringStartSide(layout);
  // Left of travel in the chart is (dz, −dx), right is (−dz, dx).
  return {
    id: LAP_ID,
    kind: 'lap',
    start: groundPlacement(start.x - start.dz * side, start.z + start.dx * side, start.dx, start.dz),
    path: local,
    length: along[along.length - 1],
    gates,
    line: {
      a: chartToLocal(at.x + at.dz * half, 0, at.z - at.dx * half, { x: 0, y: 0, z: 0 }),
      b: chartToLocal(at.x - at.dz * half, 0, at.z + at.dx * half, { x: 0, y: 0, z: 0 }),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The Summit

function summitCourse(layout: CityLayout, query: WorldQuery, warnings: string[]): SummitCourse | null {
  const lot = layout.lots.find((l) => l.landmark === 'needle');
  if (!lot) {
    warnings.push('summit: this layout has no Needle');
    return null;
  }
  const o = lot.outline;
  const cx = o.reduce((s, p) => s + p[0], 0) / o.length;
  const cz = o.reduce((s, p) => s + p[1], 0) / o.length;
  // The street in front of the Needle: the centreline nearest its front door.
  const [ax, az] = o[lot.frontEdge];
  const [bx, bz] = o[(lot.frontEdge + 1) % o.length];
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  let sx = mx;
  let sz = mz;
  let best = Infinity;
  for (const line of layout.streets) {
    for (const [x, z] of line.points) {
      const d = Math.hypot(x - mx, z - mz);
      if (d < best) {
        best = d;
        sx = x;
        sz = z;
      }
    }
  }
  const dl = Math.hypot(cx - sx, cz - sz) || 1;
  const start = groundPlacement(sx, sz, (cx - sx) / dl, (cz - sz) / dl);
  const goal = spireTip(query, cx, cz);
  if (!goal) {
    warnings.push('summit: no spire found on the Needle');
    return null;
  }
  // The path, for bots and the camera: from the start to the foot of the Needle's front, up the
  // outside of that facade to near the spire's foot, then to the tip.
  const ol = Math.hypot(sx - mx, sz - mz) || 1;
  const foot: Point2 = [mx + ((sx - mx) * 6) / ol, mz + ((sz - mz) * 6) / ol];
  const ground = toLocal(densify([[sx, sz], foot], PATH_STEP));
  const tipChart = localToChart(goal.x, goal.y, goal.z, { x: 0, y: 0, z: 0 });
  const climb: Vec3[] = [];
  const top = tipChart.y - 30;
  for (let h = 5; h < top; h += PATH_STEP) climb.push(chartToLocal(foot[0], h, foot[1], { x: 0, y: 0, z: 0 }));
  const across = densify([foot, [tipChart.x, tipChart.z]], PATH_STEP);
  across.forEach(([x, z], i) => climb.push(chartToLocal(x, top + ((tipChart.y - top) * i) / Math.max(1, across.length - 1), z, { x: 0, y: 0, z: 0 })));
  const path = [...ground, ...climb];
  const along = cumulative(path);
  return { id: SUMMIT_ID, kind: 'summit', start, path, length: along[along.length - 1], goal, goalRadius: SUMMIT_RADIUS };
}

/** The tip of the Needle's spire over chart (cx, cz): its anchor feature, or the top found by a ray. */
function spireTip(query: WorldQuery, cx: number, cz: number): Vec3 | null {
  const out = Array.from({ length: 64 }, newAnchorFeature);
  for (const h of [180, 150, 210]) {
    const n = query.anchorFeaturesNear(chartToLocal(cx, h, cz, { x: 0, y: 0, z: 0 }), 60, out);
    for (let i = 0; i < n; i++) if (out[i].kind === 'spire') return { ...out[i].position };
  }
  const top = chartToLocal(cx, 400, cz, { x: 0, y: 0, z: 0 });
  const r = Math.hypot(top.x, top.y, top.z);
  const down = { x: -top.x / r, y: -top.y / r, z: -top.z / r };
  return query.raycast(top, down, 400, hit) ? { ...hit.point } : null;
}

// ---------------------------------------------------------------------------------------------
// Flow trials

/**
 * Flow trials start on the longest radial avenue a little way out from the Ring, facing in, and
 * their path (for bots and the camera) runs in to the Ring and once round it.
 */
function flowCourse(layout: CityLayout, id: string, goal: FlowCourse['goal']): FlowCourse {
  const radial = layout.streets.filter((s) => s.role === 'radial').sort((a, b) => steps(chartLength(b.points)) - steps(chartLength(a.points)))[0];
  const ring = layout.streets.find((s) => s.role === 'ring')!;
  const out = radial.points.map((p) => [p[0], p[1]] as Point2);
  const corner = out[0];
  // The Ring from the radial's corner, once round.
  let k = 0;
  for (let i = 1; i < ring.points.length; i++) {
    if (Math.hypot(ring.points[i][0] - corner[0], ring.points[i][1] - corner[1]) < Math.hypot(ring.points[k][0] - corner[0], ring.points[k][1] - corner[1]) - SAME) k = i;
  }
  const round = [...ring.points.slice(k), ...ring.points.slice(0, k + 1)].map((p) => [p[0], p[1]] as Point2);
  const inward = subRoute(out, 0, 60).reverse();
  const start = pointAlong(inward, 0);
  const route: ChartRoute = [...inward, ...round.slice(1)];
  const local = toLocal(densify(route, PATH_STEP));
  const along = cumulative(local);
  return { id, kind: 'flow', start: groundPlacement(start.x, start.z, start.dx, start.dz), path: local, length: along[along.length - 1], goal };
}
