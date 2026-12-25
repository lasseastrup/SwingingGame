/**
 * Moving solids (src/world/bodies.ts): the registry's slots, and the simulation's questions answered
 * with a moving box in the world.
 */
import { describe, expect, it } from 'vitest';
import { newAnchorFeature, newGroundSample, newRayHit, newSphereContact, OBJECT_IDS, vec3, type WorldQuery } from '../../src/contracts/world';
import { Bodies, LivingWorld } from '../../src/world/bodies';

/** Nothing but a wall at x = 50 for rays, so the nearer of two hits has to win. */
const EMPTY: WorldQuery = {
  raycast(o, d, max, out) {
    if (d.x <= 0) return false;
    const t = (50 - o.x) / d.x;
    if (t < 0 || t > max) return false;
    out.distance = t;
    out.point = { x: 50, y: o.y + d.y * t, z: o.z + d.z * t };
    out.normal = vec3(-1, 0, 0);
    out.surface = 'wall';
    out.objectId = 7;
    return true;
  },
  collideSphere: () => 0,
  groundAt: (_p, out) => out,
  anchorFeaturesNear: () => 0,
};

function bus(bodies: Bodies) {
  const b = bodies.add('vehicle');
  b.active = true;
  b.position = vec3(10, 0, 0);
  b.velocity = vec3(0, 0, 12);
  b.half = vec3(1.25, 1.5, 5);
  return b;
}

describe('the registry of moving bodies', () => {
  it('hands out ids from the dynamic range and reuses freed slots', () => {
    const r = new Bodies();
    const a = r.add('vehicle');
    const b = r.add('cow');
    expect([a.id, b.id]).toEqual([OBJECT_IDS.DYNAMIC, OBJECT_IDS.DYNAMIC + 1]);
    r.remove(a);
    expect(r.get(a.id)).toBeNull();
    expect(r.add('blimp').id).toBe(OBJECT_IDS.DYNAMIC);
    expect(r.get(b.id)).toBe(b);
    expect(r.get(12)).toBeNull();
  });

  it('finds active bodies by their bounding spheres', () => {
    const r = new Bodies();
    const b = bus(r);
    const out = [b, b];
    expect(r.near(vec3(0, 0, 0), 5, out)).toBe(1);
    expect(r.near(vec3(0, 0, 0), 4, out)).toBe(0);
    b.active = false;
    expect(r.near(vec3(0, 0, 0), 50, out)).toBe(0);
  });
});

describe('the world with moving bodies in it', () => {
  it('stops rays at a body, nearer than the wall behind it, and lets them past above it', () => {
    const r = new Bodies();
    const b = bus(r);
    const w = new LivingWorld(EMPTY, r);
    w.beginStep(vec3(), 0);
    const hit = newRayHit();
    expect(w.raycast(vec3(), vec3(1, 0, 0), 100, hit)).toBe(true);
    expect(hit.objectId).toBe(b.id);
    expect(hit.distance).toBeCloseTo(8.75);
    expect(hit.normal.x).toBeCloseTo(-1);
    expect(w.raycast(vec3(0, 2, 0), vec3(1, 0, 0), 100, hit)).toBe(true);
    expect(hit.objectId).toBe(7);
    expect(w.raycast(vec3(), vec3(1, 0, 0), 5, hit)).toBe(false);
  });

  it('carries bodies along their velocity within the frame', () => {
    const r = new Bodies();
    bus(r);
    const w = new LivingWorld(EMPTY, r);
    const hit = newRayHit();
    w.beginStep(vec3(), -0.5); // half a second before its written place: 6 m back along z
    expect(w.raycast(vec3(0, 0, 0), vec3(1, 0, 0), 20, hit)).toBe(false);
    expect(w.raycast(vec3(0, 0, -6), vec3(1, 0, 0), 20, hit)).toBe(true);
  });

  it('pushes a sphere out of the side, on to the roof, and up when the centre is inside', () => {
    const r = new Bodies();
    const b = bus(r);
    const w = new LivingWorld(EMPTY, r);
    w.beginStep(vec3(), 0);
    const out = [newSphereContact(), newSphereContact()];
    expect(w.collideSphere(vec3(8.5, 0, 0), 0.5, out)).toBe(1);
    expect(out[0].normal.x).toBeCloseTo(-1);
    expect(out[0].depth).toBeCloseTo(0.25);
    expect(out[0].surface).toBe('prop');
    expect(w.collideSphere(vec3(10, 1.9, 2), 0.5, out)).toBe(1);
    expect(out[0].normal.y).toBeCloseTo(1);
    expect(out[0].depth).toBeCloseTo(0.1);
    expect(out[0].surface).toBe('roof');
    expect(out[0].objectId).toBe(b.id);
    expect(w.collideSphere(vec3(10, 1, 0), 0.5, out)).toBe(1);
    expect(out[0].normal.y).toBeCloseTo(1);
    expect(out[0].depth).toBeCloseTo(1);
    expect(w.collideSphere(vec3(10, 5, 0), 0.5, out)).toBe(0);
  });

  it('keeps the deepest contacts first when there are more than fit', () => {
    const r = new Bodies();
    const a = bus(r);
    const b = bus(r);
    b.position = vec3(10, 0.05, 0);
    const w = new LivingWorld(EMPTY, r);
    w.beginStep(vec3(), 0);
    const out = [newSphereContact()];
    expect(w.collideSphere(vec3(10, 1.9, 0), 0.5, out)).toBe(1);
    expect(out[0].objectId).toBe(b.id);
    const two = [newSphereContact(), newSphereContact()];
    expect(w.collideSphere(vec3(10, 1.9, 0), 0.5, two)).toBe(2);
    expect(two.map((c) => c.objectId)).toEqual([b.id, a.id]);
  });

  it('offers bodies as anchors, by the roof or from underneath, and says how fast they go', () => {
    const r = new Bodies();
    const b = bus(r);
    const blimp = r.add('blimp');
    blimp.active = true;
    blimp.position = vec3(0, 40, 0);
    blimp.half = vec3(5, 6, 15);
    const w = new LivingWorld(EMPTY, r);
    w.beginStep(vec3(), 0);
    const out = [newAnchorFeature(), newAnchorFeature(), newAnchorFeature()];
    expect(w.anchorFeaturesNear(vec3(), 60, out)).toBe(2);
    expect(out[0]).toMatchObject({ kind: 'body', objectId: b.id });
    expect(out[0].position.y).toBeCloseTo(1.5);
    expect(out[1].position.y).toBeCloseTo(34);
    expect(out[1].normal.y).toBeCloseTo(-1);
    const v = vec3();
    expect(w.velocityOf(b.id, v)).toBe(true);
    expect(v).toEqual({ x: 0, y: 0, z: 12 });
    expect(w.velocityOf(7, v)).toBe(false);
    expect(w.groundAt(vec3(), newGroundSample()).water).toBe(false);
  });

  it('says what a car can stand on: a bus, not what floats, nor what has gone soft or away', () => {
    const r = new Bodies();
    const w = new LivingWorld(EMPTY, r);
    const b = bus(r);
    expect(w.carries(b.id)).toBe(true);
    for (const kind of ['blimp', 'balloon', 'cow'] as const) {
      const f = r.add(kind);
      f.active = true;
      expect(w.carries(f.id), kind).toBe(false);
    }
    b.solid = false;
    expect(w.carries(b.id)).toBe(false);
    b.solid = true;
    b.active = false;
    expect(w.carries(b.id)).toBe(false);
    expect(w.carries(7)).toBe(false);
  });
});
