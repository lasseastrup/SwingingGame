/**
 * A stand-in world (PLAN §3): the 700 m planet with box buildings on a plain street grid round the
 * city's centre. It implements `WorldQuery` over a BVH exactly the way the real city does, so the
 * movement tests and the bots run on a city whose blocks do not change when the real city's
 * generator does, and it hands out a stand-in `CityLayout` of rectangular lots.
 *
 * Everything is in planet-local metres. Buildings are rigid boxes placed at their lot's centre along
 * the local up, sunk far enough to meet the curved ground at their corners (DESIGN §15.3).
 */
import * as THREE from 'three';
import type { CityLayout, DistrictArea, DistrictId, Lot, Point2, StreetLine } from '../contracts/city';
import type { AnchorFeature, Vec3, WorldQuery } from '../contracts/world';
import { Rng, mixSeed } from '../core/rng';
import { createLitMaterial } from '../render/litMaterial';
import { CHART_K, CITY_CENTRE, CITY_EAST, CITY_SOUTH, GROUND_RADIUS, chartToLocal, chartToTangent, placementMatrix, sagitta } from './chart';
import { StaticWorldQuery, sphereGround } from './physics/staticWorld';
import { StreetIndex } from './streets';

// ---------------------------------------------------------------------------------------------
// The stand-in layout

/** Avenue centrelines (chart z), 150 m apart like the streets of the real city's grids are about 100. */
export const STANDIN_AVENUES_Z = [-300, -150, 0, 150, 300];
/**
 * One more avenue north of the others: the row of blocks between it and the first is the low
 * districts', outside the bots' city (`standInCityBounds` in sim/bots.ts).
 */
export const STANDIN_LOW_AVENUE_Z = -450;
/** North–south streets, 100 m apart, at x = ±50, ±150, … ±650. */
export const STANDIN_STREET_SPACING = 100;
export const STANDIN_STREETS_X: readonly number[] = Array.from({ length: 14 }, (_, i) => (i - 6.5) * STANDIN_STREET_SPACING);
const AVENUE_CORRIDOR = 30; // kerb to kerb plus sidewalks
const STREET_CORRIDOR = 20;
const LOT_GAP = 2;

/** Downtown in the middle, midtown either side: tall enough everywhere to swing (the bots' city). */
function districtAt(x: number): DistrictId {
  return Math.abs(x) < 217 ? 'downtown' : 'midtown';
}

/** The low row's districts, for the buildings' tests and scenes: the old town and the harbour in the middle, residential either side. */
function lowDistrictAt(x: number): DistrictId {
  if (x < -350 || x > 250) return 'residential';
  return x < -50 ? 'oldtown' : 'harbour';
}
const DISTRICT_STOREYS: Record<DistrictId, [number, number]> = {
  downtown: [18, 40],
  midtown: [8, 24],
  oldtown: [3, 7],
  park: [0, 0],
  harbour: [2, 6],
  residential: [5, 14],
};

/**
 * A plain grid of rectangular lots: blocks between the stand-in streets and avenues, each split
 * into two to six lots. Deterministic per seed.
 */
export function buildStandInLayout(seed = 1): CityLayout {
  const rng = new Rng(mixSeed(seed, 0x5a7e));
  const xs = STANDIN_STREETS_X;
  const zs = STANDIN_AVENUES_Z;
  const lots: Lot[] = [];
  const areas = new Map<DistrictId, Point2[][]>();
  const block = (i: number, z0: number, z1: number, district: DistrictId) => {
    const bx0 = xs[i] + STREET_CORRIDOR / 2;
    const bx1 = xs[i + 1] - STREET_CORRIDOR / 2;
    const bz0 = z0 + AVENUE_CORRIDOR / 2;
    const bz1 = z1 - AVENUE_CORRIDOR / 2;
    const cell = rect(xs[i], z0, xs[i + 1], z1);
    const list = areas.get(district);
    if (list) list.push(cell);
    else areas.set(district, [cell]);
    const nx = rng.int(1, 2);
    const nz = rng.int(2, 3);
    for (let a = 0; a < nx; a++) {
      for (let b = 0; b < nz; b++) {
        const x0 = bx0 + ((bx1 - bx0) * a) / nx + (a > 0 ? LOT_GAP / 2 : 0);
        const x1 = bx0 + ((bx1 - bx0) * (a + 1)) / nx - (a < nx - 1 ? LOT_GAP / 2 : 0);
        const lz0 = bz0 + ((bz1 - bz0) * b) / nz + (b > 0 ? LOT_GAP / 2 : 0);
        const lz1 = bz0 + ((bz1 - bz0) * (b + 1)) / nz - (b < nz - 1 ? LOT_GAP / 2 : 0);
        // The front faces the nearer avenue if the lot touches one, otherwise a street.
        const frontEdge = b === 0 ? 0 : b === nz - 1 ? 2 : a === 0 ? 3 : 1;
        const [lo, hi] = DISTRICT_STOREYS[district];
        const zc = (lz0 + lz1) / 2;
        const falloff = 1 - 0.45 * Math.min(1, (zc / 300) ** 2);
        const min = Math.max(1, Math.round(lo * falloff));
        const max = Math.max(min, Math.round(hi * falloff));
        lots.push({ id: lots.length, district, outline: rect(x0, lz0, x1, lz1), frontEdge, storeys: [min, max], seed: mixSeed(seed, lots.length + 1) });
      }
    }
  };
  for (let i = 0; i + 1 < xs.length; i++) {
    for (let j = 0; j + 1 < zs.length; j++) block(i, zs[j], zs[j + 1], districtAt((xs[i] + xs[i + 1]) / 2));
  }
  // The low row last, so that the bots' city keeps its lots (and their seeds) whatever it holds.
  for (let i = 0; i + 1 < xs.length; i++) block(i, STANDIN_LOW_AVENUE_Z, zs[0], lowDistrictAt((xs[i] + xs[i + 1]) / 2));

  const x0 = xs[0];
  const x1 = xs[xs.length - 1];
  const avenues = [STANDIN_LOW_AVENUE_Z, ...zs];
  const streets: StreetLine[] = [];
  avenues.forEach((z, j) => {
    const points: Point2[] = [];
    for (let x = x0; x <= x1 + 1e-6; x += 10) points.push([x, z]);
    streets.push({ id: `avenue-${j}`, kind: 'avenue', role: 'radial', points, closed: false, width: 22 });
  });
  xs.forEach((x, i) => {
    const points: Point2[] = [];
    for (let z = avenues[0]; z <= avenues[avenues.length - 1] + 1e-6; z += 10) points.push([x, z]);
    streets.push({ id: `street-${i}`, kind: 'street', role: 'street', points, closed: false, width: 14, district: districtAt(x) });
  });
  const districts: DistrictArea[] = [...areas.entries()].map(([id, polygons]) => ({ id, polygons }));
  const outline = rect(x0 - 20, avenues[0] - 20, x1 + 20, avenues[avenues.length - 1] + 20);
  return { seed, districts, lots, parks: [], streets, outline };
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

  // Spawn on the tallest roof in the east half of downtown.
  const lotX = (b: Box) => {
    const o = layout.lots[b.id].outline;
    return (o[0][0] + o[2][0]) / 2;
  };
  let best = boxes[0];
  for (const b of boxes) if (lotX(b) > 0 && lotX(b) < 217 && b.height > best.height) best = b;
  const spawnLocal = new THREE.Vector3((best.u0 + best.u1) / 2, best.height - best.sink + 1, (best.v0 + best.v1) / 2).applyMatrix4(best.matrix);
  const heading = new THREE.Vector3().setFromMatrixColumn(best.matrix, 0).normalize();

  return {
    group,
    // The query builds its BVH over a copy of the boxes, so the drawn geometry's index stays as made.
    query: new StaticWorldQuery({ colliders: [geometry.clone()], anchors, ground: sphereGround(GROUND_RADIUS), groundSphereRadius: GROUND_RADIUS, streets: new StreetIndex(layout.streets) }),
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
    shader.uniforms.uAvenues = { value: [STANDIN_LOW_AVENUE_Z, ...STANDIN_AVENUES_Z] };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlanetPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlanetPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPlanetPos;
        uniform float uAvenues[6];
        const float SPACING = ${STANDIN_STREET_SPACING.toFixed(4)};
        const float CHART_UNIT = ${(2 * GROUND_RADIUS * CHART_K).toFixed(4)};
        const vec3 CITY_C = vec3(${CITY_CENTRE.x.toFixed(8)}, ${CITY_CENTRE.y.toFixed(8)}, ${CITY_CENTRE.z.toFixed(8)});
        const vec3 CITY_E = vec3(${CITY_EAST.x.toFixed(8)}, ${CITY_EAST.y.toFixed(8)}, ${CITY_EAST.z.toFixed(8)});
        const vec3 CITY_S = vec3(${CITY_SOUTH.x.toFixed(8)}, ${CITY_SOUTH.y.toFixed(8)}, ${CITY_SOUTH.z.toFixed(8)});
        const float HALF_X = ${(STANDIN_STREETS_X[STANDIN_STREETS_X.length - 1] + 20).toFixed(1)};`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 n = normalize(vPlanetPos);
          // The chart's stereographic map (world/chart.ts), undefined only opposite the city.
          float k = CHART_UNIT / max(1e-4, 1.0 + dot(n, CITY_C));
          float x = dot(n, CITY_E) * k;
          float z = dot(n, CITY_S) * k;
          vec3 c = vec3(0.47, 0.64, 0.36);                    // countryside
          bool city = dot(n, CITY_C) > 0.0 && abs(x) < HALF_X;
          if (city && z > uAvenues[0] - 20.0 && z < uAvenues[5] + 20.0) c = vec3(0.62, 0.61, 0.58); // pavement
          float sx = abs(mod(x, SPACING) - 0.5 * SPACING);
          float road = 0.0;
          if (city && z >= uAvenues[0] - 1.0 && z <= uAvenues[5] + 1.0 && sx < ${(STREET_CORRIDOR / 2 - 3).toFixed(1)}) road = 1.0;
          for (int i = 0; i < 6; i++) if (city && abs(z - uAvenues[i]) < ${(AVENUE_CORRIDOR / 2 - 4).toFixed(1)}) road = 1.0;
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
