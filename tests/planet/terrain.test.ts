/**
 * The belt flatten mask and the height query (vendored Tiny Planet patches, DESIGN §9.2).
 */
import { describe, expect, it } from 'vitest';
import { BELT_FEATHER, BELT_HALF_LATITUDE } from '../../src/world/chart';
import { generateTerrain } from '../../src/vendor/tinyplanet/planet/generator';
import { createHeightField } from '../../src/vendor/tinyplanet/planet/heightField';
import { buildIcosphere } from '../../src/vendor/tinyplanet/planet/icosphere';
import { effectiveHeightScale, shapeParamsOf, type ShapeParams } from '../../src/vendor/tinyplanet/planet/params';
import { getPreset } from '../../src/vendor/tinyplanet/planet/presets';

const FREQ = 64;
const H_CITY = 0.17;

function pocketShape(seed: number, flatten: boolean, craters = 0): ShapeParams {
  const p = { ...getPreset('pocket')!.params, seed, craters };
  const s = shapeParamsOf(p, 120);
  if (flatten) s.flatten = { halfLatitude: BELT_HALF_LATITUDE, feather: BELT_FEATHER, height: H_CITY };
  return s;
}

function latitudeOf(dirs: Float32Array, v: number): number {
  return Math.asin(Math.max(-1, Math.min(1, dirs[v * 3 + 1])));
}

describe('belt flatten mask', () => {
  const seed = 5150;
  const flat = generateTerrain(pocketShape(seed, true), false, FREQ).mesh;
  const natural = generateTerrain(pocketShape(seed, false), false, FREQ).mesh;
  const dirs = buildIcosphere(FREQ).directions;
  const V = dirs.length / 3;
  const ehs = effectiveHeightScale(pocketShape(seed, true));

  it('sets every vertex in the belt to the city height, on one sphere', () => {
    let inBelt = 0;
    const r = 1 + Math.fround(H_CITY) * ehs;
    for (let v = 0; v < V; v++) {
      if (Math.abs(latitudeOf(dirs, v)) > BELT_HALF_LATITUDE) continue;
      inBelt++;
      expect(flat.data[v * 4]).toBe(Math.fround(H_CITY));
      expect(flat.data[v * 4 + 3]).toBe(0); // no rock in the belt
      const len = Math.hypot(flat.positions[v * 3], flat.positions[v * 3 + 1], flat.positions[v * 3 + 2]);
      expect(Math.abs(len - r)).toBeLessThan(2e-7);
    }
    expect(inBelt).toBeGreaterThan(V * 0.4);
  });

  it('leaves the terrain beyond the ramp exactly as upstream makes it', () => {
    let outside = 0;
    let changedInRamp = 0;
    for (let v = 0; v < V; v++) {
      const lat = Math.abs(latitudeOf(dirs, v));
      if (lat < BELT_HALF_LATITUDE + BELT_FEATHER) {
        if (lat > BELT_HALF_LATITUDE && flat.data[v * 4] !== natural.data[v * 4]) changedInRamp++;
        continue;
      }
      outside++;
      expect(flat.data[v * 4]).toBe(natural.data[v * 4]);
      expect(flat.data[v * 4 + 3]).toBe(natural.data[v * 4 + 3]);
      for (let k = 0; k < 3; k++) expect(flat.positions[v * 3 + k]).toBe(natural.positions[v * 3 + k]);
    }
    expect(outside).toBeGreaterThan(V * 0.3);
    expect(changedInRamp).toBeGreaterThan(0);
  });

  it('ramps continuously: no step between neighbouring vertices across the feather', () => {
    // Heights along a meridian through the ramp never jump by more than the natural terrain does.
    const field = createHeightField(pocketShape(seed, true));
    const natural = createHeightField(pocketShape(seed, false));
    const step = 0.002;
    const at = (f: typeof field, lat: number, lon: number) => f(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
    let worst = 0;
    let bound = 0;
    for (let i = 0; i < 400; i++) {
      const lon = (i / 400) * Math.PI * 2;
      for (const sign of [1, -1]) {
        for (let a = BELT_HALF_LATITUDE - 0.02; a < BELT_HALF_LATITUDE + BELT_FEATHER + 0.02; a += step) {
          const h0 = at(field, sign * a, lon);
          const h1 = at(field, sign * (a + step), lon);
          const n0 = at(natural, sign * a, lon);
          const n1 = at(natural, sign * (a + step), lon);
          worst = Math.max(worst, Math.abs(h1 - h0) - Math.abs(n1 - n0));
          // A smoothstep over the feather has slope ≤ 1.5 / feather, applied to the gap to the city height.
          bound = Math.max(bound, (Math.max(Math.abs(n0 - H_CITY), Math.abs(n1 - H_CITY)) * 1.5 * step) / BELT_FEATHER);
        }
      }
    }
    // A step in the mask would show up as a jump near the gap itself (up to ~1 terrain unit).
    expect(worst).toBeLessThanOrEqual(bound + 1e-6);
    expect(bound).toBeLessThan(0.05);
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
