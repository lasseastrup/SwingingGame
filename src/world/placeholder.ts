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
import type { CityLayout, DistrictId, DistrictSpan, Lot, Point2, StreetLine } from '../contracts/city';
import type { AnchorFeature, Vec3, WorldQuery } from '../contracts/world';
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
import { StaticWorldQuery, sphereGround } from './physics/staticWorld';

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
    // The query builds its BVH over a copy of the boxes, so the drawn geometry's index stays as made.
    query: new StaticWorldQuery({ colliders: [geometry.clone()], anchors, ground: sphereGround(GROUND_RADIUS), groundSphereRadius: GROUND_RADIUS }),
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

/** A point on the ground at chart (x, z), lifted by `h` metres: handy for scenes and tests. */
export function groundPoint(x: number, z: number, h = 0): THREE.Vector3 {
  return chartToLocal(x, h, z, new THREE.Vector3());
}
