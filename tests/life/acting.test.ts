import { describe, expect, it } from 'vitest';
import { POSE_SIZE, relax, snap } from '../../src/life/cast/puppet/acting';
import { P } from '../../src/life/cast/puppet/rig';

/** The largest any channel gets on its way to 1 from 0, and where all of them end after two seconds. */
function travel(dt: number): { most: number; end: number[] } {
  const pose = new Float32Array(POSE_SIZE);
  const vel = new Float32Array(POSE_SIZE);
  const want = new Float32Array(POSE_SIZE);
  snap(pose, vel, want, 0, 0);
  want.fill(1);
  let most = 0;
  for (let t = 0; t < 2; t += dt) {
    relax(pose, vel, want, 0, 0, dt);
    for (const x of pose) most = Math.max(most, Math.abs(x));
  }
  return { most, end: [...pose] };
}

describe('the puppets’ springs', () => {
  // A phone that manages thirty frames, or a puppet far away that gets every fifth: the eyes used to
  // leave the face at exactly thirty, and only while somebody was talking.
  it.each([1 / 120, 1 / 60, 1 / 40, 1 / 30, 1 / 24, 0.1])('arrive whatever the frame rate (%f s)', (dt) => {
    const { most, end } = travel(dt);
    expect(most).toBeLessThan(1.65);
    for (let i = 0; i < POSE_SIZE; i++) expect(end[i], `channel ${i}`).toBeCloseTo(1, 0);
    expect(end[P.lookX]).toBeCloseTo(1, 2);
    expect(end[P.open]).toBeCloseTo(1, 2);
  });
});
