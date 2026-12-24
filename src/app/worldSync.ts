/**
 * The world the game plays in, built on the calling thread with no renderer: the same parts and
 * the same query as `world.ts`, for the bots in Node (`tools/scripts/realbots.mjs`) and tests.
 */
import type { CityLayout } from '../contracts/city';
import type { AnchorFeature, WorldQuery } from '../contracts/world';
import { generateCityBuildingsSync } from '../world/buildings/index';
import { generateCityPlan } from '../world/layout/index';
import { Crowns, newCrownList } from '../world/crowns';
import { countrysideCrowns, terrainCollider, treeAnchors as countrysideTrees } from '../world/planet/colliders';
import { gameCityOutline, gamePlanetParams, planetScale } from '../world/planet/config';
import { generatePlanetSync, planetRequest } from '../world/planet/generate';
import { PlanetSurface } from '../world/planet/surface';
import { LeafyWorld } from '../world/physics/leafyWorld';
import type { StaticWorldQuery } from '../world/physics/staticWorld';
import { buildCityRoads, cityCrowns, crownColliders, furnitureColliders, treeAnchors } from '../world/roads/index';
import { findSpawn, type Spawn } from './spawn';
import { buildWorldQuery } from './worldQuery';

export interface SyncWorld {
  /** What is in a car's way. */
  query: StaticWorldQuery;
  /** The same as it looks, with the crowns of the city's trees: for whatever is put somewhere. */
  leafy: WorldQuery;
  /** Those crowns, and the countryside's, as the leaves one drives through. */
  crowns: Crowns;
  layout: CityLayout;
  spawn: Spawn;
  /** The planet's countryside trees as the planet numbers them: the modes' content scatters sparks over them. */
  countryside: AnchorFeature[];
  /** Milliseconds per stage. */
  timings: { planet: number; layout: number; roads: number; buildings: number; bvh: number; spawn: number };
  counts: { buildings: number; colliderTriangles: number; anchors: number; cityTrees: number; countrysideTrees: number };
}

export function buildWorldSync(seed: number): SyncWorld {
  let t = performance.now();
  const lap = () => {
    const now = performance.now();
    const ms = now - t;
    t = now;
    return ms;
  };
  const params = gamePlanetParams(seed);
  const res = generatePlanetSync(planetRequest(params, { patches: false }));
  if (!res.terrain) throw new Error('buildWorldSync: no terrain');
  const scale = planetScale(params);
  const outline = gameCityOutline(params);
  const surface = new PlanetSurface(res.terrain.mesh, scale, outline);
  const terrain = terrainCollider(res.terrain.mesh, scale, outline);
  const countryside = res.props ? countrysideTrees(res.props.sets, scale) : [];
  const planet = lap();
  const plan = generateCityPlan(seed, outline);
  const layout = lap();
  const roads = buildCityRoads(plan);
  const roadsMs = lap();
  const city = generateCityBuildingsSync(plan.layout);
  const buildings = lap();
  const trees = roads.furniture.trees;
  const cityTrees = treeAnchors(trees);
  const query = buildWorldQuery({
    buildings: { colliders: city.colliders, anchors: city.anchors },
    cityTrees: { colliders: furnitureColliders(roads.furniture), anchors: cityTrees },
    planet: {
      ground: surface.ground,
      colliders: [terrain],
      anchors: countryside,
      seaRadiusMetres: scale.seaRadiusMetres,
      inCity: (dx, dy, dz) => surface.inCity(dx, dy, dz),
    },
    streets: plan.layout.streets,
  });
  const bvh = lap();
  const leafy = new LeafyWorld(query, crownColliders(trees));
  const spawn = findSpawn(leafy, plan.layout);
  return {
    query,
    leafy,
    crowns: new Crowns(cityCrowns(trees), res.props ? countrysideCrowns(res.props.sets, scale) : newCrownList(0)),
    layout: plan.layout,
    spawn,
    countryside,
    timings: { planet, layout, roads: roadsMs, buildings, bvh, spawn: lap() },
    counts: {
      buildings: city.records.length,
      colliderTriangles: (query.bvh?.geometry.index?.count ?? 0) / 3,
      anchors: city.anchors.length + cityTrees.length + countryside.length,
      cityTrees: trees.length,
      countrysideTrees: countryside.length,
    },
  };
}
