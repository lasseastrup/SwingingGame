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
import { propGeometry } from '../../src/vendor/tinyplanet/render/propGeometry';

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

  it('grows the forest thickest round the city, planted before the rest', () => {
    const edgeForest = { width: 220, density: 0.85 };
    const options = { scale: 0.0145, exclusion: { mask, margin: MARGIN, metresPerRadius: M }, edgeForest };
    const forest = placeProps(mesh, p, 5000, options);
    // Trees per unit of the sphere's area in two bands beyond the outline: the forest, and the
    // countryside a few hundred metres out.
    const bands: [number, number][] = [
      [MARGIN, 110],
      [300, 600],
    ];
    const area = [0, 0];
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
    for (let i = 0; i < 200000; i++) {
      const y = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const c = Math.sqrt(1 - y * y);
      const d = outlineDistance(c * Math.cos(a), y, c * Math.sin(a), mask);
      bands.forEach(([lo, hi], k) => d >= lo && d < hi && area[k]++);
    }
    const density = (pl: PropPlacement) => {
      const n = [0, 0];
      for (const set of pl.sets) {
        if (set.kind === 'house' || set.kind === 'tower' || set.kind === 'rock' || set.kind === 'bush') continue;
        for (let i = 0; i < set.count; i++) {
          const x = set.positions[i * 3], y = set.positions[i * 3 + 1], z = set.positions[i * 3 + 2];
          const r = Math.hypot(x, y, z);
          const d = outlineDistance(x / r, y / r, z / r, mask);
          bands.forEach(([lo, hi], k) => d >= lo && d < hi && n[k]++);
        }
      }
      return n.map((v, k) => v / area[k]);
    };
    const [near, far] = density(forest);
    expect(near).toBeGreaterThan(2 * far);
    // Without the forest, the same budget spreads evenly: no such band.
    const [plainNear, plainFar] = density(placeProps(mesh, p, 5000, { ...options, edgeForest: undefined }));
    expect(plainNear).toBeLessThan(1.5 * plainFar);
    expect(near).toBeGreaterThan(1.4 * plainNear);
    // Still nothing in the city.
    for (const x of beyond(forest)) expect(x).toBeGreaterThanOrEqual(MARGIN - 1e-3);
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

describe('prop models', () => {
  it('closes the segments of a palm from below', () => {
    for (const variant of [0, 1]) {
      const g = propGeometry('palm', variant);
      const p = g.getAttribute('position'), n = g.getAttribute('normal');
      // Of the six segments' six-sided lower ends, as seen from the street: how much of each is covered.
      let area = 0;
      for (let i = 0; i < p.count; i += 3) {
        const x = Math.max(...[0, 1, 2].map((k) => Math.hypot(p.getX(i + k) - p.getX(0), p.getZ(i + k) - p.getZ(0))));
        if (n.getY(i) > -0.9 || x > 0.35 || p.getY(i) > 0.8) continue;
        const [ax, az, bx, bz] = [p.getX(i + 1) - p.getX(i), p.getZ(i + 1) - p.getZ(i), p.getX(i + 2) - p.getX(i), p.getZ(i + 2) - p.getZ(i)];
        area += Math.abs(ax * bz - az * bx) / 2;
      }
      const hexagon = (r: number) => ((3 * Math.sqrt(3)) / 2) * r * r;
      let want = 0;
      for (let k = 0; k < 5; k++) want += hexagon((0.06 - 0.022 * (k / 6)) * 1.12);
      expect(area).toBeGreaterThan(0.95 * want);
    }
  });
});
