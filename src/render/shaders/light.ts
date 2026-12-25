/**
 * The light every surface in the game is lit by: the GLSL shared by the lit material
 * (`../litMaterial.ts`), the planet's terrain, props and sea, and anyone who needs to know where the
 * sun is or what the sky looks like from here. Included after NOISE_GLSL.
 *
 * A surface's light has two parts, and keeping them apart is what makes the picture:
 * - the **key** light, which casts the shadows: the sun, coloured by the air it came through, or the
 *   Moon once the night is deep enough (`uKeyMoon`);
 * - the **fill**: the sky by the surface's normal and the ground's bounce from below (`skyShade`),
 *   closed in by the buildings round about, and at night the glow of the street lamps.
 *
 * For other materials (positions and directions in world space):
 * - `skyRadiance(dir, up, horizon)`: the sky's colour in a direction (reflections);
 * - `sunLightAt(p, n)`: the sun's colour at a point, shadows included, before the cosine;
 * - `sunShadowMap(p, n)`: how much of the key light reaches a surface, 0…1;
 * - `groundUp(p)`: straight up at a point, on the planet or on the other world the story is visiting
 *   (use it rather than the way from `uPlanetCenter`, which is wrong on the Moon);
 * - `cityGlow(texture(uCityMap, cityUv(up)), n, up, metres)`: the lamps' light round about, by night;
 * - `roofGlow(n, up, metres)`: that of the lamps on the roofs, for what is up there;
 * - `sane(colour)`: the last thing done to whatever goes into the scene (`sane.ts` says why).
 *
 * Light is relative to the sun's own on a white wall facing it (about 2, `uSunColor`). What glows, before
 * exposure: ordinary lit windows 1–2, neon and screens 3–6, headlights 4–8.
 */
import * as THREE from 'three';
import { CHART_K, CITY_CENTRE, CITY_EAST, CITY_SOUTH, GROUND_RADIUS, type Vec3Like } from '../../world/chart';
import { AIR_GLSL } from '../air';
import { shadowUniforms, type ShadowUniforms } from '../shadows';
import { SANE_GLSL } from './sane';

/** Half the side of the city light map, chart metres: it covers the city and its shore. */
export const CITY_MAP_HALF = 640;
/** Heights in the map's alpha channel: 1 is this many metres. */
export const CITY_MAP_HEIGHT = 128;
/** The same in the map of the roofs' own light (`uRoofMap`). */
export const ROOF_MAP_HEIGHT = 200;

/** Everything LIGHT_GLSL reads. One set for the whole world: programs are compiled against its objects. */
export type LightUniforms = ShadowUniforms & {
  uTime: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uPlanetCenter: THREE.IUniform<THREE.Vector3>;
  uPlanetRadius: THREE.IUniform<number>;
  uMetre: THREE.IUniform<number>;
  uAirSky: THREE.IUniform<THREE.Data3DTexture | null>;
  uAirShade: THREE.IUniform<THREE.Data3DTexture | null>;
  uAirGround: THREE.IUniform<number>;
  uNightUp: THREE.IUniform<THREE.Color>;
  uNightLow: THREE.IUniform<THREE.Color>;
  uOvercast: THREE.IUniform<number>;
  uMoonlight: THREE.IUniform<THREE.Color>;
  uWeather: THREE.IUniform<THREE.Vector4>;
  uWindVel: THREE.IUniform<THREE.Vector3>;
  uNoise: THREE.IUniform<THREE.Data3DTexture | null>;
  /** The same, one level at a time: for the march through the clouds alone, which declares it (sky/clouds.ts). */
  uHeaps: THREE.IUniform<THREE.Data3DTexture | null>;
  uCloudShade: THREE.IUniform<THREE.Vector3>;
  uCloudDrift: THREE.IUniform<THREE.Vector3>;
  uCloudGap: THREE.IUniform<THREE.Vector4>;
  uMoonGap: THREE.IUniform<THREE.Vector4>;
  uCityMap: THREE.IUniform<THREE.Texture | null>;
  uRoofMap: THREE.IUniform<THREE.Texture | null>;
  uCityOn: THREE.IUniform<THREE.Vector3>;
  uHeroLamp: THREE.IUniform<number>;
  uAway: THREE.IUniform<THREE.Vector4>;
};

export function lightUniforms(): LightUniforms {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    uSunColor: { value: new THREE.Color(1.92, 1.82, 1.72) },
    uPlanetCenter: { value: new THREE.Vector3() },
    uPlanetRadius: { value: 1 },
    uMetre: { value: 1 / 689 },
    uAirSky: { value: null },
    uAirShade: { value: null },
    uAirGround: { value: 1.016 },
    uNightUp: { value: new THREE.Color(0.006, 0.0095, 0.021) },
    uNightLow: { value: new THREE.Color(0.012, 0.0165, 0.031) },
    uOvercast: { value: 0 },
    uMoonlight: { value: new THREE.Color(0.075, 0.105, 0.18) },
    uWeather: { value: new THREE.Vector4() },
    uWindVel: { value: new THREE.Vector3() },
    uNoise: { value: null },
    uHeaps: { value: null },
    uCloudShade: { value: new THREE.Vector3(1.4, 0, 0.5) },
    uCloudDrift: { value: new THREE.Vector3() },
    uCloudGap: { value: new THREE.Vector4(0, 1, 0, 0) },
    uMoonGap: { value: new THREE.Vector4(0, 1, 0, 0) },
    uCityMap: { value: null },
    uRoofMap: { value: null },
    uCityOn: { value: new THREE.Vector3(0, 0, 1) },
    uHeroLamp: { value: 0 },
    uAway: { value: new THREE.Vector4(0, 0, 0, 0) },
    ...shadowUniforms(),
  };
}

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : x.toPrecision(9));
const v3 = (v: Readonly<Vec3Like>): string => `vec3(${f(v.x)}, ${f(v.y)}, ${f(v.z)})`;

export const LIGHT_GLSL = /* glsl */ `
#define PI 3.14159265359
${SANE_GLSL}

uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uPlanetCenter;
uniform float uPlanetRadius;
// World units in a metre.
uniform float uMetre;
${AIR_GLSL}

// The light that casts the shadows: the direction toward it, and whether it is the Moon.
uniform vec3 uKeyDir;
uniform float uKeyMoon;
uniform vec3 uMoonlight;

// Weather, 0…1 each: rain, snow lying, wet ground, fog. And the wind (world units a second).
uniform vec4 uWeather;
uniform vec3 uWindVel;

// The clouds' shape (sky/noise.ts), for the shadows they trail across the city: the height of the
// layer (world units from the centre), how dark (0 = none), and how much of the sky they cover.
uniform highp sampler3D uNoise;
uniform vec3 uCloudShade;
uniform vec3 uCloudDrift;
// The clouds keep out of the light's way to the city: the gap's direction, and its size (radians).
uniform vec4 uCloudGap;
uniform vec4 uMoonGap;

// Chart-space map of the city: rgb the lamps' glow on the ground (square-rooted), a the height of
// the roofs round about. On: x the lamps' brightness, y the map itself, z how much of the lamps' light
// lies on the streets (all of it hangs in the air, under the clouds and in the wet).
uniform sampler2D uCityMap;
uniform sampler2D uRoofMap;
uniform vec3 uCityOn;
// By night the hero has a little light of its own, so that one sees what colour it is in the darkest
// street (0: by day). It is for the hero's material alone: a lantern would put a halo round it.
uniform float uHeroLamp;

// Another small world, while the story is visiting one (WorldRuntime.visit): its middle, and how far
// round it things are on it rather than on the planet (squared; 0: nobody is away).
uniform vec4 uAway;
bool isAway(vec3 p) {
  vec3 d = p - uAway.xyz;
  return dot(d, d) < uAway.w;
}
// Straight up at a point: away from the middle of whichever world it is on.
vec3 groundUp(vec3 p) {
  return normalize(p - (isAway(p) ? uAway.xyz : uPlanetCenter));
}

float ditherNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

// Where a direction from the planet's centre lies on the city map.
vec2 cityUv(vec3 up) {
  float k = ${f((2 * GROUND_RADIUS * CHART_K) / (2 * CITY_MAP_HALF))} / max(1.0 + dot(up, ${v3(CITY_CENTRE)}), 0.05);
  return vec2(dot(up, ${v3(CITY_EAST)}), dot(up, ${v3(CITY_SOUTH)})) * k + 0.5;
}

// ---- Out there, without air ---------------------------------------------------------------------
// The sun is white, and what it leaves out would be black, but for the stars, for home hanging in the
// sky, and for what the sunlit ground sends back up.

// The light in the shade, by the surface's normal; day: the sun's height there (a sine).
vec3 shadeOut(vec3 n, vec3 up, float day) {
  float ny = dot(n, up);
  vec3 stars = mix(vec3(0.036, 0.04, 0.072), vec3(0.062, 0.074, 0.13), 0.5 + 0.5 * ny);
  // A little more from the sun's side, day or night: round things look round in the dark, too.
  stars *= 0.78 + 0.34 * dot(n, uSunDir);
  return stars + uSunColor * vec3(0.115, 0.11, 0.102) * ((0.95 - 0.9 * ny) * smoothstep(-0.12, 0.7, day));
}
// What a polished thing mirrors: the dark, the milky band as a haze, and home.
vec3 skyOut(vec3 dir, vec3 up) {
  float band = dot(dir, vec3(0.4273, 0.6308, -0.6477));
  vec3 col = vec3(0.012, 0.015, 0.03) + vec3(0.05, 0.05, 0.075) * exp(-band * band * 18.0);
  float home = dot(dir, normalize(uPlanetCenter - uAway.xyz));
  return col + vec3(0.1, 0.17, 0.34) * smoothstep(0.955, 0.985, home) + vec3(0.02, 0.035, 0.07) * smoothstep(0.7, 1.0, home);
}

// The colour the air leaves of the sun at p.
vec3 sunTransmittance(vec3 p) {
  if (isAway(p)) return vec3(1.0);
  vec3 q = p - uPlanetCenter;
  float r = length(q);
  return airTransmittance(airSunSine(dot(q, uSunDir) / r, airHorizon(r)));
}
// Light from the sky and the ground on a surface (see skyShade). The night's own light is in it.
vec3 skyLight(vec3 N, vec3 up, float sunDot) {
  if (uAway.w > 0.0) return shadeOut(N, up, sunDot);
  return skyShade(N, up, sunDot, airSunSine(sunDot, 0.0));
}
// The clear sky (no sun disc, no clouds) toward a unit direction. Nobody at home has anything polished
// enough to tell that the sky is black while the story is away.
vec3 skyRadiance(vec3 dir, vec3 up, float horizon) {
  if (uAway.w > 0.0) return skyOut(dir, up);
  float mu = dot(up, uSunDir);
  return skyAt(dir, up, skyHeight(dir, up, horizon), mu, airSunSine(mu, horizon));
}

// ---- Shadows --------------------------------------------------------------------------------
#if defined(SUN_SHADOWS) && SUN_SHADOWS > 0
// The whole planet, drawn a piece at a time as the sun moves: the newest finished map and the one
// before it, dissolved from one to the other (uShadowFade: 1 = the newest alone).
uniform highp sampler2DShadow uShadowMap;
uniform highp sampler2DShadow uShadowMapOld;
uniform mat4 uShadowMatrix;
uniform mat4 uShadowMatrixOld;
uniform float uShadowFade;
// Round the hero, drawn every frame: a small sharp square and a wide one, side by side in one map.
uniform highp sampler2DShadow uShadowMapNear;
uniform mat4 uShadowMatrixNear;
uniform mat4 uShadowMatrixMid;
uniform float uShadowNearOn;
// A texel of the planet's map in uv; then in world units of the planet's, the wide and the sharp one.
uniform vec4 uShadowTexel;
// A texel of the map round the hero in uv (it is twice as wide as high).
uniform vec2 uShadowNearTexel;
// Depth biases of the planet's, the wide and the sharp map.
uniform vec3 uShadowBias;
// Ten metres in the depth of the planet's map and of the one round the hero.
uniform vec2 uShadowSoft;
// 4: a 3×3 tent of four taps; 9: a 5×5 tent of nine; 16: that, and blockers far from the surface cast softer.
uniform int uShadowTaps;

// Tent filters built from bilinear comparisons (Castaño's): smooth edges, no banding, no noise.
float shadowTent3(highp sampler2DShadow map, vec3 c, vec2 texel) {
  vec2 uv = c.xy / texel;
  vec2 base = floor(uv + 0.5);
  vec2 st = uv + 0.5 - base;
  base -= 0.5;
  vec2 w0 = 3.0 - 2.0 * st, w1 = 1.0 + 2.0 * st;
  vec2 o0 = (2.0 - st) / w0 - 1.0, o1 = st / w1 + 1.0;
  float s = w0.x * w0.y * texture(map, vec3((base + o0) * texel, c.z));
  s += w1.x * w0.y * texture(map, vec3((base + vec2(o1.x, o0.y)) * texel, c.z));
  s += w0.x * w1.y * texture(map, vec3((base + vec2(o0.x, o1.y)) * texel, c.z));
  s += w1.x * w1.y * texture(map, vec3((base + o1) * texel, c.z));
  return s / 16.0;
}
float shadowTent5(highp sampler2DShadow map, vec3 c, vec2 texel) {
  vec2 uv = c.xy / texel;
  vec2 base = floor(uv + 0.5);
  vec2 st = uv + 0.5 - base;
  base -= 0.5;
  vec2 w0 = 4.0 - 3.0 * st, w1 = vec2(7.0), w2 = 1.0 + 3.0 * st;
  vec2 o0 = (3.0 - 2.0 * st) / w0 - 2.0, o1 = (3.0 + st) / w1, o2 = st / w2 + 2.0;
  float s = w0.x * w0.y * texture(map, vec3((base + o0) * texel, c.z));
  s += w1.x * w0.y * texture(map, vec3((base + vec2(o1.x, o0.y)) * texel, c.z));
  s += w2.x * w0.y * texture(map, vec3((base + vec2(o2.x, o0.y)) * texel, c.z));
  s += w0.x * w1.y * texture(map, vec3((base + vec2(o0.x, o1.y)) * texel, c.z));
  s += w1.x * w1.y * texture(map, vec3((base + o1) * texel, c.z));
  s += w2.x * w1.y * texture(map, vec3((base + vec2(o2.x, o1.y)) * texel, c.z));
  s += w0.x * w2.y * texture(map, vec3((base + vec2(o0.x, o2.y)) * texel, c.z));
  s += w1.x * w2.y * texture(map, vec3((base + vec2(o1.x, o2.y)) * texel, c.z));
  s += w2.x * w2.y * texture(map, vec3((base + o2) * texel, c.z));
  return s / 144.0;
}

// The planet-wide map at p; apart = 1 counts only what blocks the light from ten metres off or more.
float shadowFar(vec3 p, vec3 n, float slope, float apart) {
  vec3 q = p + n * (uShadowTexel.y * slope);
  bool old = uShadowFade < 1.0 && ditherNoise(gl_FragCoord.xy) >= uShadowFade;
  vec3 c = ((old ? uShadowMatrixOld : uShadowMatrix) * vec4(q, 1.0)).xyz * 0.5 + 0.5;
  if (c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z >= 1.0) return 1.0;
  c.z -= uShadowBias.x + uShadowSoft.x * apart;
  vec2 texel = vec2(uShadowTexel.x);
  // Its texels are the better part of a metre wide: four taps are soft enough.
  return old ? shadowTent3(uShadowMapOld, c, texel) : shadowTent3(uShadowMap, c, texel);
}

float sunShadowMap(vec3 p, vec3 n) {
  float ndl = dot(n, uKeyDir);
  // Surfaces turned (almost) away from the light get none of it anyway, and there the comparisons
  // are unreliable: they would sparkle as the light moves. Fade the maps out.
  float use = smoothstep(0.0, 0.12, ndl);
  if (use <= 0.0) return 1.0;
  float slope = 1.0 + 2.5 * (1.0 - ndl);
  float s = 1.0, standsBy = 1.0;
  bool near = false, soft = false;
  if (uShadowNearOn > 0.5) {
    vec3 q = (uShadowMatrixNear * vec4(p + n * (uShadowTexel.w * slope), 1.0)).xyz;
    // The squares dissolve into each other over their outer tenth, by dithering: one lookup a pixel.
    float edge = 1.0 - 0.1 * ditherNoise(gl_FragCoord.xy + 17.0);
    bool sharp = max(abs(q.x), abs(q.y)) < edge && abs(q.z) < 1.0;
    float bias = uShadowBias.z;
    if (!sharp) {
      q = (uShadowMatrixMid * vec4(p + n * (uShadowTexel.z * slope), 1.0)).xyz;
      bias = uShadowBias.y;
    }
    if (sharp || (max(abs(q.x), abs(q.y)) < edge && abs(q.z) < 1.0)) {
      near = true;
      vec2 texel = uShadowNearTexel;
      // Keep the tent inside its own half of the map.
      vec2 uv = clamp(q.xy * 0.5 + 0.5, texel.y * 3.0, 1.0 - texel.y * 3.0);
      vec3 c = vec3(uv.x * 0.5 + (sharp ? 0.0 : 0.5), uv.y, q.z * 0.5 + 0.5 - bias);
      // A tower's shadow is soft by the time it lands, a car's under its wheels is not. The coarse
      // planet-wide map gives the soft one (blockers over ten metres off); what the sharp map adds
      // beyond the same blockers is what stands close by. (Away from home there is no such map.)
      soft = uShadowTaps == 16 && uAway.w == 0.0;
      bool few = uShadowTaps == 4;
      float coarse = few || soft ? shadowTent3(uShadowMapNear, vec3(c.xy, c.z - (soft ? uShadowSoft.y : 0.0)), texel) : 0.0;
      s = few ? coarse : shadowTent5(uShadowMapNear, c, texel);
      if (soft) standsBy = clamp(1.0 - (coarse - s), 0.0, 1.0);
    }
  }
  // (Every map is asked for in one place, whatever for: this is part of every lit program in the game, and the
  // compiler behind a PC's browser writes out each call of a function anew.)
  if (soft || !near) s = shadowFar(p, n, slope, soft ? 1.0 : 0.0) * standsBy;
  return mix(1.0, s, use);
}
// Whether the key light reaches a point in the air: one lookup, for beams through the haze.
float sunReaches(vec3 p) {
  if (uShadowNearOn > 0.5) {
    vec3 q = (uShadowMatrixMid * vec4(p, 1.0)).xyz;
    if (max(abs(q.x), abs(q.y)) < 0.98 && abs(q.z) < 1.0) {
      return texture(uShadowMapNear, vec3(q.x * 0.25 + 0.75, q.y * 0.5 + 0.5, q.z * 0.5 + 0.5 - uShadowBias.y));
    }
  }
  vec3 c = (uShadowMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z >= 1.0) return 1.0;
  return texture(uShadowMap, vec3(c.xy, c.z - uShadowBias.x));
}
#else
float sunShadowMap(vec3 p, vec3 n) {
  return 1.0;
}
float sunReaches(vec3 p) {
  return 1.0;
}
#endif

// Where the clouds are, by direction from the planet's centre: below 0 none, at 1 as tall as they get.
// The first is for surfaces, whose neighbouring pixels tell the GPU how much of the noise falls into one.
// Whoever marches along a ray says so himself (level: of the noise's mipmaps): in a loop the pixels next
// door are somewhere else on theirs, and what the GPU makes of that is another level at every step and in
// every frame, and clouds that never stop flickering.
float cloudsMade(float n, vec3 d) {
  n -= 0.5 * (1.0 - smoothstep(0.35, 1.0, min(length(d - uCloudGap.xyz) / max(uCloudGap.w, 1e-3), length(d - uMoonGap.xyz) / max(uMoonGap.w, 1e-3))));
  // (A narrower ramp would cut the tallest off at the layer's top: tables, not heaps.)
  return (n - 1.02 + uCloudShade.z) / 0.38;
}
float cloudField(vec3 d) {
  return cloudsMade(texture(uNoise, d * 1.5 + uCloudDrift).r, d);
}
float cloudField(vec3 d, float level) {
  return cloudsMade(textureLod(uNoise, d * 1.5 + uCloudDrift, level).r, d);
}
// Broad, soft shadows of the clouds drifting over: how much light they leave.
float cloudShade(vec3 p, vec3 up) {
  if (uCloudShade.y <= 0.001) return 1.0;
  vec3 q = p - uPlanetCenter;
  // Where the ray to the light meets the layer (from below there is only one place).
  float b = dot(q, uKeyDir);
  float t = -b + sqrt(max(b * b - dot(q, q) + uCloudShade.x * uCloudShade.x, 0.0));
  float left = 1.0 - uCloudShade.y * smoothstep(0.0, 1.0, cloudField(normalize(q + uKeyDir * t)));
  // (Above them, nothing. Said last: whoever left before the noise is asked for would leave the pixel next door guessing.)
  return dot(q, q) > uCloudShade.x * uCloudShade.x ? 1.0 : left;
}

// ---- The city about the point -----------------------------------------------------------------

// The lamps come on street by street as the sun goes down there (as roads/furniture.ts lights them).
float lampsOn(vec3 up) {
  return uCityOn.x * clamp((0.05 - dot(up, uSunDir)) * 5.0, 0.0, 1.0);
}
// The lamps' light by night on a surface: map from the city map there, metres above the ground.
vec3 cityGlow(vec4 map, vec3 n, vec3 up, float metres) {
  float fall = exp(-max(metres, 0.0) * 0.085);
  return map.rgb * map.rgb * (lampsOn(up) * uCityOn.z * fall * (0.72 + 0.28 * dot(n, up)));
}
// The light of what shines on the roofs, on a surface up there: nothing under the floor it lies on, less the higher over it.
vec3 roofGlow(vec3 n, vec3 up, float metres) {
  vec4 map = textureLod(uRoofMap, cityUv(up), 0.0);
  float over = metres - map.a * ${f(ROOF_MAP_HEIGHT)};
  float fall = smoothstep(-1.8, -0.8, over) * exp(-max(over, 0.0) * 0.17);
  return map.rgb * map.rgb * (lampsOn(up) * fall * (0.72 + 0.28 * dot(n, up)));
}
// How much of the sky a point sees between the buildings: 1 on the roofs, a third in a narrow street.
float skyOpen(vec4 map, float metres) {
  float over = max(map.a * ${f(CITY_MAP_HEIGHT)} - metres, 0.0) * 0.042;
  return mix(1.0, inversesqrt(1.0 + over * over), uCityOn.y);
}

struct Light {
  vec3 key;     // the key light where the point is (shadows in, cosine out)
  vec3 toKey;   // the way it comes from
  vec3 other;   // the other one of sun and Moon, when it is up as well (no shadows): cosine out
  vec3 toOther; // the way that comes from
  vec3 fill;    // sky, bounce and lamps on this surface
  float open; // how much sky it sees
};

// The light at p on a surface with normal n; shadow from sunShadowMap(p, n).
Light lightAt(vec3 p, vec3 n, float shadow) {
  if (isAway(p)) {
    vec3 top = normalize(p - uAway.xyz);
    // (The other light is home's own, blue and faint.)
    return Light(uSunColor * shadow, uSunDir, vec3(0.05, 0.08, 0.14), normalize(uPlanetCenter - p), shadeOut(n, top, dot(top, uSunDir)), 1.0);
  }
  vec3 q = p - uPlanetCenter;
  float r = length(q);
  vec3 up = q / r;
  float metres = (r - uAirGround) / uMetre;
  float horizon = airHorizon(r);
  float mu = dot(up, uSunDir);
  float s = airSunSine(mu, horizon);
  Light l;
  vec3 sun = uSunColor * airTransmittance(s) * (1.0 - 0.94 * uOvercast);
  float cloud = cloudShade(p, up);
  l.toKey = uKeyDir;
  l.toOther = uSunDir;
  // The Moon lights what the sun has left.
  float left = (1.0 - smoothstep(-0.16, -0.02, s)) * (1.0 - 0.8 * uOvercast);
  if (uKeyMoon > 0.5) {
    l.key = uMoonlight * (left * smoothstep(-0.06, 0.12, dot(up, uKeyDir) + 0.3 * horizon) * shadow * cloud);
    l.other = sun;
  } else {
    l.key = sun * shadow * cloud;
    l.other = vec3(0.0);
    if (uAway.w > 0.0) {
      // Seen from the Moon: the night at home lies in its light, and the shadows hide behind what casts them.
      l.toOther = normalize(uAway.xyz - p);
      l.other = uMoonlight * left;
    }
  }
  vec4 map = uCityOn.y > 0.0 || uCityOn.x > 0.0 ? texture(uCityMap, cityUv(up)) : vec4(0.0);
  l.open = skyOpen(map, metres);
  // Deep in a street the sky is a strip, and what is missing comes back off the walls, warmer.
  vec3 shade = skyShade(n, up, mu, s);
  l.fill = shade * (0.34 + 0.66 * l.open) + sun * (1.0 - l.open) * (0.5 + 0.5 * max(mu, 0.0)) * vec3(0.12, 0.118, 0.11);
  // (By day nobody looks the lamps up.)
  if (lampsOn(up) > 0.0) {
    l.fill += cityGlow(map, n, up, metres);
    if (metres > 3.0) l.fill += roofGlow(n, up, metres);
  }
  return l;
}
// Diffuse light on the surface.
vec3 directOn(Light l, vec3 n) {
  return l.key * max(dot(n, l.toKey), 0.0) + l.other * max(dot(n, l.toOther), 0.0);
}
// The sun's colour at a point, shadows included, before the cosine (for highlights).
vec3 sunLightAt(vec3 p, vec3 n) {
  return uSunColor * sunTransmittance(p) * (1.0 - 0.94 * uOvercast) * (uKeyMoon > 0.5 ? 1.0 : sunShadowMap(p, n));
}

// ---- Weather on surfaces ----------------------------------------------------------------------

// Snow settles on what faces up, thicker in the open; rain darkens what it soaks and runs down walls.
// Changes the colour in place; returns how shiny the surface has become (0…1).
float weatherOn(inout vec3 albedo, vec3 p, vec3 n, vec3 up, float open) {
  float shine = 0.0;
  if ((uWeather.z > 0.001 || uWeather.y > 0.001) && !isAway(p)) {
    float level = dot(n, up);
    vec3 m = p / uMetre;
    float grain = textureLod(uNoise, m * 0.021, 0.0).g;
    if (uWeather.z > 0.001) {
      float soak = uWeather.z * (0.45 + 0.55 * smoothstep(0.1, 0.8, level)) * smoothstep(-0.6, -0.1, level);
      // Runs down the walls while it rains, and drips on for as long as they are wet.
      float pour = max(uWeather.x, 0.45 * smoothstep(0.4, 1.0, uWeather.z));
      if (pour > 0.01 && level < 0.5) {
        vec3 side = normalize(cross(up, n) + 1e-4);
        float along = dot(m, side);
        float run = textureLod(uNoise, vec3(along * 0.16, (length(p - uPlanetCenter) / uMetre) * 0.012 + uTime * 0.05, 0.37), 0.0).b;
        soak += pour * 0.4 * smoothstep(0.55, 0.8, run);
      }
      soak = clamp(soak, 0.0, 1.0);
      albedo *= mix(vec3(1.0), 0.42 + 0.35 * albedo, soak);
      shine = soak * smoothstep(0.7, 0.97, level);
    }
    if (uWeather.y > 0.001) {
      float lie = smoothstep(0.25, 0.75, level + (grain - 0.5) * 0.5) * smoothstep(0.0, 0.3, uWeather.y * 1.3 - grain * 0.3 - (1.0 - open) * 0.12);
      albedo = mix(albedo, vec3(0.86, 0.9, 0.96), lie * min(uWeather.y * 1.6, 1.0));
      shine *= 1.0 - lie;
    }
  }
  return shine;
}
`;
