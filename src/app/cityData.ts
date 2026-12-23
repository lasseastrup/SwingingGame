/**
 * What the city worker (`cityWorker.ts`) and the main thread exchange: the layout first, then the
 * road chunks and street furniture. Plain data and typed arrays only.
 */
import type { CityLayout } from '../contracts/city';
import type { CityRoads, FurnitureData, RoadChunkData } from '../world/roads/index';

export interface CityRoadsData {
  chunks: RoadChunkData[];
  furniture: FurnitureData;
  stats: CityRoads['stats'];
}

export interface CityWorkerRequest {
  seed: number;
}

export type CityWorkerReply =
  | { type: 'layout'; layout: CityLayout; ms: number }
  | { type: 'roads'; roads: CityRoadsData; ms: number }
  /** The roads for views from altitude (world/roads/far.ts), after the city's own. */
  | { type: 'far'; chunks: RoadChunkData[]; ms: number }
  | { type: 'error'; message: string };

/** Every buffer behind the road chunks' typed arrays (and the squares' colliders), once each, to hand over without copying. */
export function roadTransfers(roads: { chunks: RoadChunkData[]; furniture?: FurnitureData }): Transferable[] {
  const out = new Set<ArrayBuffer>();
  const solids = roads.furniture?.solids;
  if (solids) for (const a of [solids.position, solids.index, solids.objectId]) out.add(a.buffer as ArrayBuffer);
  for (const c of roads.chunks) {
    for (const m of [c.surface, c.paint]) {
      if (!m) continue;
      for (const a of [m.positions, m.normals, m.colors, m.at, m.ground, m.index]) if (a.buffer instanceof ArrayBuffer) out.add(a.buffer);
    }
  }
  return [...out];
}
