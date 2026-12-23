/**
 * The world queries walk the BVH's node buffers directly instead of through three-mesh-bvh's
 * `shapecast` (no garbage per call), and use `hypot3` instead of `Math.hypot`. The simulation is
 * deterministic (ghosts and the planner bot's medal times depend on it), so the answers must be the
 * same to the last bit: here the queries as they were (copied below, on the same BVH) and as they
 * are answer thousands of random rays and spheres on the real city, and are compared with Object.is.
 */
import * as THREE from 'three';
import { INTERSECTED, NOT_INTERSECTED } from 'three-mesh-bvh';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildWorldSync, type SyncWorld } from '../../src/app/worldSync';
import { newGroundSample, newRayHit, type RayHit, type SphereContact, type SurfaceKind, type Vec3 } from '../../src/contracts/world';
import { GROUND_RADIUS, chartToLocal } from '../../src/world/chart';
import { SURFACE_KINDS, StaticWorldQuery, buildColliderBVH, cityGroundRay, colliderBVH, hypot3, mergeColliders, type GroundFunction } from '../../src/world/physics/staticWorld';
import { gameCityOutline, gamePlanetParams, planetScale } from '../../src/world/planet/config';
import { beyondOutlineAt } from '../../src/world/site';

// The real world takes seconds to build, more on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

let world: SyncWorld;
beforeAll(() => {
  world = buildWorldSync(5150);
}, 180_000);

/** The queries as they were before the direct walk (staticWorld.ts at 479f467), on the same BVH. */
class Reference {
  private readonly ray = new THREE.Ray();
  private readonly hitPoint = new THREE.Vector3();
  private readonly boxPoint = new THREE.Vector3();
  private readonly bestPoint = new THREE.Vector3();
  private readonly bestNormal = new THREE.Vector3();
  private readonly closest = new THREE.Vector3();
  private readonly triNormal = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();
  private readonly ids: THREE.BufferAttribute;
  private readonly surfaces: THREE.BufferAttribute;

  /** The real planet's analytic surfaces, as worldQuery.ts sets them up. */
  private readonly groundRay = groundRay();
  private readonly groundHit = newRayHit();

  constructor(private readonly q: StaticWorldQuery) {
    this.ids = q.bvh!.geometry.getAttribute('objectId') as THREE.BufferAttribute;
    this.surfaces = q.bvh!.geometry.getAttribute('surface') as THREE.BufferAttribute;
  }

  /** The whole old raycast: the BVH, then the analytic ground if it is nearer. */
  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    let hit = this.raycastBVH(origin, dir, maxDistance, out);
    const best = hit ? out.distance : maxDistance;
    const g = this.groundRay(origin, dir, best, this.groundHit);
    if (g >= 0 && g <= best) {
      hit = true;
      copy(out.point, this.groundHit.point);
      copy(out.normal, this.groundHit.normal);
      out.distance = g;
      out.objectId = this.groundHit.objectId;
      out.surface = this.groundHit.surface;
    }
    return hit;
  }

  /** The BVH part of the old raycast (the analytic ground after it is unchanged code). */
  raycastBVH(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    let best = maxDistance;
    const bvh = this.q.bvh!;
    const ray = this.ray;
    ray.origin.set(origin.x, origin.y, origin.z);
    ray.direction.set(dir.x, dir.y, dir.z);
    let bestTri = -1;
    bvh.shapecast({
      boundsTraverseOrder: (box) => box.distanceToPoint(ray.origin),
      intersectsBounds: (box, _isLeaf, score) => {
        if (score !== undefined && score > best) return NOT_INTERSECTED;
        return ray.intersectBox(box, this.boxPoint) !== null ? INTERSECTED : NOT_INTERSECTED;
      },
      intersectsTriangle: (tri, triIndex) => {
        if (ray.intersectTriangle(tri.a, tri.b, tri.c, true, this.hitPoint) === null) return false;
        const d = this.hitPoint.distanceTo(ray.origin);
        if (d < best) {
          best = d;
          bestTri = triIndex;
          this.bestPoint.copy(this.hitPoint);
          tri.getNormal(this.bestNormal);
        }
        return false;
      },
    });
    if (bestTri < 0) return false;
    const vertex = bvh.geometry.index!.getX(bestTri * 3);
    copy(out.point, this.bestPoint);
    copy(out.normal, this.bestNormal);
    out.distance = best;
    out.objectId = this.ids.getX(vertex);
    out.surface = this.surfaceAt(vertex, this.bestNormal, this.bestPoint);
    return true;
  }

  collideSphere(center: Vec3, radius: number, out: SphereContact[]): number {
    const bvh = this.q.bvh!;
    const s = this.sphere;
    s.center.set(center.x, center.y, center.z);
    s.radius = radius;
    let found: { p: Vec3; n: Vec3; depth: number; surface: SurfaceKind; id: number; doubt: boolean }[] = [];
    const index = bvh.geometry.index!;
    bvh.shapecast({
      intersectsBounds: (box) => box.intersectsSphere(s),
      intersectsTriangle: (tri, triIndex) => {
        tri.closestPointToPoint(s.center, this.closest);
        const d = this.closest.distanceTo(s.center);
        if (d >= radius) return false;
        tri.getNormal(this.triNormal);
        const tn = this.triNormal;
        const side = (s.center.x - this.closest.x) * tn.x + (s.center.y - this.closest.y) * tn.y + (s.center.z - this.closest.z) * tn.z;
        const f = { p: { x: this.closest.x, y: this.closest.y, z: this.closest.z }, n: { x: 0, y: 0, z: 0 }, depth: 0, surface: 'wall' as SurfaceKind, id: -1, doubt: side < 0 && -side < 0.999 * d };
        if (d > 1e-6 && side >= 0) {
          f.n = { x: (s.center.x - this.closest.x) / d, y: (s.center.y - this.closest.y) / d, z: (s.center.z - this.closest.z) / d };
          f.depth = radius - d;
        } else {
          f.n = { x: tn.x, y: tn.y, z: tn.z };
          f.depth = radius - side;
        }
        const vertex = index.getX(triIndex * 3);
        f.id = this.ids.getX(vertex);
        f.surface = this.surfaceAt(vertex, tn, this.closest);
        found.push(f);
        return false;
      },
    });
    // (The one thing that is not as it was: a face seen from behind and past its rim gives way to any other.)
    if (found.some((f) => !f.doubt)) found = found.filter((f) => !f.doubt);
    found.sort((a, b) => b.depth - a.depth);
    const n = Math.min(found.length, out.length);
    for (let i = 0; i < n; i++) {
      const f = found[i];
      copy(out[i].point, f.p);
      copy(out[i].normal, f.n);
      out[i].depth = f.depth;
      out[i].surface = f.surface;
      out[i].objectId = f.id;
    }
    return n;
  }

  private surfaceAt(vertex: number, normal: Vec3, at: Vec3): SurfaceKind {
    const tagged = SURFACE_KINDS[this.surfaces.getX(vertex)];
    if (tagged) return tagged;
    const r = Math.hypot(at.x, at.y, at.z);
    return (normal.x * at.x + normal.y * at.y + normal.z * at.z) / r > 0.7 ? 'roof' : 'wall';
  }
}

function copy(a: Vec3, b: Vec3): void {
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
}

function same(a: number, b: number): boolean {
  return Object.is(a, b);
}

function sameVec(a: Vec3, b: Vec3): boolean {
  return same(a.x, b.x) && same(a.y, b.y) && same(a.z, b.z);
}

/** The real planet's analytic surfaces, as worldQuery.ts sets them up: the city ground and the sea. */
function groundRay(): ReturnType<typeof cityGroundRay> {
  const params = gamePlanetParams(5150);
  const outline = gameCityOutline(params);
  return cityGroundRay(GROUND_RADIUS, (dx, dy, dz) => beyondOutlineAt(outline, dx, dy, dz) <= 0, planetScale(params).seaRadiusMetres);
}

/** A point in the city (most of them) or anywhere round the planet, from the ground to 220 m up. */
function randomPoint(rnd: () => number): Vec3 {
  const h = rnd() * 220 - 3;
  if (rnd() < 0.8) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 560;
    return chartToLocal(r * Math.cos(a), h, r * Math.sin(a), { x: 0, y: 0, z: 0 });
  }
  const lon = rnd() * Math.PI * 2;
  const lat = Math.asin(rnd() * 2 - 1);
  const r = GROUND_RADIUS + h;
  return { x: r * Math.cos(lat) * Math.cos(lon), y: r * Math.sin(lat), z: -r * Math.cos(lat) * Math.sin(lon) };
}

function randomDir(rnd: () => number): Vec3 {
  for (;;) {
    const v = { x: rnd() * 2 - 1, y: rnd() * 2 - 1, z: rnd() * 2 - 1 };
    const l = Math.hypot(v.x, v.y, v.z);
    if (l > 0.05 && l <= 1) return { x: v.x / l, y: v.y / l, z: v.z / l };
  }
}

/** A small seeded generator (mulberry32), so the random cases are the same every run. */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('world queries without garbage', () => {
  it('hit what they hit before, to the last bit, on the real city', () => {
    const q = world.query;
    const ref = new Reference(q);
    const rnd = mulberry(7);
    const a = newRayHit();
    const b = newRayHit();
    let hits = 0;
    let colliderHits = 0;
    for (let i = 0; i < 8000; i++) {
      const o = randomPoint(rnd);
      const d = randomDir(rnd);
      const max = 5 + rnd() * 400;
      const wantHit = ref.raycast(o, d, max, a);
      const gotHit = q.raycast(o, d, max, b);
      expect(gotHit).toBe(wantHit);
      if (!wantHit) continue;
      hits++;
      if (a.surface !== 'ground' && a.surface !== 'water') colliderHits++;
      expect(sameVec(b.point, a.point) && sameVec(b.normal, a.normal) && same(b.distance, a.distance)).toBe(true);
      expect([b.objectId, b.surface]).toEqual([a.objectId, a.surface]);
    }
    expect(hits).toBeGreaterThan(1500);
    expect(colliderHits).toBeGreaterThan(1000);
  });

  it('touch what they touched before, in the same order, to the last bit', () => {
    const q = world.query;
    const ref = new Reference(q);
    const rnd = mulberry(11);
    const mk = (): SphereContact[] => Array.from({ length: 8 }, () => ({ point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, depth: 0, surface: 'wall', objectId: -1 }));
    const a = mk();
    const b = mk();
    const hit = newRayHit();
    let contacts = 0;
    for (let i = 0; i < 6000; i++) {
      // Spheres near surfaces: a ray's hit, nudged.
      const o = randomPoint(rnd);
      if (!q.raycast(o, randomDir(rnd), 300, hit)) continue;
      const c = { x: hit.point.x + (rnd() - 0.5) * 3, y: hit.point.y + (rnd() - 0.5) * 3, z: hit.point.z + (rnd() - 0.5) * 3 };
      const radius = 0.2 + rnd() * 3;
      const na = ref.collideSphere(c, radius, a);
      const nb = q.collideSphere(c, radius, b);
      expect(nb).toBe(na);
      for (let k = 0; k < na; k++) {
        expect(sameVec(b[k].point, a[k].point) && sameVec(b[k].normal, a[k].normal) && same(b[k].depth, a[k].depth)).toBe(true);
        expect([b[k].surface, b[k].objectId]).toEqual([a[k].surface, a[k].objectId]);
      }
      contacts += na;
    }
    expect(contacts).toBeGreaterThan(2000);
  });

  it('measure the ground as before', () => {
    const q = world.query;
    const rnd = mulberry(13);
    const out = newGroundSample();
    let differ = 0;
    for (let i = 0; i < 20000; i++) {
      const p = randomPoint(rnd);
      q.groundAt(p, out);
      // The old ground lookup's radial direction, with Math.hypot.
      const r = Math.hypot(p.x, p.y, p.z);
      if ((out.surface === 'ground' || out.surface === 'water') && !sameVec(out.normal, { x: p.x / r, y: p.y / r, z: p.z / r })) differ++;
    }
    expect(differ).toBe(0);
  });

  it('take the length of a vector exactly as Math.hypot does', () => {
    const rnd = mulberry(17);
    let differ = 0;
    for (let i = 0; i < 200000; i++) {
      const s = Math.pow(10, Math.floor(rnd() * 14) - 7);
      const x = (rnd() - 0.5) * s, y = (rnd() - 0.5) * s * (rnd() < 0.1 ? 0 : 1), z = (rnd() - 0.5) * 1500;
      if (!same(hypot3(x, y, z), Math.hypot(x, y, z))) differ++;
    }
    expect(differ).toBe(0);
    for (const v of [[0, 0, 0], [-0, 0, -0], [NaN, 1, 2], [Infinity, NaN, 1], [1e308, 1e308, 1e308], [5e-324, 0, 0], [3, 4, 12]]) {
      expect(same(hypot3(v[0], v[1], v[2]), Math.hypot(v[0], v[1], v[2]))).toBe(true);
    }
  });
});

describe('the collision BVH built in a worker', () => {
  it('answers as the one built in place, to the last bit', () => {
    // The same merged colliders twice: one query builds its BVH itself, the other takes it as the
    // worker hands it back (buildColliderBVH on copies, then colliderBVH).
    const q = world.query;
    const g = q.bvh!.geometry;
    const copy = (src: THREE.BufferGeometry) => {
      const out = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(src.attributes)) out.setAttribute(k, (a as THREE.BufferAttribute).clone());
      out.setIndex(src.index!.clone());
      return out;
    };
    const options = { anchors: [], ground: (q as unknown as { ground: GroundFunction }).ground, groundSphereRadius: 0, groundRay: groundRay() };
    const inPlace = new StaticWorldQuery({ ...options, colliders: [copy(g)] });
    const merged = mergeColliders([copy(g)])!;
    const data = buildColliderBVH((merged.getAttribute('position').array as Float32Array).slice(), (merged.index!.array as Uint32Array).slice());
    // Structured-cloned, as a worker's message is.
    const sent = structuredClone(data);
    const handed = new StaticWorldQuery({ ...options, colliders: [], prebuilt: { geometry: merged, bvh: colliderBVH(merged, sent) } });
    const rnd = mulberry(19);
    const a = newRayHit();
    const b = newRayHit();
    let hits = 0;
    for (let i = 0; i < 3000; i++) {
      const o = randomPoint(rnd);
      const d = randomDir(rnd);
      const max = 5 + rnd() * 400;
      const ha = inPlace.raycast(o, d, max, a);
      expect(handed.raycast(o, d, max, b)).toBe(ha);
      if (!ha) continue;
      hits++;
      expect(sameVec(b.point, a.point) && sameVec(b.normal, a.normal) && same(b.distance, a.distance)).toBe(true);
      expect([b.objectId, b.surface]).toEqual([a.objectId, a.surface]);
    }
    expect(hits).toBeGreaterThan(700);
    const mk = (): SphereContact[] => Array.from({ length: 8 }, () => ({ point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, depth: 0, surface: 'wall', objectId: -1 }));
    const ca = mk();
    const cb = mk();
    let contacts = 0;
    for (let i = 0; i < 3000; i++) {
      const c = randomPoint(rnd);
      const radius = 0.5 + rnd() * 6;
      const na = inPlace.collideSphere(c, radius, ca);
      expect(handed.collideSphere(c, radius, cb)).toBe(na);
      for (let k = 0; k < na; k++) {
        expect(sameVec(cb[k].point, ca[k].point) && same(cb[k].depth, ca[k].depth)).toBe(true);
        expect([cb[k].surface, cb[k].objectId]).toEqual([ca[k].surface, ca[k].objectId]);
      }
      contacts += na;
    }
    expect(contacts).toBeGreaterThan(50);
    // The node buffers themselves are the same.
    const rootsA = (inPlace.bvh as unknown as { _roots: ArrayBuffer[] })._roots;
    const rootsB = (handed.bvh as unknown as { _roots: ArrayBuffer[] })._roots;
    expect(rootsB.length).toBe(rootsA.length);
    for (let r = 0; r < rootsA.length; r++) expect(Buffer.compare(Buffer.from(rootsA[r]), Buffer.from(rootsB[r]))).toBe(0);
  });
});
