/**
 * Types for `storey.js`, the generator lifted out of BuildingInterior's prototype (docs/VENDOR.md). The data
 * model follows BuildingInterior's docs/SPEC.md §3: everything is plain JSON, positions in metres, a
 * building's footprint in its own frame (x, z on the ground, y up) placed at `pos`.
 */
import type { BufferGeometry } from 'three';

export interface XZ {
  x: number;
  z: number;
}

export type WindowKind = 'none' | 'punched' | 'tall' | 'ribbon' | 'curtain';
export type GroundKind = 'storefront' | 'match' | 'solid';
export type RoofKind = 'flat' | 'hip' | 'gable' | 'shed';

/** A facade style: colours are CSS hex strings (sRGB); the generator writes them linear. */
export interface StoreyStyle {
  label?: string;
  preset?: string | null;
  wall: string;
  trim: string;
  interior: string;
  floor: string;
  roof: string;
  core: string;
  glass: string;
  windows: WindowKind;
  /** Window width for punched and tall windows (m). */
  winW: number;
  /** Target bay width (m): a facade gets round(span / bay) bays. */
  bay: number;
  ground: GroundKind;
  /** A trim band at the top of every storey. */
  bands: boolean;
  /** A 1.1 m parapet round a flat roof (otherwise a 0.3 m curb). */
  parapet: boolean;
  roofType?: RoofKind;
  /** Roof pitch in degrees (5–60). */
  pitch?: number;
  /** Eave overhang beyond the wall face (m, 0–1.2). */
  eave?: number;
  /** Facade-detail densities in percent of the openings or gaps that get one (defaults 30 and 12). */
  details?: { ac?: number; vents?: number };
  door?: string;
  metal?: string;
  rail?: string;
  ceiling?: string;
  liftInterior?: string;
  liftButton?: string;
  detailMetal?: string;
  grille?: string;
  detailDark?: string;
  dish?: string;
}

export interface InteriorWall {
  a: XZ;
  b: XZ;
  doors: { t: number }[];
}

export interface StoreyFloor {
  walls: InteriorWall[];
  /** Storey height override (m). */
  h?: number;
  /** A setback: the outline of this storey and the ones above it. */
  shape?: XZ[];
  /** Blank (windowless) edges of `shape`. */
  blank?: number[];
  /** The tier's own facade style. */
  style?: StoreyStyle;
  /** A hip roof over the storey below instead of a terrace. */
  terraceRoof?: { pitch?: number };
}

export interface Entrance {
  edge: number;
  /** Position along the edge, 0–1. */
  t: number;
  /** Storey (an upper-floor door onto a terrace). */
  k?: number;
}

export type DetailKind = 'ac' | 'vent' | 'dish' | 'escape' | 'awning';

export interface Detail {
  kind: DetailKind;
  /** Storey (a fire escape climbs from it to the top of its tier). */
  k: number;
  edge: number;
  t: number;
  /** Height above the floor for wall-mounted items. */
  y?: number;
}

export interface Shaft {
  id: string;
  type: 'stairs' | 'lift';
  x: number;
  z: number;
  rot: number;
  bottom: number;
  top: number;
  roof: boolean;
}

export interface StoreyBuilding {
  id: string;
  name: string;
  gen?: boolean;
  pos: XZ;
  footprint: XZ[];
  floors: StoreyFloor[];
  groundHeight: number;
  floorHeight: number;
  entrances: Entrance[];
  blank: number[];
  details?: Detail[];
  shafts: Shaft[];
  style: StoreyStyle;
  interior: boolean;
}

/** What the generator reads from its surroundings (the page's globals). */
export interface StoreyHost {
  palette: Record<string, { hex: string }> | null;
  /** Records of buildings near a point: party walls and landings search them. */
  nearRecs(x: number, z: number, rad: number): Iterable<{ id: string }>;
  bById(id: string): StoreyBuilding | null | undefined;
  recOf(b: StoreyBuilding): { idx: number };
  params: ParamTable | null;
  seq: number;
  buildings: StoreyBuilding[];
  /** LOD1 with flat walls and window panes 3 cm proud of them (the Unity port's lean shell), not cut openings. */
  flatShell: boolean;
  /** LOD2: the window seed (16 bits) of the facade run on edge `i` of building `idx` from storey `k0`; 0 for none. */
  windowSeed(b: StoreyBuilding, idx: number, i: number, k0: number): number;
  /** LOD0/LOD1: the light tag of the window in bay `j` of edge `i` on storey `k` of building `idx`; 0 for none. */
  windowTag(b: StoreyBuilding, idx: number, k: number, i: number, j: number): number;
}
export const host: StoreyHost;

/** LOD2's parameter rows: 8 RGBA float texels per slot, `width` texels per row of the texture. */
export class ParamTable {
  constructor(rows?: number);
  readonly width: number;
  readonly rows: number;
  readonly arr: Float32Array;
  /** Slots that may be written (the table's size, or less for one share of a city). */
  slots: number;
  free: number[];
  next: number;
  dirty: boolean;
  /** The 24 floats of a slot the shader reads: wall, trim, dark glass, roof, window spec, run. */
  row(slot: number): Float32Array;
}

export function resetCaches(): void;
/** How the generator's polygon operations went: answered directly, by polygon-clipping, retried after a throw. */
export const clipStats: { fast: number; slow: number; retried: number; fastPaths: boolean };

export type V3 = [number, number, number] | number[];

/** The geometry builder: positions, normals (unit), colours (linear RGB) and indices as plain arrays. */
export class GB {
  constructor(tag?: number, lean?: boolean);
  p: number[];
  n: number[];
  c: number[];
  i: number[];
  /** Per vertex: the window light tag it was written with (`host.windowTag`; 0 for none). */
  wl: number[];
  /** The tag the next vertices get. */
  WL: number;
  tag: number;
  lean: boolean;
  solids: unknown[] | null;
  readonly tris: number;
  readonly verts: number;
  ctx(W: number[], K: number): this;
  poly(pts: V3[], nr: V3, c: V3): void;
  polyTris(pts: V3[], tris: number[][], nr: V3, c: V3): void;
  obox(O: number[], u: number[], w: number[], u0: number, u1: number, y0: number, y1: number, w0: number, w1: number, c: V3, cIn?: V3 | null, skip?: number): void;
  geo(wbase?: number): BufferGeometry;
}

export interface WallSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  r: number;
}
export interface Lod0Result {
  op: GB;
  gl: GB;
  segs: WallSeg[][];
}
export interface Lod1Result {
  op: GB;
}
/** LOD2 (massing) as typed arrays, ready to merge into a cell. */
export interface Lod2Arrays {
  pos: Float32Array;
  /** The unrounded positions. */
  posD: number[];
  nrm: Int8Array;
  /** Per vertex: u along the facade, height above the run's base, window span start and end. */
  fac: Float32Array;
  /** Per vertex: bay width and kind (1 facade, 2 roof, 3 trim, 4 plain wall). */
  fac2: Float32Array;
  /** Per vertex: the run's parameter slot. */
  slot: Float32Array;
  /** Per vertex: the facade run's window seed (`host.windowSeed`; 0 where there are no windows). */
  win: Uint16Array;
  idx: Uint32Array;
  tag: number;
  count: number;
  tris: number;
}

export interface RoofPart {
  pts: number[][];
  holes?: number[][][];
  n: number[];
  kind: 'roof' | 'trim' | 'soffit' | 'wall';
}
export interface RoofParts {
  parts: RoofPart[];
  rise: number;
}
export interface Tier {
  k0: number;
  k1: number;
}
export interface Bounds {
  x: number;
  y: number;
  z: number;
  r: number;
  size: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y1: number;
}

export const T_EXT: number;
export const T_INT: number;
export const SLAB: number;
export const GRID: number;
export const LOD_TAG: number;
export const TEX_W: number;
export const PARAM_ROWS: number;
export const SLOT_TEXELS: number;
export const STYLES: Record<'brick' | 'glass' | 'stucco' | 'concrete' | 'warehouse', StoreyStyle>;
export const PALETTE: Record<'wall' | 'trim' | 'roof' | 'interior' | 'floor', string[]>;
export const FOOTPRINTS: Record<'rect' | 'L' | 'U' | 'T' | 'oct', () => number[][]>;
export const DETAILS: Record<DetailKind, { label: string; w: number; h: number; d: number; anchor: 'wall' | 'tier' | 'opening' }>;
export const SK: { OUT: number; IN: number; UEND: number; USTART: number; TOP: number; BOT: number };

export function clamp(v: number, a: number, b: number): number;
export function snapG(v: number): number;
export function cm(v: number): number;
export function P(x: number, z: number): XZ;
export function clone<T>(o: T): T;
/** A style colour as linear RGB. */
export function col(h: string): [number, number, number];
export function shade(h: string, f: number): [number, number, number];
export function area2(fp: XZ[]): number;
export function pip(poly: XZ[], x: number, z: number): boolean;
export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { d: number; t: number; cx: number; cz: number };
export function centroid(fp: XZ[]): XZ;
export function bbox(fp: XZ[]): { x0: number; z0: number; x1: number; z1: number };
export function hash01(...a: unknown[]): number;

export function floorH(b: StoreyBuilding, k: number): number;
export function floorBase(b: StoreyBuilding, k: number): number;
export function roofY(b: StoreyBuilding): number;
export function tierStart(b: StoreyBuilding, k: number): number;
export function fpAt(b: StoreyBuilding, k: number): XZ[];
export function blankAt(b: StoreyBuilding, k: number): number[];
export function isSetback(b: StoreyBuilding, k: number): boolean;
export function tierEnd(b: StoreyBuilding, k0: number): number;
export function tiers(b: StoreyBuilding): Tier[];
export function edgeLen(fp: XZ[], i: number): number;
export function distToEdges(fp: XZ[], p: XZ): number;
export function simplePoly(fp: XZ[]): boolean;
export function sharedArea(a: XZ[], b: XZ[]): number;
export function terracePolys(lower: XZ[], upper: XZ[]): number[][][][];
export function exposedRanges(A: XZ[], B: XZ[], i: number, inside?: boolean): number[][];
export function partyRanges(b: StoreyBuilding, k0: number, i: number): unknown[];
export const partyMemo: Map<string, unknown>;
export function styleAt(b: StoreyBuilding, k: number): StoreyStyle;
export function shaftTop(b: StoreyBuilding, s: Shaft): number;
export function coreFits(fp: XZ[], it: Shaft, m?: number): boolean;

export function edgeInfo(Wp: number[][], i: number, ccw: boolean): { a: number[]; L: number; u: number[]; w: number[] };
export function corners(fp: XZ[], ccw: boolean): { sg: number; t: number }[];
export function miter(cor: { sg: number; t: number }[], i: number, L: number): { S: { s: number; k: number }; E: { s: number; k: number } };
export function facadeSpan(m: { S: { s: number; k: number }; E: { s: number; k: number } }, L: number): [number, number];
export function facadeOps(b: StoreyBuilding, k: number, i: number, L: number, uS: number, uE: number): { u0: number; u1: number; y0: number; y1: number; door?: boolean; full?: boolean; j?: number }[];
export function bayLayout(st: StoreyStyle, uS: number, uE: number): { n: number; bay: number };
export function winSpec(kind: string, h: number, st: StoreyStyle): { sp: number; w?: number; full?: number; y0: number; y1: number } | null;
export function groundKind(st: StoreyStyle): string;
export function colorsOf(st: StoreyStyle): Record<string, [number, number, number]>;
export function detailsAt(b: StoreyBuilding, k: number): { kind: DetailKind; i: number; u: number; y?: number; w: number; h: number; d: number; ladder?: boolean; u0?: number; u1?: number; yt?: number; ka?: number; k1?: number }[];
export function detailRules(st: StoreyStyle): { ac: number; vents: number };
export function straightSkeleton(poly: XZ[]): { faces: { edge: number; pts: number[][] }[]; tMax: number };
export function roofType(b: StoreyBuilding): RoofKind;
export function isPitched(b: StoreyBuilding): boolean;
export function roofParts(b: StoreyBuilding): RoofParts | null;
export function terraceRoofParts(b: StoreyBuilding, k: number): RoofParts | null;
export function hasTerrace(b: StoreyBuilding, k: number): boolean;
export function planarTris(pts: number[][], holes: number[][][] | undefined, n: number[]): number[][];
export function tierGeo(b: StoreyBuilding, fp: XZ[]): { fp: XZ[]; ccw: boolean; Wp: number[][]; cor: { sg: number; t: number }[] };
export function buildCtx(b: StoreyBuilding): { N: number; shell: boolean; at(k: number): unknown };

export function runJob<T>(it: Generator<unknown, T>): T;
/** Full detail, built a storey at a time (yields after each storey). */
export function lod0Steps(b: StoreyBuilding, idx: number): Generator<void, Lod0Result>;
export function buildLOD0(b: StoreyBuilding, idx: number): Lod0Result;
/** Exterior shell, built a storey at a time. */
export function lod1Steps(b: StoreyBuilding, idx: number): Generator<void, Lod1Result>;
export function buildLOD1(b: StoreyBuilding, idx: number): Lod1Result;
/** The massing. With `rec`, its parameter rows are written to `host.params` and their slots kept in `rec.slots`. */
export function buildLOD2(b: StoreyBuilding, idx: number, rec?: { slots?: number[] } | null): Lod2Arrays;
export function specOf(kind: string, h: number, st: StoreyStyle): number[];
export function slotWrite(r: { slots?: number[] } | null, C: Record<string, number[]>, spec?: number[], run?: number[]): number;
export function freeSlots(r: { slots?: number[] }): void;
/** The fire escapes `detailsAt(b, k)` would return, without laying out the facade for the style's rule details. */
export function escapesAt(b: StoreyBuilding, k: number): ReturnType<typeof detailsAt>;

export function bboxAll(b: StoreyBuilding): { x0: number; z0: number; x1: number; z1: number };
export function inBuilding(b: StoreyBuilding, lx: number, lz: number): boolean;
export function boundsOf(b: StoreyBuilding): Bounds;
export function blankFloor(): StoreyFloor;
/** Why tier k0 can't take outline `fp` ('shape', 'out', 'up', 'thin', 'core'), or null when it can. */
export function outlineIssue(b: StoreyBuilding, k0: number, fp: XZ[]): string | null;
/** Edge i pushed along its outward normal by d (negative: inward), its neighbours keeping their directions. */
export function pushEdge(fp: XZ[], i: number, d: number): XZ[];
/** Every edge moved inward by d. */
export function insetPoly(fp: XZ[], d: number): XZ[];
export function rng32(seed: number): () => number;
/** The prototype's stress-test city: `count` buildings round the hand-made ones in `host.buildings`. */
export function cityBuildings(count: number): StoreyBuilding[];
