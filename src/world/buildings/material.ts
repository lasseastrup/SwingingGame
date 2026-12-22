/**
 * The buildings' material (DESIGN §15.7, VISION §7): one program for every wall, window, shopfront and roof of the
 * city, on the massing geometry alone, at every distance. It is the shared lit-material factory's (so it takes the
 * planet's lighting), with the facade shader (facade.ts) in front of the lighting and its glass behind it:
 *
 * - the vertex stage hands on where the fragment is on its facade (`aFac`, `aFac2`), its run's parameter row
 *   (`aSlot`) and window seed (`aWin`), and its building's up and front, from a small per-building texture;
 * - before the lighting, `facadeShade` ray-casts the window, the room and the wall, and sets the colour and the
 *   normal the lighting gets, and what shines by itself (rooms, lamps at night: windows.ts);
 * - the lighting's two sun functions pass through the facade's own (`fcKeepShadow`, `fcKeepFilter`), which keep
 *   what they say; so the reveals of the windows cast shadows, and
 * - after it, `facadeGlass` adds what the panes reflect and the sun's glint, in the light the lighting found.
 *
 * The patches chain onto whatever `onBeforeCompile` the factory's material already has, and find their way into
 * the shader through three.js's standard chunks; if a chunk is missing they warn once and leave the material as it
 * is. They run before the planet lighting's own patch, and read its sun and position only when the planet lighting
 * is installed (`planetLighting()`), which is also what the program cache key follows.
 */
import * as THREE from 'three';
import { createLitMaterial, planetLighting } from '../../render/litMaterial';
import type { QualityTier } from '../../render/quality';
import { FACADE_GLSL } from './facade';
import { WINDOW_GLSL, windowUniforms } from './windows';

/** Shared by the building materials: how much of the facade shader runs (0 no rooms, 1 rooms, 2 with things in them). */
export const facadeUniforms: { uFacadeDetail: THREE.IUniform<number> } = { uFacadeDetail: { value: 2 } };

/** The facade shader's share of a quality tier: a uniform, so switching tiers compiles nothing. */
export function setFacadeQuality(tier: QualityTier): void {
  facadeUniforms.uFacadeDetail.value = tier === 'low' ? 0 : tier === 'medium' ? 1 : 2;
}

/** What the facade shader reads: the parameter rows, each building's frame, and the pictures behind the windows. */
export class BuildingTextures {
  readonly params: THREE.DataTexture;
  /** Two texels a building: its up, its street front's direction (planet-local). */
  readonly frames: THREE.DataTexture;
  /** The rooms atlas (rooms.ts): one plain texel until it is drawn. */
  readonly rooms: THREE.DataTexture;

  constructor(params: Float32Array, width: number, rows: number, buildings: readonly { matrix: readonly number[]; front: readonly number[] }[]) {
    this.params = new THREE.DataTexture(params, width, rows, THREE.RGBAFormat, THREE.FloatType);
    this.params.needsUpdate = true;
    const h = Math.max(1, Math.ceil(buildings.length / 128));
    const frames = new Float32Array(256 * h * 4);
    buildings.forEach(({ matrix: m, front: f }, i) => frames.set([m[4], m[5], m[6], 0, f[0], f[1], f[2], 0], i * 8));
    this.frames = new THREE.DataTexture(frames, 256, h, THREE.RGBAFormat, THREE.FloatType);
    this.frames.needsUpdate = true;
    this.rooms = new THREE.DataTexture(new Uint8Array([150, 135, 115, 0]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.rooms.colorSpace = THREE.SRGBColorSpace;
    this.rooms.magFilter = THREE.LinearFilter;
    this.rooms.minFilter = THREE.LinearMipmapLinearFilter;
    this.rooms.generateMipmaps = true;
    this.rooms.needsUpdate = true;
  }

  /** Put the drawn atlas in place of the plain texel. */
  setRooms(data: Uint8ClampedArray<ArrayBuffer> | Uint8Array<ArrayBuffer>, width: number, height: number): void {
    // A texture's storage is allocated for good at its first upload: a new size needs a new one.
    this.rooms.dispose();
    this.rooms.image = { data: new Uint8Array(data.buffer), width, height };
    this.rooms.needsUpdate = true;
  }

  dispose(): void {
    this.params.dispose();
    this.frames.dispose();
    this.rooms.dispose();
  }
}

let warned = false;

/** The buildings' material: the factory's lit material with the facade shader. */
export function createMassingMaterial(tex: BuildingTextures, name = 'building-massing'): THREE.Material {
  const m = createLitMaterial({ name });
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    const vs = shader.vertexShader;
    const fs = shader.fragmentShader;
    const hooks = [
      [vs, '#include <common>'],
      [vs, '#include <begin_vertex>'],
      [fs, '#include <common>'],
      [fs, '#include <emissivemap_fragment>'],
      [fs, '#include <opaque_fragment>'],
    ] as const;
    if (hooks.some(([src, h]) => !src.includes(h))) {
      if (!warned) console.warn('buildings: the lit material lacks a chunk the facade shader needs; buildings draw plain');
      warned = true;
      return;
    }
    shader.uniforms.uParams = { value: tex.params };
    shader.uniforms.uFrames = { value: tex.frames };
    shader.uniforms.uRooms = { value: tex.rooms };
    shader.uniforms.uWindowNight = windowUniforms.uWindowNight;
    shader.uniforms.uFacadeDetail = facadeUniforms.uFacadeDetail;
    shader.vertexShader = vs
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aFac; attribute vec2 aFac2; attribute float aSlot; attribute float aTag; attribute float aWin;
uniform highp sampler2D uFrames;
varying vec4 vFac; varying vec2 vFac2; varying float vSlot; varying vec3 vFacP;
flat varying float vWinSeed; flat varying vec3 vFacUp; flat varying vec3 vFacFront;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  {
    vFac = aFac; vFac2 = aFac2; vSlot = aSlot; vWinSeed = aWin;
    // The scene's units to a metre: the game's group is scaled into the planet renderer's units.
    float unit = length(modelMatrix[0].xyz);
    vFacP = (modelMatrix * vec4(position, 1.0)).xyz / unit;
    int fr = int(aTag + 0.5) * 2;
    vFacUp = mat3(modelMatrix) * texelFetch(uFrames, ivec2(fr % 256, fr / 256), 0).xyz / unit;
    vFacFront = mat3(modelMatrix) * texelFetch(uFrames, ivec2(fr % 256 + 1, fr / 256), 0).xyz / unit;
  }`,
      );
    shader.fragmentShader = `${planetLighting() ? '#define WINDOW_SUN\n' : ''}${fs}`
      .replace('#include <common>', `#include <common>\nflat varying float vWinSeed;\n${WINDOW_GLSL}\n${FACADE_GLSL}\n${KEEP_SUN}`)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  vec3 fcView = normalize((vec4(-vViewPosition, 0.0) * viewMatrix).xyz);
  diffuseColor.rgb = facadeShade(normalize((vec4(normal, 0.0) * viewMatrix).xyz), fcView);
  normal = normalize((viewMatrix * vec4(fcN, 0.0)).xyz);
  totalEmissiveRadiance += fcEmit;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
    vec3 fcUp = normalize(vFacUp);
#ifdef WINDOW_SUN
    vec3 fcSun = uSunColor * fcSunFilter * smoothstep(-0.07, 0.12, dot(normalize(vLitWorldPos - uPlanetCenter), uSunDir));
#else
    vec3 fcSun = vec3(2.4, 2.26, 2.0);
#endif
    // Kept finite: one stray pixel would spread through the bloom's whole chain.
    outgoingLight = clamp(outgoingLight + fcSunBehind * fcSun * fcSunVis + facadeGlass(fcView, fcUp, fcSun), vec3(0.0), vec3(50.0));
  }
#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `${prevKey.call(m)}|facade`;
  return m;
}

/**
 * The planet lighting's calls for the sun go through the facade's own functions from here on. (A macro that names
 * itself is not expanded again: the original is what runs inside.)
 */
const KEEP_SUN = /* glsl */ `
#ifdef WINDOW_SUN
  #define sunShadowMap(p, n) fcKeepShadow(sunShadowMap(p, n))
  #define sunTransmittance(p) fcKeepFilter(sunTransmittance(p))
#endif
`;
