import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { QuatSpring, Spring, VecSpring, hz, quatToRotationVector, rotationVectorToQuat, springCoefficients } from '../../src/character/spring';

describe('springs', () => {
  it('critically damped: a step response never crosses the target and settles', () => {
    for (const f of [8, 10, 12, 15]) {
      const s = new Spring(1, hz(f), 1);
      let prev = s.x;
      for (let i = 0; i < 240; i++) {
        s.step(0, 1 / 120);
        expect(s.x).toBeGreaterThanOrEqual(-1e-9); // no overshoot past the target
        expect(s.x).toBeLessThanOrEqual(prev + 1e-12); // monotonic approach
        prev = s.x;
      }
      expect(Math.abs(s.x)).toBeLessThan(1e-3);
    }
  });

  it('critically damped: overshoot after a moving target stops is bounded', () => {
    // The target ramps then stops; a critically damped follower may cross by at most a little.
    const s = new Spring(0, hz(10), 1);
    let target = 0;
    let maxOver = 0;
    for (let i = 0; i < 600; i++) {
      if (i < 120) target += 2 / 120; // 2 units/s for 1 s
      s.step(target, 1 / 120);
      if (i >= 120) maxOver = Math.max(maxOver, s.x - target);
    }
    // For x'' = −ω²(x − g) − 2ωx' released at the ramp's steady state the overshoot is 2v/(ω·e²).
    expect(maxOver).toBeLessThan((2 * 2) / (hz(10) * Math.E * Math.E) + 1e-6);
    expect(Math.abs(s.x - target)).toBeLessThan(1e-4);
  });

  it('underdamped overshoot matches the textbook bound', () => {
    const zeta = 0.7;
    const s = new Spring(1, hz(10), zeta);
    let min = 1;
    for (let i = 0; i < 600; i++) min = Math.min(min, s.step(0, 1 / 240));
    const bound = Math.exp((-Math.PI * zeta) / Math.sqrt(1 - zeta * zeta));
    expect(-min).toBeLessThan(bound + 1e-6);
    expect(-min).toBeGreaterThan(bound * 0.9);
  });

  it('is exact: the same motion at 30 and 240 frames per second', () => {
    for (const zeta of [0.5, 1, 1.6]) {
      const a = new Spring(1, hz(9), zeta);
      const b = new Spring(1, hz(9), zeta);
      a.v = b.v = -3;
      for (let i = 0; i < 30; i++) a.step(0.25, 1 / 30);
      for (let i = 0; i < 240; i++) b.step(0.25, 1 / 240);
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.v).toBeCloseTo(b.v, 7);
    }
  });

  it('is stable for huge frames', () => {
    const s = new Spring(5, hz(15), 1);
    s.step(0, 10);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(Math.abs(s.x)).toBeLessThan(1e-6);
    const c = springCoefficients(hz(15), 1, 0, { a: 0, b: 0, c: 0, d: 0 });
    expect(c.a).toBe(1);
  });

  it('vector springs move each component like the scalar spring', () => {
    const v = new VecSpring(hz(12), 1);
    v.x.set(1, -2, 3);
    const s = new Spring(1, hz(12), 1);
    for (let i = 0; i < 20; i++) {
      v.step(new Vector3(0, 0, 0), 1 / 60);
      s.step(0, 1 / 60);
    }
    expect(v.x.x).toBeCloseTo(s.x, 12);
    expect(v.x.y).toBeCloseTo(-2 * s.x, 12);
  });

  it('rotation springs take the short way and settle without overshoot', () => {
    const q = new QuatSpring(hz(10), 1);
    q.q.setFromAxisAngle(new Vector3(0, 1, 0), 0);
    const target = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (170 * Math.PI) / 180);
    let prevAngle = Math.PI;
    for (let i = 0; i < 120; i++) {
      q.step(target, 1 / 60);
      const angle = q.q.angleTo(target);
      expect(angle).toBeLessThanOrEqual(prevAngle + 1e-6); // angleTo is acos: ~1e-7 noise near 0
      prevAngle = angle;
      // It turns about +Y the short way (positive angle), never round the long way through −Y.
      const yaw = 2 * Math.atan2(q.q.y, q.q.w);
      expect(yaw).toBeGreaterThan(-1e-6);
    }
    expect(q.q.angleTo(target)).toBeLessThan(1e-3);
  });

  it('rotation vectors round-trip', () => {
    const v = new Vector3(0.3, -1.2, 0.8);
    const back = quatToRotationVector(rotationVectorToQuat(v, new Quaternion()), new Vector3());
    expect(back.distanceTo(v)).toBeLessThan(1e-9);
    const tiny = quatToRotationVector(rotationVectorToQuat(new Vector3(1e-12, 0, 0), new Quaternion()), new Vector3());
    expect(Number.isFinite(tiny.x)).toBe(true);
  });
});
