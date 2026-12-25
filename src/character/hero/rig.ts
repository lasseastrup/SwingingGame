/**
 * The car's rig: every moving part of the hero is a bone, and every mesh of it is skinned to them.
 *
 * Body, wheels, both arms, the gloves' fingers, the hat, whatever it carries: they share one
 * skeleton (one small float texture, uploaded once a frame) and the same three materials, so the hero
 * costs a handful of draw calls and three programs, whatever it wears, and no vertex is touched on the CPU
 * after it has been built. The stock skinning chunks do the work, so the planet's shadow passes
 * (which draw every caster with their own depth material) follow the pose too.
 *
 * Bone matrices are in the car's frame (x to its left, y up, z forward, origin on the ground under
 * its middle), and vertices are stored in their bone's own frame: there is no bind pose. An arm is a
 * chain of rings, one bone each; a ring's bone places, turns and thins it.
 */
import * as THREE from 'three';

/** Rings along each arm, shoulder to wrist. */
export const ARM_RINGS = 24;
/** Bones of a hand: the palm, then two for each of three fingers, two for the thumb, one for the cuff. */
export const HAND = {
  palm: 0,
  finger0: 1,
  finger0b: 2,
  finger1: 3,
  finger1b: 4,
  finger2: 5,
  finger2b: 6,
  thumb: 7,
  thumbB: 8,
  cuff: 9,
  count: 10,
} as const;

/** Links of the chain that a load stands on. */
export const CARRY_LINKS = 8;

const HANDS = 38;
const ARMS = HANDS + 2 * HAND.count;

export const BONE = {
  /** On the ground under the middle: what does not lean with the body. */
  chassis: 0,
  body: 1,
  wheelFL: 2,
  wheelFR: 3,
  wheelRL: 4,
  wheelRR: 5,
  eyeL: 6,
  eyeR: 7,
  browL: 8,
  browR: 9,
  mirrorL: 10,
  mirrorR: 11,
  wiperL: 12,
  wiperR: 13,
  plate: 14,
  exhaust: 15,
  aerial0: 16,
  aerial1: 17,
  aerial2: 18,
  hat: 19,
  hatTip: 20,
  hatSpin: 21,
  /** `CARRY_LINKS` of them. */
  carry0: 22,
  disguise: 30,
  /** Glasses, which may slide; or the left one of a pair of googly pupils. */
  specs: 31,
  spare: 32,
  /** The rubber boots the arms come out of, and the spring that is in there when one is missing. */
  socketL: 33,
  socketR: 34,
  coilL: 35,
  coilR: 36,
  /** A loose end of yarn at the left cuff. */
  yarn: 37,
  handL: HANDS,
  handR: HANDS + HAND.count,
  armL: ARMS,
  armR: ARMS + ARM_RINGS,
  count: ARMS + 2 * ARM_RINGS,
} as const;

/** The first bone of a hand / of an arm. */
export const handBone = (left: boolean): number => (left ? BONE.handL : BONE.handR);
export const armBone = (left: boolean): number => (left ? BONE.armL : BONE.armR);

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * The bones' matrices, straight into the texture the skinning reads. `set` and `ring` write them;
 * `flush` marks the texture for upload (once, however many passes draw the hero this frame).
 */
export class CarRig {
  readonly skeleton: THREE.Skeleton;
  /** Column-major 4×4 matrices, `BONE.count` of them. */
  readonly matrices: Float32Array;
  private dirty = true;

  constructor() {
    // No Bone objects: the matrices are written here directly.
    this.skeleton = new THREE.Skeleton(new Array<THREE.Bone>(BONE.count), []);
    this.skeleton.boneInverses.length = 0;
    this.skeleton.computeBoneTexture();
    this.matrices = this.skeleton.boneMatrices as Float32Array;
    this.skeleton.update = () => {
      if (!this.dirty) return;
      this.dirty = false;
      if (this.skeleton.boneTexture) this.skeleton.boneTexture.needsUpdate = true;
    };
    const id = new THREE.Matrix4();
    for (let i = 0; i < BONE.count; i++) this.set(i, id);
  }

  set(bone: number, m: THREE.Matrix4): void {
    const e = m.elements;
    const o = bone * 16;
    const t = this.matrices;
    for (let i = 0; i < 16; i++) t[o + i] = e[i];
  }

  get(bone: number, out: THREE.Matrix4): THREE.Matrix4 {
    return out.fromArray(this.matrices, bone * 16);
  }

  /** Collapse a bone's vertices to a point: nothing of it is drawn. */
  hide(bone: number): void {
    this.set(bone, ZERO);
  }

  /** A bone from its axes (x, y, z columns, scaled) and origin, without a Matrix4 in between. */
  axes(
    bone: number,
    xx: number, xy: number, xz: number,
    yx: number, yy: number, yz: number,
    zx: number, zy: number, zz: number,
    px: number, py: number, pz: number,
  ): void {
    const o = bone * 16;
    const t = this.matrices;
    t[o] = xx;
    t[o + 1] = xy;
    t[o + 2] = xz;
    t[o + 3] = 0;
    t[o + 4] = yx;
    t[o + 5] = yy;
    t[o + 6] = yz;
    t[o + 7] = 0;
    t[o + 8] = zx;
    t[o + 9] = zy;
    t[o + 10] = zz;
    t[o + 11] = 0;
    t[o + 12] = px;
    t[o + 13] = py;
    t[o + 14] = pz;
    t[o + 15] = 1;
  }

  flush(): void {
    this.dirty = true;
  }

  dispose(): void {
    this.skeleton.dispose();
  }
}

/** A mesh skinned to the rig, drawn in the car's frame (its parent carries the car). */
export function riggedMesh(name: string, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], rig: CarRig): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = name;
  // 'detached': the bones are in the mesh's own frame, not the world's.
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(rig.skeleton, new THREE.Matrix4());
  // The bounds would have to follow the arms, and the hero is always on screen. (Given a sphere and a
  // box, three does not work them out from the bones, which are not objects here; it sorts by the centre.)
  mesh.frustumCulled = false;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0), 2);
  mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-1, 0, -1.8), new THREE.Vector3(1, 1.6, 1.8));
  mesh.castShadow = true;
  return mesh;
}
