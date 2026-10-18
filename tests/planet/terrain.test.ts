/**
 * The city flatten mask and the height query (vendored Tiny Planet patches, DESIGN §9.2).
 */
import { describe, expect, it } from 'vitest';
import { GROUND_RADIUS, chartToLocal } from '../../src/world/chart';
import { cityFlattenMask, gamePlanetParams } from '../../src/world/planet/config';
import { outlineRadiusToward, sampleAt } from '../../src/world/site';
import { outlineDistance } from '../../src/vendor/tinyplanet/planet/flatten';
import { generateTerrain } from '../../src/vendor/tinyplanet/planet/generator';
import { createHeightField } from '../../src/vendor/tinyplanet/planet/heightField';
import { buildIcosphere } from '../../src/vendor/tinyplanet/planet/icosphere';
import { effectiveHeightScale, shapeParamsOf, type ShapeParams } from '../../src/vendor/tinyplanet/planet/params';
import { getPreset } from '../../src/vendor/tinyplanet/planet/presets';

const FREQ = 64;
const H_CITY = 0.17;
const MASK = { ...cityFlattenMask(gamePlanetParams(5150)), height: H_CITY };
const FEATHER_MAX = Math.max(...MASK.feather);

function pocketShape(seed: number, flatten: boolean, craters = 0): ShapeParams {
  const p = { ...getPreset('pocket')!.params, seed, craters };
  const s = shapeParamsOf(p, 120);
  if (flatten) s.flatten = MASK;
  return s;
}

describe('city flatten mask', () => {
  const seed = 5150;
  const flat = generateTerrain(pocketShape(seed, true), false, FREQ).mesh;
  const natural = generateTerrain(pocketShape(seed, false), false, FREQ).mesh;
  const dirs = buildIcosphere(FREQ).directions;
  const V = dirs.length / 3;
  const ehs = effectiveHeightScale(pocketShape(seed, true));
  const beyond = (v: number) => outlineDistance(dirs[v * 3], dirs[v * 3 + 1], dirs[v * 3 + 2], MASK);

  it('sets every vertex inside the outline to the city height, on one sphere', () => {
    let inside = 0;
    const r = 1 + Math.fround(H_CITY) * ehs;
    for (let v = 0; v < V; v++) {
      if (beyond(v) > 0) continue;
      inside++;
      expect(flat.data[v * 4]).toBe(Math.fround(H_CITY));
      expect(flat.data[v * 4 + 3]).toBe(0); // no rock in the city
      const len = Math.hypot(flat.positions[v * 3], flat.positions[v * 3 + 1], flat.positions[v * 3 + 2]);
      expect(Math.abs(len - r)).toBeLessThan(2e-7);
    }
    expect(inside).toBeGreaterThan(V * 0.08);
  });

  it('leaves the terrain beyond the ramp exactly as upstream makes it', () => {
    let outside = 0;
    let changedInRamp = 0;
    for (let v = 0; v < V; v++) {
      const d = beyond(v);
      if (d < FEATHER_MAX) {
        if (d > 0 && flat.data[v * 4] !== natural.data[v * 4]) changedInRamp++;
        continue;
      }
      outside++;
      expect(flat.data[v * 4]).toBe(natural.data[v * 4]);
      expect(flat.data[v * 4 + 3]).toBe(natural.data[v * 4 + 3]);
      for (let k = 0; k < 3; k++) expect(flat.positions[v * 3 + k]).toBe(natural.positions[v * 3 + k]);
    }
    expect(outside).toBeGreaterThan(V * 0.7);
    expect(changedInRamp).toBeGreaterThan(0);
  });

  it('ramps continuously: no step between neighbouring points across the feather', () => {
    // Heights along rays from the city's centre through the ramp never jump by more than the
    // natural terrain does, plus what a smoothstep over the feather allows.
    const field = createHeightField(pocketShape(seed, true));
    const naturalField = createHeightField(pocketShape(seed, false));
    const step = 1;
    const c = { x: 0, y: 0, z: 0 };
    const at = (f: typeof field, x: number, z: number) => {
      chartToLocal(x, 0, z, c);
      return f(c.x / GROUND_RADIUS, c.y / GROUND_RADIUS, c.z / GROUND_RADIUS);
    };
    let worst = 0;
    let bound = 0;
    for (let i = 0; i < 200; i++) {
      const a = (i / 200) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const r0 = outlineRadiusToward({ radius: MASK.radius, feather: MASK.feather, shore: [] }, ca, sa);
      const f = sampleAt(MASK.feather, a);
      for (let r = r0 - 10; r < r0 + f + 10; r += step) {
        const h0 = at(field, r * ca, r * sa);
        const h1 = at(field, (r + step) * ca, (r + step) * sa);
        const n0 = at(naturalField, r * ca, r * sa);
        const n1 = at(naturalField, (r + step) * ca, (r + step) * sa);
        worst = Math.max(worst, Math.abs(h1 - h0) - Math.abs(n1 - n0));
        // A smoothstep over the feather has slope ≤ 1.5 / feather, applied to the gap to the city
        // height (a ray crosses the outline at an angle, so allow it twice).
        bound = Math.max(bound, (Math.max(Math.abs(n0 - H_CITY), Math.abs(n1 - H_CITY)) * 3 * step) / f);
      }
    }
    // A step in the mask would show up as a jump near the gap itself (up to ~1 terrain unit).
    expect(worst).toBeLessThanOrEqual(bound + 1e-6);
    expect(bound).toBeLessThan(0.1);
  });
});

describe('heightAt', () => {
  for (const [label, craters] of [['Pocket', 0], ['with craters', 0.4]] as const) {
    it(`matches the mesh heights at its vertices (${label})`, () => {
      const shape = pocketShape(77, true, craters);
      const mesh = generateTerrain(shape, false, FREQ).mesh;
      const heightAt = createHeightField(shape);
      const dirs = buildIcosphere(FREQ).directions;
      let worst = 0;
      for (let v = 0; v < dirs.length / 3; v++) {
        const h = heightAt(dirs[v * 3], dirs[v * 3 + 1], dirs[v * 3 + 2]);
        worst = Math.max(worst, Math.abs(h - mesh.data[v * 4]));
      }
      expect(worst).toBeLessThan(4e-8);
    });
  }
});
