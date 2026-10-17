/**
 * `WorldQuery` over the world's static colliders (DESIGN §15.6): one BVH over every collider mesh,
 * a spatial hash of anchor features, and a ground function for the analytic surfaces (the city
 * ground's sphere, the terrain outside the belt, the sea).
 *
 * **Collider format.** Whoever produces colliders (buildings, street furniture, terrain, the
 * stand-in world) hands over a `BufferGeometry` in planet-local metres with:
 * - `position` (3 floats per vertex) and an index;
 * - `objectId` (1 float per vertex): the building, prop or tree the triangle belongs to;
 * - optionally `surface` (1 float per vertex): an index into `SURFACE_KINDS`. Without it (or with
 *   CLASSIFY_BY_NORMAL), a triangle facing up along the planet's radius is a roof and anything else
 *   is a wall. Colliders with and without it merge.
 * Faces must be wound counter-clockwise seen from outside: rays hit front faces only.
 */
import * as THREE from 'three';
import { INTERSECTED, MeshBVH, NOT_INTERSECTED } from 'three-mesh-bvh';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import type { AnchorFeature, GroundSample, RayHit, SphereContact, SurfaceKind, Vec3, WorldQuery } from '../../contracts/world';

export const SURFACE_KINDS: readonly SurfaceKind[] = ['ground', 'roof', 'wall', 'terrain', 'water', 'tree', 'prop'];
/** A `surface` value meaning "roof if it faces up, wall otherwise". */
export const CLASSIFY_BY_NORMAL = 255;

/** The ground along the radial line through a point (the city's sphere, terrain, or sea). */
export type GroundFunction = (p: Vec3, out: GroundSample) => GroundSample;

/**
 * Rays against the analytic surfaces (the city ground, the sea): the distance to the first hit
 * within maxDistance, with `out` filled, or −1.
 */
export type GroundRayFunction = (origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit) => number;

export interface StaticWorldOptions {
  /** Collider meshes in the format above; merged into one BVH. */
  colliders: THREE.BufferGeometry[];
  anchors: AnchorFeature[];
  ground: GroundFunction;
  /**
   * Radius of a solid sphere that rays should also hit (the city ground), or 0 for none. Rays that
   * miss every collider and this sphere fall back to nothing: terrain outside the belt is expected
   * among the colliders.
   */
  groundSphereRadius: number;
  /** Replaces the whole-sphere ground for rays, e.g. `beltGroundRay` on the real planet. */
  groundRay?: GroundRayFunction;
}

interface Found {
  px: number;
  py: number;
  pz: number;
  nx: number;
  ny: number;
  nz: number;
  depth: number;
  surface: SurfaceKind;
  id: number;
}

export class StaticWorldQuery implements WorldQuery {
  readonly bvh: MeshBVH | null;
  private readonly ids: THREE.BufferAttribute | null;
  private readonly surfaces: THREE.BufferAttribute | null;
  private readonly anchors: AnchorHash;
  private readonly ground: GroundFunction;
  private readonly groundRay: GroundRayFunction | null;

  private readonly ray = new THREE.Ray();
  private readonly sphere = new THREE.Sphere();
  private readonly closest = new THREE.Vector3();
  private readonly triNormal = new THREE.Vector3();
  private readonly hitPoint = new THREE.Vector3();
  private readonly boxPoint = new THREE.Vector3();
  private readonly bestPoint = new THREE.Vector3();
  private readonly bestNormal = new THREE.Vector3();
  private readonly found: Found[] = [];
  private readonly pool: Found[] = [];

  constructor(o: StaticWorldOptions) {
    const merged = mergeColliders(o.colliders);
    this.bvh = merged ? new MeshBVH(merged) : null;
    this.ids = merged ? (merged.getAttribute('objectId') as THREE.BufferAttribute) : null;
    this.surfaces = merged?.hasAttribute('surface') ? (merged.getAttribute('surface') as THREE.BufferAttribute) : null;
    this.anchors = new AnchorHash(o.anchors, 32);
    this.ground = o.ground;
    this.groundRay = o.groundRay ?? (o.groundSphereRadius > 0 ? sphereGroundRay(o.groundSphereRadius) : null);
  }

  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    let best = maxDistance;
    let hit = false;
    const bvh = this.bvh;
    if (bvh) {
      // The BVH's own raycastFirst allocates a result per call; walking it with shapecast and
      // reused vectors keeps the aim assist's ray fan free of garbage.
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
          // Front faces only, as the colliders are closed and wound outward.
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
      if (bestTri >= 0) {
        hit = true;
        const vertex = bvh.geometry.index!.getX(bestTri * 3);
        setV(out.point, this.bestPoint);
        setV(out.normal, this.bestNormal);
        out.distance = best;
        out.objectId = this.ids ? this.ids.getX(vertex) : -1;
        out.surface = this.surfaceAt(vertex, this.bestNormal, this.bestPoint);
      }
    }
    if (this.groundRay) {
      // The analytic ground only wins if it is nearer than any collider hit.
      const g = this.groundRay(origin, dir, best, groundHit);
      if (g >= 0 && g <= best) {
        hit = true;
        setV(out.point, groundHit.point);
        setV(out.normal, groundHit.normal);
        out.distance = g;
        out.objectId = groundHit.objectId;
        out.surface = groundHit.surface;
      }
    }
    return hit;
  }

  collideSphere(center: Vec3, radius: number, out: SphereContact[]): number {
    const bvh = this.bvh;
    if (!bvh) return 0;
    const s = this.sphere;
    s.center.set(center.x, center.y, center.z);
    s.radius = radius;
    const found = this.found;
    for (const f of found) this.pool.push(f);
    found.length = 0;
    const index = bvh.geometry.index!;
    bvh.shapecast({
      intersectsBounds: (box) => box.intersectsSphere(s),
      intersectsTriangle: (tri, triIndex) => {
        tri.closestPointToPoint(s.center, this.closest);
        const d = this.closest.distanceTo(s.center);
        if (d >= radius) return false;
        tri.getNormal(this.triNormal);
        const tn = this.triNormal;
        // Once a fast step has carried the centre through a face, "away from the closest point"
        // points into the solid: push out along the face's own normal, by the full depth through it.
        const side = (s.center.x - this.closest.x) * tn.x + (s.center.y - this.closest.y) * tn.y + (s.center.z - this.closest.z) * tn.z;
        const f = this.pool.pop() ?? ({} as Found);
        f.px = this.closest.x;
        f.py = this.closest.y;
        f.pz = this.closest.z;
        if (d > 1e-6 && side >= 0) {
          f.nx = (s.center.x - this.closest.x) / d;
          f.ny = (s.center.y - this.closest.y) / d;
          f.nz = (s.center.z - this.closest.z) / d;
          f.depth = radius - d;
        } else {
          f.nx = tn.x;
          f.ny = tn.y;
          f.nz = tn.z;
          f.depth = radius - side;
        }
        const vertex = index.getX(triIndex * 3);
        f.id = this.ids ? this.ids.getX(vertex) : -1;
        f.surface = this.surfaceAt(vertex, tn, this.closest);
        found.push(f);
        return false;
      },
    });
    found.sort((a, b) => b.depth - a.depth);
    const n = Math.min(found.length, out.length);
    for (let i = 0; i < n; i++) {
      const f = found[i];
      const c = out[i];
      c.point.x = f.px;
      c.point.y = f.py;
      c.point.z = f.pz;
      c.normal.x = f.nx;
      c.normal.y = f.ny;
      c.normal.z = f.nz;
      c.depth = f.depth;
      c.surface = f.surface;
      c.objectId = f.id;
    }
    return n;
  }

  groundAt(p: Vec3, out: GroundSample): GroundSample {
    return this.ground(p, out);
  }

  anchorFeaturesNear(center: Vec3, radius: number, out: AnchorFeature[]): number {
    return this.anchors.near(center, radius, out);
  }

  private surfaceAt(vertex: number, normal: Vec3, at: Vec3): SurfaceKind {
    const tagged = this.surfaces ? SURFACE_KINDS[this.surfaces.getX(vertex)] : undefined;
    if (tagged) return tagged;
    const r = Math.hypot(at.x, at.y, at.z);
    const up = (normal.x * at.x + normal.y * at.y + normal.z * at.z) / r;
    return up > 0.7 ? 'roof' : 'wall';
  }
}

const groundHit: RayHit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, distance: 0, surface: 'ground', objectId: -1 };

/** Rays against the city ground as a whole sphere (the stand-in world, and tests). */
export function sphereGroundRay(radius: number): GroundRayFunction {
  return (o, d, max, out) => {
    const t = raySphere(o, d, radius);
    if (t < 0 || t > max) return -1;
    fillRadialHit(o, d, t, 'ground', out);
    return t;
  };
}

/**
 * Rays against the real planet's analytic surfaces: the city ground only within the belt
 * (|latitude| ≤ halfLatitude), and outside it the sea, when there is one (seaRadius > 0). Terrain
 * outside the belt comes from the colliders. Latitude is measured from planet-local +Y (north).
 */
export function beltGroundRay(groundRadius: number, halfLatitude: number, seaRadius: number): GroundRayFunction {
  const maxSin = Math.sin(halfLatitude);
  return (o, d, max, out) => {
    const t = raySphere(o, d, groundRadius);
    if (t >= 0 && t <= max) {
      const y = o.y + d.y * t;
      if (Math.abs(y) <= maxSin * groundRadius) {
        fillRadialHit(o, d, t, 'ground', out);
        return t;
      }
    }
    if (seaRadius > 0) {
      const ts = raySphere(o, d, seaRadius);
      if (ts >= 0 && ts <= max && Math.abs(o.y + d.y * ts) > maxSin * seaRadius) {
        fillRadialHit(o, d, ts, 'water', out);
        return ts;
      }
    }
    return -1;
  };
}

function fillRadialHit(o: Vec3, d: Vec3, t: number, surface: SurfaceKind, out: RayHit): void {
  out.point.x = o.x + d.x * t;
  out.point.y = o.y + d.y * t;
  out.point.z = o.z + d.z * t;
  const r = Math.hypot(out.point.x, out.point.y, out.point.z);
  out.normal.x = out.point.x / r;
  out.normal.y = out.point.y / r;
  out.normal.z = out.point.z / r;
  out.distance = t;
  out.objectId = -1;
  out.surface = surface;
}

/** Ground function for the city's sphere alone (the stand-in world, and tests). */
export function sphereGround(radius: number): GroundFunction {
  return (p, out) => {
    const r = Math.hypot(p.x, p.y, p.z);
    out.radius = radius;
    out.normal.x = p.x / r;
    out.normal.y = p.y / r;
    out.normal.z = p.z / r;
    out.water = false;
    out.surface = 'ground';
    return out;
  };
}

function mergeColliders(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const parts = list.filter((g) => g.getAttribute('position')?.count > 0).map(normaliseCollider);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  const merged = BufferGeometryUtils.mergeGeometries(parts, false);
  if (!merged) throw new Error('StaticWorldQuery: colliders have mismatched attributes');
  return merged;
}

/** Keep only the attributes the query reads, so differently made colliders merge. */
function normaliseCollider(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.getAttribute('position'));
  const n = g.getAttribute('position').count;
  out.setAttribute('objectId', toFloat(g.getAttribute('objectId'), n, -1));
  // Every part gets a surface tag, so colliders that carry one merge with colliders that don't.
  out.setAttribute('surface', toFloat(g.getAttribute('surface'), n, CLASSIFY_BY_NORMAL));
  out.setIndex(g.index ?? Array.from({ length: n }, (_, i) => i));
  return out;
}

/** A one-float-per-vertex attribute as Float32 (merging needs one type), or `fill` when absent. */
function toFloat(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, n: number, fill: number): THREE.BufferAttribute {
  const out = new Float32Array(n).fill(fill);
  if (a) for (let i = 0; i < n; i++) out[i] = a.getX(i);
  return new THREE.Float32BufferAttribute(out, 1);
}

/** Anchor features bucketed in a 3D grid, so a query looks at a few cells instead of all of them. */
class AnchorHash {
  private readonly cells = new Map<number, AnchorFeature[]>();
  constructor(
    anchors: AnchorFeature[],
    private readonly size: number,
  ) {
    for (const a of anchors) {
      const k = this.key(Math.floor(a.position.x / size), Math.floor(a.position.y / size), Math.floor(a.position.z / size));
      let cell = this.cells.get(k);
      if (!cell) this.cells.set(k, (cell = []));
      cell.push(a);
    }
  }

  near(c: Vec3, radius: number, out: AnchorFeature[]): number {
    const s = this.size;
    const r2 = radius * radius;
    let n = 0;
    const x0 = Math.floor((c.x - radius) / s), x1 = Math.floor((c.x + radius) / s);
    const y0 = Math.floor((c.y - radius) / s), y1 = Math.floor((c.y + radius) / s);
    const z0 = Math.floor((c.z - radius) / s), z1 = Math.floor((c.z + radius) / s);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          const cell = this.cells.get(this.key(x, y, z));
          if (!cell) continue;
          for (const a of cell) {
            if (n >= out.length) return n;
            const dx = a.position.x - c.x, dy = a.position.y - c.y, dz = a.position.z - c.z;
            if (dx * dx + dy * dy + dz * dz > r2) continue;
            const o = out[n++];
            setV(o.position, a.position);
            setV(o.normal, a.normal);
            o.kind = a.kind;
            o.objectId = a.objectId;
          }
        }
      }
    }
    return n;
  }

  /** A numeric key (no string building per lookup): cell coordinates fit in ±2048. */
  private key(x: number, y: number, z: number): number {
    return ((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048);
  }
}

function setV(a: Vec3, b: Vec3): void {
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
}

/** Distance along a ray to where it enters a centred sphere from outside, 0 if it starts inside, or −1. */
function raySphere(o: Vec3, d: Vec3, radius: number): number {
  const b = o.x * d.x + o.y * d.y + o.z * d.z;
  const c = o.x * o.x + o.y * o.y + o.z * o.z - radius * radius;
  if (c < 0) return 0;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : -1;
}
