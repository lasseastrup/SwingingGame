/**
 * Lot → building (DESIGN §9.4, §9.5, §15.3). A lot's outline (chart metres) becomes a footprint in the building's
 * own metres: x east and z south on the tangent plane at the lot's area centroid (`chartToTangent`), y up. That
 * frame is exactly what `placementMatrix(cx, cz)` puts on the planet, so a building is generated flat and placed
 * whole. The footprint is inset from the lot by everything that stands outside it: Storey builds its walls
 * 0.3 m outside the footprint line, and details (fire escapes 1.1 m, awnings 1.0 m, AC units 0.47 m) and eaves
 * stand out from the wall face. Everything is deterministic from `lot.seed`.
 */
import type { Lot } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { chartToTangent } from '../chart';
import {
  T_EXT,
  blankFloor,
  cm,
  insetPoly,
  outlineIssue,
  pushEdge,
  simplePoly,
  type Detail,
  type StoreyBuilding,
  type XZ,
} from '../../vendor/storey/storey.js';
import { lookFor, needleRecipe, recipeFor, waterTowerRecipe, type BuiltDistrict, type Recipe } from './districts';
import { DEFAULT_LOOK, type FacadeLook } from './facade';
import { area2, areaCentroid, asQuad, bilerp, dropShortEdges, offsetPolygon, rotate } from './polygon';

/** A lot's outline in its building's own metres, and the chart point that frame sits on. */
export interface LotFrame {
  /** Chart position of the placement origin: the lot's area centroid. */
  cx: number;
  cz: number;
  /** The lot outline in the building's metres (x east, z south), in the lot's own order and winding. */
  outline: XZ[];
}

export function lotFrame(lot: Lot): LotFrame {
  const [cx, cz] = areaCentroid(lot.outline);
  const outline = lot.outline.map(([x, z]) => {
    const [u, v] = chartToTangent(x, z, cx, cz);
    return { x: u, z: v };
  });
  return { cx, cz, outline };
}

/** A crane (harbour landmark): its own lattice geometry, no Storey building. */
export interface CraneSpec {
  kind: 'crane';
  /** Mast foot, in the building's metres. */
  x: number;
  z: number;
  /** Height of the slewing ring above the ground, and the jib's length, counter-jib's length. */
  height: number;
  jib: number;
  counterJib: number;
  /** Heading of the jib (radians, from +x toward +z). */
  heading: number;
}

/** A water tower on legs, standing on the roof of its building. */
export interface WaterTowerSpec {
  kind: 'waterTower';
  x: number;
  z: number;
  /** The roof the legs stand on (m above the building's ground). */
  base: number;
  legs: number;
  radius: number;
  tank: number;
  cone: number;
}

/** The Needle's spire, from its roof to its tip. */
export interface SpireSpec {
  kind: 'spire';
  x: number;
  z: number;
  base: number;
  top: number;
  /** Half-width of the spire's foot. */
  radius: number;
}

export type LandmarkSpec = CraneSpec | WaterTowerSpec | SpireSpec;

/** Everything about a lot's building except where it is drawn. */
export interface LotPlan {
  lot: Lot;
  frame: LotFrame;
  building: StoreyBuilding | null;
  landmark: LandmarkSpec | null;
  /** What its walls, windows and roof are made of (facade.ts). */
  look: FacadeLook;
}

export interface BuildingForLotOptions {
  /** Extra clearance between the lot's edge and the outermost part of the building (m). Default 0. */
  margin?: number;
}

/** The Storey building for a lot, or null for a lot that holds only landmark geometry (a crane). */
export function buildingForLot(lot: Lot, opts: BuildingForLotOptions = {}): StoreyBuilding | null {
  return planLot(lot, opts).building;
}

/** The lot's building and its landmark, if it has one. */
export function planLot(lot: Lot, opts: BuildingForLotOptions = {}): LotPlan {
  const frame = lotFrame(lot);
  const rng = new Rng(mixSeed(lot.seed, 0xb17d));
  const district = (lot.district === 'park' ? 'midtown' : lot.district) as BuiltDistrict;
  const margin = opts.margin ?? 0;

  if (lot.landmark === 'crane') {
    const base = offsetPolygon(frame.outline, -(1 + margin)) ?? frame.outline;
    const c = centroidOf(base);
    return {
      lot,
      frame,
      building: null,
      landmark: {
        kind: 'crane',
        x: c.x,
        z: c.z,
        height: 34 + rng.next() * 8,
        jib: 24 + rng.next() * 8,
        counterJib: 9 + rng.next() * 2,
        heading: rng.next() * Math.PI * 2,
      },
      look: DEFAULT_LOOK,
    };
  }

  const recipe =
    lot.landmark === 'needle' ? needleRecipe(rng) : lot.landmark === 'waterTower' ? waterTowerRecipe(district, rng) : recipeFor(district, lot.storeys, rng);
  const building = makeBuilding(lot, frame, recipe, margin, rng);
  let landmark: LandmarkSpec | null = null;
  if (building && lot.landmark === 'needle') {
    const top = building.floors.length;
    const fp = building.floors.reduce<XZ[]>((s, f) => f.shape ?? s, building.footprint);
    const c = centroidOf(fp);
    const roof = roofTop(building, top);
    landmark = { kind: 'spire', x: c.x, z: c.z, base: roof, top: Math.max(roof + 20, 180), radius: 2.2 };
  } else if (building && lot.landmark === 'waterTower') {
    const fp = building.footprint;
    const c = centroidOf(fp);
    landmark = { kind: 'waterTower', x: c.x, z: c.z, base: roofTop(building, building.floors.length), legs: 4.2, radius: 2.6, tank: 4.8, cone: 1.6 };
  }
  return { lot, frame, building, landmark, look: lookFor(district, recipe, new Rng(mixSeed(lot.seed, 0x100c))) };
}

function roofTop(b: StoreyBuilding, n: number): number {
  let y = 0;
  for (let k = 0; k < n; k++) y += b.floors[k]?.h ?? (k === 0 ? b.groundHeight : b.floorHeight);
  return y;
}

function centroidOf(p: readonly XZ[]): XZ {
  const [x, z] = areaCentroid(p.map((q) => [q.x, q.z] as [number, number]));
  return { x, z };
}

/**
 * How far the building's outermost part stands outside its footprint line. Walls take 0.3 m; beyond the wall
 * face, every building's door canopy reaches 1.1 m (LOD0 and LOD1), as far as a fire escape (1.1 m) and further
 * than an awning (1.0 m), an AC unit (0.47 m) or an eave (at most 0.6 m here). So every footprint is inset by
 * the same 1.45 m and nothing of the building stands outside its lot.
 */
export const LOT_REACH = T_EXT + 1.1 + 0.05;

/** A footprint's shortest wall (m): shorter edges an inset leaves are closed up (`dropShortEdges`). */
const MIN_WALL = 1;

function reachOf(r: Recipe): number {
  return Math.max(LOT_REACH, T_EXT + (r.eave ?? 0) + 0.05);
}

function makeBuilding(lot: Lot, frame: LotFrame, r: Recipe, margin: number, rng: Rng): StoreyBuilding | null {
  const reach = reachOf(r) + margin;
  const inset = offsetPolygon(frame.outline, -reach);
  let inner = inset && dropShortEdges(inset, MIN_WALL);
  if (!inner || !simplePoly(inner)) return null;
  // Edge 0 faces the street. An inset that dropped a collapsed edge renumbers the rest: find the front again.
  let front = lot.frontEdge;
  if (inner.length !== frame.outline.length) front = matchEdge(frame.outline, lot.frontEdge, inner);
  inner = rotate(inner, front);

  // Coordinates to the centimetre, as Storey's editor keeps them: its roofs clip their faces with
  // polygon-clipping, which fails on some arbitrary-float outlines (a gable's ridge end lands exactly on the
  // clip edge), and Storey then keeps the faces unclipped and leaves the gable ends open.
  const footprint = (shapeOn(inner, r, rng) ?? inner).map((p) => ({ x: cm(p.x), z: cm(p.z) }));
  if (!simplePoly(footprint)) return null;
  const b: StoreyBuilding = {
    id: `L${lot.id}`,
    name: `${lot.district} ${lot.id}`,
    gen: true,
    pos: { x: 0, z: 0 },
    footprint,
    floors: Array.from({ length: r.storeys }, blankFloor),
    groundHeight: r.groundHeight,
    floorHeight: r.floorHeight,
    entrances: [{ edge: 0, t: r.doorT }],
    blank: [],
    details: [],
    shafts: [],
    style: r.style,
    interior: false,
  };
  if (r.roof !== 'flat') {
    // A pitched roof over a wide block would rise higher than its storeys: keep the rise to under half the
    // building's height (3.5–7 m) by lowering the pitch, as real wide roofs are lower.
    const height = r.groundHeight + (r.storeys - 1) * r.floorHeight;
    const maxRise = Math.min(7, Math.max(3.5, 0.45 * height));
    const halfWidth = minWidth(footprint) / 2;
    const pitch = r.pitch ?? 30;
    const capped = (Math.atan(maxRise / Math.max(1, halfWidth)) * 180) / Math.PI;
    b.style.roofType = r.roof;
    b.style.pitch = r.roof === 'shed' ? pitch : Math.round(Math.max(12, Math.min(pitch, capped)));
    b.style.eave = r.eave;
  }
  addSetbacks(b, r);
  const details: Detail[] = [];
  for (const t of r.awnings) details.push({ kind: 'awning', k: 0, edge: 0, t });
  if (r.escape && b.floors.length >= 3) {
    const edge = r.escape.edge === 'front' ? 0 : 1;
    const L = edgeLength(footprint, edge);
    // The escape is 2.6 m wide and must keep clear of the door on the front.
    const t = r.escape.t;
    const clearOfDoor = edge !== 0 || Math.abs(t - r.doorT) * L > 3.2;
    if (L >= 6 && clearOfDoor) details.push({ kind: 'escape', k: 1, edge, t });
  }
  b.details = details;
  // Here and there a side wall without windows: what a mural needs (../signs/walls.ts). Its own dice, so nothing
  // else about the building changes with it.
  const wall = new Rng(mixSeed(lot.seed, 0x3a11));
  if (r.groundHeight + (r.storeys - 1) * r.floorHeight >= 9 && r.storeys <= 14 && wall.chance(MURAL_WALLS[lot.district] ?? 0)) {
    const sides = footprint.map((_, i) => i).filter((i) => i > 0 && edgeLength(footprint, i) >= 9 && !details.some((d) => d.edge === i));
    if (sides.length) b.blank = [wall.pick(sides)];
  }
  return b;
}

/** How many of a district's buildings leave a side wall blank. */
const MURAL_WALLS: Partial<Record<Lot['district'], number>> = { midtown: 0.3, oldtown: 0.3, harbour: 0.4, residential: 0.12 };

/** Index of the edge of `poly` running most nearly along edge `i` of `ref` (after an inset dropped edges). */
function matchEdge(ref: readonly XZ[], i: number, poly: readonly XZ[]): number {
  const a = ref[i];
  const c = ref[(i + 1) % ref.length];
  const L = Math.hypot(c.x - a.x, c.z - a.z) || 1;
  const ux = (c.x - a.x) / L, uz = (c.z - a.z) / L;
  const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2;
  let best = 0;
  let score = -Infinity;
  poly.forEach((p, j) => {
    const q = poly[(j + 1) % poly.length];
    const l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    const along = ((q.x - p.x) * ux + (q.z - p.z) * uz) / l;
    const d = Math.hypot((p.x + q.x) / 2 - mx, (p.z + q.z) / 2 - mz);
    const s = along * 10 - d;
    if (s > score) {
      score = s;
      best = j;
    }
  });
  return best;
}

function edgeLength(p: readonly XZ[], i: number): number {
  const a = p[i];
  const c = p[(i + 1) % p.length];
  return Math.hypot(c.x - a.x, c.z - a.z);
}

/**
 * The recipe's footprint drawn on the buildable outline. Shapes need a rectangle-like lot (any quad within 12° of
 * square): they are drawn in its bilinear (s, t) coordinates, s along the street front and t away from it, so
 * edge 0 always faces the street. Anything else, or a lot too small for the shape, builds on the whole outline.
 */
function shapeOn(inner: XZ[], r: Recipe, rng: Rng): XZ[] | null {
  const q = asQuad(inner);
  if (!q || r.shape === 'lot') return null;
  const W = Math.min(edgeLength(q, 0), edgeLength(q, 2));
  const D = Math.min(edgeLength(q, 1), edgeLength(q, 3));
  const at = (pts: [number, number][]) => pts.map(([s, t]) => bilerp(q, s, t));
  const jitter = (a: number, b: number) => a + (b - a) * rng.next();
  switch (r.shape) {
    case 'rect':
      return null;
    case 'plaza': {
      const side = r.maxSide ?? 40;
      if (W <= side && D <= side) return null;
      const tw = Math.min(W, side);
      const td = Math.min(D, side * jitter(0.85, 1.15));
      const plaza = Math.min(r.plaza ?? 0, D - td);
      const s0 = ((W - tw) / 2 + jitter(-0.3, 0.3) * (W - tw) * 0.5) / W;
      return at([
        [s0, plaza / D],
        [s0 + tw / W, plaza / D],
        [s0 + tw / W, (plaza + td) / D],
        [s0, (plaza + td) / D],
      ]);
    }
    case 'L': {
      if (W < 24 || D < 24) return null;
      const a = jitter(10, Math.min(D - 9, D * 0.6)) / D;
      const b = jitter(10, Math.min(W - 9, W * 0.6)) / W;
      const mirror = rng.chance(0.5);
      const pts: [number, number][] = [
        [0, 0],
        [1, 0],
        [1, a],
        [b, a],
        [b, 1],
        [0, 1],
      ];
      return at(mirror ? mirrorS(pts) : pts);
    }
    case 'T': {
      if (W < 30 || D < 22) return null;
      const a = jitter(10, Math.min(D - 8, D * 0.55)) / D;
      const stem = jitter(10, Math.min(W - 12, W * 0.5));
      const c0 = (W - stem) / 2 / W;
      const c1 = 1 - c0;
      return at([
        [0, 0],
        [1, 0],
        [1, a],
        [c1, a],
        [c1, 1],
        [c0, 1],
        [c0, a],
        [0, a],
      ]);
    }
    case 'U': {
      if (W < 28 || D < 22) return null;
      const a = jitter(9, Math.min(D - 8, D * 0.5)) / D;
      const w = jitter(9, Math.min(W * 0.36, (W - 8) / 2)) / W;
      return at([
        [0, 0],
        [1, 0],
        [1, 1],
        [1 - w, 1],
        [1 - w, a],
        [w, a],
        [w, 1],
        [0, 1],
      ]);
    }
    default:
      return null;
  }
}

/** A shape mirrored along the street front, keeping its winding and edge 0 on the street. */
function mirrorS(pts: [number, number][]): [number, number][] {
  const m = pts.map(([s, t]) => [1 - s, t] as [number, number]).reverse();
  // Reversing flips the winding back; start again at the street front's left end, (0, 0).
  const i = m.findIndex(([s, t]) => s === 0 && t === 0);
  return rotate(m, i);
}

/** Wedding-cake steps (or a street-side step), each kept only if Storey's own outline check accepts it. */
function addSetbacks(b: StoreyBuilding, r: Recipe): void {
  const N = b.floors.length;
  let prev = b.footprint;
  let last = 0;
  for (const [f, inset] of r.setbacks) {
    const k = Math.min(N - 1, Math.max(last + 2, Math.round(N * f)));
    if (k <= last || k >= N) continue;
    let shape = r.frontSetback ? pushEdge(prev, 0, -inset) : insetPoly(prev, inset);
    if (Math.sign(area2(shape)) !== Math.sign(area2(prev))) continue;
    // Too thin a top is not worth a tier.
    if (minWidth(shape) < 9) continue;
    b.floors[k].shape = shape;
    b.floors[k].blank = [];
    if (outlineIssue(b, k, shape)) {
      delete b.floors[k].shape;
      delete b.floors[k].blank;
      continue;
    }
    prev = shape;
    last = k;
  }
}

/** The smaller extent of a polygon's bounding box along its first edge and across it. */
function minWidth(p: readonly XZ[]): number {
  const a = p[0];
  const c = p[1];
  const L = Math.hypot(c.x - a.x, c.z - a.z) || 1;
  const ux = (c.x - a.x) / L, uz = (c.z - a.z) / L;
  let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
  for (const q of p) {
    const s = (q.x - a.x) * ux + (q.z - a.z) * uz;
    const t = -(q.x - a.x) * uz + (q.z - a.z) * ux;
    s0 = Math.min(s0, s);
    s1 = Math.max(s1, s);
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
  }
  return Math.min(s1 - s0, t1 - t0);
}
