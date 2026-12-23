/** What the two squares of the shadow map round the hero are drawn from (src/render/shade.ts): all that stands in them, and little else. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { Shade, type Square, type Standing } from '../../src/render/shade';
import { SHARP_LAYER, SunShadow, WIDE_LAYER } from '../../src/vendor/tinyplanet/render/SunShadow';
import { sortIntoBlocks } from '../../src/world/dressing/blocks';

const HALF = [22, 96] as const;
const METRE = 1 / 689;
const R = 700;

/** Flat enough: a field of things on the ground round the north pole. */
const place = (rng: Rng, wide: number): [number, number, number] => {
  const x = rng.range(-wide, wide), z = rng.range(-wide, wide);
  return [x, Math.sqrt(R * R - x * x - z * z), z];
};

function world() {
  const rng = new Rng(3);
  const game = new THREE.Group();
  game.scale.setScalar(METRE);
  // Lamp posts.
  const n = 500, matrices = new Float32Array(n * 16), balls = new Float32Array(n * 4), m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const p = place(rng, 420);
    m.makeTranslation(...p).toArray(matrices, i * 16);
    balls.set([p[0], p[1] + 3.5, p[2], 4.5], i * 4);
  }
  const box = new THREE.BoxGeometry(), paint = new THREE.MeshBasicMaterial();
  const lamps: Standing = { name: 'lamps', matrices, balls, geometry: [box, box], material: paint };
  // A cell of dressing, as `dressingMesh` makes it: loose triangles, the last third of them small.
  const origin = [30, 698, 20] as [number, number, number], count = 15_000, big = count * 2;
  const position = new Float32Array(count * 9), index = new Uint16Array(count * 3);
  for (let t = 0; t < count; t++) {
    const x = rng.range(-64, 64), y = rng.range(0, 25), z = rng.range(-64, 64);
    for (let v = 0; v < 3; v++) {
      position.set([x + rng.range(-1, 1), y + rng.range(-1, 1), z + rng.range(-1, 1)], (t * 3 + v) * 3);
      index[t * 3 + v] = t * 3 + v;
    }
  }
  const blocks = sortIntoBlocks(position, index, big, origin);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  const cell = new THREE.Mesh(g, paint);
  cell.name = 'cell';
  cell.position.set(...origin);
  game.add(cell);
  const shade = new Shade(game);
  shade.stand(lamps, game);
  shade.take(cell, blocks, big, game);
  game.updateMatrixWorld(true);
  const mesh = (name: string) => game.getObjectByName(name) as THREE.Mesh & THREE.InstancedMesh;
  return { game, shade, lamps, cell, mesh, big };
}

describe('what the shadow squares are drawn from', () => {
  const { shade, lamps, cell, mesh, big } = world();
  const map = new SunShadow(64, 3, 2);
  const at = new THREE.Vector3(), light = new THREE.Vector3(), v = new THREE.Vector3();
  /** Aim a square as shadows.ts does, and let it choose. */
  const aim = (square: Square) => {
    const back = R * METRE, half = HALF[square] * METRE;
    map.aimFocused(at.clone().multiplyScalar(METRE), light, half, back, back + 2 * half);
    shade.choose(square, map.camera, back);
  };
  /** Whether a point of the city lies in the square as it is aimed. */
  const inside = (x: number, y: number, z: number) => {
    v.set(x, y, z).multiplyScalar(METRE).applyMatrix4(map.matrix);
    return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && Math.abs(v.z) < 1;
  };
  /** A drive across the field while the sun goes down. */
  const drive = function* (step = 1) {
    for (let i = 0; i < 400; i += step) {
      at.set(-150 + i * 0.75, 0, 40 * Math.sin(i / 60));
      at.y = Math.sqrt(R * R - at.x * at.x - at.z * at.z) + 1;
      light.set(0.6, 0.75 - i * 0.0015, 0.3).normalize();
      yield i;
    }
  };

  it('has every lamp post that stands in a square, and few that do not', () => {
    let stood = 0;
    const chosen = [0, 0];
    for (const i of drive()) {
      for (const square of [0, 1] as const) {
        aim(square);
        const few = mesh(`lamps-shade-${square ? 'wide' : 'sharp'}`), a = few.instanceMatrix.array;
        const there = new Set(Array.from({ length: few.visible ? few.count : 0 }, (_, k) => `${a[k * 16 + 12]},${a[k * 16 + 14]}`));
        chosen[square] += there.size;
        for (let k = 0; k < lamps.balls.length; k += 4) {
          const p = [lamps.matrices[k * 4 + 12], lamps.matrices[k * 4 + 13], lamps.matrices[k * 4 + 14]];
          if (!inside(p[0], p[1], p[2]) && !inside(p[0], p[1] + 7, p[2])) continue;
          if (!square) stood++;
          expect(there.has(`${p[0]},${p[2]}`), `lamp ${k / 4} at step ${i}`).toBe(true);
        }
      }
    }
    expect(stood).toBeGreaterThan(400);
    // Of five hundred.
    expect(chosen[0] / 400).toBeLessThan(20);
    expect(chosen[1] / 400).toBeLessThan(160);
  });

  it('has every triangle of a cell that lies in the sharp square, and not the whole cell', () => {
    const corner = mesh('cell-shade-sharp'), p = cell.geometry.getAttribute('position'), index = cell.geometry.index!;
    let seen = 0, drawn = 0, steps = 0;
    // (Two metres at a time: the squares keep what they have chosen every other step.)
    for (const i of drive(3)) {
      aim(0);
      const has = new Uint8Array(index.count / 3);
      if (corner.visible) for (const g of corner.geometry.groups) has.fill(1, g.start / 3, (g.start + g.count) / 3);
      const n = has.reduce((a, b) => a + b, 0);
      if (n) {
        steps++;
        drawn += n;
      }
      for (let t = 0; t < has.length; t++) {
        const k = index.getX(t * 3);
        if (!inside(p.getX(k) + cell.position.x, p.getY(k) + cell.position.y, p.getZ(k) + cell.position.z)) continue;
        seen++;
        if (!has[t]) expect.fail(`triangle ${t} at step ${i}`);
      }
      expect(corner.geometry.groups.length).toBeLessThan(12);
    }
    expect(seen).toBeGreaterThan(5000);
    expect(drawn / steps).toBeLessThan((index.count / 3) * 0.5);
  });

  it('leaves what is small out of the wide square, and out of both what is not drawn', () => {
    const [sharp, wide] = [mesh('cell-shade-sharp'), mesh('cell-shade-wide')];
    at.set(cell.position.x, cell.position.y, cell.position.z);
    light.set(0.3, 1, 0.2).normalize();
    for (const square of [0, 1] as const) aim(square);
    expect([sharp.visible, wide.visible]).toEqual([true, true]);
    expect(wide.geometry.drawRange.count).toBe(big);
    // One shape on the GPU for all three.
    expect(sharp.geometry.index).toBe(cell.geometry.index);
    expect(wide.geometry.getAttribute('position')).toBe(cell.geometry.getAttribute('position'));
    cell.visible = false;
    for (const square of [0, 1] as const) aim(square);
    expect([sharp.visible, wide.visible]).toEqual([false, false]);
    cell.visible = true;
  });

  it('is on no layer but its square\'s', () => {
    for (const [name, layer] of [['lamps-shade-sharp', SHARP_LAYER], ['cell-shade-sharp', SHARP_LAYER], ['lamps-shade-wide', WIDE_LAYER], ['cell-shade-wide', WIDE_LAYER]] as const) {
      expect(mesh(name).layers.mask).toBe(1 << layer);
      expect(mesh(name).userData.castShadow).toBe(false);
    }
    expect(cell.userData.castShadow).toBe(false);
  });
});
