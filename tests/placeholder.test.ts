import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { shoelace2 } from '../src/contracts/city';
import { newAnchorFeature, newGroundSample, newRayHit, newSphereContact } from '../src/contracts/world';
import { GROUND_RADIUS, chartToLocal, localToChart } from '../src/world/chart';
import { buildPlaceholderWorld, buildStandInLayout } from '../src/world/placeholder';

const world = buildPlaceholderWorld(1);

describe('stand-in layout', () => {
  it('is deterministic per seed', () => {
    const a = buildStandInLayout(7);
    const b = buildStandInLayout(7);
    expect(JSON.stringify(a.lots)).toBe(JSON.stringify(b.lots));
    expect(JSON.stringify(buildStandInLayout(8).lots)).not.toBe(JSON.stringify(a.lots));
  });

  it('makes valid lots: positive area, sane storeys, front edge in range', () => {
    for (const lot of world.layout.lots) {
      expect(shoelace2(lot.outline)).toBeGreaterThan(0);
      expect(lot.outline.length).toBe(4);
      expect(lot.storeys[0]).toBeGreaterThanOrEqual(1);
      expect(lot.storeys[1]).toBeGreaterThanOrEqual(lot.storeys[0]);
      expect(lot.frontEdge).toBeGreaterThanOrEqual(0);
      expect(lot.frontEdge).toBeLessThan(lot.outline.length);
    }
    expect(world.layout.lots.length).toBeGreaterThan(200);
    // The bots' rows are downtown and midtown; the northern row has the low districts.
    expect(new Set(world.layout.districts.map((d) => d.id))).toEqual(new Set(['downtown', 'midtown', 'oldtown', 'harbour', 'residential']));
  });
});

describe('placeholder world query', () => {
  const q = world.query;

  it('spawns on a roof', () => {
    const c = localToChart(world.spawn.position.x, world.spawn.position.y, world.spawn.position.z, { x: 0, y: 0, z: 0 });
    expect(c.y).toBeGreaterThan(40);
    const hit = newRayHit();
    const down = world.spawn.position.clone().normalize().negate();
    expect(q.raycast(world.spawn.position, down, 10, hit)).toBe(true);
    expect(hit.surface).toBe('roof');
    expect(hit.distance).toBeGreaterThan(0.5);
    expect(hit.distance).toBeLessThan(1.5);
  });

  it('hits the ground straight down in the middle of an avenue', () => {
    const p = chartToLocal(0, 30, 0, new THREE.Vector3());
    const hit = newRayHit();
    expect(q.raycast(p, p.clone().normalize().negate(), 100, hit)).toBe(true);
    expect(hit.surface).toBe('ground');
    expect(hit.distance).toBeCloseTo(30, 3);
    expect(hit.objectId).toBe(-1);
  });

  it('hits walls when looking sideways down a block', () => {
    // From the middle of avenue 0 at z = 0, looking south into a lot of the block between avenues.
    const p = chartToLocal(75, 10, 0, new THREE.Vector3());
    const ahead = chartToLocal(75, 10, 60, new THREE.Vector3()).sub(p).normalize();
    const hit = newRayHit();
    expect(q.raycast(p, ahead, 80, hit)).toBe(true);
    expect(hit.surface).toBe('wall');
    expect(hit.objectId).toBeGreaterThanOrEqual(0);
  });

  it('finds no contacts in open air and contacts against a wall', () => {
    const contacts = [newSphereContact(), newSphereContact(), newSphereContact(), newSphereContact()];
    const air = chartToLocal(0, 10, 0, new THREE.Vector3());
    expect(q.collideSphere(air, 0.45, contacts)).toBe(0);

    const p = chartToLocal(75, 10, 0, new THREE.Vector3());
    const ahead = chartToLocal(75, 10, 60, new THREE.Vector3()).sub(p).normalize();
    const hit = newRayHit();
    expect(q.raycast(p, ahead, 80, hit)).toBe(true);
    // Put the sphere 0.2 m into the wall.
    const c = new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z).addScaledVector(ahead, 0.2);
    const n = q.collideSphere(c, 0.45, contacts);
    expect(n).toBeGreaterThan(0);
    expect(contacts[0].depth).toBeGreaterThan(0.5);
    // The push points back toward where the ray came from.
    expect(contacts[0].normal.x * ahead.x + contacts[0].normal.y * ahead.y + contacts[0].normal.z * ahead.z).toBeLessThan(-0.9);
  });

  it('reports the city ground as a sphere', () => {
    const g = newGroundSample();
    q.groundAt(chartToLocal(321, 50, -77, new THREE.Vector3()), g);
    expect(g.radius).toBe(GROUND_RADIUS);
    expect(g.water).toBe(false);
  });

  it('finds roof corners near the spawn', () => {
    const out = Array.from({ length: 32 }, newAnchorFeature);
    const n = q.anchorFeaturesNear(world.spawn.position, 60, out);
    expect(n).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < n; i++) expect(out[i].kind).toBe('roofCorner');
  });
});
