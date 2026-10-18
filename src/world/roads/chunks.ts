/**
 * Road meshes per chunk, bent onto the planet (DESIGN §15.3, §15.7).
 *
 * Every piece of the flat build (see `flat.ts`) goes into the chunk its centre lies in. Per
 * chunk, the paving (asphalt, concrete, grass) becomes one mesh coloured per vertex, and the paint
 * (white and yellow) another, so paint can be hidden at a distance on its own. Each is subdivided
 * flat until no edge is longer than `maxEdge` (`refine.ts`), every vertex is mapped through
 * `chartToLocal`, and the normals are recomputed on the bent surface.
 *
 * The output is plain typed arrays in planet-local metres, so it can be made in a Worker and
 * transferred; `view.ts` turns it into meshes.
 */
import { chartToLocal } from '../chart';
import type { MaterialKey } from '../../vendor/roads/model/Profile';
import type { DistrictId } from '../../contracts/city';
import { mixSeed } from '../../core/rng';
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
  seed?: number;
  /** The district at a chart point, for the footways' tint (none: no tint). */
  districtOf?: (x: number, z: number) => DistrictId | null;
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

/** Flat colours: a stylised palette for a low-poly planet (linear-ish sRGB bytes). */
export const ROAD_COLORS: Record<MaterialKey, [number, number, number]> = {
  asphalt: [74, 77, 84],
  concrete: [186, 181, 170],
  grass: [104, 150, 78],
  paintWhite: [236, 236, 228],
  paintYellow: [228, 178, 52],
};

/** A gentle tint on the footways per district, so each district reads a little differently. */
const DISTRICT_PAVING: Record<DistrictId, [number, number, number]> = {
  downtown: [0.98, 1.0, 1.04],
  park: [1.0, 1.0, 0.97],
  midtown: [1.0, 0.99, 0.97],
  residential: [1.02, 0.99, 0.95],
  harbour: [0.93, 0.95, 0.98],
  oldtown: [1.05, 0.97, 0.88],
};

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
}

export function buildRoadChunks(
  pieces: readonly FlatPiece[],
  extras: readonly ExtraPiece[],
  options: ChunkBuildOptions = {},
): { chunks: RoadChunkData[]; stats: ChunkStats } {
  const grid = options.grid ?? DEFAULT_CHUNK_GRID;
  const maxEdge = options.maxEdge ?? 2.5;
  const paintMaxEdge = options.paintMaxEdge ?? 5;
  const seed = options.seed ?? 1;
  const bands = chunksPerSide(grid);
  const districtOf = options.districtOf ?? (() => null);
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
  const refined = new Map<string, Map<MaterialKey, FlatMesh>>();
  const refineBuckets = (piece: FlatPiece): Map<MaterialKey, FlatMesh> => {
    let byMat = refined.get(piece.template);
    if (byMat) return byMat;
    byMat = new Map();
    for (const [material, gb] of piece.buckets) {
      if (gb.triangles.length === 0) continue;
      const limit = PAINT.includes(material) ? paintMaxEdge : maxEdge;
      const flat = { positions: gb.positions.slice(), indices: gb.triangles.slice() };
      // A junction's apron is a fan from the node: re-meshed whole rather than refined wedge by wedge.
      const remeshed = piece.kind === 'junction' && material === 'asphalt' ? remeshFlat(flat, limit) : null;
      byMat.set(material, remeshed ?? refineMesh(flat, limit));
    }
    refined.set(piece.template, byMat);
    return byMat;
  };

  // Gather each chunk's parts by material.
  const gathered = new Map<number, Map<MaterialKey, Part[]>>();
  const into = (cx: number, cz: number, material: MaterialKey, mesh: FlatMesh, dx: number, dz: number) => {
    const { ix, iz } = chunkOf(grid, cx, cz);
    const key = ix * bands + iz;
    let byMat = gathered.get(key);
    if (!byMat) gathered.set(key, (byMat = new Map()));
    let list = byMat.get(material);
    if (!list) byMat.set(material, (list = []));
    list.push({ mesh, dx, dz, district: districtOf(cx, cz) });
  };
  for (const piece of pieces) {
    const dx = piece.offset ? piece.offset[0] : 0;
    const dz = piece.offset ? piece.offset[1] : 0;
    for (const [material, mesh] of refineBuckets(piece)) into(piece.cx, piece.cz, material, mesh, dx, dz);
  }
  for (const e of extras) {
    const limit = PAINT.includes(e.material) ? paintMaxEdge : maxEdge;
    const flat = { positions: e.mesh.positions.slice(), indices: e.mesh.indices.slice() };
    into(e.cx, e.cz, e.material, (e.remesh ? remeshFlat(flat, limit) : null) ?? refineMesh(flat, limit), 0, 0);
  }
  stats.refineMs = now() - t0;

  const chunks: RoadChunkData[] = [];
  const t1 = now();
  for (const key of [...gathered.keys()].sort((a, b) => a - b)) {
    const byMat = gathered.get(key)!;
    const ix = Math.floor(key / bands);
    const iz = key - ix * bands;
    const surface = assemble(byMat, SURFACE, seed);
    const paint = assemble(byMat, PAINT, seed);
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

interface Part {
  mesh: FlatMesh;
  dx: number;
  dz: number;
  district: DistrictId | null;
}

/** Colour, bend and pack the given materials of one chunk into one mesh. */
function assemble(byMat: Map<MaterialKey, Part[]>, materials: MaterialKey[], seed: number): MeshArrays | null {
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
  const index = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  const bent = new Float64Array(vertexCount * 3);
  const out = { x: 0, y: 0, z: 0 };

  let v = 0;
  let i = 0;
  for (const material of materials) {
    const col = ROAD_COLORS[material];
    const amp = material === 'asphalt' ? 0.1 : 0.06;
    const concrete = material === 'concrete';
    for (const { mesh, dx, dz, district } of byMat.get(material) ?? []) {
      const base = v;
      const p = mesh.positions;
      // Footways take a little of their district's colour (a piece lies in one district).
      const tint = concrete && district ? DISTRICT_PAVING[district] : ONE;
      const r = col[0] * tint[0], g = col[1] * tint[1], b = col[2] * tint[2];
      for (let k = 0; k < p.length; k += 3) {
        const x = p[k] + dx;
        const y = p[k + 1];
        const z = p[k + 2] + dz;
        chartToLocal(x, y, z, out);
        const o = v * 3;
        bent[o] = out.x;
        bent[o + 1] = out.y;
        bent[o + 2] = out.z;
        // A little per-vertex variation, hashed from where the vertex is so coincident vertices of
        // neighbouring strips agree and no seam shows.
        const n = 1 + (hash01(x, z, seed) - 0.5) * amp;
        colors[o] = clampByte(r * n);
        colors[o + 1] = clampByte(g * n);
        colors[o + 2] = clampByte(b * n);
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
  return { positions, normals, colors, index, bounds: [cx, cy, cz, Math.sqrt(r2) + 0.01] };
}

const ONE: [number, number, number] = [1, 1, 1];

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** A hash of a chart position (to the centimetre) in [0, 1). */
function hash01(x: number, z: number, seed: number): number {
  const xi = Math.round(x * 100) | 0;
  const zi = Math.round(z * 100) | 0;
  return mixSeed(mixSeed(seed, xi), zi) / 4294967296;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
