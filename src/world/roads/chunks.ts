/**
 * Road meshes per chunk, bent onto the planet (DESIGN §15.3, §15.7).
 *
 * Every piece of the flat build (see `flat.ts`) goes into the chunk its centre lies in. Per
 * chunk, the paving (asphalt, concrete, grass) becomes one mesh coloured per vertex, and the paint
 * (white and yellow) another, so paint can be hidden at a distance on its own. Every vertex also says
 * what ground it is, where on it, and how much light reaches it (`ground.ts`). Each is subdivided
 * flat until no edge is longer than `maxEdge` (`refine.ts`), every vertex is mapped through
 * `chartToLocal`, and the normals are recomputed on the bent surface.
 *
 * The output is plain typed arrays in planet-local metres, so it can be made in a Worker and
 * transferred; `view.ts` turns it into meshes.
 */
import { chartToLocal } from '../chart';
import type { MaterialKey } from '../../vendor/roads/model/Profile';
import { GROUND, KERB_COLOR, LAWN_COLOR, type GroundKind, type Rgb } from './ground';
import type { GroundLight } from './light';
import { refineMesh, type FlatMesh } from './refine';
import { remeshFlat } from './mesher';
import type { FlatPiece } from './flat';

/** Square chunks over the city: `size` chart metres a side, from −CHUNK_REACH to CHUNK_REACH. */
export interface ChunkGrid {
  size: number;
}

export const DEFAULT_CHUNK_GRID: ChunkGrid = { size: 140 };

/** Chunks cover the chart this far from the city's centre each way: the whole city. */
export const CHUNK_REACH = 700;

/** Chunks along each side of the grid. */
export function chunksPerSide(grid: ChunkGrid): number {
  return Math.ceil((2 * CHUNK_REACH) / grid.size);
}

export interface MeshArrays {
  /** Planet-local metres. */
  positions: Float32Array;
  /** Unit normals, packed into signed bytes (normalised attribute). */
  normals: Int8Array;
  /** RGB per vertex, unsigned bytes (normalised attribute). */
  colors: Uint8Array;
  /** Metres along and across the ground's own pattern, per vertex. */
  at: Float32Array;
  /** Per vertex: the ground's kind (`GROUND`), lamplight, open sky, and the piece's seed. */
  ground: Uint8Array;
  index: Uint16Array | Uint32Array;
  /** Bounding sphere in planet-local metres: centre x, y, z and radius. */
  bounds: [number, number, number, number];
}

export interface RoadChunkData {
  /** ix · chunksPerSide + iz. */
  index: number;
  ix: number;
  iz: number;
  /** Chart x and z of the chunk's north-west corner, and its side. */
  x0: number;
  z0: number;
  size: number;
  surface: MeshArrays | null;
  paint: MeshArrays | null;
}

export interface ChunkBuildOptions {
  grid?: ChunkGrid;
  /** Longest edge the paving keeps when it is bent, m (DESIGN §15.3: 2.5). */
  maxEdge?: number;
  /**
   * The same for paint, which floats 12 mm proud of the road and so may be coarser: 5 m by
   * default, whose chord sags 4.5 mm, so paint never sinks into the paving (DESIGN §15.7 hides it
   * beyond 250 m, where it would start to fight in depth).
   */
  paintMaxEdge?: number;
  /** What a road piece is made of and how it lies (none: plain asphalt and concrete). */
  groundOf?: (piece: FlatPiece) => PieceGround | null;
  /** Lamplight and shade over the whole city (none: open and unlit). */
  light?: GroundLight;
}

/** What a road piece is made of. */
export interface PieceGround {
  carriageway: GroundKind;
  footway: GroundKind;
  footColor: Rgb;
  /** Half the carriageway's width, where the kerb starts; null at a junction, whose kerbs turn. */
  half: number | null;
  /** Along and across the piece at a point of its own (unmoved) geometry, m. */
  at(x: number, z: number, out: [number, number]): void;
  /** Picks among the pattern's variations, 0…255. */
  seed: number;
}

export interface ChunkStats {
  chunks: number;
  surfaceTriangles: number;
  paintTriangles: number;
  surfaceVertices: number;
  paintVertices: number;
  maxChunkTriangles: number;
  refineMs: number;
  bendMs: number;
}

const SURFACE: MaterialKey[] = ['asphalt', 'concrete', 'grass'];
const PAINT: MaterialKey[] = ['paintWhite', 'paintYellow'];

/** The ground's own colours before its pattern (sRGB). */
export const ROAD_COLORS: Record<MaterialKey, Rgb> = {
  asphalt: [74, 70, 75],
  concrete: [176, 164, 146],
  grass: LAWN_COLOR,
  paintWhite: [222, 217, 204],
  paintYellow: [214, 172, 78],
};
const KERB_WIDTH = 0.3;

export function chunkOf(grid: ChunkGrid, x: number, z: number): { ix: number; iz: number } {
  const n = chunksPerSide(grid);
  const clamp = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v + CHUNK_REACH) / grid.size)));
  return { ix: clamp(x), iz: clamp(z) };
}

/**
 * Extra geometry to add to the chunks besides the road pieces (park lawns and paths, the
 * boulevard's planted median): flat chart triangles under a material, placed by a centre.
 */
export interface ExtraPiece {
  cx: number;
  cz: number;
  material: MaterialKey;
  mesh: FlatMesh;
  /** A flat polygon (one loop) better re-meshed whole than refined (a lawn). */
  remesh?: boolean;
  /** Already cut as finely as it needs to be (a yard's grid). */
  refined?: boolean;
  /** What it is, if not what its material usually is; the pattern lies along `dir` from `origin`. */
  ground?: { kind: GroundKind; color: Rgb; seed: number; origin: [number, number]; dir: [number, number] };
}

export function buildRoadChunks(
  pieces: readonly FlatPiece[],
  extras: readonly ExtraPiece[],
  options: ChunkBuildOptions = {},
): { chunks: RoadChunkData[]; stats: ChunkStats } {
  const grid = options.grid ?? DEFAULT_CHUNK_GRID;
  const maxEdge = options.maxEdge ?? 2.5;
  const paintMaxEdge = options.paintMaxEdge ?? 5;
  const bands = chunksPerSide(grid);
  const stats: ChunkStats = {
    chunks: 0,
    surfaceTriangles: 0,
    paintTriangles: 0,
    surfaceVertices: 0,
    paintVertices: 0,
    maxChunkTriangles: 0,
    refineMs: 0,
    bendMs: 0,
  };

  // Refine every piece's geometry once: a repeated junction reuses the refined template, moved.
  const t0 = now();
  const refined = new Map<string, Map<MaterialKey, Refined>>();
  const refineBuckets = (piece: FlatPiece, ground: PieceGround | null): Map<MaterialKey, Refined> => {
    let byMat = refined.get(piece.template);
    if (byMat) return byMat;
    byMat = new Map();
    for (const [material, gb] of piece.buckets) {
      if (gb.triangles.length === 0) continue;
      const limit = PAINT.includes(material) ? paintMaxEdge : maxEdge;
      const flat = { positions: gb.positions.slice(), indices: gb.triangles.slice() };
      // A junction's apron is a fan from the node: re-meshed whole rather than refined wedge by wedge.
      const remeshed = piece.kind === 'junction' && material === 'asphalt' ? remeshFlat(flat, limit) : null;
      const mesh = remeshed ?? refineMesh(flat, limit);
      const kerb = material === 'concrete' ? kerbVertices(mesh, ground) : null;
      byMat.set(material, { mesh, at: layOut(mesh, ground), kerb });
    }
    refined.set(piece.template, byMat);
    return byMat;
  };

  // Gather each chunk's parts by material.
  const gathered = new Map<number, Map<MaterialKey, Part[]>>();
  const into = (cx: number, cz: number, material: MaterialKey, part: Part) => {
    const { ix, iz } = chunkOf(grid, cx, cz);
    const key = ix * bands + iz;
    let byMat = gathered.get(key);
    if (!byMat) gathered.set(key, (byMat = new Map()));
    let list = byMat.get(material);
    if (!list) byMat.set(material, (list = []));
    list.push(part);
  };
  for (const piece of pieces) {
    const dx = piece.offset ? piece.offset[0] : 0;
    const dz = piece.offset ? piece.offset[1] : 0;
    const ground = options.groundOf?.(piece) ?? null;
    for (const [material, r] of refineBuckets(piece, ground)) {
      const kind = !ground || PAINT.includes(material) || material === 'grass' ? KIND_OF[material] : material === 'asphalt' ? ground.carriageway : ground.footway;
      const color = ground && material === 'concrete' ? ground.footColor : ROAD_COLORS[material];
      into(piece.cx, piece.cz, material, { ...r, dx, dz, kind, color, seed: ground?.seed ?? 0 });
    }
  }
  for (const e of extras) {
    const limit = PAINT.includes(e.material) ? paintMaxEdge : maxEdge;
    const flat = { positions: e.mesh.positions.slice(), indices: e.mesh.indices.slice() };
    const mesh = e.refined ? flat : ((e.remesh ? remeshFlat(flat, limit) : null) ?? refineMesh(flat, limit));
    const g = e.ground;
    const at = new Float32Array((mesh.positions.length / 3) * 2);
    const [ox, oz] = g?.origin ?? ORIGIN;
    const [ux, uz] = g?.dir ?? EAST;
    for (let v = 0, k = 0; v < mesh.positions.length; v += 3, k += 2) {
      const x = mesh.positions[v] - ox, z = mesh.positions[v + 2] - oz;
      at[k] = x * ux + z * uz;
      at[k + 1] = z * ux - x * uz;
    }
    into(e.cx, e.cz, e.material, { mesh, at, kerb: null, dx: 0, dz: 0, kind: g?.kind ?? KIND_OF[e.material], color: g?.color ?? ROAD_COLORS[e.material], seed: g?.seed ?? 0 });
  }
  stats.refineMs = now() - t0;

  const chunks: RoadChunkData[] = [];
  const t1 = now();
  for (const key of [...gathered.keys()].sort((a, b) => a - b)) {
    const byMat = gathered.get(key)!;
    const ix = Math.floor(key / bands);
    const iz = key - ix * bands;
    const surface = assemble(byMat, SURFACE, options.light);
    const paint = assemble(byMat, PAINT, options.light);
    const sTris = surface ? surface.index.length / 3 : 0;
    const pTris = paint ? paint.index.length / 3 : 0;
    stats.surfaceTriangles += sTris;
    stats.paintTriangles += pTris;
    stats.surfaceVertices += surface ? surface.positions.length / 3 : 0;
    stats.paintVertices += paint ? paint.positions.length / 3 : 0;
    stats.maxChunkTriangles = Math.max(stats.maxChunkTriangles, sTris + pTris);
    chunks.push({ index: key, ix, iz, x0: ix * grid.size - CHUNK_REACH, z0: iz * grid.size - CHUNK_REACH, size: grid.size, surface, paint });
  }
  stats.bendMs = now() - t1;
  stats.chunks = chunks.length;
  return { chunks, stats };
}

const KIND_OF: Record<MaterialKey, GroundKind> = {
  asphalt: GROUND.asphalt,
  concrete: GROUND.flags,
  grass: GROUND.lawn,
  paintWhite: GROUND.paint,
  paintYellow: GROUND.paint,
};
const ORIGIN: [number, number] = [0, 0];
const EAST: [number, number] = [1, 0];

/** A piece's geometry once refined: where each vertex lies on its pattern, and which are kerbstones. */
interface Refined {
  mesh: FlatMesh;
  at: Float32Array;
  kerb: Uint8Array | null;
}

interface Part extends Refined {
  dx: number;
  dz: number;
  kind: GroundKind;
  color: Rgb;
  seed: number;
}

/** Where every vertex lies on the piece's own pattern. */
function layOut(mesh: FlatMesh, ground: PieceGround | null): Float32Array {
  const p = mesh.positions;
  const at = new Float32Array((p.length / 3) * 2);
  const out: [number, number] = [0, 0];
  for (let v = 0, k = 0; v < p.length; v += 3, k += 2) {
    if (ground) ground.at(p[v], p[v + 2], out);
    else {
      out[0] = p[v];
      out[1] = p[v + 2];
    }
    at[k] = out[0];
    at[k + 1] = out[1];
  }
  return at;
}

/**
 * The kerb's vertices among the footways'. Along a road the kerb is known by its distance from the
 * middle; round a junction's corner by its shape: a ribbon as wide as a kerbstone. Strips never share
 * vertices, so a triangle speaks for its corners.
 */
function kerbVertices(mesh: FlatMesh, ground: PieceGround | null): Uint8Array {
  const p = mesh.positions;
  const t = mesh.indices;
  const kerb = new Uint8Array(p.length / 3);
  const out: [number, number] = [0, 0];
  const across = (v: number): number => {
    ground!.at(p[v * 3], p[v * 3 + 2], out);
    return Math.abs(out[1]);
  };
  const half = ground?.half ?? null;
  for (let k = 0; k < t.length; k += 3) {
    const a = t[k], b = t[k + 1], c = t[k + 2];
    let is: boolean;
    if (half !== null) is = Math.max(across(a), across(b), across(c)) < half + KERB_WIDTH + 0.03;
    else {
      const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
      const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
      const wx = vx - ux, wy = vy - uy, wz = vz - uz;
      const twice = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      const longest = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz));
      is = longest > 0.05 && twice / longest < KERB_WIDTH + 0.03;
    }
    if (is) kerb[a] = kerb[b] = kerb[c] = 1;
  }
  return kerb;
}

/** Colour, bend and pack the given materials of one chunk into one mesh. */
function assemble(byMat: Map<MaterialKey, Part[]>, materials: MaterialKey[], light: GroundLight | undefined): MeshArrays | null {
  let vertexCount = 0;
  let indexCount = 0;
  for (const material of materials) {
    for (const part of byMat.get(material) ?? []) {
      vertexCount += part.mesh.positions.length / 3;
      indexCount += part.mesh.indices.length;
    }
  }
  if (indexCount === 0) return null;

  const positions = new Float32Array(vertexCount * 3);
  const colors = new Uint8Array(vertexCount * 3);
  const at = new Float32Array(vertexCount * 2);
  const ground = new Uint8Array(vertexCount * 4);
  const shade = { light: 0, sky: 1 };
  const index = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  const bent = new Float64Array(vertexCount * 3);
  const out = { x: 0, y: 0, z: 0 };

  let v = 0;
  let i = 0;
  for (const material of materials) {
    for (const { mesh, at: lies, kerb, dx, dz, kind, color, seed } of byMat.get(material) ?? []) {
      const base = v;
      const p = mesh.positions;
      for (let k = 0, n = 0; k < p.length; k += 3, n++) {
        const x = p[k] + dx;
        const z = p[k + 2] + dz;
        chartToLocal(x, p[k + 1], z, out);
        const o = v * 3;
        bent[o] = out.x;
        bent[o + 1] = out.y;
        bent[o + 2] = out.z;
        const isKerb = kerb !== null && kerb[n] === 1;
        const c = isKerb ? KERB_COLOR : color;
        colors[o] = c[0];
        colors[o + 1] = c[1];
        colors[o + 2] = c[2];
        at[v * 2] = lies[n * 2];
        at[v * 2 + 1] = lies[n * 2 + 1];
        if (light) light.at(x, z, shade);
        ground[v * 4] = isKerb ? GROUND.kerb : kind;
        ground[v * 4 + 1] = Math.round(shade.light * 255);
        ground[v * 4 + 2] = Math.round(shade.sky * 255);
        ground[v * 4 + 3] = seed;
        v++;
      }
      const t = mesh.indices;
      for (let k = 0; k < t.length; k++) index[i++] = t[k] + base;
    }
  }

  // Normals from the bent surface: area-weighted face normals, summed per vertex. Strips never
  // share vertices, so kerb lips and material edges stay hard.
  const acc = new Float64Array(vertexCount * 3);
  for (let k = 0; k < index.length; k += 3) {
    const a = index[k] * 3;
    const b = index[k + 1] * 3;
    const c = index[k + 2] * 3;
    const ux = bent[b] - bent[a], uy = bent[b + 1] - bent[a + 1], uz = bent[b + 2] - bent[a + 2];
    const wx = bent[c] - bent[a], wy = bent[c + 1] - bent[a + 1], wz = bent[c + 2] - bent[a + 2];
    const nx = uy * wz - uz * wy;
    const ny = uz * wx - ux * wz;
    const nz = ux * wy - uy * wx;
    acc[a] += nx; acc[a + 1] += ny; acc[a + 2] += nz;
    acc[b] += nx; acc[b + 1] += ny; acc[b + 2] += nz;
    acc[c] += nx; acc[c + 1] += ny; acc[c + 2] += nz;
  }
  const normals = new Int8Array(vertexCount * 3);
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let k = 0; k < vertexCount; k++) {
    let nx = acc[k * 3], ny = acc[k * 3 + 1], nz = acc[k * 3 + 2];
    let len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) {
      // A vertex no triangle uses: point it up, away from the planet's centre.
      nx = bent[k * 3]; ny = bent[k * 3 + 1]; nz = bent[k * 3 + 2];
      len = Math.hypot(nx, ny, nz);
    }
    normals[k * 3] = Math.round((nx / len) * 127);
    normals[k * 3 + 1] = Math.round((ny / len) * 127);
    normals[k * 3 + 2] = Math.round((nz / len) * 127);
    const x = bent[k * 3], y = bent[k * 3 + 1], z = bent[k * 3 + 2];
    positions[k * 3] = x;
    positions[k * 3 + 1] = y;
    positions[k * 3 + 2] = z;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  let r2 = 0;
  for (let k = 0; k < vertexCount; k++) {
    const ddx = positions[k * 3] - cx, ddy = positions[k * 3 + 1] - cy, ddz = positions[k * 3 + 2] - cz;
    const d = ddx * ddx + ddy * ddy + ddz * ddz;
    if (d > r2) r2 = d;
  }
  return { positions, normals, colors, at, ground, index, bounds: [cx, cy, cz, Math.sqrt(r2) + 0.01] };
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
