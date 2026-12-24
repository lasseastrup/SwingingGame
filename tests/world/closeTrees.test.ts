/**
 * The trees one drives through (src/world/closeTrees.ts): which are drawn up close, how they rock, and that
 * the hundred they are taken out of draws them again afterwards (src/world/roads/cityGrove.ts).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Vec3 } from '../../src/contracts/world';
import { CLOSE, CloseTrees, SIGHT, type Grove } from '../../src/world/closeTrees';
import { Crowns, newCrownList } from '../../src/world/crowns';
import { CityGrove, HIDE, type Place } from '../../src/world/roads/cityGrove';

/** On top of the planet: y is up, and trees stand in the plane of x and z. */
const GROUND = 700;
const at = (x: number, y = 6.5, z = 0): Vec3 => ({ x, y: GROUND + y, z });

function crownsAt(...places: [x: number, z: number][]): Crowns {
  const list = newCrownList(places.length);
  places.forEach(([x, z], i) => {
    list.middles.set([x, GROUND + 6.5, z], i * 3);
    list.sizes.set([3, 3], i * 2);
    list.trunks[i] = 0.35;
  });
  return new Crowns(list);
}

/** A grove that remembers what it was told; its trees are turned a quarter, so that "their own x" is worth something. */
class Told implements Grove {
  drawn: number[] = [];
  draws = 0;
  readonly bends = new Map<number, [x: number, z: number, shiver: number]>();
  constructor(readonly trees: number) {}
  matrixOf(): THREE.Matrix4 {
    return new THREE.Matrix4().makeRotationY(Math.PI / 2).scale(new THREE.Vector3(1.3, 1.3, 1.3));
  }
  draw(trees: Int32Array, n: number): void {
    this.drawn = Array.from(trees.slice(0, n));
    this.draws++;
    this.bends.clear();
  }
  bend(i: number, x: number, z: number, shiver: number): void {
    this.bends.set(this.drawn[i], [x, z, shiver]);
  }
}

const STEP = 1 / 60;

describe('which trees are drawn up close', () => {
  it('are those between the lens and the car, and round the car: not the one across the street, nor the one behind the lens', () => {
    const grove = new Told(5);
    const close = new CloseTrees(crownsAt([0, 0], [6, 0], [3, 16], [-14, 0], [30, 0]), [grove]);
    close.update(STEP, at(-4), at(6));
    expect(grove.drawn.sort()).toEqual([0, 1]);
    expect(close.has(0) && close.has(1)).toBe(true);
    expect(close.has(2) || close.has(3) || close.has(4)).toBe(false);
    // Where they look for their light and their opening.
    expect(SIGHT.uHero.value.x).toBe(6);
    expect(SIGHT.uLens.value.x).toBe(-4);
  });

  it('stay so a little longer than it took to become so, and nothing is sent off while they are the same ones', () => {
    const grove = new Told(1);
    const close = new CloseTrees(crownsAt([0, 0]), [grove]);
    // Its crown's edge 2.4 m off the line: not yet; 2.0: now; 2.4 again: still; 4: no longer.
    for (const [z, there] of [[5.4, 0], [5, 1], [5.4, 1], [7, 0], [5.4, 0]] as const) {
      close.update(STEP, at(-6, 6.5, z), at(6, 6.5, z));
      expect(grove.drawn.length, `${z}`).toBe(there);
    }
    expect(grove.draws).toBe(2);
    for (let k = 0; k < 20; k++) close.update(STEP, at(-6 + k / 10, 6.5, 5), at(6 + k / 10, 6.5, 5));
    expect(grove.draws).toBe(3);
  });

  it('are the nearest ones where there are more than it draws', () => {
    const places = Array.from({ length: 16 }, (_, i): [number, number] => [i * 0.6, 0.25 * i]);
    const grove = new Told(16);
    const close = new CloseTrees(crownsAt(...places), [grove]);
    close.stir(15, { x: 1, y: 0, z: 0 }, 1);
    close.update(STEP, at(-3), at(3));
    expect(grove.drawn.length).toBe(CLOSE);
    // The one that rocks is always among them.
    expect(grove.drawn).toContain(15);
    expect(grove.drawn).toContain(0);
  });

  it('are none when the car is a dot, and those before the lens alone when there is no car', () => {
    const grove = new Told(2);
    const close = new CloseTrees(crownsAt([0, 0], [20, 0]), [grove]);
    close.update(STEP, at(-60), at(20));
    expect(grove.drawn).toEqual([]);
    close.update(STEP, at(-2), null);
    expect(grove.drawn).toEqual([0]);
  });

  it('are counted through one grove after the other', () => {
    const city = new Told(2), wild = new Told(2);
    const close = new CloseTrees(crownsAt([40, 0], [0, 0], [4, 0], [80, 0]), [city, wild]);
    close.update(STEP, at(-3), at(5));
    expect(city.drawn).toEqual([1]);
    expect(wild.drawn).toEqual([0]);
    close.stir(2, { x: 0, y: 0, z: 1 }, 1);
    for (let k = 0; k < 8; k++) close.update(STEP, at(-3), at(5));
    expect(Math.hypot(...city.bends.get(1)!)).toBe(0);
    expect(Math.hypot(...wild.bends.get(0)!)).toBeGreaterThan(0.2);
  });
});

describe('a tree that somebody went through', () => {
  const far = at(300);

  it('leans the way they went, in its own frame, and rocks itself to rest', () => {
    const grove = new Told(1);
    const close = new CloseTrees(crownsAt([0, 0]), [grove]);
    close.stir(0, { x: 20, y: 0, z: 0 }, 0.8);
    let most = 0, back = 0, still = 0;
    for (let k = 1; k <= 60 * 8; k++) {
      // The camera is elsewhere: it rocks all the same, and is drawn up close as long as it does.
      close.update(STEP, far, far);
      const bend = grove.drawn.length ? grove.bends.get(0)! : [0, 0, 0];
      // Its own z looks along the street's x, turned as it is.
      expect(Math.abs(bend[0])).toBeLessThan(1e-9);
      most = Math.max(most, bend[1]);
      back = Math.min(back, bend[1]);
      if (Math.hypot(...bend) > 0) still = k;
    }
    expect(most).toBeGreaterThan(0.5);
    expect(most).toBeLessThanOrEqual(0.8);
    expect(back).toBeLessThan(-0.25);
    expect(still / 60).toBeGreaterThan(2);
    expect(still / 60).toBeLessThan(7);
    expect(grove.drawn).toEqual([]);
    expect(close.leaning(0)).toBe(0);
  });

  it('rocks the same whatever a frame lasts', () => {
    const after = [1 / 120, 1 / 60, 1 / 24].map((dt) => {
      const close = new CloseTrees(crownsAt([0, 0]), [new Told(1)]);
      close.stir(0, { x: 1, y: 0, z: 0 }, 1);
      for (let k = 0; k < Math.round(1.25 / dt); k++) close.update(dt, far, far);
      return close.leaning(0);
    });
    expect(after[0]).toBeGreaterThan(0.02);
    expect(after[1]).toBeCloseTo(after[0], 6);
    expect(after[2]).toBeCloseTo(after[0], 6);
  });

  it('never leans further than a tree goes, however often it is hit', () => {
    const close = new CloseTrees(crownsAt([0, 0]), [new Told(1)]);
    let most = 0;
    for (let k = 0; k < 240; k++) {
      if (k % 7 === 0) close.stir(0, { x: Math.sin(k), y: 0, z: Math.cos(k * 1.7) }, 1);
      close.update(STEP, far, far);
      most = Math.max(most, close.leaning(0));
    }
    expect(most).toBeGreaterThan(0.6);
    expect(most).toBeLessThanOrEqual(1.35);
  });

  it('makes room for the next one: a row of twenty, and the last still rocks', () => {
    const close = new CloseTrees(crownsAt(...Array.from({ length: 20 }, (_, i): [number, number] => [i * 9, 0])), [new Told(20)]);
    for (let i = 0; i < 20; i++) {
      close.stir(i, { x: 1, y: 0, z: 0 }, 0.75);
      for (let k = 0; k < 20; k++) close.update(STEP, far, far);
    }
    expect(close.leaning(19)).toBeGreaterThan(0.1);
    expect(close.leaning(0)).toBe(0);
    // A number that is no tree is nobody's.
    expect(() => close.stir(99, { x: 1, y: 0, z: 0 }, 1)).not.toThrow();
    expect(() => close.stir(-1, { x: 1, y: 0, z: 0 }, 1)).not.toThrow();
  });
});

describe('the city’s trees', () => {
  const tree = new THREE.BufferGeometry();
  tree.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const chunk = () => {
    const mesh = new THREE.InstancedMesh(tree, new THREE.MeshBasicMaterial(), 3);
    for (let i = 0; i < 3; i++) {
      mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i, 0, 0));
      mesh.setColorAt(i, new THREE.Color(0.1, 0.2 + i / 10, 0.3));
    }
    return mesh;
  };
  const green = (m: THREE.InstancedMesh, i: number) => m.instanceColor!.getY(i);

  it('are drawn once each: where one is up close its chunk leaves it out, and gets it back as it was', () => {
    const a = chunk(), b = chunk();
    const places: Place[] = [a, b].flatMap((mesh) => [0, 1, 2].map((index) => ({ mesh, index })));
    const grove = new CityGrove(tree, new THREE.MeshBasicMaterial(), places);
    const before = [a, b].map((m) => Array.from(m.instanceColor!.array));
    grove.draw(Int32Array.of(1, 5), 2);
    expect(grove.mesh.visible).toBe(true);
    expect(grove.mesh.count).toBe(2);
    expect([0, 1, 2].map((i) => green(a, i) >= HIDE)).toEqual([false, true, false]);
    expect([0, 1, 2].map((i) => green(b, i) >= HIDE)).toEqual([false, false, true]);
    // In its own place, in its own colour.
    const m = new THREE.Matrix4(), c = new THREE.Color();
    grove.mesh.getMatrixAt(1, m);
    expect(m.elements[12]).toBe(2);
    grove.mesh.getColorAt(1, c);
    expect(c.g).toBeCloseTo(0.4, 5);
    // Another one comes, one goes, one stays.
    grove.draw(Int32Array.of(5, 0), 2);
    expect([0, 1, 2].map((i) => green(a, i) >= HIDE)).toEqual([true, false, false]);
    expect([0, 1, 2].map((i) => green(b, i) >= HIDE)).toEqual([false, false, true]);
    // Coming and going by the hundred leaves nothing behind.
    for (let k = 0; k < 300; k++) grove.draw(Int32Array.of(k % 6, (k + 3) % 6), 2);
    grove.draw(new Int32Array(2), 0);
    expect(grove.mesh.visible).toBe(false);
    [a, b].forEach((mesh, k) => Array.from(mesh.instanceColor!.array).forEach((x, i) => expect(x).toBeCloseTo(before[k][i], 4)));
  });

  it('send off how one leans only when that has changed', () => {
    const mesh = chunk();
    const grove = new CityGrove(tree, new THREE.MeshBasicMaterial(), [{ mesh, index: 0 }]);
    grove.draw(Int32Array.of(0), 1);
    const bends = grove.mesh.geometry.getAttribute('aBend') as THREE.InstancedBufferAttribute;
    grove.bend(0, 0.1, -0.2, 0.3);
    const sent = bends.version;
    expect(Array.from(bends.array.slice(0, 3))).toEqual([0.1, -0.2, 0.3].map(Math.fround));
    grove.bend(0, 0.1, -0.2, 0.3);
    expect(bends.version).toBe(sent);
    grove.bend(0, 0, 0, 0);
    expect(bends.version).toBe(sent + 1);
    // The tree's own shape is the chunks', and is not touched.
    expect(tree.getAttribute('aBend')).toBeUndefined();
  });
});
