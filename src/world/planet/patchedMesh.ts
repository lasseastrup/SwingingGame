/**
 * A planet mesh drawn patch by patch (`patches.ts`): its index is replaced by the patch order and its
 * material by a one-element array, so `geometry.groups` choose what each pass draws. `cull()` keeps
 * the patches in a camera's frustum (and, for the main view, above the horizon) as a few runs, one
 * draw each; `all()` draws the whole mesh as one run, `part()` one of several equal shares of it (the
 * planet-wide shadow map is drawn a piece a frame).
 */
import * as THREE from 'three';
import { behindHorizon, patchRuns, type PatchIndex } from './patches';

export interface PatchStats {
  /** Patches kept, draw runs, and triangles drawn (hidden ones inside joined runs included). */
  patches: number;
  runs: number;
  triangles: number;
}

export class PatchedMesh {
  readonly stats: PatchStats = { patches: 0, runs: 0, triangles: 0 };
  private readonly visible: Uint8Array;
  private readonly runs: Uint32Array;
  private readonly groups: { start: number; count: number; materialIndex: number }[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly eye = new THREE.Vector3();
  private readonly total: number;

  constructor(
    readonly mesh: THREE.Mesh,
    readonly patches: PatchIndex,
    /** Index entries of hidden patches a run may span to save a draw, and the most runs a pass draws. */
    readonly maxGap = 3000,
    readonly maxRuns = 8,
  ) {
    const g = mesh.geometry;
    g.setIndex(new THREE.BufferAttribute(patches.index, 1));
    if (!Array.isArray(mesh.material)) mesh.material = [mesh.material];
    this.visible = new Uint8Array(patches.start.length);
    this.runs = new Uint32Array(patches.start.length * 2);
    this.total = patches.index.length;
    for (let i = 0; i <= maxRuns; i++) this.groups.push({ start: 0, count: 0, materialIndex: 0 });
    this.all();
  }

  /** Draw every patch. */
  all(): void {
    const g = this.groups[0];
    g.start = 0;
    g.count = this.total;
    this.apply(1);
    this.stats.patches = this.patches.start.length;
    this.stats.triangles = this.total / 3;
  }

  /** Draw the `i`th of `n` shares of the triangles alone. */
  part(i: number, n: number): void {
    const tris = this.total / 3;
    const a = Math.floor((tris * i) / n) * 3, b = Math.floor((tris * (i + 1)) / n) * 3;
    const g = this.groups[0];
    g.start = a;
    g.count = b - a;
    this.apply(1);
    this.stats.triangles = g.count / 3;
  }

  get triangles(): number {
    return this.total / 3;
  }

  /**
   * Draw the patches in `camera`'s frustum and, with `horizon` (mesh units), not wholly behind the
   * sphere of that radius as seen from the camera. The mesh is assumed to sit at the world's origin
   * unrotated, as the planet does.
   */
  cull(camera: THREE.Camera, horizon: number | null): void {
    const P = this.patches;
    const s = P.spheres;
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m, camera.coordinateSystem);
    const e = this.eye.setFromMatrixPosition(camera.matrixWorld);
    let kept = 0;
    for (let p = 0; p < P.start.length; p++) {
      const cx = s[p * 4], cy = s[p * 4 + 1], cz = s[p * 4 + 2], r = s[p * 4 + 3];
      let v = horizon === null || !behindHorizon(e.x, e.y, e.z, cx, cy, cz, r, horizon);
      if (v) {
        this.sphere.center.set(cx, cy, cz);
        this.sphere.radius = r;
        v = this.frustum.intersectsSphere(this.sphere);
      }
      this.visible[p] = v ? 1 : 0;
      if (v) kept++;
    }
    const n = patchRuns(this.visible, P.start, P.count, this.maxGap, this.maxRuns, this.runs);
    let entries = 0;
    for (let i = 0; i < n; i++) {
      const g = this.groups[i];
      g.start = this.runs[i * 2];
      g.count = this.runs[i * 2 + 1];
      entries += g.count;
    }
    this.apply(n);
    this.stats.patches = kept;
    this.stats.triangles = entries / 3;
  }

  private apply(n: number): void {
    const groups = this.mesh.geometry.groups;
    groups.length = 0;
    for (let i = 0; i < n; i++) groups.push(this.groups[i]);
    this.stats.runs = n;
  }
}
