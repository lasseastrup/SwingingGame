/**
 * The flow trail and the release ring (DESIGN §14), drawn as glowing ribbons in one batch.
 *
 * - **Trail**: at flow level 2 and up, a tapering ribbon through where the hero's body was over
 *   the last third of a second, gold at level 2 and hotter at level 3. It fades in and out with the
 *   level rather than popping.
 * - **Release ring**: a perfect release leaves a ring of light where it happened, square to the
 *   velocity, expanding and fading in under half a second. A slingshot launch leaves a bigger one.
 */
import * as THREE from 'three';
import { RibbonBatch, linearRgb } from './ribbon';

const SAMPLES = 48;
const RING_SEGMENTS = 48;

interface Ring {
  active: boolean;
  readonly centre: THREE.Vector3;
  readonly axis: THREE.Vector3;
  age: number;
  size: number;
}

const GOLD = linearRgb(0xffc94a);
const HOT = linearRgb(0xff7fd6);
const RING = linearRgb(0xfff6d8);

const u = new THREE.Vector3();
const w = new THREE.Vector3();

export class GlowEffects {
  readonly batch = new RibbonBatch({ name: 'fx-glow', core: 0.55, minPixels: 1.5, maxVertices: 1024, renderOrder: 5 });
  /** Ring buffer of trail samples: x, y, z, time. */
  private readonly samples = new Float32Array(SAMPLES * 4);
  private head = 0;
  private count = 0;
  private time = 0;
  private strength = 0;
  private heat = 0;
  private readonly rings: Ring[] = [];
  /** Shorter trail and smaller rings (reduce motion). */
  calm = false;

  constructor() {
    for (let i = 0; i < 3; i++) this.rings.push({ active: false, centre: new THREE.Vector3(), axis: new THREE.Vector3(1, 0, 0), age: 0, size: 1 });
  }

  /** A ring at `at`, square to `dir`; `size` 1 for a perfect release, larger for a slingshot. */
  ring(at: THREE.Vector3, dir: THREE.Vector3, size = 1): void {
    let r = this.rings[0];
    for (const c of this.rings) {
      if (!c.active) {
        r = c;
        break;
      }
      if (c.age > r.age) r = c;
    }
    r.active = true;
    r.centre.copy(at);
    r.axis.copy(dir).normalize();
    r.age = 0;
    r.size = size;
  }

  reset(): void {
    this.count = 0;
    this.strength = 0;
    for (const r of this.rings) r.active = false;
  }

  /** `point`: where the trail comes from (the hero's body); `flowLevel` 0–3. */
  update(point: THREE.Vector3, flowLevel: number, dt: number): void {
    this.time += dt;
    // Trail strength follows the flow level: on at 2, hotter at 3.
    const want = flowLevel >= 2 ? 1 : 0;
    this.strength += (want - this.strength) * Math.min(1, dt * 4);
    this.heat += ((flowLevel >= 3 ? 1 : 0) - this.heat) * Math.min(1, dt * 3);
    // Sample at most every 1/90 s, so the trail's shape does not depend on the frame rate.
    const last = this.count > 0 ? this.samples[((this.head - 1 + SAMPLES) % SAMPLES) * 4 + 3] : -1;
    if (this.count === 0 || this.time - last >= 1 / 90) {
      const k = this.head * 4;
      this.samples[k] = point.x;
      this.samples[k + 1] = point.y;
      this.samples[k + 2] = point.z;
      this.samples[k + 3] = this.time;
      this.head = (this.head + 1) % SAMPLES;
      this.count = Math.min(SAMPLES, this.count + 1);
    } else {
      // Keep the newest sample glued to the body between samples.
      const k = ((this.head - 1 + SAMPLES) % SAMPLES) * 4;
      this.samples[k] = point.x;
      this.samples[k + 1] = point.y;
      this.samples[k + 2] = point.z;
    }
    const b = this.batch;
    b.begin();
    if (this.strength > 0.01) this.drawTrail();
    for (const r of this.rings) this.drawRing(r, dt);
    b.end();
  }

  dispose(): void {
    this.batch.dispose();
  }

  private drawTrail(): void {
    const length = this.calm ? 0.18 : 0.34;
    const b = this.batch;
    const r = GOLD[0] + (HOT[0] - GOLD[0]) * this.heat;
    const g = GOLD[1] + (HOT[1] - GOLD[1]) * this.heat;
    const bl = GOLD[2] + (HOT[2] - GOLD[2]) * this.heat;
    b.beginStrip();
    for (let n = 0; n < this.count; n++) {
      const k = ((this.head - 1 - n + SAMPLES * 2) % SAMPLES) * 4;
      const age = this.time - this.samples[k + 3];
      if (age > length) break;
      const t = age / length;
      const width = (0.5 + 0.15 * this.heat) * (1 - t);
      const alpha = 0.55 * this.strength * (1 - t) * (1 - t);
      b.point(this.samples[k], this.samples[k + 1], this.samples[k + 2], width, r, g, bl, alpha);
    }
    b.endStrip();
  }

  private drawRing(ring: Ring, dt: number): void {
    if (!ring.active) return;
    ring.age += dt;
    const life = 0.45;
    const t = ring.age / life;
    if (t >= 1) {
      ring.active = false;
      return;
    }
    const ease = 1 - (1 - t) * (1 - t) * (1 - t);
    const scale = this.calm ? 0.6 : 1;
    const radius = (0.5 + 2.7 * ease) * ring.size * scale;
    const half = (0.2 - 0.12 * t) * ring.size * scale;
    const alpha = 0.9 * (1 - t) * (this.calm ? 0.6 : 1);
    // A frame in the ring's plane.
    u.set(1, 0, 0).addScaledVector(ring.axis, -ring.axis.x);
    if (u.lengthSq() < 1e-6) u.set(0, 1, 0).addScaledVector(ring.axis, -ring.axis.y);
    u.normalize();
    w.crossVectors(ring.axis, u);
    const b = this.batch;
    if (!b.fits(RING_SEGMENTS * 2)) return;
    const first = b.vertexCount;
    const c = ring.centre;
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const a = (i / RING_SEGMENTS) * Math.PI * 2;
      const cx = Math.cos(a);
      const sx = Math.sin(a);
      for (let side = -1; side <= 1; side += 2) {
        const rr = radius + side * half;
        b.vertex(c.x + (u.x * cx + w.x * sx) * rr, c.y + (u.y * cx + w.y * sx) * rr, c.z + (u.z * cx + w.z * sx) * rr, 0, 0, 0, side, 0, RING[0], RING[1], RING[2], alpha);
      }
    }
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const a0 = first + i * 2;
      const a1 = first + ((i + 1) % RING_SEGMENTS) * 2;
      b.tri(a0, a0 + 1, a1);
      b.tri(a0 + 1, a1 + 1, a1);
    }
  }
}
