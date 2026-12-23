/**
 * What bends: the longest arm in the world, and the air dancers on the roofs. Tubes along curves, all
 * in one mesh, written anew in every frame that has any. Rubber and cloth are matt: the lit material
 * does for both.
 */
import * as THREE from 'three';
import type { Vec3 } from '../../contracts/world';
import { createLitMaterial } from '../../render/litMaterial';

const MAX_VERTICES = 9000;

export class Hoses {
  readonly mesh: THREE.Mesh;
  private readonly position = new Float32Array(MAX_VERTICES * 3);
  private readonly normal = new Float32Array(MAX_VERTICES * 3);
  private readonly color = new Float32Array(MAX_VERTICES * 3);
  private readonly index = new Uint16Array(MAX_VERTICES * 6);
  private readonly geometry = new THREE.BufferGeometry();
  private vertices = 0;
  private indices = 0;
  private shown = 0;

  constructor() {
    for (const [name, data] of [['position', this.position], ['normal', this.normal], ['color', this.color]] as const) {
      const a = new THREE.BufferAttribute(data, 3);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute(name, a);
    }
    const i = new THREE.BufferAttribute(this.index, 1);
    i.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setIndex(i);
    this.mesh = new THREE.Mesh(this.geometry, createLitMaterial({ name: 'hoses', vertexColors: true }));
    this.mesh.name = 'hoses';
    // One mesh for tubes wherever they are: always drawn, when there are any.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.raycast = () => {};
  }

  begin(): void {
    this.vertices = this.indices = 0;
  }

  /**
   * A tube along `n` points of `path` (planet-local metres), `side` round, as thick as `radius` says;
   * `stripe` changes the colour along it. `ref` is a direction the tube never quite runs along.
   */
  tube(path: readonly Vec3[], n: number, side: number, radius: (i: number) => number, color: (i: number) => THREE.Color, ref: Vec3): void {
    const { position: P, normal: N, color: C } = this;
    if (this.vertices + n * side > MAX_VERTICES) return;
    const base = this.vertices;
    let ux = ref.x, uy = ref.y, uz = ref.z;
    for (let i = 0; i < n; i++) {
      const a = path[Math.max(0, i - 1)];
      const b = path[Math.min(n - 1, i + 1)];
      let tx = b.x - a.x, ty = b.y - a.y, tz = b.z - a.z;
      const l = 1 / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1);
      tx *= l;
      ty *= l;
      tz *= l;
      // The frame is carried along: square to the way the tube runs here, as near to the last one as can be.
      const d = ux * tx + uy * ty + uz * tz;
      ux -= d * tx;
      uy -= d * ty;
      uz -= d * tz;
      const m = 1 / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1);
      ux *= m;
      uy *= m;
      uz *= m;
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      const r = radius(i);
      const c = color(i);
      const p = path[i];
      for (let j = 0; j < side; j++) {
        const f = (j / side) * Math.PI * 2;
        const cos = Math.cos(f), sin = Math.sin(f);
        const nx = ux * cos + vx * sin, ny = uy * cos + vy * sin, nz = uz * cos + vz * sin;
        const k = this.vertices++ * 3;
        P[k] = p.x + nx * r;
        P[k + 1] = p.y + ny * r;
        P[k + 2] = p.z + nz * r;
        N[k] = nx;
        N[k + 1] = ny;
        N[k + 2] = nz;
        C[k] = c.r;
        C[k + 1] = c.g;
        C[k + 2] = c.b;
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < side; j++) {
        const a = base + i * side + j, b = base + i * side + ((j + 1) % side);
        this.index[this.indices++] = a;
        this.index[this.indices++] = b;
        this.index[this.indices++] = b + side;
        this.index[this.indices++] = a;
        this.index[this.indices++] = b + side;
        this.index[this.indices++] = a + side;
      }
    }
  }

  end(): void {
    if (this.indices === 0 && this.shown === 0) return;
    this.shown = this.indices;
    this.mesh.visible = this.indices > 0;
    const g = this.geometry;
    g.setDrawRange(0, this.indices);
    for (const [a, count] of [[g.attributes.position, this.vertices * 3], [g.attributes.normal, this.vertices * 3], [g.attributes.color, this.vertices * 3], [g.index!, this.indices]] as const) {
      const b = a as THREE.BufferAttribute;
      b.clearUpdateRanges();
      b.addUpdateRange(0, count);
      b.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
