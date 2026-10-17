/**
 * Levels of detail for the city's buildings (DESIGN §9.5, §15.7).
 *
 * - **Massing** (LOD2) is always resident, merged per 128 m cell. A cell is drawn when its bounding sphere is
 *   above the horizon and in the frustum.
 * - **Shells** (LOD1) and **full detail** (LOD0) are built on demand by the buildings worker, nearest visible
 *   building first, uploaded within a per-frame budget, and dropped least recently used beyond a cap.
 * - A building's LOD is picked by its size on screen in **device pixels**: how many pixels one metre covers at
 *   its nearest point, against `shellPx` and `detailPx`, with hysteresis. Until a finer LOD has arrived the
 *   building keeps the one it has. Massings of buildings that show a finer LOD are hidden in their cell's vertex
 *   stage (material.ts), so cells never rebuild.
 *
 * Distances are planet-local metres: the camera's position is taken in the frame of `root` (the buildings'
 * group), wherever the app has put that group (DESIGN §15.3: the game group is scaled by 1/M into the planet
 * renderer's units). Nothing here allocates per frame.
 */
import * as THREE from 'three';
import { GROUND_RADIUS } from '../chart';
import { BuildingTextures, createShellMaterial } from './material';
import type { BuildingRecord } from './massing';
import type { ShellArrays } from './shell';

/** Where shells come from: the buildings worker, or a builder on the main thread (tests, tools). */
export interface ShellSource {
  /** Ask for building `index`'s shell (lod 1, flat-walled or cut) or full detail (lod 0); the answer comes through `onShell`. */
  request(index: number, lod: 0 | 1, flat: boolean): void;
  onShell: ((shell: ShellArrays | null, index: number, lod: 0 | 1) => void) | null;
  /** Main-thread sources build here, within `budgetMs`; worker sources ignore it. */
  pump?(budgetMs: number): void;
  dispose(): void;
}

export interface BuildingLodOptions {
  /** Device pixels per metre at a building's nearest point from which it shows its shell. Default 8. */
  shellPx?: number;
  /** Shells with flat walls and panes standing on them (default), or with every window cut out (Storey's own LOD1). */
  flatShells?: boolean;
  /** …and its full detail (LOD0, High quality). Default Infinity: off. */
  detailPx?: number;
  /** Hysteresis on both thresholds (fraction). Default 0.12. */
  hysteresis?: number;
  /** Resident shells kept at most (least recently shown dropped first). Default 48. */
  maxShells?: number;
  /** Resident full-detail meshes kept at most. Default 2. */
  maxDetail?: number;
  /** Requests outstanding at the worker at once: few, so the order follows the camera. Default 2. */
  inFlight?: number;
  /** New meshes made per frame, and their bytes. Defaults 1 and 2 MB. */
  uploadsPerFrame?: number;
  uploadBytesPerFrame?: number;
  /** Main-thread shell building per frame (inline sources only). Default 3 ms. */
  inlineBudgetMs?: number;
  /** Radius of the ground sphere that hides what lies beyond the horizon. Default GROUND_RADIUS − 2 m. */
  horizonRadius?: number;
  /** Show every building at this LOD (sandboxes). */
  force?: 0 | 1 | 2 | null;
  /**
   * With a renderer, a new mesh's buffers are uploaded to the GPU as it is made (drawn with an empty draw range
   * into a 1×1 target, as Storey's page does), so the upload falls inside `update()` and its budget, not in a
   * later render.
   */
  renderer?: THREE.WebGLRenderer | null;
}

export interface BuildingLodStats {
  /** Buildings shown at LOD0, LOD1, LOD2. */
  shown: [number, number, number];
  cellsDrawn: number;
  cellsHorizon: number;
  cellsFrustum: number;
  /** Resident shells and full-detail meshes. */
  resident: [number, number];
  pending: number;
  queued: number;
  uploaded: number;
  /** Triangles drawn by buildings this frame (cells drawn in full, plus shown shells). */
  triangles: number;
  /** Time of the last update() (ms). */
  updateMs: number;
  /** Generation time of shells received so far (worker side), and how many. */
  shellMs: number;
  shells: number;
}

interface Resident {
  mesh: THREE.Mesh;
  used: number;
  bytes: number;
  tris: number;
}


export class BuildingLod {
  readonly stats: BuildingLodStats = {
    shown: [0, 0, 0],
    cellsDrawn: 0,
    cellsHorizon: 0,
    cellsFrustum: 0,
    resident: [0, 0],
    pending: 0,
    queued: 0,
    uploaded: 0,
    triangles: 0,
    updateMs: 0,
    shellMs: 0,
    shells: 0,
  };
  readonly shells = new THREE.Group();
  readonly opts: Required<Omit<BuildingLodOptions, 'force' | 'renderer'>> & { force: 0 | 1 | 2 | null; renderer: THREE.WebGLRenderer | null };

  private readonly n: number;
  private readonly shown: Int8Array;
  private readonly wantLod: Int8Array;
  private readonly dist: Float32Array;
  private readonly vis: Uint8Array;
  private readonly aabb: Float32Array;
  private readonly sph: Float64Array;
  private readonly res: (Resident | null)[][];
  private readonly pending = new Set<number>();
  private readonly arrived: { shell: ShellArrays | null; index: number; lod: 0 | 1 }[] = [];
  private readonly cand: number[] = [];
  private readonly cellActive: Uint8Array;
  private readonly cellSph: Float64Array;
  private readonly cellTris: Int32Array;
  private readonly material: THREE.Material;
  private frameNo = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly m4 = new THREE.Matrix4();
  private readonly m4b = new THREE.Matrix4();
  private readonly v3 = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();

  constructor(
    readonly root: THREE.Object3D,
    readonly records: readonly BuildingRecord[],
    readonly cells: readonly { mesh: THREE.Mesh; members: readonly number[]; sphere: readonly number[]; origin: readonly number[] }[],
    readonly textures: BuildingTextures,
    readonly source: ShellSource,
    opts: BuildingLodOptions = {},
  ) {
    this.opts = {
      shellPx: opts.shellPx ?? 8,
      flatShells: opts.flatShells ?? true,
      detailPx: opts.detailPx ?? Infinity,
      hysteresis: opts.hysteresis ?? 0.12,
      maxShells: opts.maxShells ?? 48,
      maxDetail: opts.maxDetail ?? 2,
      inFlight: opts.inFlight ?? 2,
      uploadsPerFrame: opts.uploadsPerFrame ?? 1,
      uploadBytesPerFrame: opts.uploadBytesPerFrame ?? 2 * 1024 * 1024,
      inlineBudgetMs: opts.inlineBudgetMs ?? 3,
      horizonRadius: opts.horizonRadius ?? GROUND_RADIUS - 2,
      force: opts.force ?? null,
      renderer: opts.renderer ?? null,
    };
    const n = (this.n = records.length);
    this.shown = new Int8Array(n).fill(2);
    this.wantLod = new Int8Array(n).fill(2);
    this.dist = new Float32Array(n);
    this.vis = new Uint8Array(n);
    this.aabb = new Float32Array(n * 6);
    this.sph = new Float64Array(n * 4);
    this.res = Array.from({ length: n }, () => [null, null]);
    records.forEach((r, i) => {
      const b = r.bounds;
      this.aabb.set([b.x0, b.y0, b.z0, b.x1, b.y1, b.z1], i * 6);
      this.sph.set(r.sphere, i * 4);
    });
    this.cellActive = new Uint8Array(cells.length);
    this.cellSph = new Float64Array(cells.length * 4);
    this.cellTris = new Int32Array(cells.length);
    cells.forEach((c, i) => {
      this.cellSph.set([c.origin[0] + c.sphere[0], c.origin[1] + c.sphere[1], c.origin[2] + c.sphere[2], c.sphere[3]], i * 4);
      this.cellTris[i] = (c.mesh.geometry.index?.count ?? 0) / 3;
    });
    this.material = createShellMaterial();
    this.shells.name = 'building-shells';
    root.add(this.shells);
    source.onShell = (shell, index, lod) => {
      this.pending.delete(index * 2 + lod);
      this.arrived.push({ shell, index, lod });
    };
  }

  /**
   * Pick LODs for this frame. `camera` is the camera that will render; `cameraPosition` its position in
   * planet-local metres (if omitted, it is derived from the camera and `root`); `drawingBufferHeight` the height
   * of what it renders into, in device pixels.
   */
  update(camera: THREE.PerspectiveCamera, drawingBufferHeight: number, cameraPosition?: { x: number; y: number; z: number }): void {
    const t0 = performance.now();
    this.frameNo++;
    const o = this.opts;
    const st = this.stats;
    // Frustum and eye in the root's frame (planet-local metres).
    this.root.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.root.matrixWorld);
    this.frustum.setFromProjectionMatrix(this.m4);
    let ex: number, ey: number, ez: number;
    if (cameraPosition) {
      ex = cameraPosition.x;
      ey = cameraPosition.y;
      ez = cameraPosition.z;
    } else {
      this.v3.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.m4b.copy(this.root.matrixWorld).invert());
      ex = this.v3.x;
      ey = this.v3.y;
      ez = this.v3.z;
    }
    const fov = (2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) / camera.zoom));
    const pxm = drawingBufferHeight / (2 * Math.tan(fov / 2));
    const h = o.hysteresis;
    // Beyond this distance nothing can show more than its massing.
    const shellRange = o.force !== null && o.force < 2 ? Infinity : pxm / (o.shellPx * (1 - h));

    if (o.renderer && !this.warm) this.warmUp(o.renderer, camera);
    this.uploads(camera);
    if (this.source.pump) this.source.pump(o.inlineBudgetMs);

    st.cellsDrawn = st.cellsHorizon = st.cellsFrustum = 0;
    st.triangles = 0;
    const cand = this.cand;
    cand.length = 0;
    const R = o.horizonRadius;
    for (let c = 0; c < this.cells.length; c++) {
      const cell = this.cells[c];
      const s = this.cellSph;
      const cx = s[c * 4], cy = s[c * 4 + 1], cz = s[c * 4 + 2], cr = s[c * 4 + 3];
      let visible = true;
      if (hiddenByHorizon(ex, ey, ez, cx, cy, cz, cr, R)) {
        visible = false;
        st.cellsHorizon++;
      } else {
        this.sphere.center.set(cx, cy, cz);
        this.sphere.radius = cr;
        if (!this.frustum.intersectsSphere(this.sphere)) {
          visible = false;
          st.cellsFrustum++;
        }
      }
      cell.mesh.visible = visible;
      if (visible) {
        st.cellsDrawn++;
        st.triangles += this.cellTris[c];
      }
      const dCell = Math.hypot(cx - ex, cy - ey, cz - ez) - cr;
      if (dCell > shellRange && !this.cellActive[c]) continue;
      let active = 0;
      for (const i of cell.members) {
        const lod = this.pick(i, ex, ey, ez, pxm, visible);
        if (lod < 2 || this.wantLod[i] < 2) active = 1;
      }
      this.cellActive[c] = active;
    }

    // Requests: visible first, then nearest; a few at a time so the order follows the camera.
    cand.sort((a, b) => this.vis[b >> 1] - this.vis[a >> 1] || this.dist[a >> 1] - this.dist[b >> 1]);
    st.queued = cand.length;
    for (const k of cand) {
      if (this.pending.size >= o.inFlight) break;
      if (this.pending.has(k)) continue;
      this.pending.add(k);
      this.source.request(k >> 1, (k & 1) as 0 | 1, o.flatShells);
    }
    st.pending = this.pending.size;
    this.evict(1, o.maxShells);
    this.evict(0, o.maxDetail);
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < this.n; i++) {
      const l = this.shown[i];
      if (l === 0) s0++;
      else if (l === 1) s1++;
      else s2++;
      if (l < 2) st.triangles += this.res[i][l]!.tris;
    }
    st.shown[0] = s0;
    st.shown[1] = s1;
    st.shown[2] = s2;
    st.updateMs = performance.now() - t0;
  }

  /** Decide one building's LOD; returns what it shows. */
  private pick(i: number, ex: number, ey: number, ez: number, pxm: number, cellVisible: boolean): number {
    const o = this.opts;
    // The eye in the building's own frame: the placement's rotation transposed.
    const m = this.records[i].matrix;
    const dx = ex - m[12], dy = ey - m[13], dz = ez - m[14];
    const lx = dx * m[0] + dy * m[1] + dz * m[2];
    const ly = dx * m[4] + dy * m[5] + dz * m[6];
    const lz = dx * m[8] + dy * m[9] + dz * m[10];
    const a = this.aabb;
    const j = i * 6;
    const qx = Math.max(a[j] - lx, 0, lx - a[j + 3]);
    const qy = Math.max(a[j + 1] - ly, 0, ly - a[j + 4]);
    const qz = Math.max(a[j + 2] - lz, 0, lz - a[j + 5]);
    const d = Math.max(1, Math.hypot(qx, qy, qz));
    this.dist[i] = d;
    let visible = cellVisible;
    if (visible) {
      const s = this.sph;
      this.sphere.center.set(s[i * 4], s[i * 4 + 1], s[i * 4 + 2]);
      this.sphere.radius = s[i * 4 + 3];
      visible = this.frustum.intersectsSphere(this.sphere);
    }
    this.vis[i] = visible ? 1 : 0;
    const rel = pxm / d;
    const cur = this.wantLod[i];
    const h = o.hysteresis;
    let want = 2;
    if (o.force !== null) want = o.force;
    else {
      if (rel >= o.shellPx * (cur <= 1 ? 1 - h : 1 + h)) want = 1;
      if (rel >= o.detailPx * (cur === 0 ? 1 - h : 1 + h)) want = 0;
    }
    this.wantLod[i] = want;
    // Shells for buildings off screen are still worth having (the camera turns), but come after visible ones.
    const r = this.res[i];
    const has = this.records[i].storeys > 0;
    if (want === 0 && !r[0] && has) this.cand.push(i * 2);
    if (want <= 1 && !r[1] && has) this.cand.push(i * 2 + 1);
    let show = 2;
    if (want === 0 && r[0]) show = 0;
    else if (want <= 1 && r[1]) show = 1;
    else if (want <= 1 && r[0]) show = 0;
    this.show(i, show);
    return show;
  }

  private show(i: number, lod: number): void {
    const r = this.res[i];
    if (r[0]) {
      r[0].mesh.visible = lod === 0;
      if (lod === 0) r[0].used = this.frameNo;
    }
    if (r[1]) {
      r[1].mesh.visible = lod === 1;
      if (lod === 1) r[1].used = this.frameNo;
    }
    if (this.shown[i] !== lod) {
      this.shown[i] = lod;
      this.textures.setShown(i, lod);
    }
  }

  /** Turn arrived shells into meshes, within the per-frame budget. */
  private uploads(camera: THREE.Camera): void {
    const o = this.opts;
    let made = 0;
    let bytes = 0;
    while (this.arrived.length && made < o.uploadsPerFrame && bytes < o.uploadBytesPerFrame) {
      const { shell, index, lod } = this.arrived.shift()!;
      if (!shell) continue;
      this.stats.shellMs += shell.ms;
      this.stats.shells++;
      if (this.res[index][lod]) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(shell.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(shell.nrm, 3, true));
      g.setAttribute('color', new THREE.BufferAttribute(shell.col, 3, true));
      g.setAttribute('aWin', new THREE.BufferAttribute(shell.win, 1));
      g.setIndex(new THREE.BufferAttribute(shell.idx, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.material);
      mesh.name = `building-${index}-lod${lod}`;
      mesh.matrixAutoUpdate = false;
      mesh.matrix.fromArray(this.records[index].matrix);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.visible = false;
      mesh.castShadow = false; // the massing casts for every building (DESIGN §15.7, shadow proxies)
      mesh.userData.castShadow = false; // what the planet's caster pass reads (PlanetWorld.updateCasters)
      mesh.receiveShadow = true;
      this.shells.add(mesh);
      if (o.renderer) this.preUpload(o.renderer, mesh, camera);
      const b = shell.pos.byteLength + shell.nrm.byteLength + shell.col.byteLength + shell.win.byteLength + shell.idx.byteLength;
      this.res[index][lod] = { mesh, used: this.frameNo, bytes: b, tris: shell.tris };
      this.stats.resident[lod]++;
      this.stats.uploaded++;
      made++;
      bytes += b;
    }
  }

  private uploadTarget: THREE.WebGLRenderTarget | null = null;
  private warm = false;

  /**
   * Compile the shell material's programs before the first shell arrives: for the screen, and for the 1×1 target
   * the pre-uploads draw into (a render target selects another program variant). Otherwise the first shell to
   * stream in pays for both compiles in its frame.
   */
  private warmUp(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    this.warm = true;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(9), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(9), 3, true));
    g.setAttribute('aWin', new THREE.BufferAttribute(new Float32Array(3), 1));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
    const dummy = new THREE.Mesh(g, this.material);
    renderer.compile(dummy, camera);
    this.preUpload(renderer, dummy, camera);
    g.dispose();
  }

  private preUpload(renderer: THREE.WebGLRenderer, mesh: THREE.Mesh, camera: THREE.Camera): void {
    const g = mesh.geometry;
    const count = g.drawRange.count;
    const target = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    this.uploadTarget ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    g.drawRange.count = 0;
    mesh.visible = true;
    mesh.frustumCulled = false;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.uploadTarget);
    try {
      mesh.updateMatrixWorld();
      renderer.render(mesh, camera);
    } finally {
      renderer.setRenderTarget(target);
      renderer.autoClear = autoClear;
      g.drawRange.count = count;
      mesh.visible = false;
      mesh.frustumCulled = true;
    }
  }

  private evict(lod: 0 | 1, max: number): void {
    if (this.stats.resident[lod] <= max) return;
    const list: number[] = [];
    for (let i = 0; i < this.n; i++) if (this.res[i][lod] && this.shown[i] !== lod) list.push(i);
    list.sort((a, b) => this.res[a][lod]!.used - this.res[b][lod]!.used);
    for (const i of list) {
      if (this.stats.resident[lod] <= max) break;
      this.drop(i, lod);
    }
  }

  private drop(i: number, lod: 0 | 1): void {
    const r = this.res[i][lod];
    if (!r) return;
    this.shells.remove(r.mesh);
    r.mesh.geometry.dispose();
    this.res[i][lod] = null;
    this.stats.resident[lod]--;
  }

  /** What building `i` shows (0, 1, 2) and wants. */
  lodOf(i: number): { shown: number; want: number } {
    return { shown: this.shown[i], want: this.wantLod[i] };
  }

  /** Bytes held by resident shells and full detail. */
  residentBytes(): number {
    let b = 0;
    for (const r of this.res) for (const x of r) if (x) b += x.bytes;
    return b;
  }

  /** Whether everything wanted has arrived and been shown (for tests and screenshots). */
  settled(): boolean {
    if (this.pending.size || this.arrived.length) return false;
    for (let i = 0; i < this.n; i++) {
      const w = this.wantLod[i];
      if (w < 2 && this.shown[i] !== w && this.records[i].storeys > 0) return false;
    }
    return true;
  }

  dispose(): void {
    for (let i = 0; i < this.n; i++) {
      this.drop(i, 0);
      this.drop(i, 1);
    }
    this.root.remove(this.shells);
    this.material.dispose();
    this.uploadTarget?.dispose();
    this.source.dispose();
  }
}

/**
 * Whether the planet (a sphere of radius R round the origin) hides the whole of a sphere (c, r) from an eye at e:
 * the sphere lies beyond the horizon plane (p·ê < R²/|e|) and inside the cone of sightlines that graze the planet,
 * so every line from the eye to it passes through the ground.
 */
export function hiddenByHorizon(ex: number, ey: number, ez: number, cx: number, cy: number, cz: number, r: number, R: number): boolean {
  const d2 = ex * ex + ey * ey + ez * ez;
  if (d2 <= R * R) return false;
  const d = Math.sqrt(d2);
  if ((cx * ex + cy * ey + cz * ez) / d + r >= (R * R) / d) return false;
  const wx = cx - ex, wy = cy - ey, wz = cz - ez;
  const L = Math.hypot(wx, wy, wz);
  if (L <= r) return false;
  const cosT = -(wx * ex + wy * ey + wz * ez) / (L * d);
  const theta = Math.acos(Math.max(-1, Math.min(1, cosT)));
  return theta + Math.asin(Math.min(1, r / L)) < Math.asin(R / d);
}

