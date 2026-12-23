/**
 * The city layout (workstream B, DESIGN §9.3–§9.4): `generateCityLayout(seed)` is the `CityLayout`
 * the buildings workstream and gameplay build on; `generateCityPlan(seed)` is everything it was made
 * from (the street plan, the road network, the flat road pieces, the blocks), which the road meshes
 * and the street furniture are built from in turn. Pure data, deterministic per seed, no DOM: runs in
 * Node and in a Worker. See README.md in this directory for the whole pipeline.
 */
import type { CityLayout, DistrictArea, DistrictId, LandmarkKind, Lot, Point2, StreetLine } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { defaultCityOutline } from '../planet/config';
import { outlinePoint, type CityOutline } from '../site';
import { buildFlatRoads, type FlatRoads } from '../roads/flat';
import { buildBlocks, halfWidths, type Block, type Park } from './blocks';
import { PavingIndex, clearLot } from './clearance';
import { lotsForBlocks, type LotDraft } from './lots';
import { CORNER_BEND, buildCityNetwork, type CityNetwork } from './network';
import { EDGE_FALLOFF, FALLOFF_RADIUS, FALLOFF_START, LOT_STYLE, QUAY_DISTRICT, ROAD_CLASSES, halfCarriageway } from './params';
import { generateStreetPlan, type PlanRoad, type StreetPlan } from './plan';
import { SAME, area, centroid, contains, pointSegment2, steps, type Polygon } from './polygon';
import type { Junction } from '../../vendor/roads/graph/NetworkGraph';

/** Lots are kept at least this far from any road surface (the contract asks for 1 m). */
export const LOT_CLEARANCE = 1.05;

export interface CityPlan {
  seed: number;
  plan: StreetPlan;
  network: CityNetwork;
  flat: FlatRoads;
  blocks: Block[];
  parks: Park[];
  paving: PavingIndex;
  layout: CityLayout;
  timings: { planMs: number; networkMs: number; roadsMs: number; lotsMs: number; totalMs: number };
}

export function generateCityLayout(seed: number, outline: CityOutline = defaultCityOutline()): CityLayout {
  return generateCityPlan(seed, outline).layout;
}

/** The whole city for a seed, on the default planet's outline (or another outline, for tests). */
export function generateCityPlan(seed: number, outline: CityOutline = defaultCityOutline()): CityPlan {
  const t0 = now();
  const plan = generateStreetPlan(seed, outline);
  const t1 = now();
  const network = buildCityNetwork(plan);
  const t2 = now();
  const flat = buildFlatRoads(network.network);
  const t3 = now();

  const hw = halfWidths(network.profiles);
  const { blocks, parks } = buildBlocks(plan, hw);
  const drafts = lotsForBlocks(blocks, new Rng(mixSeed(seed, 0x10751)));
  const paving = new PavingIndex(flat.pieces);
  // Away from junctions and bends a lot is clear by construction: its block is set back from the
  // back edge of every footway, and a straight road's footway never reaches past its back edge (the
  // road generator only ever trims a footway near a junction, never widens it). Near a junction,
  // where a kerb corner's footway swells into the block, and near a bend of the Edge Road, whose
  // curve cuts its corner, every lot is measured against the paving itself.
  const near = new JunctionReach(flat.graph.junctions);
  for (const r of plan.roads) if (r.role === 'edge') for (const p of r.points.slice(1, -1)) near.add(p[0], p[1], CORNER_BEND + hw.avenue + 6);
  const cleared: LotDraft[] = [];
  for (const d of drafts) {
    if (!near.touches(d.outline)) {
      cleared.push(d);
      continue;
    }
    const ok = clearLot(paving, d.outline, d.frontEdge, LOT_CLEARANCE);
    if (ok) cleared.push({ ...d, outline: ok.outline, frontEdge: ok.frontEdge });
  }
  const lots = finishLots(cleared, seed, blocks);
  const layout: CityLayout = {
    seed,
    districts: districtAreas(plan, blocks),
    lots,
    parks: parks.map((p) => p.polygon.map((q) => [q[0], q[1]] as Point2)),
    streets: streetLines(plan, network),
    outline: outlinePolygon(outline),
  };
  const t4 = now();
  return {
    seed,
    plan,
    network,
    flat,
    blocks,
    parks,
    paving,
    layout,
    timings: { planMs: t1 - t0, networkMs: t2 - t1, roadsMs: t3 - t2, lotsMs: t4 - t3, totalMs: t4 - t0 },
  };
}

/** The district at chart (x, z): the district of the piece of the city it is in, or null outside them. */
export function districtAt(layout: CityLayout, x: number, z: number): DistrictId | null {
  for (const d of layout.districts) for (const p of d.polygons) if (contains(p, x, z)) return d.id;
  return null;
}

/**
 * Where lots must be measured against the paving: each junction's reach, a circle round its centre
 * past every arm's gate and footway, and the Edge Road's bends.
 */
class JunctionReach {
  private readonly cells = new Map<number, { x: number; z: number; r: number }[]>();
  private static readonly CELL = 64;

  constructor(junctions: readonly Junction[]) {
    for (const j of junctions) {
      if (j.arms.length < 3) continue;
      this.add(j.center.x, j.center.z, Math.max(...j.arms.map((a) => a.trim + Math.max(a.outLeft, a.outRight))) + 6);
    }
  }

  /** Another place whose paving lots must be measured against: a circle round (x, z). */
  add(x: number, z: number, r: number): void {
    const c = { x, z, r };
    const k = JunctionReach.CELL;
    for (let cx = Math.floor((x - r) / k); cx <= Math.floor((x + r) / k); cx++) {
      for (let cz = Math.floor((z - r) / k); cz <= Math.floor((z + r) / k); cz++) {
        const key = cx * 4096 + cz;
        const list = this.cells.get(key);
        if (list) list.push(c);
        else this.cells.set(key, [c]);
      }
    }
  }

  /** Whether any of the polygon's corners or edges comes within a junction's reach. */
  touches(poly: Polygon): boolean {
    const k = JunctionReach.CELL;
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i];
      const [bx, bz] = poly[(i + 1) % poly.length];
      for (let cx = Math.floor(Math.min(ax, bx) / k); cx <= Math.floor(Math.max(ax, bx) / k); cx++) {
        for (let cz = Math.floor(Math.min(az, bz) / k); cz <= Math.floor(Math.max(az, bz) / k); cz++) {
          for (const c of this.cells.get(cx * 4096 + cz) ?? []) {
            if (pointSegment2(c.x, c.z, ax, az, bx, bz) < c.r * c.r) return true;
          }
        }
      }
    }
    return false;
  }
}

/**
 * Storeys at a distance from the centre: the district's range, scaled down from `FALLOFF_START`
 * out to `FALLOFF_RADIUS`, so the skyline peaks downtown and is low at the city's edge.
 */
export function storeysFor(district: DistrictId, radius: number): [number, number] {
  const [lo, hi] = LOT_STYLE[district].storeys;
  const t = Math.max(0, Math.min(1, (radius - FALLOFF_START) / (FALLOFF_RADIUS - FALLOFF_START)));
  const f = 1 - EDGE_FALLOFF * t * t * (3 - 2 * t);
  const min = Math.max(1, Math.round(lo * f));
  return [min, Math.max(min, Math.round(hi * f))];
}

function finishLots(drafts: LotDraft[], seed: number, blocks: readonly Block[]): Lot[] {
  const rng = new Rng(mixSeed(seed, 0x1a4d));
  // A stable order: by angle round the centre, then outward. In whole steps, so that lots in line with the centre
  // are in line in every engine, and those right behind it are at one end of the list and not at either.
  const turn = (c: Point2) => {
    const a = steps(Math.atan2(c[1], c[0]));
    return a <= steps(-Math.PI) + 1 ? steps(Math.PI) : a;
  };
  const shaped = drafts.map((d) => {
    const c = centroid(d.outline);
    return { ...d, c, at: turn(c), out: steps(Math.hypot(...c)) };
  });
  shaped.sort((a, b) => a.at - b.at || a.out - b.out);

  const quayLots = new Set<Point2[]>(shaped.filter((d) => blocks[d.block].single).map((d) => d.outline));
  const lots: Lot[] = shaped.map((d, id) => ({
    id,
    district: d.district,
    outline: d.outline,
    frontEdge: d.frontEdge,
    storeys: storeysFor(d.district, Math.hypot(d.c[0], d.c[1])),
    seed: mixSeed(seed, id + 1),
  }));

  // Landmarks. The Needle: the downtown lot nearest the centre that is big and square enough for a
  // tower on a plaza (its recipe draws a square of 34 m or so on a rectangle-like lot); failing that,
  // the biggest downtown lot near the centre.
  const near = (l: Lot) => l.district === 'downtown' && Math.hypot(...centroid(l.outline)) < 120;
  const needle =
    pick(lots, (l) => near(l) && area(l.outline) >= NEEDLE_AREA && aspect(l.outline) <= NEEDLE_ASPECT, (l) => -Math.hypot(...centroid(l.outline))) ??
    pick(lots, near, (l) => area(l.outline));
  if (needle) reserve(needle, 'needle', [44, 46]);

  // Cranes on the quays, water towers on the harbour's and the residential roofs inland.
  const quay = (l: Lot) => quayLots.has(l.outline);
  const quays = lots.filter((l) => l.district === QUAY_DISTRICT && !l.landmark && quay(l));
  const cranes = 2 + rng.int(0, 2);
  for (const l of spread(quays, cranes, rng)) reserve(l, 'crane', [1, 1]);
  const inland = lots.filter((l) => (l.district === 'harbour' || l.district === 'residential') && !l.landmark && !quay(l) && area(l.outline) > 400);
  const towers = 1 + rng.int(0, 2);
  for (const l of spread(inland, towers, rng)) reserve(l, 'waterTower', [1, 1]);
  return lots;
}

function pick(lots: Lot[], ok: (l: Lot) => boolean, score: (l: Lot) => number): Lot | null {
  let best: Lot | null = null;
  let bestScore = -Infinity;
  for (const l of lots) {
    if (!ok(l)) continue;
    const s = score(l);
    if (s > bestScore + SAME) {
      bestScore = s;
      best = l;
    }
  }
  return best;
}

/** `count` lots spread out round the city: one from each of `count` equal runs of the list (in angle order). */
function spread(lots: Lot[], count: number, rng: Rng): Lot[] {
  if (lots.length === 0) return [];
  const n = Math.min(count, lots.length);
  const out: Lot[] = [];
  for (let k = 0; k < n; k++) {
    const a = Math.floor((k * lots.length) / n);
    const b = Math.max(a + 1, Math.floor(((k + 1) * lots.length) / n));
    out.push(lots[a + rng.int(0, b - a - 1)]);
  }
  return out;
}

/** The Needle's lot: at least this big (m²) and no longer than this for its width. */
const NEEDLE_AREA = 1500;
const NEEDLE_ASPECT = 1.4;

/** Length over width of a polygon's box along its longest edge. */
function aspect(p: Polygon): number {
  let ux = 1;
  let uz = 0;
  let longest = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, z0] = p[i];
    const [x1, z1] = p[(i + 1) % p.length];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l > longest + SAME) {
      longest = l;
      ux = (x1 - x0) / l;
      uz = (z1 - z0) / l;
    }
  }
  let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
  for (const [x, z] of p) {
    const s = x * ux + z * uz;
    const t = z * ux - x * uz;
    s0 = Math.min(s0, s);
    s1 = Math.max(s1, s);
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
  }
  const a = s1 - s0;
  const b = t1 - t0;
  return Math.max(a, b) / Math.max(1e-9, Math.min(a, b));
}

function reserve(l: Lot, kind: LandmarkKind, storeys: [number, number]): void {
  l.landmark = kind;
  l.storeys = storeys;
}

/** Each district's pieces of the city (along the roads' centrelines), and the quays for the harbour. */
function districtAreas(plan: StreetPlan, blocks: readonly Block[]): DistrictArea[] {
  const by = new Map<DistrictId, Point2[][]>();
  const add = (id: DistrictId, p: Polygon) => {
    const list = by.get(id);
    if (list) list.push(p);
    else by.set(id, [p]);
  };
  for (const piece of plan.pieces) add(piece.district, piece.polygon);
  for (const b of blocks) if (b.piece < 0) add(b.district, b.polygon);
  return [...by.entries()].map(([id, polygons]) => ({ id, polygons }));
}

/** The outline as a closed polygon, every 2° round the centre. */
function outlinePolygon(outline: CityOutline): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i < 180; i++) out.push(outlinePoint(outline, (2 * Math.PI * i) / 180));
  return out;
}

/** Street centrelines for gameplay, sampled at most 10 m apart (contract `StreetLine`). */
function streetLines(plan: StreetPlan, network: CityNetwork): StreetLine[] {
  const width = (r: PlanRoad) => 2 * halfCarriageway(ROAD_CLASSES[r.cls]);
  const out: StreetLine[] = [];
  const sample = (pts: readonly Point2[], closed: boolean): Point2[] => {
    const res: Point2[] = [];
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10 - SAME));
      for (let j = 0; j < k; j++) res.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
    }
    if (!closed) res.push(pts[pts.length - 1]);
    return res;
  };
  // The loops, whole: the Ring's sides and the Edge Road's stretches in order round the city.
  const loop = (role: 'ring' | 'edge'): Point2[] => {
    const pts: Point2[] = [];
    for (const r of plan.roads.filter((q) => q.role === role)) pts.push(...r.points.slice(0, -1));
    return pts;
  };
  const ring = plan.roads.find((r) => r.role === 'ring')!;
  const edge = plan.roads.find((r) => r.role === 'edge')!;
  out.push({ id: 'ring', kind: 'boulevard', role: 'ring', points: sample(loop('ring'), true), closed: true, width: width(ring) });
  out.push({ id: 'edge', kind: 'avenue', role: 'edge', points: sample(loop('edge'), true), closed: true, width: width(edge) });
  for (const r of plan.roads) {
    if (r.role === 'radial') out.push({ id: r.id, kind: 'avenue', role: 'radial', points: sample(r.points, false), closed: false, width: width(r) });
    if (r.role === 'grid') {
      out.push({ id: r.id, kind: ROAD_CLASSES[r.cls].kind, role: 'street', points: sample(r.points, false), closed: false, width: width(r), district: r.district });
    }
  }
  void network;
  return out;
}

/** The polygon of a lot, for callers that want the helpers here. */
export type { Polygon };

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
