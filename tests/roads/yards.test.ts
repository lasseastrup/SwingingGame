import { describe, expect, it, vi } from 'vitest';
import { generateCityPlan } from '../../src/world/layout/index';
import { PavingIndex } from '../../src/world/layout/clearance';
import { contains } from '../../src/world/layout/polygon';
import type { Point2 } from '../../src/contracts/city';
import { cityOutlineFor } from '../../src/world/planet/config';
import { buildYardPieces, cityYards, wallSpans } from '../../src/world/roads/yards';
import { GroundLight } from '../../src/world/roads/light';
import { GROUND, GROUND_NOISE_SIZE, groundNoise } from '../../src/world/roads/ground';

vi.setConfig({ testTimeout: 120_000 });

describe('the ground between the buildings', () => {
  for (const seed of [5150, 1]) {
    const city = generateCityPlan(seed, cityOutlineFor(seed));
    const yards = cityYards(city);

    it(`leaves no bare ground inside the Edge Road and lies on no carriageway (seed ${seed})`, () => {
      const paving = new PavingIndex(city.flat.pieces, ['concrete', 'asphalt', 'grass']);
      const road = new PavingIndex(city.flat.pieces, ['asphalt']);
      const bare: string[] = [];
      const over: string[] = [];
      for (let x = -600; x <= 600; x += 3) {
        for (let z = -600; z <= 600; z += 3) {
          if (!contains(city.plan.edge as Point2[], x, z)) continue;
          const yard = yards.some((y) => contains(y.polygon, x, z));
          if (paving.pointClearance(x, z, 0.5) === 0) {
            if (yard && road.pointClearance(x, z, 0.5) === 0) over.push(`${x},${z}`);
          } else if (!yard && !city.parks.some((p) => contains(p.lawn, x, z))) bare.push(`${x},${z}`);
        }
      }
      expect(bare).toEqual([]);
      expect(over.length, over.join(' ')).toBeLessThanOrEqual(1);
    });

    it(`covers each yard exactly once with its grid (seed ${seed})`, () => {
      const pieces = buildYardPieces(yards, 4);
      yards.forEach((y, i) => {
        const { positions: p, indices: t } = pieces[i].mesh;
        let grid = 0;
        for (let k = 0; k < t.length; k += 3) {
          const [a, b, c] = [t[k] * 3, t[k + 1] * 3, t[k + 2] * 3];
          const up = (p[c] - p[a]) * (p[b + 2] - p[a + 2]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
          expect(up).toBeGreaterThan(-1e-6);
          grid += up / 2;
        }
        let area = 0;
        y.polygon.forEach(([x0, z0], k) => {
          const [x1, z1] = y.polygon[(k + 1) % y.polygon.length];
          area += (x0 * z1 - x1 * z0) / 2;
        });
        expect(Math.abs(grid - area)).toBeLessThan(0.01 * area + 0.1);
      });
    });
  }

  it('lays the compass round the Needle and lawns among the houses', () => {
    const city = generateCityPlan(5150, cityOutlineFor(5150));
    const yards = cityYards(city);
    expect(yards.filter((y) => y.kind === GROUND.compass).length).toBe(1);
    for (const y of yards) {
      if (y.district === 'residential') expect(y.kind).toBe(GROUND.lawn);
      if (y.district === 'downtown' || y.district === 'midtown') expect(y.kind).not.toBe(GROUND.lawn);
    }
  });

  it('knows how much room there is between the walls', () => {
    const city = generateCityPlan(5150, cityOutlineFor(5150));
    const light = new GroundLight(wallSpans(city.layout));
    const lot = city.layout.lots.find((l) => l.district === 'midtown')!;
    const cx = lot.outline.reduce((s, p) => s + p[0], 0) / lot.outline.length;
    const cz = lot.outline.reduce((s, p) => s + p[1], 0) / lot.outline.length;
    expect(light.room(cx, cz)).toBe(0);
    expect(light.room(0, 100000)).toBeGreaterThan(5);
    const shade = { light: 0, sky: 0 };
    light.at(0, 100000, shade);
    expect(shade).toEqual({ light: 0, sky: 1 });
    light.addLamps([{ x: 5000, z: 5000 }]);
    light.at(5000, 5000, shade);
    const under = shade.light;
    light.at(5006, 5000, shade);
    expect(under).toBeGreaterThan(0.8);
    expect(shade.light).toBeGreaterThan(0);
    expect(shade.light).toBeLessThan(under);
  });

  it('draws the same noise every time, all of it, in bites', () => {
    const a = new Uint8Array(GROUND_NOISE_SIZE * GROUND_NOISE_SIZE * 4);
    const b = new Uint8Array(a.length);
    expect([...groundNoise(a)].length).toBeGreaterThan(5);
    for (const _ of groundNoise(b)) void _;
    expect(a).toEqual(b);
    // Every channel's mean is near the middle, so what fades to it with distance keeps its tone.
    for (let c = 0; c < 2; c++) {
      let sum = 0;
      for (let i = c; i < a.length; i += 4) sum += a[i];
      expect(Math.abs(sum / (a.length / 4) - 127)).toBeLessThan(12);
    }
  });
});
