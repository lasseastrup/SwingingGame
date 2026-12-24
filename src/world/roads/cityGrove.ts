/**
 * The city's trees that are drawn up close (`../closeTrees.ts` says which, and how they rock). Its trees
 * are drawn a chunk at a time, and a chunk cannot be asked to leave one out: it is told by the tree's own
 * colour (`HIDE`), and its shader then draws that one as a point (tree.ts).
 */
import * as THREE from 'three';
import { CLOSE, type Grove } from '../closeTrees';

/** In an instance's colour: this much green too many says that its chunk is not to draw it (tree.ts). */
export const HIDE = 2;

/** Where a tree is drawn from day to day. */
export interface Place {
  mesh: THREE.InstancedMesh;
  index: number;
}

export class CityGrove implements Grove {
  readonly mesh: THREE.InstancedMesh;
  readonly trees: number;
  private readonly bends: THREE.InstancedBufferAttribute;
  private readonly now = new Int32Array(CLOSE);
  private count = 0;
  private readonly m = new THREE.Matrix4();
  private readonly c = new THREE.Color();

  /** `tree`: the geometry drawn beside one; `material` has the shader for these (`treeCompile` with `TREE_CLOSE` defined). */
  constructor(
    tree: THREE.BufferGeometry,
    material: THREE.Material,
    private readonly places: readonly Place[],
  ) {
    this.trees = places.length;
    // The same buffers, and one more of its own: how a tree leans is a number an instance has.
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(tree.attributes)) g.setAttribute(name, a);
    g.setIndex(tree.index);
    this.bends = bendsOf(g);
    this.mesh = new THREE.InstancedMesh(g, material, CLOSE);
    this.mesh.setColorAt(0, this.c.setRGB(1, 1, 1));
    this.mesh.name = 'close-trees';
    this.mesh.count = 0;
    this.mesh.visible = false;
    // They are chosen by where they stand already.
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  matrixOf(tree: number): THREE.Matrix4 {
    const { mesh, index } = this.places[tree];
    mesh.getMatrixAt(index, this.m);
    return this.m;
  }

  draw(trees: Int32Array, n: number): void {
    const { mesh, now } = this;
    for (let i = 0; i < this.count; i++) if (!among(trees, n, now[i])) this.hide(now[i], false);
    for (let i = 0; i < n; i++) if (!among(now, this.count, trees[i])) this.hide(trees[i], true);
    for (let i = 0; i < n; i++) {
      const tree = (now[i] = trees[i]);
      mesh.setMatrixAt(i, this.matrixOf(tree));
      this.places[tree].mesh.getColorAt(this.places[tree].index, this.c);
      this.c.g -= HIDE;
      mesh.setColorAt(i, this.c);
    }
    this.count = mesh.count = n;
    mesh.visible = n > 0;
    if (!n) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }

  bend(i: number, x: number, z: number, shiver: number): void {
    writeBend(this.bends, i, x, z, shiver);
  }

  private hide(tree: number, on: boolean): void {
    const { mesh, index } = this.places[tree];
    mesh.getColorAt(index, this.c);
    this.c.g += on ? HIDE : -HIDE;
    mesh.setColorAt(index, this.c);
    const a = mesh.instanceColor!;
    a.addUpdateRange(index * 3, 3);
    a.needsUpdate = true;
  }

  dispose(): void {
    // (The tree's own buffers are the chunks', which let go of them.)
    this.mesh.dispose();
  }
}

/** Gives a geometry the attribute the close shaders read: how each instance leans (x, z) and shivers. */
export function bendsOf(g: THREE.BufferGeometry): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(CLOSE * 4), 4);
  a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aBend', a);
  return a;
}

/** Writes one of them, and sends them off only if that changed anything. */
export function writeBend(a: THREE.InstancedBufferAttribute, i: number, x: number, z: number, shiver: number): void {
  const to = a.array as Float32Array;
  if (to[i * 4] === Math.fround(x) && to[i * 4 + 1] === Math.fround(z) && to[i * 4 + 2] === Math.fround(shiver)) return;
  to[i * 4] = x;
  to[i * 4 + 1] = z;
  to[i * 4 + 2] = shiver;
  a.needsUpdate = true;
}

function among(list: Int32Array, n: number, x: number): boolean {
  for (let i = 0; i < n; i++) if (list[i] === x) return true;
  return false;
}
