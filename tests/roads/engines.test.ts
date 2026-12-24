/**
 * The same city everywhere (src/world/layout/polygon.ts). JavaScript engines agree on +, −, ×, ÷ and the square
 * root to the last bit, but not on sines, angles and lengths: there a phone's last bit may be another than this
 * machine's. A city is full of equal sides, right angles and round distances, and wherever such a tie was left to
 * the last bit, some phones had another house on another lot, and medals timed on streets they did not have.
 *
 * So the city is made once as it is, and again with a mathematics whose last bit goes up or down at random, worse
 * than any engine's: everything that is built, stood on, swung from or raced round must come out where it was.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { newRayHit, type WorldQuery } from '../../src/contracts/world';
import { findSpawn } from '../../src/app/spawn';
import { placeGloves } from '../../src/meta/finds';
import { dailyPick } from '../../src/modes/daily';
import { Places } from '../../src/story/places';
import { generateCityBuildingsSync } from '../../src/world/buildings/city';
import { GROUND_RADIUS, chartToLocal } from '../../src/world/chart';
import { dailyCourse } from '../../src/world/content/daily';
import { generateContent } from '../../src/world/content/index';
import { generateCityPlan } from '../../src/world/layout/index';
import { LeafyWorld } from '../../src/world/physics/leafyWorld';
import { StaticWorldQuery, sphereGround } from '../../src/world/physics/staticWorld';
import { DEFAULT_PLANET_SEED, gameCityOutline, gamePlanetParams } from '../../src/world/planet/config';
import { buildCityRoads, crownColliders, furnitureColliders, treeAnchors } from '../../src/world/roads/index';
import { StreetIndex } from '../../src/world/streets';

/** What the language leaves to the engine. */
const LOOSE = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'hypot', 'pow', 'exp', 'log', 'cbrt'] as const;
const loose = Math as unknown as Record<string, (...a: number[]) => number>;
const real = Object.fromEntries(LOOSE.map((n) => [n, loose[n]]));

/** Another engine: the last bit of every loose function up, down or as it was, by dice of its own. */
function imitate(engine: number): void {
  let dice = engine;
  for (const n of LOOSE) {
    const f = real[n];
    loose[n] = (...a) => {
      const v = f(...a);
      dice = (Math.imul(dice, 1103515245) + 12345) & 0x7fffffff;
      return dice % 3 === 0 ? v : dice % 3 === 1 ? v * (1 + 2.3e-16) : v * (1 - 2.3e-16);
    };
  }
}
const asItIs = (): void => void Object.assign(Math, real);
afterEach(asItIs);

/** The first place where two answers are more than a millimetre (or an equal hair of anything) apart, or null. */
function apart(a: unknown, b: unknown, at = ''): string | null {
  if (a === b) return null;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-3 || (a !== a && b !== b) ? null : `${at}: ${a} and ${b}`;
  if (a instanceof Map && b instanceof Map) return apart([...a], [...b], at);
  if ((Array.isArray(a) || ArrayBuffer.isView(a)) && (Array.isArray(b) || ArrayBuffer.isView(b))) {
    const p = a as ArrayLike<unknown>, q = b as ArrayLike<unknown>;
    if (p.length !== q.length) return `${at}: ${p.length} of them and ${q.length}`;
    for (let i = 0; i < p.length; i++) {
      const d = apart(p[i], q[i], `${at}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of Object.keys(a)) {
      if (k === 'timings' || k === 'ms') continue;
      const d = apart((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return `${at}: ${String(a)} and ${String(b)}`;
}

const planOf = (seed: number) => generateCityPlan(seed, gameCityOutline(gamePlanetParams(seed)));
const plans = (seed: number) => {
  const { plan, blocks, layout } = planOf(seed);
  return { roads: plan.roads, blocks, layout };
};

/** Everything there is to run into, swing from and race round. */
function city(seed: number) {
  const plan = planOf(seed);
  const { layout } = plan;
  const { records, anchors, colliders } = generateCityBuildingsSync(layout);
  const { furniture } = buildCityRoads(plan);
  const solid = new StaticWorldQuery({
    colliders: [colliders, furnitureColliders(furniture)],
    anchors: [...anchors, ...treeAnchors(furniture.trees)],
    ground: sphereGround(GROUND_RADIUS),
    groundSphereRadius: GROUND_RADIUS,
    streets: new StreetIndex(layout.streets),
  });
  const query = new LeafyWorld(solid, crownColliders(furniture.trees));
  const places = new Places(layout, query);
  return {
    layout,
    records,
    anchors,
    lamps: furniture.lamps,
    trees: furniture.trees,
    squares: furniture.squares,
    solids: colliders.index!.count,
    heights: heights(query),
    content: generateContent({ seed, layout, query }),
    days: Array.from({ length: 14 }, (_, d) => dailyCourse(`day${d}`, dailyPick(d).seed, layout, query)),
    start: findSpawn(query, layout),
    gloves: placeGloves(places, seed),
    roofs: places.roofs,
    parade: places.stretch([0, 0], 150, { minWidth: 6 }),
  };
}

/** How high whatever stands there is, all over the city: the houses' shape, whichever way their roofs are cut into triangles. */
function heights(query: WorldQuery): number[] {
  const out: number[] = [];
  const hit = newRayHit(), from = { x: 0, y: 0, z: 0 }, down = { x: 0, y: 0, z: 0 };
  for (let x = -600; x < 600; x += 5.137) {
    for (let z = -600; z < 600; z += 4.291) {
      chartToLocal(x, 320, z, from);
      const r = Math.sqrt(from.x * from.x + from.y * from.y + from.z * from.z);
      down.x = -from.x / r;
      down.y = -from.y / r;
      down.z = -from.z / r;
      out.push(query.raycast(from, down, 330, hit) ? 320 - hit.distance : 0);
    }
  }
  return out;
}

describe('another engine makes the same city', () => {
  it('has a mathematics that would notice', () => {
    imitate(1);
    const other = Array.from({ length: 50 }, (_, i) => Math.sin(i + 1));
    asItIs();
    const off = other.filter((v, i) => v !== Math.sin(i + 1));
    expect(off.length).toBeGreaterThan(20);
    expect(Math.max(...other.map((v, i) => Math.abs(v - Math.sin(i + 1))))).toBeLessThan(3e-16);
  });

  it('streets, blocks and lots, on one planet after another', () => {
    for (const seed of [DEFAULT_PLANET_SEED, 1, 2, 3, 7, 11, 42, 1234]) {
      const here = plans(seed);
      imitate(seed + 1);
      const there = plans(seed);
      asItIs();
      expect(apart(here, there), `planet ${seed}`).toBeNull();
    }
  });

  it('houses, trees, lamps, courses and the places the story uses, on the planet everybody starts on', () => {
    const here = city(DEFAULT_PLANET_SEED);
    for (const engine of [1, 2]) {
      imitate(engine);
      const there = city(DEFAULT_PLANET_SEED);
      asItIs();
      expect(apart(here, there), `engine ${engine}`).toBeNull();
    }
  });
});
