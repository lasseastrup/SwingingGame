/**
 * The city's roads, ready to draw (workstream B, DESIGN §9.3, §15.3, §15.7). See
 * `src/world/layout/README.md` for the whole pipeline.
 *
 * ```ts
 * const city = generateCityPlan(seed);          // layout + road network + flat road pieces
 * const roads = buildCityRoads(city);           // bent chunks, furniture placements (pure data)
 * const view = new RoadsView(roads.chunks);      // meshes; call view.update(cameraPosition)
 * const furniture = new FurnitureView(roads.furniture);
 * ```
 *
 * Everything up to the views is plain data and typed arrays: it can be built in a Worker and the
 * arrays transferred.
 */
import { districtAt, type CityPlan } from '../layout/index';
import { buildRoadChunks, type ChunkBuildOptions, type ChunkStats, type RoadChunkData } from './chunks';
import { buildMedianPieces, buildParkPieces, type MedianStrip, type ParkGeometry } from './extras';
import { placeFurniture, type FurnitureData } from './furniture';

export interface CityRoads {
  chunks: RoadChunkData[];
  furniture: FurnitureData;
  parks: ParkGeometry[];
  medians: MedianStrip[];
  stats: ChunkStats & { lamps: number; trees: number; buildMs: number };
}

export function buildCityRoads(city: CityPlan, options: ChunkBuildOptions = {}): CityRoads {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const park = buildParkPieces(city);
  const median = buildMedianPieces(city);
  const districtOf = (x: number, z: number) => districtAt(city.layout, x, z);
  const { chunks, stats } = buildRoadChunks(city.flat.pieces, [...park.pieces, ...median.pieces], { seed: city.seed, districtOf, ...options });
  const furniture = placeFurniture(city, park.parks, median.medians);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    chunks,
    furniture,
    parks: park.parks,
    medians: median.medians,
    stats: { ...stats, lamps: furniture.lamps.length, trees: furniture.trees.length, buildMs: t1 - t0 },
  };
}

export { RoadsView, createRoadMaterials, chunkGeometry, type RoadMaterials } from './view';
export { FurnitureView, treeAnchors, treeColliders, TREE_ID_BASE, type FurnitureData, type LampPlacement, type TreePlacement } from './furniture';
export { DEFAULT_CHUNK_GRID, type ChunkGrid, type RoadChunkData, type MeshArrays, type ChunkBuildOptions } from './chunks';
