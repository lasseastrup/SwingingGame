/**
 * The real city as the simulation sees it, built headless (tools and tests): the layout, every
 * building's collider and anchors, the street trees, the streets, and the city ground as a sphere.
 * The planet's terrain and countryside are left out: inside the city the ground is the sphere, and
 * no course leaves the city.
 */
import type { CityLayout } from '../../contracts/city';
import type { WorldQuery } from '../../contracts/world';
import { GROUND_RADIUS } from '../../world/chart';
import { generateCityBuildingsSync } from '../../world/buildings/city';
import { generateCityPlan } from '../../world/layout/index';
import { LeafyWorld } from '../../world/physics/leafyWorld';
import { StaticWorldQuery, sphereGround } from '../../world/physics/staticWorld';
import { buildCityRoads, crownColliders, furnitureColliders, treeAnchors } from '../../world/roads/index';
import { StreetIndex } from '../../world/streets';

export interface HeadlessCity {
  seed: number;
  layout: CityLayout;
  /** What is in a car's way. */
  query: WorldQuery;
  /** The same as it looks, with the crowns of the trees: for whatever is put somewhere. */
  leafy: WorldQuery;
  /** Milliseconds to build the layout, the buildings, the roads' trees and the query. */
  timings: { layout: number; buildings: number; roads: number; query: number };
}

export function buildHeadlessCity(seed: number): HeadlessCity {
  const t0 = now();
  const plan = generateCityPlan(seed);
  const t1 = now();
  const buildings = generateCityBuildingsSync(plan.layout);
  const t2 = now();
  const roads = buildCityRoads(plan);
  const t3 = now();
  const query = new StaticWorldQuery({
    colliders: [buildings.colliders, furnitureColliders(roads.furniture)],
    anchors: [...buildings.anchors, ...treeAnchors(roads.furniture.trees)],
    ground: sphereGround(GROUND_RADIUS),
    groundSphereRadius: GROUND_RADIUS,
    streets: new StreetIndex(plan.layout.streets),
  });
  const leafy = new LeafyWorld(query, crownColliders(roads.furniture.trees));
  const t4 = now();
  return { seed, layout: plan.layout, query, leafy, timings: { layout: t1 - t0, buildings: t2 - t1, roads: t3 - t2, query: t4 - t3 } };
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
