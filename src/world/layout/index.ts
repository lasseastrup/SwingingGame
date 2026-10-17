/**
 * The city layout (workstream B, DESIGN §9.3–§9.4): `generateCityLayout(seed)` is the `CityLayout`
 * the buildings workstream and gameplay build on; `generateCityPlan(seed)` is everything it was made
 * from (the street plan, the road network, the flat road pieces, the blocks), which the road meshes
 * and the street furniture are built from in turn. Pure data, deterministic per seed, no DOM: runs in
 * Node and in a Worker. See README.md in this directory for the whole pipeline.
 */
import type { CityLayout, DistrictId, Lot, LandmarkKind, Point2, StreetLine } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { CIRCUMFERENCE } from '../chart';
import { buildFlatRoads, type FlatRoads } from '../roads/flat';
import { buildBlocks, halfWidths, type Block, type Park } from './blocks';
import { PavingIndex, clearLot } from './clearance';
import { lotsForBlocks, type LotDraft } from './lots';
import { buildCityNetwork, type CityNetwork } from './network';
import {
  AVENUE_Z,
  DISTRICT_LENGTH,
  DISTRICT_ORDER,
  DISTRICT_ORIGIN_X,
  EDGE_FALLOFF,
  FALLOFF_Z,
  LOT_STYLE,
  ROAD_CLASSES,
  halfCarriageway,
  type RoadClassId,
} from './params';
import { generateStreetPlan, type StreetPlan } from './plan';
import { area, centroid, pointSegment2, type Polygon } from './polygon';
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

export function generateCityLayout(seed: number): CityLayout {
  return generateCityPlan(seed).layout;
}

export function generateCityPlan(seed: number): CityPlan {
  const t0 = now();
  const plan = generateStreetPlan(seed);
  const t1 = now();
  const network = buildCityNetwork(plan);
  const t2 = now();
  const flat = buildFlatRoads(network.network);
  const t3 = now();

  const hw = halfWidths(network.profiles);
  const { blocks, parks } = buildBlocks(plan, hw);
  const drafts = lotsForBlocks(blocks, new Rng(mixSeed(seed, 0x10751)));
  const paving = new PavingIndex(flat.pieces);
  // Away from junctions a lot is clear by construction: its block is set back from the back edge of
  // every footway, and a straight road's footway never reaches past its back edge (the road
  // generator only ever trims a footway near a junction, never widens it). Near a junction, where a
  // kerb corner's footway swells into the block, every lot is measured against the paving itself.
  const near = new JunctionReach(flat.graph.junctions);
  const cleared: LotDraft[] = [];
  for (const d of drafts) {
    if (!near.touches(d.outline)) {
      cleared.push(d);
      continue;
    }
    const ok = clearLot(paving, d.outline, d.frontEdge, LOT_CLEARANCE);
    if (ok) cleared.push({ ...d, outline: ok.outline, frontEdge: ok.frontEdge });
  }
  const lots = finishLots(cleared, seed);
  const layout: CityLayout = {
    seed,
    districts: plan.districts.map((d) => ({ ...d })),
    lots,
    parks: parks.map((p) => p.polygon.map((q) => [q[0], q[1]] as Point2)),
    streets: streetLines(plan, network),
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

/**
 * Each junction's reach: a circle round its centre past every arm's gate and footway. Seam-aware:
 * a lot near x = 0 sees the junctions just short of x = CIRCUMFERENCE and the other way round.
 */
class JunctionReach {
  private readonly cells = new Map<number, { x: number; z: number; r: number }[]>();
  private static readonly CELL = 64;

  constructor(junctions: readonly Junction[]) {
    for (const j of junctions) {
      if (j.arms.length < 3) continue;
      const r = Math.max(...j.arms.map((a) => a.trim + Math.max(a.outLeft, a.outRight))) + 6;
      for (const shift of [0, -CIRCUMFERENCE, CIRCUMFERENCE]) {
        const x = j.center.x + shift;
        if (x < -200 || x > CIRCUMFERENCE + 200) continue;
        const c = { x, z: j.center.z, r };
        const k = JunctionReach.CELL;
        for (let cx = Math.floor((x - r) / k); cx <= Math.floor((x + r) / k); cx++) {
          for (let cz = Math.floor((c.z - r) / k); cz <= Math.floor((c.z + r) / k); cz++) {
            const key = cx * 4096 + cz;
            const list = this.cells.get(key);
            if (list) list.push(c);
            else this.cells.set(key, [c]);
          }
        }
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

/** Storeys at a chart z: the district's range, scaled down toward the belt's edges. */
export function storeysFor(district: DistrictId, z: number): [number, number] {
  const [lo, hi] = LOT_STYLE[district].storeys;
  const f = 1 - EDGE_FALLOFF * Math.min(1, (z / FALLOFF_Z) ** 2);
  const min = Math.max(1, Math.round(lo * f));
  return [min, Math.max(min, Math.round(hi * f))];
}

function finishLots(drafts: LotDraft[], seed: number): Lot[] {
  const rng = new Rng(mixSeed(seed, 0x1a4d));
  // One period: every lot starts in [0, CIRCUMFERENCE) and may run past its end.
  const shaped = drafts.map((d) => {
    const minX = Math.min(...d.outline.map((p) => p[0]));
    const shift = Math.floor(minX / CIRCUMFERENCE) * CIRCUMFERENCE;
    const outline = shift === 0 ? d.outline : d.outline.map(([x, z]) => [x - shift, z] as Point2);
    return { ...d, outline };
  });
  // A stable order: west to east, then north to south.
  shaped.sort((a, b) => {
    const ca = centroid(a.outline);
    const cb = centroid(b.outline);
    return ca[0] - cb[0] || ca[1] - cb[1];
  });

  const lots: Lot[] = shaped.map((d, id) => {
    const c = centroid(d.outline);
    return {
      id,
      district: d.district,
      outline: d.outline,
      frontEdge: d.frontEdge,
      storeys: storeysFor(d.district, c[1]),
      seed: mixSeed(seed, id + 1),
    };
  });

  // Landmarks. The Needle: the biggest downtown lot on the equator, in the middle of downtown.
  const downtown = DISTRICT_ORDER.indexOf('downtown');
  const dtMid = DISTRICT_ORIGIN_X + DISTRICT_LENGTH * (downtown + 0.5);
  const needle = pick(lots, (l) => {
    const c = centroid(l.outline);
    return l.district === 'downtown' && Math.abs(c[1]) < 80 && Math.abs(c[0] - dtMid) < DISTRICT_LENGTH * 0.3;
  }, (l) => area(l.outline));
  if (needle) reserve(needle, 'needle', [44, 46]);

  // Cranes on the harbour's waterside (the fringe beyond an outer avenue), water towers inland.
  const fringe = (l: Lot) => Math.abs(centroid(l.outline)[1]) > AVENUE_Z[AVENUE_Z.length - 1];
  const harbourEdge = lots.filter((l) => l.district === 'harbour' && fringe(l) && !l.landmark);
  const cranes = 2 + rng.int(0, 2);
  for (const l of spread(harbourEdge, cranes, rng)) reserve(l, 'crane', [1, 1]);
  const inland = lots.filter((l) => l.district === 'harbour' && !fringe(l) && !l.landmark && area(l.outline) > 400);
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
    if (s > bestScore) {
      bestScore = s;
      best = l;
    }
  }
  return best;
}

/** `count` lots spread out along x: one from each of `count` equal runs of the sorted list. */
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

function reserve(l: Lot, kind: LandmarkKind, storeys: [number, number]): void {
  l.landmark = kind;
  l.storeys = storeys;
}

/** Street centrelines for gameplay, sampled at most 10 m apart (contract `StreetLine`). */
function streetLines(plan: StreetPlan, network: CityNetwork): StreetLine[] {
  const width = (cls: RoadClassId) => 2 * halfCarriageway(ROAD_CLASSES[cls]);
  const out: StreetLine[] = [];
  AVENUE_Z.forEach((z, i) => {
    const points: Point2[] = [];
    const n = Math.ceil(CIRCUMFERENCE / 10);
    for (let k = 0; k < n; k++) points.push([(k * CIRCUMFERENCE) / n, z]);
    out.push({ id: `avenue-${i}`, kind: 'avenue', points, closed: true, width: width('avenue') });
  });
  for (const s of plan.streets) {
    s.spans.forEach(([z0, z1], k) => {
      const points: Point2[] = [];
      const n = Math.ceil((z1 - z0) / 10);
      for (let j = 0; j <= n; j++) points.push([s.x, z0 + ((z1 - z0) * j) / n]);
      out.push({ id: s.spans.length > 1 ? `street-${s.index}-${k}` : `street-${s.index}`, kind: 'street', points, closed: false, width: width(s.cls) });
    });
  }
  for (const record of network.records.values()) {
    if (record.kind !== 'boulevard') continue;
    const spline = network.network.splines.get(record.splineId)!;
    const n = Math.ceil(spline.length / 8);
    const points: Point2[] = [];
    for (let k = 0; k <= n; k++) {
      const p = spline.pointAt(k / n);
      points.push([p.x, p.z]);
    }
    out.push({ id: 'boulevard', kind: 'boulevard', points, closed: false, width: width('boulevard') });
  }
  return out;
}

/** The polygon of a lot, for callers that want the helpers here. */
export type { Polygon };

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
