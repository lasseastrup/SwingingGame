/**
 * Everything the game modes need on one planet, from its layout and its world query (DESIGN §11):
 * call once the city's colliders and anchors are in the query, before Free Swing or a challenge
 * starts. Deterministic for a seed: the same layout and world give the same content.
 */
import type { CityLayout } from '../../contracts/city';
import type { AnchorFeature, WorldQuery } from '../../contracts/world';
import { buildCourses } from './courses';
import { placeSparks } from './sparks';
import { findFreeSpawn, findTutorialSpots } from './spots';
import type { CityContent } from './types';

export interface ContentSource {
  seed: number;
  layout: CityLayout;
  /** The world with the city's buildings, trees and landmarks in it (the game's own query). */
  query: WorldQuery;
  /** The planet's countryside tree anchors (`PlanetWorld.anchors`), for the countryside sparks. */
  countryside?: readonly AnchorFeature[];
}

export interface ContentResult extends CityContent {
  /** Anything that could not be placed as designed (a blocked ring, a missing Needle). */
  warnings: string[];
  /** Milliseconds spent on each part. */
  timings: { courses: number; sparks: number; spots: number };
}

export function generateContent(src: ContentSource): ContentResult {
  const t0 = now();
  const { courses, warnings } = buildCourses(src.layout, src.query);
  const t1 = now();
  const sparks = placeSparks(src);
  const t2 = now();
  const freeSpawn = findFreeSpawn(src.layout, src.query);
  const tutorial = findTutorialSpots(src.layout, src.query);
  const t3 = now();
  return { seed: src.seed, sparks, courses, freeSpawn, tutorial, warnings, timings: { courses: t1 - t0, sparks: t2 - t1, spots: t3 - t2 } };
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
