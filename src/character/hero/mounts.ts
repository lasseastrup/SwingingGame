/**
 * Where the parts that move on their own are fixed to the body: each one's rest matrix in the
 * body's frame, found once by asking the clay where its surface is.
 */
import * as THREE from 'three';
import { CAR } from '../carModel';
import { strike } from '../clay';
import { WIPER, aerialFoot, carSkin } from './body';
import { onSurface, placed } from './mesh';

export interface Mounts {
  /** Index 0 left, 1 right. */
  eye: [THREE.Matrix4, THREE.Matrix4];
  mirror: [THREE.Matrix4, THREE.Matrix4];
  wiper: [THREE.Matrix4, THREE.Matrix4];
  plate: THREE.Matrix4;
  exhaust: THREE.Matrix4;
  aerial: THREE.Matrix4;
  /** The middle of the roof: hats and towers of pizza stand here. */
  roof: THREE.Matrix4;
}

let mounts: Mounts | null = null;

const MIRROR_X = new THREE.Matrix4().makeScale(-1, 1, 1);

/** The other side's rest matrix: reflected, and its own x turned round again so it stays a rotation. */
function twin(m: THREE.Matrix4): THREE.Matrix4 {
  return new THREE.Matrix4().multiplyMatrices(MIRROR_X, m).multiply(MIRROR_X);
}

export function heroMounts(): Mounts {
  if (mounts) return mounts;
  const E = CAR.eye;
  const eyeL = placed(E.x, E.y, E.z, -0.05, 0.1, 0);
  const mirrorAt = strike(carSkin, 2, 0.93, 0.33, -1, 0, 0)!;
  const mirrorL = placed(mirrorAt.x - 0.004, 0.93, 0.33, 0, -0.12, 0);
  // Wipers stand on the cowl at the foot of the windscreen, their y up the glass.
  const wiper = WIPER.map((w) => {
    const y = 0.885;
    const at = strike(carSkin, w.x, y, 2, 0, 0, -1)!;
    const up = strike(carSkin, w.x * 0.95, y + 0.2, 2, 0, 0, -1)!;
    const Y = new THREE.Vector3(up.x - at.x, up.y - at.y, up.z - at.z).normalize();
    const N = new THREE.Vector3(0, 0.55, 0.83);
    N.addScaledVector(Y, -N.dot(Y)).normalize();
    const X = new THREE.Vector3().crossVectors(Y, N);
    return new THREE.Matrix4().makeBasis(X, Y, N).setPosition(at.x, at.y, at.z);
  }) as [THREE.Matrix4, THREE.Matrix4];
  const plateAt = strike(carSkin, 0, CAR.plate.y - CAR.plate.half.y, -2, 0, 0, 1)!;
  const foot = aerialFoot();
  const roof = strike(carSkin, 0, 3, -0.27, 0, -1, 0)!;
  mounts = {
    eye: [eyeL, twin(eyeL)],
    mirror: [mirrorL, twin(mirrorL)],
    wiper,
    plate: placed(0, CAR.plate.y, plateAt.z - 0.02, 0.05, 0, 0),
    exhaust: placed(CAR.exhaust.x, CAR.exhaust.y, CAR.exhaust.z, 0, Math.PI, 0),
    aerial: onSurface(foot, new THREE.Vector3(0, 0, 1)),
    roof: placed(0, roof.y, -0.27),
  };
  return mounts;
}
