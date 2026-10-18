/**
 * Street furniture (DESIGN §9.6): street lamps along every road and trees on the boulevard's median
 * and in the park.
 *
 * Placement is pure data in chart metres (`placeFurniture`), made from the flat road pieces, so it
 * can be computed in a Worker. The views are instanced meshes per chunk (the road chunks' grid), each
 * placed rigidly on the ground with `placementMatrix`: a lamp or a tree stands along the local up
 * wherever it is, it is not bent.
 *
 * Trees are swing anchors (DESIGN §5): `treeAnchors` gives one `AnchorFeature` per tree in its
 * crown, and `treeColliders` the crowns and trunks as a collider for `StaticWorldQuery`.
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
import { chartToLocal, frameAt, newFrame, placementMatrix } from '../chart';
import type { CityPlan } from '../layout/index';
import { ROAD_CLASSES, halfCarriageway, CURB_WIDTH } from '../layout/params';
import { contains, pointSegment2, type Polygon } from '../layout/polygon';
import { DEFAULT_CHUNK_GRID, chunkOf, chunksPerSide, type ChunkGrid } from './chunks';
import type { MedianStrip, ParkGeometry } from './extras';
import { segmentOf } from './flat';

export interface LampPlacement {
  x: number;
  z: number;
  /** Which way the arm reaches, as a chart direction (x east, z south), unit length. */
  dx: number;
  dz: number;
}

export interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  /** Rotation about the local up, radians. */
  rotation: number;
  /** 0–1: which green the crown is. */
  tint: number;
}

export interface FurnitureData {
  lamps: LampPlacement[];
  trees: TreePlacement[];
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
/** How far a tree's base is sunk into the ground, so it never floats on a lawn's slope. */
const TREE_SINK = 0.05;
/** Trees' object ids start here, clear of the lots' (building) ids. */
export const TREE_ID_BASE = 1_000_000;

export function placeFurniture(city: CityPlan, parks: readonly ParkGeometry[], medians: readonly MedianStrip[]): FurnitureData {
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
    const count = Math.max(1, Math.round(usable / spacing) + 1);
    const both = record.kind !== 'street';
    let at = 0;
    for (let k = 0; k < count; k++) {
      const s = count === 1 ? len / 2 : LAMP_END_CLEAR + (usable * k) / (count - 1);
      // The frame at s (frames are a few metres apart; the Edge Road bends between junctions).
      const d = first.distance + s;
      while (at + 1 < frames.length - 1 && frames[at + 1].distance <= d) at++;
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

  const trees: TreePlacement[] = [];
  const tree = (x: number, z: number, scale: number): void => {
    trees.push({ x, z, scale, rotation: rng.next() * Math.PI * 2, tint: rng.next() });
  };
  for (const m of medians) {
    const len = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
    const count = Math.max(1, Math.floor((len - 6) / 10) + 1);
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
      for (let gx = minX + cell / 2; gx < maxX; gx += cell) {
        for (let gz = minZ + cell / 2; gz < maxZ; gz += cell) {
          if (rng.next() < 0.25) continue;
          const x = gx + (rng.next() - 0.5) * cell * 0.8;
          const z = gz + (rng.next() - 0.5) * cell * 0.8;
          if (!contains(lawn, x, z) || edgeDistance(lawn, x, z) < 4) continue;
          tree(x, z, 0.85 + rng.next() * 0.4);
        }
      }
    }
  }
  return { lamps, trees };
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

/**
 * Every tree's crown and trunk as one collider in the `StaticWorldQuery` format: planet-local
 * metres, `objectId` per vertex, `surface` = 'tree' (index 5 of `SURFACE_KINDS`).
 */
export function treeColliders(trees: readonly TreePlacement[]): THREE.BufferGeometry {
  const crown = new THREE.IcosahedronGeometry(TREE_CROWN_R, 0);
  crown.translate(0, TREE_CROWN_Y, 0);
  const trunk = new THREE.CylinderGeometry(TREE_TRUNK_R, TREE_TRUNK_R * 1.2, TREE_CROWN_Y, 6, 1);
  trunk.translate(0, TREE_CROWN_Y / 2 - 0.3, 0);
  const one = BufferGeometryUtils.mergeGeometries([crown.toNonIndexed(), trunk.toNonIndexed()])!;
  one.deleteAttribute('uv');
  one.deleteAttribute('normal');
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

/** Low-poly lamp: a pole and an arm (one geometry) and the head (another, which glows). */
export function lampGeometries(): { pole: THREE.BufferGeometry; head: THREE.BufferGeometry } {
  const pole = new THREE.CylinderGeometry(0.07, 0.11, LAMP_HEIGHT, 6, 1);
  pole.translate(0, LAMP_HEIGHT / 2 - 0.1, 0);
  const arm = new THREE.BoxGeometry(LAMP_REACH, 0.09, 0.09);
  arm.translate(LAMP_REACH / 2, LAMP_HEIGHT - 0.25, 0);
  const merged = BufferGeometryUtils.mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed()])!;
  merged.deleteAttribute('uv');
  const head = new THREE.BoxGeometry(0.7, 0.16, 0.34);
  head.translate(LAMP_REACH - 0.1, LAMP_HEIGHT - 0.36, 0);
  head.deleteAttribute('uv');
  return { pole: merged, head };
}

/** Low-poly tree: a six-sided trunk and an icosahedron crown, coloured by vertex. */
export function treeGeometry(): THREE.BufferGeometry {
  const crown = new THREE.IcosahedronGeometry(TREE_CROWN_R, 0).toNonIndexed();
  crown.translate(0, TREE_CROWN_Y, 0);
  const trunk = new THREE.CylinderGeometry(TREE_TRUNK_R, TREE_TRUNK_R * 1.2, TREE_CROWN_Y, 6, 1).toNonIndexed();
  trunk.translate(0, TREE_CROWN_Y / 2 - 0.3, 0);
  const paint = (g: THREE.BufferGeometry, hex: number) => {
    const c = new THREE.Color(hex);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
  };
  paint(crown, 0xffffff);
  paint(trunk, 0x6b4a33);
  const merged = BufferGeometryUtils.mergeGeometries([crown, trunk])!;
  // Faceted, as everything on the planet is.
  merged.computeVertexNormals();
  return merged;
}

const CROWN_GREENS = [0x5f8f45, 0x6f9c4a, 0x4f7f3f, 0x7aa356, 0x5a8a50];

export class FurnitureView {
  readonly group = new THREE.Group();
  /** Lamp head materials, one per chunk, so each chunk can light on its own. */
  private readonly heads: { material: THREE.Material; up: THREE.Vector3 }[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly sun = new THREE.Vector3();

  constructor(data: FurnitureData, grid: ChunkGrid = DEFAULT_CHUNK_GRID) {
    this.group.name = 'street-furniture';
    const { pole, head } = lampGeometries();
    const tree = treeGeometry();
    this.geometries.push(pole, head, tree);
    const poleMaterial = createLitMaterial({ name: 'lamp-pole', color: 0x4a4f57, flatShading: true });
    const treeMaterial = createLitMaterial({ name: 'tree', vertexColors: true, flatShading: true });
    this.materials.push(poleMaterial, treeMaterial);

    const bands = chunksPerSide(grid);
    const lampsBy = new Map<number, LampPlacement[]>();
    for (const l of data.lamps) push(lampsBy, key(grid, bands, l.x, l.z), l);
    const treesBy = new Map<number, { t: TreePlacement; i: number }[]>();
    data.trees.forEach((t, i) => push(treesBy, key(grid, bands, t.x, t.z), { t, i }));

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
    for (const [chunk, list] of [...treesBy].sort((a, b) => a[0] - b[0])) {
      const mesh = new THREE.InstancedMesh(tree, treeMaterial, list.length);
      list.forEach(({ t }, i) => {
        mesh.setMatrixAt(i, treeMatrix(t, m));
        mesh.setColorAt(i, color.setHex(CROWN_GREENS[Math.floor(t.tint * CROWN_GREENS.length) % CROWN_GREENS.length]));
      });
      mesh.name = `trees:${chunk}`;
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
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
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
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


