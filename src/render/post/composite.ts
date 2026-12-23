/**
 * The air between the camera and everything else, and what the screen-space passes found out, put into
 * the picture: contact shadows on the fill light, reflections in the wet, haze lit by the sun's beams,
 * fog, the blue rim of air seen from space, clouds in front of the scene when the camera is among or
 * above them, and the exposure. Out comes linear light as the film will see it (1 = a white wall).
 *
 * **Haze.** Thin and tuned to the city: a tenth of a tower a hundred metres off, a fifth at two, a good
 * third at four, thicker in the streets than over the roofs. It has the colour of the sky low down in
 * that direction, so towers go gold toward the sun and blue away from it, and it glows where the sun
 * reaches it (`screenLight.ts`: the shafts).
 *
 * **Fog** lies low and is as thick as the story asks: a street's length at full.
 */
import * as THREE from 'three';
import { AIR_LEFT_GLSL } from '../air';
import { LIGHT_GLSL, type LightUniforms } from '../shaders/light';
import { EVENLY_GLSL, STREAKED_GLSL, passMaterial } from './pass';
import { RAYS_GLSL, type RayUniforms } from './rays';
import { PACK_GLSL } from './screenLight';

const FRAG = /* glsl */ `
${LIGHT_GLSL}
${AIR_LEFT_GLSL}
${RAYS_GLSL}
${PACK_GLSL}
${EVENLY_GLSL}
${STREAKED_GLSL}
varying vec2 vUv;
varying vec3 vRay;
uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform sampler2D uLit; // contact, beams, distance (half size)
uniform vec4 uLitTexel; // xy: a texel of it, zw: its size
uniform vec2 uLitOn; // x: contact, y: beams
uniform sampler2D uWet; // reflections (half size)
uniform float uWetOn;
uniform sampler2D uClouds;
uniform vec4 uCloudsOver; // x: 1 = lay them over the scene; yz: a texel of them; w: their underside's radius
uniform vec4 uHaze; // x: haze per metre at the ground, y: its scale height (m), z: fog per metre, w: its scale height
uniform vec3 uHazeSun; // x: the glow toward the sun, y: how dark haze in the shade is, z: city light in the haze
uniform float uExposure;

// Contact and beams at this pixel from the four nearest answers, those at its own depth first.
vec2 litAt(float z) {
  vec2 p = vUv * uLitTexel.zw - 0.5;
  vec2 base = floor(p), f = p - base;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1), float(i >> 1));
    vec4 s = textureLod(uLit, (base + o + 0.5) * uLitTexel.xy, 0.0);
    vec2 w2 = mix(1.0 - f, f, o);
    float w = (w2.x * w2.y + 0.02) / (0.0004 + abs(unpackDistance(s.ba) - z) / (0.02 * z + 0.0004));
    sum += vec3(s.rg, 1.0) * w;
  }
  return sum.rg / sum.z;
}

// How much haze (x) and fog (y) lie along a ray of length far (world units) from q.
vec2 airAlong(vec3 q, vec3 dir, float far) {
  float a = length(q), b = length(q + dir * far);
  bool rising = b > a;
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 5; i++) {
    // Samples crowd toward the lower end, where the air is thick.
    float u = (float(i) + 0.5) * 0.2;
    float t = rising ? u * u : 1.0 - (1.0 - u) * (1.0 - u);
    float dt = 0.4 * (rising ? u : 1.0 - u);
    float h = max((length(q + dir * (far * t)) - uAirGround) / uMetre, 0.0);
    sum += vec2(exp(-h / uHaze.y), exp(-h / uHaze.w)) * dt;
  }
  return sum * far / uMetre * uHaze.xz;
}

// The planet's shell of air from outside: a thin blue rim, red where the day ends.
void rimOfAir(vec3 q, vec3 dir, float far, float on, inout vec3 col) {
  float top = uAirGround + 0.42;
  float r2 = dot(q, q), b = dot(q, dir);
  float hit = b * b - r2 + top * top;
  if (hit <= 0.0) return;
  hit = sqrt(hit);
  float t0 = max(-b - hit, 0.0), t1 = min(-b + hit, far);
  if (t1 <= t0) return;
  const int N = 10;
  float dt = (t1 - t0) / float(N);
  float j = ditherNoise(gl_FragCoord.xy);
  // Per world unit at the ground, and how fast it thins.
  const vec3 beta = vec3(0.42, 1.05, 2.5);
  const float thin = 1.0 / 0.062;
  float mu = dot(dir, uSunDir);
  float phase = 0.62 * (1.0 + mu * mu);
  vec3 sum = vec3(0.0);
  float depth = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 p = q + dir * (t0 + (float(i) + j) * dt);
    float r = length(p);
    // Most of it hugs the ground; a breath of it reaches out over the clouds.
    float h = max(r - uAirGround, 0.0);
    float rho = (exp(-h * thin) + 0.13 * exp(-h * 6.0) * max(1.0 - h * 2.4, 0.0)) * dt;
    float s = airSunSine(dot(p, uSunDir) / r, airHorizon(r));
    depth += rho * 0.5;
    // Blue by day; where the day ends a painter goes over rose to orange, and not over green.
    vec3 hue = mix(vec3(3.0, 0.7, 0.4), vec3(1.0), smoothstep(0.02, 0.4, s));
    sum += rho * exp(-beta * depth) * airTransmittance(s) * hue;
    // The night's air glows a little by itself: the dark side has an edge against the stars.
    sum += rho * (1.0 - smoothstep(-0.12, 0.0, s)) * vec3(0.045, 0.036, 0.022);
    depth += rho * 0.5;
  }
  col = mix(col, col * exp(-beta * depth) + sum * beta * uSunColor * phase * 0.62, on);
}

// A city by night from above: its light hangs in the air over it, wider than the streets it comes from.
vec3 cityHalo(vec3 q, vec3 dir, float far) {
  vec3 m = q + dir * min(max(-dot(q, dir), 0.0), far);
  float rm = length(m);
  if (rm > uAirGround * 1.2) return vec3(0.0);
  vec3 u = m / rm;
  float on = lampsOn(u);
  if (on <= 0.0) return vec3(0.0);
  vec2 c = cityUv(u);
  vec3 g = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = (float(i) + ditherNoise(gl_FragCoord.xy)) * 0.7854;
    vec3 s = textureLod(uCityMap, c + vec2(cos(a), sin(a)) * ((i & 1) == 0 ? 0.022 : 0.06), 0.0).rgb;
    g += s * s;
  }
  return g * vec3(1.0, 0.82, 0.58) * (on * 0.02 * exp(-(rm - uAirGround) / uMetre * 0.02));
}

// The clouds in front of this pixel, from their small picture. Where all of it round here looked equally
// far through them, that is the box that evens out their noise. Round the car, a line or a tower's top,
// only what looked about as far as this pixel does counts: no cloud from behind it lies on it, and none is
// missing beside it.
float cloudReach(vec2 at, float len, float cap) {
  return min(viewDepth(textureLod(uDepth, at, 0.0).r) * len, cap);
}
vec4 cloudsBefore(vec3 q, float r, vec3 dir, float len, float far) {
  vec2 texel = uCloudsOver.yz;
  vec4 cloud = evenly(uClouds, vUv, texel);
  // What lies under them is seen through all of them, however far under: looking down, they end here.
  float b = dot(q, dir), under = b * b - r * r + uCloudsOver.w * uCloudsOver.w;
  float cap = r > uCloudsOver.w && b < 0.0 && under > 0.0 ? -b - sqrt(under) : 3.0;
  float here = min(far, cap), much = 1.0 / (8.0 * uMetre + 0.04 * here);
  vec4 o = texel.xyxy * vec4(-1.5, -1.5, 1.5, 1.5);
  vec4 corners = vec4(cloudReach(vUv + o.xy, len, cap), cloudReach(vUv + o.zy, len, cap), cloudReach(vUv + o.xw, len, cap), cloudReach(vUv + o.zw, len, cap));
  vec4 off = abs(corners - here) * much;
  if (max(max(off.x, off.y), max(off.z, off.w)) < 1.0) return cloud;
  vec2 p = vUv / texel - 2.0, first = floor(p), f = p - first;
  // If nobody looked as far: there is nothing in front of what is near.
  vec4 sum = (here < 40.0 * uMetre ? vec4(0.0, 0.0, 0.0, 1.0) : cloud) * 0.05;
  float total = 0.05;
  for (int j = 0; j < 5; j++) {
    for (int i = 0; i < 5; i++) {
      vec2 at = (first + vec2(float(i), float(j)) + 0.5) * texel;
      float d = (cloudReach(at, len, cap) - here) * much;
      float w = (i == 0 ? 1.0 - f.x : i == 4 ? f.x : 1.0) * (j == 0 ? 1.0 - f.y : j == 4 ? f.y : 1.0) / (1.0 + d * d * d * d);
      sum += textureLod(uClouds, at, 0.0) * w;
      total += w;
    }
  }
  return sum / total;
}

void main() {
  // (Everything in it was asked already, but the GPU has mixed the samples of a pixel since.)
  vec4 scene = sane(textureLod(uScene, vUv, 0.0));
  float d = textureLod(uDepth, vUv, 0.0).r;
  bool sky = d >= 1.0;
  float z = viewDepth(d);
  float len = length(vRay);
  vec3 dir = vRay / len;
  float far = z * len;
  vec3 col = scene.rgb;

  vec2 lit = vec2(1.0);
  if (uLitOn.x + uLitOn.y > 0.0) lit = litAt(sky ? 2.0 : z);
  if (!sky) {
    // Light in a corner comes off its own warm walls: it is never grey (Jimenez's fit, for a sandy wall).
    float a = mix(1.0, lit.x, uLitOn.x);
    vec3 shade = max(vec3(a), ((a * vec3(0.688, 0.443, 0.321) + vec3(-1.756, -1.181, -0.893)) * a + vec3(2.068, 1.737, 1.572)) * a);
    // (Half of it: a toy city wants its corners.)
    col *= mix(vec3(1.0), 0.5 * (shade + a), clamp(scene.a, 0.0, 1.0));
  }
  if (uWetOn > 0.5 && !sky) {
    // Only what is wet itself looks round for the rest of its reflection, and takes none from its neighbours' edges.
    float own = textureLod(uWet, vUv, 0.0).a;
    if (own > 0.002) {
      vec4 wet = streaked(uWet, vUv, uLitTexel.xy);
      wet *= own / max(wet.a, 1e-3);
      col = col * (1.0 - wet.a) + wet.rgb;
    }
  }

  vec3 q = uEye - uPlanetCenter;
  float r = length(q);
  vec3 up = q / r;
  if (uAirOver.x > 0.001) {
    float horizon = airHorizon(r);
    float mu = dot(up, uSunDir);
    float s = airSunSine(mu, horizon);
    float e = skyHeight(dir, up, horizon);
    vec2 thick = airAlong(q, dir, sky ? 900.0 * uMetre : far) * uAirOver.x;
    float beam = mix(1.0, lit.y, uLitOn.y);
    // The glow of the city hangs in the air over it.
    vec3 lamps = vec3(0.0);
    if (uCityOn.x > 0.0) {
      vec3 m = q + dir * min(far * 0.55, 150.0 * uMetre);
      float rm = length(m);
      vec3 g = texture(uCityMap, cityUv(m / rm)).rgb;
      lamps = g * g * lampsOn(m / rm) * uHazeSun.z * exp(-max(rm - uAirGround, 0.0) / uMetre * 0.03);
    }
    vec3 toward = sunHaze(dir, max(e, 0.02), s) * uHazeSun.x;
    if (!sky) {
      // In the shade the haze has the whole sky's blue; in the sun, and far off, the horizon's colour.
      vec3 air = skyAt(dir, up, clamp(e, 0.015, 0.24), mu, s);
      vec3 shade = skyShade(up, up, mu, s) * 0.5;
      air = mix(shade, air, mix(uHazeSun.y * smoothstep(60.0, 420.0, far / uMetre), 1.0, beam)) + toward * beam + lamps;
      vec3 keep = exp(-thick.x * vec3(0.86, 1.0, 1.2));
      col = col * keep + air * (1.0 - keep);
    } else if (beam < 1.0) {
      // The sky has the air's light in it already: where the near air lies in a tower's shadow, take it out.
      vec3 near = 1.0 - exp(-airAlong(q, dir, 230.0 * uMetre).x * vec3(0.86, 1.0, 1.2));
      vec3 air = skyAt(dir, up, clamp(e, 0.015, 0.24), mu, s) * (1.0 - uHazeSun.y) + toward;
      col = max(col - air * near * (1.0 - beam) * uAirOver.x, col * 0.35);
    }
    if (uHaze.z > 0.0) {
      // Fog drifts in banks; what light it has is the whole sky's, and the sun's where it gets in.
      vec3 at = (q + dir * min(far, 70.0 * uMetre)) * 2.6 + uCloudDrift * 6.0;
      float bank = 0.55 + 0.9 * textureLod(uNoise, at, 0.0).a;
      vec3 grey = skyShade(up, up, mu, s);
      vec3 sunlit = uSunColor * airTransmittance(s) * ((0.12 + 0.5 * max(mu, 0.0)) * (1.0 - 0.94 * uOvercast));
      vec3 fog = grey * 0.85 + (toward * 1.2 + sunlit) * (0.25 + 0.75 * beam) + lamps * 1.6;
      if (uKeyMoon > 0.5) fog += uMoonlight * 0.25;
      float keep = exp(-thick.y * bank);
      col = col * keep + fog * (1.0 - keep);
    }
  }
  if (uAirOver.x < 0.999) {
    rimOfAir(q, dir, sky ? 100.0 : far, 1.0 - (sky ? airLeft(q, r, dir) : uAirOver.x), col);
    if (uCityOn.x > 0.0) col += cityHalo(q, dir, sky ? 100.0 : far) * (1.0 - uAirOver.x);
  }

  if (uCloudsOver.x > 0.5) {
    vec4 cloud = cloudsBefore(q, r, dir, len, sky ? 3.0 : far);
    col = col * cloud.a + cloud.rgb;
  }
  gl_FragColor = sane(vec4(col * uExposure, 1.0));
}
`;

export interface CompositeUniforms {
  uScene: THREE.IUniform<THREE.Texture | null>;
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uLit: THREE.IUniform<THREE.Texture | null>;
  uLitTexel: THREE.IUniform<THREE.Vector4>;
  uLitOn: THREE.IUniform<THREE.Vector2>;
  uWet: THREE.IUniform<THREE.Texture | null>;
  uWetOn: THREE.IUniform<number>;
  uClouds: THREE.IUniform<THREE.Texture | null>;
  uCloudsOver: THREE.IUniform<THREE.Vector4>;
  uAirOver: THREE.IUniform<THREE.Vector2>;
  uHaze: THREE.IUniform<THREE.Vector4>;
  uHazeSun: THREE.IUniform<THREE.Vector3>;
  uExposure: THREE.IUniform<number>;
}

export function compositeMaterial(light: LightUniforms, rays: RayUniforms, airOver: THREE.IUniform<THREE.Vector2>, defines: Record<string, number>): { material: THREE.ShaderMaterial; uniforms: CompositeUniforms } {
  const uniforms: CompositeUniforms = {
    uScene: { value: null },
    uDepth: { value: null },
    uLit: { value: null },
    uLitTexel: { value: new THREE.Vector4(1, 1, 1, 1) },
    uLitOn: { value: new THREE.Vector2() },
    uWet: { value: null },
    uWetOn: { value: 0 },
    uClouds: { value: null },
    uCloudsOver: { value: new THREE.Vector4(0, 1, 1, 0) },
    uAirOver: airOver,
    uHaze: { value: new THREE.Vector4(0.00115, 75, 0, 30) },
    uHazeSun: { value: new THREE.Vector3(2.2, 0.62, 0.35) },
    uExposure: { value: 1 },
  };
  return { material: passMaterial('Composite', FRAG, { ...light, ...rays, ...uniforms }, defines), uniforms };
}
