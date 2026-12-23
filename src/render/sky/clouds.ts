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
import { TILE_GLSL, passMaterial } from '../post/pass';
import type { DomeUniforms } from './dome';
import { MOON_WAY_GLSL } from './moon';

/** The layer over the city's ground, metres: its underside, and how thick it is. */
export const CLOUD_BASE = 232;
export const CLOUD_DEPTH = 92;
/**
 * The same from space, where a layer a third of the planet's radius up would look like a wreath: it
 * hugs the planet, the towers stand out of it, and it rises out of the way as the camera comes down.
 */
export const CLOUD_BASE_FAR = 78;
export const CLOUD_DEPTH_FAR = 74;

const FRAG = /* glsl */ `
${LIGHT_GLSL}
${RAYS_GLSL}
${TILE_GLSL}
${MOON_WAY_GLSL}
varying vec2 vUv;
varying vec3 vRay;
// x, y: the shell's inner and outer radius (world units), z: extinction (per world unit), w: the most steps.
uniform vec4 uShell;
uniform sampler2D uDepth;
uniform float uUseDepth;
uniform vec2 uAirOver; // x: what is left of the air overhead
uniform highp sampler3D uHeaps; // uNoise, one level at a time

// The lumps the last look at the clouds came upon: light pools between them.
float lumpAt = 0.5;
// How coarse the noise is to be where the ray has got to: a pixel's width there, as a level of the broadest
// one's mipmaps. What is finer than a pixel would come and go with every frame. Blending two levels makes every
// look twice as dear, and a ray looks up to a hundred times: so each reads a single one, the finer or the
// coarser, and a tile of 4x4 pixels has as many of either as it takes (as with where the rays begin). The four
// pixels of a quad read the same: they are in each other's cache.
float level = 0.0;
// How far the tide of clouds is out along this ray: before the Moon's face only what stands highest is left,
// and there the hole has the clouds' own shapes for an edge.
float ebb = 0.0;

// The clouds before their edges are eaten into: positive inside. h: how far up the layer q is (relative
// to the planet's centre, r from it). The higher the field their shadows are made from, the taller the
// cloud: flat below, heaped above.
float heapAt(vec3 q, float r, out float h) {
  h = (r - uShell.x) / (uShell.y - uShell.x);
  if (h <= 0.0 || h >= 1.0) return -0.3;
  vec3 d = q / r;
  return min(cloudsMade(textureLod(uHeaps, d * 1.5 + uCloudDrift, level).r, d) - ebb, 1.0) - pow(h, 1.6) * 0.95;
}
// How much cloud there is at q: 0…1. Coarse skips the frayed edges.
float cloudIn(float d, vec3 q, float h, bool coarse) {
  if (d <= 0.0) return 0.0;
  d *= smoothstep(0.0, 0.14, h);
  // (Three and a half times as fine as the field, and the wisps nine times: two levels up, and three.)
  vec3 at = q * 5.2 + uCloudDrift * 2.6;
  float lumps = textureLod(uHeaps, at, level + 2.0).g;
  if (!coarse) lumpAt = lumps;
  d -= (1.0 - lumps) * (0.4 - 0.16 * d) * (1.0 - 0.7 * uOvercast);
  if (coarse || d <= 0.0) return smoothstep(0.0, 0.5, d);
  float wisps = textureLod(uHeaps, at * 2.6 + uTime * 0.002, level + 3.0).b;
  d -= (1.0 - wisps) * 0.16 * (1.0 - d) * (0.4 + 0.6 * h);
  return smoothstep(0.0, 0.5, d);
}
float cloudAt(vec3 q) {
  float h;
  float d = heapAt(q, length(q), h);
  return cloudIn(d, q, h, true);
}

void main() {
  // How far two pixels are apart, a unit away from here; 96: the field's texels to a unit.
  float spread = max(length(dFdx(vRay)), length(dFdy(vRay))) / length(vRay) * 96.0;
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
  float t0, t1 = -b + outer;
  // From above, a ray can dip out of the layer's underside and come up through it again far off: the
  // way in between is jumped over.
  float dip = 1e6, jump = 0.0;
  if (r0 < uShell.x) {
    // Under the layer: in at its underside, out at its top.
    t0 = -b + sqrt(inner);
  } else {
    t0 = max(-b - outer, 0.0);
    if (inner > 0.0 && -b - sqrt(inner) > 0.0) {
      dip = -b - sqrt(inner);
      jump = 2.0 * sqrt(inner);
    }
  }
  if (ground > 0.0 && -b - sqrt(ground) > 0.0) t1 = min(t1, -b - sqrt(ground));
  if (uUseDepth > 0.5) {
    float d = textureLod(uDepth, vUv, 0.0).r;
    if (d < 1.0) t1 = min(t1, viewDepth(d) * length(vRay));
  }
  if (t1 <= t0) return;
  if (t1 > dip) t1 = max(t1 - jump, dip);
  float span = min(t1 - t0, 1.3);
  // Through a cloud, short steps. The starts of neighbouring rays are spread over one; reading the picture
  // back through a box evens them out.
  float least = (3.5 + 110.0 / uShell.w) * uMetre;
  float dt = clamp(t0 * 0.006, least, 1.8 * least);
  float jitter = tileNoise(gl_FragCoord.xy);
  vec2 quad = floor(gl_FragCoord.xy * 0.5);
  float mixed = fract(quad.x * 0.5 + quad.y * quad.y * 0.75) + 0.125;
  // A closed ceiling has no shapes to leave: round the Moon's face it wears thin, unevenly.
  float worn = 0.0;
  if (uMoonWay.x > 0.0) {
    vec3 at = uOvercast > 0.0 ? normalize(dir + (textureLod(uNoise, dir * 0.8 + uCloudDrift, 0.0).rgb - 0.5) * (0.35 * uMoonWay.z * uOvercast)) : dir;
    float way = moonWay(at);
    ebb = way * 1.5 * (1.0 - uOvercast);
    worn = 0.95 * way * uOvercast;
  }

  // The key light and the sky as the clouds there have them (once: they change slowly along a ray).
  vec3 mid = q + dir * (t0 + 0.35 * span);
  float rm = length(mid);
  vec3 um = mid / rm;
  float mu = dot(um, uSunDir);
  float s = airSunSine(mu, airHorizon(rm));
  vec3 key, light0 = uKeyDir;
  if (uKeyMoon > 0.5) key = uMoonlight * (1.0 - smoothstep(-0.16, -0.02, s));
  else {
    key = uSunColor * airTransmittance(s + 0.015);
    if (uAway.w > 0.0 && s < -0.035) {
      // Seen from the Moon: it lights what lies in the night.
      key = uMoonlight * (0.7 * (1.0 - smoothstep(-0.16, -0.035, s)));
      light0 = normalize(uAway.xyz);
    }
  }
  key *= 1.0 - 0.85 * uOvercast;
  vec3 above = skyShade(um, um, mu, s), below = skyShade(-um, um, mu, s);
  // By night the city lights them from below.
  float on = uCityOn.x > 0.0 ? lampsOn(um) : 0.0;
  if (on > 0.0) {
    vec2 c = cityUv(um);
    vec3 g = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec3 a = textureLod(uCityMap, c + (vec2(float(i & 1), float(i >> 1)) - 0.5) * 0.045, 0.0).rgb;
      g += a * a;
    }
    below += g * (on * 0.07);
    above += g * (on * 0.02);
  }
  float toKey = dot(dir, light0);
  // Forward: silver linings, twice as bright as the cloud right by the sun. Backward: a soft glow.
  float phase = 0.72 + 0.28 * toKey * toKey + 0.036 / pow(1.4225 - 1.3 * toKey, 1.5);

  // Overcast, the ceiling is broad folds instead of lumps (half as fine as the field).
  float fold = mix(1.0, 0.62 + 0.76 * textureLod(uNoise, mid * 0.8 + uCloudDrift, log2(max((t0 + 0.35 * span) * spread, 1e-3)) - 0.91).a, uOvercast);
  above *= fold;
  below *= fold;
  float light = 1.0;
  vec3 sum = vec3(0.0);
  float where = 0.0, weight = 0.0;
  float reach = (uShell.y - uShell.x) * 0.17;
  // Along the layer the way is long, and mostly clear. The field changes by no more than so much a
  // metre, so a stride can go as far as there can be no cloud: every ray comes upon the same surface,
  // and none steps over it.
  int most = int(uShell.w);
  float t = t0, end = t0 + span, outside = -1.0, stride = 0.0;
  for (int i = 0; i < most; i++) {
    if (t > end) break;
    float way = t > dip ? t + jump : t;
    level = floor(log2(max(way * spread, 1e-3)) + mixed);
    vec3 p = q + dir * way;
    float r = length(p), h;
    float d = heapAt(p, r, h);
    if (d <= 0.0) {
      outside = d;
      stride = max(max(-d * 26.0 * uMetre, dt), 0.6 * (end - t) / float(most - i));
      t += stride;
      continue;
    }
    if (outside < 0.0) {
      // Just gone in: back to where the edge was.
      t += jitter * dt - stride * d / (d - outside);
      outside = 0.0;
      continue;
    }
    t += dt;
    d = cloudIn(d, p, h, false);
    if (d <= 0.004) continue;
    float lump = lumpAt;
    // Toward the light: how much cloud is in the way.
    float shade = 0.0;
    for (int k = 0; k < 3; k++) {
      float far = reach * (0.6 + 1.5 * float(k));
      shade += cloudAt(p + light0 * far) * (k == 0 ? 0.9 : 1.5);
    }
    shade *= reach * uShell.z;
    // Light gets deep into a cloud by many small turns: a second, gentler fall-off stands in for it.
    float lit = exp(-shade) * 0.7 + 0.3 * exp(-shade * 0.16);
    vec3 c = key * (phase * lit * (0.4 + 0.18 * h)) + mix(below, above, 0.25 + 0.75 * h) * ((0.62 + 0.36 * h) * mix(0.72 + 0.56 * lump, 1.4, 0.8 * uOvercast));
    float pass = exp(-d * uShell.z * dt);
    sum += c * light * (1.0 - pass);
    where += way * light * (1.0 - pass);
    weight += light * (1.0 - pass);
    light *= pass;
    if (light < 0.02) { light = 0.0; break; }
  }
  // Distance thins them into the sky's own colour.
  if (weight > 0.0) {
    float far = where / weight / uMetre;
    float veil = (1.0 - exp(-max(far - 160.0, 0.0) * (0.0016 + 0.0012 * uWeather.x))) * uAirOver.x;
    vec3 up = q / r0;
    float horizon = airHorizon(r0);
    float mu0 = dot(up, uSunDir);
    float s0 = airSunSine(mu0, horizon);
    float e = skyHeight(dir, up, horizon);
    vec3 air = skyAt(dir, up, e, mu0, s0) + sunGlow(dir, e, s0) * 0.6;
    sum = mix(sum, air * weight, veil);
  }
  // A star is so bright that it would shine through a cloud's last wisps: what little is let through is not.
  float open = mix(max(light - 0.12, 0.0) / 0.88, 1.0, worn);
  gl_FragColor = sane(vec4(sum * ((1.0 - open) / max(1.0 - light, 1e-3)), open));
}
`;

export interface CloudUniforms {
  uShell: THREE.IUniform<THREE.Vector4>;
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uUseDepth: THREE.IUniform<number>;
  uAirOver: THREE.IUniform<THREE.Vector2>;
  uMoonDir: THREE.IUniform<THREE.Vector3>;
  uMoonRight: THREE.IUniform<THREE.Vector3>;
  uMoonUp: THREE.IUniform<THREE.Vector3>;
  uMoonWay: THREE.IUniform<THREE.Vector4>;
}

/** @param dome the sky's uniforms: what is left of the air, and the Moon the clouds make way for. */
export function cloudMaterial(light: LightUniforms, rays: RayUniforms, dome: DomeUniforms, defines: Record<string, number>): { material: THREE.ShaderMaterial; uniforms: CloudUniforms } {
  const uniforms: CloudUniforms = {
    uShell: { value: new THREE.Vector4(1.35, 1.48, 60, 16) },
    uDepth: { value: null },
    uUseDepth: { value: 0 },
    uAirOver: dome.uAirOver,
    uMoonDir: dome.uMoonDir,
    uMoonRight: dome.uMoonRight,
    uMoonUp: dome.uMoonUp,
    uMoonWay: dome.uMoonWay,
  };
  const material = passMaterial('Clouds', FRAG, { ...light, ...rays, ...uniforms }, defines);
  return { material, uniforms };
}
