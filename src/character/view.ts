/**
 * `CharacterView` (contracts/systems.ts): the procedural hero and their lines, posed every frame
 * from the simulation's snapshots. See index.ts for how the app creates and drives it.
 */
import * as THREE from 'three';
import type { CharacterView } from '../contracts/systems';
import type { GameEvent, Hand, PlayerSnapshot } from '../contracts/game';
import type { HeroPoints } from '../fx/points';
import { FrameState, isTeleport } from './frame';

export { isTeleport };
import { HeroLines } from './lines';
import { type HeroMeshes, SCARF_BONE0, buildHeroMeshes } from './model';
import { type PoseOptions, PoseSolver } from './pose';
import { J, JOINT_COUNT, SCARF_LINKS } from './rig';
import { Scarf, type ScarfColliders } from './scarf';

export type CharacterOptions = PoseOptions;

const knot = new THREE.Vector3();
const across = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const grip = [new THREE.Vector3(), new THREE.Vector3()];

export class HeroView implements CharacterView, HeroPoints {
  readonly root = new THREE.Group();
  readonly solver: PoseSolver;
  /** The interpolated simulation state of the last update. */
  readonly frame = new FrameState();
  readonly meshes: HeroMeshes;
  readonly scarf = new Scarf();
  readonly lines = new HeroLines();
  private readonly colliders: ScarfColliders = {
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    radius: 0.17,
    head: new THREE.Vector3(),
    headRadius: 0.16,
  };
  private lastPos = new THREE.Vector3();
  private first = true;

  constructor(options: CharacterOptions = {}) {
    this.root.name = 'hero';
    this.solver = new PoseSolver(options);
    this.meshes = buildHeroMeshes(this.root);
    this.root.add(this.lines.batch.mesh);
  }

  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number): void {
    const f = this.frame.set(prev, next, alpha);
    const teleport = this.first || isTeleport(f.position, this.lastPos, f.speed, dt);
    if (teleport) {
      this.solver.reset();
      this.lines.reset();
    }
    this.lastPos.copy(f.position);
    this.solver.update(f, dt);
    const { wp, wq } = this.solver;
    const bones = this.meshes.bones;
    for (let j = 0; j < JOINT_COUNT; j++) {
      bones[j].position.copy(wp[j]);
      bones[j].quaternion.copy(wq[j]);
    }

    // The scarf hangs from the back of the knot, on the chest bone.
    const chestQ = wq[J.spine2];
    knot.set(0, 0.215, -0.11).applyQuaternion(chestQ).add(wp[J.spine2]);
    across.set(1, 0, 0).applyQuaternion(chestQ);
    const col = this.colliders;
    col.a.copy(wp[J.pelvis]);
    col.b.set(0, 0.17, -0.01).applyQuaternion(chestQ).add(wp[J.spine2]);
    col.head.set(0, 0.118, 0.016).applyQuaternion(wq[J.head]).add(wp[J.head]);
    if (teleport) this.scarf.reset(knot, tmp.set(0, -1, 0).applyQuaternion(chestQ), tmp2.set(0, 0, -1).applyQuaternion(chestQ));
    this.scarf.update(knot, across, f.up, f.speed, dt, col);
    for (let k = 0; k <= SCARF_LINKS; k++) {
      const b = bones[SCARF_BONE0 + k];
      b.position.copy(this.scarf.points[k]);
      b.quaternion.copy(this.scarf.quats[k]);
    }

    this.solver.gripPoint('left', grip[0]);
    this.solver.gripPoint('right', grip[1]);
    this.lines.update(f, grip[0], grip[1], dt);
    this.first = false;
  }

  onEvent(e: GameEvent): void {
    this.solver.onEvent(e);
    this.lines.onEvent(e);
  }

  /** Where the line leaves a hand, in the root's frame (for effects at the hand). */
  gripPoint(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    return this.solver.gripPoint(hand, out);
  }

  get standHeight(): number {
    return this.solver.standHeight;
  }

  /** The middle of the body (spine1), in the root's frame. */
  bodyPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.solver.wp[J.spine1]);
  }

  /** A biped's wheels are its feet: both pairs answer with the foot on that side. */
  wheelPoint(side: Hand, _rear: boolean, out: THREE.Vector3): THREE.Vector3 {
    return this.footPoint(side, out);
  }

  /** Where a foot's sole is, in the root's frame (for dust and spray at the feet). */
  footPoint(foot: Hand, out: THREE.Vector3): THREE.Vector3 {
    const j = foot === 'left' ? J.ankleL : J.ankleR;
    return out.set(0, -0.085, 0.05).applyQuaternion(this.solver.wq[j]).add(this.solver.wp[j]);
  }

  /** Make the suit trim glow (0 by day … 1 at night, DESIGN §9.7). */
  setNightGlow(amount: number): void {
    (this.meshes.trimMaterial as THREE.MeshLambertMaterial).emissiveIntensity = Math.min(1, Math.max(0, amount)) * 1.2;
  }

  dispose(): void {
    this.meshes.suit.geometry.dispose();
    this.meshes.trim.geometry.dispose();
    (this.meshes.suit.material as THREE.Material).dispose();
    this.meshes.trimMaterial.dispose();
    this.meshes.skeleton.dispose();
    this.lines.dispose();
    this.root.removeFromParent();
  }
}

/** Create the hero. Add `view.root` to the game group (planet-local metres). */
export function createCharacterView(options: CharacterOptions = {}): HeroView {
  return new HeroView(options);
}
