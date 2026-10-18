/**
 * The street query the swing steers by (src/world/streets.ts, `WorldQuery.streetAt`), on the
 * stand-in layout's plain grid: avenues 22 m wide along x at z = −450, −300 … 300, streets 14 m
 * wide along z at x = ±50, ±150 …
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newStreetSample } from '../src/contracts/world';
import { chartToLocal, frameAt, newFrame, scaleAt } from '../src/world/chart';
import { buildStandInLayout } from '../src/world/placeholder';
import { STREET_REACH, StreetIndex } from '../src/world/streets';

const streets = new StreetIndex(buildStandInLayout(1).streets);

/** Chart (x, h, z) → planet-local metres. */
const at = (x: number, h: number, z: number) => chartToLocal(x, h, z, new THREE.Vector3());

/** The planet-local unit vector for chart direction (dx, dz) at chart (x, z). */
function dir(x: number, z: number, dx: number, dz: number): THREE.Vector3 {
  const f = frameAt(x, z, newFrame());
  return new THREE.Vector3(f.east.x * dx + f.south.x * dz, f.east.y * dx + f.south.y * dz, f.east.z * dx + f.south.z * dz).normalize();
}

describe('the street query', () => {
  it('gives the avenue the hero is over, the way they are going, and how far off its middle', () => {
    const s = newStreetSample();
    const k = scaleAt(20, 3);
    // 3 m south of the avenue at z = 0, going east: south is to the right of east.
    expect(streets.streetAt(at(20, 30, 3), dir(20, 3, 1, 0), s)).toBe(true);
    expect(new THREE.Vector3(s.direction.x, s.direction.y, s.direction.z).dot(dir(20, 3, 1, 0))).toBeGreaterThan(0.9999);
    expect(s.offset).toBeCloseTo(-3 * k, 3);
    expect(s.distance).toBeCloseTo(3 * k, 3);
    expect(s.halfWidth).toBeCloseTo(11 * k, 3);
    // Going west, the same street runs the other way and the point is to its left.
    expect(streets.streetAt(at(20, 30, 3), dir(20, 3, -1, 0), s)).toBe(true);
    expect(new THREE.Vector3(s.direction.x, s.direction.y, s.direction.z).dot(dir(20, 3, -1, 0))).toBeGreaterThan(0.9999);
    expect(s.offset).toBeCloseTo(3 * k, 3);
  });

  it('where streets meet, gives the one running nearest the way asked', () => {
    const s = newStreetSample();
    expect(streets.streetAt(at(50, 20, 0), dir(50, 0, 0.2, -1), s)).toBe(true);
    expect(s.halfWidth).toBeCloseTo(7 * scaleAt(50, 0), 3); // the street north, not the avenue
    expect(streets.streetAt(at(50, 20, 0), dir(50, 0, 1, 0.2), s)).toBe(true);
    expect(s.halfWidth).toBeCloseTo(11 * scaleAt(50, 0), 3);
  });

  it('measures the distance past a street’s end, where its offset is no help', () => {
    const s = newStreetSample();
    // 20 m past the north–south street's south end (z = 300), on its line.
    expect(streets.streetAt(at(50, 20, 320), dir(50, 320, 0, 1), s)).toBe(true);
    expect(Math.abs(s.offset)).toBeLessThan(0.01);
    expect(s.distance).toBeCloseTo(20 * scaleAt(50, 320), 1);
  });

  it('finds nothing in the middle of a block, out of reach of every street', () => {
    // 50 m from the nearest street's middle and 75 m from the avenues'.
    expect(50 - 7).toBeGreaterThan(STREET_REACH);
    expect(streets.streetAt(at(0, 20, 75), dir(0, 75, 1, 0), newStreetSample())).toBe(false);
  });
});
