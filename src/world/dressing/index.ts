/**
 * What stands on the city's walls, roofs and yards, as meshes (README.md). The data is made in the buildings worker
 * (assemble.ts); this puts it into the scene: one mesh per 128 m cell drawn close by, a few big ones for the skyline,
 * one material for all, and the signs' API (../signs/index.ts).
 */
import * as THREE from 'three';
import type { QualityTier } from '../../render/quality';
import { CitySigns } from '../signs/index';
import type { DressingData } from './assemble';
import { createDressingMaterial, dressingMesh, dressingUniforms, type DressingUniforms } from './material';

export type { DressingData } from './assemble';

export class CityDressing {
  readonly group = new THREE.Group();
  /** Drawn within the buildings' `nearRange`, folded away before it ends. */
  readonly near: THREE.Mesh[];
  /** Drawn at any distance. */
  readonly far: THREE.Mesh[];
  readonly signs: CitySigns;
  readonly uniforms: DressingUniforms;
  readonly stats: DressingData['stats'];
  /** What is on the statue's plinth: something for the time being, or the statue (shown as the car's fame has it, `signs.fame`). */
  readonly statue: { before: THREE.Mesh; after: THREE.Mesh } | null;
  private readonly material: THREE.Material;

  constructor(data: DressingData, tier: QualityTier) {
    this.group.name = 'city-dressing';
    this.group.matrixAutoUpdate = false;
    this.stats = data.stats;
    this.uniforms = dressingUniforms();
    this.material = createDressingMaterial(this.uniforms);
    this.near = data.near.map((n) => dressingMesh(n.arrays, this.material, `dressing-cell-${n.key}`));
    this.far = data.far.map((a, i) => dressingMesh(a, this.material, `dressing-far-${i}`));
    this.group.add(...this.near, ...this.far);
    this.statue = data.statue && { before: dressingMesh(data.statue.before, this.material, 'statue-before'), after: dressingMesh(data.statue.after, this.material, 'statue') };
    if (this.statue) this.group.add(this.statue.before, this.statue.after);
    this.signs = new CitySigns(data.signs, this.far, this.uniforms, tier, this.statue);
  }

  /** The signs' atlas, once it is painted. */
  setAtlas(image: ImageBitmap | HTMLCanvasElement): void {
    const t = new THREE.Texture(image);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    this.uniforms.uSigns.value.dispose();
    this.uniforms.uSigns.value = t;
  }

  /** Dressing folds away by these distances (m), what is small by the second: the buildings' LOD drops it just after. */
  setRange(near: number, small: number): void {
    this.uniforms.uFoldAt.value.set(near * 0.68, near * 0.93, small * 0.68, small * 0.93);
  }

  dispose(): void {
    for (const m of [...this.near, ...this.far, ...(this.statue ? [this.statue.before, this.statue.after] : [])]) m.geometry.dispose();
    this.material.dispose();
    this.uniforms.uSigns.value.dispose();
    this.signs.dispose();
  }
}
