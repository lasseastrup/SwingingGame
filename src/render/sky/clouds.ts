/**
 * The clouds: a shell of small cumulus about 230 m up, marched at a fraction of the screen's
 * resolution. Flat undersides, heaped tops, silver edges against the sun, gold and rose from below
 * when it is low, and soft enough to fly through.
 *
 * What is where comes from one lookup in the noise volume by direction from the planet's centre
 * (`shaders/light.ts` makes the same one for the shadows they trail over the city: `cloudShade`), and
 * two finer ones that eat into the edges.
 *
 * The picture holds the clouds' own light (rgb, haze included) and what they let through (a). From
 * below, the sky dome puts it in the sky, behind the towers. From among the clouds or above them the
 * composite lays it over the scene, and the march stops at whatever stands in it.
 */
import * as THREE from 'three';
import { LIGHT_GLSL, type LightUniforms } from '../shaders/light';
import { RAYS_GLSL, type RayUniforms } from '../post/rays';
import { passMaterial } from '../post/pass';

/** The layer over the city's ground, metres: its underside, and how thick it is. */
export const CLOUD_BASE = 232;
export const CLOUD_DEPTH = 92;

const FRAG = /* glsl */ `
${LIGHT_GLSL}
${RAYS_GLSL}
varying vec2 vUv;
varying vec3 vRay;
// x, y: the shell's inner and outer radius (world units), z: extinction (per world unit), w: steps.
uniform vec4 uShell;
uniform sampler2D uDepth;
uniform float uUseDepth;
uniform float uAirOver;
uniform float uFrame;

// How much cloud there is at q (relative to the planet's centre): 0…1. Coarse skips the frayed edges.
float cloudAt(vec3 q, float r, bool coarse) {
  float h = (r - uShell.x) / (uShell.y - uShell.x);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec4 n = texture(uNoise, q / r * 1.15 + uCloudDrift);
  // The same threshold as cloudShade(): where the noise is high there is a cloud, the higher the taller.
  float where = (n.r - 1.02 + uCloudShade.z) / 0.28;
  // Flat below, heaped above.
  float d = min(where, 1.0) - pow(h, 1.7) * 0.92 - 0.1 * smoothstep(0.1, 0.0, h);
  d *= smoothstep(0.0, 0.09, h);
  if (d <= 0.0) return 0.0;
  vec3 at = q * 4.1 + uCloudDrift * 2.0;
  float lumps = texture(uNoise, at).g;
  d -= (1.0 - lumps) * 0.34 * (1.0 - 0.45 * d);
  if (coarse || d <= 0.0) return clamp(d * 2.2, 0.0, 1.0);
  float wisps = texture(uNoise, at * 2.7 + uTime * 0.002).b;
  d -= (1.0 - wisps) * 0.13 * (1.0 - d) * (0.4 + 0.6 * h);
  return clamp(d * 2.4, 0.0, 1.0);
}

void main() {
  vec3 dir = normalize(vRay);
  vec3 q = uEye - uPlanetCenter;
  float r0 = length(q);
  float b = dot(q, dir);
  float outer = b * b - r0 * r0 + uShell.y * uShell.y;
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (outer <= 0.0) return;
  outer = sqrt(outer);
  float inner = b * b - r0 * r0 + uShell.x * uShell.x;
  float ground = b * b - r0 * r0 + uAirGround * uAirGround * 0.98;
  float t0, t1;
  if (r0 < uShell.x) {
    // Under the layer: in at its underside, out at its top.
    t0 = -b + sqrt(inner);
    t1 = -b + outer;
  } else {
    t0 = max(-b - outer, 0.0);
    t1 = -b + outer;
    // Down through it the far wall is the underside.
    if (inner > 0.0 && -b - sqrt(inner) > 0.0) t1 = -b - sqrt(inner);
  }
  if (ground > 0.0 && -b - sqrt(ground) > 0.0) t1 = min(t1, -b - sqrt(ground));
  if (uUseDepth > 0.5) {
    float d = texture(uDepth, vUv).r;
    if (d < 1.0) t1 = min(t1, viewDepth(d) * length(vRay));
  }
  if (t1 <= t0) return;
  // Along the layer the way is long: far clouds are small, let the steps grow.
  float span = min(t1 - t0, 1.3);
  int steps = int(uShell.w);
  float dt = span / float(steps);
  float jitter = ditherNoise(gl_FragCoord.xy + 5.588238 * uFrame);

  // The key light and the sky as the clouds there have them (once: they change slowly along a ray).
  vec3 mid = q + dir * (t0 + 0.35 * span);
  float rm = length(mid);
  vec3 um = mid / rm;
  float mu = dot(um, uSunDir);
  float s = airSunSine(mu, airHorizon(rm));
  vec3 key;
  if (uKeyMoon > 0.5) key = uMoonlight * (1.0 - smoothstep(-0.16, -0.02, s)) * 1.6;
  else key = uSunColor * airTransmittance(s + 0.015);
  key *= 1.0 - 0.85 * uOvercast;
  vec3 above = skyShade(um, um, mu, s), below = skyShade(-um, um, mu, s) + vec3(0.0);
  float toKey = dot(dir, uKeyDir);
  // Forward: silver linings. Backward: the soft glow of a cloud with the sun behind you.
  float phase = 0.62 + 0.38 * toKey * toKey + 2.6 * (1.0 - 0.42) / pow(1.0 + 0.6084 - 1.56 * toKey, 1.5) * 0.36;

  float light = 1.0;
  vec3 sum = vec3(0.0);
  float where = 0.0, weight = 0.0;
  float reach = (uShell.y - uShell.x) * 0.17;
  for (int i = 0; i < steps; i++) {
    float t = t0 + (float(i) + jitter) * dt;
    vec3 p = q + dir * t;
    float r = length(p);
    float d = cloudAt(p, r, false);
    if (d <= 0.004) continue;
    // Toward the light: how much cloud is in the way.
    float shade = 0.0;
    for (int k = 0; k < 3; k++) {
      float far = reach * (0.6 + 1.5 * float(k));
      vec3 l = p + uKeyDir * far;
      shade += cloudAt(l, length(l), true) * (k == 0 ? 0.9 : 1.5);
    }
    shade *= reach * uShell.z;
    // Light gets deep into a cloud by many small turns: a second, gentler fall-off stands in for it.
    float lit = exp(-shade) * 0.78 + 0.22 * exp(-shade * 0.22);
    float h = (r - uShell.x) / (uShell.y - uShell.x);
    vec3 c = key * phase * lit * (0.62 + 0.38 * h) + mix(below, above, 0.25 + 0.75 * h) * (0.42 + 0.3 * h);
    float pass = exp(-d * uShell.z * dt);
    sum += c * light * (1.0 - pass);
    where += t * light * (1.0 - pass);
    weight += light * (1.0 - pass);
    light *= pass;
    if (light < 0.02) { light = 0.0; break; }
  }
  // Distance thins them into the sky's own colour.
  if (weight > 0.0) {
    float far = where / weight / uMetre;
    float veil = (1.0 - exp(-max(far - 120.0, 0.0) * 0.00105)) * uAirOver;
    vec3 up = q / r0;
    float horizon = airHorizon(r0);
    float mu0 = dot(up, uSunDir);
    float s0 = airSunSine(mu0, horizon);
    float e = skyHeight(dir, up, horizon);
    vec3 air = skyAt(dir, up, e, mu0, s0) + sunGlow(dir, e, s0) * 0.6;
    sum = mix(sum, air * weight, veil);
  }
  gl_FragColor = vec4(sum, light);
}
`;

export interface CloudUniforms {
  uShell: THREE.IUniform<THREE.Vector4>;
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uUseDepth: THREE.IUniform<number>;
  uAirOver: THREE.IUniform<number>;
  uFrame: THREE.IUniform<number>;
}

export function cloudMaterial(light: LightUniforms, rays: RayUniforms, airOver: THREE.IUniform<number>, defines: Record<string, number>): { material: THREE.ShaderMaterial; uniforms: CloudUniforms } {
  const uniforms: CloudUniforms = {
    uShell: { value: new THREE.Vector4(1.35, 1.48, 60, 16) },
    uDepth: { value: null },
    uUseDepth: { value: 0 },
    uAirOver: airOver,
    uFrame: { value: 0 },
  };
  const material = passMaterial('Clouds', FRAG, { ...light, ...rays, ...uniforms }, defines);
  return { material, uniforms };
}
