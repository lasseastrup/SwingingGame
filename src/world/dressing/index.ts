/**
 * What stands on the city's walls, roofs and yards, as meshes (README.md). The data is made in the buildings worker
 * (assemble.ts); this puts it into the scene: one mesh per 128 m cell drawn close by, a few big ones for the skyline,
 * one material for all, and the signs' API (../signs/index.ts).
 */
import * as THREE from 'three';
import { PaintedTexture, easel, type Picture } from '../../render/canvases';
import type { GlowLight } from '../../render/cityGlow';
import type { QualityTier } from '../../render/quality';
import { CitySigns } from '../signs/index';
import { paintAtlas } from '../signs/paint';
import type { DressingData } from './assemble';
import { lighthouseBeam } from './beam';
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
  /** The lighthouse's two beams, by night. */
  readonly beam: THREE.Mesh | null;
  /** What lights the streets besides their lamps, and the roofs: shop windows, neon, screens, strings of bulbs (render/cityGlow.ts `addLights`). */
  readonly glows: readonly GlowLight[];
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
    const s = data.statue;
    this.statue = s && { before: dressingMesh(s.before, this.material, 'statue-before'), after: dressingMesh(s.after, this.material, 'statue') };
    if (this.statue) this.group.add(this.statue.before, this.statue.after);
    this.beam = data.beam && lighthouseBeam(data.beam.at, data.beam.up);
    if (this.beam) this.group.add(this.beam);
    const g = data.glows;
    this.glows = Array.from({ length: g.length / 7 }, (_, n) => {
      const i = n * 7;
      return { x: g[i], z: g[i + 1], height: g[i + 2], color: [g[i + 3], g[i + 4], g[i + 5]] as const, floor: g[i + 6] || undefined };
    });
    const vec = (v: readonly number[]) => ({ x: v[0], y: v[1], z: v[2] });
    const plinth = s && this.statue ? { ...this.statue, position: vec(s.at), up: vec(s.up), front: vec(s.front) } : null;
    this.signs = new CitySigns(data.signs, this.far, this.uniforms, tier, plinth);
  }

  /** The signs' atlas, once it is painted. `since`: `wipes()` when that was begun (render/canvases.ts). */
  setAtlas(image: Picture, since?: number): void {
    const { width } = image;
    const t = new PaintedTexture('signs', () => {
      const c = easel(width, width, false);
      for (const _ of paintAtlas(c, width)) void _;
      return c.canvas;
    });
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.give(image, since);
    this.uniforms.uSigns.value.dispose();
    this.uniforms.uSigns.value = t;
  }

  /** Dressing folds away by these distances (m), what is small by the second: the buildings' LOD drops it just after. */
  setRange(near: number, small: number): void {
    this.uniforms.uFoldAt.value.set(near * 0.68, near * 0.93, small * 0.68, small * 0.93);
  }

  dispose(): void {
    for (const m of [...this.near, ...this.far, ...(this.statue ? [this.statue.before, this.statue.after] : [])]) m.geometry.dispose();
    this.beam?.geometry.dispose();
    (this.beam?.material as THREE.Material | undefined)?.dispose();
    this.material.dispose();
    this.uniforms.uSigns.value.dispose();
    this.signs.dispose();
  }
}
