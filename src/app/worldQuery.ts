/**
 * The one `WorldQuery` the simulation sees (DESIGN §15.6), assembled from what each workstream
 * produces: the buildings' massings and anchors (C), the city's trees (B), and the planet's terrain
 * outside the belt, its countryside trees, its ground and its sea (A). Engine-free, so the bots
 * build the same query in Node (`tools/scripts/realbots.mjs`).
 */
import type * as THREE from 'three';
import type { AnchorFeature } from '../contracts/world';
import { OBJECT_IDS } from '../contracts/world';
import { BELT_HALF_LATITUDE, GROUND_RADIUS } from '../world/chart';
import { StaticWorldQuery, beltGroundRay, type GroundFunction } from '../world/physics/staticWorld';

export interface WorldParts {
  buildings: { colliders: THREE.BufferGeometry; anchors: AnchorFeature[] };
  cityTrees: { colliders: THREE.BufferGeometry; anchors: AnchorFeature[] };
  planet: { ground: GroundFunction; colliders: THREE.BufferGeometry[]; anchors: AnchorFeature[]; seaRadiusMetres: number };
}

export function buildWorldQuery(parts: WorldParts): StaticWorldQuery {
  // The city's trees and the countryside's are both numbered from OBJECT_IDS.TREES: move the
  // countryside's on past the city's, so the aim's "same object" checks never confuse two trees.
  const base = OBJECT_IDS.TREES + parts.cityTrees.anchors.length;
  const countryside = parts.planet.anchors.map((a, i) => ({ position: a.position, normal: a.normal, kind: a.kind, objectId: base + i }));
  return new StaticWorldQuery({
    colliders: [parts.buildings.colliders, ...parts.planet.colliders, parts.cityTrees.colliders],
    anchors: [...parts.buildings.anchors, ...parts.cityTrees.anchors, ...countryside],
    ground: parts.planet.ground,
    // Rays meet the city ground only within the belt, and the sea outside it; the terrain beyond
    // the belt is among the colliders.
    groundSphereRadius: 0,
    groundRay: beltGroundRay(GROUND_RADIUS, BELT_HALF_LATITUDE, parts.planet.seaRadiusMetres),
  });
}
