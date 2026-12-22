/**
 * Where the Moon stands in the picture and how big it is (VISION §4). The dome draws it (`moon.ts`);
 * this says where: on its path over the city (`../sunClock.ts`), where the story points it
 * (`LookState.moonToward`), or, seen from space, beside the little planet it is so curious about.
 */
import * as THREE from 'three';

const DEG = Math.PI / 180;

/** The Moon's angular radius (radians) at a `moonSize` of 1 … 12, from the ground: 3° … 41°. */
export function moonRadius(size: number): number {
  return 3 * DEG * Math.pow(Math.max(size, 0.1), 1.05);
}
/** Seen from space it is not so near: 2.6° … 15°, still as wide as the planet. */
export function moonRadiusFromSpace(size: number): number {
  return 2.6 * DEG * Math.pow(Math.max(size, 0.1), 0.7);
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
   * @param cityUp the way up at the city's centre
   */
  update(path: THREE.Vector3, toward: { x: number; y: number; z: number } | null, led: number, size: number, camera: THREE.Camera, space: number, planetRadius: number, cityUp: THREE.Vector3): void {
    if (toward) this.led.set(toward.x, toward.y, toward.z).normalize();
    this.dir.copy(path);
    if (led > 0 && this.led.lengthSq() > 0.5) this.swing(this.dir, this.led, led);
    this.radius = moonRadius(size);
    // Its head stays level with the city's horizon; straight overhead, north is up.
    const lean = THREE.MathUtils.smoothstep(Math.abs(this.dir.dot(cityUp)), 0.9, 0.99);
    this.tmp.copy(cityUp).multiplyScalar(1 - lean).addScaledVector(NORTH, 0.05 + 0.95 * lean);
    if (space > 0) {
      // Behind the planet's shoulder, upper right, looking round it: the bigger, the farther out it must stand.
      const far = moonRadiusFromSpace(size);
      this.radius = THREE.MathUtils.lerp(this.radius, far, space);
      const off = planetRadius + far * 0.55 + 1.6 * DEG;
      const m = camera.matrixWorld.elements;
      const a = 38 * DEG;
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
