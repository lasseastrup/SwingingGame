/**
 * The sky, drawn as the last opaque thing in the scene: a triangle over the whole screen at the far
 * plane, so it is shaded only where nothing stands in front of it, its edges against the towers are
 * antialiased with everything else, and the sea and the glass (drawn after it) blend over it.
 *
 * From back to front: stars and the milky band, the Moon, the air (`../air.ts`), the sun and its glow,
 * high cirrus, the clouds (`clouds.ts`, worked out at a lower resolution before the scene), a rainbow
 * when the sun finds the rain, and the aurora.
 */
import * as THREE from 'three';
import { AIR_LEFT_GLSL } from '../air';
import { LIGHT_GLSL, type LightUniforms } from '../shaders/light';
import { EVENLY_GLSL } from '../post/pass';
import type { RayUniforms } from '../post/rays';
import { MOON_GLSL } from './moon';

export interface DomeUniforms {
  /** How much air is left: x overhead, y along the horizon; 1 at the ground … 0 in space. */
  uAirOver: THREE.IUniform<THREE.Vector2>;
  /** The stars' brightness: x where the air has given out, y through all of it (0 by day). */
  uStars: THREE.IUniform<THREE.Vector2>;
  uMoonDir: THREE.IUniform<THREE.Vector3>;
  uMoonRight: THREE.IUniform<THREE.Vector3>;
  uMoonUp: THREE.IUniform<THREE.Vector3>;
  uMoon: THREE.IUniform<THREE.Vector4>;
  /** What the clouds leave open for it, once it has a face (`moon.ts`). */
  uMoonWay: THREE.IUniform<THREE.Vector4>;
  uPixel: THREE.IUniform<number>;
  /** High cloud, 0…1. */
  uCirrus: THREE.IUniform<number>;
  uRainbow: THREE.IUniform<number>;
  /** Hook: curtains of light at night, 0…1 (nothing in the look asks for them yet). */
  uAurora: THREE.IUniform<number>;
  /** The clouds' picture (rgb their light, a what they let through), and whether it belongs in the sky. */
  uClouds: THREE.IUniform<THREE.Texture | null>;
  uCloudTexel: THREE.IUniform<THREE.Vector2>;
  uCloudsOn: THREE.IUniform<number>;
}

const VERT = /* glsl */ `
uniform mat3 uRays;
varying vec3 vRay;
varying vec2 vScreen;
void main() {
  vRay = uRays * vec3(position.xy, 1.0);
  vScreen = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const FRAG = /* glsl */ `
${LIGHT_GLSL}
${AIR_LEFT_GLSL}
${MOON_GLSL}
${EVENLY_GLSL}

uniform vec3 uEye;
uniform vec2 uStars;
uniform float uCirrus;
uniform float uRainbow;
uniform float uAurora;
uniform sampler2D uClouds;
uniform vec2 uCloudTexel;
uniform float uCloudsOn;
varying vec3 vRay;
varying vec2 vScreen;

float bell(float x) {
  return exp(-x * x);
}
// Stars of one size: each cell of a grid the sky cuts through holds at most one.
vec3 starField(vec3 dir, float grid, float chance, float size) {
  vec3 cell = floor(dir * grid);
  vec3 h = moonHash(cell + 71.0);
  if (h.x > chance) return vec3(0.0);
  vec3 at = normalize(cell + 0.3 + 0.4 * moonHash(cell + 5.0));
  float off = length(dir - at);
  // A point, however far one zooms in: between one pixel and four.
  float r = clamp(size * (0.55 + 0.9 * h.y * h.y), uPixel * 0.75, uPixel * 2.0);
  // Smaller than a pixel, a star gives a pixel its light, not its brightness.
  float light = min(pow(size / r, 1.4), 1.0) * (0.09 + 3.8 * pow(h.z, 9.0));
  light *= 0.82 + 0.18 * sin(uTime * (1.5 + 3.0 * h.y) + 40.0 * h.z);
  vec3 tint = mix(vec3(1.0, 0.82, 0.66), vec3(0.72, 0.84, 1.0), smoothstep(0.2, 0.8, h.y));
  return tint * light * (1.0 - smoothstep(0.3 * r, 1.25 * r, off));
}
vec3 starrySky(vec3 dir) {
  vec3 col = starField(dir, 31.0, 0.3, 0.0022);
  // The milky band: a river of light, and along its middle banks of dust with frayed edges.
  vec3 pole = normalize(vec3(0.42, 0.62, -0.66));
  // (A pixel is always smaller than the finest of this noise. Said here, because the GPU goes by the pixels next door,
  // and round the Moon they have no stars to look for.)
  vec3 bend = textureLod(uNoise, dir * 0.31 + 0.6, 0.0).rga - 0.5;
  float across = dot(dir, pole) + bend.x * 0.1;
  float soft = textureLod(uNoise, dir * 0.47 + 0.13, 0.0).a, cloud = textureLod(uNoise, dir * 1.1 + bend * 0.2 + 0.4, 0.0).a;
  float grain = textureLod(uNoise, dir * 2.9 + bend * 0.3, 0.0).a;
  float band = bell(across / 0.2);
  float bank = textureLod(uNoise, dir * 0.66 + bend * 0.35 + 0.2, 0.0).a;
  float lane = smoothstep(0.5, 1.12, bank * 0.6 + (cloud - 0.5) * 0.24 + (grain - 0.5) * 0.3 + 0.55 * bell(across / 0.085));
  float river = band * (0.3 + 0.42 * soft + 0.3 * cloud + 0.36 * (grain - 0.5)) * (1.0 - 0.85 * lane);
  // Blue at its edges, old gold and rose in its heart.
  vec3 milk = mix(vec3(0.2, 0.27, 0.46), vec3(0.56, 0.42, 0.38), smoothstep(0.35, 1.0, band * (0.6 + 0.6 * soft)));
  milk = mix(milk, vec3(0.62, 0.27, 0.42), smoothstep(0.72, 0.95, cloud) * 0.5);
  col += milk * river * 0.16;
  // Small stars everywhere, and most of them in the river.
  col += starField(dir.zxy, 67.0, 0.07 + 0.3 * river, 0.0013) * 0.6;
  col += starField(dir.yzx, 140.0, 0.75 * river, 0.0008) * 0.4;
  return col;
}

vec3 aurora(vec3 dir, vec3 up, float e) {
  // Sheets of light that hang in folds across the land from west to east. They are followed upward in steps,
  // each as wide as the way to the next: a curtain has no seams. Bright and green at the hem, thinning out
  // into violet; what runs up them are rays, because they belong to the sheet and not to the sky.
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), up));
  vec2 way = vec2(dot(dir, east), dot(dir, cross(up, east)));
  // (The horizon of a small planet lies well below level: heights count from there.)
  vec2 p = way / (e + 0.14);
  // (Far off the rays are too narrow to draw.)
  float t = uTime * 0.05, wide = 0.05 + 0.045 * length(p), ray = 0.38 / (1.0 + 0.4 * dot(p, p));
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 col = vec3(0.0);
  for (int i = 0; i < 14; i++) {
    float h = (float(i) + j) / 14.0;
    vec2 q = p * (0.75 + 0.6 * h);
    float fold = q.y + 0.5 * sin(q.x * 0.9 + t) + 0.21 * sin(q.x * 2.3 - 1.7 * t + 1.0) + 0.07 * sin(q.x * 6.1 + 2.3 * t);
    float off = (fract(fold * 0.45) - 0.5) / (0.45 * wide);
    float rays = 0.62 + ray * sin(q.x * 23.0 + 2.5 * sin(q.x * 5.7 + t)) * sin(q.x * 41.0 - 2.0 * t);
    col += mix(vec3(0.05, 0.95, 0.5), vec3(0.5, 0.14, 0.9), smoothstep(0.1, 0.8, h)) * (exp(-off * off - 2.8 * h) * smoothstep(0.0, 0.1, h) * rays);
  }
  // Brighter here, gone there, and lower down behind more air.
  float patchy = smoothstep(0.25, 0.7, texture(uNoise, vec3(p.x * 0.09, 0.3, uTime * 0.002)).r);
  return col * (0.12 * patchy * smoothstep(0.02, 0.22, e) * (1.0 - smoothstep(0.75, 1.0, e)));
}

void main() {
  vec3 dir = normalize(vRay);
  vec3 q = uEye - uPlanetCenter;
  float r = length(q);
  vec3 up = q / r;
  float horizon = airHorizon(r);
  float mu = dot(up, uSunDir);
  float s = airSunSine(mu, horizon);
  float e = skyHeight(dir, up, horizon);
  // What is left of the air this way; the higher one is, the deeper what is left of its blue.
  float over = airLeft(q, r, dir);
  vec3 thin = over * vec3(over * sqrt(sqrt(over)), sqrt(over), 1.0);
  float night = mix(uStars.x, uStars.y, over);

  vec4 moon = moonAt(dir, night);
  vec3 col = vec3(0.0);
  // Near the horizon the air drinks the stars.
  float clear = 1.0 - uOvercast * over;
  if (night > 0.004 && moon.a < 0.999) col = starrySky(dir) * night * clear * mix(1.0, smoothstep(0.0, 0.35, e), over) * (1.0 - moon.a);
  vec3 air = skyAt(dir, up, e, mu, s) * thin;
  // The Moon through the air: warm and dim low down, as the sun is. (Less so once there is a face to read,
  // and then it is seen in the rain as well, and a little brighter than the evening it hangs in.)
  float way = uMoonWay.x;
  float shown = mix(clear, 1.0, 0.9 * way);
  vec3 through = mix(vec3(1.0), pow(airTransmittance(0.1 + 0.9 * e), vec3(0.6 - 0.25 * way)), over) * shown;
  float bright = mix(0.62, max(0.74, 1.3 * dot(air, vec3(0.2126, 0.7152, 0.0722))), way);
  col += moon.rgb * through * mix(bright, 0.42, night * over);
  col += moonGlow(dir, night) * clear * (1.0 - 0.8 * moon.a);

  // The air itself. All of it is in front of the Moon, but eyes should be dark: with a face, and by
  // night, some of the veil over it is lifted.
  float lifted = mix(mix(0.62, 0.85, smoothstep(0.2, 0.9, uMoon.y)), 0.94, way) * max(night, smoothstep(0.1, 0.8, uMoon.y));
  col += air * (1.0 - moon.a * shown * lifted);
  if (uAurora > 0.001) col += aurora(dir, up, e) * uAurora * night * clear;

  // The sun: a small hot disc, and the haze that glows round it.
  vec3 seen = mix(vec3(1.0), airTransmittance(max(s, 0.02)) * smoothstep(-0.05, 0.02, s), over);
  float off = length(dir - uSunDir);
  float disc = 1.0 - smoothstep(0.0185 - uPixel, 0.0185 + uPixel, off);
  float limb = sqrt(max(1.0 - off * off / (0.0186 * 0.0186), 0.0));
  // (Low down one can look at it: an orange with an edge.)
  float hot = mix(1.0, mix(0.07, 1.0, smoothstep(0.0, 0.3, s)), over);
  col += uSunColor * seen * disc * (6.0 + 9.0 * limb) * (hot * (1.0 - moon.a) * (1.0 - uOvercast));
  col += sunGlow(dir, e, s) * (over * (1.0 - 0.9 * moon.a * way));
  col += uSunColor * (0.35 * exp(-off * 30.0) + 0.05 * exp(-off * 7.0)) * (1.0 - over);

  // High cirrus, combed by the wind: it keeps the sun's last colour longest.
  if (uCirrus > 0.003) {
    float b = dot(q, dir);
    float far = -b + sqrt(max(b * b - r * r + 2.9, 0.0));
    vec3 at = (q + dir * far) * 0.42 + uCloudDrift * 0.35;
    vec3 comb = vec3(at.x * 0.55 + at.z * 0.4, at.y * 1.5, at.z * 1.7 - at.x * 0.8);
    float veil = texture(uNoise, comb).a * 0.6 + texture(uNoise, comb * 3.1 + 0.2).a * 0.3 + texture(uNoise, comb * 9.3 + 0.7).a * 0.1;
    float thick = smoothstep(0.56, 0.95, veil + 0.1 * (texture(uNoise, at * 0.45).r - 0.5) - 0.45 * moonWay(dir)) * uCirrus * smoothstep(0.0, 0.16, e);
    float toSun = dot(dir, uSunDir);
    float phase = 0.24 + 0.9 * pow(max(0.5 + 0.5 * toSun, 0.0), 6.0) + 1.6 * pow(max(toSun, 0.0), 60.0);
    vec3 lightUp = uSunColor * airTransmittance(s + 0.07) * phase + air * 0.55;
    col = mix(col, lightUp * (1.0 - 0.6 * uOvercast) + uNightLow, thick * 0.42);
  }

  float open = 1.0;
  if (uCloudsOn > 0.5) {
    vec4 cloud = evenly(uClouds, vScreen, uCloudTexel);
    col = col * cloud.a + cloud.rgb;
    open = cloud.a;
  }

  if (uRainbow > 0.002) {
    // The rain it stands in falls before the clouds as well as between them.
    // 40.5° (violet) to 42.4° (red) round the point opposite the sun, and paler inside.
    float a = degrees(acos(clamp(-dot(dir, uSunDir), -1.0, 1.0)));
    float x = (a - 40.3) / 2.4;
    vec3 bow = vec3(bell((x - 0.86) * 4.4) + 0.35 * bell((x - 0.06) * 7.0), bell((x - 0.52) * 4.2), bell((x - 0.22) * 4.4));
    float y = (54.0 - a) / 3.2;
    vec3 second = vec3(bell((y - 0.9) * 4.0), bell((y - 0.5) * 4.0), bell((y - 0.12) * 4.0));
    float inside = (1.0 - smoothstep(38.0, 41.0, a)) * 0.05;
    col += uSunColor * airTransmittance(max(s, 0.0)) * (bow * 0.24 + second * 0.05 + inside * open) * (uRainbow * mix(0.6, 1.0, open));
  }
  // Nothing here for ambient occlusion to darken (alpha: the share of the light that is fill).
  gl_FragColor = sane(vec4(min(col, vec3(60.0)), 0.0));
}
`;

export class SkyDome {
  readonly mesh: THREE.Mesh;
  readonly uniforms: DomeUniforms;
  readonly material: THREE.ShaderMaterial;

  constructor(light: LightUniforms, rays: RayUniforms, triangle: THREE.BufferGeometry, defines: Record<string, number>) {
    this.uniforms = {
      uAirOver: { value: new THREE.Vector2(1, 1) },
      uStars: { value: new THREE.Vector2() },
      uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
      uMoonRight: { value: new THREE.Vector3(1, 0, 0) },
      uMoonUp: { value: new THREE.Vector3(0, 0, 1) },
      uMoon: { value: new THREE.Vector4(0.05, 0, 0, 0) },
      uMoonWay: { value: new THREE.Vector4(0, 0.08, 0.14, 1) },
      uPixel: { value: 0.002 },
      uCirrus: { value: 0.6 },
      uRainbow: { value: 0 },
      uAurora: { value: 0 },
      uClouds: { value: null },
      uCloudTexel: { value: new THREE.Vector2(1, 1) },
      uCloudsOn: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      name: 'SkyDome',
      uniforms: { ...(light as unknown as Record<string, THREE.IUniform>), ...(rays as unknown as Record<string, THREE.IUniform>), ...(this.uniforms as unknown as Record<string, THREE.IUniform>) },
      defines: { ...defines },
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(triangle, this.material);
    this.mesh.name = 'SkyDome';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    // After every other opaque thing: only what they leave uncovered is shaded.
    this.mesh.renderOrder = 1e5;
    this.mesh.userData.castShadow = false;
  }

  dispose(): void {
    this.material.dispose();
  }
}
