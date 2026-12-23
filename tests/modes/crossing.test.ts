/**
 * When the hero has gone through a ring, a City Circuit gate or the Summit's goal (src/modes/crossing.ts).
 */
import { describe, expect, it } from 'vitest';
import { crossGate, crossRing, crossingAt, reachSphere, ringReached, segmentDistanceSq } from '../../src/modes/crossing';
import { at, east } from './helpers';

// A ring 15 m over the street at x = 300, facing east, radius 6.
const ring = { center: at(300, 15, 0), normal: east(300, 0), radius: 6 };

describe('crossRing', () => {
  it('counts a crossing through the hoop along its normal, and says where on the segment it was', () => {
    expect(crossRing(ring, at(298, 15, 0), at(303, 15, 0))).toBe('pass');
    expect(crossingAt.fraction).toBeCloseTo(0.4, 2);
    // Off-centre but inside: 5 m up and 2 m to the side.
    expect(crossRing(ring, at(299, 20, 2), at(301, 20, 2))).toBe('pass');
    expect(crossingAt.offset).toBeLessThan(6);
  });

  it('counts a car that only touches the hoop: it is wider than the point in its middle', () => {
    expect(crossRing(ring, at(299, 15, 7), at(301, 15, 7))).toBe('pass');
    expect(crossRing(ring, at(299, 22, 0), at(301, 22, 0))).toBe('pass');
  });

  it('is missed by whoever flies past it, and is no business of anybody a block away', () => {
    expect(crossRing(ring, at(299, 23, 0), at(301, 23, 0))).toBe('miss');
    expect(crossRing(ring, at(299, 15, 8), at(301, 15, 8))).toBe('miss');
    // Over the roofs, or over the Needle: whoever is past it is past it.
    expect(crossRing(ring, at(299, 50, 0), at(301, 50, 0))).toBe('miss');
    expect(crossRing(ring, at(299, 150, 30), at(301, 150, 30))).toBe('miss');
    expect(crossRing(ring, at(299, 15, 60), at(301, 15, 60))).toBe('none');
  });

  it('does not count a crossing the wrong way', () => {
    expect(crossRing(ring, at(302, 15, 0), at(298, 15, 0))).toBe('back');
  });

  it('needs the plane crossed: moving alongside it, stopping short or starting past it is nothing', () => {
    expect(crossRing(ring, at(295, 15, -2), at(295, 15, 2))).toBe('none');
    expect(crossRing(ring, at(290, 15, 0), at(299.5, 15, 0))).toBe('none');
    expect(crossRing(ring, at(300.5, 15, 0), at(304, 15, 0))).toBe('none');
  });

  it('counts a crossing that starts exactly on the plane once, from behind', () => {
    expect(crossRing(ring, at(299, 15, 0), ring.center)).toBe('pass');
    expect(crossRing(ring, ring.center, at(301, 15, 0))).toBe('none');
  });
});

describe('ringReached', () => {
  const rings = [100, 200, 300, 400].map((x) => ({ center: at(x, 15, 0), normal: east(x, 0), radius: 6 }));
  const past = (x: number, h = 15, z = 0) => [at(x - 2, h, z), at(x + 2, h, z)] as const;

  it('says which ring was flown through, the next one or one of the two after it', () => {
    expect(ringReached(rings, 0, ...past(100))).toBe(0);
    expect(crossingAt.through).toBe(true);
    expect(ringReached(rings, 0, ...past(200))).toBe(1);
    expect(ringReached(rings, 0, ...past(300))).toBe(2);
    expect(ringReached(rings, 1, ...past(400))).toBe(3);
    // Three further on: nobody gets there by accident, and nobody skips half a course.
    expect(ringReached(rings, 0, ...past(400))).toBe(-1);
  });

  it('or which one was flown past, however high; back past those before it is nothing', () => {
    expect(ringReached(rings, 0, ...past(100, 40))).toBe(0);
    expect(crossingAt.through).toBe(false);
    expect(ringReached(rings, 0, ...past(200, 90))).toBe(1);
    expect(crossingAt.through).toBe(false);
    expect(ringReached(rings, 0, ...past(200, 15, 60))).toBe(-1);
    expect(ringReached(rings, 1, ...past(100, 40))).toBe(-1);
    expect(ringReached(rings, 3, ...past(100))).toBe(-1);
  });
});

describe('crossGate', () => {
  // The gate out along the chart's +x axis from the city's centre, between 120 and 340 m out.
  const gate = { angle: 0, minRadius: 120, maxRadius: 340 };
  it('counts crossing it the way the circuit runs (toward increasing angle), within its stretch', () => {
    for (const x of [130, 200, 330]) expect(crossGate(gate, at(x, 20, -5), at(x, 20, 5))).toBeGreaterThanOrEqual(0);
    expect(crossGate(gate, at(200, 20, -5), at(200, 20, 5))).toBeCloseTo(0.5, 2);
  });

  it('does not count crossing it the other way, too near the centre, beyond it, or on the opposite side', () => {
    expect(crossGate(gate, at(200, 20, 5), at(200, 20, -5))).toBe(-1);
    // A short cut across downtown.
    expect(crossGate(gate, at(60, 20, -5), at(60, 20, 5))).toBe(-1);
    expect(crossGate(gate, at(420, 20, -5), at(420, 20, 5))).toBe(-1);
    expect(crossGate(gate, at(-200, 20, -5), at(-200, 20, 5))).toBe(-1);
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
