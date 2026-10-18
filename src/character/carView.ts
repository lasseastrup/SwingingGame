/**
 * `CharacterView` (contracts/systems.ts) for CAR WITH ARMS?: the cartoon car and its arms, posed
 * every frame from the simulation's snapshots (carPose.ts), and the points on it the effects emit
 * from (`HeroPoints`). See index.ts for how the app creates and drives it.
 *
 *   root ─ chassis (the car's frame: on the ground under its middle)
 *        │   ├ wheels (instanced: spin, steer, droop)
 *        │   └ body (leans, bobs and squashes about the axles)
 *        │       └ shell, eyes, face (pupils, mouth, teeth)
 *        └ arms (both arms and gloves, rebuilt each frame in the root's frame)
 */
import * as THREE from 'three';
import type { CharacterView } from '../contracts/systems';
import type { GameEvent, Hand, PlayerSnapshot } from '../contracts/game';
import type { HeroPoints } from '../fx/points';
import { type ArmOptions, CarArms } from './arms';
import { CAR, type CarMeshes, FACE, LIGHTS, buildCarMeshes } from './carModel';
import { CarPose, type CarPoseOptions } from './carPose';
import { FrameState, isTeleport } from './frame';

export interface CarOptions extends CarPoseOptions, ArmOptions {}

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const qa = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

export class CarView implements CharacterView, HeroPoints {
  readonly root = new THREE.Group();
  /** The interpolated simulation state of the last update. */
  readonly frame = new FrameState();
  readonly pose: CarPose;
  readonly arms: CarArms;
  readonly chassis = new THREE.Object3D();
  readonly body = new THREE.Object3D();
  readonly meshes: CarMeshes;
  private readonly shell = new THREE.Object3D();
  private readonly lastPos = new THREE.Vector3();
  private first = true;

  constructor(options: CarOptions = {}) {
    this.root.name = 'car';
    this.pose = new CarPose(options);
    this.arms = new CarArms(options);
    this.chassis.name = 'car-chassis';
    this.body.name = 'car-body-pivot';
    this.root.add(this.chassis, this.arms.mesh);
    this.chassis.add(this.body);
    this.body.add(this.shell);
    this.shell.position.set(0, -CAR.pivotY, 0);
    this.meshes = buildCarMeshes(this.shell, this.chassis);
  }

  get standHeight(): number {
    return this.pose.standHeight;
  }

  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number): void {
    const f = this.frame.set(prev, next, alpha);
    const teleport = this.first || isTeleport(f.position, this.lastPos, f.speed, dt);
    if (teleport) {
      this.pose.reset();
      this.arms.reset();
    }
    this.first = false;
    this.lastPos.copy(f.position);
    const pose = this.pose;
    pose.update(f, dt);

    this.chassis.position.copy(pose.carPos);
    this.chassis.quaternion.copy(pose.carQ);
    this.body.position.set(0, CAR.pivotY + pose.bodyLift, 0);
    this.body.quaternion.copy(pose.bodyQ);
    this.body.scale.copy(pose.bodyScale);
    this.writeWheels();
    this.writeFace();
    this.arms.update(f, pose, dt);
  }

  onEvent(e: GameEvent): void {
    if (e.type === 'respawned') {
      this.first = true;
      return;
    }
    this.pose.onEvent(e);
    this.arms.onEvent(e);
  }

  /** The eyes become lit headlights, and the tail lights glow, as night falls (0 by day … 1 at night). */
  setNightGlow(amount: number): void {
    const a = Number.isFinite(amount) ? Math.min(1, Math.max(0, amount)) : 0;
    (this.meshes.eyeMaterial as THREE.MeshLambertMaterial).emissiveIntensity = a * 1.6;
  }

  dispose(): void {
    for (const mesh of [this.meshes.body, this.meshes.wheels, this.meshes.eyes, this.meshes.face]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.arms.dispose();
    this.root.removeFromParent();
  }

  // --- HeroPoints ---------------------------------------------------------------------------------

  bodyPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.pose.centre);
  }

  wheelPoint(side: Hand, rear: boolean, out: THREE.Vector3): THREE.Vector3 {
    return this.pose.wheelContact(side, rear, out);
  }

  gripPoint(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    return this.arms.fistOf(hand, out);
  }

  exhaust(point: THREE.Vector3, dir: THREE.Vector3): void {
    point.copy(CAR.exhaust).applyMatrix4(this.pose.bodyMatrix);
    dir.copy(this.pose.forward).negate();
  }

  // -------------------------------------------------------------------------------------------

  private writeWheels(): void {
    const pose = this.pose;
    const wheels = this.meshes.wheels;
    for (let i = 0; i < 4; i++) {
      const left = i % 2 === 0;
      const front = i < 2;
      p.set(left ? CAR.wheelX : -CAR.wheelX, CAR.wheelRadius - pose.droop, front ? CAR.wheelZ : -CAR.wheelZ);
      // Right wheels are the left wheel turned about: their hubs face out, and they spin backwards.
      q.setFromAxisAngle(AXIS_Y, (front ? pose.steerAngle : 0) + (left ? 0 : Math.PI));
      const spin = front ? pose.spinFront : pose.spinRear;
      q.multiply(qa.setFromAxisAngle(AXIS_X, left ? spin : -spin));
      wheels.setMatrixAt(i, m.compose(p, q, s.set(1, 1, 1)));
    }
    wheels.instanceMatrix.needsUpdate = true;
  }

  private writeFace(): void {
    const pose = this.pose;
    const eyes = this.meshes.eyes;
    const face = this.meshes.face;
    const open = 1 - 0.92 * pose.blink;
    const r = CAR.eyeRadius;
    const d = CAR.eyeDepth;
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      const ex = side * CAR.eye.x;
      eyes.setMatrixAt(k === 0 ? LIGHTS.eyeL : LIGHTS.eyeR, m.compose(p.set(ex, CAR.eye.y, CAR.eye.z), q.identity(), s.set(r, r * open, d)));
      // The pupil on the eye's dome, turned the way it looks.
      const yaw = pose.look.x * 0.62;
      const pitch = pose.look.y * 0.55;
      const cp = Math.cos(pitch);
      p.set(ex + r * 0.97 * Math.sin(yaw) * cp, CAR.eye.y + r * 0.97 * Math.sin(pitch) * open, CAR.eye.z + d * Math.cos(yaw) * cp);
      q.setFromAxisAngle(AXIS_Y, yaw * 1.2).multiply(qa.setFromAxisAngle(AXIS_X, -pitch * 1.2));
      face.setMatrixAt(k === 0 ? FACE.pupilL : FACE.pupilR, m.compose(p, q, s.set(0.056, 0.062 * open, 0.022)));
    }
    // The mouth opens downward from its top edge; the teeth hang from that edge.
    const mo = pose.mouth;
    const hy = 0.055 + 0.05 * mo;
    const top = CAR.mouth.y + 0.075;
    face.setMatrixAt(FACE.mouth, m.compose(p.set(0, top - hy, CAR.mouth.z), q.identity(), s.set(0.135 + 0.03 * mo, hy, 0.026)));
    for (let k = 0; k < 2; k++) {
      p.set(k === 0 ? 0.052 : -0.052, top - 0.026, CAR.mouth.z + 0.014);
      face.setMatrixAt(k === 0 ? FACE.toothL : FACE.toothR, m.compose(p, q.identity(), s.set(0.05, 0.036, 0.016)));
    }
    eyes.instanceMatrix.needsUpdate = true;
    face.instanceMatrix.needsUpdate = true;
  }
}

/** Create the car. Add `view.root` to the game group (planet-local metres). */
export function createCarView(options: CarOptions = {}): CarView {
  return new CarView(options);
}
