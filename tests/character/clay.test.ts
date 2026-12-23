/**
 * The modelling clay: whatever is done to a mesh to make light flow over it, it stays one closed skin
 * that lies on its shape, and what is halved in two places is halved once.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { box, meshClay, type ClayMesh, type ClayOptions } from '../../src/character/clay';
import { HeroMesh, KIND } from '../../src/character/hero/mesh';

const brick = (x: number, y: number, z: number): number => box(x, y, z, 0.5, 0.3, 0.7, 0.06);
const mesh = (o: Partial<ClayOptions> = {}): ClayMesh => meshClay(brick, { min: [-0.62, -0.42, -0.82], max: [0.62, 0.42, 0.82], cell: 0.05, ...o });

/** How often each edge is used, one way round and the other. */
function edges(index: ArrayLike<number>): Map<string, number> {
  const n = new Map<string, number>();
  for (let t = 0; t < index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const key = `${index[t + k]}>${index[t + ((k + 1) % 3)]}`;
      n.set(key, (n.get(key) ?? 0) + 1);
    }
  }
  return n;
}

describe('clay', () => {
  it('can be cut finer where it turns, and stays closed, right side out and on its shape', () => {
    const plain = mesh();
    const fine = mesh({ finer: { off: 0.012, turn: 0.3, rounds: 2 } });
    expect(fine.index.length).toBeGreaterThan(plain.index.length * 1.3);
    // (Its flat sides are left alone: everywhere, this would be four times four.)
    expect(fine.index.length).toBeLessThan(plain.index.length * 9);
    const n = edges(fine.index);
    for (const [key, times] of n) {
      const [a, b] = key.split('>');
      expect(times).toBe(1);
      expect(n.get(`${b}>${a}`)).toBe(1);
    }
    let worst = 0;
    for (let v = 0; v < fine.position.length; v += 3) worst = Math.max(worst, Math.abs(brick(fine.position[v], fine.position[v + 1], fine.position[v + 2])));
    expect(worst).toBeLessThan(0.004);
  });

  it('knows how its normals turn between any two vertices once it is', () => {
    // The normal halfway along an edge, as triangles make it of its ends, against the shape's own.
    const off = (m: ClayMesh): number => {
      let sum = 0;
      let count = 0;
      const p = new THREE.Vector3();
      const n = new THREE.Vector3();
      const q = new THREE.Vector3();
      for (const key of edges(m.index).keys()) {
        const [a, b] = key.split('>').map(Number);
        p.fromArray(m.position, a * 3).add(q.fromArray(m.position, b * 3)).multiplyScalar(0.5);
        n.fromArray(m.normal, a * 3).add(q.fromArray(m.normal, b * 3)).normalize();
        const e = 0.002;
        q.set(brick(p.x + e, p.y, p.z) - brick(p.x - e, p.y, p.z), brick(p.x, p.y + e, p.z) - brick(p.x, p.y - e, p.z), brick(p.x, p.y, p.z + e) - brick(p.x, p.y, p.z - e)).normalize();
        sum += Math.max(0, n.angleTo(q) - 0.02);
        count++;
      }
      return sum / count;
    };
    expect(off(mesh({ finer: { off: 0.012, turn: 0.3, rounds: 2 } }))).toBeLessThan(off(mesh()) * 0.4);
  });
});

describe('a bent rod', () => {
  it('goes through its own points, in finer steps for the studio', () => {
    const points = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.4, 0.1), new THREE.Vector3(0, 0.5, 0.5), new THREE.Vector3(0, 0.4, 0.9)];
    const count = (fine: boolean): number => {
      const m = new HeroMesh(fine);
      m.tube(points, 0.02, 6, 0, { kind: KIND.trim, color: 0xffffff }, { caps: false });
      const g = m.build('rod');
      g.computeBoundingBox();
      // (The curve may swing a little wide of its points, never far.)
      expect(g.boundingBox!.max.y).toBeGreaterThan(0.51);
      expect(g.boundingBox!.max.y).toBeLessThan(0.56);
      return g.index!.count;
    };
    expect(count(true)).toBe(count(false) * 3);
  });
});
