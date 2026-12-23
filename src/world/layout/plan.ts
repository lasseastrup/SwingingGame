/**
 * The street plan: where every road runs, in chart metres, before any geometry is made
 * (DESIGN §9.3, §9.4). Pure data and deterministic per seed and outline.
 *
 * - **The Ring**, an octagon round downtown, its corners `RING_RADIUS` from the centre. Downtown's
 *   grid is square to it: its streets meet the Ring square on four sides and at 45° on the others.
 *   Each side is a road of its own (`ring-k`, from corner k to corner k + 1).
 * - **Radials** from each corner of the Ring out to the Edge Road.
 * - **The Edge Road**, round the city just inside its outline, far enough in at the shore to leave
 *   room for the quays: a road from each radial's end to the next (`edge-k`).
 *
 * The Ring and the Edge Road are loops, but no road is: every road starts and ends at a junction,
 * where a radial meets the loop.
 * - **Neighbourhoods**: the cells between two radials, the Ring and the Edge Road. Each is cut into
 *   blocks by streets on a grid of its own, turned to suit it: the widest piece is cut first, across
 *   its longer side, along the grid line nearest its middle that meets both roads it ends on at a
 *   good angle and clear of other junctions, and so on until every piece is about a block. Streets
 *   of one grid on either side of a street line up into crossings; a street end that lands near a
 *   tee of the neighbouring grid joins it in a crossing too.
 *
 * Every street ends on another road in a tee or crosses it: no dead ends. Every piece stays convex,
 * because every cut is straight across a convex piece.
 */
import type { DistrictId, Point2 } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { sampleAt, type CityOutline } from '../site';
import {
  BAND_MIN_DEPTH,
  BAND_RADIUS,
  CORNER_KEEP,
  EDGE_INSET_INLAND,
  EDGE_INSET_SHORE,
  EDGE_STEP,
  GRID_TURN_DEG,
  MIN_CROSSING_DEG,
  MIN_JUNCTION_GAP,
  MIN_STREET,
  RADIALS,
  RADIAL_JITTER_DEG,
  RING_JITTER,
  RING_RADIUS,
  STREET_SPACING,
  type RoadClassId,
} from './params';
import { SAME, area, steps, type Polygon } from './polygon';

export type RoadRole = 'ring' | 'radial' | 'edge' | 'grid';

/** One road of the plan: a polyline from a junction to a junction. */
export interface PlanRoad {
  id: string;
  role: RoadRole;
  cls: RoadClassId;
  points: Point2[];
  /** For a grid street: the cell it lies in, and the district it runs through. */
  cell?: number;
  district?: DistrictId;
}

/** A cell between arterials: downtown inside the Ring, or a neighbourhood between two radials. */
export interface PlanCell {
  index: number;
  /** Its outline along the arterials' centrelines, with a positive shoelace area. */
  polygon: Polygon;
  /** The district of its inner and outer parts (the same when it is not split). */
  inner: DistrictId;
  outer: DistrictId;
  /** Distance from the centre past which the outer district starts (Infinity: not split). */
  band: number;
  /** Direction of its grid's first family of streets (radians from +x toward +z). */
  angle: number;
  /** The share of its Edge Road that runs along the shore (0 for downtown). */
  shore: number;
}

/** A piece of the city between roads, as the plan leaves it: a block or the park, before insets. */
export interface PlanPiece {
  /** Outline along the roads' centrelines, positive shoelace area. */
  polygon: Polygon;
  /** The road along each edge (edge i runs from polygon[i] to polygon[i + 1]). */
  roads: string[];
  cell: number;
  district: DistrictId;
}

export interface StreetPlan {
  seed: number;
  outline: CityOutline;
  roads: PlanRoad[];
  /** Downtown first, then the neighbourhoods counter-clockwise from the first radial. */
  cells: PlanCell[];
  /** Every piece between roads (blocks and the park), each convex. */
  pieces: PlanPiece[];
  /** The Ring's corners, counter-clockwise. */
  ring: Point2[];
  /** The Edge Road's corners, counter-clockwise, and how much of the shore each is on. */
  edge: Point2[];
  edgeShore: number[];
  /** The park's piece (an index into `pieces`), if the city has one. */
  park: number | null;
}

const DEG = Math.PI / 180;
/** A street end this close to another street's tee on the same road joins it in a crossing. */
const SNAP = MIN_JUNCTION_GAP - 2;
/** Pieces are cut until both their extents are under this many grid spacings. */
const BLOCK_SPAN = 1.45;

export function generateStreetPlan(seed: number, outline: CityOutline): StreetPlan {
  const rng = new Rng(mixSeed(seed, 0x57ee7));
  const theta0 = rng.next() * (Math.PI / 2);

  // The Ring: corners at 22.5° + k·45° from downtown's grid axis, so its sides face the grid.
  const ring: Point2[] = [];
  for (let k = 0; k < RADIALS; k++) {
    const a = theta0 + Math.PI / RADIALS + (2 * Math.PI * k) / RADIALS;
    const r = RING_RADIUS + (rng.next() * 2 - 1) * RING_JITTER;
    ring.push([r * Math.cos(a), r * Math.sin(a)]);
  }

  // The Edge Road: the outline moved in, in runs of about EDGE_STEP.
  const { points: edge, shore: edgeShore } = edgeRoad(outline);

  // Radials: from each Ring corner, about along the line from the centre, to the Edge Road.
  const radialEnds: { point: Point2; seg: number }[] = [];
  for (let k = 0; k < RADIALS; k++) {
    const [vx, vz] = ring[k];
    const a = Math.atan2(vz, vx) + (rng.next() * 2 - 1) * RADIAL_JITTER_DEG * DEG;
    const hit = rayPolyline(vx, vz, Math.cos(a), Math.sin(a), edge);
    if (!hit) throw new Error(`street plan: radial ${k} misses the Edge Road`);
    radialEnds.push(hit);
  }

  const roads: PlanRoad[] = [];
  for (let k = 0; k < RADIALS; k++) {
    roads.push({ id: `ring-${k}`, role: 'ring', cls: 'boulevard', points: [ring[k], ring[(k + 1) % RADIALS]] });
  }
  for (let k = 0; k < RADIALS; k++) {
    roads.push({ id: `radial-${k}`, role: 'radial', cls: 'avenue', points: [ring[k], radialEnds[k].point] });
  }

  // Cells: downtown, then the neighbourhood between radial k and radial k + 1, whose Edge Road is
  // edge-k.
  const cells: PlanCell[] = [];
  const cellRoads: string[][] = [];
  cells.push({ index: 0, polygon: ring.slice(), inner: 'downtown', outer: 'downtown', band: Infinity, angle: theta0, shore: 0 });
  cellRoads.push(ring.map((_, k) => `ring-${k}`));
  for (let k = 0; k < RADIALS; k++) {
    const k1 = (k + 1) % RADIALS;
    const a = radialEnds[k];
    const b = radialEnds[k1];
    // Ring corner k → radial k's end → the Edge Road's corners between → radial k + 1's end → Ring
    // corner k + 1: counter-clockwise, as the radials go round counter-clockwise.
    const poly: Polygon = [ring[k], a.point];
    const ids: string[] = [`radial-${k}`];
    const edgeRoadPoints: Point2[] = [a.point];
    let shoreSum = 0;
    let shoreN = 0;
    for (let i = (a.seg + 1) % edge.length; i !== (b.seg + 1) % edge.length; i = (i + 1) % edge.length) {
      poly.push(edge[i]);
      edgeRoadPoints.push(edge[i]);
      ids.push(`edge-${k}`);
      shoreSum += edgeShore[i];
      shoreN++;
    }
    poly.push(b.point, ring[k1]);
    edgeRoadPoints.push(b.point);
    ids.push(`edge-${k}`, `radial-${k1}`, `ring-${k}`);
    // A radial that ends right on a corner of the Edge Road would leave a run of no length.
    const points = edgeRoadPoints.filter((p, i) => i === 0 || Math.hypot(p[0] - edgeRoadPoints[i - 1][0], p[1] - edgeRoadPoints[i - 1][1]) > 0.5);
    roads.push({ id: `edge-${k}`, role: 'edge', cls: 'avenue', points });
    const mid = Math.atan2(ring[k][1] + ring[k1][1], ring[k][0] + ring[k1][0]);
    cells.push({
      index: k + 1,
      polygon: poly,
      inner: 'midtown',
      outer: 'residential',
      band: Infinity,
      // The first family of streets square to the cell's middle line, turned a little either way.
      angle: mid + Math.PI / 2 + (rng.next() * 2 - 1) * GRID_TURN_DEG * DEG,
      shore: shoreN > 0 ? shoreSum / shoreN : sampleAt(outline.shore, mid),
    });
    cellRoads.push(ids);
  }
  assignDistricts(cells, rng);

  // Streets: cut every cell into blocks.
  const junctions = new JunctionLog();
  for (const r of roads) junctions.addRoad(r);
  const pieces: PlanPiece[] = [];
  let park: number | null = null;
  let next = 0;
  for (const cell of cells) {
    const cutter = new Cutter(cell, junctions, rng, (a, b, district) => {
      const id = `grid-${cell.index}-${next++}`;
      const cls: RoadClassId = district === 'oldtown' ? 'lane' : 'street';
      roads.push({ id, role: 'grid', cls, points: [a, b], cell: cell.index, district });
      return id;
    });
    const start: PlanPiece = { polygon: cell.polygon.slice(), roads: cellRoads[cell.index], cell: cell.index, district: cell.inner };
    let queue: PlanPiece[] = [start];
    if (cell.band !== Infinity) {
      // The district boundary is the first cut: a street across the cell near the band.
      const split = cutter.bandCut(start);
      if (split) {
        const [inner, outer] = split;
        outer.district = cell.outer;
        if (cell.inner === 'park') {
          park = pieces.length;
          pieces.push(inner);
          queue = [outer];
        } else queue = [inner, outer];
      }
    } else if (cell.inner === 'park') {
      park = pieces.length;
      pieces.push(start);
      queue = [];
    }
    pieces.push(...cutter.cutAll(queue));
  }

  return { seed, outline, roads, cells, pieces, ring, edge, edgeShore, park };
}

// ---------------------------------------------------------------------------------------------
// Districts

/**
 * Which districts the neighbourhoods are (DESIGN §9.4): the old town between the Ring and the
 * harbour, where the shore is nearest; the harbour along the shore beyond it; the park in an inland
 * neighbourhood, never next to the old town; midtown in the other inner parts, residential outside.
 */
function assignDistricts(cells: PlanCell[], rng: Rng): void {
  const hoods = cells.slice(1);
  const n = hoods.length;
  // The old town: the two neighbouring neighbourhoods most on the shore.
  let old = 0;
  const pair = (i: number) => hoods[i].shore + hoods[(i + 1) % n].shore;
  for (let i = 1; i < n; i++) if (pair(i) > pair(old) + SAME) old = i;
  const isOld = (i: number) => i === old || i === (old + 1) % n;
  // The park: the most inland neighbourhood at least two away from the old town.
  let park = -1;
  for (let i = 0; i < n; i++) {
    const d = Math.min((i - old + n) % n, (old - i + n) % n, (i - old - 1 + 2 * n) % n, (old + 1 - i + n) % n);
    if (d < 2) continue;
    if (park < 0 || hoods[i].shore < hoods[park].shore - 1e-9 || (Math.abs(hoods[i].shore - hoods[park].shore) < 1e-9 && rng.next() < 0.5)) park = i;
  }
  for (let i = 0; i < n; i++) {
    const c = hoods[i];
    const split = farthest(c.polygon) - BAND_RADIUS >= BAND_MIN_DEPTH;
    c.band = split ? BAND_RADIUS : Infinity;
    const shoreSide = c.shore > 0.35;
    if (isOld(i)) {
      c.inner = 'oldtown';
      c.outer = shoreSide ? 'harbour' : 'oldtown';
    } else if (i === park) {
      c.inner = 'park';
      c.outer = 'residential';
    } else {
      c.inner = 'midtown';
      c.outer = shoreSide ? 'harbour' : 'residential';
    }
    if (!split) c.outer = c.inner;
  }
}

function farthest(p: Polygon): number {
  let m = 0;
  for (const [x, z] of p) m = Math.max(m, Math.hypot(x, z));
  return m;
}

// ---------------------------------------------------------------------------------------------
// The Edge Road

function edgeRoad(outline: CityOutline): { points: Point2[]; shore: number[] } {
  // Sample finely, then keep corners about EDGE_STEP apart along the way.
  const fine: { p: Point2; shore: number }[] = [];
  const N = 720;
  for (let i = 0; i < N; i++) {
    const a = (2 * Math.PI * i) / N;
    const shore = sampleAt(outline.shore, a);
    const r = sampleAt(outline.radius, a) - (EDGE_INSET_INLAND + (EDGE_INSET_SHORE - EDGE_INSET_INLAND) * shore);
    fine.push({ p: [r * Math.cos(a), r * Math.sin(a)], shore });
  }
  const points: Point2[] = [];
  const shore: number[] = [];
  let walked = EDGE_STEP;
  for (let i = 0; i < N; i++) {
    const cur = fine[i];
    if (i > 0) {
      const prev = fine[i - 1].p;
      walked += Math.hypot(cur.p[0] - prev[0], cur.p[1] - prev[1]);
    }
    if (walked >= EDGE_STEP) {
      points.push(cur.p);
      shore.push(cur.shore);
      walked = 0;
    }
  }
  // The last run closes the loop: drop a corner that would leave it short.
  const [lx, lz] = points[points.length - 1];
  if (Math.hypot(points[0][0] - lx, points[0][1] - lz) < EDGE_STEP * 0.5) {
    points.pop();
    shore.pop();
  }
  return { points, shore };
}

// ---------------------------------------------------------------------------------------------
// Junctions

/**
 * Where along each road others meet it, to keep junctions apart. Corners of arterials are fixed;
 * a street's tee can take one street from the other side, which makes it a crossing.
 */
class JunctionLog {
  private readonly points = new Map<string, { p: Point2; tee: boolean }[]>();

  addRoad(r: PlanRoad): void {
    // Every road starts and ends at a junction: a Ring corner holds a radial, a radial's end is on
    // the Edge Road.
    if (r.role !== 'grid') {
      this.add(r.id, r.points[0], false);
      this.add(r.id, r.points[r.points.length - 1], false);
    }
  }

  add(roadId: string, p: Point2, tee = true): void {
    const list = this.points.get(roadId);
    if (list) list.push({ p, tee });
    else this.points.set(roadId, [{ p, tee }]);
  }

  /**
   * Where a street meeting the road near p may meet it: p itself when it is clear of the others,
   * an existing tee within `SNAP` (the two streets then cross there), or null.
   */
  find(roadId: string, p: Point2): { p: Point2; snap: boolean } | null {
    let near: { p: Point2; tee: boolean } | null = null;
    for (const q of this.points.get(roadId) ?? []) {
      const d = Math.hypot(q.p[0] - p[0], q.p[1] - p[1]);
      if (d >= MIN_JUNCTION_GAP) continue;
      if (!q.tee || d > SNAP || near) return null;
      near = q;
    }
    return near ? { p: near.p, snap: true } : { p, snap: false };
  }

  /** Keep a street end found by `find`: a new tee, or the crossing it made of an old one. */
  commit(roadId: string, p: Point2, snap: boolean): void {
    if (!snap) {
      this.add(roadId, p);
      return;
    }
    for (const q of this.points.get(roadId) ?? []) if (q.p === p) q.tee = false;
  }
}

// ---------------------------------------------------------------------------------------------
// Cutting cells into blocks

/** One cell's grid and the cuts made along it. */
class Cutter {
  private readonly ax: number;
  private readonly az: number;
  private readonly bx: number;
  private readonly bz: number;
  /** Grid phases (fractions of a spacing) of the two families of lines. */
  private readonly offA: number;
  private readonly offB: number;

  constructor(
    private readonly cell: PlanCell,
    private readonly junctions: JunctionLog,
    rng: Rng,
    private readonly addStreet: (a: Point2, b: Point2, district: DistrictId) => string,
  ) {
    this.ax = Math.cos(cell.angle);
    this.az = Math.sin(cell.angle);
    this.bx = -this.az;
    this.bz = this.ax;
    // Downtown's grid is centred on the city's centre, which keeps its lines clear of the Ring's
    // corners; a neighbourhood's grid has a phase of its own.
    const centred = cell.inner === 'downtown';
    this.offA = centred ? 0 : rng.next();
    this.offB = centred ? 0 : rng.next();
  }

  /** Cut pieces until each is about a block; returns the blocks. */
  cutAll(queue: PlanPiece[]): PlanPiece[] {
    const done: PlanPiece[] = [];
    while (queue.length > 0) {
      // The biggest piece first, so the long streets are laid before the short ones.
      queue.sort((p, q) => steps(area(q.polygon)) - steps(area(p.polygon)));
      const piece = queue.shift()!;
      const halves = this.cut(piece);
      if (halves) queue.push(...halves);
      else done.push(piece);
    }
    return done;
  }

  /** The district boundary: a street of the first family across the cell nearest the band. */
  bandCut(piece: PlanPiece): [PlanPiece, PlanPiece] | null {
    // Where the cell's middle line reaches the band, in the first family's coordinate.
    const [rx, rz] = piece.polygon[0];
    const [sx, sz] = piece.polygon[piece.polygon.length - 1];
    const mx = (rx + sx) / 2;
    const mz = (rz + sz) / 2;
    const m = Math.hypot(mx, mz);
    const target = ((mx * this.bx + mz * this.bz) / m) * this.cell.band;
    const spacing = STREET_SPACING[this.cell.inner === 'park' ? this.cell.outer : this.cell.inner];
    // On the grid within about a block of the band, else off it close to the band.
    const lines = this.gridLines(true, spacing, target - 0.75 * spacing, target + 0.75 * spacing).sort((p, q) => steps(Math.abs(p - target)) - steps(Math.abs(q - target)));
    for (let k = 0; k <= 3; k++) lines.push(...(k === 0 ? [target] : [target - (k * spacing) / 4, target + (k * spacing) / 4]));
    for (const c of lines) {
      const halves = this.tryCut(piece, true, c);
      if (!halves) continue;
      // Inner first: the half holding the Ring corner.
      return pointIn(halves[0].polygon, [rx, rz]) ? halves : [halves[1], halves[0]];
    }
    return null;
  }

  /** One cut across the piece's longer extent, or null when it is a block already or nothing fits. */
  private cut(piece: PlanPiece): [PlanPiece, PlanPiece] | null {
    const spacing = STREET_SPACING[piece.district];
    const [a0, a1] = extent(piece.polygon, this.ax, this.az);
    const [b0, b1] = extent(piece.polygon, this.bx, this.bz);
    const spanA = (a1 - a0) / spacing;
    const spanB = (b1 - b0) / spacing;
    if (spanA <= BLOCK_SPAN && spanB <= BLOCK_SPAN) return null;
    // Across the longer extent first: a first-family street (along a) cuts the b extent.
    const order: boolean[] = spanB >= spanA - SAME ? [true, false] : [false, true];
    for (const first of order) {
      const [lo, hi] = first ? [b0, b1] : [a0, a1];
      if ((hi - lo) / spacing <= BLOCK_SPAN) continue;
      const mid = (lo + hi) / 2;
      const margin = spacing * 0.42;
      const lines = this.gridLines(first, spacing, lo + margin, hi - margin).sort((p, q) => steps(Math.abs(p - mid)) - steps(Math.abs(q - mid)));
      // Off the grid, as a last resort: lines a quarter spacing apart round the middle.
      for (let k = 0; k <= 4; k++) {
        for (const c of k === 0 ? [mid] : [mid - (k * spacing) / 4, mid + (k * spacing) / 4]) {
          if (c > lo + margin && c < hi - margin) lines.push(c);
        }
      }
      for (const c of lines) {
        const halves = this.tryCut(piece, first, c);
        if (halves) return halves;
      }
    }
    return null;
  }

  /** Grid lines of a family between lo and hi. */
  private gridLines(first: boolean, spacing: number, lo: number, hi: number): number[] {
    const off = (first ? this.offA : this.offB) * spacing;
    const out: number[] = [];
    for (let k = Math.ceil((lo - off) / spacing); off + k * spacing <= hi; k++) out.push(off + k * spacing);
    return out;
  }

  /**
   * Cut the piece along a grid line (first family: b·p = c; second: a·p = c) if the street there
   * meets both roads it ends on well: at a good angle, clear of corners and of other junctions (or
   * joining a tee across the road).
   */
  private tryCut(piece: PlanPiece, first: boolean, c: number): [PlanPiece, PlanPiece] | null {
    const [nx, nz] = first ? [this.bx, this.bz] : [this.ax, this.az];
    const poly = piece.polygon;
    // The line's two crossings of the (convex) piece's edges.
    const hits: { p: Point2; edge: number }[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const dp = p[0] * nx + p[1] * nz - c;
      const dq = q[0] * nx + q[1] * nz - c;
      if ((dp < 0) === (dq < 0)) continue;
      const t = dp / (dp - dq);
      hits.push({ p: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], edge: i });
    }
    if (hits.length !== 2) return null;
    const ends: { p: Point2; snap: boolean; road: string }[] = [];
    for (const h of hits) {
      const road = piece.roads[h.edge];
      if (!awayFromCorners(h.p, poly)) return null;
      const placed = this.junctions.find(road, h.p);
      if (!placed) return null;
      ends.push({ p: placed.p, snap: placed.snap, road });
    }
    const [e0, e1] = ends;
    const dx = e1.p[0] - e0.p[0];
    const dz = e1.p[1] - e0.p[1];
    const len = Math.hypot(dx, dz);
    if (len < MIN_STREET) return null;
    // The angle at each end, against the edge it ends on (after any snap).
    for (const h of hits) {
      const p = poly[h.edge];
      const q = poly[(h.edge + 1) % poly.length];
      const ex = q[0] - p[0];
      const ez = q[1] - p[1];
      const sin = Math.abs(dx * ez - dz * ex) / (len * Math.hypot(ex, ez));
      if (sin < Math.sin(MIN_CROSSING_DEG * DEG)) return null;
    }
    // Split along the street as it is (a snapped end may have turned it a little).
    const halves = splitPiece(piece, e0.p, e1.p, hits[0].edge, hits[1].edge);
    if (!halves) return null;
    for (const e of ends) this.junctions.commit(e.road, e.p, e.snap);
    const id = this.addStreet(e0.p, e1.p, piece.district);
    for (const h of halves) for (let i = 0; i < h.roads.length; i++) if (h.roads[i] === '') h.roads[i] = id;
    return halves;
  }
}

function extent(poly: Polygon, dx: number, dz: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [x, z] of poly) {
    const v = x * dx + z * dz;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return [lo, hi];
}

/**
 * Split a convex piece by the segment from a (on edge ea) to b (on edge eb). The new edge in each
 * half gets the road id '' for the caller to fill in.
 */
function splitPiece(piece: PlanPiece, a: Point2, b: Point2, ea: number, eb: number): [PlanPiece, PlanPiece] | null {
  const poly = piece.polygon;
  const n = poly.length;
  // Walk from a along the outline to b, then back along the cut.
  const walk = (from: Point2, fromEdge: number, to: Point2, toEdge: number): { polygon: Polygon; roads: string[] } => {
    const polygon: Polygon = [from];
    const roads: string[] = [piece.roads[fromEdge]];
    for (let i = (fromEdge + 1) % n; ; i = (i + 1) % n) {
      polygon.push(poly[i]);
      if (i === toEdge) break;
      roads.push(piece.roads[i]);
    }
    roads.push(piece.roads[toEdge]);
    polygon.push(to);
    roads.push('');
    return { polygon, roads };
  };
  const h1 = walk(a, ea, b, eb);
  const h2 = walk(b, eb, a, ea);
  const out: [PlanPiece, PlanPiece] = [
    { ...piece, ...clean(h1) },
    { ...piece, ...clean(h2) },
  ];
  if (out.some((h) => h.polygon.length < 3 || area(h.polygon) < 50)) return null;
  return out;
}

/** Drop repeated points (a cut that lands on a corner), keeping each edge's road. */
function clean(h: { polygon: Polygon; roads: string[] }): { polygon: Polygon; roads: string[] } {
  const polygon: Polygon = [];
  const roads: string[] = [];
  const n = h.polygon.length;
  for (let i = 0; i < n; i++) {
    const p = h.polygon[i];
    const q = h.polygon[(i + 1) % n];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6) continue;
    polygon.push(p);
    roads.push(h.roads[i]);
  }
  return { polygon, roads };
}

/** Whether a point keeps CORNER_KEEP from every corner of the polygon where the outline turns. */
function awayFromCorners(p: Point2, poly: Polygon): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const prev = poly[(i + n - 1) % n];
    const c = poly[i];
    const next = poly[(i + 1) % n];
    // Corners of the Edge Road that barely turn are not junctions; only real corners count.
    const ux = c[0] - prev[0], uz = c[1] - prev[1];
    const vx = next[0] - c[0], vz = next[1] - c[1];
    const turn = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
    if (turn < 25 * DEG) continue;
    if (Math.hypot(p[0] - c[0], p[1] - c[1]) < CORNER_KEEP) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Geometry

/** Where the ray o + t·d (t > 0) first meets a closed polyline, and which segment it meets. */
function rayPolyline(ox: number, oz: number, dx: number, dz: number, pts: readonly Point2[]): { point: Point2; seg: number } | null {
  let best: { point: Point2; seg: number } | null = null;
  let bestT = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = a[0] - ox;
    const wz = a[1] - oz;
    const t = (wx * ez - wz * ex) / den;
    const s = (wx * dz - wz * dx) / den;
    if (t <= 1e-9 || s < 0 || s > 1) continue;
    if (t < bestT) {
      bestT = t;
      best = { point: [ox + t * dx, oz + t * dz], seg: i };
    }
  }
  return best;
}

/** Whether a point is inside a polygon (or on its edge). */
function pointIn(poly: Polygon, p: Point2): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (Math.hypot(xi - p[0], zi - p[1]) < 1e-6) return true;
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
