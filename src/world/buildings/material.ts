/**
 * The buildings' materials (DESIGN §15.7). Both come from the shared lit-material factory, so they take the
 * planet's lighting when workstream A fills it in:
 *
 * - **Massing** (cells): Storey's facade shader (`facadeColor`, vendor/storey/shader.js) sets the diffuse colour
 *   from the per-run parameter rows (wall, trim, glass and roof colours, window spec, storey height, bands,
 *   parapet), so windows are drawn, not modelled. A per-building state texture says which LOD each building
 *   shows; the vertex stage moves a building's massing out of the clip volume while it shows a finer LOD, so a
 *   cell never rebuilds for LOD changes and nothing is discarded (no `discard`: Apple GPUs keep hidden-surface
 *   removal).
 * - **Shells and full detail**: plain vertex colours.
 *
 * The patch chains onto whatever `onBeforeCompile` the factory's material already has, and finds its way into
 * the shader through three.js's standard chunks; if a chunk is missing it warns once and leaves the material
 * as it is.
 */
import * as THREE from 'three';
import { createLitMaterial } from '../../render/litMaterial';
import { MASS_FRAG_DECL } from '../../vendor/storey/shader.js';
import { TAG_STRIDE } from './massing';

/** The per-building LOD a massing cell reads, and the facade parameter rows. */
export class BuildingTextures {
  readonly params: THREE.DataTexture;
  readonly state: THREE.DataTexture;
  private readonly stateData: Float32Array;

  constructor(params: Float32Array, width: number, rows: number, buildings: number) {
    this.params = new THREE.DataTexture(params, width, rows, THREE.RGBAFormat, THREE.FloatType);
    this.params.needsUpdate = true;
    const h = Math.max(1, Math.ceil(buildings / 256));
    this.stateData = new Float32Array(256 * h).fill(2);
    this.state = new THREE.DataTexture(this.stateData, 256, h, THREE.RedFormat, THREE.FloatType);
    this.state.needsUpdate = true;
  }

  /** The LOD building `i` shows (0 full detail, 1 shell, 2 massing): its massing draws only at 2. */
  setShown(i: number, lod: number): void {
    if (this.stateData[i] === lod) return;
    this.stateData[i] = lod;
    this.state.needsUpdate = true;
  }

  shown(i: number): number {
    return this.stateData[i];
  }

  dispose(): void {
    this.params.dispose();
    this.state.dispose();
  }
}

let warned = false;

/** The massing material: the factory's lit material with Storey's facade colours and the per-building LOD clip. */
export function createMassingMaterial(tex: BuildingTextures, name = 'building-massing'): THREE.Material {
  const m = createLitMaterial({ name });
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    shader.uniforms.uParams = { value: tex.params };
    shader.uniforms.uBState = { value: tex.state };
    const vs = shader.vertexShader;
    const fs = shader.fragmentShader;
    const hooks = [
      [vs, '#include <common>'],
      [vs, '#include <begin_vertex>'],
      [vs, '#include <project_vertex>'],
      [fs, '#include <common>'],
      [fs, '#include <color_fragment>'],
    ] as const;
    if (hooks.some(([src, h]) => !src.includes(h))) {
      if (!warned) console.warn('buildings: the lit material lacks a chunk the facade shader needs; massings draw plain');
      warned = true;
      return;
    }
    shader.vertexShader = vs
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aFac; attribute vec2 aFac2; attribute float aSlot; attribute float aTag;
uniform highp sampler2D uBState;
varying vec4 vFac; varying vec2 vFac2; varying float vSlot;`,
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFac = aFac; vFac2 = aFac2; vSlot = aSlot;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  {
    // A building showing a finer LOD hides its massing here: its triangles are moved out of the clip volume.
    float lodTag = floor((aTag + 0.5) / ${TAG_STRIDE.toFixed(1)});
    if (lodTag < 2.5) {
      int ib = int(aTag - lodTag * ${TAG_STRIDE.toFixed(1)} + 0.5);
      if (texelFetch(uBState, ivec2(ib % 256, ib / 256), 0).r < 1.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  }`,
      );
    shader.fragmentShader = fs
      .replace('#include <common>', `#include <common>\n${MASS_FRAG_DECL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= facadeColor();');
  };
  m.customProgramCacheKey = () => `${prevKey.call(m)}|storey-massing`;
  return m;
}

/** Shells (LOD1) and full detail (LOD0): vertex colours, lit by the factory. */
export function createShellMaterial(name = 'building-shell'): THREE.Material {
  return createLitMaterial({ name, vertexColors: true });
}
