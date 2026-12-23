import * as THREE from 'three';
import { COMMON_GLSL } from '../shaders/common';
import { NOISE_GLSL } from '../shaders/noise';
import type { QualityDefines } from '../quality';

const VERT = /* glsl */ `
attribute vec4 aData;
uniform float uOceanRadius;
varying vec3 vWorldPos;
varying vec3 vLocalDir;
varying vec4 vData;

void main() {
  vec3 dir = normalize(position);
  vec4 wp = modelMatrix * vec4(dir * uOceanRadius, 1.0);
  vWorldPos = wp.xyz;
  vLocalDir = dir;
  vData = aData;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/** SWING: points of the wake behind whatever skims the water (see PlanetWorld.setWake). */
export const WAKE_POINTS = 10;

// SWING: rewritten for the game: slopes from a tiling noise volume instead of a dozen simplex calls,
// the real sky in its reflections, a glitter that widens with distance, foam that breaks up, a wake,
// rain. Lava, sea ice, the flat-shaded and the glowing sea of other planets are gone.
const FRAG = /* glsl */ `
${NOISE_GLSL}
${COMMON_GLSL}

uniform vec3 uShallow;
uniform vec3 uDeep;
uniform float uClarity;
uniform float uFoam;
uniform float uWaves;
uniform float uDepthMetres;
uniform highp sampler3D uFlow;
uniform vec4 uWake[${WAKE_POINTS}];
uniform float uWakeOn;

varying vec3 vWorldPos;
varying vec3 vLocalDir;
varying vec4 vData;

void main() {
  float depth = uSeaLevel - vData.x;
  // SWING: under dry land there is no sea. Whoever leaves here has land a dozen metres over it; at the waterline
  // that waits until the end, since how coarse the waves are drawn goes by the pixels next door.
  if (depth < -0.3) discard;
  float deep = max(depth, 0.0) * uDepthMetres;

  vec3 q = vWorldPos - uPlanetCenter;
  float r = length(q);
  vec3 up = q / r;
  vec3 toEye = cameraPosition - vWorldPos;
  float dist = length(toEye) / uMetre;
  vec3 V = normalize(toEye);
  vec3 m = q / uMetre;
  float t = uTime;
  float wind = uWaves * (0.6 + length(uWindVel) / uMetre * 0.09);

  // Slopes: four sizes of wave, each its own way across the water; the noise's mipmaps calm the far
  // sea, and what they take away widens the glitter instead.
  vec3 g = (texture(uFlow, m * 0.0061 + t * vec3(0.0052, 0.0021, -0.0034)).xyz - 0.5) * 0.85;
  g += (texture(uFlow, m.yzx * 0.0173 + t * vec3(-0.0081, 0.0094, 0.0043)).xyz - 0.5) * 0.8;
  vec3 fine = texture(uFlow, m.zxy * 0.051 + t * vec3(0.017, -0.021, 0.013)).xyz - 0.5;
  vec3 finest = texture(uFlow, m * 0.163 + t * vec3(-0.034, 0.029, 0.041)).xyz - 0.5;
  float close = 1.0 - smoothstep(40.0, 260.0, dist);
  g += fine * 0.75 + finest * 0.55 * close;
  // Waves lie down in the shallows.
  float swell = wind * mix(0.35, 1.0, smoothstep(0.0, 2.5, deep));
  float crest = fine.x + g.y * 0.6;

  // The wake: a foaming V that spreads and fades behind whoever skims the water.
  float wakeFoam = 0.0;
  if (uWakeOn > 0.001) {
    for (int i = 0; i + 1 < ${WAKE_POINTS}; i++) {
      vec4 a = uWake[i], b = uWake[i + 1];
      if (b.w <= 0.0) break;
      vec3 ab = b.xyz - a.xyz, ap = vWorldPos - a.xyz;
      float k = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-12), 0.0, 1.0);
      float strength = mix(a.w, b.w, k);
      float age = (float(i) + k) / float(${WAKE_POINTS} - 1);
      float d = length(ap - ab * k) / uMetre;
      float width = 0.5 + 5.5 * sqrt(age);
      float off = (d - width) / (0.35 + 0.9 * age), in_ = d / (0.6 + 1.2 * age);
      float arm = exp(-off * off) + 0.8 * exp(-in_ * in_) * (1.0 - age);
      wakeFoam = max(wakeFoam, arm * strength * (1.0 - age));
    }
    wakeFoam *= uWakeOn;
    g += finest * wakeFoam * 3.0;
  }
  // Rain pocks the surface.
  if (uWeather.x > 0.01) {
    vec3 drop = texture(uFlow, m * 0.61 + vec3(0.0, t * 0.55, 0.0)).xyz - 0.5;
    g += drop * uWeather.x * 0.9 * close;
  }
  vec3 N = normalize(up + (g - up * dot(g, up)) * swell * 0.42);

  float shadow = sunShadowMap(vWorldPos, up);
  Light light = lightAt(vWorldPos, up, shadow);
  float horizon = airHorizon(r);
  float mu = dot(up, uSunDir);
  float s = airSunSine(mu, horizon);

  // The body of the water: turquoise over sand, blue over depth, lit from inside where a crest
  // stands between the eye and the sun.
  // (The planet's own paint is a toy's, for a picture from space: from the beach the sea is darker.)
  // (By night it is dark from anywhere.)
  float toy = smoothstep(350.0, 1700.0, dist) * smoothstep(-0.14, 0.05, s);
  float body = 1.0 - exp(-deep * 0.19);
  vec3 deepest = mix(mix(vec3(dot(uDeep, vec3(0.3, 0.55, 0.15))), uDeep, 0.7) * vec3(0.4, 0.62, 0.46), uDeep, toy);
  vec3 water = mix(uShallow * mix(0.72, 1.0, toy), deepest, body);
  float face = max(dot(normalize(mix(N, up, 0.35 * toy)), uKeyDir), 0.0);
  float through = pow(max(dot(-V, uKeyDir), 0.0), 3.0) * smoothstep(0.02, 0.4, crest) * 0.7;
  vec3 col = water * (light.key * (0.1 + 0.9 * face) * 0.8 + light.other * max(dot(up, light.toOther), 0.0) + light.fill * (0.75 + 0.5 * dot(N - up, toEye) * uMetre));
  col += uShallow * light.key * through * (1.0 - 0.6 * body);

  // What the surface mirrors: the sky as it is in that direction, and the light on the clouds.
  float nv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  // Far waves are tilted toward the eye on average: they mirror higher sky and less of it.
  fresnel *= mix(1.0, 0.55, smoothstep(60.0, 500.0, dist) * min(uWaves * 2.0, 1.0));
  vec3 R = reflect(-V, N);
  R = normalize(R + up * max(0.04 - dot(R, up), 0.0));
  vec3 mirror = skyAt(R, up, skyHeight(R, up, horizon), mu, s);
  mirror += (light.fill * 0.5 + light.key * 0.2) * smoothstep(0.0, 1.2, cloudField(normalize(q + R * 0.45))) * 0.3;
  col = mix(col, mirror, fresnel);

  // Sun and Moon on the water (GGX): a point of fire on every near slope, a road of light far off.
  vec3 H = normalize(uKeyDir + V);
  float nh = max(dot(N, H), 0.0);
  float rough = mix(0.2, 0.34, smoothstep(10.0, 420.0, dist)) + 0.1 * uWeather.x;
  float a2 = rough * rough * rough * rough;
  float dd = nh * nh * (a2 - 1.0) + 1.0;
  float spark = a2 / (PI * dd * dd) * (0.02 + 0.98 * pow(1.0 - clamp(dot(H, V), 0.0, 1.0), 5.0)) / (4.0 * max(nv, 0.25));
  col += light.key * min(spark * max(dot(N, uKeyDir), 0.0), 6.0);
  // And the glitter: here and there a ripple too small to draw stands just right for a moment. Its
  // points keep their size on the screen: they come from ever larger noise with distance, patch by patch
  // (pixel by pixel, two sizes would make a chequerboard of every point).
  float tilt = dot(H, up);
  float likely = exp(-(1.0 / max(tilt * tilt, 0.05) - 1.0) / (0.05 + 0.07 * wind)) * (1.0 - smoothstep(450.0, 1000.0, dist));
  if (likely > 0.002) {
    float size = exp2(floor(log2(max(dist, 9.0) / 9.0) + fine.x + 0.5));
    vec3 at = m / size;
    float a = textureLod(uFlow, at * 1.9 + t * vec3(0.33, -0.26, 0.29), 0.0).x;
    float b = textureLod(uFlow, at.yzx * 2.3 - t * vec3(0.27, 0.31, -0.24), 0.0).y;
    col += light.key * smoothstep(0.76, 0.92, a * b) * likely * 9.0 * smoothstep(0.0, 0.1, dot(up, uKeyDir));
  }

  // Foam: lace that rides in on the shallows, whitecaps in a wind, the wake.
  float lace = texture(uFlow, m * 0.21 + vec3(t * 0.02, -t * 0.013, 0.0)).w * 0.6 + texture(uFlow, m.zxy * 0.47 - t * 0.017).w * 0.4;
  float edge = 1.0 - smoothstep(0.0, 1.15, deep);
  float roll = 0.5 + 0.5 * sin(deep * 5.2 - t * 0.95 + g.x * 4.5);
  float foam = edge * (0.42 * roll * roll + 0.62 * smoothstep(0.55, 1.0, edge)) * uFoam;
  foam += smoothstep(0.42, 0.75, crest) * smoothstep(0.7, 1.6, wind) * 0.6 * smoothstep(1.0, 4.0, deep);
  foam = max(foam, wakeFoam);
  // The more foam, the lower the lace is cut; none at all leaves none.
  float cut = 1.0 - 0.86 * min(foam, 1.0);
  foam = smoothstep(cut, cut + 0.24, lace) * min(foam * 5.0, 1.0);
  vec3 white = vec3(0.92, 0.95, 0.96) * (directOn(light, normalize(up + N)) + light.fill);
  col = mix(col, white, foam);

  // Shallow water shows the sand; from the side it is all mirror.
  float alpha = max(1.0 - exp(-deep * mix(1.5, 0.42, uClarity)), fresnel);
  alpha = max(alpha, foam);

  if (depth < -0.004) discard;
  gl_FragColor = sane(vec4(col, clamp(alpha, 0.0, 1.0)));
}
`;

export function createOceanMaterial(
  shared: Record<string, THREE.IUniform>,
  quality: QualityDefines,
): THREE.ShaderMaterial {
  const defines: Record<string, string | number | boolean> = { ...quality };
  return new THREE.ShaderMaterial({
    name: 'OceanMaterial',
    uniforms: {
      ...shared,
      uOceanRadius: { value: 1 },
      uShallow: { value: new THREE.Color() },
      uDeep: { value: new THREE.Color() },
      uClarity: { value: 0.6 },
      uFoam: { value: 0.6 },
      uWaves: { value: 0.5 },
      // SWING: metres in a unit of terrain height, the tiling noise, the wake.
      uDepthMetres: { value: 41 },
      uFlow: { value: null },
      uWake: { value: Array.from({ length: WAKE_POINTS }, () => new THREE.Vector4()) },
      uWakeOn: { value: 0 },
    },
    defines,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: true,
  });
}
