/**
 * What the toys are drawn with: one shader program for every vehicle, loose thing and bird. It is the
 * game's lit material (render/litMaterial.ts), so toys stand in the planet's light like the city does,
 * plus three things of its own:
 *
 * - **Parts move in the vertex shader.** Wheels roll and steer, eyelids droop, bodies lean on their
 *   springs, foam arms wave, wings flap, all from a handful of numbers per instance, so a car is one
 *   instance and not fifteen meshes.
 * - **Lamps.** A part marked as a lamp glows by its instance's lamp levels, in HDR, for the bloom.
 * - **Gloss.** The planet's light is diffuse; toys are varnished. A highlight (from the sun the
 *   lighting already worked out, shadow and all) and a reflection of the sky, a haze at the horizon
 *   and a row of made-up buildings, by how glossy each part is. No texture is read for it.
 *
 * The numbers per instance are five texels of a float texture, laid out in `toyBatch.ts`.
 */
import * as THREE from 'three';
import { createLitMaterial, planetLighting } from '../../render/litMaterial';
import { PIVOT_RANGE } from './toy';

/** Texels per instance, and instances per row of the texture. */
export const LOOK_TEXELS = 5;
export const LOOK_ROW = 32;

/** The atlas's cells for liveries and plates (fractions of its width and height). */
export const LIVERY = { columns: 4, w: 1 / 4, h: 1 / 8 } as const;
export const PLATE = { columns: 8, w: 1 / 8, h: 1 / 32, top: 3 / 4 } as const;

/** Shared by every toy material: how much night it is, 0…1. */
export const toyShared = { night: { value: 0 } };

const VERTEX_DECL = /* glsl */ `#include <batching_pars_vertex>
attribute vec4 aTint;
attribute vec4 aPart;
attribute vec4 aPivot;
attribute vec2 aUv;
uniform highp sampler2D uToyLook;
uniform float uToyNight;
varying vec3 vToyBase;
varying vec3 vToyGlow;
varying vec4 vToyArt;

vec3 toyLinear(vec3 c) {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}
vec2 toyTurn(vec2 v, float a) {
  float c = cos(a), s = sin(a);
  return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
}`;

const VERTEX_MOVE = /* glsl */ `#include <batching_vertex>
  int toyId = int(getIndirectIndex(gl_DrawID));
  ivec2 toyAt = ivec2((toyId % ${LOOK_ROW}) * ${LOOK_TEXELS}, toyId / ${LOOK_ROW});
  vec4 toyPaint = texelFetch(uToyLook, toyAt, 0);
  vec4 toyLamp = texelFetch(uToyLook, toyAt + ivec2(1, 0), 0);
  vec4 toyPose = texelFetch(uToyLook, toyAt + ivec2(2, 0), 0);
  vec4 toyLean = texelFetch(uToyLook, toyAt + ivec2(3, 0), 0);
  vec4 toyLimb = texelFetch(uToyLook, toyAt + ivec2(4, 0), 0);

  vec3 toyP = position;
  vec3 toyN = normal;
  vec3 toyPv = aPivot.xyz * ${PIVOT_RANGE.toFixed(1)};
  int toyMove = int(aPart.x + 0.5);
  if (toyMove >= 2) {
    toyP -= toyPv;
    if (toyMove == 2 || toyMove == 3) {
      // Rolling: the top of the wheel goes forward. Then steering, positive to the left. A wheel
      // smaller than its vehicle's others (a tractor's front ones) says how much faster it turns.
      float a = toyPose.x * (1.0 + 4.0 * aPivot.w);
      toyP.yz = toyTurn(toyP.yz, a);
      toyN.yz = toyTurn(toyN.yz, a);
      if (toyMove == 3) {
        toyP.zx = toyTurn(toyP.zx, toyPose.y);
        toyN.zx = toyTurn(toyN.zx, toyPose.y);
      }
    } else if (toyMove == 4) {
      // About a hinge across the eye, which may look to the side (pivot.w: how far, over half a turn).
      float a = toyPose.z * 2.05;
      float side = aPivot.w * 3.14159265;
      toyP.zx = toyTurn(toyP.zx, -side);
      toyN.zx = toyTurn(toyN.zx, -side);
      toyP.yz = toyTurn(toyP.yz, a);
      toyN.yz = toyTurn(toyN.yz, a);
      toyP.zx = toyTurn(toyP.zx, side);
      toyN.zx = toyTurn(toyN.zx, side);
    } else if (toyMove == 5) {
      // A foam arm: bends more towards its end, and its end comes late.
      float f = aPivot.w;
      float a = sign(toyPv.x) * toyLimb.y * (0.25 + 0.55 * sin(toyLimb.x - f * 1.9)) * (0.35 + 0.65 * f);
      toyP.xy = toyTurn(toyP.xy, a);
      toyN.xy = toyTurn(toyN.xy, a);
      toyP.yz = toyTurn(toyP.yz, toyLimb.y * 0.3 * cos(toyLimb.x * 0.61 - f * 1.3) * f);
    } else if (toyMove == 6) {
      // A wing: up and down about its shoulder, its tip a little behind.
      float a = sign(toyPv.x) * toyLimb.y * sin(toyLimb.x - aPivot.w * 1.1) * 1.05;
      toyP.xy = toyTurn(toyP.xy, a);
      toyN.xy = toyTurn(toyN.xy, a);
    } else if (toyMove == 7) {
      toyP.xy = toyTurn(toyP.xy, toyLimb.z);
      toyN.xy = toyTurn(toyN.xy, toyLimb.z);
    } else if (toyMove == 8) {
      toyP.zx = toyTurn(toyP.zx, toyLimb.z);
      toyN.zx = toyTurn(toyN.zx, toyLimb.z);
    } else if (toyMove == 9) {
      // Something on a spring of its own, on the roof: leans much further than the body does.
      toyP.xy = toyTurn(toyP.xy, toyLean.x * 3.2);
      toyN.xy = toyTurn(toyN.xy, toyLean.x * 3.2);
      toyP.yz = toyTurn(toyP.yz, toyLean.y * 3.2);
      toyN.yz = toyTurn(toyN.yz, toyLean.y * 3.2);
    } else if (toyMove == 10) {
      // Something on a string.
      toyP.xy = toyTurn(toyP.xy, toyLimb.x);
      toyN.xy = toyTurn(toyN.xy, toyLimb.x);
      toyP.yz = toyTurn(toyP.yz, toyLimb.y);
      toyN.yz = toyTurn(toyN.yz, toyLimb.y);
    }
    toyP += toyPv;
  }
  if (toyMove == 0 || (toyMove > 3 && toyMove < 10)) {
    // The body on its springs: rolls and pitches about a point low in the middle.
    toyP.y -= 0.3;
    toyP.xy = toyTurn(toyP.xy, toyLean.x);
    toyN.xy = toyTurn(toyN.xy, toyLean.x);
    toyP.yz = toyTurn(toyP.yz, toyLean.y);
    toyN.yz = toyTurn(toyN.yz, toyLean.y);
    toyP.y += 0.3 + toyLean.z;
  }

  vec3 toyOwn = toyLinear(aTint.rgb);
  vToyBase = mix(toyOwn, toyOwn * toyPaint.rgb, aTint.a);
  int toyGlow = int(aPart.y + 0.5);
  // Positive: light of its own colour. Negative: whatever is painted there, lit from behind. Red
  // alone negative: a skin with a lamp inside, which the fragment shader gives its roundness.
  // By night the eye (and the exposure) is open: a lamp needs a fraction of what it needs against
  // the sun, or it drowns the face it is in.
  vToyGlow = vec3(0.0);
  float toyNeed = mix(1.0, 0.24, uToyNight);
  if (toyGlow == 1) vToyGlow = vec3(1.0, 0.8, 0.5) * toyLamp.x * 6.2 * toyNeed;
  else if (toyGlow == 2) vToyGlow = vec3(1.0, 0.035, 0.02) * toyLamp.y * 3.2 * toyNeed;
  else if (toyGlow == 3) vToyGlow = vec3(1.0, 0.33, 0.02) * toyLamp.z * 4.5 * toyNeed;
  else if (toyGlow == 4) vToyGlow = vec3(1.0, 0.33, 0.02) * toyLamp.w * 4.5 * toyNeed;
  else if (toyGlow == 5) vToyGlow = vec3(1.0, 0.33, 0.02) * toyLean.w * 5.0 * toyNeed;
  else if (toyGlow == 6) vToyGlow = vec3(1.0, 0.6, 0.27) * toyLimb.w * uToyNight * 0.26;
  else if (toyGlow == 7) vToyGlow = -vec3(0.75) * uToyNight * max(toyLimb.w, 0.0);
  else if (toyGlow == 8) vToyGlow = vec3(-1.0, 1.0, 1.0) * uToyNight * max(toyLean.w, 0.001) * mix(0.95, 0.1, toyMove == 4 ? 0.6 : aPivot.w);
  int toyArt = int(aPart.w + 0.5);
  vToyArt = vec4(aUv, 0.0, aPart.z / 255.0);
  if (toyArt == 1) vToyArt.z = 1.0;
  else if (toyArt == 2 && toyPaint.w >= 0.0) {
    float c = floor(toyPaint.w + 0.5);
    vToyArt.xy = (vec2(mod(c, ${LIVERY.columns.toFixed(1)}), floor(c / ${LIVERY.columns.toFixed(1)})) + aUv) * vec2(${LIVERY.w.toFixed(6)}, ${LIVERY.h.toFixed(6)});
    vToyArt.z = 1.0;
  } else if (toyArt == 3 && toyPose.w >= 0.0) {
    float c = floor(toyPose.w + 0.5);
    vToyArt.xy = (vec2(mod(c, ${PLATE.columns.toFixed(1)}), floor(c / ${PLATE.columns.toFixed(1)})) + aUv) * vec2(${PLATE.w.toFixed(6)}, ${PLATE.h.toFixed(6)}) + vec2(0.0, ${PLATE.top.toFixed(6)});
    vToyArt.z = 1.0;
  }`;

const FRAGMENT_DECL = /* glsl */ `#include <color_pars_fragment>
uniform sampler2D uToyAtlas;
uniform float uToyNight;
varying vec3 vToyBase;
varying vec3 vToyGlow;
varying vec4 vToyArt;

vec3 toyLinear(vec3 c) {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}`;

const FRAGMENT_COLOR = /* glsl */ `#include <color_fragment>
  // The atlas is premultiplied, in sRGB: taken apart again before it is made linear.
  vec4 toyArt = texture2D(uToyAtlas, vToyArt.xy) * vToyArt.z;
  diffuseColor.rgb = mix(clamp(vToyBase, 0.0, 1.0), toyLinear(toyArt.rgb / max(toyArt.a, 0.004)), toyArt.a);`;

const FRAGMENT_GLOW = /* glsl */ `#include <emissivemap_fragment>
  if (vToyGlow.r < 0.0 && vToyGlow.g > 0.0) {
    // A paper lantern: yellow where it is thin and near the flame, redder and darker round the edge,
    // where one looks through more of it.
    float through = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    float level = vToyGlow.g * (0.22 + 0.78 * through * sqrt(through));
    totalEmissiveRadiance += level * mix(vec3(1.0, 0.56, 0.3), vec3(1.0, 0.84, 0.58), min(1.0, level * 2.2)) * diffuseColor.rgb;
  } else totalEmissiveRadiance += vToyGlow.r < 0.0 ? -vToyGlow * diffuseColor.rgb : vToyGlow * (1.0 - 0.9 * toyArt.a);`;

/** With the planet's light: the varnish. Runs after the lighting, inside main(). */
const FRAGMENT_GLOSS = /* glsl */ `#include <aomap_fragment>
{
  float gloss = vToyArt.w;
  vec3 wN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  vec3 wV = normalize((vec4(normalize(vViewPosition), 0.0) * viewMatrix).xyz);
  vec3 up = groundUp(vLitWorldPos);
  float sunDot = dot(up, uSunDir);
  float nv = clamp(dot(wN, wV), 0.0, 1.0);
  float nl = max(dot(wN, uKeyDir), 0.0);
  float chrome = smoothstep(0.88, 0.97, gloss);
  float fresnel = pow(1.0 - nv, 5.0);

  // The sun (or the Moon) as the lighting found it here, through the air and the shadows.
  vec3 sun = nl > 0.015 ? reflectedLight.directDiffuse / (max(diffuseColor.rgb, vec3(0.002)) * nl) : vec3(0.0);
  float nh = max(dot(wN, normalize(uKeyDir + wV)), 0.0);
  float tight = mix(24.0, 420.0, gloss * gloss);
  float lobe = pow(nh, tight) * (tight + 8.0) * 0.0398 * mix(0.05, 0.6, chrome) * min(1.0, nl * 4.0);
  vec3 shine = sun * min(lobe, 6.0) * smoothstep(0.02, 0.35, gloss);

  // What the varnish mirrors: the sky, brighter at the horizon, with a skyline standing in it.
  vec3 r = reflect(-wV, wN);
  float ru = dot(r, up);
  vec3 side = normalize(cross(up, vec3(0.31, 0.87, 0.38)));
  float az = atan(dot(r, cross(side, up)), dot(r, side)) * 3.2;
  float cell = floor(az);
  float roof = 0.05 + 0.33 * fract(sin(cell * 91.7) * 437.5) * smoothstep(0.02, 0.12, abs(fract(az) - 0.5) * -1.0 + 0.5);
  float open = smoothstep(roof - 0.03, roof + 0.03, ru);
  vec3 sky = skyRadiance(normalize(r + up * max(0.0, 0.02 - ru)), up, 0.0);
  vec3 town = skyLight(up, up, sunDot) * vec3(0.42, 0.38, 0.34) + uSunColor * max(sunDot, 0.0) * 0.05;
  // By night the skyline has its lights on.
  town += vec3(1.0, 0.62, 0.3) * uToyNight * 0.16 * step(0.55, fract(sin(cell * 17.3 + floor(ru * 26.0) * 7.9) * 951.3)) * step(0.0, ru);
  vec3 mirror = mix(town * smoothstep(-0.75, 0.05, ru), sky, open);
  float keen = smoothstep(0.1, 0.7, gloss);
  float much = mix(mix(0.045, 0.12, smoothstep(0.7, 0.82, gloss)) + 0.75 * fresnel, 0.78 + 0.2 * fresnel, chrome) * keen;

  reflectedLight.directDiffuse *= 1.0 - 0.85 * chrome;
  reflectedLight.indirectDiffuse *= 1.0 - 0.8 * chrome;
  totalEmissiveRadiance += shine + mirror * mix(vec3(1.0), diffuseColor.rgb * 1.25, chrome) * much;
}`;

/** The material for one batch of toys; all of them share one program. */
export function createToyMaterial(look: THREE.Texture, atlas: THREE.Texture, name: string): THREE.Material {
  const m = createLitMaterial({ name });
  const uniforms = { look: { value: look }, atlas: { value: atlas } };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uToyLook = uniforms.look;
    shader.uniforms.uToyAtlas = uniforms.atlas;
    shader.uniforms.uToyNight = toyShared.night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <batching_pars_vertex>', VERTEX_DECL)
      .replace('#include <batching_vertex>', VERTEX_MOVE)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = toyN;')
      .replace('#include <begin_vertex>', 'vec3 transformed = toyP;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_pars_fragment>', FRAGMENT_DECL)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace('#include <emissivemap_fragment>', FRAGMENT_GLOW);
    // The gloss reads the planet's light; under the stand-in lights toys are matt.
    if (planetLighting()) shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', FRAGMENT_GLOSS);
  };
  return m;
}
