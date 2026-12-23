/**
 * Many toys of many shapes in one draw call: three's BatchedMesh with its bookkeeping replaced by
 * what the living city needs, all of it in flat arrays and none of it allocating.
 *
 * - **Shapes** have up to three versions (close up, across the street, down the road); which one an
 *   instance is drawn with is decided per camera while drawing, by its distance.
 * - **Culling** per camera: the view's planes, the planet's own horizon (a car 200 m off stands behind
 *   the curve of the ground), and things too small to see. The sun's cascade gets the versions one
 *   step simpler, and only what stands near enough for its shadow to be seen.
 * - **The look** of an instance is five texels of a float texture: paint, lamps, pose, lean, limbs.
 *
 * Instances are placed by their frame (left, up, forward) and a position, the frame every model is
 * built in. Slots are the owner's to hand out: 0 … capacity − 1.
 */
import * as THREE from 'three';
import { createToyMaterial, LOOK_ROW, LOOK_TEXELS } from './toyMaterial';

/** Offsets into an instance's look (floats). */
export const LOOK = {
  paint: 0,
  livery: 3,
  head: 4,
  tail: 5,
  left: 6,
  right: 7,
  spin: 8,
  steer: 9,
  lid: 10,
  plate: 11,
  roll: 12,
  pitch: 13,
  heave: 14,
  beacon: 15,
  limb: 16,
  wave: 17,
  turn: 18,
  window: 19,
  size: LOOK_TEXELS * 4,
} as const;

interface Shape {
  /** First index and index count of each version; missing ones repeat the one before. */
  start: number[];
  count: number[];
  /** Bounding sphere of the closest version, model frame. */
  x: number;
  y: number;
  z: number;
  r: number;
  /** The batch's distances, squared, count this many times for it. */
  reach2: number;
}

/** What a BatchedMesh keeps to itself and this one has to fill in. */
interface Insides {
  _matricesTexture: THREE.DataTexture;
  _indirectTexture: THREE.DataTexture;
  _multiDrawStarts: Int32Array;
  _multiDrawCounts: Int32Array;
  _multiDrawCount: number;
  _geometryInfo: { start: number; count: number }[];
}

export interface ToyBatchOptions {
  instances: number;
  vertices: number;
  indices: number;
  atlas: THREE.Texture;
  /** Farther than this from the camera (m) the second version is drawn, and the third. */
  mid?: number;
  far?: number;
  /** Shadows are cast by instances this near the camera (m); 0: none. */
  shadow?: number;
  /** Not drawn when their radius is a smaller share of their distance than this. */
  smallest?: number;
  /** Radius the ground hides things behind (m). */
  ground: number;
}

const planes = new Float64Array(24);
const M = new THREE.Matrix4();
const L = new THREE.Matrix4();

export class ToyBatch extends THREE.BatchedMesh {
  readonly look: Float32Array;
  /** Column-major 4×4 matrices, as the shader reads them. */
  readonly matrices: Float32Array;
  mid: number;
  far: number;
  shadow: number;
  /** What the main camera drew last. */
  readonly drawn = { instances: 0, triangles: 0 };
  private readonly lookTexture: THREE.DataTexture;
  private readonly shapes: Shape[] = [];
  private readonly shapeOf: Int16Array;
  private readonly centre: Float32Array;
  private readonly radius: Float32Array;
  private readonly smallest: number;
  private readonly ground: number;
  private readonly inside: Insides;
  /** One past the last slot in use. */
  private top = 0;
  /** Where the main camera was, batch frame: shadows are for what it sees. */
  private readonly eye = { x: 0, y: 0, z: 0 };
  private moved = false;
  private changed = false;

  constructor(name: string, o: ToyBatchOptions) {
    const rows = Math.ceil(o.instances / LOOK_ROW);
    const look = new Float32Array(rows * LOOK_ROW * LOOK_TEXELS * 4);
    const texture = new THREE.DataTexture(look, LOOK_ROW * LOOK_TEXELS, rows, THREE.RGBAFormat, THREE.FloatType);
    super(o.instances, o.vertices, o.indices, createToyMaterial(texture, o.atlas, name));
    this.name = name;
    this.look = look;
    this.lookTexture = texture;
    texture.needsUpdate = true;
    this.inside = this as unknown as Insides;
    this.matrices = this.inside._matricesTexture.image.data as Float32Array;
    this.shapeOf = new Int16Array(o.instances).fill(-1);
    this.centre = new Float32Array(o.instances * 3);
    this.radius = new Float32Array(o.instances);
    this.mid = o.mid ?? 42;
    this.far = o.far ?? 105;
    this.shadow = o.shadow ?? 110;
    this.smallest = o.smallest ?? 0.0022;
    this.ground = o.ground;
    this.sortObjects = false;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
    this.castShadow = this.shadow > 0;
    if (this.shadow <= 0) this.userData.castShadow = false;
    this.raycast = () => {};
    // The attributes exist from the first geometry on, and the program is compiled for them: so a
    // speck of nothing goes in before the first model is ready.
    this.addGeometry(speck());
  }

  /**
   * Takes a shape's versions in, closest first; returns its number. `reach` stretches the batch's
   * distances (versions, shadow) for something much larger than the rest: a blimp among pigeons.
   */
  addShape(versions: readonly THREE.BufferGeometry[], reach = 1): number {
    const start: number[] = [];
    const count: number[] = [];
    for (const g of versions) {
      const info = this.inside._geometryInfo[this.addGeometry(g)];
      start.push(info.start);
      count.push(info.count);
    }
    while (start.length < 3) {
      start.push(start[start.length - 1]);
      count.push(count[count.length - 1]);
    }
    const s = versions[0].boundingSphere!;
    this.shapes.push({ start, count, x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius, reach2: reach * reach });
    return this.shapes.length - 1;
  }

  /** Which shape a slot shows; −1 hides it. */
  show(slot: number, shape: number): void {
    if (this.shapeOf[slot] === shape) return;
    this.shapeOf[slot] = shape;
    if (slot >= this.top) this.top = slot + 1;
    // The matrix was written for another shape's sphere.
    if (shape >= 0) this.measure(slot);
  }

  shown(slot: number): number {
    return this.shapeOf[slot];
  }

  /** Places a slot: position, and the frame's axes (unit), scaled by `s`. */
  place(slot: number, px: number, py: number, pz: number, lx: number, ly: number, lz: number, ux: number, uy: number, uz: number, fx: number, fy: number, fz: number, s = 1): void {
    const m = this.matrices;
    const i = slot * 16;
    m[i] = lx * s;
    m[i + 1] = ly * s;
    m[i + 2] = lz * s;
    m[i + 4] = ux * s;
    m[i + 5] = uy * s;
    m[i + 6] = uz * s;
    m[i + 8] = fx * s;
    m[i + 9] = fy * s;
    m[i + 10] = fz * s;
    m[i + 12] = px;
    m[i + 13] = py;
    m[i + 14] = pz;
    m[i + 15] = 1;
    this.radius[slot] = s;
    this.moved = true;
    if (this.shapeOf[slot] >= 0) this.measure(slot);
  }

  private measure(slot: number): void {
    const s = this.shapes[this.shapeOf[slot]];
    const m = this.matrices;
    const i = slot * 16;
    this.centre[slot * 3] = m[i] * s.x + m[i + 4] * s.y + m[i + 8] * s.z + m[i + 12];
    this.centre[slot * 3 + 1] = m[i + 1] * s.x + m[i + 5] * s.y + m[i + 9] * s.z + m[i + 13];
    this.centre[slot * 3 + 2] = m[i + 2] * s.x + m[i + 6] * s.y + m[i + 10] * s.z + m[i + 14];
    this.radius[slot] = s.r * Math.sqrt(m[i] * m[i] + m[i + 1] * m[i + 1] + m[i + 2] * m[i + 2]);
  }

  /** Call after writing to `look`. */
  touch(): void {
    this.changed = true;
  }

  /** Once a frame, after the changes: hands them to the GPU. */
  commit(): void {
    if (this.moved) this.inside._matricesTexture.needsUpdate = true;
    if (this.changed) this.lookTexture.needsUpdate = true;
    this.moved = this.changed = false;
  }

  override onBeforeRender(_renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera, geometry: THREE.BufferGeometry): void {
    const main = (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
    const eye = this.eye;
    if (main) {
      // The camera in the batch's own frame (metres).
      const e = camera.matrixWorld.elements;
      const w = L.copy(this.matrixWorld).invert().elements;
      eye.x = w[0] * e[12] + w[4] * e[13] + w[8] * e[14] + w[12];
      eye.y = w[1] * e[12] + w[5] * e[13] + w[9] * e[14] + w[13];
      eye.z = w[2] * e[12] + w[6] * e[13] + w[10] * e[14] + w[14];
    }
    const { x: ex, y: ey, z: ez } = eye;
    M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld);
    this.cutPlanes(M.elements);
    const bytes = geometry.getIndex()!.array.BYTES_PER_ELEMENT;
    const starts = this.inside._multiDrawStarts;
    const counts = this.inside._multiDrawCounts;
    const ids = this.inside._indirectTexture.image.data as Uint32Array;
    const horizon = ex * ex + ey * ey + ez * ez - this.ground * this.ground;
    const shadow2 = this.shadow * this.shadow;
    const mid2 = this.mid * this.mid;
    const far2 = this.far * this.far;
    const tiny2 = this.smallest * this.smallest;
    const ground2 = this.ground * this.ground;
    let n = 0;
    let indices = 0;
    for (let i = 0; i < this.top; i++) {
      const shape = this.shapeOf[i];
      if (shape < 0) continue;
      const x = this.centre[i * 3], y = this.centre[i * 3 + 1], z = this.centre[i * 3 + 2];
      const r = this.radius[i];
      const dx = x - ex, dy = y - ey, dz = z - ez;
      const d2 = dx * dx + dy * dy + dz * dz;
      const s = this.shapes[shape];
      if (main) {
        if (r * r < tiny2 * d2) continue;
        // Behind the curve of the ground: below the line that grazes it, and beyond where it does. The
        // ground is taken a radius lower than it is, so that what still sticks out counts as seen.
        // (Boats lie lower than the city, and the sea between hides nothing.)
        if (horizon > 0 && x * x + y * y + z * z > ground2) {
          const down = -(dx * ex + dy * ey + dz * ez);
          const low = horizon + 2 * this.ground * r;
          if (down > low && down * down > low * d2) continue;
        }
      } else if (d2 > shadow2 * s.reach2) continue;
      let out = false;
      for (let p = 0; p < 24; p += 4) {
        if (planes[p] * x + planes[p + 1] * y + planes[p + 2] * z + planes[p + 3] < -r) {
          out = true;
          break;
        }
      }
      if (out) continue;
      const near = d2 < mid2 * s.reach2 ? 0 : d2 < far2 * s.reach2 ? 1 : 2;
      const v = main ? near : Math.min(2, near + 1);
      starts[n] = s.start[v] * bytes;
      counts[n] = s.count[v];
      indices += s.count[v];
      ids[n++] = i;
    }
    this.inside._indirectTexture.needsUpdate = true;
    this.inside._multiDrawCount = n;
    if (main) {
      this.drawn.instances = n;
      this.drawn.triangles = indices / 3;
    }
  }

  /** The view's six planes in the batch's frame, normals inwards and of unit length. */
  private cutPlanes(e: ArrayLike<number>): void {
    for (let p = 0; p < 6; p++) {
      const row = p >> 1;
      const sign = p % 2 === 0 ? 1 : -1;
      const a = e[3] + sign * e[row], b = e[7] + sign * e[4 + row], c = e[11] + sign * e[8 + row], d = e[15] + sign * e[12 + row];
      const l = 1 / (Math.sqrt(a * a + b * b + c * c) || 1);
      planes[p * 4] = a * l;
      planes[p * 4 + 1] = b * l;
      planes[p * 4 + 2] = c * l;
      planes[p * 4 + 3] = d * l;
    }
  }

  override dispose(): this {
    super.dispose();
    this.lookTexture.dispose();
    (this.material as THREE.Material).dispose();
    return this;
  }
}

/** One triangle with no area, in the toys' vertex format. */
function speck(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(12), 4, true));
  g.setAttribute('aTint', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
  g.setAttribute('aPart', new THREE.BufferAttribute(new Uint8Array(12), 4, false));
  g.setAttribute('aPivot', new THREE.BufferAttribute(new Int16Array(12), 4, true));
  g.setAttribute('aUv', new THREE.BufferAttribute(new Uint16Array(6), 2, true));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2]), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
  return g;
}

/**
 * Builds a thing in its three versions and hands them to the batch, a step at a time. The coarse ones
 * first: by the time it comes to the big one the code has warmed up, which makes the longest step a
 * fraction of what it would be.
 */
export function* layShape(batch: ToyBatch, make: (detail: number) => THREE.BufferGeometry, reach = 1): Generator<void, number> {
  const versions: THREE.BufferGeometry[] = [];
  for (const detail of [2, 1, 0]) {
    versions.unshift(make(detail));
    yield;
  }
  const shape = batch.addShape(versions, reach);
  yield;
  return shape;
}
