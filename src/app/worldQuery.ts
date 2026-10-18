/**
 * The one `WorldQuery` the simulation sees (DESIGN §15.6), assembled from what each workstream
 * produces: the buildings' massings and anchors (C), the city's trees (B), and the planet's terrain
 * outside the city, its countryside trees, its ground and its sea (A). Engine-free, so the bots
 * build the same query in Node (`tools/scripts/realbots.mjs`).
 */
import type * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { StreetLine } from '../contracts/city';
import type { AnchorFeature } from '../contracts/world';
import { GROUND_RADIUS } from '../world/chart';
import { StreetIndex } from '../world/streets';
import type { BVHRequest, BVHResponse } from '../world/physics/bvhWorker';
import { StaticWorldQuery, cityGroundRay, colliderBVH, mergeColliders, type ColliderBVHData, type GroundFunction, type StaticWorldOptions } from '../world/physics/staticWorld';

export interface WorldParts {
  buildings: { colliders: THREE.BufferGeometry; anchors: AnchorFeature[] };
  cityTrees: { colliders: THREE.BufferGeometry; anchors: AnchorFeature[] };
  planet: {
    ground: GroundFunction;
    colliders: THREE.BufferGeometry[];
    anchors: AnchorFeature[];
    seaRadiusMetres: number;
    /** Whether a unit direction is inside the city's outline, on the analytic city ground. */
    inCity: (dx: number, dy: number, dz: number) => boolean;
  };
  /** The layout's street lines, for the swing's street steering (`WorldQuery.streetAt`). */
  streets: readonly StreetLine[];
}

export function buildWorldQuery(parts: WorldParts): StaticWorldQuery {
  return new StaticWorldQuery(queryOptions(parts));
}

/**
 * `buildWorldQuery` with its BVH built in a worker (world/physics/bvhWorker.ts): the same query to
 * the last bit, without the few hundred milliseconds the build takes on the main thread (it came as
 * the city arrived under the menu). Builds it here if there is no worker or the worker fails.
 */
export async function buildWorldQueryOffThread(parts: WorldParts): Promise<StaticWorldQuery> {
  const options = queryOptions(parts);
  const geometry = mergeColliders(options.colliders);
  let bvh: MeshBVH | null = null;
  if (geometry && typeof Worker !== 'undefined') {
    try {
      bvh = colliderBVH(geometry, await bvhInWorker(geometry));
    } catch (err) {
      console.warn('world query: the BVH worker failed, building on the main thread', err);
    }
  }
  if (geometry && !bvh) bvh = new MeshBVH(geometry);
  return new StaticWorldQuery({ ...options, prebuilt: { geometry, bvh } });
}

function queryOptions(parts: WorldParts): StaticWorldOptions {
  // Every producer numbers its objects in its own OBJECT_IDS range, so the aim's "same object"
  // checks never confuse a city tree with a countryside one.
  return {
    colliders: [parts.buildings.colliders, ...parts.planet.colliders, parts.cityTrees.colliders],
    anchors: [...parts.buildings.anchors, ...parts.cityTrees.anchors, ...parts.planet.anchors],
    ground: parts.planet.ground,
    // Rays meet the city ground only inside the city's outline, and the sea outside it; the
    // terrain beyond the city is among the colliders.
    groundSphereRadius: 0,
    groundRay: cityGroundRay(GROUND_RADIUS, parts.planet.inCity, parts.planet.seaRadiusMetres),
    streets: new StreetIndex(parts.streets),
  };
}

/** The merged colliders' BVH, built by a worker on copies of their positions and index. */
function bvhInWorker(geometry: THREE.BufferGeometry): Promise<ColliderBVHData> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../world/physics/bvhWorker.ts', import.meta.url), { type: 'module', name: 'bvh' });
    worker.onmessage = (e: MessageEvent<BVHResponse>) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data);
      else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    // Copies: the merged arrays may be a collider's own when there is only one.
    const position = (geometry.getAttribute('position').array as Float32Array).slice();
    const index = (geometry.index!.array as Uint32Array | Uint16Array).slice();
    worker.postMessage({ position, index } satisfies BVHRequest, [position.buffer, index.buffer]);
  });
}
