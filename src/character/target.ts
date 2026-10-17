/**
 * What a pose layer produces: a target pose for the whole body, in terms the solver can blend and
 * spring smoothly (DESIGN §10, "pose layers, blended by state and speed").
 *
 * The body is a world orientation plus a pivot (the point the body hangs on: the centre of mass in
 * the air, the pelvis on the ground). Spine joints are local rotations. Each limb is a goal for its
 * end joint (wrist, ankle) relative to the limb's root joint in the limb's base frame (the chest for
 * arms, the pelvis for legs), a pole that says which way the elbow or knee points, and the end
 * bone's rotation relative to its parent; plus an optional world-space contact (a planted foot, a
 * hand on the roof) with a weight. Base-frame axes are the model's: +X the hero's left, +Y up the
 * body, +Z forward.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';

export interface LimbTarget {
  /** End joint relative to the limb's root joint, base-frame axes. */
  readonly goal: Vector3;
  /** Bend direction, base-frame axes (need not be unit or perpendicular). */
  readonly pole: Vector3;
  /** End bone (hand, foot) rotation relative to its parent bone (forearm, shin). */
  readonly end: Quaternion;
  /** World (root-space) end-joint target when in contact. */
  readonly contact: Vector3;
  contactW: number;
  /** World end-bone rotation while in contact (a foot flat on the ground). */
  readonly contactRot: Quaternion;
  contactRotW: number;
}

export interface PoseTarget {
  /** World orientation of the body frame. */
  readonly body: Quaternion;
  /** World offset of the pivot from the snapshot position (the centre of mass). */
  readonly pivotOffset: Vector3;
  /** The pivot in the body frame, relative to the pelvis joint. */
  readonly pivotBody: Vector3;
  /** Pelvis relative to the body frame (the gait's hip twist). */
  readonly pelvis: Quaternion;
  readonly spine1: Quaternion;
  readonly spine2: Quaternion;
  /** armL, armR, legL, legR (rig.ts LIMBS order). */
  readonly limbs: LimbTarget[];
  /** Extra chin-down nod (rad). */
  headPitch: number;
  /** How far the head turns toward the look target (0–1). */
  lookW: number;
}

function newLimb(): LimbTarget {
  return {
    goal: new Vector3(),
    pole: new Vector3(0, 0, 1),
    end: new Quaternion(),
    contact: new Vector3(),
    contactW: 0,
    contactRot: new Quaternion(),
    contactRotW: 0,
  };
}

export function newPoseTarget(): PoseTarget {
  return {
    body: new Quaternion(),
    pivotOffset: new Vector3(),
    pivotBody: new Vector3(),
    pelvis: new Quaternion(),
    spine1: new Quaternion(),
    spine2: new Quaternion(),
    limbs: [newLimb(), newLimb(), newLimb(), newLimb()],
    headPitch: 0,
    lookW: 1,
  };
}

/** Reset to a neutral standing target so a layer only has to write what it cares about. */
export function clearPoseTarget(t: PoseTarget): void {
  t.body.identity();
  t.pivotOffset.set(0, 0, 0);
  t.pivotBody.set(0, 0, 0);
  t.pelvis.identity();
  t.spine1.identity();
  t.spine2.identity();
  for (const l of t.limbs) {
    l.goal.set(0, -0.5, 0);
    l.pole.set(0, 0, 1);
    l.end.identity();
    l.contact.set(0, 0, 0);
    l.contactW = 0;
    l.contactRot.identity();
    l.contactRotW = 0;
  }
  t.headPitch = 0;
  t.lookW = 1;
}

export function copyPoseTarget(a: PoseTarget, b: PoseTarget): void {
  b.body.copy(a.body);
  b.pivotOffset.copy(a.pivotOffset);
  b.pivotBody.copy(a.pivotBody);
  b.pelvis.copy(a.pelvis);
  b.spine1.copy(a.spine1);
  b.spine2.copy(a.spine2);
  for (let i = 0; i < 4; i++) {
    const x = a.limbs[i];
    const y = b.limbs[i];
    y.goal.copy(x.goal);
    y.pole.copy(x.pole);
    y.end.copy(x.end);
    y.contact.copy(x.contact);
    y.contactW = x.contactW;
    y.contactRot.copy(x.contactRot);
    y.contactRotW = x.contactRotW;
  }
  b.headPitch = a.headPitch;
  b.lookW = a.lookW;
}

/**
 * Weighted blending of pose targets: call `begin`, `add` each layer with its weight, then `end`.
 * Rotations are blended by incremental slerp, vectors by weighted sums; a contact point is the
 * average over the layers that have one, weighted by their contact weights.
 */
export class PoseBlender {
  readonly out = newPoseTarget();
  private total = 0;
  private readonly contactSum = [0, 0, 0, 0];
  private readonly contactRotSum = [0, 0, 0, 0];

  begin(): void {
    this.total = 0;
    clearPoseTarget(this.out);
    const o = this.out;
    o.pivotOffset.set(0, 0, 0);
    o.pivotBody.set(0, 0, 0);
    o.headPitch = 0;
    o.lookW = 0;
    for (let i = 0; i < 4; i++) {
      const l = o.limbs[i];
      l.goal.set(0, 0, 0);
      l.pole.set(0, 0, 0);
      this.contactSum[i] = 0;
      this.contactRotSum[i] = 0;
    }
  }

  add(t: PoseTarget, w: number): void {
    if (!(w > 1e-6)) return;
    const o = this.out;
    this.total += w;
    const k = w / this.total; // incremental slerp fraction
    if (this.total === w) {
      o.body.copy(t.body);
      o.pelvis.copy(t.pelvis);
      o.spine1.copy(t.spine1);
      o.spine2.copy(t.spine2);
    } else {
      slerpShort(o.body, t.body, k);
      slerpShort(o.pelvis, t.pelvis, k);
      slerpShort(o.spine1, t.spine1, k);
      slerpShort(o.spine2, t.spine2, k);
    }
    o.pivotOffset.addScaledVector(t.pivotOffset, w);
    o.pivotBody.addScaledVector(t.pivotBody, w);
    o.headPitch += t.headPitch * w;
    o.lookW += t.lookW * w;
    for (let i = 0; i < 4; i++) {
      const a = t.limbs[i];
      const b = o.limbs[i];
      b.goal.addScaledVector(a.goal, w);
      b.pole.addScaledVector(a.pole, w);
      if (this.total === w) b.end.copy(a.end);
      else slerpShort(b.end, a.end, k);
      const cw = a.contactW * w;
      if (cw > 1e-6) {
        this.contactSum[i] += cw;
        b.contact.lerp(a.contact, cw / this.contactSum[i]);
        b.contactW += cw;
      }
      const rw = a.contactRotW * w;
      if (rw > 1e-6) {
        this.contactRotSum[i] += rw;
        if (this.contactRotSum[i] === rw) b.contactRot.copy(a.contactRot);
        else slerpShort(b.contactRot, a.contactRot, rw / this.contactRotSum[i]);
        b.contactRotW += rw;
      }
    }
  }

  end(): PoseTarget {
    const o = this.out;
    const s = this.total > 1e-9 ? 1 / this.total : 0;
    o.pivotOffset.multiplyScalar(s);
    o.pivotBody.multiplyScalar(s);
    o.headPitch *= s;
    o.lookW *= s;
    for (const l of o.limbs) {
      l.goal.multiplyScalar(s);
      l.pole.multiplyScalar(s);
      l.contactW *= s;
      l.contactRotW *= s;
    }
    return o;
  }
}

/** Slerp `a` toward `b` by `t`, the short way round (quaternions q and −q are the same rotation). */
export function slerpShort(a: Quaternion, b: Quaternion, t: number): Quaternion {
  // three's slerp already flips to the short arc; this wrapper exists to document that reliance.
  return a.slerp(b, t);
}

const mx = new Matrix4();
const ax = new Vector3();
const ay = new Vector3();
const az = new Vector3();

/**
 * The rotation whose +Y axis is `y` and whose +Z axis is as close to `zHint` as possible. Falls back
 * to any perpendicular when the hint lies along `y`, so it never returns NaN.
 */
export function frameQ(y: Vector3, zHint: Vector3, out: Quaternion): Quaternion {
  ay.copy(y);
  if (!(ay.lengthSq() > 1e-12) || !Number.isFinite(ay.x + ay.y + ay.z)) ay.set(0, 1, 0);
  ay.normalize();
  az.copy(zHint);
  if (!Number.isFinite(az.x + az.y + az.z)) az.set(0, 0, 1);
  az.addScaledVector(ay, -az.dot(ay));
  if (az.lengthSq() < 1e-10) {
    const x = Math.abs(ay.x), yy = Math.abs(ay.y), z = Math.abs(ay.z);
    if (z <= x && z <= yy) az.set(0, 0, 1);
    else if (x <= yy) az.set(1, 0, 0);
    else az.set(0, 1, 0);
    az.addScaledVector(ay, -az.dot(ay));
  }
  az.normalize();
  ax.crossVectors(ay, az);
  mx.makeBasis(ax, ay, az);
  return out.setFromRotationMatrix(mx);
}

/** Set a limb's free pose from left-side coordinates, mirrored across X for the right limbs. */
export function setLimb(l: LimbTarget, side: number, gx: number, gy: number, gz: number, px: number, py: number, pz: number): void {
  l.goal.set(gx * side, gy, gz);
  l.pole.set(px * side, py, pz);
}

/** Mix a limb's free goal and pole toward another pose by `t` (left-side coordinates, mirrored). */
export function mixLimb(l: LimbTarget, side: number, t: number, gx: number, gy: number, gz: number, px: number, py: number, pz: number): void {
  l.goal.x += (gx * side - l.goal.x) * t;
  l.goal.y += (gy - l.goal.y) * t;
  l.goal.z += (gz - l.goal.z) * t;
  l.pole.x += (px * side - l.pole.x) * t;
  l.pole.y += (py - l.pole.y) * t;
  l.pole.z += (pz - l.pole.z) * t;
}

/** A rotation from pitch (about +X, positive tips +Z down), yaw (about +Y) and roll (about +Z). */
export function rotXYZ(pitch: number, yaw: number, roll: number, out: Quaternion): Quaternion {
  // Yaw, then pitch, then roll, as intrinsic rotations ('YXZ'), written out to avoid an Euler object.
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2);
  const cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
  const cr = Math.cos(roll / 2), sr = Math.sin(roll / 2);
  // q = qy * qx * qz
  const x = cy * sp * cr + sy * cp * sr;
  const y = sy * cp * cr - cy * sp * sr;
  const z = cy * cp * sr - sy * sp * cr;
  const w = cy * cp * cr + sy * sp * sr;
  return out.set(x, y, z, w);
}
