/**
 * Routes through the city: polylines in chart metres along street centrelines, and the helpers that
 * turn them into planet-local points, directions and placements, and the street graph routes are
 * found on (the layout's street lines split at every junction).
 */
import type { CityLayout, DistrictId, Point2, RoadRole, StreetLine } from '../../contracts/city';
import { STAND_HEIGHT } from '../../contracts/game';
import type { Vec3 } from '../../contracts/world';
import { chartToLocal, frameAt, newFrame } from '../chart';
import { SAME } from '../layout/polygon';
import type { Placement } from './types';

/** Corners of a route in chart metres, joined by straight legs. */
export type ChartRoute = Point2[];

/** A chart polyline with no leg longer than `step`, but for a hair (corners kept). */
export function densify(route: ChartRoute, step: number): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i + 1 < route.length; i++) {
    const [x0, z0] = route[i];
    const [x1, z1] = route[i + 1];
    // (The hair: a street of ten steps to the last bit has ten, whatever its last bit is in this engine.)
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step - SAME));
    for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]);
  }
  if (route.length > 0) out.push([route[route.length - 1][0], route[route.length - 1][1]]);
  return out;
}

/** Chart points to planet-local points `height` metres above the ground. */
export function toLocal(points: readonly Point2[], height = 0): Vec3[] {
  return points.map(([x, z]) => chartToLocal(x, height, z, { x: 0, y: 0, z: 0 }));
}

/** Cumulative length (m) at each point of a planet-local polyline. */
export function cumulative(points: readonly Vec3[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    out.push(out[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return out;
}

/** Length of a chart polyline in chart metres. */
export function chartLength(route: readonly Point2[]): number {
  let l = 0;
  for (let i = 1; i < route.length; i++) l += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
  return l;
}

/** The point `s` chart metres along a chart polyline, and the unit direction of the leg it is on (at a corner, the one that ends there). */
export function pointAlong(route: readonly Point2[], s: number): { x: number; z: number; dx: number; dz: number } {
  let rest = Math.max(0, s);
  for (let i = 0; i + 1 < route.length; i++) {
    const [x0, z0] = route[i];
    const [x1, z1] = route[i + 1];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l < 1e-9) continue;
    if (rest <= l + SAME || i + 2 === route.length) {
      const f = Math.min(1, rest / l);
      return { x: x0 + (x1 - x0) * f, z: z0 + (z1 - z0) * f, dx: (x1 - x0) / l, dz: (z1 - z0) / l };
    }
    rest -= l;
  }
  const [x, z] = route[route.length - 1] ?? [0, 0];
  return { x, z, dx: 1, dz: 0 };
}

/** The part of a chart polyline from chart distance a to b along it. */
export function subRoute(route: readonly Point2[], a: number, b: number): Point2[] {
  const out: Point2[] = [];
  const pa = pointAlong(route, a);
  out.push([pa.x, pa.z]);
  let s = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    s += Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]);
    // (A part that begins at a corner has that corner once.)
    if (s > a + SAME && s < b - SAME) out.push([route[i + 1][0], route[i + 1][1]]);
  }
  const pb = pointAlong(route, b);
  out.push([pb.x, pb.z]);
  return out;
}

/** The planet-local unit vector for the chart direction (dx, dz) at chart (x, z). */
export function chartDirection(x: number, z: number, dx: number, dz: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
  const f = frameAt(x, z, frame);
  out.x = f.east.x * dx + f.south.x * dz;
  out.y = f.east.y * dx + f.south.y * dz;
  out.z = f.east.z * dx + f.south.z * dz;
  const l = Math.hypot(out.x, out.y, out.z) || 1;
  out.x /= l;
  out.y /= l;
  out.z /= l;
  return out;
}
const frame = newFrame();

/** Standing on the city ground at chart (x, z), facing the chart direction (dx, dz). */
export function groundPlacement(x: number, z: number, dx: number, dz: number): Placement {
  return { position: chartToLocal(x, STAND_HEIGHT, z, { x: 0, y: 0, z: 0 }), heading: chartDirection(x, z, dx, dz) };
}

/** The width of the road at a street line, kerb to kerb (m); the avenue's when unknown. */
export function kerbWidth(layout: CityLayout, role: RoadRole): number {
  return layout.streets.find((s) => s.role === role)?.width ?? 14.8;
}

// ---------------------------------------------------------------------------------------------
// The street graph

export interface StreetNode {
  x: number;
  z: number;
  /** Edges meeting here. */
  edges: number[];
}

export interface StreetEdge {
  a: number;
  b: number;
  /** Centreline from node a to node b, chart metres. */
  points: Point2[];
  length: number;
  role: RoadRole;
  /** The street's district (neighbourhood streets only). */
  district?: DistrictId;
  line: StreetLine;
}

export interface StreetGraph {
  nodes: StreetNode[];
  edges: StreetEdge[];
}

/** Junctions of street lines closer than this are one node (m). */
const NODE_MERGE = 3;

/**
 * The layout's streets as a graph: every street line split wherever another one ends on it or it
 * ends itself; nodes are the junctions, edges the stretches of road between them.
 */
export function streetGraph(layout: CityLayout): StreetGraph {
  const nodes: StreetNode[] = [];
  const nodeAt = (x: number, z: number): number => {
    for (let i = 0; i < nodes.length; i++) if (Math.hypot(nodes[i].x - x, nodes[i].z - z) < NODE_MERGE) return i;
    nodes.push({ x, z, edges: [] });
    return nodes.length - 1;
  };
  const ends: Point2[] = [];
  for (const s of layout.streets) if (!s.closed) ends.push(s.points[0], s.points[s.points.length - 1]);
  const edges: StreetEdge[] = [];
  for (const line of layout.streets) {
    const pts = line.closed ? [...line.points, line.points[0]] : line.points;
    // Where along the line each junction is: its own ends, and every road end that lies on it.
    const cuts: { s: number; p: Point2 }[] = [];
    let s = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (const e of ends) {
        if (l < 1e-9) continue;
        const t = ((e[0] - a[0]) * (b[0] - a[0]) + (e[1] - a[1]) * (b[1] - a[1])) / (l * l);
        if (t < -1e-6 || t > 1 + 1e-6) continue;
        const px = a[0] + (b[0] - a[0]) * t;
        const pz = a[1] + (b[1] - a[1]) * t;
        if (Math.hypot(px - e[0], pz - e[1]) < 2) cuts.push({ s: s + t * l, p: [px, pz] });
      }
      s += l;
    }
    cuts.sort((p, q) => p.s - q.s);
    // One cut per junction along the line.
    const kept: { s: number; p: Point2 }[] = [];
    for (const c of cuts) if (kept.length === 0 || c.s - kept[kept.length - 1].s > NODE_MERGE) kept.push(c);
    if (line.closed && kept.length > 1 && s - kept[kept.length - 1].s + kept[0].s < NODE_MERGE) kept.pop();
    const pieces: [number, number][] = [];
    if (line.closed) {
      for (let k = 0; k < kept.length; k++) pieces.push([kept[k].s, k + 1 < kept.length ? kept[k + 1].s : kept[0].s + s]);
    } else {
      for (let k = 0; k + 1 < kept.length; k++) pieces.push([kept[k].s, kept[k + 1].s]);
    }
    const looped = line.closed ? [...pts, ...pts.slice(1)] : pts;
    for (const [s0, s1] of pieces) {
      if (s1 - s0 < 1) continue;
      const points = subRoute(looped, s0, s1);
      const a = nodeAt(points[0][0], points[0][1]);
      const b = nodeAt(points[points.length - 1][0], points[points.length - 1][1]);
      if (a === b) continue;
      const index = edges.length;
      edges.push({ a, b, points, length: s1 - s0, role: line.role, district: line.district, line });
      nodes[a].edges.push(index);
      nodes[b].edges.push(index);
    }
  }
  return { nodes, edges };
}

/** The edge's centreline leaving node n. */
export function edgeFrom(graph: StreetGraph, edge: number, n: number): Point2[] {
  const e = graph.edges[edge];
  return e.a === n ? e.points : e.points.slice().reverse();
}

/** The direction an edge leaves node n, as a unit chart vector (from its first 15 m). */
export function leaveDirection(graph: StreetGraph, edge: number, n: number): Point2 {
  const pts = edgeFrom(graph, edge, n);
  const p = pointAlong(pts, Math.min(15, graph.edges[edge].length / 2));
  const [x0, z0] = pts[0];
  const dx = p.x - x0;
  const dz = p.z - z0;
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/**
 * A walk along the streets: leave `start` along `first`, then at each junction take the turn asked
 * for (radians, positive to the left of travel in the chart; 0 straight on) to within `slack`, on
 * an edge `ok` accepts. Returns the route's corners, the nodes it passes and the edges it takes, or null.
 */
export function walkStreets(
  graph: StreetGraph,
  start: number,
  first: number,
  turns: readonly number[],
  ok: (e: StreetEdge) => boolean,
  slack = (35 * Math.PI) / 180,
): { route: Point2[]; nodes: number[]; edges: number[] } | null {
  if (!ok(graph.edges[first])) return null;
  const route: Point2[] = [...edgeFrom(graph, first, start)];
  const nodes = [start];
  const edges = [first];
  let at = graph.edges[first].a === start ? graph.edges[first].b : graph.edges[first].a;
  let edge = first;
  for (const turn of turns) {
    nodes.push(at);
    // The direction we arrive in: the last 15 m of the edge, reversed from leaving the far end.
    const [bx, bz] = leaveDirection(graph, edge, at);
    const inx = -bx;
    const inz = -bz;
    // Left of travel in the chart (x east, z south) is (dz, −dx): turning left is turning toward it.
    const want = Math.atan2(inz, inx) - turn;
    let best = -1;
    let bestErr = slack;
    for (const e of graph.nodes[at].edges) {
      if (e === edge || !ok(graph.edges[e])) continue;
      const [dx, dz] = leaveDirection(graph, e, at);
      let err = Math.abs(Math.atan2(dz, dx) - want) % (2 * Math.PI);
      if (err > Math.PI) err = 2 * Math.PI - err;
      if (err < bestErr - SAME) {
        bestErr = err;
        best = e;
      }
    }
    if (best < 0) return null;
    const pts = edgeFrom(graph, best, at);
    route.push(...pts.slice(1));
    edges.push(best);
    edge = best;
    at = graph.edges[best].a === at ? graph.edges[best].b : graph.edges[best].a;
  }
  nodes.push(at);
  return { route, nodes, edges };
}
