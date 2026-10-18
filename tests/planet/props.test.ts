/**
 * Prop placement patches: the city exclusion and the prop-scale override (DESIGN §9.1, §9.6).
 */
import { describe, expect, it } from 'vitest';
import { cityFlattenMask, gamePlanetParams } from '../../src/world/planet/config';
import { outlineDistance } from '../../src/vendor/tinyplanet/planet/flatten';
import { generateTerrain } from '../../src/vendor/tinyplanet/planet/generator';
import { shapeParamsOf } from '../../src/vendor/tinyplanet/planet/params';
import { getPreset } from '../../src/vendor/tinyplanet/planet/presets';
import { locatorFor, placeProps, sampleAt, type PropPlacement } from '../../src/vendor/tinyplanet/planet/props';

const p = { ...getPreset('pocket')!.params, seed: 5150 };
const shape = shapeParamsOf(p, 120);
const mask = { ...cityFlattenMask(gamePlanetParams(5150)), height: 0.17 };
shape.flatten = mask;
const mesh = generateTerrain(shape, false, 80).mesh;
const MARGIN = 3;
/** Metres per planet radius, as the game passes it (about 690). */
const M = 690;

/** Chart metres beyond the city's outline of every prop (negative inside). */
function beyond(placement: PropPlacement): number[] {
  const out: number[] = [];
  for (const set of placement.sets) {
    for (let i = 0; i < set.count; i++) {
      const x = set.positions[i * 3], y = set.positions[i * 3 + 1], z = set.positions[i * 3 + 2];
      const r = Math.hypot(x, y, z);
      out.push(outlineDistance(x / r, y / r, z / r, mask));
    }
  }
  return out;
}

describe('prop placement', () => {
  const upstream = placeProps(mesh, p, 3000);
  const game = placeProps(mesh, p, 3000, { scale: 0.0145, exclusion: { mask, margin: MARGIN, metresPerRadius: M } });

  it('places nothing in the city, and no village whose fields reach it', () => {
    const d = beyond(game);
    expect(d.length).toBeGreaterThan(500);
    for (const x of d) expect(x).toBeGreaterThanOrEqual(MARGIN - 1e-3);
    for (const v of game.villages) {
      // The village's fields reach about 1.75 × its radius.
      expect(outlineDistance(v.dir[0], v.dir[1], v.dir[2], mask) - v.radius * 1.75 * M).toBeGreaterThanOrEqual(MARGIN - 1e-6);
    }
  });

  it('scales props by the override', () => {
    for (const set of game.sets) {
      for (let i = 0; i < set.count; i++) expect(set.scales[i]).toBeLessThan(0.0145 * 1.6);
    }
  });

  it('is unchanged without options (upstream behaviour)', () => {
    const again = placeProps(mesh, p, 3000, {});
    expect(beyond(again)).toEqual(beyond(upstream));
    // Upstream Pocket props are big (about 0.056 planet radii for a tree), and some sit in the city.
    expect(beyond(upstream).some((x) => x < 0)).toBe(true);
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
