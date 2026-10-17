/**
 * A stand-in world (PLAN §3): the 700 m planet with box buildings on a plain street grid across the
 * city belt. It implements `WorldQuery` over a BVH exactly the way the real city will, so movement,
 * character and UI work can start before the real city exists, and it hands out a stand-in
 * `CityLayout` of rectangular lots for the buildings workstream.
 *
 * Everything is in planet-local metres. Buildings are rigid boxes placed at their lot's centre along
 * the local up, sunk far enough to meet the curved ground at their corners (DESIGN §15.3).
 */
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { CityLayout, DistrictId, DistrictSpan, Lot, Point2, StreetLine } from '../contracts/city';
import type { AnchorFeature, GroundSample, RayHit, SphereContact, SurfaceKind, Vec3, WorldQuery } from '../contracts/world';
import { Rng, mixSeed } from '../core/rng';
import { createLitMaterial } from '../render/litMaterial';
import {
  BELT_HALF_WIDTH_Z,
  CIRCUMFERENCE,
  GROUND_RADIUS,
  chartToLocal,
  chartToTangent,
  placementMatrix,
  sagitta,
} from './chart';

// ---------------------------------------------------------------------------------------------
// The stand-in layout

/** Avenue centrelines (chart z). The real layout's are in DESIGN §9.3; these match its spacing. */
export const STANDIN_AVENUES_Z = [-300, -150, 0, 150, 300];
/** Number of north–south streets round the planet. */
export const STANDIN_STREET_COUNT = 44;
const STREET_SPACING = CIRCUMFERENCE / STANDIN_STREET_COUNT;
const AVENUE_CORRIDOR = 30; // kerb to kerb plus sidewalks
const STREET_CORRIDOR = 20;
const LOT_GAP = 2;

const DISTRICT_ORDER: DistrictId[] = ['downtown', 'midtown', 'oldtown', 'park', 'harbour', 'residential'];
const DISTRICT_STOREYS: Record<DistrictId, [number, number]> = {
  downtown: [18, 40],
  midtown: [8, 24],
  oldtown: [3, 7],
  park: [0, 0],
  harbour: [2, 6],
  residential: [5, 14],
};

/** Street x centrelines: offset half a block so the seam (x = 0) falls mid-block. */
function streetX(i: number): number {
  return (i + 0.5) * STREET_SPACING;
}

/**
 * A plain grid of rectangular lots: blocks between the stand-in streets and avenues, each split
 * into two to six lots. Deterministic per seed.
 */
export function buildStandInLayout(seed = 1): CityLayout {
  const rng = new Rng(mixSeed(seed, 0x5a7e));
  const districtLength = CIRCUMFERENCE / DISTRICT_ORDER.length;
  const districts: DistrictSpan[] = DISTRICT_ORDER.map((id, i) => ({ id, x0: i * districtLength, x1: (i + 1) * districtLength }));
  const districtAt = (x: number): DistrictId => DISTRICT_ORDER[Math.min(DISTRICT_ORDER.length - 1, Math.floor(x / districtLength))];

  const lots: Lot[] = [];
  const parks: Point2[][] = [];
  for (let i = 0; i < STANDIN_STREET_COUNT; i++) {
    const bx0 = streetX(i) + STREET_CORRIDOR / 2;
    const bx1 = streetX(i + 1) - STREET_CORRIDOR / 2;
    for (let j = 0; j + 1 < STANDIN_AVENUES_Z.length; j++) {
      const bz0 = STANDIN_AVENUES_Z[j] + AVENUE_CORRIDOR / 2;
      const bz1 = STANDIN_AVENUES_Z[j + 1] - AVENUE_CORRIDOR / 2;
      const district = districtAt(((bx0 + bx1) / 2) % CIRCUMFERENCE);
      if (district === 'park') {
        parks.push(rect(bx0, bz0, bx1, bz1));
        continue;
      }
      const nx = rng.int(1, 2);
      const nz = rng.int(2, 3);
      for (let a = 0; a < nx; a++) {
        for (let b = 0; b < nz; b++) {
          const x0 = bx0 + ((bx1 - bx0) * a) / nx + (a > 0 ? LOT_GAP / 2 : 0);
          const x1 = bx0 + ((bx1 - bx0) * (a + 1)) / nx - (a < nx - 1 ? LOT_GAP / 2 : 0);
          const z0 = bz0 + ((bz1 - bz0) * b) / nz + (b > 0 ? LOT_GAP / 2 : 0);
          const z1 = bz0 + ((bz1 - bz0) * (b + 1)) / nz - (b < nz - 1 ? LOT_GAP / 2 : 0);
          // The front faces the nearer avenue if the lot touches one, otherwise a street.
          const frontEdge = b === 0 ? 0 : b === nz - 1 ? 2 : a === 0 ? 3 : 1;
          const [lo, hi] = DISTRICT_STOREYS[district];
          const zc = (z0 + z1) / 2;
          const falloff = 1 - 0.45 * Math.min(1, (zc / 300) ** 2);
          const min = Math.max(1, Math.round(lo * falloff));
          const max = Math.max(min, Math.round(hi * falloff));
          lots.push({ id: lots.length, district, outline: rect(x0, z0, x1, z1), frontEdge, storeys: [min, max], seed: mixSeed(seed, lots.length + 1) });
        }
      }
    }
  }

  const streets: StreetLine[] = [];
  STANDIN_AVENUES_Z.forEach((z, j) => {
    const points: Point2[] = [];
    for (let x = 0; x < CIRCUMFERENCE; x += 10) points.push([x, z]);
    streets.push({ id: `avenue-${j}`, kind: 'avenue', points, closed: true, width: 22 });
  });
  for (let i = 0; i < STANDIN_STREET_COUNT; i++) {
    const points: Point2[] = [];
    const z0 = STANDIN_AVENUES_Z[0];
    const z1 = STANDIN_AVENUES_Z[STANDIN_AVENUES_Z.length - 1];
    for (let z = z0; z <= z1 + 1e-6; z += 10) points.push([streetX(i), z]);
    streets.push({ id: `street-${i}`, kind: 'street', points, closed: false, width: 14 });
  }
  return { seed, districts, lots, parks, streets };
}

function rect(x0: number, z0: number, x1: number, z1: number): Point2[] {
  // Positive shoelace area in (x, z): see contracts/city.ts.
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

// ---------------------------------------------------------------------------------------------
// The stand-in world

export interface PlaceholderWorld {
  /** Everything to draw, in planet-local metres. */
  group: THREE.Group;
  query: WorldQuery;
  layout: CityLayout;
  /** A rooftop to start on, and a heading along the avenue. */
  spawn: { position: THREE.Vector3; heading: THREE.Vector3 };
  stats: { buildings: number; triangles: number; anchors: number };
}

interface Box {
  id: number;
  height: number;
  /** Column-major placement (local u east, h up, v south → planet-local). */
  matrix: THREE.Matrix4;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  sink: number;
}

const PALETTE: Record<DistrictId, number[]> = {
  downtown: [0x9fb4c8, 0x7d93ab, 0xb9c4cf, 0x5f7790],
  midtown: [0xc9b49a, 0xa89a8a, 0xd7c7b0, 0x8f8578],
  oldtown: [0xd98f6a, 0xe6c08a, 0xc76f5a, 0xe8d7b5],
  park: [0x88aa66],
  harbour: [0x8e9aa3, 0xa3765a, 0x6f7d86, 0xb59a6a],
  residential: [0xe0d2bd, 0xc8b8a0, 0xd9c6a8, 0xb7a58d],
};

export function buildPlaceholderWorld(seed = 1): PlaceholderWorld {
  const layout = buildStandInLayout(seed);
  const rng = new Rng(mixSeed(seed, 0xb0c5));
  const boxes: Box[] = [];

  for (const lot of layout.lots) {
    const [x0, z0] = lot.outline[0];
    const [x1, z1] = lot.outline[2];
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const corners = lot.outline.map(([x, z]) => chartToTangent(x, z, cx, cz));
    const us = corners.map((c) => c[0]);
    const vs = corners.map((c) => c[1]);
    const storeys = rng.int(lot.storeys[0], lot.storeys[1]);
    const halfDiag = Math.hypot(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs)) / 2;
    const sink = sagitta(halfDiag) + 0.3;
    boxes.push({
      id: lot.id,
      height: storeys * 3.4 + 1,
      matrix: new THREE.Matrix4().fromArray(placementMatrix(cx, cz)),
      u0: Math.min(...us),
      u1: Math.max(...us),
      v0: Math.min(...vs),
      v1: Math.max(...vs),
      sink,
    });
  }

  const { geometry, anchors } = boxGeometry(boxes, layout, rng);
  const bvh = new MeshBVH(geometry);
  const buildings = new THREE.Mesh(geometry, createLitMaterial({ vertexColors: true, flatShading: true, name: 'placeholder-buildings' }));
  buildings.name = 'placeholder-buildings';

  const ground = new THREE.Mesh(new THREE.SphereGeometry(GROUND_RADIUS, 512, 256), groundMaterial());
  ground.name = 'placeholder-ground';

  const group = new THREE.Group();
  group.name = 'placeholder-world';
  group.add(ground, buildings);

  // Spawn on the tallest roof near the start of downtown.
  let best = boxes[0];
  for (const b of boxes) {
    const c = new THREE.Vector3().setFromMatrixPosition(b.matrix);
    if (c.x > 0 && Math.abs(c.z) < 300 && b.height > best.height && Math.abs(Math.atan2(-c.z, c.x)) < 0.25) best = b;
  }
  const spawnLocal = new THREE.Vector3((best.u0 + best.u1) / 2, best.height - best.sink + 1, (best.v0 + best.v1) / 2).applyMatrix4(best.matrix);
  const heading = new THREE.Vector3().setFromMatrixColumn(best.matrix, 0).normalize();

  return {
    group,
    query: new PlaceholderQuery(bvh, anchors),
    layout,
    spawn: { position: spawnLocal, heading },
    stats: { buildings: boxes.length, triangles: geometry.index!.count / 3, anchors: anchors.length },
  };
}

function boxGeometry(boxes: Box[], layout: CityLayout, rng: Rng): { geometry: THREE.BufferGeometry; anchors: AnchorFeature[] } {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const ids: number[] = [];
  const idx: number[] = [];
  const anchors: AnchorFeature[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const color = new THREE.Color();
  const normalMatrix = new THREE.Matrix3();

  const quad = (b: Box, corners: number[][], normal: number[], c: THREE.Color) => {
    const base = pos.length / 3;
    n.set(normal[0], normal[1], normal[2]).applyMatrix3(normalMatrix).normalize();
    for (const [u, h, v] of corners) {
      p.set(u, h, v).applyMatrix4(b.matrix);
      pos.push(p.x, p.y, p.z);
      nrm.push(n.x, n.y, n.z);
      col.push(c.r, c.g, c.b);
      ids.push(b.id);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (const b of boxes) {
    normalMatrix.getNormalMatrix(b.matrix);
    const lot = layout.lots[b.id];
    color.setHex(rng.pick(PALETTE[lot.district]));
    const roof = color.clone().multiplyScalar(0.72);
    const { u0, u1, v0, v1 } = b;
    const h0 = -b.sink;
    const h1 = b.height - b.sink;
    // Walls, wound counter-clockwise seen from outside.
    quad(b, [[u0, h0, v0], [u0, h1, v0], [u1, h1, v0], [u1, h0, v0]], [0, 0, -1], color); // north (−v)
    quad(b, [[u1, h0, v1], [u1, h1, v1], [u0, h1, v1], [u0, h0, v1]], [0, 0, 1], color); // south (+v)
    quad(b, [[u1, h0, v0], [u1, h1, v0], [u1, h1, v1], [u1, h0, v1]], [1, 0, 0], color); // east (+u)
    quad(b, [[u0, h0, v1], [u0, h1, v1], [u0, h1, v0], [u0, h0, v0]], [-1, 0, 0], color); // west (−u)
    quad(b, [[u0, h1, v0], [u0, h1, v1], [u1, h1, v1], [u1, h1, v0]], [0, 1, 0], roof); // roof
    for (const [u, v] of [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) {
      const cu = Math.sign(u - (u0 + u1) / 2);
      const cv = Math.sign(v - (v0 + v1) / 2);
      const position = new THREE.Vector3(u, h1, v).applyMatrix4(b.matrix);
      const normal = new THREE.Vector3(cu, 1, cv).applyMatrix3(normalMatrix).normalize();
      anchors.push({ position: toVec3(position), normal: toVec3(normal), kind: 'roofCorner', objectId: b.id });
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('objectId', new THREE.Float32BufferAttribute(ids, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return { geometry: g, anchors };
}

function toVec3(v: THREE.Vector3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

/** Ground shading: the stand-in street grid drawn procedurally from each fragment's chart position. */
function groundMaterial(): THREE.Material {
  const m = createLitMaterial({ name: 'placeholder-ground' }) as THREE.MeshLambertMaterial;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uAvenues = { value: STANDIN_AVENUES_Z };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlanetPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlanetPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPlanetPos;
        uniform float uAvenues[5];
        const float R = ${GROUND_RADIUS.toFixed(1)};
        const float SPACING = ${STREET_SPACING.toFixed(4)};
        const float BELT_Z = ${BELT_HALF_WIDTH_Z.toFixed(2)};`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 n = normalize(vPlanetPos);
          float x = R * atan(-n.z, n.x);
          float z = -R * 0.5 * log((1.0 + n.y) / (1.0 - n.y)); // −R·atanh(sin φ)
          vec3 c = vec3(0.47, 0.64, 0.36);                    // countryside
          if (abs(z) < BELT_Z) c = vec3(0.62, 0.61, 0.58);      // pavement
          float sx = abs(mod(x, SPACING) - 0.5 * SPACING);
          float road = 0.0;
          if (abs(z) <= uAvenues[4] + 1.0 && sx < ${(STREET_CORRIDOR / 2 - 3).toFixed(1)}) road = 1.0;
          for (int i = 0; i < 5; i++) if (abs(z - uAvenues[i]) < ${(AVENUE_CORRIDOR / 2 - 4).toFixed(1)}) road = 1.0;
          if (road > 0.5) c = vec3(0.27, 0.28, 0.30);
          diffuseColor.rgb *= c;
        }`,
      );
  };
  return m;
}

/** WorldQuery over the boxes' BVH, with the ground as an analytic sphere. */
class PlaceholderQuery implements WorldQuery {
  private readonly ray = new THREE.Ray();
  private readonly sphere = new THREE.Sphere();
  private readonly closest = new THREE.Vector3();
  private readonly triNormal = new THREE.Vector3();
  private readonly found: Array<{ px: number; py: number; pz: number; nx: number; ny: number; nz: number; depth: number; surface: SurfaceKind; id: number }> = [];
  private readonly ids: THREE.BufferAttribute;

  constructor(
    private readonly bvh: MeshBVH,
    private readonly anchors: AnchorFeature[],
  ) {
    this.ids = bvh.geometry.getAttribute('objectId') as THREE.BufferAttribute;
  }

  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    this.ray.origin.set(origin.x, origin.y, origin.z);
    this.ray.direction.set(dir.x, dir.y, dir.z);
    let best = Infinity;
    const hit = this.bvh.raycastFirst(this.ray, THREE.FrontSide, 0, maxDistance);
    if (hit && hit.face) {
      best = hit.distance;
      setV(out.point, hit.point);
      setV(out.normal, hit.face.normal);
      out.distance = hit.distance;
      out.objectId = this.ids.getX(hit.face.a);
      out.surface = surfaceOf(hit.face.normal, hit.point);
    }
    // The ground: the sphere of the city's radius (entered from outside).
    const g = raySphere(origin, dir, GROUND_RADIUS);
    if (g >= 0 && g < best && g <= maxDistance) {
      best = g;
      out.point.x = origin.x + dir.x * g;
      out.point.y = origin.y + dir.y * g;
      out.point.z = origin.z + dir.z * g;
      const r = Math.hypot(out.point.x, out.point.y, out.point.z);
      out.normal.x = out.point.x / r;
      out.normal.y = out.point.y / r;
      out.normal.z = out.point.z / r;
      out.distance = g;
      out.objectId = -1;
      out.surface = 'ground';
    }
    return best < Infinity;
  }

  collideSphere(center: Vec3, radius: number, out: SphereContact[]): number {
    const s = this.sphere;
    s.center.set(center.x, center.y, center.z);
    s.radius = radius;
    const found = this.found;
    found.length = 0;
    const index = this.bvh.geometry.index!;
    this.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsSphere(s),
      intersectsTriangle: (tri, triIndex) => {
        tri.closestPointToPoint(s.center, this.closest);
        const d = this.closest.distanceTo(s.center);
        if (d >= radius) return false;
        tri.getNormal(this.triNormal);
        const tn = this.triNormal;
        // Which side of the face the centre is on. Once a fast step has carried the centre through a
        // wall's face, "away from the closest point" points into the building: push out along the
        // face's own normal instead, by the full depth through it.
        const side = (s.center.x - this.closest.x) * tn.x + (s.center.y - this.closest.y) * tn.y + (s.center.z - this.closest.z) * tn.z;
        let nx: number, ny: number, nz: number, depth: number;
        if (d > 1e-6 && side >= 0) {
          nx = (s.center.x - this.closest.x) / d;
          ny = (s.center.y - this.closest.y) / d;
          nz = (s.center.z - this.closest.z) / d;
          depth = radius - d;
        } else {
          nx = tn.x;
          ny = tn.y;
          nz = tn.z;
          depth = radius - side;
        }
        found.push({
          px: this.closest.x,
          py: this.closest.y,
          pz: this.closest.z,
          nx,
          ny,
          nz,
          depth,
          surface: surfaceOf(this.triNormal, this.closest),
          id: this.ids.getX(index.getX(triIndex * 3)),
        });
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
    const r = Math.hypot(p.x, p.y, p.z);
    out.radius = GROUND_RADIUS;
    out.normal.x = p.x / r;
    out.normal.y = p.y / r;
    out.normal.z = p.z / r;
    out.water = false;
    out.surface = 'ground';
    return out;
  }

  anchorFeaturesNear(center: Vec3, radius: number, out: AnchorFeature[]): number {
    const r2 = radius * radius;
    let n = 0;
    for (const a of this.anchors) {
      if (n >= out.length) break;
      const dx = a.position.x - center.x;
      const dy = a.position.y - center.y;
      const dz = a.position.z - center.z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      const o = out[n++];
      setV(o.position, a.position);
      setV(o.normal, a.normal);
      o.kind = a.kind;
      o.objectId = a.objectId;
    }
    return n;
  }
}

function setV(a: Vec3, b: Vec3): void {
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
}

/** Roof if the surface faces up (along the planet's radius at that point), otherwise wall. */
function surfaceOf(normal: Vec3, at: Vec3): SurfaceKind {
  const r = Math.hypot(at.x, at.y, at.z);
  const up = (normal.x * at.x + normal.y * at.y + normal.z * at.z) / r;
  return up > 0.7 ? 'roof' : 'wall';
}

/** Distance along a ray to where it enters a centred sphere from outside, or −1. */
function raySphere(o: Vec3, d: Vec3, radius: number): number {
  const b = o.x * d.x + o.y * d.y + o.z * d.z;
  const c = o.x * o.x + o.y * o.y + o.z * o.z - radius * radius;
  if (c < 0) return 0; // starts inside the ground
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : -1;
}

/** A point on the ground at chart (x, z), lifted by `h` metres: handy for scenes and tests. */
export function groundPoint(x: number, z: number, h = 0): THREE.Vector3 {
  return chartToLocal(x, h, z, new THREE.Vector3());
}
