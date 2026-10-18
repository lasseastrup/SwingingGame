/**
 * The game's planet (DESIGN §9.1): Tiny Planet's Pocket preset with a seed, adjusted from outside
 * for a city of human size, and the scale that maps the planet's radii onto the city's metres.
 *
 * Nothing here depends on the graphics quality: the mesh frequency and the prop budget are fixed,
 * so the ground, the colliders and the tree anchors the simulation sees are the same everywhere.
 */
import { CITY_CENTRE, CITY_EAST, CITY_SOUTH, GROUND_RADIUS } from '../chart';
import { CHART_UNIT, computeCityOutline, type CityOutline } from '../site';
import type { FlattenMask } from '../../vendor/tinyplanet/planet/flatten';
import { createHeightField } from '../../vendor/tinyplanet/planet/heightField';
import { effectiveHeightScale, shapeParamsOf, type PlanetParams, type ShapeParams } from '../../vendor/tinyplanet/planet/params';
import { getPreset } from '../../vendor/tinyplanet/planet/presets';
import type { PropOptions } from '../../vendor/tinyplanet/planet/props';

/** Icosphere frequency of the terrain mesh: 144k vertices, edges of 5–8 m at the game's scale. */
export const PLANET_FREQUENCY = 120;
/** The city's flattened ground, in terrain units above sea level (4.6 m at the game's scale). */
export const CITY_ABOVE_SEA = 0.07;
/** The flattened terrain mesh sits this far below the city ground (m), so they never z-fight. */
export const TERRAIN_BELOW_CITY = 0.05;
/** Height of a typical tree (m): Pocket's props at human size. */
export const TREE_HEIGHT = 10;
/**
 * Countryside props (trees, rocks, bushes, houses): one budget on every device. About 2,000 of them
 * are the forest round the city, the rest spread over the planet as Pocket spreads them.
 */
export const PROP_BUDGET = 5000;
/**
 * The forest round the city (DESIGN §9.6): wherever trees can grow within this many chart metres
 * beyond the city's outline, nearly every candidate spot is a tree, fading to the climate's own
 * density over the outer half of the band.
 */
export const EDGE_FOREST = { width: 220, density: 0.85 };
/**
 * Props keep this far beyond the city's outline (chart metres): the forest comes down the ramp to
 * the city's edge, but not onto the Edge Road.
 */
export const PROP_MARGIN = 3;
/** Seed of the city outline's own shape (DESIGN §9.2), apart from the planet's and the streets'. */
export const OUTLINE_SEED = 21;

/** The default planet: the same for everyone, so times compare (DESIGN §11). */
export const DEFAULT_PLANET_SEED = 5150;

/**
 * Pocket with the game's changes. These bypass sanitizeParams on purpose: its ranges are the
 * Tiny Planet editor's (cloud altitude ≤ 0.2, atmosphere ≤ 0.5), not the game's.
 */
export function gamePlanetParams(seed: number): PlanetParams {
  const pocket = getPreset('pocket')!.params;
  return {
    ...pocket,
    seed: seed >>> 0,
    // The planet holds still; the game places the sun (DESIGN §9.7). No tilt: planet-local is world.
    spinSpeed: 0,
    axialTilt: 0,
    // Clouds above the tallest towers (about 270 m over the city), and an atmosphere about 480 m
    // deep, so the sky stays blue over the Needle and nobody swings out of it.
    cloudAltitude: 0.4,
    atmoHeight: 0.7,
    // Clouds hold still too: the planet-wide shadow map is drawn once per sun position.
    cloudSpeed: 0,
    // The real city has lights; the generator's procedural speckles would be metre-sized.
    cityLights: 0,
    // Less haze than Pocket's 0.3: at street level a hazy forward glow makes walls glow towards the sun.
    haze: 0.18,
    aurora: 0,
    rings: 0,
    moons: 1,
  };
}

/** Shape parameters for the generator: Pocket's, at the fixed frequency, flattened under the city. */
export function gameShapeParams(p: PlanetParams): ShapeParams {
  const s = shapeParamsOf(p, PLANET_FREQUENCY);
  s.flatten = cityFlattenMask(p);
  return s;
}

const outlines = new Map<number, CityOutline>();

/**
 * The city's outline on this planet (DESIGN §9.2), read off its natural terrain; computed once per
 * planet seed and thread (about 10 000 height samples).
 */
export function gameCityOutline(p: PlanetParams): CityOutline {
  let o = outlines.get(p.seed);
  if (!o) {
    const natural = shapeParamsOf(p, PLANET_FREQUENCY);
    const heightAt = createHeightField(natural);
    const scale = planetScale(p);
    const metresPerTerrainUnit = scale.heightScale * scale.metresPerUnit;
    o = computeCityOutline((x, y, z) => (heightAt(x, y, z) - p.seaLevel) * metresPerTerrainUnit, OUTLINE_SEED);
    outlines.set(p.seed, o);
  }
  return o;
}

/** The city's outline on the game's planet of a seed: the one its layout and world queries use. */
export function cityOutlineFor(seed: number): CityOutline {
  return gameCityOutline(gamePlanetParams(seed));
}

/** The default planet's city outline: the layout's default, and the headless city's (tests, tools). */
export function defaultCityOutline(): CityOutline {
  return cityOutlineFor(DEFAULT_PLANET_SEED);
}

/** The flatten mask for the terrain generator: the city's outline at the city's height. */
export function cityFlattenMask(p: PlanetParams): FlattenMask {
  const o = gameCityOutline(p);
  const v = (a: { x: number; y: number; z: number }): [number, number, number] => [a.x, a.y, a.z];
  return {
    centre: v(CITY_CENTRE),
    east: v(CITY_EAST),
    south: v(CITY_SOUTH),
    unit: CHART_UNIT,
    radius: o.radius.slice(),
    feather: o.feather.slice(),
    height: cityHeight(p),
  };
}

/** Terrain height of the flattened city (terrain units, rounded like the generator's Float32Array). */
export function cityHeight(p: PlanetParams): number {
  return Math.fround(p.seaLevel + CITY_ABOVE_SEA);
}

/** How the planet's units (radii) map onto the game's metres. */
export interface PlanetScale {
  /** Metres per planet radius (M, about 689). The game group is scaled by 1 / M. */
  metresPerUnit: number;
  /** Planet radii per terrain unit (Tiny Planet's effective height scale). */
  heightScale: number;
  /** Radius of the flattened terrain under the city (planet radii). */
  terrainCityRadius: number;
  /** Radius of the city ground, GROUND_RADIUS in planet radii. */
  cityRadius: number;
  /** Radius of the sea surface (planet radii) and in metres. */
  seaRadius: number;
  seaRadiusMetres: number;
}

export function planetScale(p: PlanetParams): PlanetScale {
  const heightScale = effectiveHeightScale(p);
  const terrainCityRadius = 1 + cityHeight(p) * heightScale;
  // The mesh under the city is TERRAIN_BELOW_CITY under the city ground, which is GROUND_RADIUS.
  const metresPerUnit = (GROUND_RADIUS - TERRAIN_BELOW_CITY) / terrainCityRadius;
  const seaRadius = 1 + p.seaLevel * heightScale;
  return {
    metresPerUnit,
    heightScale,
    terrainCityRadius,
    cityRadius: GROUND_RADIUS / metresPerUnit,
    seaRadius,
    seaRadiusMetres: seaRadius * metresPerUnit,
  };
}

/** Prop options for the generator: human-sized, and none in the city. */
export function gamePropOptions(p: PlanetParams, scale: PlanetScale): PropOptions {
  return {
    scale: TREE_HEIGHT / scale.metresPerUnit,
    exclusion: { mask: cityFlattenMask(p), margin: PROP_MARGIN, metresPerRadius: scale.metresPerUnit },
    edgeForest: EDGE_FOREST,
  };
}
