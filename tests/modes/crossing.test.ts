/**
 * When the hero has gone through a ring, a Lap gate or the Summit's goal (src/modes/crossing.ts).
 */
import { describe, expect, it } from 'vitest';
import { crossGate, crossRing, crossingAt, reachSphere, segmentDistanceSq } from '../../src/modes/crossing';
import { GATE_LATITUDE } from '../../src/modes/challenge';
import { GROUND_RADIUS } from '../../src/world/chart';
import { at, east } from './helpers';

// A ring 15 m over the central avenue at x = 1000, facing east, radius 6.
const ring = { center: at(1000, 15, 0), normal: east(1000, 0), radius: 6 };

describe('crossRing', () => {
  it('counts a crossing through the hoop along its normal, and says where on the segment it was', () => {
    expect(crossRing(ring, at(998, 15, 0), at(1003, 15, 0))).toBe('pass');
    expect(crossingAt.fraction).toBeCloseTo(0.4, 2);
    // Off-centre but inside: 5 m up and 2 m to the side.
    expect(crossRing(ring, at(999, 20, 2), at(1001, 20, 2))).toBe('pass');
    expect(crossingAt.offset).toBeLessThan(6);
  });

  it('does not count a graze outside the radius (a near one is a miss)', () => {
    expect(crossRing(ring, at(999, 22, 0), at(1001, 22, 0))).toBe('miss');
    expect(crossRing(ring, at(999, 15, 6.5), at(1001, 15, 6.5))).toBe('miss');
    expect(crossRing(ring, at(999, 15, 40), at(1001, 15, 40))).toBe('none');
  });

  it('does not count a crossing the wrong way', () => {
    expect(crossRing(ring, at(1002, 15, 0), at(998, 15, 0))).toBe('back');
  });

  it('needs the plane crossed: moving alongside it, stopping short or starting past it is nothing', () => {
    expect(crossRing(ring, at(995, 15, -2), at(995, 15, 2))).toBe('none');
    expect(crossRing(ring, at(990, 15, 0), at(999.5, 15, 0))).toBe('none');
    expect(crossRing(ring, at(1000.5, 15, 0), at(1004, 15, 0))).toBe('none');
  });

  it('counts a crossing that starts exactly on the plane once, from behind', () => {
    expect(crossRing(ring, at(999, 15, 0), ring.center)).toBe('pass');
    expect(crossRing(ring, ring.center, at(1001, 15, 0))).toBe('none');
  });
});

describe('crossGate', () => {
  const lon = 1000 / GROUND_RADIUS;
  it('counts crossing the meridian eastward anywhere across the belt', () => {
    for (const z of [-300, -150, 0, 150, 300]) expect(crossGate(lon, GATE_LATITUDE, at(995, 20, z), at(1005, 20, z))).toBeGreaterThanOrEqual(0);
    expect(crossGate(lon, GATE_LATITUDE, at(995, 20, 0), at(1005, 20, 0))).toBeCloseTo(0.5, 2);
  });

  it('does not count crossing westward, beyond the belt, or at the opposite meridian', () => {
    expect(crossGate(lon, GATE_LATITUDE, at(1005, 20, 0), at(995, 20, 0))).toBe(-1);
    expect(crossGate(lon, GATE_LATITUDE, at(995, 20, 420), at(1005, 20, 420))).toBe(-1);
    const opposite = 1000 + Math.PI * GROUND_RADIUS;
    expect(crossGate(lon, GATE_LATITUDE, at(opposite - 5, 20, 0), at(opposite + 5, 20, 0))).toBe(-1);
  });
});

describe('reachSphere and segmentDistanceSq', () => {
  const goal = at(500, 180, 40);
  it('finds where a segment first comes within the radius', () => {
    const t = reachSphere(goal, 6, at(500, 170, 40), at(500, 180, 40));
    expect(t).toBeGreaterThan(0.3);
    expect(t).toBeLessThan(0.5);
    expect(reachSphere(goal, 6, at(520, 170, 40), at(520, 190, 40))).toBe(-1);
    expect(reachSphere(goal, 6, at(500, 178, 40), at(500, 160, 40))).toBe(0);
  });

  it('measures the closest approach of a segment', () => {
    const d = Math.sqrt(segmentDistanceSq(goal, at(490, 183, 40), at(510, 183, 40)));
    expect(d).toBeGreaterThan(2.5);
    expect(d).toBeLessThan(3.5);
  });
});
