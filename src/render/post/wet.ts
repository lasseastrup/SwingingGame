/**
 * Wet streets and roofs: what lies flat and shines mirrors what stands on it. A ray is bounced off every
 * wet, level pixel (half resolution) and followed across the depth buffer; where it meets something, that
 * something's picture (a lit window, a neon sign, a pair of headlights) is stretched down the street, and
 * where it meets nothing it mirrors the sky and the street lamps, which the city's light map remembers
 * beyond the picture's edge (all there is on Low). Puddles are smoother than the asphalt round them, and
 * rain breaks both up in rings.
 *
 * Costs nothing when it is dry: the pass is not drawn. The surfaces darken by themselves
 * (`shaders/light.ts`: `weatherOn`).
 */
import * as THREE from 'three';
import { CITY_EAST, CITY_SOUTH, type Vec3Like } from '../../world/chart';
import { LIGHT_GLSL, type LightUniforms } from '../shaders/light';
import { TILE_GLSL, passMaterial } from './pass';
import { RAYS_GLSL, type RayUniforms } from './rays';

const v3 = (v: Readonly<Vec3Like>): string => `vec3(${v.x.toFixed(9)}, ${v.y.toFixed(9)}, ${v.z.toFixed(9)})`;
const EAST = v3(CITY_EAST);
const SOUTH = v3(CITY_SOUTH);

const FRAG = /* glsl */ `
${LIGHT_GLSL}
${RAYS_GLSL}
${TILE_GLSL}
uniform mat4 uViewProj;
varying vec2 vUv;
varying vec3 vRay;
uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform vec2 uTexel;
uniform float uSteps;

vec3 worldAt(vec2 uv) {
  // The ray through the texel's own middle (screenLight.ts says why).
  uv = (floor(uv / uTexel) + 0.5) * uTexel;
  return rayAt(uv) * viewDepth(textureLod(uDepth, uv, 0.0).r);
}
vec3 hash32(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
// Rings where drops land: the slope they give the water.
vec2 rings(vec2 p, float t) {
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 g = p * (i == 0 ? 2.1 : 3.3) + float(i) * 13.7;
    vec2 cell = floor(g);
    float when = t * (i == 0 ? 1.5 : 2.1) + hash32(cell + 3.0).z * 7.0;
    vec3 h = hash32(cell + floor(when) * 17.0);
    float age = fract(when);
    vec2 off = fract(g) - 0.28 - 0.44 * h.xy;
    float d = length(off);
    float wave = sin((d - age * 0.5) * 42.0) * exp(-abs(d - age * 0.5) * 16.0) * (1.0 - age);
    sum += off / max(d, 1e-3) * wave * (1.0 - smoothstep(0.3, 0.5, d));
  }
  return sum;
}

void main() {
  gl_FragColor = vec4(0.0);
  vec2 here = (floor(gl_FragCoord.xy) * 2.0 + 0.5) * uTexel;
  float d = textureLod(uDepth, here, 0.0).r;
  if (d >= 1.0) return;
  float z = viewDepth(d);
  float metres = z / uMetre;
  if (metres > 240.0) return;
  vec3 P = rayAt(here) * z; // from the eye
  vec3 rx = worldAt(here + vec2(uTexel.x, 0.0)) - P, lx = P - worldAt(here - vec2(uTexel.x, 0.0));
  vec3 uy = worldAt(here + vec2(0.0, uTexel.y)) - P, dy = P - worldAt(here - vec2(0.0, uTexel.y));
  vec3 ax = dot(rx, rx) < dot(lx, lx) ? rx : lx, ay = dot(uy, uy) < dot(dy, dy) ? uy : dy;
  vec3 N = normalize(cross(ax, ay));
  vec3 q = uEye + P - uPlanetCenter;
  float r = length(q);
  vec3 up = q / r;
  float level = smoothstep(0.955, 0.985, dot(N, up));
  if (level <= 0.0 || r < uAirGround - 1.2 * uMetre) return;

  vec3 m = q / uMetre;
  vec2 g = vec2(dot(m, ${EAST}), dot(m, ${SOUTH}));
  // How coarse the noise is to be, from how far apart two pixels are on the ground (two of the depth's: this picture
  // is half as large). The GPU goes by the pixels next door, and those have often left by now: a wall, the sky.
  float coarse = log2(max(128.0 * sqrt(max(dot(ax, ax), dot(ay, ay))) / uMetre, 1e-3));
  // Puddles gather where the ground is a little low.
  float low = textureLod(uNoise, vec3(g * 0.021, 0.21), coarse - 5.57).a * 0.7 + textureLod(uNoise, vec3(g * 0.083, 0.63), coarse - 3.59).a * 0.3;
  float puddle = smoothstep(0.62, 0.8, low + 0.32 * (uWeather.z - 0.6)) * smoothstep(0.25, 0.8, uWeather.z);
  float wet = level * smoothstep(0.02, 0.5, uWeather.z) * (1.0 - smoothstep(0.1, 0.5, uWeather.y)) * (1.0 - smoothstep(170.0, 240.0, metres));

  vec3 V = normalize(P);
  float rough = mix(0.085, 0.012, puddle);
  // Rough water tips the mirror toward and away from us: it draws lights out into streaks down the road.
  vec3 along = normalize(V - up * dot(V, up));
  // Thirty-two tips of the mirror in two tiles, which the composite reads back as one.
  float n0 = tileNoise(gl_FragCoord.xy) - 0.03125 * mod(floor(gl_FragCoord.y * 0.25), 2.0), n1 = fract(n0 * 5.0 + 0.4);
  vec3 tilt = along * (n0 - 0.5) * rough * 2.0 + cross(up, along) * (n1 - 0.5) * rough * 0.5;
  vec3 slope = textureLod(uNoise, vec3(g * 0.35, uTime * 0.03), coarse - 1.51).rgb - 0.5;
  tilt += (slope - up * dot(slope, up)) * rough * 0.35;
  if (uWeather.x > 0.02 && metres < 45.0) {
    vec2 ring = rings(g, uTime) * uWeather.x * (1.0 - smoothstep(25.0, 45.0, metres)) * mix(0.35, 1.0, puddle);
    tilt += (${EAST} * ring.x + ${SOUTH} * ring.y) * 0.22;
  }
  vec3 n = normalize(up + tilt);
  vec3 R = reflect(V, n);
  R = normalize(R + up * max(0.02 - dot(R, up), 0.0));

  float horizon = airHorizon(r);
  float mu = dot(up, uSunDir);
  float s = airSunSine(mu, horizon);
  vec3 sky = skyAt(R, up, skyHeight(R, up, horizon), mu, s) + sunHaze(R, 0.1, s);
  // Between the buildings, what the ray meets beyond the picture is mostly walls: the city's map knows how
  // much of the sky is left over them.
  float rise = max(dot(R, up), 0.0), high = (r - uAirGround) / uMetre;
  float open = min(skyOpen(texture(uCityMap, cityUv(normalize(q + R * (14.0 * uMetre)))), high + 14.0 * rise),
    skyOpen(texture(uCityMap, cityUv(normalize(q + R * (45.0 * uMetre)))), high + 45.0 * rise));
  sky = mix(skyShade(normalize(up - R), up, mu, s) * 0.32, sky, open * open);
  // The lamps hang six metres up: where the mirrored ray passes that height, the pools say how near one is.
  if (uCityOn.x > 0.0) {
    vec3 above = normalize(q + R * (6.0 * uMetre / max(dot(R, up), 0.035)));
    vec3 pool = texture(uCityMap, cityUv(above)).rgb;
    pool *= pool;
    sky += pool * pool * (lampsOn(above) * 5.0);
  }
  vec3 seen = sky;
  float jitter = 0.55 + 0.9 * n1;
  float before = 0.0;
  float reach = 0.0;
  for (float i = 0.0; i < uSteps; i++) {
    // However few the steps: they grow so that the last one goes two hundred times as far as the first.
    reach = (0.1 + 0.02 * metres) * (exp2((i + jitter) * 7.6 / uSteps) - 0.6) * uMetre;
    vec4 c = uViewProj * vec4(uEye + P + R * reach, 1.0);
    if (c.w <= 0.0) break;
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float there = viewDepth(textureLod(uDepth, uv, 0.0).r);
    float behind = c.w - there;
    if (behind > 0.0 && behind < (reach - before) * 1.6 + 0.4 * uMetre) {
      // Halve the last step a few times to land on it.
      float a = before, b = reach;
      vec2 hit = uv;
      for (int k = 0; k < 4; k++) {
        float mid = 0.5 * (a + b);
        vec4 cm = uViewProj * vec4(uEye + P + R * mid, 1.0);
        vec2 um = cm.xy / cm.w * 0.5 + 0.5;
        if (cm.w > viewDepth(textureLod(uDepth, um, 0.0).r)) { b = mid; hit = um; } else a = mid;
      }
      vec2 edge = smoothstep(vec2(0.0), vec2(0.08), hit) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - hit);
      seen = mix(sky * 0.5, min(sane(textureLod(uScene, hit, 0.0)).rgb, vec3(5.0)), edge.x * edge.y);
      break;
    }
    before = reach;
  }
  // The sun and the Moon in the water, as long as nothing shades them.
  vec3 H = normalize(uKeyDir - V);
  float nh = max(dot(n, H), 0.0);
  float a2 = (rough * 2.2 + 0.03) * (rough * 2.2 + 0.03), dd = nh * nh * (a2 - 1.0) + 1.0;
  float lobe = a2 / max(PI * dd * dd, 1e-4);
  vec3 key = uKeyMoon > 0.5 ? uMoonlight * (1.0 - smoothstep(-0.16, -0.02, s)) : uSunColor * airTransmittance(s);
  seen += key * min(lobe * 0.09, 6.0) * sunShadowMap(uEye + P, up) * (1.0 - uOvercast);

  float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(-dot(V, up), 0.0, 1.0), 5.0);
  float amount = wet * mix(fresnel * 0.8 + 0.04, fresnel + 0.05, puddle);
  gl_FragColor = sane(vec4(seen * amount, amount * 0.9));
}
`;

export interface WetUniforms {
  uScene: THREE.IUniform<THREE.Texture | null>;
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uTexel: THREE.IUniform<THREE.Vector2>;
  uSteps: THREE.IUniform<number>;
}

export function wetMaterial(light: LightUniforms, rays: RayUniforms, defines: Record<string, number>): { material: THREE.ShaderMaterial; uniforms: WetUniforms } {
  const uniforms: WetUniforms = { uScene: { value: null }, uDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uSteps: { value: 16 } };
  return { material: passMaterial('Wet', FRAG, { ...light, ...rays, ...uniforms }, defines), uniforms };
}
