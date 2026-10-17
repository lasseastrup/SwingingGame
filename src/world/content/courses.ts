/**
 * The challenge courses (DESIGN §11): five ring runs, the Lap and the Summit, plus the starts of the
 * two flow trials. Every course is laid along the street plan of the layout it is given, so it is the
 * same for a seed every time, and it adapts to a seed's own boulevard and Needle.
 *
 * **Ring runs.** A route is a list of corners on street centrelines. Rings go on the straight legs
 * only, `exit` metres after a corner and up to `entry` metres before the next, so every turn happens
 * between two rings: the straight line between consecutive rings on one leg is clear of buildings,
 * and across a corner it is meant to cut the corner building (you swing round it). Each ring is
 * checked against the world: its hoop and the line to the next ring must be clear, or it is nudged
 * up, down or toward the middle of the street until it is; one that cannot be cleared is dropped and
 * reported in `warnings`.
 *
 * **The Lap** starts on the avenue north of the park, at a line across it, and has a hidden gate every
 * eighth of the way round; the finish is the start line again. **The Summit** starts on the street
 * in front of the Needle and ends at its spire's tip.
 */
import type { CityLayout, Point2 } from '../../contracts/city';
import type { Vec3, WorldQuery } from '../../contracts/world';
import { newAnchorFeature, newRayHit } from '../../contracts/world';
import { CIRCUMFERENCE, GROUND_RADIUS, chartToLocal, frameAt, localToChart, newFrame } from '../chart';
import {
  avenueZs,
  chartDirection,
  chartLength,
  cumulative,
  densify,
  districtSpan,
  districtStreets,
  groundPlacement,
  kerbWidth,
  pointAlong,
  streetXs,
  toLocal,
  type ChartRoute,
} from './route';
import type { Course, FlowCourse, Gate, LapCourse, Placement, Ring, RingCourse, SummitCourse } from './types';

/** Path points are at most this far apart (chart metres). */
const PATH_STEP = 5;
/** A bend sharper than this (deg) is a corner: no ring right at it. */
const CORNER_ANGLE = 30;

export interface RingRunSpec {
  id: string;
  /** Corners of the route in chart metres; the start is the first. Null if the layout has no room for it. */
  route(layout: CityLayout): ChartRoute | null;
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
}

/** A wave of heights round `base`, so consecutive rings ask for a little climb or drop. */
function wave(base: number, amp: number, pattern: readonly number[]): (i: number) => number {
  return (i) => base + amp * pattern[i % pattern.length];
}

export const RING_RUNS: readonly RingRunSpec[] = [
  {
    // Down the middle of midtown's central avenue: straight, wide, anchors on both sides.
    id: 'rings-avenue',
    route: (layout) => {
      const md = districtSpan(layout, 'midtown');
      const z = avenueZs(layout)[2];
      return [
        [md.x0 + 67, z],
        [md.x0 + 707, z],
      ];
    },
    spacing: 80,
    first: 80,
    exit: 45,
    entry: 20,
    last: 15,
    radius: 7.5,
    height: wave(14, 2, [-0.5, 1, -1, 1.5, 0, 1, -1, 0.5]),
  },
  {
    // Residential blocks in an S: along the avenue, down a street, along the next avenue, back up
    // and on. Four corner whips round residential towers.
    id: 'rings-corners',
    route: (layout) => {
      const rs = districtSpan(layout, 'residential');
      const xs = districtStreets(layout, 'residential');
      const zs = avenueZs(layout);
      if (xs.length < 7) return null;
      return [
        [rs.x0 + 54, zs[2]],
        [xs[2], zs[2]],
        [xs[2], zs[3]],
        [xs[4], zs[3]],
        [xs[4], zs[2]],
        [xs[6] - 4, zs[2]],
      ];
    },
    spacing: 75,
    first: 70,
    exit: 45,
    entry: 20,
    last: 15,
    radius: 7,
    height: wave(14, 2, [0, 1, -1, 0.5, 1, -0.5]),
  },
  {
    // The boulevard from its northern end to its southern: a planted median and a staircase of
    // gentle bends across the grid. High enough to clear the median's trees.
    id: 'rings-boulevard',
    route: (layout) => {
      const b = layout.streets.find((s) => s.kind === 'boulevard');
      if (!b || b.points.length < 2) return null;
      // Keep the corners of the boulevard's polyline (its sample points), starting a little way in.
      return b.points.map((p) => [p[0], p[1]] as Point2);
    },
    spacing: 85,
    first: 75,
    exit: 40,
    entry: 20,
    last: 25,
    radius: 7,
    height: wave(16, 2, [0, 1, -0.5, 1, 0, -0.5]),
  },
  {
    // The old town's low roofs: along its central avenue, then up one of its narrow lanes to the
    // next avenue and on. Low rings: the anchors here are low too.
    id: 'rings-oldtown',
    route: (layout) => {
      const ot = districtSpan(layout, 'oldtown');
      const xs = districtStreets(layout, 'oldtown');
      const zs = avenueZs(layout);
      if (xs.length < 6) return null;
      return [
        [ot.x0 + 30, zs[2]],
        [xs[3], zs[2]],
        [xs[3], zs[1]],
        [ot.x1 - 40, zs[1]],
      ];
    },
    spacing: 70,
    first: 70,
    exit: 45,
    entry: 20,
    last: 15,
    radius: 6.5,
    height: wave(10, 1, [0, 1, -1, 0.5, 1, 0]),
  },
  {
    // Downtown between the towers, past the Needle: a staircase of avenues and streets with rings
    // weaving from side to side and up and down.
    id: 'rings-slalom',
    route: (layout) => {
      const dt = districtSpan(layout, 'downtown');
      const xs = districtStreets(layout, 'downtown');
      const zs = avenueZs(layout);
      if (xs.length < 6) return null;
      return [
        [dt.x0 + 33, zs[1]],
        [xs[2], zs[1]],
        [xs[2], zs[2]],
        [xs[5], zs[2]],
        [xs[5], zs[3]],
        [dt.x1 - 25, zs[3]],
      ];
    },
    spacing: 70,
    first: 70,
    exit: 45,
    entry: 20,
    last: 15,
    radius: 6.5,
    height: wave(20, 6, [0, 1, -0.5, 1.5, 0.5, -1, 1, 0]),
    offset: (i) => [3.5, -3.5][i % 2],
  },
];

export const LAP_ID = 'lap';
export const SUMMIT_ID = 'summit';
export const FLOW_LEVEL_ID = 'flow-level3';
export const FLOW_PERFECT_ID = 'flow-perfect10';
/** Hidden checkpoints of the Lap: one every eighth of the way round. */
export const LAP_SECTIONS = 8;
/** The finish of the Summit: within this distance of the spire's tip (m). */
export const SUMMIT_RADIUS = 6;

export interface CourseBuild {
  courses: Record<string, Course>;
  warnings: string[];
}

export function buildCourses(layout: CityLayout, query: WorldQuery): CourseBuild {
  const warnings: string[] = [];
  const courses: Record<string, Course> = {};
  for (const spec of RING_RUNS) {
    const c = ringCourse(spec, layout, query, warnings);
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
      if (turn > bestTurn) {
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

/** Where the rings go along the route (chart distances), and which ones follow a corner. */
function ringStations(spec: RingRunSpec, route: ChartRoute): { s: number; afterCorner: boolean }[] {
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
    let gaps = Math.round((b - a) / spec.spacing);
    while (gaps > 0 && (b - a) / gaps < 0.75 * spec.spacing) gaps--;
    const n = gaps + 1;
    for (let k = 0; k < n; k++) out.push({ s: n === 1 ? (a + b) / 2 : a + ((b - a) * k) / (n - 1), afterCorner: k === 0 && w > 0 });
  });
  return out;
}

function ringCourse(spec: RingRunSpec, layout: CityLayout, query: WorldQuery, warnings: string[]): RingCourse | null {
  const route = spec.route(layout);
  if (!route || route.length < 2) {
    warnings.push(`${spec.id}: no room for the route on this layout`);
    return null;
  }
  const path = chartPath(route);
  const stations = ringStations(spec, route);
  const rings: Ring[] = [];
  const startAt = pointAlong(route, 0);
  const start = groundPlacement(startAt.x, startAt.z, startAt.dx, startAt.dz);
  // The point the line to the next ring is checked from: the start (a little up), then each ring.
  let from: Vec3 | null = chartToLocal(startAt.x, 3, startAt.z, { x: 0, y: 0, z: 0 });
  // A turn since the last ring placed: the line from it to the next is meant to cut the corner.
  let turn = false;
  stations.forEach((st, i) => {
    turn ||= st.afterCorner;
    const p = pointAlong(route, st.s);
    const tries = clearanceTries(spec.height(i), spec.offset?.(i) ?? 0);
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

/** Heights and offsets to try for a ring, the asked-for one first, then nearby, then centred. */
function clearanceTries(h: number, off: number): [number, number][] {
  const out: [number, number][] = [];
  for (const o of off === 0 ? [0] : [off, off * 0.5, 0]) for (const dh of [0, 2, -2, 4, -4, 7]) if (h + dh >= 6) out.push([h + dh, o]);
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
// The Lap

/** The avenue the Lap starts on (index into the avenues, north to south) and how far into downtown. */
const LAP_AVENUE = 1;
const LAP_START = 63;
/** The hero starts this far behind the line (chart m). */
const LAP_RUNUP = 12;

function lapCourse(layout: CityLayout): LapCourse {
  const z = avenueZs(layout)[LAP_AVENUE] ?? -150;
  const x0 = districtSpan(layout, 'downtown').x0 + LAP_START;
  const route: ChartRoute = [
    [x0 - LAP_RUNUP, z],
    [x0 - LAP_RUNUP + CIRCUMFERENCE + LAP_RUNUP + 30, z],
  ];
  const points = densify(route, PATH_STEP);
  const local = toLocal(points);
  const along = cumulative(local);
  const gates: Gate[] = [];
  for (let k = 0; k <= LAP_SECTIONS; k++) {
    const x = x0 + (k * CIRCUMFERENCE) / LAP_SECTIONS;
    gates.push({ index: k, longitude: x / GROUND_RADIUS, marker: chartToLocal(x, 0, z, { x: 0, y: 0, z: 0 }) });
  }
  const half = kerbWidth(layout, 'avenue') / 2;
  return {
    id: LAP_ID,
    kind: 'lap',
    start: groundPlacement(x0 - LAP_RUNUP, z, 1, 0),
    path: local,
    length: along[along.length - 1],
    gates,
    line: { a: chartToLocal(x0, 0, z - half, { x: 0, y: 0, z: 0 }), b: chartToLocal(x0, 0, z + half, { x: 0, y: 0, z: 0 }) },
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
  const zs = avenueZs(layout);
  const xs = streetXs(layout);
  const za = zs.reduce((best, z) => (Math.abs(z - mz) < Math.abs(best - mz) ? z : best), zs[0]);
  const xa = xs.reduce((best, x) => (Math.abs(x - mx) < Math.abs(best - mx) ? x : best), xs[0]);
  const [sx, sz] = Math.abs(za - mz) <= Math.abs(xa - mx) ? [mx, za] : [xa, mz];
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

/** Flow trials start on midtown's central avenue, the city's all-rounder, and loop round midtown. */
function flowCourse(layout: CityLayout, id: string, goal: FlowCourse['goal']): FlowCourse {
  const md = districtSpan(layout, 'midtown');
  const zs = avenueZs(layout);
  const x0 = md.x0 + 67;
  const route: ChartRoute = [
    [x0, zs[2]],
    [x0 + 1240, zs[2]],
    [x0 + 1240, zs[3]],
    [x0, zs[3]],
    [x0, zs[2]],
  ];
  const local = toLocal(densify(route, PATH_STEP));
  const along = cumulative(local);
  return { id, kind: 'flow', start: groundPlacement(x0, zs[2], 1, 0), path: local, length: along[along.length - 1], goal };
}

/** The placement of the course's start, as a chart point (for tests and tools). */
export function startChart(p: Placement): { x: number; z: number } {
  const c = localToChart(p.position.x, p.position.y, p.position.z, { x: 0, y: 0, z: 0 });
  return { x: c.x, z: c.z };
}

/** Up at a planet-local point. */
export function upAt(p: Vec3): Vec3 {
  const r = Math.hypot(p.x, p.y, p.z);
  return { x: p.x / r, y: p.y / r, z: p.z / r };
}

/** The chart frame at a point (for views that orient things along the ground). */
export function frameAtLocal(p: Vec3): ReturnType<typeof newFrame> {
  const c = localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
  return frameAt(c.x, c.z, newFrame());
}
