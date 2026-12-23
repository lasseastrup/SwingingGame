/**
 * One camera pose with something in it that is not a number used to leave every later picture white
 * (it stays in the renderer's history). Nothing but numbers gets past `mend`.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CameraPose } from '../../src/app/runtime';
import { mend } from '../../src/app/world';

const pose = (x = 1): CameraPose => ({ position: new THREE.Vector3(x, 2, 3), target: new THREE.Vector3(0, 0, 0), up: new THREE.Vector3(0, 1, 0), fov: 60, shift: 0 });

describe('a camera that points nowhere', () => {
  it('lets good poses through and remembers them', () => {
    const last = pose(9);
    const now = pose(5);
    expect(mend(now, last)).toBe(false);
    expect(now.position.x).toBe(5);
    expect(last.position.x).toBe(5);
    expect(last.position).not.toBe(now.position);
  });

  it('stands still for a frame instead of going white', () => {
    const spoil: ((p: CameraPose) => void)[] = [
      (p) => p.position.set(Number.NaN, 0, 0),
      (p) => p.target.set(0, Number.POSITIVE_INFINITY, 0),
      (p) => p.up.set(0, 0, 0),
      (p) => p.target.copy(p.position),
      (p) => (p.fov = Number.NaN),
    ];
    for (const s of spoil) {
      const last = pose(5);
      const now = pose(7);
      s(now);
      expect(mend(now, last)).toBe(true);
      expect(now.position.toArray()).toEqual([5, 2, 3]);
      expect(now.up.toArray()).toEqual([0, 1, 0]);
      expect(now.fov).toBe(60);
    }
  });
});
