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
import type { DistrictId } from '../../contracts/city';
import { mixSeed } from '../../core/rng';
import { planYards } from '../dressing/yards';
import { districtAt, type CityPlan } from '../layout/index';
import { ROAD_CLASSES, halfCarriageway } from '../layout/params';
import { buildRoadChunks, type ChunkBuildOptions, type ChunkStats, type PieceGround, type RoadChunkData } from './chunks';
import { buildMedianPieces, buildParkPieces, type MedianStrip, type ParkGeometry } from './extras';
import { segmentOf, type FlatPiece, type FlatRoads } from './flat';
import { LAMP_REACH, placeFurniture, type FurnitureData } from './furniture';
import { CARRIAGEWAY, FOOTWAY, GROUND } from './ground';
import { GroundLight } from './light';
import { buildYardPieces, cityYards, paveSquare, wallSpans } from './yards';

export interface CityRoads {
  chunks: RoadChunkData[];
  furniture: FurnitureData;
  parks: ParkGeometry[];
  medians: MedianStrip[];
  /** Lamplight and shade, for the far build (far.ts). */
  light: GroundLight;
  stats: ChunkStats & { lamps: number; trees: number; buildMs: number };
}

/** Side of the squares yards are laid in, m: fine enough for the light and shade their corners carry. */
const YARD_CELL = 4;

export function buildCityRoads(city: CityPlan, options: ChunkBuildOptions = {}): CityRoads {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const park = buildParkPieces(city);
  const median = buildMedianPieces(city);
  const yards = cityYards(city);
  const walls = wallSpans(city.layout);
  const light = new GroundLight(walls);
  const squares = planYards(yards, city.layout, walls, city.seed);
  paveSquare(yards, squares);
  const furniture = placeFurniture(city, park.parks, median.medians, yards, light, squares);
  light.addLamps(furniture.lamps.map((l) => ({ x: l.x + l.dx * LAMP_REACH, z: l.z + l.dz * LAMP_REACH, glow: l.glow })));
  const { chunks, stats } = buildRoadChunks(city.flat.pieces, [...buildYardPieces(yards, YARD_CELL), ...park.pieces, ...median.pieces], {
    groundOf: groundOf(city, city.flat),
    light,
    ...options,
  });
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    chunks,
    furniture,
    parks: park.parks,
    medians: median.medians,
    light,
    stats: { ...stats, lamps: furniture.lamps.length, trees: furniture.trees.length, buildMs: t1 - t0 },
  };
}

/**
 * What every road piece of a flat build is made of (`chunks.ts`): its class's carriageway and its district's
 * footways, laid along the road, or along a junction's first arm.
 */
export function groundOf(city: CityPlan, flat: FlatRoads): (piece: FlatPiece) => PieceGround | null {
  const junctions = new Map(flat.graph.junctions.map((j) => [j.id, j]));
  return (piece) => {
    const district: DistrictId = districtAt(city.layout, piece.cx, piece.cz) ?? 'midtown';
    const foot = FOOTWAY[district];
    const seed = mixSeed(Math.round(piece.cx * 10), Math.round(piece.cz * 10)) & 255;
    const seg = piece.kind === 'edge' ? segmentOf(flat, piece) : null;
    const cls = piece.splineId ? city.network.records.get(piece.splineId)?.cls : undefined;
    if (seg && cls) {
      const pts = seg.segment.frames.map((f) => [f.position.x, f.position.z] as [number, number]);
      return { carriageway: CARRIAGEWAY[cls], footway: foot.kind, footColor: foot.color, half: halfCarriageway(ROAD_CLASSES[cls]), at: along(pts), seed };
    }
    // A junction's geometry is its template's: laid out round the template's own middle.
    const j = junctions.get(piece.template);
    if (!j) return null;
    const { x: cx, z: cz } = j.center;
    const h = j.arms[0].heading;
    const l = Math.hypot(h.x, h.z) || 1;
    const ux = h.x / l, uz = h.z / l;
    return {
      carriageway: GROUND.asphalt,
      footway: foot.kind,
      footColor: foot.color,
      half: null,
      at: (x, z, out) => {
        out[0] = (x - cx) * ux + (z - cz) * uz;
        out[1] = (z - cz) * ux - (x - cx) * uz;
      },
      seed,
    };
  };
}

/** Distance along a road's middle and across it: straight by formula, bent by the nearest stretch. */
function along(pts: [number, number][]): (x: number, z: number, out: [number, number]) => void {
  const [ax, az] = pts[0];
  const [bx, bz] = pts[pts.length - 1];
  const l = Math.hypot(bx - ax, bz - az) || 1;
  const ux = (bx - ax) / l, uz = (bz - az) / l;
  const bend = Math.max(...pts.map(([x, z]) => Math.abs((z - az) * ux - (x - ax) * uz)));
  if (bend < 0.05) {
    return (x, z, out) => {
      out[0] = (x - ax) * ux + (z - az) * uz;
      out[1] = (z - az) * ux - (x - ax) * uz;
    };
  }
  const run = [0];
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return (x, z, out) => {
    let best = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) {
      const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1];
      const len = run[i + 1] - run[i];
      if (len < 1e-6) continue;
      const ex = x - pts[i][0], ez = z - pts[i][1];
      let s = (ex * dx + ez * dz) / len;
      if (i > 0) s = Math.max(0, s);
      if (i + 2 < pts.length) s = Math.min(len, s);
      const px = ex - (dx / len) * s, pz = ez - (dz / len) * s;
      const d = px * px + pz * pz;
      if (d >= best) continue;
      best = d;
      out[0] = run[i] + s;
      out[1] = Math.sqrt(d) * Math.sign((ez * dx - ex * dz) / len || 1);
    }
  };
}

export { RoadsView, createRoadMaterials, chunkGeometry, type RoadMaterials } from './view';
export { FurnitureView, cityCrowns, crownColliders, furnitureColliders, treeAnchors, trunkColliders, TREE_ID_BASE, type FurnitureData, type LampPlacement, type TreePlacement } from './furniture';
export { cityYards, type Yard } from './yards';
export { DEFAULT_CHUNK_GRID, type ChunkGrid, type RoadChunkData, type MeshArrays, type ChunkBuildOptions } from './chunks';
