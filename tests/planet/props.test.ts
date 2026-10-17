/**
 * Prop placement patches: the belt exclusion and the prop-scale override (DESIGN §9.1, §9.6).
 */
import { describe, expect, it } from 'vitest';
import { BELT_FEATHER, BELT_HALF_LATITUDE } from '../../src/world/chart';
import { generateTerrain } from '../../src/vendor/tinyplanet/planet/generator';
import { shapeParamsOf } from '../../src/vendor/tinyplanet/planet/params';
import { getPreset } from '../../src/vendor/tinyplanet/planet/presets';
import { locatorFor, placeProps, sampleAt, type PropPlacement } from '../../src/vendor/tinyplanet/planet/props';

const p = { ...getPreset('pocket')!.params, seed: 5150 };
const shape = shapeParamsOf(p, 120);
shape.flatten = { halfLatitude: BELT_HALF_LATITUDE, feather: BELT_FEATHER, height: 0.17 };
const mesh = generateTerrain(shape, false, 80).mesh;
const EXCLUDE = BELT_HALF_LATITUDE + BELT_FEATHER;

function latitudes(placement: PropPlacement): number[] {
  const out: number[] = [];
  for (const set of placement.sets) {
    for (let i = 0; i < set.count; i++) {
      const x = set.positions[i * 3], y = set.positions[i * 3 + 1], z = set.positions[i * 3 + 2];
      out.push(Math.asin(y / Math.hypot(x, y, z)));
    }
  }
  return out;
}

describe('prop placement', () => {
  const upstream = placeProps(mesh, p, 3000);
  const game = placeProps(mesh, p, 3000, { scale: 0.0145, exclusionLatitude: EXCLUDE });

  it('places nothing in the belt or its ramp', () => {
    const lats = latitudes(game);
    expect(lats.length).toBeGreaterThan(500);
    for (const lat of lats) expect(Math.abs(lat)).toBeGreaterThanOrEqual(EXCLUDE - 1e-3);
    for (const v of game.villages) {
      const lat = Math.abs(Math.asin(v.dir[1]));
      // The village's fields reach about 1.75 × its radius.
      expect(lat - v.radius * 1.75).toBeGreaterThanOrEqual(EXCLUDE - 1e-6);
    }
  });

  it('scales props by the override', () => {
    for (const set of game.sets) {
      for (let i = 0; i < set.count; i++) expect(set.scales[i]).toBeLessThan(0.0145 * 1.6);
    }
  });

  it('is unchanged without options (upstream behaviour)', () => {
    const again = placeProps(mesh, p, 3000, {});
    expect(latitudes(again)).toEqual(latitudes(upstream));
    // Upstream Pocket props are big (about 0.056 planet radii for a tree), and some sit in the belt.
    expect(latitudes(upstream).some((lat) => Math.abs(lat) < BELT_HALF_LATITUDE)).toBe(true);
  });

  it('sampleAt finds the drawn surface under any direction', () => {
    const loc = locatorFor(mesh);
    for (let i = 0; i < 200; i++) {
      const a = (i * 2.399) % (Math.PI * 2);
      const y = -0.99 + (1.98 * i) / 199;
      const r = Math.sqrt(1 - y * y);
      const s = sampleAt(mesh, loc, r * Math.cos(a), y, r * Math.sin(a));
      expect(s).not.toBeNull();
      // The sample is on the ray: its direction is the query direction.
      const len = Math.hypot(s!.x, s!.y, s!.z);
      expect(Math.abs(s!.x / len - r * Math.cos(a))).toBeLessThan(1e-5);
      expect(Math.abs(s!.y / len - y)).toBeLessThan(1e-5);
    }
  });
});
