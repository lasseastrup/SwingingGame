/** The tables the picture is lit from: the air's, the noise's and the city's (src/render). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHADE_SIZE, SKY_SIZE, airSunSine, airTransmittance, bakeAir } from '../../src/render/air';
import { CityGlow } from '../../src/render/cityGlow';
import { FLOW_SIZE, SHAPES_SIZE, bakeFlow, bakeShapes } from '../../src/render/sky/noise';

const texel = (d: Float32Array, size: readonly number[], x: number, y: number, z: number) => {
  const o = (x + size[0] * (y + size[1] * z)) * 4;
  return [d[o], d[o + 1], d[o + 2]];
};

describe('the air', () => {
  const air = bakeAir();

  it('is finite and never negative', () => {
    for (const d of [air.sky, air.shade]) {
      expect(d.length).toBeGreaterThan(0);
      for (let i = 0; i < d.length; i++) if (!(d[i] >= 0 && d[i] < 50)) throw new Error(`${d[i]} at ${i}`);
    }
    expect(air.sky.length).toBe(SKY_SIZE[0] * SKY_SIZE[1] * SKY_SIZE[2] * 4);
    expect(air.shade.length).toBe(SHADE_SIZE[0] * SHADE_SIZE[1] * SHADE_SIZE[2] * 4);
  });

  it('is blue overhead by day, warm along the horizon under a low sun, and dark at night', () => {
    const day = texel(air.sky, SKY_SIZE, SKY_SIZE[0] - 1, SKY_SIZE[1] - 1, SKY_SIZE[2] - 1);
    expect(day[2]).toBeGreaterThan(1.5 * day[0]);
    // A little above the sun's edge of the day: z is the sun's height, y the angle from it, x the height above the horizon.
    const low = texel(air.sky, SKY_SIZE, 3, 0, Math.round(SKY_SIZE[2] * 0.5));
    expect(low[0]).toBeGreaterThan(low[2]);
    const night = texel(air.sky, SKY_SIZE, SKY_SIZE[0] - 1, 0, 0);
    expect(Math.max(...night)).toBeLessThan(0.02);
  });

  it('takes the blue out of a low sun, and all of it from one that is down', () => {
    const c = new THREE.Color();
    const at = (deg: number) => airTransmittance(airSunSine(Math.sin((deg * Math.PI) / 180), 0), c).clone();
    expect(at(90).b).toBeGreaterThan(0.9);
    expect(at(12).r / at(12).b).toBeGreaterThan(1.3);
    expect(at(3).r / at(3).b).toBeGreaterThan(at(12).r / at(12).b);
    expect(at(-6).r).toBe(0);
  });
});

describe('the noise the clouds are cut from', () => {
  it('is spread evenly in every channel, and tiles', () => {
    const n = SHAPES_SIZE, d = bakeShapes();
    for (let c = 0; c < 4; c++) {
      let sum = 0, seam = 0, inside = 0;
      for (let i = c; i < d.length; i += 4) sum += d[i];
      expect(sum / n ** 3 / 255).toBeCloseTo(0.5, 1);
      for (let y = 0; y < n; y++) {
        for (let z = 0; z < n; z++) {
          const at = (x: number) => d[(x + n * (y + n * z)) * 4 + c];
          seam += Math.abs(at(0) - at(n - 1));
          inside += Math.abs(at(31) - at(30));
        }
      }
      // The step across the edge is no greater than any other.
      expect(seam).toBeLessThan(inside * 1.6);
    }
    expect(bakeFlow().length).toBe(FLOW_SIZE ** 3 * 4);
  });
});

describe("the city's light", () => {
  it('lies in pools under the lamps, and knows how high the roofs stand', () => {
    const glow = new CityGlow();
    glow.setRoofs([{ corners: [[100, 100], [140, 100], [140, 140], [100, 140]], height: 80 }]);
    glow.addLights([{ x: 0, z: 0, height: 6, color: [1, 0.7, 0.4] }]);
    glow.finish();
    expect(glow.ready).toBe(true);
    const d = (glow.texture.image as { data: Uint8Array }).data;
    const n = 640;
    const at = (x: number, z: number) => [...d.slice((Math.round(x / 2 + n / 2 - 0.5) + n * Math.round(z / 2 + n / 2 - 0.5)) * 4)].slice(0, 4);
    const under = at(1, 1), beside = at(11, 1), far = at(61, 1);
    expect(under[0]).toBeGreaterThan(beside[0]);
    expect(beside[0]).toBeGreaterThan(0);
    expect(under[0]).toBeGreaterThan(under[2]);
    expect(far[0]).toBe(0);
    expect(glow.heightAt(120, 120)).toBeGreaterThan(60);
    // The street beside it is deep, the square a way off is open.
    expect(glow.heightAt(95, 120)).toBeGreaterThan(10);
    expect(glow.heightAt(0, 0)).toBe(0);
    expect(glow.heightAt(5000, 0)).toBe(0);
    glow.dispose();
  });

  it('keeps what shines on a roof off the street under it', () => {
    const glow = new CityGlow();
    glow.addLights([{ x: 0, z: 0, height: 6, color: [1, 0.7, 0.4] }, { x: 101, z: 1, height: 2, color: [0.5, 0.4, 0.2], floor: 50 }]);
    glow.finish();
    const at = (t: { image: unknown }, x: number, z: number) => {
      const i = ((x + 1) / 2 + 319 + 640 * ((z + 1) / 2 + 319)) * 4;
      return [...(t.image as { data: Uint8Array }).data.slice(i, i + 4)];
    };
    expect(at(glow.texture, 1, 1)[0]).toBeGreaterThan(100);
    expect(at(glow.texture, 101, 1)[0]).toBe(0);
    expect(at(glow.roofTexture, 1, 1)).toEqual([0, 0, 0, 0]);
    const up = at(glow.roofTexture, 101, 1);
    expect(up[0]).toBeGreaterThan(80);
    // And how high the floor is it lies on, to a metre.
    expect((up[3] / 255) * 200).toBeCloseTo(50, 0);
    glow.dispose();
  });
});
