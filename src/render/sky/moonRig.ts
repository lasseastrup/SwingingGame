/**
 * Where the Moon stands in the picture and how big it is (VISION §4). The dome draws it (`moon.ts`);
 * this says where: on its path over the city (`../sunClock.ts`), where the story points it
 * (`LookState.moonToward`), or, seen from space, beside the little planet it is so curious about.
 */
import * as THREE from 'three';

const DEG = Math.PI / 180;

/** The Moon's angular radius (radians) at a `moonSize` of 1 … 12, from the ground: 3° … 41°. At 0 there is none. */
export function moonRadius(size: number): number {
  return 3 * DEG * Math.pow(Math.max(size, 0), 1.05);
}
/** Seen from space it is not so near: 2.6° … 10°, half as wide as the planet. */
export function moonRadiusFromSpace(size: number): number {
  return 2.6 * DEG * Math.pow(Math.max(size, 0), 0.55);
}

/**
 * What the clouds leave open for the Moon (`uMoonWay`, moon.ts): nothing stands before a face, nor before
 * somebody who waves. A Moon of ordinary size gets half its radius of clear sky round it, and the clouds
 * are all there again at 2.6; one that fills the sky would sweep it empty that way, so there is a limit.
 *
 * @param air 1 at the ground … 0 in space, where the clouds are the planet's and stay.
 */
export function wayForMoon(radius: number, face: number, arms: number, air: number, out: THREE.Vector4): THREE.Vector4 {
  return out.set(
    Math.max(THREE.MathUtils.smoothstep(face, 0.2, 0.9), arms) * air,
    radius + Math.min(0.5 * radius, 8 * DEG),
    radius + Math.min(1.6 * radius, 20 * DEG),
    1 - 0.28 * arms,
  );
}

export class MoonRig {
  readonly dir = new THREE.Vector3(0, 1, 0);
  readonly right = new THREE.Vector3(1, 0, 0);
  readonly up = new THREE.Vector3(0, 0, 1);
  /** Angular radius (radians). */
  radius = moonRadius(1);
  private readonly from = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly led = new THREE.Vector3();

  /**
   * @param path astronomy's direction over the city
   * @param toward the story's, or null, and how far it has got there (0…1)
   * @param camera the view, `space` 0 (among the towers) … 1 (in orbit), and the planet's angular radius from it
   */
  update(path: THREE.Vector3, toward: { x: number; y: number; z: number } | null, led: number, size: number, camera: THREE.Camera, space: number, planetRadius: number): void {
    if (toward) this.led.set(toward.x, toward.y, toward.z).normalize();
    this.dir.copy(path);
    if (led > 0 && this.led.lengthSq() > 0.5) this.swing(this.dir, this.led, led);
    this.radius = moonRadius(size);
    level(this.tmp.copy(camera.position).normalize(), this.dir);
    if (space > 0) {
      // Behind the planet's shoulder, upper right, looking round it: the bigger, the farther out and the
      // lower it stands, so that its eyes stay in the picture.
      const far = moonRadiusFromSpace(size);
      this.radius = THREE.MathUtils.lerp(this.radius, far, space);
      const off = planetRadius + far * 0.5 + 1.6 * DEG;
      const m = camera.matrixWorld.elements;
      const a = (38 - 14 * THREE.MathUtils.smoothstep(size, 1, 12)) * DEG;
      const x = Math.sin(off) * Math.cos(a), y = Math.sin(off) * Math.sin(a), z = -Math.cos(off);
      this.from.set(m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z).normalize();
      this.swing(this.dir, this.from, space);
      this.tmp.lerp(this.from.set(m[4], m[5], m[6]), space);
    }
    this.up.copy(this.tmp).addScaledVector(this.dir, -this.tmp.dot(this.dir)).normalize();
    // Seen from below, right is where the direction and up say, not mirrored.
    this.right.crossVectors(this.dir, this.up);
  }

  /** Turn `a` toward `b` by `t` of the angle between them. */
  private swing(a: THREE.Vector3, b: THREE.Vector3, t: number): void {
    if (t >= 1) {
      a.copy(b);
      return;
    }
    this.turn.setFromUnitVectors(a, b);
    IDENTITY.identity().slerp(this.turn, t);
    a.applyQuaternion(IDENTITY).normalize();
  }
}

const NORTH = new THREE.Vector3(0, 1, 0);
const IDENTITY = new THREE.Quaternion();

/** Its head stays level for whoever is looking, which is what is `up` there: it is looking back. Straight overhead, north is up. */
function level(up: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
  const lean = THREE.MathUtils.smoothstep(Math.abs(dir.dot(up)), 0.985, 0.999);
  return up.multiplyScalar(1 - lean).addScaledVector(NORTH, lean);
}

/** Which way the top of its head is (a unit direction) for somebody at `eye` who sees it in the direction `dir`: a camera that wants to look it in the eye stands like that. */
export function moonUp(eye: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const d = new THREE.Vector3(dir.x, dir.y, dir.z).normalize();
  const up = level(new THREE.Vector3(eye.x, eye.y, eye.z).normalize(), d);
  up.addScaledVector(d, -up.dot(d)).normalize();
  return { x: up.x, y: up.y, z: up.z };
}
