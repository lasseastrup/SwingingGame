/**
 * `WorldQuery` over the world's static colliders (DESIGN §15.6): one BVH over every collider mesh,
 * a spatial hash of anchor features, and a ground function for the analytic surfaces (the city
 * ground's sphere, the terrain outside the city, the sea).
 *
 * **Collider format.** Whoever produces colliders (buildings, street furniture, terrain, the
 * stand-in world) hands over a `BufferGeometry` in planet-local metres with:
 * - `position` (3 floats per vertex) and an index;
 * - `objectId` (1 float per vertex): the building, prop or tree the triangle belongs to;
 * - optionally `surface` (1 float per vertex): an index into `SURFACE_KINDS`. Without it (or with
 *   CLASSIFY_BY_NORMAL), a triangle facing up along the planet's radius is a roof and anything else
 *   is a wall. Colliders with and without it merge.
 * Faces must be wound counter-clockwise seen from outside: rays hit front faces only.
 *
 * **Building the BVH elsewhere.** The BVH over the real world's colliders takes a few hundred
 * milliseconds; the game builds it in a worker (`bvhWorker.ts`): `mergeColliders` here, the merged
 * positions and index to `buildColliderBVH` there, and `colliderBVH` here again with what came back,
 * for `StaticWorldOptions.prebuilt`. The same build on the same arrays: the same tree, the same
 * answers to the last bit.
 */
import * as THREE from 'three';
import { INTERSECTED, MeshBVH, NOT_INTERSECTED } from 'three-mesh-bvh';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import type { AnchorFeature, GroundSample, RayHit, SphereContact, StreetSample, SurfaceKind, Vec3, WorldQuery } from '../../contracts/world';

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
   * miss every collider and this sphere fall back to nothing: terrain outside the city is expected
   * among the colliders.
   */
  groundSphereRadius: number;
  /** Replaces the whole-sphere ground for rays, e.g. `cityGroundRay` on the real planet. */
  groundRay?: GroundRayFunction;
  /**
   * The colliders already merged (`mergeColliders`) and their BVH (`colliderBVH`), built ahead;
   * `colliders` is then not read.
   */
  prebuilt?: { geometry: THREE.BufferGeometry | null; bvh: MeshBVH | null };
  /** The street plan, for `streetAt` (a `StreetIndex` from world/streets.ts); none: no streets. */
  streets?: { streetAt(p: Vec3, along: Vec3, out: StreetSample): boolean } | null;
}

/** A collider BVH as plain buffers, as a worker hands it back: the reordered index and the nodes. */
export interface ColliderBVHData {
  position: Float32Array;
  index: Uint32Array | Uint16Array;
  roots: ArrayBuffer[];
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
  /** Seen from behind and past its rim: most likely it is not there at all (`sphereTriangle`). */
  doubt: boolean;
}

export class StaticWorldQuery implements WorldQuery {
  readonly bvh: MeshBVH | null;
  private readonly ids: THREE.BufferAttribute | null;
  private readonly surfaces: THREE.BufferAttribute | null;
  private readonly anchors: AnchorHash;
  private readonly ground: GroundFunction;
  private readonly groundRay: GroundRayFunction | null;
  private readonly streets: StaticWorldOptions['streets'];

  private readonly ray = new THREE.Ray();
  private readonly sphere = new THREE.Sphere();
  private readonly closest = new THREE.Vector3();
  private readonly triNormal = new THREE.Vector3();
  private readonly hitPoint = new THREE.Vector3();
  private readonly boxPoint = new THREE.Vector3();
  private readonly bestPoint = new THREE.Vector3();
  private readonly bestNormal = new THREE.Vector3();
  /** Contacts of the current sphere query: the first `foundCount`, reused from call to call. */
  private readonly found: Found[] = [];
  private foundCount = 0;
  /** How many of them are doubtful. */
  private doubtful = 0;

  /**
   * The BVH's packed node buffers, one per root, walked directly by `rayWalk` and `sphereWalk`
   * (null: walk with the BVH's own `shapecast` instead). `shapecast` costs about 1 KB of garbage a
   * call (its callbacks' closures, the object it spreads them into, typed-array views of the node
   * buffer), and the aim assist casts a fan of rays every frame; these walks allocate nothing and
   * visit the nodes and triangles in exactly `shapecast`'s order, so every answer is the same to
   * the last bit (tests/physics/staticWorld.test.ts compares them on the real city).
   */
  private readonly roots: { f32: Float32Array; u16: Uint16Array; u32: Uint32Array }[] | null;
  private readonly indexArray: ArrayLike<number> | null;
  private readonly posArray: ArrayLike<number> | null;
  /** The walks' per-call state, on the instance so that nothing is allocated per call. */
  private f32: Float32Array = EMPTY_F32;
  private u16: Uint16Array = EMPTY_U16;
  private u32: Uint32Array = EMPTY_U32;
  private best = 0;
  private bestTri = -1;
  private radius = 0;
  private readonly tri = new THREE.Triangle();

  constructor(o: StaticWorldOptions) {
    const merged = o.prebuilt ? o.prebuilt.geometry : mergeColliders(o.colliders);
    this.bvh = o.prebuilt ? o.prebuilt.bvh : merged ? new MeshBVH(merged) : null;
    this.ids = merged ? (merged.getAttribute('objectId') as THREE.BufferAttribute) : null;
    this.surfaces = merged?.hasAttribute('surface') ? (merged.getAttribute('surface') as THREE.BufferAttribute) : null;
    this.anchors = new AnchorHash(o.anchors, 32);
    this.ground = o.ground;
    this.groundRay = o.groundRay ?? (o.groundSphereRadius > 0 ? sphereGroundRay(o.groundSphereRadius) : null);
    this.streets = o.streets ?? null;
    // The direct walk reads three-mesh-bvh's node layout (0.9: 32 bytes a node, the root at 0) and
    // a plain position array; anything else takes the shapecast path.
    const roots = (this.bvh as unknown as { _roots?: ArrayBuffer[] } | null)?._roots;
    const pos = merged?.getAttribute('position') as THREE.BufferAttribute | undefined;
    const direct = !!roots && !!pos && !(pos as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && !pos.normalized && pos.itemSize === 3 && !!merged?.index && !this.bvh?.indirect;
    this.roots = direct ? roots!.map((b) => ({ f32: new Float32Array(b), u16: new Uint16Array(b), u32: new Uint32Array(b) })) : null;
    this.indexArray = direct ? merged!.index!.array : null;
    this.posArray = direct ? pos!.array : null;
  }

  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    let hit = false;
    const bvh = this.bvh;
    this.best = maxDistance;
    this.bestTri = -1;
    if (bvh) {
      const roots = this.roots;
      if (roots) {
        for (let i = 0; i < roots.length; i++) {
          this.useRoot(i);
          this.rayWalk(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z);
        }
        if (this.bestTri >= 0) this.triangle(this.bestTri).getNormal(this.bestNormal);
      } else {
        this.ray.origin.set(origin.x, origin.y, origin.z);
        this.ray.direction.set(dir.x, dir.y, dir.z);
        this.raycastShapecast(bvh);
      }
      if (this.bestTri >= 0) {
        hit = true;
        const vertex = bvh.geometry.index!.getX(this.bestTri * 3);
        setV(out.point, this.bestPoint);
        setV(out.normal, this.bestNormal);
        out.distance = this.best;
        out.objectId = this.ids ? this.ids.getX(vertex) : -1;
        out.surface = this.surfaceAt(vertex, this.bestNormal, this.bestPoint);
      }
    }
    const best = this.best;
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
    this.radius = radius;
    // Count rather than empty the list: setting an array's length to 0 drops its storage, and the
    // next contacts would allocate it again.
    this.foundCount = 0;
    this.doubtful = 0;
    const found = this.found;
    const roots = this.roots;
    if (roots) {
      for (let i = 0; i < roots.length; i++) {
        this.useRoot(i);
        this.sphereWalk(center.x, center.y, center.z, radius * radius);
      }
    } else {
      bvh.shapecast({
        intersectsBounds: (box) => box.intersectsSphere(s),
        intersectsTriangle: (tri, triIndex) => {
          this.sphereTriangle(tri, triIndex);
          return false;
        },
      });
    }
    // What was only seen from behind and past its rim (see `sphereTriangle`) counts when there is nothing else.
    let count = this.foundCount;
    if (this.doubtful > 0 && this.doubtful < count) {
      let sure = 0;
      for (let i = 0; i < count; i++) {
        const f = found[i];
        if (f.doubt) continue;
        found[i] = found[sure];
        found[sure++] = f;
      }
      count = sure;
    }
    // Deepest first; equal depths keep the order they were found in (what a stable sort with
    // `b.depth - a.depth` gives), by insertion: no comparator closure, no sort buffer.
    for (let i = 1; i < count; i++) {
      const f = found[i];
      let j = i - 1;
      while (j >= 0 && f.depth - found[j].depth > 0) {
        found[j + 1] = found[j];
        j--;
      }
      found[j + 1] = f;
    }
    const n = Math.min(count, out.length);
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

  streetAt(p: Vec3, along: Vec3, out: StreetSample): boolean {
    return this.streets ? this.streets.streetAt(p, along, out) : false;
  }

  private surfaceAt(vertex: number, normal: Vec3, at: Vec3): SurfaceKind {
    const tagged = this.surfaces ? SURFACE_KINDS[this.surfaces.getX(vertex)] : undefined;
    if (tagged) return tagged;
    const r = hypot3(at.x, at.y, at.z);
    const up = (normal.x * at.x + normal.y * at.y + normal.z * at.z) / r;
    return up > 0.7 ? 'roof' : 'wall';
  }

  // -------------------------------------------------------------------------------------------
  // Walking the BVH. Both walks follow three-mesh-bvh's `shapecast` (core/cast/shapecast.js) step
  // for step: the root's own box is never tested; at an inner node a ray scores both children by
  // the distance from its origin to their boxes and takes the nearer first (the left one on a tie),
  // and skips a child whose score is past the best hit so far (as found by then); a sphere takes
  // the left child, then the right; a leaf's triangles go in index order. Same order, same maths on
  // the same numbers: the same hits, ties included.
  //
  // The maths is three.js's (`Ray.intersectBox`, `Ray.intersectTriangle`, `Box3.distanceToPoint`,
  // `Box3.intersectsSphere`), written out on plain numbers in one loop with a stack of its own: the
  // stick's aim swings five lines in its head thirty times a second, by up to 250 rays, and through
  // vector objects these took more than half of its time.

  private useRoot(i: number): void {
    const r = this.roots![i];
    this.f32 = r.f32;
    this.u16 = r.u16;
    this.u32 = r.u32;
  }

  /**
   * The nearest triangle in the ray's way, into `best`, `bestTri` and `bestPoint`, if it is nearer than `best`: front
   * faces only, as the colliders are closed and wound outward.
   */
  private rayWalk(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): void {
    const f = this.f32, u16 = this.u16, u32 = this.u32;
    const I = this.indexArray!, P = this.posArray!;
    const nodes = STACK, scores = SCORES;
    let best = this.best;

    // A box: which of its faces the ray meets first along each axis.
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    const nearX = ix >= 0 ? 0 : 3, farX = 3 - nearX;
    const nearY = iy >= 0 ? 1 : 4, farY = 5 - nearY;
    const nearZ = iz >= 0 ? 2 : 5, farZ = 7 - nearZ;
    // A box the ray only enters behind the best hit has no nearer one in it (`shapecast` looks into it all the
    // same). The centimetre below is far more than the rounding in here can come to.
    const metres = hypot3(dx, dy, dz);

    // A triangle: seen along the axis the ray goes most (kz), the other two swapped where it goes backwards.
    const adx = Math.abs(dx), ady = Math.abs(dy), adz = Math.abs(dz);
    let kx = 0, ky = 1, kz = 2, sx = dx, sy = dy, dkz = dz, okx = ox, oky = oy, okz = oz;
    if (adx >= ady && adx >= adz) {
      kx = 1; ky = 2; kz = 0; sx = dy; sy = dz; dkz = dx; okx = oy; oky = oz; okz = ox;
    } else if (ady >= adz) {
      kx = 2; ky = 0; kz = 1; sx = dz; sy = dx; dkz = dy; okx = oz; oky = ox; okz = oy;
    }
    if (dkz === 0) return;
    if (!(dkz >= 0)) {
      const k = kx, d = sx, o = okx;
      kx = ky; sx = sy; okx = oky;
      ky = k; sy = d; oky = o;
    }
    sx /= dkz;
    sy /= dkz;
    const sz = 1 / dkz;

    let node = 0;
    let top = 0;
    for (;;) {
      if (u16[node * 2 + 15] === LEAF_FLAG) {
        const from = u32[node + 6];
        for (let i = from, end = from + u16[node * 2 + 14]; i < end; i++) {
          const a = I[i * 3] * 3, b = I[i * 3 + 1] * 3, c = I[i * 3 + 2] * 3;
          const akz = P[a + kz] - okz, bkz = P[b + kz] - okz, ckz = P[c + kz] - okz;
          const ax = P[a + kx] - okx - sx * akz, ay = P[a + ky] - oky - sy * akz;
          const bx = P[b + kx] - okx - sx * bkz, by = P[b + ky] - oky - sy * bkz;
          const cx = P[c + kx] - okx - sx * ckz, cy = P[c + ky] - oky - sy * ckz;
          const u = cx * by - cy * bx;
          if (u < 0) continue;
          const v = ax * cy - ay * cx;
          if (v < 0) continue;
          const w = bx * ay - by * ax;
          if (w < 0) continue;
          const det = u + v + w;
          if (det === 0) continue;
          const scaled = sz * (u * akz + v * bkz + w * ckz);
          if (scaled < 0) continue;
          const t = scaled / det;
          const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
          const ex = x - ox, ey = y - oy, ez = z - oz;
          const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
          if (d < best) {
            best = d;
            this.bestTri = i;
            this.bestPoint.set(x, y, z);
          }
        }
      } else {
        const c1 = node + NODE_WORDS;
        const c2 = node + u32[node + 6] * NODE_WORDS;
        const s1 = Math.sqrt(away2(f, c1, ox, oy, oz));
        const s2 = Math.sqrt(away2(f, c2, ox, oy, oz));
        // The nearer one on top; the other waits below it, and is looked at with the best hit there is by then.
        const swap = s2 < s1;
        nodes[top] = swap ? c1 : c2;
        scores[top++] = swap ? s1 : s2;
        nodes[top] = swap ? c2 : c1;
        scores[top++] = swap ? s2 : s1;
      }
      for (;;) {
        if (top === 0) {
          this.best = best;
          return;
        }
        if (scores[--top] > best) continue;
        node = nodes[top];
        let t0 = (f[node + nearX] - ox) * ix, t1 = (f[node + farX] - ox) * ix;
        const u0 = (f[node + nearY] - oy) * iy, u1 = (f[node + farY] - oy) * iy;
        if (t0 > u1 || u0 > t1) continue;
        // (`x !== x`: nought times infinity, where the ray runs in the very plane of a face.)
        if (u0 > t0 || t0 !== t0) t0 = u0;
        if (u1 < t1 || t1 !== t1) t1 = u1;
        const w0 = (f[node + nearZ] - oz) * iz, w1 = (f[node + farZ] - oz) * iz;
        if (t0 > w1 || w0 > t1) continue;
        if (w0 > t0 || t0 !== t0) t0 = w0;
        if (w1 < t1 || t1 !== t1) t1 = w1;
        if (t1 < 0 || t0 * metres > best + 0.01) continue;
        break;
      }
    }
  }

  private sphereWalk(x: number, y: number, z: number, radius2: number): void {
    const f = this.f32, u16 = this.u16, u32 = this.u32;
    const nodes = STACK;
    let node = 0;
    let top = 0;
    for (;;) {
      if (u16[node * 2 + 15] === LEAF_FLAG) {
        const from = u32[node + 6];
        for (let i = from, end = from + u16[node * 2 + 14]; i < end; i++) this.sphereTriangle(this.triangle(i), i);
      } else {
        const c1 = node + NODE_WORDS;
        const c2 = node + u32[node + 6] * NODE_WORDS;
        if (away2(f, c2, x, y, z) <= radius2) nodes[top++] = c2;
        if (away2(f, c1, x, y, z) <= radius2) nodes[top++] = c1;
      }
      if (top === 0) return;
      node = nodes[--top];
    }
  }

  private triangle(i: number): THREE.Triangle {
    const I = this.indexArray!, P = this.posArray!;
    const a = I[i * 3] * 3, b = I[i * 3 + 1] * 3, c = I[i * 3 + 2] * 3;
    const t = this.tri;
    t.a.set(P[a], P[a + 1], P[a + 2]);
    t.b.set(P[b], P[b + 1], P[b + 2]);
    t.c.set(P[c], P[c + 1], P[c + 2]);
    return t;
  }

  /** One triangle against the sphere: a contact into `found` when it reaches into it. */
  private sphereTriangle(tri: THREE.Triangle, triIndex: number): void {
    const s = this.sphere;
    const radius = this.radius;
    tri.closestPointToPoint(s.center, this.closest);
    const d = this.closest.distanceTo(s.center);
    if (d >= radius) return;
    tri.getNormal(this.triNormal);
    const tn = this.triNormal;
    // Once a fast step has carried the centre through a face, "away from the closest point"
    // points into the solid: push out along the face's own normal, by the full depth through it.
    const side = (s.center.x - this.closest.x) * tn.x + (s.center.y - this.closest.y) * tn.y + (s.center.z - this.closest.z) * tn.z;
    let f = this.found[this.foundCount];
    if (!f) {
      f = { px: 0, py: 0, pz: 0, nx: 0, ny: 0, nz: 0, depth: 0, surface: 'wall', id: -1, doubt: false };
      this.found.push(f);
    }
    this.foundCount++;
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
    // Behind a face, but not straight behind it: its rim is what is near. That is also how the end wall of a
    // house looks to somebody going along its front, an inch before the corner; and to push them out along
    // the end wall's normal, by more than a radius, threw them off the corner, or, where the next house
    // begins, back the way they came. A centre that is really inside has another face to say so, always
    // but in a re-entrant corner.
    f.doubt = side < 0 && -side < 0.999 * d;
    if (f.doubt) this.doubtful++;
    const vertex = this.bvh!.geometry.index!.getX(triIndex * 3);
    f.id = this.ids ? this.ids.getX(vertex) : -1;
    f.surface = this.surfaceAt(vertex, tn, this.closest);
  }

  /** One triangle against the ray, for the walk below. */
  private rayTriangle(tri: THREE.Triangle, triIndex: number): void {
    const ray = this.ray;
    if (ray.intersectTriangle(tri.a, tri.b, tri.c, true, this.hitPoint) === null) return;
    const d = this.hitPoint.distanceTo(ray.origin);
    if (d < this.best) {
      this.best = d;
      this.bestTri = triIndex;
      this.bestPoint.copy(this.hitPoint);
      tri.getNormal(this.bestNormal);
    }
  }

  /** The walk through the BVH's own shapecast, where its node buffers cannot be read directly. */
  private raycastShapecast(bvh: MeshBVH): void {
    const ray = this.ray;
    bvh.shapecast({
      boundsTraverseOrder: (box) => box.distanceToPoint(ray.origin),
      intersectsBounds: (box, _isLeaf, score) => {
        if (score !== undefined && score > this.best) return NOT_INTERSECTED;
        return ray.intersectBox(box, this.boxPoint) !== null ? INTERSECTED : NOT_INTERSECTED;
      },
      intersectsTriangle: (tri, triIndex) => {
        this.rayTriangle(tri, triIndex);
        return false;
      },
    });
  }
}

/** three-mesh-bvh's packed node: 32 bytes; a leaf has 0xffff in its last 16-bit word. */
const NODE_WORDS = 8;
const LEAF_FLAG = 0xffff;
/** What a walk has still to look into, and how far away it is: two a level, and the tree has 40 levels at most. */
const STACK = new Uint32Array(128);
const SCORES = new Float64Array(128);

/** The square of the distance from a point to a node's box: nothing inside it. */
function away2(f: Float32Array, n32: number, x: number, y: number, z: number): number {
  const x0 = f[n32], y0 = f[n32 + 1], z0 = f[n32 + 2], x1 = f[n32 + 3], y1 = f[n32 + 4], z1 = f[n32 + 5];
  const dx = x < x0 ? x0 - x : x > x1 ? x1 - x : 0;
  const dy = y < y0 ? y0 - y : y > y1 ? y1 - y : 0;
  const dz = z < z0 ? z0 - z : z > z1 ? z1 - z : 0;
  return dx * dx + dy * dy + dz * dz;
}
const EMPTY_F32 = new Float32Array(0);
const EMPTY_U16 = new Uint16Array(0);
const EMPTY_U32 = new Uint32Array(0);

/**
 * `Math.hypot(x, y, z)` exactly as V8 and JavaScriptCore compute it (the largest magnitude taken
 * out, a Kahan sum of the scaled squares, then the square root), so every result is the same to the
 * last bit (tests/physics/staticWorld.test.ts), without the array V8 allocates on every call to
 * `Math.hypot` (88 bytes).
 */
export function hypot3(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  let max = 0;
  let nan = false;
  if (ax !== ax) nan = true;
  else if (ax > max) max = ax;
  if (ay !== ay) nan = true;
  else if (ay > max) max = ay;
  if (az !== az) nan = true;
  else if (az > max) max = az;
  if (max === Infinity) return Infinity;
  if (nan) return NaN;
  if (max === 0) return 0;
  let sum = 0;
  let comp = 0;
  let n = ax / max;
  let summand = n * n - comp;
  let next = sum + summand;
  comp = next - sum - summand;
  sum = next;
  n = ay / max;
  summand = n * n - comp;
  next = sum + summand;
  comp = next - sum - summand;
  sum = next;
  n = az / max;
  summand = n * n - comp;
  next = sum + summand;
  comp = next - sum - summand;
  sum = next;
  return Math.sqrt(sum) * max;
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
 * Rays against the real planet's analytic surfaces: the city ground only where `inCity` holds for
 * the hit's unit direction, and elsewhere the sea, when there is one (seaRadius > 0). Terrain
 * outside the city comes from the colliders.
 */
export function cityGroundRay(groundRadius: number, inCity: (dx: number, dy: number, dz: number) => boolean, seaRadius: number): GroundRayFunction {
  return (o, d, max, out) => {
    const t = raySphere(o, d, groundRadius);
    if (t >= 0 && t <= max) {
      const k = 1 / groundRadius;
      if (inCity((o.x + d.x * t) * k, (o.y + d.y * t) * k, (o.z + d.z * t) * k)) {
        fillRadialHit(o, d, t, 'ground', out);
        return t;
      }
    }
    if (seaRadius > 0) {
      const ts = raySphere(o, d, seaRadius);
      const k = 1 / seaRadius;
      if (ts >= 0 && ts <= max && !inCity((o.x + d.x * ts) * k, (o.y + d.y * ts) * k, (o.z + d.z * ts) * k)) {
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
  const r = hypot3(out.point.x, out.point.y, out.point.z);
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
    const r = hypot3(p.x, p.y, p.z);
    out.radius = radius;
    out.normal.x = p.x / r;
    out.normal.y = p.y / r;
    out.normal.z = p.z / r;
    out.water = false;
    out.surface = 'ground';
    return out;
  };
}

/**
 * The BVH three-mesh-bvh builds for `StaticWorldQuery`, over merged collider positions and their
 * index (which the build reorders, in place), as plain buffers: for a worker to build and hand back.
 */
export function buildColliderBVH(position: Float32Array, index: Uint32Array | Uint16Array): ColliderBVHData {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const s = MeshBVH.serialize(new MeshBVH(g), { cloneBuffers: false });
  return { position, index: s.index as Uint32Array | Uint16Array, roots: s.roots };
}

/**
 * The BVH `buildColliderBVH` made, on the merged collider geometry it was made for (its positions
 * and reordered index put back), with the bounding box the build would have set.
 */
export function colliderBVH(geometry: THREE.BufferGeometry, data: ColliderBVHData): MeshBVH {
  geometry.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
  geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
  // (Format version 1, which the typings leave out: without it the nodes are taken for version 0's.)
  const serialized = { version: 1, roots: data.roots, index: data.index, indirectBuffer: null };
  const bvh = MeshBVH.deserialize(serialized as unknown as Parameters<typeof MeshBVH.deserialize>[0], geometry);
  geometry.boundingBox = bvh.getBoundingBox(new THREE.Box3());
  return bvh;
}

/** The colliders as the one geometry the BVH is built over (only the attributes the query reads). */
export function mergeColliders(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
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
