/** The story's visit to the Moon, as the renderer sees it: another small world, far out, with its own up. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { CITY_LONGITUDE, chartToLocal, GROUND_RADIUS } from '../../src/world/chart';
import { PlanetWorld } from '../../src/world/planet/PlanetWorld';

const world = new PlanetWorld();
const M = world.metresPerUnit;
const needle = chartToLocal(0, 0, 0, { x: 0, y: 0, z: 0 });
const up = new THREE.Vector3(needle.x, needle.y, needle.z).normalize();
const centre = up.clone().multiplyScalar(3300);
const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 10);
/** Standing on its near side, looking home. */
const pose = { position: up.clone().multiplyScalar(-63), target: up.clone().multiplyScalar(-90), up: new THREE.Vector3(0, 1, 0), fov: 44 };

describe('away on another world', () => {
  beforeEach(() => {
    world.visit(null);
    world.setTimeOfDay('night', CITY_LONGITUDE);
  });

  it('is nobody until the story says so: the shaders take the planet for the ground', () => {
    expect(world.view.uniforms.uAway.value.toArray()).toEqual([0, 0, 0, 0]);
  });

  it('puts the camera where the pose says, reckoned from the middle of that world', () => {
    world.visit(centre);
    world.placeCamera(camera, pose);
    expect(camera.position.length() * M).toBeCloseTo(3300 - 63, 3);
    const looking = camera.getWorldDirection(new THREE.Vector3());
    expect(looking.dot(up)).toBeLessThan(-0.9999);
    // A near plane far enough out for home, 3 km off, to have a depth to speak of; and home within the far one.
    expect(camera.near * M).toBeGreaterThanOrEqual(0.299);
    expect(camera.far * M).toBeGreaterThan(3300 + GROUND_RADIUS);
    // Further off from the ground, less is near.
    world.placeCamera(camera, { ...pose, position: up.clone().multiplyScalar(-190) });
    expect(camera.near * M).toBeCloseTo(4, 3);
  });

  it('has its own day and night: what faces the sun there is in the sun, whatever the hour at home', () => {
    const sun = world.sunDirection.clone();
    expect(world.daylightAt(needle)).toBeLessThan(-0.5);
    world.visit(centre);
    expect(world.daylightAt(sun.clone().multiplyScalar(60))).toBe(1);
    expect(world.daylightAt(sun.clone().multiplyScalar(-60))).toBe(-1);
    const a = world.view.uniforms.uAway.value;
    expect(new THREE.Vector3(a.x, a.y, a.z).multiplyScalar(M).distanceTo(centre)).toBeLessThan(1e-3);
    // Everything on it, and all its cameras, lie within its reach; nothing at home does.
    const reach = Math.sqrt(a.w) * M;
    expect(reach).toBeGreaterThan(300);
    expect(reach).toBeLessThan(3300 - GROUND_RADIUS - 400);
  });

  it('and leaves nothing behind when the story comes home', () => {
    world.placeCamera(camera, { ...pose, position: up.clone().multiplyScalar(740), target: needle });
    const before = { position: camera.position.clone(), near: camera.near, far: camera.far };
    world.visit(centre);
    world.placeCamera(camera, pose);
    world.visit(null);
    world.placeCamera(camera, { ...pose, position: up.clone().multiplyScalar(740), target: needle });
    expect(camera.position.distanceTo(before.position)).toBe(0);
    expect([camera.near, camera.far]).toEqual([before.near, before.far]);
    expect(world.view.uniforms.uAway.value.toArray()).toEqual([0, 0, 0, 0]);
    expect(world.daylightAt(needle)).toBeLessThan(-0.5);
    // A cut either way.
    expect(world.look.snap).toBe(true);
  });
});
