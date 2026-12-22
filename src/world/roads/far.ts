/**
 * The roads for views from altitude (DESIGN §15.7, §16; PLAN §8: "the road generator's coarser draft
 * build for distant chunks"). From the menu's orbit or high in the dive the city's roads are thin
 * grey lines, yet the street-level meshes (2.5 m cells, kerb faces, paint) put about 300k triangles
 * and forty draws into such a view.
 *
 * The far build is the road generator's own draft build (the network's resolution relaxed threefold,
 * as its editor does mid-drag) with longer station runs, keeping only what can be seen from above:
 * the paving's upward faces (no kerb faces, no slab sides, no paint), refined only as far as bending
 * onto the 700 m sphere needs (14 m: chords sag 3.5 cm, inside the 5 cm the terrain lies under the
 * city), on the street-level chunks' grid, so each chunk has a far twin to swap to beyond a few
 * hundred metres. The sim never sees it.
 */
import type { CityPlan } from '../layout/index';
import type { MaterialKey } from '../../vendor/roads/model/Profile';
import { setMaxStationRun } from '../../vendor/roads/mesh/sweep';
import { DEFAULT_CHUNK_GRID, buildRoadChunks, type ChunkStats, type RoadChunkData } from './chunks';
import { buildMedianPieces, buildParkPieces } from './extras';
import type { GroundLight } from './light';
import { buildFlatRoads, type FlatPiece, type FlatRoads } from './flat';
import { groundOf } from './index';
import { buildYardPieces, cityYards } from './yards';

/** The draft's resolution relaxation (the road generator's DRAFT_SEGMENT_SCALE and _ANGLE_SCALE). */
const DRAFT_SCALE = 3;
/** Longest station run (m) in the far build, and the longest edge it is refined to before bending. */
const FAR_STATION_RUN = 25;
const FAR_MAX_EDGE = 14;
const PAINT: readonly MaterialKey[] = ['paintWhite', 'paintYellow'];

export function buildFarRoads(city: CityPlan, light?: GroundLight): { chunks: RoadChunkData[]; stats: ChunkStats & { buildMs: number } } {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const network = city.network.network;
  const settings = network.settings;
  network.settings = {
    ...settings,
    resolution: { maxSegmentLength: settings.resolution.maxSegmentLength * DRAFT_SCALE, maxAngleDeg: settings.resolution.maxAngleDeg * DRAFT_SCALE },
  };
  const previousRun = setMaxStationRun(FAR_STATION_RUN);
  let flat: FlatRoads;
  try {
    flat = buildFlatRoads(network);
  } finally {
    setMaxStationRun(previousRun);
    network.settings = settings;
  }
  const pieces: FlatPiece[] = flat.pieces;
  for (const p of pieces) keepUpwardPaving(p);
  const park = buildParkPieces(city);
  const median = buildMedianPieces(city);
  const yards = buildYardPieces(cityYards(city), FAR_MAX_EDGE * 0.7);
  const { chunks, stats } = buildRoadChunks(pieces, [...yards, ...park.pieces, ...median.pieces], {
    grid: DEFAULT_CHUNK_GRID,
    maxEdge: FAR_MAX_EDGE,
    paintMaxEdge: FAR_MAX_EDGE,
    groundOf: groundOf(city, flat),
    light,
  });
  for (const c of chunks) c.paint = null;
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { chunks, stats: { ...stats, paintTriangles: 0, paintVertices: 0, buildMs: t1 - t0 } };
}

/**
 * Drop a piece's paint and every triangle of its paving that does not face up (kerb faces, the slab's
 * sides and underside): invisible from above, and a third of the paving. Repeated pieces share their
 * buckets with the piece they copy, which is filtered once.
 */
const filtered = new WeakSet<object>();
function keepUpwardPaving(p: FlatPiece): void {
  if (filtered.has(p.buckets)) return;
  filtered.add(p.buckets);
  for (const material of PAINT) p.buckets.delete(material);
  for (const [, gb] of p.buckets) {
    const P = gb.positions;
    // The builder's own index array, filtered in place (the far build's pieces are its alone).
    const T = gb.triangles as number[];
    let n = 0;
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const ny = uz * vx - ux * vz;
      const l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
      if (l === 0 || ny / l < 0.5) continue;
      T[n++] = T[t];
      T[n++] = T[t + 1];
      T[n++] = T[t + 2];
    }
    T.length = n;
  }
}
