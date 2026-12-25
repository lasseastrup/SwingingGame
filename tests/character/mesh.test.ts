/**
 * What a triangle of the car is made of. Its corners say so with a number, the shader reads the number at
 * every pixel, and between two numbers lies a third: a cow whose nose was one kind and whose hide another had
 * a ring of lamps and lettering round her nose. So the corners of a triangle agree.
 */
import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import type { CarryId } from '../../src/contracts/story';
import type { EyesId, GlovesId, HatId, WheelsId } from '../../src/contracts/cosmetics';
import { HeroMesh, KIND, PART, partOf } from '../../src/character/hero/mesh';
import { bodyGeometry, boxGeometry, eyesGeometry, handsGeometry, hatGeometry, loadGeometry, wheelsGeometry } from '../../src/character/hero/wardrobe';
import { CATALOGUE } from '../../src/meta/catalogue';

const CARRIED: Exclude<CarryId, 'arm'>[] = ['pizza', 'cat', 'hat', 'clamp', 'person', 'icecream', 'balloon', 'flag', 'box', 'sign', 'knitting', 'flowers'];

/** Triangles whose corners are not all of one kind, or not all with the same number for the kind's own use. */
function mixed(g: BufferGeometry): number {
  const mat = g.getAttribute('aMat').array;
  const idx = g.index!.array;
  let n = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 4, idx[t + 1] * 4, idx[t + 2] * 4];
    if (mat[a] !== mat[b] || mat[a] !== mat[c] || mat[a + 3] !== mat[b + 3] || mat[a + 3] !== mat[c + 3]) n++;
  }
  return n;
}

/** Triangles that no program would draw, or not the one that knows their kind of surface. */
function misplaced(g: BufferGeometry): number {
  const mat = g.getAttribute('aMat').array;
  const idx = g.index!.array;
  let n = 0;
  let at = 0;
  for (const { start, count, materialIndex } of g.groups) {
    if (start !== at || count === 0) n++;
    for (let i = start; i < start + count; i++) if (partOf(mat[idx[i] * 4]) !== materialIndex) n++;
    at = start + count;
  }
  return n + idx.length - at;
}

describe('the car and all it can put on or carry', () => {
  it('has no triangle that is made of two things', () => {
    const made: Record<string, BufferGeometry> = {};
    for (const fine of [false, true]) {
      made[`body ${fine}`] = bodyGeometry(fine);
      for (const { slot, id } of CATALOGUE) {
        if (slot === 'gloves') made[`${slot} ${id} ${fine}`] = handsGeometry(id as GlovesId, fine);
        if (slot === 'hat') made[`${slot} ${id} ${fine}`] = hatGeometry(id as HatId, fine);
        if (slot === 'eyes') made[`${slot} ${id} ${fine}`] = eyesGeometry(id as EyesId, fine);
        if (slot === 'wheels') made[`${slot} ${id} ${fine}`] = wheelsGeometry(id as WheelsId, fine);
      }
      for (const id of CARRIED) made[`${id} ${fine}`] = loadGeometry(id, 3, fine);
    }
    made.box = boxGeometry();
    expect(Object.keys(made).length).toBeGreaterThan(100);
    expect(Object.entries(made).filter(([, g]) => mixed(g) > 0).map(([name]) => name)).toEqual([]);
    // And each is drawn by the one of the three programs that knows what it is made of.
    expect(Object.entries(made).filter(([, g]) => misplaced(g) > 0).map(([name]) => name)).toEqual([]);
    expect(made['body false'].groups.map((s) => s.materialIndex)).toEqual([PART.body, PART.face, PART.kit]);
  });

  it('gives a triangle on the border corners of its own, and leaves its neighbours theirs', () => {
    const m = new HeroMesh();
    const nose = (x: number): boolean => x > 1.5;
    // A strip of four triangles, x from 0 to 3, whose last third is a nose.
    m.add([0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 1, 0, 2, 0, 0, 3, 1, 0], new Array(18).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), [0, 2, 1, 1, 2, 3, 3, 2, 4, 3, 4, 5], null, 0, (x, _y, _z, _nx, _ny, _nz, out) => {
      out.kind = nose(x) ? KIND.soft : KIND.cloth;
      out.param = nose(x) ? 0 : 2;
      out.color = nose(x) ? 0xff0000 : 0xffffff;
    });
    const g = m.build('strip');
    expect(mixed(g)).toBe(0);
    const at = (k: number) => Array.from({ length: 3 }, (_, i) => g.index!.array[k * 3 + i]);
    const kind = (i: number): number => g.getAttribute('aMat').getX(i);
    expect([0, 1, 2, 3].map((k) => kind(at(k)[0]))).toEqual([KIND.cloth, KIND.cloth, KIND.soft, KIND.soft]);
    // The corners are where they were, and keep the colour they had: that may run from one into the other.
    expect(at(1).map((i) => g.getAttribute('position').getX(i))).toEqual([0, 1, 2]);
    expect(g.getAttribute('aTint').getY(at(1)[2])).toBe(0);
    // One twin for each side of the border, and no more.
    expect(m.vertices).toBe(8);
  });
});
