/**
 * What of the city's buildings is drawn (DESIGN §9.5, §15.7).
 *
 * A building looks the same at any distance: one massing with the facade shader (facade.ts), so nothing is swapped
 * and nothing pops. What is left to decide per frame is which 128 m cells are worth a draw call at all:
 *
 * - a cell's massing is drawn when its bounding sphere is above the horizon and in the frustum;
 * - a cell's **dressing** (`near`: balconies, awnings, rails, plants, laundry; src/world/dressing) is drawn within
 *   `nearRange` of the eye, and the small things of it (the end of its index) within `smallRange`. Its shader folds
 *   every piece into the wall behind it over the last third of its range, so nothing pops there either.
 *
 * Distances are planet-local metres: the camera's position is taken in the frame of `root` (the buildings'
 * group), wherever the app has put that group (DESIGN §15.3: the game group is scaled by 1/M into the planet
 * renderer's units). Nothing here allocates per frame.
 */
import * as THREE from 'three';
import { GROUND_RADIUS } from '../chart';

export interface BuildingLodOptions {
  /** How far off a cell's dressing is drawn (m). */
  nearRange?: number;
  /** How far off the small things in it are (m). */
  smallRange?: number;
  /** Radius of the ground sphere that hides what lies beyond the horizon. Default GROUND_RADIUS − 2 m. */
  horizonRadius?: number;
}

export interface BuildingLodStats {
  cellsDrawn: number;
  cellsHorizon: number;
  cellsFrustum: number;
  /** Cells whose dressing is within range. */
  near: number;
  /** Triangles of the cells drawn (massings, and dressing in range). */
  triangles: number;
  /** Time of the last update() (ms). */
  updateMs: number;
}

/** A cell as the culling sees it: its meshes and its bounds, planet-local. */
export interface LodCell {
  mesh: THREE.Mesh;
  /** Bounding sphere relative to `origin`: centre and radius. */
  sphere: readonly number[];
  origin: readonly number[];
}

/** A dressing mesh as the culling sees it: its bounding sphere in the root's frame. */
interface Item {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  r: number;
  /** Indices, all of them and without the small things. */
  all: number;
  big: number;
}

function itemOf(mesh: THREE.Mesh): Item {
  const g = mesh.geometry, s = g.boundingSphere!, p = mesh.position, all = g.index?.count ?? 0;
  return { mesh, x: s.center.x + p.x, y: s.center.y + p.y, z: s.center.z + p.z, r: s.radius, all, big: (g.userData.big as number | undefined) ?? all };
}

export class BuildingLod {
  readonly stats: BuildingLodStats = { cellsDrawn: 0, cellsHorizon: 0, cellsFrustum: 0, near: 0, triangles: 0, updateMs: 0 };
  /** Ranges may be changed at any time (a quality tier). */
  readonly opts: Required<BuildingLodOptions>;

  private readonly spheres: Float64Array;
  private readonly tris: Int32Array;
  private readonly near: Item[] = [];
  private readonly far: Item[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly m4 = new THREE.Matrix4();
  private readonly m4b = new THREE.Matrix4();
  private readonly v3 = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();

  constructor(
    readonly root: THREE.Object3D,
    readonly cells: readonly LodCell[],
    opts: BuildingLodOptions = {},
  ) {
    this.opts = { nearRange: opts.nearRange ?? 220, smallRange: opts.smallRange ?? 110, horizonRadius: opts.horizonRadius ?? GROUND_RADIUS - 2 };
    this.spheres = new Float64Array(cells.length * 4);
    this.tris = new Int32Array(cells.length);
    cells.forEach((c, i) => {
      this.spheres.set([c.origin[0] + c.sphere[0], c.origin[1] + c.sphere[1], c.origin[2] + c.sphere[2], c.sphere[3]], i * 4);
      this.tris[i] = (c.mesh.geometry.index?.count ?? 0) / 3;
    });
  }

  /** A mesh drawn only close by. Its bounding sphere is taken from its geometry, in the root's frame. */
  addNear(mesh: THREE.Mesh): void {
    mesh.visible = false;
    this.near.push(itemOf(mesh));
  }

  /** A mesh drawn at any distance, as long as it is above the horizon. */
  addFar(mesh: THREE.Mesh): void {
    this.far.push(itemOf(mesh));
  }

  /**
   * Cull for this frame. `camera` is the camera that will render; `cameraPosition` its position in planet-local
   * metres (if omitted, it is derived from the camera and `root`).
   */
  update(camera: THREE.PerspectiveCamera, cameraPosition?: { x: number; y: number; z: number }): void {
    const t0 = performance.now();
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
    st.cellsDrawn = st.cellsHorizon = st.cellsFrustum = st.near = 0;
    st.triangles = 0;
    const R = this.opts.horizonRadius;
    const s = this.spheres;
    for (let c = 0; c < this.cells.length; c++) {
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
      this.cells[c].mesh.visible = visible;
      if (visible) {
        st.cellsDrawn++;
        st.triangles += this.tris[c];
      }
    }
    const { nearRange, smallRange } = this.opts;
    for (const n of this.near) {
      const away = Math.hypot(n.x - ex, n.y - ey, n.z - ez) - n.r, show = away < nearRange;
      n.mesh.visible = show;
      if (show) {
        const count = away < smallRange ? n.all : n.big;
        n.mesh.geometry.drawRange.count = count;
        st.near++;
        st.triangles += count / 3;
      }
    }
    for (const n of this.far) {
      n.mesh.visible = !hiddenByHorizon(ex, ey, ez, n.x, n.y, n.z, n.r, R);
      if (n.mesh.visible) st.triangles += n.all / 3;
    }
    st.updateMs = performance.now() - t0;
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
