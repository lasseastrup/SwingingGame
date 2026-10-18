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
 * Both light their windows at dusk and night (windows.ts): the massing from the window the facade shader found
 * under the fragment and its run's seed (`aWin`), shells and full detail from each pane's tag (`aWin`), as
 * emission, so it shows whatever the sun does and blooms on the tiers that bloom.
 *
 * The patches chain onto whatever `onBeforeCompile` the factory's material already has, and find their way into
 * the shader through three.js's standard chunks; if a chunk is missing they warn once and leave the material
 * as it is. They run before the planet lighting's own patch, and read its sun and position only when the
 * planet lighting is installed (`planetLighting()`), which is also what the program cache key follows.
 */
import * as THREE from 'three';
import { createLitMaterial, planetLighting } from '../../render/litMaterial';
import { MASS_FRAG_DECL } from '../../vendor/storey/shader.js';
import { TAG_STRIDE } from './massing';
import { WINDOW_GLSL, windowUniforms } from './windows';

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
      [fs, '#include <emissivemap_fragment>'],
    ] as const;
    if (hooks.some(([src, h]) => !src.includes(h))) {
      if (!warned) console.warn('buildings: the lit material lacks a chunk the facade shader needs; massings draw plain');
      warned = true;
      return;
    }
    shader.uniforms.uWindowNight = windowUniforms.uWindowNight;
    shader.vertexShader = vs
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aFac; attribute vec2 aFac2; attribute float aSlot; attribute float aTag; attribute float aWin;
uniform highp sampler2D uBState;
varying vec4 vFac; varying vec2 vFac2; varying float vSlot; flat varying float vWinSeed;`,
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFac = aFac; vFac2 = aFac2; vSlot = aSlot; vWinSeed = aWin;')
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
    shader.fragmentShader = `${planetLighting() ? '#define WINDOW_SUN\n' : ''}${fs}`
      .replace('#include <common>', `#include <common>\n${MASS_FRAG_DECL}\nflat varying float vWinSeed;\n${WINDOW_GLSL}\n${FACADE_GLOW}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= facadeColor();')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  {
    float wShare = windowShare(windowNight());
    if (wShare > 0.0) totalEmissiveRadiance += facadeGlow(wShare);
  }`,
      );
  };
  m.customProgramCacheKey = () => `${prevKey.call(m)}|storey-massing`;
  return m;
}

/**
 * The massing's window light: the window the facade shader found under the fragment (`facadeWin`,
 * `facadeCell`), its light value from its run's seed, bay and storey. Lit windows stay themselves down to about
 * a pixel a bay, as a shell's panes do (geometry does not blur), so the switch between the two matches. Below
 * that, a storey glows with its windows' average (as bright as its occupancy) and, where storeys blur too, the
 * facade with the average of all of them, both dimmed: a uniform glow reads as a lit wall, not as windows, and
 * the eye takes a field of points as brighter than its average anyway.
 */
const FACADE_GLOW = /* glsl */ `
vec3 facadeGlow(float share) {
  if (facadeWin.y <= 0.0) return vec3(0.0);
  float occ = windowOccupancy(vWinSeed, facadeCell.y);
  float v = windowHash(vWinSeed, facadeCell.y, facadeCell.x) / occ;
  float sharpU = smoothstep(0.6, 1.8, facadeCell.z);
  float sharpV = smoothstep(0.6, 1.8, facadeCell.w);
  float px = sqrt(facadeCell.z * facadeWin.y * facadeCell.w * facadeWin.w);   // the window's size on screen
  vec3 storey = mix(windowMean(share * occ) * (0.6 * facadeWin.y), windowLight(v, share, px) * facadeWin.x, sharpU);
  return mix(windowMean(share) * (0.45 * facadeWin.y * facadeWin.w), storey * facadeWin.z, sharpV);
}
`;

let warnedShell = false;

/**
 * Shells (LOD1) and full detail (LOD0): vertex colours, lit by the factory; window panes carry their light's
 * tag in `aWin` (1 + the window's light value, windows.ts; 0 elsewhere, and where the attribute is missing).
 */
export function createShellMaterial(name = 'building-shell'): THREE.Material {
  const m = createLitMaterial({ name, vertexColors: true });
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    const vs = shader.vertexShader;
    const fs = shader.fragmentShader;
    if (![vs.includes('#include <common>'), vs.includes('#include <begin_vertex>'), fs.includes('#include <common>'), fs.includes('#include <emissivemap_fragment>')].every(Boolean)) {
      if (!warnedShell) console.warn('buildings: the lit material lacks a chunk the window lights need; shells stay dark at night');
      warnedShell = true;
      return;
    }
    shader.uniforms.uWindowNight = windowUniforms.uWindowNight;
    shader.vertexShader = vs
      .replace('#include <common>', '#include <common>\nattribute float aWin;\nflat varying float vWin;\nvarying float vWinUnit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWin = aWin;\n  vWinUnit = length(modelMatrix[0].xyz);');
    shader.fragmentShader = `${planetLighting() ? '#define WINDOW_SUN\n' : ''}${fs}`
      .replace('#include <common>', `#include <common>\nflat varying float vWin;\nvarying float vWinUnit;\n${WINDOW_GLSL}`)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  {
    // A pane's size on screen, for the bright ones' bloom: the root of its area in pixels, taking a pane as
    // 1.8 by 1.25 m against the surface a pixel covers here (vWinUnit is the scene's units to a metre). Worked out
    // before the branch, as derivatives need.
    float wPx = 1.5 * vWinUnit * inversesqrt(max(length(cross(dFdx(vViewPosition), dFdy(vViewPosition))), 1e-30));
    if (vWin >= 1.0) {
      float wShare = windowShare(windowNight());
      if (wShare > 0.0) totalEmissiveRadiance += windowLight(vWin - 1.0, wShare, wPx);
    }
  }`,
      );
  };
  m.customProgramCacheKey = () => `${prevKey.call(m)}|storey-shell`;
  return m;
}
