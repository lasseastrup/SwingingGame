/**
 * The material factory every city, prop and hero mesh is made from (PLAN §3, DESIGN §15.7).
 *
 * With the planet's lighting installed (`setPlanetLighting`, which PlanetWorld calls), a lit
 * material is lit by the same chunk as the planet's own terrain (`shaders/light.ts`), so city and
 * planet read as one world:
 * - sunlight coloured by the air it came through, so it turns golden at sunset and goes out at the
 *   terminator, and the Moon's in its place by night;
 * - the sky's light by the surface's normal about the LOCAL up, the direction away from the planet's
 *   centre (a hemisphere light would use the world's +Y, which is wrong on a planet), with the
 *   ground's bounce from below, closed in between buildings, and the street lamps' glow at night;
 * - the shadow maps: the planet-wide one and the two squares round the hero;
 * - the weather: soaked, or under snow;
 * - linear HDR output for the post chain (`post/PostChain.ts`), with the share of the light that is
 *   fill in alpha for its ambient occlusion.
 * It is diffuse only, like the planet's own materials, on every tier. What glows: ordinary lit
 * windows 1–2 (linear, before exposure), neon and screens 3–6, headlights 4–8.
 *
 * Without the planet (plain sandboxes) it is the stand-in: Lambert shading lit by `StandInLights`.
 *
 * Either way the material is a MeshLambertMaterial, so code that sets `.color`, clones it, or adds
 * its own `onBeforeCompile` keeps working: the planet lighting is applied after the caller's hook,
 * and the program cache key covers both. Planet-lit materials ignore three.js lights.
 */
import * as THREE from 'three';
import { NOISE_GLSL } from '../vendor/tinyplanet/render/shaders/noise';
import { LIGHT_GLSL } from './shaders/light';

export interface LitMaterialOptions {
  name?: string;
  /** Base colour, multiplied with vertex colours when those are on. Default white. */
  color?: THREE.ColorRepresentation;
  vertexColors?: boolean;
  map?: THREE.Texture | null;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  flatShading?: boolean;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
}

export function createLitMaterial(o: LitMaterialOptions = {}): THREE.Material {
  const m = new PlanetLitMaterial({
    color: o.color ?? 0xffffff,
    vertexColors: o.vertexColors ?? false,
    map: o.map ?? null,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
    flatShading: o.flatShading ?? false,
    side: o.side ?? THREE.FrontSide,
    transparent: o.transparent ?? false,
    opacity: o.opacity ?? 1,
  });
  if (o.name) m.name = o.name;
  return m;
}

// ---------------------------------------------------------------------------------------------
// The planet's lighting

/** What a lit material needs from the planet (PlanetWorld builds it from Tiny Planet's view). */
export interface PlanetLighting {
  /** The planet's shared uniforms (PlanetView.uniforms): sun, atmosphere, shadow maps, night fill. */
  uniforms: Record<string, THREE.IUniform>;
  /** Shader defines for the quality tier: SUN_STEPS, SUN_SHADOWS, SHADOW_TAPS, ... */
  defines: Record<string, number>;
}

let lighting: PlanetLighting | null = null;
let lightingKey = 'stand-in';
const live = new Set<WeakRef<PlanetLitMaterial>>();
/** Ids of the uniform sets lighting has used: a program is bound to the uniforms it was compiled with. */
const uniformIds = new WeakMap<object, number>();
let nextUniformId = 1;

/**
 * Light every lit material with the planet (or with the stand-in lights again, given null).
 * Materials made before or after the call both follow it: they take another program on their
 * next draw. The program cache key is the uniform set's identity and the defines, so going back to
 * lighting used before finds its programs compiled already, and lighting with the same key (a
 * quality tier switched to: they share their defines) leaves the materials as they are.
 */
export function setPlanetLighting(l: PlanetLighting | null): void {
  lighting = l;
  let id = l ? uniformIds.get(l.uniforms) : undefined;
  if (l && id === undefined) uniformIds.set(l.uniforms, (id = nextUniformId++));
  const key = l ? `planet${id}:${JSON.stringify(l.defines)}` : 'stand-in';
  if (key === lightingKey) return;
  lightingKey = key;
  for (const ref of live) {
    const m = ref.deref();
    if (m) m.needsUpdate = true;
    else live.delete(ref);
  }
}

/** The lighting lit materials currently use (null: the stand-in lights). */
export function planetLighting(): PlanetLighting | null {
  return lighting;
}

type CompileHook = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void;

/**
 * The material behind `createLitMaterial`. Assigning `onBeforeCompile` stores the caller's hook;
 * the hook three runs is the caller's, then the planet lighting.
 */
export class PlanetLitMaterial extends THREE.MeshLambertMaterial {
  readonly isPlanetLitMaterial = true;
  /** The caller's own onBeforeCompile, if any. */
  userCompile: CompileHook | null = null;
  private inUserCompile = false;
  readonly compileHook: CompileHook = (shader, renderer) => {
    // A caller that chains the usual way (`const prev = m.onBeforeCompile; m.onBeforeCompile =
    // (s, r) => { prev.call(m, s, r); … }`) read this very hook as `prev`: its call back in must not
    // run the caller's hook again (endless recursion); the lighting follows once, below.
    if (this.inUserCompile) return;
    this.inUserCompile = true;
    try {
      this.userCompile?.(shader, renderer);
    } finally {
      this.inUserCompile = false;
    }
    if (lighting) applyPlanetLighting(shader, lighting, this.name);
  };

  constructor(parameters?: THREE.MeshLambertMaterialParameters) {
    super(parameters);
    const ref = new WeakRef(this);
    live.add(ref);
    this.addEventListener('dispose', () => live.delete(ref));
  }

  override customProgramCacheKey(): string {
    return `${this.userCompile ? this.userCompile.toString() : ''}|${lightingKey}`;
  }
}

// TypeScript will not let a subclass turn a method into an accessor, so define it on the prototype.
Object.defineProperty(PlanetLitMaterial.prototype, 'onBeforeCompile', {
  configurable: true,
  get(this: PlanetLitMaterial): CompileHook {
    return this.compileHook;
  },
  set(this: PlanetLitMaterial, fn: CompileHook | null) {
    this.userCompile = fn;
  },
});

const VERTEX_DECL = /* glsl */ `#include <common>
varying vec3 vLitWorldPos;`;

const VERTEX_WORLD = /* glsl */ `#include <worldpos_vertex>
{
  // World position for the planet lighting (the stock chunk computes it only for env maps and shadows).
  vec4 litWorld = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    litWorld = batchingMatrix * litWorld;
  #endif
  #ifdef USE_INSTANCING
    litWorld = instanceMatrix * litWorld;
  #endif
  vLitWorldPos = (modelMatrix * litWorld).xyz;
}`;

// The stock normal, and what to do where there is none: of a flat face it is worked out from how the surface
// moves from one pixel to the next, and right before the lens it does not always move. Then it faces us.
const FRAGMENT_NORMAL = /* glsl */ `#include <normal_fragment_begin>
{
  #ifdef FLAT_SHADED
    vec3 across = cross(dFdx(vViewPosition), dFdy(vViewPosition));
  #else
    vec3 across = vNormal;
  #endif
  if (dot(across, across) <= 0.0) normal = normalize(vViewPosition + vec3(0.0, 0.0, 1e-9));
}`;

// The light chunk defines PI its own way; take its definition.
const FRAGMENT_DECL = /* glsl */ `#include <common>
#undef PI
${NOISE_GLSL}
${LIGHT_GLSL}
varying vec3 vLitWorldPos;`;

// The same light as the planet's terrain and props (vendor render/materials/terrain.ts).
const FRAGMENT_LIGHT = /* glsl */ `{
  // Paint gives back no more than it gets. A triangle thinner than a pixel is asked for its colour far beside
  // itself, and what its corners say, carried on that far, is a thousand times white, or below black: a sparkle.
  diffuseColor.rgb = clamp(diffuseColor.rgb, 0.0, 2.0);
  vec3 litN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  float litShadow = sunShadowMap(vLitWorldPos, litN);
  Light lit = lightAt(vLitWorldPos, litN, litShadow);
  vec3 litUp = normalize(vLitWorldPos - uPlanetCenter);
  weatherOn(diffuseColor.rgb, vLitWorldPos, litN, litUp, lit.open);
  vec3 litDirect = directOn(lit, litN);
  reflectedLight.directDiffuse += diffuseColor.rgb * litDirect;
  reflectedLight.indirectDiffuse += diffuseColor.rgb * lit.fill;
}`;

// What share of the pixel's light is fill, for the post chain: ambient occlusion darkens that alone
// (a sunlit wall or a lit window keeps its light in a corner). Alpha is free for it when opaque.
const FRAGMENT_SHARE = /* glsl */ `#include <opaque_fragment>
#ifdef OPAQUE
{
  const vec3 litLuma = vec3(0.2126, 0.7152, 0.0722);
  gl_FragColor.a = clamp(dot(reflectedLight.indirectDiffuse, litLuma) / max(dot(outgoingLight, litLuma), 1e-4), 0.0, 1.0);
}
#endif`;

const warned = new Set<string>();

function applyPlanetLighting(shader: THREE.WebGLProgramParametersWithUniforms, l: PlanetLighting, name: string): void {
  const vs = shader.vertexShader;
  const fs = shader.fragmentShader;
  const needs = ['#include <common>', '#include <lights_fragment_begin>', '#include <lights_fragment_maps>', '#include <lights_fragment_end>'];
  if (!vs.includes('#include <worldpos_vertex>') || needs.some((n) => !fs.includes(n))) {
    // A caller's hook replaced the chunks the lighting hangs off: keep the stand-in lighting.
    if (!warned.has(name)) {
      warned.add(name);
      console.warn(`litMaterial: cannot apply the planet lighting to "${name}"; its shader lacks the Lambert chunks`);
    }
    return;
  }
  shader.vertexShader = vs.replace('#include <common>', VERTEX_DECL).replace('#include <worldpos_vertex>', VERTEX_WORLD);
  shader.fragmentShader = fs
    .replace('#include <common>', FRAGMENT_DECL)
    .replace('#include <lights_fragment_begin>', FRAGMENT_LIGHT)
    .replace('#include <lights_fragment_maps>', '')
    .replace('#include <lights_fragment_end>', '')
    .replace('#include <normal_fragment_begin>', FRAGMENT_NORMAL)
    .replace('#include <opaque_fragment>', FRAGMENT_SHARE)
    // (After whatever the caller's hook has put before it.)
    .replace('#include <tonemapping_fragment>', 'gl_FragColor = sane(gl_FragColor);\n#include <tonemapping_fragment>');
  for (const [k, u] of Object.entries(l.uniforms)) shader.uniforms[k] = u;
  shader.defines = { ...(shader.defines ?? {}), ...l.defines };
}

// ---------------------------------------------------------------------------------------------
// Stand-in lights

/**
 * Stand-in lights for sandboxes and early integration: a sun and an even fill. A hemisphere light
 * would be wrong on a planet (its "up" is the world's, not the ground's), so the fill is ambient.
 */
export class StandInLights {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  readonly fill = new THREE.AmbientLight(0xb8c8ff, 0.9);

  constructor() {
    this.group.name = 'stand-in-lights';
    this.group.add(this.sun, this.sun.target, this.fill);
    this.setSun(new THREE.Vector3(0.55, 0.65, 0.5));
  }

  /** Direction *toward* the sun, in the frame of the group's parent. */
  setSun(towardSun: THREE.Vector3): void {
    this.sun.position.copy(towardSun).normalize().multiplyScalar(5000);
    this.sun.target.position.set(0, 0, 0);
  }
}
