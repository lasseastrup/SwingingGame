/**
 * What the countryside adds to the world query (DESIGN §5, §15.6): the terrain outside the city as
 * a collider, and the trees as anchor features. Both are in planet-local metres.
 */
import * as THREE from 'three';
import type { AnchorFeature, LeafSort } from '../../contracts/world';
import { OBJECT_IDS } from '../../contracts/world';
import { LEAF_SORTS, newCrownList, type CrownList } from '../crowns';
import { beyondOutlineAt, type CityOutline } from '../site';
import { SURFACE_KINDS } from '../physics/staticWorld';
import type { PropKind, PropSet, SurfaceMesh } from '../../vendor/tinyplanet/planet/props';
import type { PlanetScale } from './config';

/** Object ids of the countryside's trees start here, clear of the city's trees and furniture. */
export const TREE_OBJECT_ID_BASE = OBJECT_IDS.COUNTRYSIDE;

/**
 * Where on a tree model (height above its base, in model units: the models are about one unit
 * tall) a line attaches: the upper crown, where a swing would grab. Per kind and variant.
 */
const CROWN: Partial<Record<PropKind, readonly number[]>> = {
  conifer: [0.78, 0.82],
  broadleaf: [0.8, 0.88, 0.55],
  jungle: [0.8, 0.85],
  palm: [0.88, 0.95],
};

/**
 * The terrain mesh outside the city, as a collider in the StaticWorldQuery format: positions in
 * metres, an index, objectId −1 and surface 'terrain'. Inside the outline is the analytic city
 * ground, and triangles wholly under the sea are left out (the hero runs on the water's surface).
 * Full resolution, so the collider is exactly the drawn ground.
 */
export function terrainCollider(mesh: SurfaceMesh, scale: PlanetScale, outline: CityOutline): THREE.BufferGeometry {
  const P = mesh.positions;
  const V = P.length / 3;
  const I = mesh.indices ?? Uint32Array.from({ length: V }, (_, i) => i);
  const M = scale.metresPerUnit;
  // A triangle with a vertex just below the sea surface still shapes the shore: keep a margin.
  const seaCut = scale.seaRadius - 0.5 / M;
  const outside = new Uint8Array(V);
  const dry = new Uint8Array(V);
  for (let v = 0; v < V; v++) {
    const r = Math.hypot(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    // A vertex on the outline itself still bounds the ramp's first triangles: keep a hair's margin.
    outside[v] = beyondOutlineAt(outline, P[v * 3] / r, P[v * 3 + 1] / r, P[v * 3 + 2] / r) > -0.01 ? 1 : 0;
    dry[v] = r >= seaCut ? 1 : 0;
  }
  const remap = new Int32Array(V).fill(-1);
  const index: number[] = [];
  let used = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (!(outside[a] | outside[b] | outside[c])) continue;
    if (!(dry[a] | dry[b] | dry[c])) continue;
    for (const v of [a, b, c]) {
      if (remap[v] < 0) remap[v] = used++;
      index.push(remap[v]);
    }
  }
  const pos = new Float32Array(used * 3);
  for (let v = 0; v < V; v++) {
    const k = remap[v];
    if (k < 0) continue;
    pos[k * 3] = P[v * 3] * M;
    pos[k * 3 + 1] = P[v * 3 + 1] * M;
    pos[k * 3 + 2] = P[v * 3 + 2] * M;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('objectId', new THREE.BufferAttribute(new Float32Array(used).fill(-1), 1));
  g.setAttribute('surface', new THREE.BufferAttribute(new Float32Array(used).fill(SURFACE_KINDS.indexOf('terrain')), 1));
  g.setIndex(used > 65535 ? new THREE.BufferAttribute(Uint32Array.from(index), 1) : new THREE.BufferAttribute(Uint16Array.from(index), 1));
  g.computeBoundingSphere();
  return g;
}

/** Anchor features at the crowns of the countryside's trees (kind 'tree', normal along the trunk). */
export function treeAnchors(sets: readonly PropSet[], scale: PlanetScale): AnchorFeature[] {
  const M = scale.metresPerUnit;
  const out: AnchorFeature[] = [];
  let id = TREE_OBJECT_ID_BASE;
  for (const set of sets) {
    const crown = CROWN[set.kind];
    if (!crown) continue;
    for (let i = 0; i < set.count; i++) {
      const h = set.scales[i] * crown[Math.min(crown.length - 1, set.variants[i])];
      const ux = set.ups[i * 3], uy = set.ups[i * 3 + 1], uz = set.ups[i * 3 + 2];
      out.push({
        position: {
          x: (set.positions[i * 3] + ux * h) * M,
          y: (set.positions[i * 3 + 1] + uy * h) * M,
          z: (set.positions[i * 3 + 2] + uz * h) * M,
        },
        normal: { x: ux, y: uy, z: uz },
        kind: 'tree',
        objectId: id++,
      });
    }
  }
  return out;
}

/**
 * What of each model is leaves, by variant, in model units (vendor render/propGeometry.ts): how high its middle is,
 * half its width, half its height; and how far a palm leans over, along its own x (a third of that along its z).
 * (A conifer is a cone, and its egg sits low in it: it is by their lowest branches that one drives past them.)
 */
const LEAVES: Partial<Record<PropKind, { sort: LeafSort; trunk: number; crowns: readonly (readonly [up: number, wide: number, tall: number, lean?: number])[] }>> = {
  conifer: { sort: 'needles', trunk: 0.07, crowns: [[0.42, 0.39, 0.6], [0.63, 0.27, 0.48]] },
  broadleaf: { sort: 'leaves', trunk: 0.075, crowns: [[0.7, 0.42, 0.35], [0.78, 0.24, 0.37], [0.49, 0.42, 0.25]] },
  jungle: { sort: 'leaves', trunk: 0.066, crowns: [[0.8, 0.45, 0.2], [0.9, 0.42, 0.18]] },
  palm: { sort: 'fronds', trunk: 0.06, crowns: [[0.88, 0.46, 0.15, 0.22], [0.98, 0.46, 0.15, -0.16]] },
  bush: { sort: 'leaves', trunk: 0, crowns: [[0.19, 0.36, 0.24], [0.19, 0.36, 0.24]] },
};

/** Whether there is a crown to drive through on props of this kind. */
export function hasLeaves(kind: PropKind): boolean {
  return kind in LEAVES;
}

/** The crowns of the countryside's trees, and its bushes, as leaves (../crowns.ts): set by set, in the sets' own order. */
export function countrysideCrowns(sets: readonly PropSet[], scale: PlanetScale): CrownList {
  const M = scale.metresPerUnit;
  const list = newCrownList(sets.reduce((n, s) => n + (LEAVES[s.kind] ? s.count : 0), 0));
  let k = 0;
  for (const set of sets) {
    const of = LEAVES[set.kind];
    if (!of) continue;
    const sort = LEAF_SORTS.indexOf(of.sort);
    for (let i = 0; i < set.count; i++, k++) {
      const [up, wide, tall, lean = 0] = of.crowns[Math.min(of.crowns.length - 1, set.variants[i])];
      const s = set.scales[i];
      const ux = set.ups[i * 3], uy = set.ups[i * 3 + 1], uz = set.ups[i * 3 + 2];
      const fx = set.forwards[i * 3], fy = set.forwards[i * 3 + 1], fz = set.forwards[i * 3 + 2];
      // The model's x is square to its up and its forward: up × forward.
      const rx = uy * fz - uz * fy, ry = uz * fx - ux * fz, rz = ux * fy - uy * fx;
      const h = s * up, l = s * lean, f = l * 0.3;
      list.middles.set(
        [(set.positions[i * 3] + ux * h + rx * l + fx * f) * M, (set.positions[i * 3 + 1] + uy * h + ry * l + fy * f) * M, (set.positions[i * 3 + 2] + uz * h + rz * l + fz * f) * M],
        k * 3,
      );
      list.sizes.set([s * wide * M, s * tall * M], k * 2);
      list.trunks[k] = s * of.trunk * M;
      list.inks.set(set.colors.subarray(i * 3, i * 3 + 3), k * 3);
      list.sorts[k] = sort;
    }
  }
  return list;
}
