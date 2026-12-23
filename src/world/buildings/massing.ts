/**
 * The city's massings, colliders and anchors (DESIGN §9.5, §15.3, §15.4 step 3), as plain typed arrays so the
 * work can run in a worker and its result be transferred.
 *
 * Per building: Storey's LOD2 massing (with its facade-shader parameter rows), a foundation skirt that reaches
 * below the curved ground at every corner, and its landmark's geometry. The building is generated flat in its
 * own metres and placed whole at its lot's centroid along the local up (`placementMatrix`), sunk so that its
 * front door meets the street. Massings merge into one mesh per 128 m chart cell, each building's placement
 * baked into its vertices (positions relative to the cell's origin; normals rotated with it). The same
 * envelope, closed and wound counter-clockwise from outside, is the collider (planet-local metres, `objectId`
 * per vertex, `surface` per vertex), and the anchor features are read off the building's data.
 */
import type { CityLayout, DistrictId, LandmarkKind, Lot } from '../../contracts/city';
import type { AnchorKind } from '../../contracts/world';
import { chartToLocal, placementMatrix, sagitta } from '../chart';
import { planRoofs, roofSolids, type RoofPlan } from '../dressing/roofs';
import { steps } from '../layout/polygon';
import { SURFACE_KINDS } from '../physics/staticWorld';
import {
  ParamTable,
  T_EXT,
  buildLOD2,
  col,
  colorsOf,
  corners,
  detailsAt,
  floorBase,
  floorH,
  fpAt,
  groundKind,
  host,
  isPitched,
  partyMemo,
  resetCaches,
  roofParts,
  roofY,
  slotWrite,
  styleAt,
  terraceRoofParts,
  tiers,
  type StoreyBuilding,
  type XZ,
} from '../../vendor/storey/storey.js';
import { DEFAULT_LOOK, lookTexels, type FacadeLook } from './facade';
import { LANDMARK_COLOURS, landmarkGeometry, type LocalAnchor } from './landmarks';
import { planLot, type LotPlan } from './lot';
import { KIND_WALL, MassingBuilder, normalise, type V3 } from './mesh';
import { area2, offsetPolygon } from './polygon';
import { installWindowHooks } from './windows';

/** Chart size of a massing cell (DESIGN §15.7). */
export const CELL_SIZE = 128;

const ANCHOR_KINDS: readonly AnchorKind[] = ['roofCorner', 'ledge', 'spire', 'tree', 'crane', 'other'];
const SURFACE_ROOF = SURFACE_KINDS.indexOf('roof');
const SURFACE_WALL = SURFACE_KINDS.indexOf('wall');
const SURFACE_PROP = SURFACE_KINDS.indexOf('prop');

/** One building as the city keeps it. Positions are planet-local metres unless said otherwise. */
export interface BuildingRecord {
  /** Index into the city's records: the `objectId` of its colliders and anchors, and its tag in the cells. */
  index: number;
  lotId: number;
  district: DistrictId;
  landmark: LandmarkKind | null;
  /** Chart position of the placement origin. */
  cx: number;
  cz: number;
  /** How far the local origin (the ground floor) sits below the ground at (cx, cz). */
  sink: number;
  /** Depth of the foundation skirt below the local origin. */
  skirt: number;
  /** Column-major 4×4: the building's own metres (x east, y up, z south) to planet-local metres. */
  matrix: number[];
  /** Unit vector along its street front (planet-local): what the patterns on its roofs line up with. */
  front: V3;
  /** The building's bounding box in its own metres. */
  bounds: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
  /** Bounding sphere, planet-local: centre and radius. */
  sphere: [number, number, number, number];
  /** Index of its cell. */
  cell: number;
  /** Storeys and roof height (0 for a crane). */
  storeys: number;
  roof: number;
  /** Triangles of its massing (with skirt and landmark). */
  tris: number;
}

/** A cell's merged massing, ready for a BufferGeometry (positions relative to `origin`). */
export interface CellData {
  key: string;
  /** Planet-local position of the cell's own origin. */
  origin: [number, number, number];
  /** Bounding sphere relative to the origin: centre and radius. */
  sphere: [number, number, number, number];
  members: number[];
  pos: Float32Array;
  nrm: Int8Array;
  fac: Float32Array;
  fac2: Float32Array;
  slot: Float32Array;
  /** Each vertex's building: its index in the city's records. */
  tag: Float32Array;
  /** Each vertex's window seed (windows.ts): its facade run's, 0 where there are no windows. */
  win: Uint16Array;
  idx: Uint16Array | Uint32Array;
}

export interface ColliderData {
  position: Float32Array;
  index: Uint32Array;
  objectId: Float32Array;
  surface: Float32Array;
}

export interface CityData {
  records: BuildingRecord[];
  cells: CellData[];
  /** The facade shader's parameter table (ParamTable.arr) and its size in texels; the slots this build wrote. */
  params: Float32Array;
  paramWidth: number;
  paramRows: number;
  slotBase: number;
  slotEnd: number;
  colliders: ColliderData;
  /** Anchors packed 8 floats each: position, normal, kind (index into ANCHOR_KINDS), objectId. */
  anchors: Float32Array;
  stats: { buildings: number; massingTris: number; colliderTris: number; anchors: number; cells: number; ms: number };
}

/** A building's massing in its own metres, before placement. */
interface LocalMassing {
  pos: ArrayLike<number>;
  nrm: ArrayLike<number>;
  fac: ArrayLike<number> | null;
  fac2: ArrayLike<number>;
  slot: ArrayLike<number>;
  /** Window seeds per vertex, or none (no windows). */
  win: ArrayLike<number> | null;
  idx: ArrayLike<number>;
}

/** What `buildingGeometry` makes for one building. */
export interface BuildingGeometry {
  record: BuildingRecord;
  parts: LocalMassing[];
  /** Collider parts in the building's metres: positions, indices and a surface index per vertex. */
  collide: { pos: ArrayLike<number>; idx: ArrayLike<number>; surface: number[] }[];
  anchors: LocalAnchor[];
}

/** Where a plan stands: the placement matrix, sink and skirt (DESIGN §15.3). */
export function placementOf(plan: LotPlan): { matrix: number[]; sink: number; skirt: number } {
  const halfDiag = Math.max(...plan.frame.outline.map((p) => Math.hypot(p.x, p.z)));
  const skirt = sagitta(halfDiag) + 0.3;
  let sink = 0;
  const b = plan.building;
  if (b && b.entrances.length) {
    // Sink the ground floor so that the front door meets the curved street: the sphere falls sagitta(d) below
    // the tangent plane at the door's distance d from the origin.
    const e = b.entrances[0];
    const fp = b.footprint;
    const a = fp[e.edge];
    const c = fp[(e.edge + 1) % fp.length];
    const d = Math.hypot(a.x + (c.x - a.x) * e.t, a.z + (c.z - a.z) * e.t) + T_EXT;
    sink = Math.min(1, sagitta(d));
  }
  return { matrix: placementMatrix(plan.frame.cx, plan.frame.cz, sink), sink, skirt };
}

/**
 * One building's massing, collider and anchors, in its own metres, with its placement. Writes the facade
 * shader's parameter rows into `host.params` (set it to the city's ParamTable first). `roof`: what stands on its
 * roof, of which the solid parts go into its collider (../dressing/roofs.ts).
 */
export function buildingGeometry(plan: LotPlan, index: number, onRoof: RoofPlan | null = null): BuildingGeometry {
  const { matrix, sink, skirt } = placementOf(plan);
  const b = plan.building;
  const parts: LocalMassing[] = [];
  const collide: BuildingGeometry['collide'] = [];
  const anchors: LocalAnchor[] = [];
  const rec: { slots?: number[] } = {};
  let roof = 0;

  if (b) {
    const L = buildLOD2(b, index, rec);
    markRims(L);
    parts.push({ pos: L.posD, nrm: L.nrm, fac: L.fac, fac2: L.fac2, slot: L.slot, win: L.win, idx: L.idx });
    writeLooks(b, rec.slots ?? [], plan.look);
    const surface: number[] = new Array(L.count);
    for (let v = 0; v < L.count; v++) surface[v] = L.nrm[v * 3 + 1] > 0.7 * 127 ? SURFACE_ROOF : SURFACE_WALL;
    collide.push({ pos: L.posD, idx: L.idx, surface });
    // The page's party-wall memo keeps an entry per edge per building; these buildings are detached.
    partyMemo.delete(b.id);

    // Foundation skirt: the base storey's outer wall line carried down below the curved ground, in the plinth's
    // colour.
    const C = colorsOf(styleAt(b, 0));
    const skirtSlot = slotWrite(rec, { wall: C.plinth, trim: C.trim, glassDark: C.glassDark, roof: C.roof });
    writeLook(skirtSlot, { ...DEFAULT_LOOK, material: 'stone' }, 0, 0, false);
    const sk = new MassingBuilder().use(skirtSlot, KIND_WALL);
    const outer = offsetPolygon(b.footprint, T_EXT) ?? b.footprint;
    const sg = area2(outer) > 0 ? 1 : -1;
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i];
      const c = outer[(i + 1) % outer.length];
      const L2 = Math.hypot(c.x - a.x, c.z - a.z) || 1;
      const n: V3 = [(sg * (c.z - a.z)) / L2, 0, (-sg * (c.x - a.x)) / L2];
      sk.poly([[a.x, -skirt, a.z], [c.x, -skirt, c.z], [c.x, 0, c.z], [a.x, 0, a.z]], n);
    }
    parts.push(toPart(sk));
    collide.push({ pos: sk.pos, idx: sk.idx, surface: new Array(sk.count).fill(SURFACE_WALL) });
    roof = roofY(b);
    buildingAnchors(b, anchors);
    if (onRoof) for (const s of roofSolids(plan, onRoof)) collide.push({ pos: s.pos, idx: s.idx, surface: new Array(s.pos.length / 3).fill(SURFACE_PROP) });
  }

  let top = b ? roof + 1.1 : 0;
  if (plan.landmark) {
    const g = landmarkGeometry(plan.landmark, -skirt);
    const cl = LANDMARK_COLOURS[plan.landmark.kind];
    const slot = slotWrite(rec, { wall: col(cl.wall), trim: col(cl.trim), glassDark: [0, 0, 0], roof: col(cl.roof) });
    writeLook(slot, { ...DEFAULT_LOOK, material: LANDMARK_MATERIALS[plan.landmark.kind], roofing: 'seam' }, 0, 0, false);
    g.draw.slot.fill(slot);
    parts.push(toPart(g.draw));
    const surf = plan.landmark.kind === 'spire' ? SURFACE_WALL : SURFACE_PROP;
    collide.push({ pos: g.collide.pos, idx: g.collide.idx, surface: new Array(g.collide.count).fill(surf) });
    anchors.push(...g.anchors);
    top = Math.max(top, g.top);
  }

  // Bounds in the building's own metres, from the geometry itself.
  const bounds = { x0: Infinity, x1: -Infinity, y0: -skirt, y1: top, z0: Infinity, z1: -Infinity };
  let tris = 0;
  for (const p of parts) {
    tris += p.idx.length / 3;
    for (let i = 0; i < p.pos.length; i += 3) {
      const x = p.pos[i], y = p.pos[i + 1], z = p.pos[i + 2];
      if (x < bounds.x0) bounds.x0 = x;
      if (x > bounds.x1) bounds.x1 = x;
      if (z < bounds.z0) bounds.z0 = z;
      if (z > bounds.z1) bounds.z1 = z;
      if (y > bounds.y1) bounds.y1 = y;
    }
  }
  const c: V3 = [(bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2, (bounds.z0 + bounds.z1) / 2];
  const r = Math.hypot(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0, bounds.z1 - bounds.z0) / 2;
  const sc = apply(matrix, c);
  const o = plan.frame.outline;
  const along = plan.building ? plan.building.footprint : o;
  const record: BuildingRecord = {
    index,
    lotId: plan.lot.id,
    district: plan.lot.district,
    landmark: plan.lot.landmark ?? null,
    cx: plan.frame.cx,
    cz: plan.frame.cz,
    sink,
    skirt,
    matrix,
    front: normalise(rotate3(matrix, [along[1].x - along[0].x, 0, along[1].z - along[0].z])),
    bounds,
    sphere: [sc[0], sc[1], sc[2], r],
    cell: -1,
    storeys: b ? b.floors.length : 0,
    roof,
    tris,
  };
  return { record, parts, collide, anchors };
}

function toPart(m: MassingBuilder): LocalMassing {
  return { pos: m.pos, nrm: m.nrm.map((v) => Math.round(v * 127)), fac: null, fac2: m.fac2, slot: m.slot, win: null, idx: m.idx };
}

/**
 * How thin a flat roof's rim is: its parapet from inside and the coping on top of it, in metres, for the facade shader,
 * in the first of the four numbers Storey leaves at nought on whatever has no windows. From afar both are thinner than
 * a pixel, and what is thinner than a pixel blinks, unless the shader knows it and lets it melt into the roof. Storey
 * writes the two one after the other, the coping beginning where the inside ends: that is what they are known by.
 */
function markRims({ posD: p, nrm: n, fac, fac2, count }: ReturnType<typeof buildLOD2>): void {
  const same = (a: number, b: number) => p[a * 3] === p[b * 3] && p[a * 3 + 1] === p[b * 3 + 1] && p[a * 3 + 2] === p[b * 3 + 2];
  for (let v = 0, c = 4; c + 4 <= count; v++, c++) {
    if (fac2[v * 2 + 1] < 3 || n[v * 3 + 1] !== 0 || fac2[c * 2 + 1] !== 3 || n[c * 3 + 1] !== 127) continue;
    if (!same(v + 3, c) || !same(v + 2, c + 1)) continue;
    const high = p[c * 3 + 1] - p[v * 3 + 1];
    const wide = Math.abs((p[(c + 3) * 3] - p[c * 3]) * n[v * 3] + (p[(c + 3) * 3 + 2] - p[c * 3 + 2]) * n[v * 3 + 2]) / 127;
    for (let j = 0; j < 4; j++) {
      fac[(v + j) * 4] = high;
      fac[(c + j) * 4] = wide;
    }
  }
}

const LANDMARK_MATERIALS = { crane: 'plaster', waterTower: 'corrugated', spire: 'panel' } as const;

/** A parameter row's last two texels (the ones Storey leaves free): what the facade shader needs beyond Storey's own. */
function writeLook(slot: number, look: FacadeLook, base: number, ground: 0 | 1 | 2 | 3, wideRooms: boolean): void {
  const t = host.params!;
  t.arr.set(lookTexels(look, base, ground, wideRooms), slot * 32 + 24);
}

/**
 * The look of every row `buildLOD2` wrote for a building, in the order it writes them: for each setback tier the
 * tier's own row (its roof, parapet and soffits), then one per run of storeys of one height, the ground storey alone.
 */
function writeLooks(b: StoreyBuilding, slots: readonly number[], look: FacadeLook): void {
  let i = 0;
  const N = b.floors.length;
  for (const t of tiers(b)) {
    const st = styleAt(b, t.k0);
    const roofed = t.k1 === N || !!terraceRoofParts(b, t.k1);
    writeLook(slots[i++], roofed ? look : { ...look, roofing: 'pavers' }, floorBase(b, t.k0), 0, false);
    const wide = st.windows === 'ribbon' || st.windows === 'curtain';
    for (let k = t.k0; k < t.k1; ) {
      const h = floorH(b, k);
      let k1 = k + 1;
      if (k > 0) while (k1 < t.k1 && Math.abs(floorH(b, k1) - h) < 1e-6) k1++;
      const kind = groundKind(st);
      const ground = k > 0 ? 0 : kind === 'storefront' ? 1 : kind === 'none' ? 3 : look.rooms === 'office' ? 2 : 0;
      const slot = slots[i++];
      // A warehouse has no windows at street level; it has doors a lorry fits through, one to a bay.
      if (ground === 3) host.params!.arr.set([1.1, 0, 0.06, Math.min(h - 0.9, 4)], slot * 32 + 16);
      writeLook(slot, look, floorBase(b, k), ground, wide && k > 0);
      k = k1;
    }
  }
  if (i !== slots.length) throw new Error(`buildings: ${slots.length} parameter rows, ${i} looks`);
}

/**
 * Anchor features off a building's data (DESIGN §5, §9.5): the convex corners of its roof's parapet (or its
 * pitched roof's eaves and ridge ends), the corners of every setback's terrace parapet that stand out past the
 * tier above, and the top platforms of fire escapes.
 */
function buildingAnchors(b: StoreyBuilding, out: LocalAnchor[]): void {
  const N = b.floors.length;
  const top = fpAt(b, N);
  const st = styleAt(b, N);
  if (!isPitched(b)) {
    const y = roofY(b) + (st.parapet ? 1.1 : 0.3);
    cornerAnchors(top, y, 'roofCorner', out);
  } else {
    const R = roofParts(b);
    if (R) {
      let lo = Infinity, hi = -Infinity;
      for (const p of R.parts) if (p.kind === 'roof') for (const q of p.pts) {
        lo = Math.min(lo, q[1]);
        hi = Math.max(hi, q[1]);
      }
      // Ridge ends: the roof's highest points.
      const seen: V3[] = [];
      for (const p of R.parts) if (p.kind === 'roof') for (const q of p.pts) {
        if (q[1] < hi - 0.05 || seen.some((s) => Math.hypot(s[0] - q[0], s[2] - q[2]) < 0.5)) continue;
        seen.push([q[0], q[1], q[2]]);
      }
      // (In an order of their own: a roof lists its faces as rounding has it, which is not the same in every engine.)
      seen.sort((p, q) => steps(p[0]) - steps(q[0]) || steps(p[2]) - steps(q[2]));
      for (const p of seen) out.push({ p, n: [0, 1, 0], kind: 'roofCorner' });
      // Eave corners: the roof's lowest points over a convex corner of the top outline.
      cornerAnchors(top, lo, 'roofCorner', out, (x, z) => {
        let best: V3 | null = null;
        let bd = 2.5;
        for (const p of R.parts) if (p.kind === 'roof') for (const q of p.pts) {
          if (q[1] > lo + 0.05) continue;
          const d = Math.hypot(q[0] - x, q[2] - z);
          if (d < bd) {
            bd = d;
            best = [q[0], q[1], q[2]];
          }
        }
        return best;
      });
    }
  }
  // Setbacks: the lower tier's convex corners outside the upper tier, on its terrace parapet.
  for (const t of tiers(b)) {
    if (!t.k0) continue;
    const lower = fpAt(b, t.k0 - 1);
    const upper = offsetPolygon(fpAt(b, t.k0), T_EXT + 0.5) ?? fpAt(b, t.k0);
    const roofed = !!terraceRoofParts(b, t.k0);
    const y = floorBase(b, t.k0) + (roofed ? 0 : 1.1);
    cornerAnchors(lower, y, 'ledge', out, null, (x, z) => !inside(upper, x, z));
  }
  // Fire escapes: the outer corners of each escape's top platform (the massing and the collider keep the
  // platforms, not their rails). An escape climbs to the top of its
  // tier (or on through flush setbacks), so look for top platforms from the roof down, and only on buildings
  // that have one: resolving a storey's details lays out its whole facade.
  const escapes = (b.details ?? []).filter((d) => d.kind === 'escape').length;
  let found = 0;
  for (let k = N - 1; k >= 1 && found < escapes; k--) {
    for (const d of detailsAt(b, k)) {
      if (d.kind !== 'escape' || d.ladder || k !== (d.k1 ?? N) - 1) continue;
      found++;
      const fp = fpAt(b, k);
      const a = fp[d.i];
      const c = fp[(d.i + 1) % fp.length];
      const L = Math.hypot(c.x - a.x, c.z - a.z) || 1;
      const u = [(c.x - a.x) / L, (c.z - a.z) / L];
      const sg = area2(fp) > 0 ? 1 : -1;
      const w = [sg * u[1], -sg * u[0]];
      const y = floorBase(b, k) + 0.24;
      for (const s of [-1.3, 1.3]) {
        const uu = d.u + s;
        const x = a.x + u[0] * uu + w[0] * (T_EXT + 1.1);
        const z = a.z + u[1] * uu + w[1] * (T_EXT + 1.1);
        out.push({ p: [x, y, z], n: normalise([w[0] + u[0] * s * 0.5, 0.8, w[1] + u[1] * s * 0.5]), kind: 'ledge' });
      }
    }
  }
}

/** Anchors at the convex corners of an outline's outer wall line, at height y. */
function cornerAnchors(
  fp: readonly XZ[],
  y: number,
  kind: AnchorKind,
  out: LocalAnchor[],
  at: ((x: number, z: number) => V3 | null) | null = null,
  keep: ((x: number, z: number) => boolean) | null = null,
): void {
  const ccw = area2(fp) > 0;
  const cor = corners(fp as XZ[], ccw);
  const outer = offsetPolygon(fp, T_EXT) ?? fp;
  const n = fp.length;
  for (let i = 0; i < n; i++) {
    if (cor[i].sg < 0 || outer.length !== n) continue;
    const p = outer[i];
    const a = fp[(i - 1 + n) % n];
    const c = fp[(i + 1) % n];
    // The corner's outward bisector: the sum of its two edges' outward normals.
    const sg = ccw ? 1 : -1;
    const n1 = normalise([sg * (fp[i].z - a.z), 0, -sg * (fp[i].x - a.x)]);
    const n2 = normalise([sg * (c.z - fp[i].z), 0, -sg * (c.x - fp[i].x)]);
    const bis = normalise([n1[0] + n2[0], 0, n1[2] + n2[2]]);
    if (keep && !keep(p.x, p.z)) continue;
    const q = at ? at(p.x, p.z) : ([p.x, y, p.z] as V3);
    if (!q) continue;
    out.push({ p: q, n: normalise([bis[0], 1, bis[2]]), kind });
  }
}

function inside(poly: readonly XZ[], x: number, z: number): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) r = !r;
  }
  return r;
}

/** p' = M·p for a column-major 4×4 placement. */
export function apply(m: readonly number[], p: readonly number[]): V3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

/** n' = R·n (the placement's rotation). */
export function rotate3(m: readonly number[], n: readonly number[]): V3 {
  return [m[0] * n[0] + m[4] * n[1] + m[8] * n[2], m[1] * n[0] + m[5] * n[1] + m[9] * n[2], m[2] * n[0] + m[6] * n[1] + m[10] * n[2]];
}

/** The chart cell a building's origin falls in. */
export function cellKeyOf(cx: number, cz: number): string {
  return `${Math.floor(cx / CELL_SIZE)},${Math.floor(cz / CELL_SIZE)}`;
}

export interface CityBuildOptions {
  /** Plans already made (otherwise every lot is planned with `planLot`). */
  plans?: LotPlan[];
  /** Rows of the parameter table (8 texels a slot, 256 texels a row). Default 512: 16,384 slots. */
  paramRows?: number;
  /**
   * For one share of a city built by several workers: each lot's index in the whole city (its `objectId`), and
   * the range of parameter slots this share may use. Defaults: the lots' own order, and the whole table.
   */
  indices?: number[];
  slotBase?: number;
  slotLimit?: number;
  /**
   * What stands on each lot's roof. Default: planned here, for these lots; a share of a city passes its part of the
   * whole city's plan (planRoofs), because billboards and the like are handed out city-wide. `null`s are bare roofs.
   */
  roofs?: (RoofPlan | null)[];
}

/**
 * Every lot's massing, merged per cell, with the colliders and anchors. Pure and synchronous: run it in a
 * worker for the game (worker.ts), or inline in tests and tools.
 */
export function buildCityData(layout: Pick<CityLayout, 'lots'>, opts: CityBuildOptions = {}): { data: CityData; plans: LotPlan[]; roofs: (RoofPlan | null)[] } {
  const t0 = performance.now();
  resetCaches();
  const params = new ParamTable(opts.paramRows ?? 512);
  const slotBase = opts.slotBase ?? 0;
  params.next = slotBase;
  params.slots = Math.min(params.slots, slotBase + (opts.slotLimit ?? params.slots));
  host.params = params;
  installWindowHooks();
  const plans = opts.plans ?? layout.lots.map((lot: Lot) => planLot(lot));
  const roofs = opts.roofs ?? planRoofs(plans);
  const geos = plans.map((p, i) => buildingGeometry(p, opts.indices ? opts.indices[i] : i, roofs[i]));
  if (params.next > params.slots) throw new Error(`buildings: parameter table overflow (${params.next - slotBase} slots of ${params.slots - slotBase})`);

  // Cells (members kept as positions in `geos`: a share's records carry their index in the whole city).
  const byKey = new Map<string, number[]>();
  geos.forEach((g, i) => {
    const k = cellKeyOf(g.record.cx, g.record.cz);
    let list = byKey.get(k);
    if (!list) byKey.set(k, (list = []));
    list.push(i);
  });
  const cells: CellData[] = [];
  for (const [key, members] of byKey) {
    const [kx, kz] = key.split(',').map(Number);
    const origin = chartToLocal((kx + 0.5) * CELL_SIZE, 0, (kz + 0.5) * CELL_SIZE, { x: 0, y: 0, z: 0 });
    const o: V3 = [origin.x, origin.y, origin.z];
    cells.push(mergeCell(key, o, members.map((i) => geos[i]), cells.length));
  }

  // Colliders, planet-local.
  let nv = 0, ni = 0;
  for (const g of geos) for (const c of g.collide) {
    nv += c.pos.length / 3;
    ni += c.idx.length;
  }
  const position = new Float32Array(nv * 3);
  const index = new Uint32Array(ni);
  const objectId = new Float32Array(nv);
  const surface = new Float32Array(nv);
  let v = 0, i = 0;
  for (const g of geos) {
    const M = g.record.matrix;
    for (const c of g.collide) {
      const base = v;
      for (let j = 0; j < c.pos.length; j += 3, v++) {
        const x = c.pos[j], y = c.pos[j + 1], z = c.pos[j + 2];
        position[v * 3] = M[0] * x + M[4] * y + M[8] * z + M[12];
        position[v * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
        position[v * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
        objectId[v] = g.record.index;
        surface[v] = c.surface[j / 3];
      }
      for (let j = 0; j < c.idx.length; j++) index[i++] = c.idx[j] + base;
    }
  }

  // Anchors, planet-local.
  let na = 0;
  for (const g of geos) na += g.anchors.length;
  const anchors = new Float32Array(na * 8);
  let a = 0;
  for (const g of geos) {
    const M = g.record.matrix;
    for (const an of g.anchors) {
      const p = apply(M, an.p);
      const n = normalise(rotate3(M, an.n));
      anchors.set([p[0], p[1], p[2], n[0], n[1], n[2], ANCHOR_KINDS.indexOf(an.kind), g.record.index], a * 8);
      a++;
    }
  }

  const records = geos.map((g) => g.record);
  const massingTris = records.reduce((s, r) => s + r.tris, 0);
  return {
    plans,
    roofs,
    data: {
      records,
      cells,
      params: params.arr,
      paramWidth: params.width,
      paramRows: params.rows,
      slotBase,
      slotEnd: params.next,
      colliders: { position, index, objectId, surface },
      anchors,
      stats: { buildings: records.length, massingTris, colliderTris: ni / 3, anchors: na, cells: cells.length, ms: performance.now() - t0 },
    },
  };
}

function mergeCell(key: string, o: V3, members: BuildingGeometry[], cellIndex: number): CellData {
  let nv = 0, ni = 0;
  for (const g of members) for (const p of g.parts) {
    nv += p.pos.length / 3;
    ni += p.idx.length;
  }
  const pos = new Float32Array(nv * 3);
  const nrm = new Int8Array(nv * 3);
  const fac = new Float32Array(nv * 4);
  const fac2 = new Float32Array(nv * 2);
  const slot = new Float32Array(nv);
  const tag = new Float32Array(nv);
  const win = new Uint16Array(nv);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, i = 0;
  let lo: V3 = [Infinity, Infinity, Infinity];
  let hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const g of members) {
    g.record.cell = cellIndex;
    const M = g.record.matrix;
    for (const p of g.parts) {
      const base = v;
      const t = g.record.index;
      for (let j = 0, n = p.pos.length / 3; j < n; j++, v++) {
        const x = p.pos[j * 3], y = p.pos[j * 3 + 1], z = p.pos[j * 3 + 2];
        const px = M[0] * x + M[4] * y + M[8] * z + M[12] - o[0];
        const py = M[1] * x + M[5] * y + M[9] * z + M[13] - o[1];
        const pz = M[2] * x + M[6] * y + M[10] * z + M[14] - o[2];
        pos[v * 3] = px;
        pos[v * 3 + 1] = py;
        pos[v * 3 + 2] = pz;
        if (px < lo[0]) lo[0] = px;
        if (py < lo[1]) lo[1] = py;
        if (pz < lo[2]) lo[2] = pz;
        if (px > hi[0]) hi[0] = px;
        if (py > hi[1]) hi[1] = py;
        if (pz > hi[2]) hi[2] = pz;
        const a = p.nrm[j * 3], b = p.nrm[j * 3 + 1], c = p.nrm[j * 3 + 2];
        const nx = M[0] * a + M[4] * b + M[8] * c;
        const ny = M[1] * a + M[5] * b + M[9] * c;
        const nz = M[2] * a + M[6] * b + M[10] * c;
        const l = Math.hypot(nx, ny, nz) || 1;
        nrm[v * 3] = Math.round((nx / l) * 127);
        nrm[v * 3 + 1] = Math.round((ny / l) * 127);
        nrm[v * 3 + 2] = Math.round((nz / l) * 127);
        if (p.fac) for (let q = 0; q < 4; q++) fac[v * 4 + q] = p.fac[j * 4 + q];
        fac2[v * 2] = p.fac2[j * 2];
        fac2[v * 2 + 1] = p.fac2[j * 2 + 1];
        slot[v] = p.slot[j];
        tag[v] = t;
        if (p.win) win[v] = p.win[j];
      }
      for (let j = 0; j < p.idx.length; j++) idx[i++] = p.idx[j] + base;
    }
  }
  if (!nv) lo = hi = [0, 0, 0];
  const c: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
  return { key, origin: o, sphere: [c[0], c[1], c[2], r], members: members.map((g) => g.record.index), pos, nrm, fac, fac2, slot, tag, win, idx };
}

/** Unpack `CityData.anchors`. */
export function unpackAnchors(a: Float32Array): { position: V3; normal: V3; kind: AnchorKind; objectId: number }[] {
  const out = [];
  for (let i = 0; i < a.length; i += 8) {
    out.push({ position: [a[i], a[i + 1], a[i + 2]] as V3, normal: [a[i + 3], a[i + 4], a[i + 5]] as V3, kind: ANCHOR_KINDS[a[i + 6]], objectId: a[i + 7] });
  }
  return out;
}

/** The typed arrays of a CityData, for a worker's transfer list. */
export function transferables(d: CityData): ArrayBuffer[] {
  const out: ArrayBuffer[] = [d.params.buffer as ArrayBuffer, d.anchors.buffer as ArrayBuffer];
  for (const k of ['position', 'index', 'objectId', 'surface'] as const) out.push(d.colliders[k].buffer as ArrayBuffer);
  for (const c of d.cells) for (const k of ['pos', 'nrm', 'fac', 'fac2', 'slot', 'tag', 'win', 'idx'] as const) out.push(c[k].buffer as ArrayBuffer);
  return out;
}
