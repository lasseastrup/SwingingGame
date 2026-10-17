import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { solveTwoBone } from '../../src/character/ik';
import { mulberry32 } from '../../src/core/rng';

const rand = mulberry32(1234);
const r = (a: number, b: number) => a + (b - a) * rand();
const randomUnit = () => new Vector3(r(-1, 1), r(-1, 1), r(-1, 1)).normalize();

describe('two-bone IK', () => {
  it('reaches reachable targets within 1 cm, with exact bone lengths', () => {
    const mid = new Vector3();
    const end = new Vector3();
    for (let i = 0; i < 2000; i++) {
      const l1 = r(0.2, 0.5);
      const l2 = r(0.2, 0.5);
      const root = new Vector3(r(-700, 700), r(-700, 700), r(-700, 700));
      const reach = r(Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.005);
      const target = root.clone().addScaledVector(randomUnit(), reach);
      const err = solveTwoBone(root, target, randomUnit(), l1, l2, mid, end);
      expect(end.distanceTo(target)).toBeLessThan(0.01);
      expect(err).toBeLessThan(0.01);
      expect(mid.distanceTo(root)).toBeCloseTo(l1, 4);
      expect(end.distanceTo(mid)).toBeCloseTo(l2, 4);
    }
  });

  it('bends toward the pole', () => {
    const mid = new Vector3();
    const end = new Vector3();
    const root = new Vector3(0, 1, 0);
    solveTwoBone(root, new Vector3(0, 0.3, 0.1), new Vector3(0, 0, 1), 0.42, 0.42, mid, end);
    expect(mid.z).toBeGreaterThan(0.2); // the knee points forward
    solveTwoBone(root, new Vector3(0, 0.3, 0.1), new Vector3(0, 0, -1), 0.42, 0.42, mid, end);
    expect(mid.z).toBeLessThan(0);
  });

  it('degrades gracefully when the target is out of reach: straight at it, fully extended', () => {
    const mid = new Vector3();
    const end = new Vector3();
    for (let i = 0; i < 500; i++) {
      const root = new Vector3(r(-5, 5), r(-5, 5), r(-5, 5));
      const dir = randomUnit();
      const far = r(1.0, 50);
      const target = root.clone().addScaledVector(dir, far);
      const err = solveTwoBone(root, target, randomUnit(), 0.42, 0.42, mid, end);
      expect(err).toBeCloseTo(far - 0.84, 3);
      expect(end.clone().sub(root).normalize().dot(dir)).toBeGreaterThan(0.9999);
      expect(end.distanceTo(root)).toBeCloseTo(0.84, 3);
    }
  });

  it('folds for targets inside the root and never returns NaN', () => {
    const mid = new Vector3();
    const end = new Vector3();
    const bad = [new Vector3(0, 0, 0), new Vector3(NaN, 0, 0), new Vector3(Infinity, 1, 0)];
    const root = new Vector3(0, 0, 0);
    for (const target of [new Vector3(0, 0, 0), new Vector3(1e-9, 0, 0), new Vector3(0.001, 0, 0)]) {
      for (const pole of [...bad, new Vector3(1, 0, 0), new Vector3(0, 0, 1)]) {
        solveTwoBone(root, target, pole, 0.3, 0.28, mid, end);
        for (const v of [mid, end]) expect(Number.isFinite(v.x + v.y + v.z)).toBe(true);
        expect(mid.length()).toBeCloseTo(0.3, 4);
        expect(end.distanceTo(mid)).toBeCloseTo(0.28, 4);
      }
    }
    // A pole along the reach line still gives a clean bend.
    solveTwoBone(root, new Vector3(0, -0.5, 0), new Vector3(0, -1, 0), 0.3, 0.3, mid, end);
    expect(Number.isFinite(mid.x + mid.y + mid.z)).toBe(true);
    expect(end.distanceTo(new Vector3(0, -0.5, 0))).toBeLessThan(1e-6);
  });

  it('soft IK eases into full extension without a kink', () => {
    const mid = new Vector3();
    const end = new Vector3();
    const root = new Vector3();
    let prev = 0;
    let maxStep = 0;
    for (let d = 0.6; d <= 1.2; d += 0.001) {
      solveTwoBone(root, new Vector3(0, -d, 0), new Vector3(0, 0, 1), 0.42, 0.42, mid, end, { soft: 0.96 });
      const reach = end.length();
      if (d > 0.6) maxStep = Math.max(maxStep, reach - prev);
      expect(reach).toBeLessThan(0.84);
      prev = reach;
    }
    expect(maxStep).toBeLessThan(0.0011); // the reach never moves faster than the target
  });
});
