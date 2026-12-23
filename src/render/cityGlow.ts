/**
 * A small map of the city from above that every surface is lit by (`shaders/light.ts`):
 * - **the street lamps' light** (and anyone else's who hangs a light over the street: `addLights`),
 *   as it lies on the ground: pools under the lamps, by night;
 * - **how high the roofs stand** round about, so a deep street sees a strip of sky and a roof all of it.
 *
 * A second one beside it (`roofs`) holds the light of whatever shines on the roofs, and how high the floor is that it
 * lies on: strings of bulbs, lamps by doors, letters. Few parts of the chart have two roofs over them.
 *
 * Thousands of lamps cost one texture lookup this way, on every tier. The map is worked out on the main
 * thread a few milliseconds a frame once the city is there (and again when lights are added), so
 * nothing waits for it.
 */
import * as THREE from 'three';
import { CITY_MAP_HALF, CITY_MAP_HEIGHT, ROOF_MAP_HEIGHT } from './shaders/light';

/** Texels a side: two metres each. */
const SIZE = 640;
/**
 * What the map's light never quite reaches (1 = as bright as a white wall in open shade by day). A lamp, two
 * shop windows and a screen over the same metres of asphalt add up, but the eye gives way: under all of them
 * a street is still a dark one.
 */
export const GLOW_MOST = 1.7;
/** Main-thread time a frame while it is being made (ms). */
const SLICE_MS = 2.5;

/** A light over the ground, in chart metres. */
export interface GlowLight {
  x: number;
  z: number;
  /** How high it hangs (m): the higher, the wider and fainter its pool. */
  height: number;
  /** Its light right under it (linear): a street lamp has about 1, of which the streets show their share (`uCityOn.z`). */
  color: readonly [number, number, number];
  /** It stands on a roof this high (m), `height` over that: it lights what is up there, and not the street. */
  floor?: number;
}

/** A building's footprint and roof: `matrix` takes its own metres (x, z) to the chart. */
export interface RoofBox {
  /** Corners in chart metres. */
  corners: readonly (readonly [number, number])[];
  height: number;
}

export class CityGlow {
  readonly texture: THREE.DataTexture;
  /** The light on the roofs, and in alpha how high the floors are that it lies on. */
  readonly roofTexture: THREE.DataTexture;
  private readonly data = new Uint8Array(SIZE * SIZE * 4);
  private readonly roofData = new Uint8Array(SIZE * SIZE * 4);
  private readonly lights: GlowLight[] = [];
  private roofs: RoofBox[] = [];
  private work: Generator<void> | null = null;
  /** Milliseconds spent, for the load's accounts. */
  ms = 0;
  ready = false;

  constructor() {
    const map = (data: Uint8Array<ArrayBuffer>, name: string): THREE.DataTexture => {
      const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.name = name;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.needsUpdate = true;
      return t;
    };
    this.texture = map(this.data, 'city-glow');
    this.roofTexture = map(this.roofData, 'roof-glow');
  }

  /** Hang more lights over the streets (shop fronts, neon). The map takes them in over the next frames. */
  addLights(lights: Iterable<GlowLight>): void {
    for (const l of lights) this.lights.push(l);
    this.work = this.make();
  }

  setRoofs(roofs: RoofBox[]): void {
    this.roofs = roofs;
    this.work = this.make();
  }

  /** Get on with it for a couple of milliseconds; call every frame. */
  step(): void {
    if (!this.work) return;
    const t0 = performance.now();
    while (performance.now() - t0 < SLICE_MS) {
      if (this.work.next().done) {
        this.work = null;
        this.texture.needsUpdate = this.roofTexture.needsUpdate = true;
        this.ready = true;
        break;
      }
    }
    this.ms += performance.now() - t0;
  }

  /** All of it at once (tests, photographs). */
  finish(): void {
    while (this.work) this.step();
  }

  /** How high the roofs stand about a point of the chart (m), as the shaders see it. */
  heightAt(x: number, z: number): number {
    const i = Math.round(((x + CITY_MAP_HALF) * SIZE) / (2 * CITY_MAP_HALF) - 0.5);
    const j = Math.round(((z + CITY_MAP_HALF) * SIZE) / (2 * CITY_MAP_HALF) - 0.5);
    if (i < 0 || j < 0 || i >= SIZE || j >= SIZE) return 0;
    return (this.data[(i + j * SIZE) * 4 + 3] / 255) * CITY_MAP_HEIGHT;
  }

  private *make(): Generator<void> {
    const n = SIZE;
    const metre = n / (2 * CITY_MAP_HALF);
    const street = new Float32Array(n * n * 3), above = new Float32Array(n * n * 3), floors = new Float32Array(n * n);
    let count = 0;
    for (const l of this.lights) {
      const cx = (l.x + CITY_MAP_HALF) * metre - 0.5;
      const cz = (l.z + CITY_MAP_HALF) * metre - 0.5;
      const up = l.floor !== undefined, light = up ? above : street;
      const h = Math.max(l.height, up ? 1.8 : 2.5) * metre;
      // Beyond four times its height a lamp gives nothing worth having: fade it out by there.
      const r = h * 4;
      const x0 = Math.max(0, Math.ceil(cx - r)), x1 = Math.min(n - 1, Math.floor(cx + r));
      const z0 = Math.max(0, Math.ceil(cz - r)), z1 = Math.min(n - 1, Math.floor(cz + r));
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const d2 = ((x - cx) * (x - cx) + (z - cz) * (z - cz)) / (h * h);
          if (d2 >= 16) continue;
          const fade = 1 - d2 / 16;
          const v = (fade * fade) / ((1 + d2) * Math.sqrt(1 + d2));
          const o = (x + z * n) * 3;
          // Where the light of two roofs meets, the floor is the one's that gives more of it.
          if (up && l.color[0] * v >= light[o]) floors[x + z * n] = l.floor!;
          light[o] += l.color[0] * v;
          light[o + 1] += l.color[1] * v;
          light[o + 2] += l.color[2] * v;
        }
      }
      if (++count % 40 === 0) yield;
    }
    yield;
    // Roofs: the footprints filled in, then spread over the streets beside them.
    let a = new Float32Array(n * n);
    let b = new Float32Array(n * n);
    count = 0;
    for (const roof of this.roofs) {
      fill(a, n, metre, roof);
      if (++count % 60 === 0) yield;
    }
    for (let pass = 0; pass < 3; pass++) {
      for (const across of [true, false]) {
        for (let row = 0; row < n; row++) {
          spread(a, b, n, row, 5, across);
          if (row % 160 === 159) yield;
        }
        [a, b] = [b, a];
      }
    }
    for (const [out, light, heights, most] of [[this.data, street, a, CITY_MAP_HEIGHT], [this.roofData, above, floors, ROOF_MAP_HEIGHT]] as const) {
      for (let i = 0; i < n * n; i++) {
        // (All three colours by as much: many warm lamps are no whiter than one.)
        const o = i * 3, sum = Math.max(light[o], light[o + 1], light[o + 2]) / GLOW_MOST;
        const share = 1 / Math.sqrt(1 + sum * sum);
        for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(255 * Math.sqrt((light[o + k] * share) / GLOW_MOST));
        out[i * 4 + 3] = Math.round(255 * Math.min(1, heights[i] / most));
        if (i % 60000 === 59999) yield;
      }
    }
  }

  dispose(): void {
    this.texture.dispose();
    this.roofTexture.dispose();
    this.work = null;
  }
}

/** A convex footprint filled with its height (the higher of two stays). */
function fill(a: Float32Array, n: number, metre: number, roof: RoofBox): void {
  const P = roof.corners;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of P) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const at = (v: number) => (v + CITY_MAP_HALF) * metre - 0.5;
  for (let z = Math.max(0, Math.ceil(at(z0))); z <= Math.min(n - 1, at(z1)); z++) {
    for (let x = Math.max(0, Math.ceil(at(x0))); x <= Math.min(n - 1, at(x1)); x++) {
      const px = (x + 0.5) / metre - CITY_MAP_HALF, pz = (z + 0.5) / metre - CITY_MAP_HALF;
      let side = 0;
      let inside = true;
      for (let i = 0; i < P.length && inside; i++) {
        const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length];
        const c = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
        if (side === 0) side = Math.sign(c);
        else if (c * side < 0) inside = false;
      }
      if (inside) a[x + z * n] = Math.max(a[x + z * n], roof.height);
    }
  }
}

/** One row (or column) of a running mean over 2r + 1 texels. */
function spread(a: Float32Array, b: Float32Array, n: number, row: number, r: number, across: boolean): void {
  const at = (i: number) => (across ? i + row * n : row + i * n);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += a[at(Math.min(n - 1, Math.max(0, i)))];
  for (let i = 0; i < n; i++) {
    b[at(i)] = sum / (2 * r + 1);
    sum += a[at(Math.min(n - 1, i + r + 1))] - a[at(Math.max(0, i - r))];
  }
}
