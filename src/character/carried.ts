/**
 * What the car carries, once it has left the car: a pizza on its way to a balcony, the Mayor's hat on
 * the wind, a clamp going back where it came from, an arm. The same geometry and the same shader as in
 * the glove, on a skeleton that keeps still, so nothing is built or compiled when something is thrown.
 */
import * as THREE from 'three';
import type { Loadout } from '../contracts/cosmetics';
import type { CarryId } from '../contracts/story';
import { SHAPES, hideHand, writeHand } from './hero/hands';
import { loadCount } from './hero/loads';
import { ARM_RINGS, BONE, CarRig, armBone, riggedMesh } from './hero/rig';
import { HeroUniforms, createHeroMaterials } from './hero/shader';
import { dressGloves, dressPaint, handsGeometry, loadGeometry } from './hero/wardrobe';

interface Dressed {
  readonly material: THREE.Material[];
  readonly loadout: Readonly<Loadout>;
}

/** The car whose material and gloves carried things are drawn with: the last one made. */
let like: Dressed | null = null;
/** Where there is no car (a sandbox, a test): white gloves, orange paint. */
let plain: THREE.Material[] | null = null;

export function carriedLike(car: Dressed): void {
  like = car;
}

export function noLongerLike(car: Dressed): void {
  if (like === car) like = null;
}

function plainMaterial(): THREE.Material[] {
  if (plain) return plain;
  const uniforms = new HeroUniforms();
  dressPaint(uniforms, 'classic');
  dressGloves(uniforms, 'white');
  plain = createHeroMaterials(uniforms, 'carried');
  return plain;
}

/** From the point it is held by to its middle, for things that turn over in the air. */
const MIDDLE: Partial<Record<CarryId, readonly [number, number, number]>> = {
  hat: [0, 0.1, 0.1],
  clamp: [0, -0.24, -0.06],
  person: [0, -0.7, 0],
  pizza: [0, 0.037, 0],
};

/** Every bone where it was modelled: one skeleton for everything that is thrown. */
let still: CarRig | null = null;
/** An arm on its own, bent like a boomerang about the origin. */
let limp: CarRig | null = null;

function limpArm(): CarRig {
  if (limp) return limp;
  const rig = new CarRig();
  for (let i = 0; i < BONE.count; i++) rig.hide(i);
  // An arc from the shoulder's end, over the origin, to the wrist.
  const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0.44, -0.18, 0), new THREE.Vector3(0.02, 0.22, 0), new THREE.Vector3(-0.38, -0.06, 0));
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const b = new THREE.Vector3();
  const n = new THREE.Vector3(0, 0, 1);
  const first = armBone(true);
  for (let i = 0; i < ARM_RINGS; i++) {
    c.getPoint(i / (ARM_RINGS - 1), p);
    c.getTangent(i / (ARM_RINGS - 1), t);
    b.crossVectors(t, n);
    // (Closed at the end that used to be a shoulder.)
    const s = i === 0 ? 0.002 : i === 1 ? 0.8 : 1;
    rig.axes(first + i, n.x * s, n.y * s, n.z * s, b.x * s, b.y * s, b.z * s, t.x, t.y, t.z, p.x, p.y, p.z);
  }
  const palm = new THREE.Matrix4().makeBasis(b.crossVectors(n, t).normalize(), n, t).setPosition(p);
  hideHand(rig, false);
  // Waving goodbye.
  writeHand(rig, true, palm, SHAPES.open);
  rig.flush();
  limp = rig;
  return rig;
}

/**
 * Something the car can carry, as an object of its own, in metres: its origin where it is held (in the
 * middle of what turns over in flight), +Y up. `count` for what comes in numbers (boxes, scoops,
 * balloons). Cheap to make several of and to throw away: geometry, skeleton and material are shared,
 * so there is nothing to dispose of.
 */
export function createCarried(item: CarryId, count = 1): THREE.Object3D {
  const root = new THREE.Group();
  root.name = `carried-${item}`;
  const material = like?.material ?? plainMaterial();
  let mesh: THREE.SkinnedMesh;
  if (item === 'arm') {
    mesh = riggedMesh('carried-arm', handsGeometry(like?.loadout.gloves ?? 'white'), material, limpArm());
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-0.72, -0.36, -0.2), new THREE.Vector3(0.5, 0.25, 0.2));
  } else {
    const g = loadGeometry(item, loadCount(item, count));
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    still ??= new CarRig();
    mesh = riggedMesh(`carried-${item}`, g, material, still);
    mesh.boundingSphere = g.boundingSphere!.clone();
    mesh.boundingBox = g.boundingBox!.clone();
    const m = MIDDLE[item];
    if (m) mesh.position.set(-m[0], -m[1], -m[2]);
  }
  // (Unlike the car's own parts it can leave the picture.)
  mesh.frustumCulled = true;
  root.add(mesh);
  return root;
}
