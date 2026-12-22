/**
 * The countryside's props drawn by distance (DESIGN §9.6, §15.7, §16): Tiny Planet draws all of
 * them, about 3,000 trees and houses of 100–270 triangles, in every frame (370k triangles), though
 * from the city most stand behind the horizon and from orbit each is a few pixels tall.
 *
 * Per prop model ("kind:variant") the view's instanced mesh keeps the props within `nearDistance`
 * (with their contact discs), a far mesh of the same model at a fifth to a tenth of the triangles
 * (`propGeometryFar`) the rest, and props wholly behind the horizon are in neither. The sets are
 * worked out again only when the camera has moved a few metres, and a mesh's instance buffers are
 * uploaded only when its set changed. A prop near the boundary keeps its level until it is 12 %
 * past it, so the camera's sway cannot flicker it.
 *
 * What the simulation sees is untouched: the tree anchors come from the generator's prop data, not
 * from these meshes. Into the planet-wide shadow map, drawn a piece a frame as the sun moves, every
 * prop casts all the time: a third mesh of the far model holds them all, on the shadow layer alone.
 */
import * as THREE from 'three';
import type { PropKind } from '../../vendor/tinyplanet/planet/props';
import type { PlanetView } from '../../vendor/tinyplanet/render/PlanetView';
import { propGeometryFar } from '../../vendor/tinyplanet/render/propGeometry';
import { SHADOW_LAYER } from '../../vendor/tinyplanet/render/SunShadow';
import { behindHorizon } from './patches';

interface Slot {
  key: string;
  near: THREE.InstancedMesh;
  disc: THREE.InstancedMesh | null;
  far: THREE.InstancedMesh | null;
  count: number;
  /** Every instance's matrix (16), colour (3) and second colour (3), as the view wrote them. */
  matrices: Float32Array;
  colors: Float32Array;
  tints: Float32Array;
  /** Every instance's bounding sphere in world units: x, y, z, r. */
  spheres: Float32Array;
  /** Per instance: 0 hidden, 1 near, 2 far. */
  state: Uint8Array;
  nearCount: number;
  farCount: number;
}

export interface PropLodStats {
  near: number;
  far: number;
  hidden: number;
  /** Times the sets were worked out again, and instance-buffer uploads. */
  updates: number;
  uploads: number;
}

/** How far (world units) the camera moves before the sets are worked out again. */
const MOVE = 4 / 690;
/** A near prop stays near until it is this much farther than `nearDistance`. */
const HYSTERESIS = 1.12;

export class PropLod {
  /** Props closer than this (world units, to their bounding sphere) are drawn at full detail. */
  nearDistance: number;
  readonly stats: PropLodStats = { near: 0, far: 0, hidden: 0, updates: 0, uploads: 0 };
  private readonly slots: Slot[] = [];
  private readonly lastEye = new THREE.Vector3(Infinity, Infinity, Infinity);
  private dirty = true;
  private readonly far: THREE.InstancedMesh[] = [];
  private readonly casters: THREE.InstancedMesh[] = [];

  constructor(view: PlanetView, nearDistance: number) {
    this.nearDistance = nearDistance;
    const discs = view.propDiscByKey;
    const sphere = new THREE.Sphere();
    const m = new THREE.Matrix4();
    for (const [key, near] of view.propMeshByKey) {
      const count = near.count;
      if (count === 0) continue;
      const tint = near.geometry.getAttribute('aTint2') as THREE.InstancedBufferAttribute;
      const slot: Slot = {
        key,
        near,
        disc: discs.get(key) ?? null,
        far: null,
        count,
        matrices: near.instanceMatrix.array.slice(0, count * 16) as Float32Array,
        colors: (near.instanceColor?.array.slice(0, count * 3) as Float32Array | undefined) ?? new Float32Array(count * 3).fill(1),
        tints: tint.array.slice(0, count * 3) as Float32Array,
        spheres: new Float32Array(count * 4),
        state: new Uint8Array(count),
        nearCount: count,
        farCount: 0,
      };
      // Bounding spheres: the model's, through each instance's matrix.
      if (!near.geometry.boundingSphere) near.geometry.computeBoundingSphere();
      const local = near.geometry.boundingSphere!;
      for (let i = 0; i < count; i++) {
        m.fromArray(slot.matrices, i * 16);
        sphere.copy(local).applyMatrix4(m);
        slot.spheres.set([sphere.center.x, sphere.center.y, sphere.center.z, sphere.radius], i * 4);
        slot.state[i] = 1;
      }
      const [kind, variant] = key.split(':');
      const farGeo = propGeometryFar(kind as PropKind, Number(variant));
      if (farGeo) {
        farGeo.setAttribute('aTint2', new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3));
        const far = new THREE.InstancedMesh(farGeo, view.propMaterial, count);
        far.name = `PropsFar_${kind}${variant}`;
        // The same program as the near mesh: per-instance colours on.
        far.setColorAt(0, new THREE.Color(1, 1, 1));
        far.count = 0;
        far.visible = false;
        far.matrixAutoUpdate = false;
        view.spin.add(far);
        slot.far = far;
        this.far.push(far);
      }
      this.slots.push(slot);
      // The mesh that casts for all of them. Its shape at a metre a texel: the far model's.
      const caster = new THREE.InstancedMesh(farGeo ?? near.geometry, view.propMaterial, 0);
      caster.instanceMatrix = new THREE.InstancedBufferAttribute(slot.matrices, 16);
      caster.count = count;
      caster.name = `PropsCast_${kind}${variant}`;
      caster.layers.set(SHADOW_LAYER);
      caster.frustumCulled = false;
      caster.matrixAutoUpdate = false;
      view.spin.add(caster);
      this.casters.push(caster);
      near.layers.disable(SHADOW_LAYER);
    }
  }

  /**
   * Sort the props for a camera at `eye` (world units): near, far, or behind the horizon of the
   * sphere of radius `horizon` (world units).
   */
  update(eye: THREE.Vector3, horizon: number): void {
    if (!this.dirty && eye.distanceToSquared(this.lastEye) < MOVE * MOVE) return;
    this.dirty = false;
    this.lastEye.copy(eye);
    this.stats.updates++;
    const near = this.nearDistance;
    const keep = near * HYSTERESIS;
    let n = 0, f = 0, h = 0;
    for (const s of this.slots) {
      const sp = s.spheres;
      const st = s.state;
      let changed = false;
      for (let i = 0; i < s.count; i++) {
        const cx = sp[i * 4], cy = sp[i * 4 + 1], cz = sp[i * 4 + 2], r = sp[i * 4 + 3];
        let next = 0;
        if (!behindHorizon(eye.x, eye.y, eye.z, cx, cy, cz, r, horizon)) {
          const d = Math.sqrt((cx - eye.x) ** 2 + (cy - eye.y) ** 2 + (cz - eye.z) ** 2) - r;
          next = !s.far || d < (st[i] === 1 ? keep : near) ? 1 : 2;
        }
        if (next !== st[i]) {
          st[i] = next;
          changed = true;
        }
        if (next === 1) n++;
        else if (next === 2) f++;
        else h++;
      }
      if (changed) this.write(s);
    }
    this.stats.near = n;
    this.stats.far = f;
    this.stats.hidden = h;
  }

  /** Copy a model's instances into its near and far meshes by their state, and upload. */
  private write(s: Slot): void {
    const nm = s.near.instanceMatrix.array as Float32Array;
    const nc = s.near.instanceColor?.array as Float32Array | undefined;
    const nt = (s.near.geometry.getAttribute('aTint2') as THREE.InstancedBufferAttribute).array as Float32Array;
    const far = s.far;
    const fm = far?.instanceMatrix.array as Float32Array | undefined;
    const fc = far?.instanceColor?.array as Float32Array | undefined;
    const ft = far ? ((far.geometry.getAttribute('aTint2') as THREE.InstancedBufferAttribute).array as Float32Array) : undefined;
    let a = 0, b = 0;
    for (let i = 0; i < s.count; i++) {
      const st = s.state[i];
      if (st === 1) {
        copy(s.matrices, i * 16, nm, a * 16, 16);
        if (nc) copy(s.colors, i * 3, nc, a * 3, 3);
        copy(s.tints, i * 3, nt, a * 3, 3);
        a++;
      } else if (st === 2 && fm && ft) {
        copy(s.matrices, i * 16, fm, b * 16, 16);
        if (fc) copy(s.colors, i * 3, fc, b * 3, 3);
        copy(s.tints, i * 3, ft, b * 3, 3);
        b++;
      }
    }
    s.nearCount = a;
    s.farCount = b;
    this.finish(s.near, a);
    if (s.disc) {
      // The discs share the near mesh's matrices.
      s.disc.count = a;
      s.disc.visible = a > 0;
    }
    if (far) this.finish(far, b);
  }

  private finish(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    for (const attr of [mesh.instanceMatrix, mesh.instanceColor, mesh.geometry.getAttribute('aTint2') as THREE.InstancedBufferAttribute]) {
      if (!attr) continue;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * attr.itemSize);
      attr.needsUpdate = true;
    }
    mesh.computeBoundingSphere();
    this.stats.uploads++;
  }

  dispose(): void {
    for (const m of this.casters) {
      m.removeFromParent();
      m.dispose();
    }
    for (const m of this.far) {
      m.removeFromParent();
      m.geometry.dispose();
      m.dispose();
    }
  }
}

function copy(from: Float32Array, i: number, to: Float32Array, j: number, n: number): void {
  for (let k = 0; k < n; k++) to[j + k] = from[i + k];
}
