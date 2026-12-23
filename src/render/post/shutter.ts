/**
 * The camera's shutter (`LookState.motionBlur`): where the picture was looking a moment ago, and for how
 * much of the way from there to here it was exposed.
 *
 * It is open for a fixed time, however long a frame takes: on a phone that has dropped to twenty frames
 * a second the streets streak as far as they do at sixty, and not three times as far just when a clear
 * picture is needed most. It is stepped with the game, drawn or not: after a run-up that nobody saw (the
 * harness's `ff`, the film camera) a picture has the streaks of its last step, not of all of them. And
 * where the view jumps (a cut, a teleport, a wall that sends the camera in, a phone turned round) there was
 * no way from there to here, so there are none at all.
 */
import * as THREE from 'three';

/** How long it is open at `motionBlur` 1 (s): 180 degrees of a film's thirty frames a second. */
export const EXPOSURE = 1 / 60;

/**
 * How far from where its own movement was taking it the view may end up in one step: metres (and more from
 * high up, where a metre is nothing), radians, degrees of lens; and what a hard push may add (each s²).
 */
const METRES = 1.5;
const PUSH = 500;
const RADIANS = 0.32;
const WHIRL = 45;
const LENS = 5;
/** The first step after a jump has no movement to go by: anything the game can do is believed (each s). */
const FASTEST = 260;
const DIZZIEST = 20;

export class Shutter {
  /** World → clip as it was a step ago. */
  readonly last = new THREE.Matrix4();
  /** The view has jumped in this step. */
  jumped = true;
  /** It has jumped since the last picture (whoever draws one says so with `drawn`). */
  cut = true;

  private readonly now = new THREE.Matrix4();
  private seconds = 1 / 60;
  private started = false;
  /** No movement to go by yet: the step before was a jump. */
  private fresh = true;
  // Where it stood and looked, and how both were changing (metres; per second).
  private readonly at = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  private readonly turn = new THREE.Vector3();
  private fov = 0;
  private aspect = 0;
  private readonly here = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  /** The view after another step of `seconds`; `metres` in a world unit, `height` metres over the ground. */
  step(camera: THREE.PerspectiveCamera, seconds: number, metres: number, height: number): void {
    const t = Math.max(seconds, 1 / 240);
    const m = camera.matrixWorld.elements;
    const { at, ahead, speed, turn, here, look, tmp } = this;
    here.set(m[12], m[13], m[14]).multiplyScalar(metres);
    look.set(-m[8], -m[9], -m[10]);
    const moved = tmp.copy(at).addScaledVector(speed, t).distanceTo(here);
    const turned = tmp.copy(ahead).addScaledVector(turn, t).normalize().distanceTo(look);
    // Asked this way round, a view that is no view (something in it is not a number) is a jump too, and so
    // is the way back from it: everything that is carried from frame to frame starts afresh there.
    const went =
      this.started &&
      moved <= METRES + 0.01 * Math.max(0, height) + PUSH * t * t + (this.fresh ? FASTEST * t : 0) &&
      turned <= RADIANS + WHIRL * t * t + (this.fresh ? DIZZIEST * t : 0) &&
      Math.abs(camera.fov - this.fov) <= LENS + 60 * t &&
      camera.aspect === this.aspect;
    this.jumped = !went;
    if (this.jumped) {
      this.cut = true;
      speed.set(0, 0, 0);
      turn.set(0, 0, 0);
    } else {
      speed.copy(here).sub(at).divideScalar(t);
      turn.copy(look).sub(ahead).divideScalar(t);
    }
    this.fresh = this.jumped;
    this.started = true;
    at.copy(here);
    ahead.copy(look);
    this.fov = camera.fov;
    this.aspect = camera.aspect;
    this.seconds = t;
    this.last.copy(this.now);
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.jumped) this.last.copy(this.now);
  }

  /** The share of the last step's movement that a picture shows. */
  open(motionBlur: number): number {
    return this.jumped ? 0 : Math.min(1, (Math.max(0, motionBlur) * EXPOSURE) / this.seconds);
  }

  /** A picture has been made: jumps count from here. */
  drawn(): void {
    this.cut = false;
  }
}
