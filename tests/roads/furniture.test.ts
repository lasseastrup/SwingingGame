import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { newRayHit, newSphereContact, vec3, type AnchorFeature } from '../../src/contracts/world';
import { Rng } from '../../src/core/rng';
import { GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../src/world/chart';
import { yardLamps } from '../../src/world/dressing/yards';
import { generateCityPlan } from '../../src/world/layout/index';
import { PavingIndex } from '../../src/world/layout/clearance';
import { contains, pointSegment2, type Polygon } from '../../src/world/layout/polygon';
import { Crowns, LEAF_SORTS } from '../../src/world/crowns';
import { LeafyWorld } from '../../src/world/physics/leafyWorld';
import { StaticWorldQuery, SURFACE_KINDS, sphereGround } from '../../src/world/physics/staticWorld';
import { buildCityRoads, cityCrowns, crownColliders, treeAnchors, trunkColliders, TREE_ID_BASE } from '../../src/world/roads/index';
import { TREE_CROWN_R, TREE_CROWN_Y, TREE_TRUNK_TOP, treeMatrix } from '../../src/world/roads/furniture';
import { crownGeometry } from '../../src/world/roads/tree';
import { GroundLight } from '../../src/world/roads/light';
import { cityYards, wallSpans } from '../../src/world/roads/yards';

vi.setConfig({ testTimeout: 120_000 });

const city = generateCityPlan(1);
const roads = buildCityRoads(city);
const { trees } = roads.furniture;
/** The streets' own lamps. Those round the pieces in the squares come after them (tests/buildings/squares.test.ts). */
const lamps = roads.furniture.lamps.slice(0, -yardLamps(roads.furniture.squares).length);
const concrete = new PavingIndex(city.flat.pieces, ['concrete']);
const asphalt = new PavingIndex(city.flat.pieces, ['asphalt']);

function edgeDistance(p: Polygon, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    best = Math.min(best, pointSegment2(x, z, a[0], a[1], b[0], b[1]));
  }
  return Math.sqrt(best);
}

describe('street lamps', () => {
  it('line every road', () => {
    // Both sides of the avenues and the Ring every 26–30 m, alternate sides of the streets.
    expect(lamps.length).toBeGreaterThan(450);
  });

  it('stand on the footway with their arms reaching over the road', () => {
    const off: string[] = [];
    for (const l of lamps) {
      expect(Math.hypot(l.dx, l.dz)).toBeCloseTo(1, 9);
      const onFootway = concrete.pointClearance(l.x, l.z, 1) === 0;
      const clearOfRoad = asphalt.pointClearance(l.x, l.z, 0.5) >= 0.5;
      // The head hangs 1.6 m out; the carriageway starts 0.85 m from the pole.
      const overRoad = asphalt.pointClearance(l.x + l.dx * 1.5, l.z + l.dz * 1.5, 1) === 0;
      if (!(onFootway && clearOfRoad && overRoad) && off.length < 5) off.push(`${l.x.toFixed(1)},${l.z.toFixed(1)}`);
    }
    expect(off, `lamps off their footways at ${off.join(' ')}`).toEqual([]);
  });

  it('keep off the lots', () => {
    let inside = 0;
    for (const lot of city.layout.lots) {
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of lot.outline) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      for (const l of lamps) {
        if (l.x < minX || l.x > maxX || l.z < minZ || l.z > maxZ) continue;
        if (contains(lot.outline, l.x, l.z)) inside++;
      }
    }
    expect(inside).toBe(0);
  });
});

describe('trees', () => {
  it('grow only on the lawns, the planted median and where a yard has room between its walls', () => {
    expect(trees.length).toBeGreaterThan(150);
    let median = 0;
    let park = 0;
    let yard = 0;
    const yards = cityYards(city);
    const walls = new GroundLight(wallSpans(city.layout));
    const stray: string[] = [];
    for (const t of trees) {
      const onMedian = roads.medians.some((m) => {
        const len = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
        const along = (t.x - m.a[0]) * m.dir[0] + (t.z - m.a[1]) * m.dir[1];
        const across = -(t.x - m.a[0]) * m.dir[1] + (t.z - m.a[1]) * m.dir[0];
        return along >= 0 && along <= len && Math.abs(across) < 1e-6;
      });
      const inPark = roads.parks.some((p) => p.lawns.some((lawn) => contains(lawn, t.x, t.z) && edgeDistance(lawn, t.x, t.z) >= 4 - 1e-9));
      if (onMedian) median++;
      else if (inPark) park++;
      else if (yards.some((y) => contains(y.polygon, t.x, t.z)) && walls.room(t.x, t.z) >= TREE_CROWN_R * t.scale) yard++;
      else if (stray.length < 5) stray.push(`${t.x.toFixed(1)},${t.z.toFixed(1)}`);
      // Never on a footway, and in the park never on a road. (The road generator paves the
      // boulevard's median as road; the planter stands on it.)
      expect(concrete.pointClearance(t.x, t.z, 0.4)).toBeGreaterThanOrEqual(0.4);
      if (!onMedian) expect(asphalt.pointClearance(t.x, t.z, 1)).toBeGreaterThanOrEqual(1);
    }
    expect(stray, `trees off the lawns at ${stray.join(' ')}`).toEqual([]);
    expect(median).toBeGreaterThan(25);
    expect(park).toBeGreaterThan(80);
    expect(yard).toBeGreaterThan(100);
    expect(yard).toBeLessThan(500);
  });

  it('have crowns one cannot see through', () => {
    for (const detail of [0, 1]) {
      const crown = new THREE.Mesh(crownGeometry(detail), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const ray = new THREE.Raycaster();
      const middle = new THREE.Vector3(0, 6.2, 0);
      let through = 0;
      // From all round, at points well inside the outline: the first leaf a sightline meets must be one that faces it.
      for (let i = 0; i < 1500; i++) {
        const y = 1 - (2 * (i + 0.5)) / 1500, r = Math.sqrt(1 - y * y), t = i * 2.399963;
        const from = new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r);
        const side = new THREE.Vector3(Math.sin(i * 7.1), Math.sin(i * 3.3), Math.sin(i * 5.7)).multiplyScalar(1.1);
        ray.set(from.clone().multiplyScalar(20).add(middle).add(side), from.clone().negate());
        const hit = ray.intersectObject(crown)[0];
        if (!hit || hit.face!.normal.dot(ray.ray.direction) > 0) through++;
      }
      expect(through, `detail ${detail}`).toBe(0);
    }
  });

  it('have lamps in them here and there where people sit, and none along the roads', () => {
    const strung = trees.filter((t) => t.lit), yard = trees.filter((t) => t.lit !== undefined);
    expect(strung.length).toBeGreaterThan(yard.length * 0.15);
    expect(strung.length).toBeLessThan(yard.length * 0.6);
    for (const t of trees) if (t.lit === undefined) expect(t.scale, 'a tree of the roads or the park').toBeGreaterThan(0.7);
  });

  it('give one anchor each, in the upper crown, with its own id', () => {
    const anchors = treeAnchors(trees);
    expect(anchors.length).toBe(trees.length);
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const up = newFrame().up;
    anchors.forEach((a, i) => {
      const t = trees[i];
      expect(a.kind).toBe('tree');
      expect(a.objectId).toBe(TREE_ID_BASE + i);
      // Exactly where the drawn tree's crown is: up the tree's own axis.
      v.set(0, TREE_CROWN_Y + TREE_CROWN_R * 0.4, 0).applyMatrix4(treeMatrix(t, m));
      expect(Math.hypot(a.position.x - v.x, a.position.y - v.y, a.position.z - v.z)).toBeLessThan(1e-6);
      const frame = frameAt(t.x, t.z, newFrame());
      Object.assign(up, frame.up);
      expect(Math.hypot(a.normal.x - up.x, a.normal.y - up.y, a.normal.z - up.z)).toBeLessThan(1e-9);
      const r = Math.hypot(a.position.x, a.position.y, a.position.z);
      expect(r - GROUND_RADIUS).toBeGreaterThan(4);
      expect(r - GROUND_RADIUS).toBeLessThan(11);
    });
  });

  const anchors = treeAnchors(trees);
  const ground = { ground: sphereGround(GROUND_RADIUS), groundSphereRadius: GROUND_RADIUS };
  const solid = new StaticWorldQuery({ colliders: [trunkColliders(trees)], anchors, ...ground });
  const leafy = new LeafyWorld(solid, crownColliders(trees));
  const hit = newRayHit();
  const contacts = Array.from({ length: 8 }, newSphereContact);
  /** From 30 m over tree `i`, straight down. */
  const above = (i: number) => {
    const from = chartToLocal(trees[i].x, 30, trees[i].z, vec3());
    const r = Math.hypot(from.x, from.y, from.z);
    return { from, down: vec3(-from.x / r, -from.y / r, -from.z / r), r };
  };

  it('carry their anchors’ ids and the surface "tree" in both colliders', () => {
    expect(SURFACE_KINDS[5]).toBe('tree');
    for (const colliders of [trunkColliders(trees), crownColliders(trees)]) {
      const surface = colliders.getAttribute('surface');
      const ids = colliders.getAttribute('objectId');
      const seen = new Set<number>();
      for (let k = 0; k < surface.count; k++) {
        expect(surface.getX(k)).toBe(5);
        seen.add(ids.getX(k));
      }
      expect(seen.size).toBe(trees.length);
      expect(Math.min(...seen)).toBe(TREE_ID_BASE);
      expect(Math.max(...seen)).toBe(TREE_ID_BASE + trees.length - 1);
    }
  });

  it('are in the way with their trunks alone: down through a crown one comes to the top of the wood', () => {
    let checked = 0;
    for (let i = 0; i < trees.length; i += 13) {
      const { from, down, r } = above(i);
      expect(solid.raycast(from, down, 40, hit)).toBe(true);
      expect(hit.surface).toBe('tree');
      expect(hit.objectId).toBe(TREE_ID_BASE + i);
      expect(r - hit.distance - GROUND_RADIUS).toBeCloseTo(TREE_TRUNK_TOP * trees[i].scale, 0);
      // A car in the middle of the crown touches nothing at all.
      const m = chartToLocal(trees[i].x, (TREE_CROWN_Y + 0.6) * trees[i].scale, trees[i].z, vec3());
      expect(solid.collideSphere(m, 0.45, contacts)).toBe(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('are there with crown and all for whoever looks, or puts something down', () => {
    const near: AnchorFeature[] = Array.from({ length: 8 }, () => ({ position: vec3(), normal: vec3(), kind: 'other', objectId: -1 }));
    let checked = 0;
    for (let i = 0; i < trees.length; i += 13) {
      const { from, down, r } = above(i);
      expect(leafy.raycast(from, down, 40, hit)).toBe(true);
      expect(hit.surface).toBe('tree');
      expect(hit.objectId).toBe(TREE_ID_BASE + i);
      // The crown's own top, or that of a taller neighbour's shoulder would have another id.
      expect(r - hit.distance - GROUND_RADIUS).toBeGreaterThan((TREE_CROWN_Y + TREE_CROWN_R * 0.7) * trees[i].scale);
      // Something resting on the crown touches the tree, deepest first, and the tree's anchor is found nearby.
      const on = vec3(hit.point.x - down.x * 0.3, hit.point.y - down.y * 0.3, hit.point.z - down.z * 0.3);
      const n = leafy.collideSphere(on, 0.5, contacts);
      expect(n).toBeGreaterThan(0);
      expect(contacts[0].surface).toBe('tree');
      expect(contacts[0].objectId).toBe(TREE_ID_BASE + i);
      for (let k = 1; k < n; k++) expect(contacts[k].depth).toBeLessThanOrEqual(contacts[k - 1].depth);
      expect(solid.collideSphere(on, 0.5, contacts)).toBe(0);
      const found = leafy.anchorFeaturesNear(on, 4, near);
      expect(near.slice(0, found).some((a) => a.objectId === TREE_ID_BASE + i)).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('answer like one world that has everything in it, to the last bit', () => {
    const whole = new StaticWorldQuery({ colliders: [trunkColliders(trees), crownColliders(trees)], anchors, ...ground });
    const rng = new Rng(7);
    const a = newRayHit(), b = newRayHit();
    const ca = Array.from({ length: 8 }, newSphereContact), cb = Array.from({ length: 8 }, newSphereContact);
    let hits = 0, touched = 0;
    for (let k = 0; k < 1500; k++) {
      const t = trees[rng.int(0, trees.length - 1)];
      const p = chartToLocal(t.x + rng.range(-9, 9), rng.range(0.5, 14), t.z + rng.range(-9, 9), vec3());
      const d = new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize();
      const got = leafy.raycast(p, d, 40, a);
      expect(whole.raycast(p, d, 40, b)).toBe(got);
      if (got) {
        hits++;
        expect(a).toEqual(b);
      }
      const n = leafy.collideSphere(p, 0.8, ca);
      expect(whole.collideSphere(p, 0.8, cb)).toBe(n);
      if (n) touched++;
      for (let i = 0; i < n; i++) expect(ca[i].depth).toBe(cb[i].depth);
    }
    expect(hits).toBeGreaterThan(300);
    expect(touched).toBeGreaterThan(50);
  });

  it('have crowns of leaves in the same place, of the same size and in the tree’s own colour', () => {
    const crowns = new Crowns(cityCrowns(trees));
    expect(crowns.count).toBe(trees.length);
    expect(crowns.inCity).toBe(trees.length);
    const found = new Int32Array(16);
    const drawn = new THREE.Box3().setFromBufferAttribute(crownGeometry(2).getAttribute('position') as THREE.BufferAttribute);
    for (let i = 0; i < trees.length; i += 7) {
      const t = trees[i];
      const mid = crowns.middle(i, vec3());
      expect(crowns.depth(i, mid, 0)).toBeCloseTo(1, 5);
      expect(crowns.fromTrunk(i, mid)).toBeLessThan(0.05);
      // Its lowest and its highest leaf, as drawn, are at its edge.
      const top = chartToLocal(t.x, drawn.max.y * t.scale, t.z, vec3());
      const rim = chartToLocal(t.x + drawn.max.x * t.scale, 6.5 * t.scale, t.z, vec3());
      expect(Math.abs(crowns.depth(i, top, 0))).toBeLessThan(0.15);
      expect(Math.abs(crowns.depth(i, rim, 0))).toBeLessThan(0.15);
      // Above and beside it one is out of it, a car's width further out than its leaves reach.
      const over = chartToLocal(t.x, (drawn.max.y + 0.8) * t.scale + 0.45, t.z, vec3());
      expect(crowns.depth(i, over, 0.45)).toBeLessThan(0);
      const n = crowns.near(mid, 0.45, found);
      expect(Array.from(found.slice(0, n))).toContain(i);
      expect(crowns.near(chartToLocal(t.x, 60, t.z, vec3()), 0.45, found)).toBe(0);
      expect(LEAF_SORTS).toContain(crowns.sort(i));
      expect(crowns.sort(i)).toBe(t.tint < 1 ? 'leaves' : 'petals');
      const [r, g, b] = crowns.ink(i);
      // Green leaves are green; blossom is anything else, and brighter.
      if (t.tint < 1) expect(g).toBeGreaterThan(Math.max(r, b));
      else expect(r + g + b).toBeGreaterThan(1);
    }
  });
});
