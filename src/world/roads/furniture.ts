/**
 * Street furniture (DESIGN §9.6): street lamps along every road, and trees on the boulevard's median, in
 * the park and in the yards between the buildings, round what stands in those (../dressing/yards.ts).
 *
 * Placement is pure data in chart metres (`placeFurniture`), made from the flat road pieces, so it
 * can be computed in a Worker. The views are instanced meshes per chunk (the road chunks' grid), each
 * placed rigidly on the ground with `placementMatrix`: a lamp or a tree stands along the local up
 * wherever it is, it is not bent.
 *
 * Trees are swing anchors (DESIGN §5): `treeAnchors` gives one `AnchorFeature` per tree in its
 * crown. What stops a car is the trunk alone (`furnitureColliders`); a crown is leaves, and one drives
 * through it (`../crowns.ts`). `crownColliders` is for whoever only looks (`../physics/leafyWorld.ts`).
 *
 * Lamps light up at night: the heads' emissive intensity is a material uniform, set per chunk from
 * where the sun is (`FurnitureView.updateLighting`), so the terminator sweeps across the streets
 * chunk by chunk, or forced on or off everywhere.
 */
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import type { AnchorFeature } from '../../contracts/world';
import { Rng, mixSeed } from '../../core/rng';
import { createLitMaterial } from '../../render/litMaterial';
import type { DistrictId } from '../../contracts/city';
import { chartToLocal, frameAt, newFrame, placementMatrix } from '../chart';
import { LEAF_SORTS, newCrownList, type CrownList } from '../crowns';
import { squareSolids, type SquareSolids } from '../dressing/squares';
import { toSpot, yardLamps, type YardSpot } from '../dressing/yards';
import type { CityPlan } from '../layout/index';
import { ROAD_CLASSES, halfCarriageway, CURB_WIDTH } from '../layout/params';
import { SAME, contains, pointSegment2, type Polygon } from '../layout/polygon';
import { DEFAULT_CHUNK_GRID, chunkOf, chunksPerSide, type ChunkGrid } from './chunks';
import { CityGrove, type Place } from './cityGrove';
import type { MedianStrip, ParkGeometry } from './extras';
import { segmentOf } from './flat';
import type { GroundLight } from './light';
import { lampGeometries, treeCompile, treeGeometry } from './tree';
import { groundTexture } from './view';
import type { Yard } from './yards';
import type { Standing } from '../../render/shade';

export interface LampPlacement {
  x: number;
  z: number;
  /** Which way the arm reaches, as a chart direction (x east, z south), unit length. */
  dx: number;
  dz: number;
  /** Its light, against a street lamp's (1): lamps in squares stand closer together. */
  glow?: number;
}

export interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  /** Rotation about the local up, radians. */
  rotation: number;
  /** 0…1: which green the crown is; 1…2: which blossom. */
  tint: number;
  /** Strung with little lamps, for the night. */
  lit?: boolean;
}

export interface FurnitureData {
  lamps: LampPlacement[];
  trees: TreePlacement[];
  /** What stands in the middle of the squares, courts and quays (../dressing/yards.ts), and what of it can be run into. */
  squares: YardSpot[];
  solids: SquareSolids | null;
}

/** Lamp spacing along each side of a road, m, and how far they keep from a stretch's ends. */
const LAMP_SPACING = { avenue: 30, boulevard: 30, street: 26 } as const;
const LAMP_END_CLEAR = 10;
/** From the kerb onto the footway, m. */
const LAMP_FROM_KERB = 0.55;

/** Lamp pole height and reach (the head hangs this far out over the road). */
export const LAMP_HEIGHT = 7;
export const LAMP_REACH = 1.6;

/** Tree crown: centre height and radius for a tree of scale 1 (about 9.5 m tall in all). */
export const TREE_CROWN_Y = 6.2;
export const TREE_CROWN_R = 3.2;
export const TREE_TRUNK_R = 0.24;
/** Where the trunk ends and there is nothing but leaves (tree.ts draws it so), m at scale 1. */
export const TREE_TRUNK_TOP = 4.9;
/** How far a tree's base is sunk into the ground, so it never floats on a lawn's slope. */
const TREE_SINK = 0.05;
/** Trees' object ids start here, clear of the lots' (building) ids. */
export const TREE_ID_BASE = 1_000_000;

/** Trees in a yard: how many metres of ground each wants, how big it grows, how often it blossoms, and how often somebody has hung lamps in it. */
const YARD_TREES: Partial<Record<DistrictId, { spacing: number; scale: [number, number]; blossom: number; most: number; lit: number }>> = {
  downtown: { spacing: 11, scale: [0.62, 0.8], blossom: 0.15, most: 8, lit: 0.5 },
  midtown: { spacing: 11, scale: [0.58, 0.78], blossom: 0.1, most: 4, lit: 0.3 },
  oldtown: { spacing: 10, scale: [0.55, 0.8], blossom: 0.7, most: 4, lit: 0.6 },
  residential: { spacing: 11, scale: [0.55, 0.85], blossom: 0.4, most: 6, lit: 0.15 },
};

/** Trees stand back from the squares' pieces: their crowns may lean over an edge, not over a stage. */
const SQUARE_KEEP = 1.9;

export function placeFurniture(
  city: CityPlan,
  parks: readonly ParkGeometry[],
  medians: readonly MedianStrip[],
  yards: readonly Yard[] = [],
  walls: GroundLight | null = null,
  squares: YardSpot[] = [],
): FurnitureData {
  const rng = new Rng(mixSeed(city.seed, 0xf00d));
  const lamps: LampPlacement[] = [];
  for (const piece of city.flat.pieces) {
    if (piece.kind !== 'edge' || !piece.splineId) continue;
    const record = city.network.records.get(piece.splineId);
    const seg = segmentOf(city.flat, piece);
    if (!record || !seg) continue;
    const frames = seg.segment.frames;
    const first = frames[0];
    const last = frames[frames.length - 1];
    const len = last.distance - first.distance;
    const lateral = halfCarriageway(ROAD_CLASSES[record.cls]) + CURB_WIDTH + LAMP_FROM_KERB;
    const spacing = LAMP_SPACING[record.kind];
    const usable = len - 2 * LAMP_END_CLEAR;
    if (usable < 0) continue;
    const count = Math.max(1, Math.round(usable / spacing - SAME) + 1);
    const both = record.kind !== 'street';
    let at = 0;
    for (let k = 0; k < count; k++) {
      const s = count === 1 ? len / 2 : LAMP_END_CLEAR + (usable * k) / (count - 1);
      // The frame at s (frames are a few metres apart; the Edge Road bends between junctions).
      const d = first.distance + s;
      while (at + 1 < frames.length - 1 && frames[at + 1].distance <= d + SAME) at++;
      const f0 = frames[at];
      const f1 = frames[at + 1] ?? f0;
      const t = f1.distance > f0.distance ? (d - f0.distance) / (f1.distance - f0.distance) : 0;
      const x = f0.position.x + (f1.position.x - f0.position.x) * t + seg.dx;
      const z = f0.position.z + (f1.position.z - f0.position.z) * t + seg.dz;
      const rx = f0.right.x, rz = f0.right.z;
      const rl = Math.hypot(rx, rz) || 1;
      const sides = both ? [1, -1] : [k % 2 === 0 ? 1 : -1];
      for (const side of sides) {
        lamps.push({ x: x + (rx / rl) * lateral * side, z: z + (rz / rl) * lateral * side, dx: (-rx / rl) * side, dz: (-rz / rl) * side });
      }
    }
  }

  lamps.push(...yardLamps(squares));

  const trees: TreePlacement[] = [];
  const tree = (x: number, z: number, scale: number): void => {
    trees.push({ x, z, scale, rotation: rng.next() * Math.PI * 2, tint: rng.next() });
  };
  for (const m of medians) {
    const len = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
    const count = Math.max(1, Math.floor((len - 6) / 10 + SAME) + 1);
    for (let k = 0; k < count; k++) {
      const s = count === 1 ? len / 2 : 3 + ((len - 6) * k) / (count - 1);
      tree(m.a[0] + m.dir[0] * s, m.a[1] + m.dir[1] * s, 0.75 + rng.next() * 0.2);
    }
  }
  // The park: a jittered grid, kept off the paths and the lawn's edges.
  for (const park of parks) {
    for (const lawn of park.lawns) {
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of lawn) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const cell = 11;
      for (let gx = minX + cell / 2; gx < maxX - SAME; gx += cell) {
        for (let gz = minZ + cell / 2; gz < maxZ - SAME; gz += cell) {
          if (rng.next() < 0.25) continue;
          const x = gx + (rng.next() - 0.5) * cell * 0.8;
          const z = gz + (rng.next() - 0.5) * cell * 0.8;
          if (!contains(lawn, x, z) || edgeDistance(lawn, x, z) < 4) continue;
          tree(x, z, 0.85 + rng.next() * 0.4);
        }
      }
    }
  }
  // The yards: wherever a crown has room between the walls, a stream of their own so nothing else moves.
  const yardRng = new Rng(mixSeed(city.seed, 0x7a4d)), lampRng = new Rng(mixSeed(city.seed, 0x7a4e));
  for (const y of yards) {
    const style = YARD_TREES[y.district];
    if (!style || y.quay || !walls) continue;
    const spots: [number, number][] = [];
    const us = y.polygon.map(([x, z]) => (x - y.origin[0]) * y.dir[0] + (z - y.origin[1]) * y.dir[1]);
    const vs = y.polygon.map(([x, z]) => (z - y.origin[1]) * y.dir[0] - (x - y.origin[0]) * y.dir[1]);
    // (Yards are often a whole number of these steps across: the hair keeps the dice in step in every engine.)
    const uMost = Math.max(...us) - SAME, vMost = Math.max(...vs) - SAME;
    for (let u = Math.min(...us) + 2; u < uMost; u += style.spacing / 2) {
      for (let v = Math.min(...vs) + 2; v < vMost; v += style.spacing / 2) {
        const a = u + yardRng.range(-1, 1), b = v + yardRng.range(-1, 1);
        spots.push([y.origin[0] + a * y.dir[0] - b * y.dir[1], y.origin[1] + a * y.dir[1] + b * y.dir[0]]);
      }
    }
    // The roomiest spots first, each a spacing from the last.
    const roomy = spots
      .map(([x, z]) => ({ x, z, room: contains(y.polygon, x, z) ? walls.room(x, z) : 0 }))
      .filter((s) => s.room > 2.6 && edgeDistance(y.polygon, s.x, s.z) > 2.6 && squares.every((q) => toSpot(q, s.x, s.z) > SQUARE_KEEP))
      .sort((p, q) => q.room - p.room);
    const taken: { x: number; z: number }[] = [];
    for (const s of roomy) {
      if (taken.length >= style.most) break;
      if (taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < style.spacing)) continue;
      taken.push(s);
      const [lo, hi] = style.scale;
      // No wider than its room.
      const scale = Math.min(yardRng.range(lo, hi), (s.room - 0.3) / TREE_CROWN_R);
      trees.push({ x: s.x, z: s.z, scale, rotation: yardRng.next() * Math.PI * 2, tint: yardRng.next() * 0.999 + (yardRng.chance(style.blossom) ? 1 : 0), lit: lampRng.chance(style.lit) });
    }
  }
  return { lamps, trees, squares, solids: squares.length ? squareSolids(squares) : null };
}

function edgeDistance(p: Polygon, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    best = Math.min(best, pointSegment2(x, z, a[0], a[1], b[0], b[1]));
  }
  return Math.sqrt(best);
}

// ---------------------------------------------------------------------------------------------
// Anchors and colliders

/**
 * One anchor per tree, in the upper part of its crown, in planet-local metres (DESIGN §5: trees
 * are anchors). Measured up the tree's own axis, as `treeMatrix` stands it: a tree is placed
 * rigidly, so its crown is not lowered with the chart's scale towards the city's edge.
 */
export function treeAnchors(trees: readonly TreePlacement[]): AnchorFeature[] {
  const frame = newFrame();
  return trees.map((t, i) => {
    const p = chartToLocal(t.x, 0, t.z, { x: 0, y: 0, z: 0 });
    frameAt(t.x, t.z, frame);
    const h = (TREE_CROWN_Y + TREE_CROWN_R * 0.4) * t.scale - TREE_SINK;
    p.x += frame.up.x * h;
    p.y += frame.up.y * h;
    p.z += frame.up.z * h;
    return { position: p, normal: { ...frame.up }, kind: 'tree', objectId: TREE_ID_BASE + i };
  });
}

/** The crowns as what they are, leaves (../crowns.ts), in the trees' own order. Drawn they are a little flatter than their ball. */
export function cityCrowns(trees: readonly TreePlacement[]): CrownList {
  const list = newCrownList(trees.length);
  const frame = newFrame();
  const c = new THREE.Color();
  trees.forEach((t, i) => {
    const p = chartToLocal(t.x, 0, t.z, { x: 0, y: 0, z: 0 });
    frameAt(t.x, t.z, frame);
    const h = (TREE_CROWN_Y + 0.3) * t.scale - TREE_SINK;
    list.middles.set([p.x + frame.up.x * h, p.y + frame.up.y * h, p.z + frame.up.z * h], i * 3);
    list.sizes.set([(TREE_CROWN_R - 0.1) * t.scale, (TREE_CROWN_R - 0.45) * t.scale], i * 2);
    list.trunks[i] = TREE_TRUNK_R * t.scale;
    c.setHex(crownColour(t.tint));
    list.inks.set([c.r, c.g, c.b], i * 3);
    list.sorts[i] = LEAF_SORTS.indexOf(t.tint < 1 ? 'leaves' : 'petals');
  });
  return list;
}

/** The trunks as one collider in the `StaticWorldQuery` format: what of a tree is in a car's way. */
export function trunkColliders(trees: readonly TreePlacement[]): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(TREE_TRUNK_R, TREE_TRUNK_R * 1.2, TREE_TRUNK_TOP + 0.3, 6, 1);
  trunk.translate(0, (TREE_TRUNK_TOP - 0.3) / 2, 0);
  return eachTree(trees, trunk.toNonIndexed());
}

/** The crowns the same way, for whatever asks what there is to be *seen*: nothing is stopped by one. */
export function crownColliders(trees: readonly TreePlacement[]): THREE.BufferGeometry {
  // (An icosahedron comes without an index.)
  const crown = new THREE.IcosahedronGeometry(TREE_CROWN_R, 0);
  crown.translate(0, TREE_CROWN_Y, 0);
  return eachTree(trees, crown);
}

/** `one` stood wherever a tree stands: planet-local metres, `objectId` per vertex, `surface` = 'tree' (index 5 of `SURFACE_KINDS`). */
function eachTree(trees: readonly TreePlacement[], one: THREE.BufferGeometry): THREE.BufferGeometry {
  const base = one.getAttribute('position');
  const count = base.count;
  const positions = new Float32Array(trees.length * count * 3);
  const ids = new Float32Array(trees.length * count);
  const surface = new Float32Array(trees.length * count).fill(5);
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  trees.forEach((t, i) => {
    treeMatrix(t, m);
    for (let k = 0; k < count; k++) {
      v.fromBufferAttribute(base, k).applyMatrix4(m);
      positions.set([v.x, v.y, v.z], (i * count + k) * 3);
      ids[i * count + k] = TREE_ID_BASE + i;
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('objectId', new THREE.BufferAttribute(ids, 1));
  g.setAttribute('surface', new THREE.BufferAttribute(surface, 1));
  g.setIndex(Array.from({ length: trees.length * count }, (_, k) => k));
  return g;
}

/** Everything of the street furniture that can be run into, as one collider: the trees' trunks, and what stands in the squares. */
export function furnitureColliders(f: Pick<FurnitureData, 'trees' | 'solids'>): THREE.BufferGeometry {
  const trunks = trunkColliders(f.trees);
  if (!f.solids) return trunks;
  const { position, index, objectId } = f.solids;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('objectId', new THREE.BufferAttribute(objectId, 1));
  // 'prop', in `SURFACE_KINDS`.
  g.setAttribute('surface', new THREE.BufferAttribute(new Float32Array(objectId.length).fill(6), 1));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return BufferGeometryUtils.mergeGeometries([trunks, g])!;
}

/** Chunks of trees nearer than this (m, to their edge) draw the good tree. */
const NEAR_TREES = 25;
const _centre = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _place = new Array<number>(16);
const _rot = new THREE.Matrix4();
const _scale = new THREE.Matrix4();

/** A tree's placement: on the ground at its chart position, turned and scaled. */
export function treeMatrix(t: TreePlacement, out: THREE.Matrix4): THREE.Matrix4 {
  out.fromArray(placementMatrix(t.x, t.z, TREE_SINK, _place));
  _rot.makeRotationY(t.rotation);
  _scale.makeScale(t.scale, t.scale, t.scale);
  return out.multiply(_rot).multiply(_scale);
}

/** A lamp's placement: on the footway, its arm (local +x) reaching along (dx, dz). */
export function lampMatrix(l: LampPlacement, out: THREE.Matrix4): THREE.Matrix4 {
  out.fromArray(placementMatrix(l.x, l.z, 0.05, _place));
  _rot.makeRotationY(Math.atan2(-l.dz, l.dx));
  return out.multiply(_rot);
}

// ---------------------------------------------------------------------------------------------
// Views

/** Leaves by `TreePlacement.tint`: greens from sage to deep, 0…1; blossom, 1…2. */
const CROWN_GREENS = [0x6f9a4c, 0x7fa653, 0x5d8a47, 0x8caf5c, 0x5f9058, 0x74a064];
const CROWN_BLOSSOM = [0xffc0cc, 0xffccd4, 0xffb0c2, 0xffa8ba];

function crownColour(tint: number): number {
  const list = tint < 1 ? CROWN_GREENS : CROWN_BLOSSOM;
  return list[Math.floor((tint % 1) * list.length) % list.length];
}

export class FurnitureView {
  readonly group = new THREE.Group();
  /** Lamp head materials, one per chunk, so each chunk can light on its own. */
  private readonly heads: { material: THREE.Material; up: THREE.Vector3 }[] = [];
  /** The lamp posts and the trees one by one, for the shadow map round the hero (render/shade.ts): the meshes here are drawn by the chunk. */
  readonly standing: Standing[] = [];
  /** The trees somebody is driving through, or is seen past. */
  readonly close: CityGrove;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly sun = new THREE.Vector3();

  constructor(data: FurnitureData, grid: ChunkGrid = DEFAULT_CHUNK_GRID) {
    this.group.name = 'street-furniture';
    const { pole, head, plain } = lampGeometries(LAMP_HEIGHT, LAMP_REACH);
    const tree = treeGeometry(1);
    const farTree = treeGeometry(0);
    this.geometries.push(pole, head, plain, tree, farTree);
    const poleMaterial = createLitMaterial({ name: 'lamp-pole', color: 0x2f4a4c, flatShading: true });
    const treeMaterial = createLitMaterial({ name: 'tree', vertexColors: true });
    treeMaterial.onBeforeCompile = treeCompile(groundTexture());
    const closeMaterial = createLitMaterial({ name: 'tree-close', vertexColors: true });
    closeMaterial.defines = { ...closeMaterial.defines, TREE_CLOSE: '' };
    closeMaterial.onBeforeCompile = treeCompile(groundTexture());
    this.materials.push(poleMaterial, treeMaterial, closeMaterial);
    this.standing.push(
      { ...stands(data.lamps, lampMatrix, 0.5, LAMP_HEIGHT), name: 'lamps', geometry: [pole, plain], material: poleMaterial },
      { ...stands(data.trees, treeMatrix, 0, TREE_CROWN_Y + TREE_CROWN_R), name: 'trees', geometry: [tree, farTree], material: treeMaterial },
    );

    const bands = chunksPerSide(grid);
    const lampsBy = new Map<number, LampPlacement[]>();
    for (const l of data.lamps) push(lampsBy, key(grid, bands, l.x, l.z), l);
    const treesBy = new Map<number, { t: TreePlacement; i: number }[]>();
    // Trees in the roads' own smaller chunks: a chunk swaps to the plain tree as a whole.
    const treeBands = chunksPerSide(DEFAULT_CHUNK_GRID);
    data.trees.forEach((t, i) => push(treesBy, key(DEFAULT_CHUNK_GRID, treeBands, t.x, t.z), { t, i }));

    const m = new THREE.Matrix4();
    for (const [chunk, list] of [...lampsBy].sort((a, b) => a[0] - b[0])) {
      const poles = new THREE.InstancedMesh(pole, poleMaterial, list.length);
      const headMaterial = createLitMaterial({ name: 'lamp-head', color: 0xe8e2d0, emissive: 0xffc878, emissiveIntensity: 0, flatShading: true });
      const heads = new THREE.InstancedMesh(head, headMaterial, list.length);
      list.forEach((l, i) => {
        lampMatrix(l, m);
        poles.setMatrixAt(i, m);
        heads.setMatrixAt(i, m);
      });
      for (const mesh of [poles, heads]) {
        mesh.name = `${mesh === poles ? 'lamp-poles' : 'lamp-heads'}:${chunk}`;
        mesh.computeBoundingSphere();
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
      }
      const c = list[Math.floor(list.length / 2)];
      const up = chartToLocal(c.x, 0, c.z, new THREE.Vector3()).normalize();
      this.heads.push({ material: headMaterial, up });
      this.materials.push(headMaterial);
    }
    const color = new THREE.Color();
    const places: Place[] = [];
    for (const [chunk, list] of [...treesBy].sort((a, b) => a[0] - b[0])) {
      const mesh = new THREE.InstancedMesh(tree, treeMaterial, list.length);
      // Which tree the next frame draws, by how far off this chunk is now (in scene units: the game is scaled).
      mesh.onBeforeRender = (_r, _s, camera) => {
        const s = mesh.boundingSphere;
        // The shadows are drawn from the sun, which is always far off.
        if (!s || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
        const e = mesh.matrixWorld.elements;
        const scale = Math.hypot(e[0], e[1], e[2]);
        const d = _centre.copy(s.center).applyMatrix4(mesh.matrixWorld).distanceTo(_eye.setFromMatrixPosition(camera.matrixWorld)) / scale - s.radius;
        mesh.geometry = d < NEAR_TREES ? tree : farTree;
      };
      list.forEach(({ t, i: tree }, i) => {
        places[tree] = { mesh, index: i };
        mesh.setMatrixAt(i, treeMatrix(t, m));
        color.setHex(crownColour(t.tint));
        // More blue than there is says that the tree is lit (`treeCompile`).
        if (t.lit) color.b += 2;
        mesh.setColorAt(i, color);
      });
      mesh.name = `trees:${chunk}`;
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
    this.close = new CityGrove(tree, closeMaterial, places);
    this.group.add(this.close.mesh);
  }

  /**
   * Light the lamps where it is night: `towardSun` is the direction to the sun in planet-local
   * coordinates. A chunk's lamps come on as its sun sinks below the horizon, fully within about 10°.
   * `force` lights every lamp (true) or none (false) whatever the sun says.
   */
  updateLighting(towardSun: THREE.Vector3 | null, force?: boolean, intensity = 2.2): void {
    const sun = towardSun ? this.sun.copy(towardSun).normalize() : null;
    for (const h of this.heads) {
      let lit = force === undefined ? 0 : force ? 1 : 0;
      if (force === undefined && sun) lit = THREE.MathUtils.clamp((0.05 - h.up.dot(sun)) / 0.2, 0, 1);
      const m = h.material as THREE.Material & { emissiveIntensity?: number };
      if (m.emissiveIntensity !== undefined) m.emissiveIntensity = lit * intensity;
    }
  }

  dispose(): void {
    this.close.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

/** Where each of a list stands, and the ball round it: `tall` high at scale 1, its middle `out` along its own x. */
function stands<T extends LampPlacement | TreePlacement>(list: readonly T[], place: (t: T, out: THREE.Matrix4) => THREE.Matrix4, out: number, tall: number): Pick<Standing, 'matrices' | 'balls'> {
  const matrices = new Float32Array(list.length * 16), balls = new Float32Array(list.length * 4);
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  list.forEach((t, i) => {
    place(t, m).toArray(matrices, i * 16);
    v.set(out, tall / 2, 0).applyMatrix4(m).toArray(balls, i * 4);
    balls[i * 4 + 3] = (tall / 2 + 1) * ('scale' in t ? t.scale : 1);
  });
  return { matrices, balls };
}

function key(grid: ChunkGrid, bands: number, x: number, z: number): number {
  const { ix, iz } = chunkOf(grid, x, z);
  return ix * bands + iz;
}

function push<K, V>(map: Map<K, V[]>, k: K, v: V): void {
  const list = map.get(k);
  if (list) list.push(v);
  else map.set(k, [v]);
}


