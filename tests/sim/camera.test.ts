import { describe, expect, it } from 'vitest';
import { copyPlayerSnapshot, newPlayerSnapshot, type PlayerSnapshot } from '../../src/contracts/game';
import { newSphereContact } from '../../src/contracts/world';
import { CAMERA, CameraRig, newCameraPose } from '../../src/sim/camera';
import { at, axes, standIn } from './helpers';

/** A hero at chart (x, h, z) moving east at `speed`. */
function hero(x: number, h: number, z: number, speed: number): PlayerSnapshot {
  const s = newPlayerSnapshot();
  const p = at(x, h, z);
  const { east, up } = axes(x, z);
  s.position = { x: p.x, y: p.y, z: p.z };
  s.velocity = { x: east.x * speed, y: east.y * speed, z: east.z * speed };
  s.up = { x: up.x, y: up.y, z: up.z };
  s.heading = { x: east.x, y: east.y, z: east.z };
  s.speed = speed;
  s.mode = 'airborne';
  return s;
}

describe('camera rig (DESIGN §8)', () => {
  it('sits behind and above the hero, further back and wider at speed', () => {
    const world = standIn().query;
    for (const [speed, fovMin, fovMax] of [
      [0, CAMERA.fovRest - 0.5, CAMERA.fovRest + 0.5],
      [45, CAMERA.fovFast - 1, CAMERA.fovFast + 0.5],
    ] as const) {
      const rig = new CameraRig(world);
      const s = hero(300, 30, 0, speed);
      rig.reset(s);
      const pose = rig.update(1 / 60, s, s, 1, []);
      const { east, up } = axes(300, 0);
      const d = { x: pose.position.x - s.position.x, y: pose.position.y - s.position.y, z: pose.position.z - s.position.z };
      const back = -(d.x * east.x + d.y * east.y + d.z * east.z);
      const above = d.x * up.x + d.y * up.y + d.z * up.z;
      expect(back).toBeGreaterThan(CAMERA.distanceRest - 1.5);
      expect(back).toBeLessThan(CAMERA.distanceFast + 0.5);
      expect(above).toBeGreaterThan(0.5);
      expect(pose.fov).toBeGreaterThan(fovMin);
      expect(pose.fov).toBeLessThan(fovMax);
      // Looks ahead of the hero, not at it.
      const ahead = (pose.target.x - s.position.x) * east.x + (pose.target.y - s.position.y) * east.y + (pose.target.z - s.position.z) * east.z;
      expect(ahead).toBeGreaterThanOrEqual(speed > 0 ? 5 : -0.01);
    }
  });

  it('never ends up inside a building: pulls in when a wall is behind the hero', () => {
    const world = standIn().query;
    const rig = new CameraRig(world);
    const contacts = [newSphereContact(), newSphereContact()];
    // In the cross street at x≈250, 20 m up and just south of the avenue, facing east: the wanted
    // camera position, 6.5 m behind, lies inside the corner building that ends at x≈240.
    let pulledIn = 0;
    for (let i = 0; i < 40; i++) {
      const s = hero(241 + i * 0.5, 20, 30, 2);
      rig.reset(s);
      const pose = rig.update(1 / 60, s, s, 1, []);
      expect(world.collideSphere(pose.position, 0.1, contacts)).toBe(0);
      const d = Math.hypot(pose.position.x - s.position.x, pose.position.y - s.position.y, pose.position.z - s.position.z);
      if (d < CAMERA.distanceRest - 1) pulledIn++;
    }
    expect(pulledIn).toBeGreaterThan(5);
  });

  it('dives in from orbit to the chase pose over the planet, not through it', () => {
    const world = standIn().query;
    const rig = new CameraRig(world);
    const s = hero(300, 30, 0, 20);
    rig.reset(s);
    const orbit = newCameraPose();
    orbit.position = { x: 2600, y: 1400, z: 1800 };
    orbit.target = { x: 0, y: 0, z: 0 };
    orbit.up = { x: 0, y: 1, z: 0 };
    orbit.fov = 40;
    rig.startDiveIn(orbit, 2);
    const prev = newPlayerSnapshot();
    copyPlayerSnapshot(s, prev);
    const first = rig.update(1 / 60, prev, s, 1, []);
    expect(Math.hypot(first.position.x - 2600, first.position.y - 1400, first.position.z - 1800)).toBeLessThan(50);
    let lowest = Infinity;
    for (let i = 0; i < 130; i++) {
      const pose = rig.update(1 / 60, prev, s, 1, []);
      lowest = Math.min(lowest, Math.hypot(pose.position.x, pose.position.y, pose.position.z));
    }
    expect(rig.divingIn).toBe(false);
    expect(lowest).toBeGreaterThan(700);
    const chase = new CameraRig(world);
    chase.reset(s);
    const end = rig.update(1 / 60, prev, s, 1, []);
    const want = chase.update(1 / 60, prev, s, 1, []);
    expect(Math.hypot(end.position.x - want.position.x, end.position.y - want.position.y, end.position.z - want.position.z)).toBeLessThan(0.5);
  });
});
