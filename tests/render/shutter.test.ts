/** The camera's shutter (src/render/post/shutter.ts): streaks of a fixed time, and none across a jump. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EXPOSURE, Shutter } from '../../src/render/post/shutter';

const M = 689;
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.0001, 8);

/** At `x` metres along a street, looking `yaw` radians to the side. */
function pose(x: number, yaw = 0, fov = 60): THREE.PerspectiveCamera {
  camera.position.set(x / M, 0, 705 / M);
  camera.rotation.set(0, yaw, 0);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

/** How far a point ahead streaks across the picture (in halves of its width) for a shutter as it stands. */
function streak(s: Shutter, blur: number): number {
  const p = new THREE.Vector3(0, 0, -0.03).applyMatrix4(camera.matrixWorld);
  const now = p.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const was = p.clone().applyMatrix4(s.last);
  return Math.abs(now.x - was.x) * s.open(blur);
}

/** `seconds` of flying along at `speed`, in frames of `dt`. */
function fly(s: Shutter, dt: number, speed = 30, seconds = 1): void {
  for (let i = 0; i * dt < seconds; i++) s.step(pose(i * dt * speed), dt, M, 5);
}

describe('the shutter', () => {
  it('is open for as long at any frame rate, but never longer than a frame', () => {
    const at = (fps: number, blur: number) => {
      const s = new Shutter();
      fly(s, 1 / fps);
      expect(s.jumped).toBe(false);
      return streak(s, blur);
    };
    const film = at(30, 1);
    expect(film).toBeGreaterThan(0);
    for (const fps of [10, 20, 24, 60]) expect(at(fps, 1) / film).toBeCloseTo(1, 1);
    // Half of it at half the setting, and half a circle at thirty frames a second is all of it at sixty.
    expect(at(30, 0.5) / film).toBeCloseTo(0.5, 2);
    expect(at(60, 3) / at(60, 1)).toBeCloseTo(1, 2);
    expect(EXPOSURE * 30).toBeCloseTo(180 / 360, 5);
  });

  it('is closed across a cut, and open again with the next frame of the new shot', () => {
    const s = new Shutter();
    fly(s, 1 / 30);
    s.drawn();
    for (const [x, yaw, fov] of [[400, 0, 60], [31, 1.2, 60], [31, 0, 38]]) {
      s.step(pose(x, yaw, fov), 1 / 30, M, 5);
      expect([s.jumped, s.cut, s.open(1)]).toEqual([true, true, 0]);
      expect(s.last.elements).toEqual(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements);
      // A fast new shot: seventy metres a second from its first frame.
      for (let i = 1; i < 4; i++) {
        s.step(pose(x + (i * 70) / 30, yaw, fov), 1 / 30, M, 5);
        expect(s.jumped).toBe(false);
        expect(s.open(1)).toBeCloseTo(0.5, 5);
      }
      expect(s.cut).toBe(true);
      s.drawn();
      expect(s.cut).toBe(false);
      fly(s, 1 / 30);
      s.drawn();
    }
  });

  it('is closed for the frame in which the phone is turned round', () => {
    const s = new Shutter();
    fly(s, 1 / 60);
    camera.aspect = 9 / 16;
    s.step(pose(30.5), 1 / 60, M, 5);
    expect([s.jumped, s.open(1)]).toEqual([true, 0]);
    s.step(pose(31), 1 / 60, M, 5);
    expect(s.jumped).toBe(false);
    camera.aspect = 16 / 9;
  });

  it('believes everything a player can do to the camera', () => {
    for (const fps of [20, 30, 60, 120]) {
      const s = new Shutter();
      const dt = 1 / fps;
      let x = 0, yaw = 0, v = 0, w = 0;
      s.step(pose(0), dt, M, 5);
      for (let t = 0; t < 4; t += dt) {
        // A slingshot (nothing to 60 m/s in a quarter of a second), a stop against a wall, a mouse thrown across the desk.
        v += Math.max(-240 * dt, Math.min(240 * dt, (t < 2 ? 60 : 0) - v));
        w += Math.max(-60 * dt, Math.min(60 * dt, (t % 1 < 0.3 ? 9 : 0) - w));
        x += v * dt;
        yaw += w * dt;
        s.step(pose(x, yaw, 60 + 12 * Math.min(1, v / 40)), dt, M, 5);
        expect(s.jumped, `${fps} fps at ${t.toFixed(2)} s`).toBe(false);
      }
    }
  });

  it('is closed for a view that is no view, and has forgotten it a frame later', () => {
    const spoil: ((c: THREE.PerspectiveCamera) => void)[] = [
      (c) => c.matrixWorld.elements.fill(Number.NaN),
      (c) => (c.matrixWorld.elements[8] = Number.NaN),
      (c) => (c.fov = Number.NaN),
    ];
    for (const how of spoil) {
      const s = new Shutter();
      fly(s, 1 / 60);
      s.drawn();
      how(pose(30.5));
      s.step(camera, 1 / 60, M, 5);
      expect(s.open(1)).toBe(0);
      expect(s.cut).toBe(true);
      s.step(pose(31), 1 / 60, M, 5);
      expect(s.open(1)).toBe(0);
      s.step(pose(31.5), 1 / 60, M, 5);
      expect(s.open(1)).toBe(1);
      expect(s.last.elements.every(Number.isFinite)).toBe(true);
    }
  });

  it('has the streaks of the last step after a run-up that nobody saw', () => {
    const s = new Shutter();
    fly(s, 1 / 60, 30, 1.5);
    const long = streak(s, 1);
    const t = new Shutter();
    fly(t, 1 / 60, 30, 0.1);
    expect(long / streak(t, 1)).toBeCloseTo(1, 1);
  });
});
