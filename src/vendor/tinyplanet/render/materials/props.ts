import * as THREE from 'three';
import { SANE_GLSL } from '../../../../render/shaders/sane'; // SWING
import { COMMON_GLSL } from '../shaders/common';
import { NOISE_GLSL } from '../shaders/noise';
import { PROP_COLORS } from '../propGeometry';
import type { QualityDefines } from '../quality';

const VERT = /* glsl */ `
attribute float aPart;
attribute float aAO;
attribute float aSway;
attribute vec3 aTint2;
uniform float uTime;
uniform float uWind;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vPart;
varying float vAO;
varying float vHeight;
varying float vFoliage;
varying vec3 vTint;
varying vec3 vTint2;

void main() {
  vec3 pos = position;
  // Wind: each instance sways with its own phase; tips move more than trunks (aSway).
  vec3 ip = instanceMatrix[3].xyz;
  float phase = dot(ip, vec3(31.7, 17.9, 23.3)) * 9.0;
  float t = uTime;
  vec2 gust = vec2(sin(t * 1.7 + phase) + 0.4 * sin(t * 3.3 + phase * 1.7), cos(t * 1.3 + phase * 0.8));
  gust *= 0.6 + 0.4 * sin(t * 0.35 + phase * 0.1);
  pos.xz += gust * aSway * uWind;

  vec4 wp = modelMatrix * instanceMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vPart = aPart;
  vAO = aAO;
  vHeight = position.y;
  vFoliage = step(0.5, aPart) * step(aPart, 1.5) * step(0.01, aSway);
#ifdef USE_INSTANCING_COLOR
  vTint = instanceColor;
#else
  vTint = vec3(1.0);
#endif
  vTint2 = aTint2;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
${NOISE_GLSL}
${COMMON_GLSL}

uniform vec3 uWoodColor;
uniform vec3 uWindowColor;
uniform vec3 uWindowGlow;
uniform vec3 uStoneColor;
uniform vec3 uAccentColor;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vPart;
varying float vAO;
varying float vHeight;
varying float vFoliage;
varying vec3 vTint;
varying vec3 vTint2;

void main() {
  vec3 N = normalize(vNormal);
  vec3 up = normalize(vWorldPos - uPlanetCenter);
  vec3 L = uKeyDir; // SWING: the game's light (src/render/shaders/light.ts), here and below
  vec3 V = normalize(cameraPosition - vWorldPos);
  float sunDot = dot(up, uSunDir);
  Light light = lightAt(vWorldPos, N, sunShadowMap(vWorldPos, N));
  vec3 sunLight = light.key;

  int part = int(vPart + 0.5);
  vec3 base;
  if (part == 0) base = uWoodColor;
  else if (part == 1) base = vTint;
  else if (part == 2 || part == 5) base = vTint2;
  else if (part == 3) base = uWindowColor;
  else if (part == 6) base = uStoneColor;
  else base = uAccentColor;

  // SWING: clamped. A leaf thinner than a pixel is asked for its shade far beside itself.
  float ao = clamp(vAO, 0.0, 1.2) * mix(0.62, 1.0, smoothstep(0.0, 0.3, vHeight));
  weatherOn(base, vWorldPos, N, up, light.open); // SWING
  float NdotL = dot(N, L);
  float diff = max(NdotL, 0.0);
  // Foliage scatters light around the crown: softer wrap and light shining through the leaves.
  if (vFoliage > 0.5) diff = diff * 0.8 + 0.2 * smoothstep(-0.5, 0.5, NdotL);
  vec3 fill = base * light.fill * ao; // SWING
  vec3 col = base * (sunLight * diff + light.other * max(dot(N, light.toOther), 0.0)) * mix(0.7, 1.0, ao) + fill;
  vec3 H = normalize(L + V);
  if (vFoliage > 0.5) {
    float through = pow(max(dot(-V, L), 0.0), 3.0) * 0.5 + 0.1 * smoothstep(-0.2, 0.5, -NdotL);
    col += base * base * 1.6 * sunLight * through * ao;
  } else if (part == 1) {
    // A faint sheen on roofs, rocks and cacti.
    col += sunLight * pow(max(dot(N, H), 0.0), 24.0) * 0.05;
  }
  if (part == 0 || part == 2 || part == 6) {
    // Walls catch a little warm light from the windows at night.
    float dusk = 1.0 - smoothstep(-0.18, 0.04, sunDot);
    col += base * vec3(1.0, 0.58, 0.26) * dusk * 0.06;
  }
  if (part == 3) {
    // Glass reflects the sky and catches the sun; it glows warm at night.
    float fres = 0.06 + 0.94 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0); // SWING: clamped, a hair over 1 has no such power
    col = mix(col, skyRadiance(reflect(-V, N), up, 0.0), fres * 0.8); // SWING: the sky itself
    col += sunLight * pow(max(dot(N, H), 0.0), 140.0) * 0.9;
    float night = 1.0 - smoothstep(-0.18, 0.04, sunDot);
    col = mix(col, uWindowGlow * 2.6, night);
  }

  // SWING: alpha is the share of the light that is fill, for the ambient occlusion (litMaterial.ts).
  // SWING: and nothing that is not a colour leaves here (src/render/shaders/sane.ts).
  gl_FragColor = sane(vec4(col, clamp(dot(fill, vec3(0.333)) / max(dot(col, vec3(0.333)), 1e-4), 0.0, 1.0)));
}
`;

const SHADOW_VERT = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uPlanetCenter;
uniform float uOffset;
attribute float aShade;
varying float vShade;
varying float vDay;

void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec3 base = (m * vec4(0.0, position.y, 0.0, 1.0)).xyz;
  vec4 wp = m * vec4(position, 1.0);
  vec3 up = normalize(base - uPlanetCenter);
  float sunDot = dot(up, uSunDir);
  // The shadow falls away from the sun, further when the sun is low.
  float s = length(m[0].xyz);
  wp.xyz -= (uSunDir - up * sunDot) * s * uOffset;
  vDay = smoothstep(-0.02, 0.3, sunDot);
  vShade = aShade;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SHADOW_FRAG = /* glsl */ `
${SANE_GLSL}
uniform float uStrength;
varying float vShade;
varying float vDay;

void main() {
  gl_FragColor = sane(vec4(0.0, 0.0, 0.0, smoothstep(0.0, 0.4, vShade) * uStrength * (0.35 + 0.65 * vDay))); // SWING: sane
}
`;

/**
 * Contact shadows under props: soft dark discs, nudged away from the sun. With a sun shadow map
 * they only add a little ambient occlusion where props meet the ground.
 */
export function createPropShadowMaterial(shared: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'PropShadowMaterial',
    uniforms: {
      uSunDir: shared.uSunDir,
      uPlanetCenter: shared.uPlanetCenter,
      uStrength: { value: 0.75 },
      uOffset: { value: 0.35 },
    },
    vertexShader: SHADOW_VERT,
    fragmentShader: SHADOW_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
}

export function createPropMaterial(
  shared: Record<string, THREE.IUniform>,
  quality: QualityDefines,
): THREE.ShaderMaterial {
  const defines: Record<string, string | number | boolean> = { ...quality };
  return new THREE.ShaderMaterial({
    name: 'PropMaterial', // SWING: the cloud puffs' variant is gone (src/render/sky/clouds.ts)
    uniforms: {
      ...shared,
      uWind: { value: 0.02 },
      uWoodColor: { value: new THREE.Color(PROP_COLORS.wood) },
      uWindowColor: { value: new THREE.Color(PROP_COLORS.window) },
      uWindowGlow: { value: new THREE.Color(PROP_COLORS.windowGlow) },
      uStoneColor: { value: new THREE.Color(PROP_COLORS.stone) },
      uAccentColor: { value: new THREE.Color(PROP_COLORS.accent) },
    },
    defines,
    vertexShader: VERT,
    fragmentShader: FRAG,
  });
}
