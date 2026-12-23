/**
 * Light worked out on the screen, at half resolution: the picture's depth is all it needs.
 *
 * - **Contact**: how much of the sky a point sees past what stands close to it (ground-truth ambient
 *   occlusion: horizons searched along slices through the pixel). It darkens the fill light alone, so a
 *   sunlit wall keeps its sun in a corner and a car sits *on* the road.
 * - **Shafts**: how much of the air along the view the sun reaches, by asking the shadow maps along the
 *   ray. The haze glows by it: light comes down the side streets and round the towers in beams.
 *
 * One target holds both (r, g) and the depth they were worked out at (b, a), so the blur that takes out
 * the noise, and the composite that scales it up, keep to their own side of an edge.
 */
import * as THREE from 'three';
import { LIGHT_GLSL, type LightUniforms } from '../shaders/light';
import { passMaterial } from './pass';
import { RAYS_GLSL, type RayUniforms } from './rays';

const PACK = /* glsl */ `
// Distance (world units, up to 2: beyond that nothing needs an edge) in two bytes, finer up close.
vec2 packDistance(float d) {
  float v = sqrt(clamp(d * 0.5, 0.0, 1.0)) * 255.0;
  float hi = floor(v);
  return vec2(hi / 255.0, fract(v));
}
float unpackDistance(vec2 p) {
  float v = (floor(p.x * 255.0 + 0.5) + p.y) / 255.0;
  return v * v * 2.0;
}
`;
export const PACK_GLSL = PACK;

const CONTACT = /* glsl */ `
${LIGHT_GLSL}
${RAYS_GLSL}
${PACK}
varying vec2 vUv;
varying vec3 vRay;
uniform sampler2D uDepth;
uniform vec4 uTexel; // a texel of the depth, and of this target
uniform vec4 uContact; // x: slices, y: steps a side, z: radius (metres), w: strength (1: as it is)
uniform vec4 uShafts; // x: samples, y: how far along the ray (metres), z: on
uniform mat3 uToView;
uniform float uFocal; // pixels of this target a unit across is, a unit away
uniform vec4 uHero; // the hero from the eye (view space) and its size as a ball; no size: nobody there

// A depth belongs to the ray through its own texel's middle: half a texel off, a wall seen along its
// length would shade itself in stripes.
vec2 texelAt(vec2 uv) {
  return (floor(uv / uTexel.xy) + 0.5) * uTexel.xy;
}
vec3 viewAt(vec2 uv) {
  uv = texelAt(uv);
  float z = viewDepth(textureLod(uDepth, uv, 0.0).r);
  return uToView * (rayAt(uv) * z);
}

float contact(vec3 P, vec2 uv, float jitter, float spin) {
  // The surface's normal from its neighbours' depths, from whichever side lies flatter.
  vec2 t = uTexel.xy * 1.0;
  vec3 r = viewAt(uv + vec2(t.x, 0.0)) - P, l = P - viewAt(uv - vec2(t.x, 0.0));
  vec3 u = viewAt(uv + vec2(0.0, t.y)) - P, d = P - viewAt(uv - vec2(0.0, t.y));
  vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  vec3 V = normalize(-P);
  float radius = uContact.z * uMetre;
  // The radius on the screen: at least a few pixels, never the whole picture.
  float reach = clamp(radius * uFocal / -P.z, 3.0, 90.0);
  radius = reach * -P.z / uFocal;
  int slices = int(uContact.x), steps = int(uContact.y);
  float seen = 0.0;
  for (int i = 0; i < slices; i++) {
    float phi = (float(i) + spin) * PI / float(slices);
    vec2 dir = vec2(cos(phi), sin(phi));
    vec3 D = vec3(dir, 0.0);
    // The slice's plane holds the view and dir; the normal, laid into it.
    vec3 axis = normalize(cross(D, V));
    vec3 across = cross(V, axis);
    vec3 pn = N - axis * dot(N, axis);
    float plen = max(length(pn), 1e-4);
    float n = sign(dot(pn, across)) * acos(clamp(dot(pn, V) / plen, -1.0, 1.0));
    float h0 = -1.0, h1 = -1.0;
    for (int k = 0; k < steps; k++) {
      float f = (float(k) + jitter) / float(steps);
      // Close together near the point, where things touch.
      vec2 off = dir * uTexel.zw * max(reach * f * f, 1.0 + float(k));
      vec3 a = viewAt(uv + off) - P, b = viewAt(uv - off) - P;
      float la = length(a), lb = length(b);
      // What is farther off than the radius lets the light by again.
      float wa = clamp(1.6 - la / radius * 1.1, 0.0, 1.0), wb = clamp(1.6 - lb / radius * 1.1, 0.0, 1.0);
      h1 = max(h1, mix(-1.0, dot(a, V) / la, wa));
      h0 = max(h0, mix(-1.0, dot(b, V) / lb, wb));
    }
    // (Whatever stands less than three degrees over the surface is the surface: big round things are
    // built from flat pieces, and their edges should not show.)
    float a0 = n + max(-acos(min(h0, 1.0)) - n - 0.055, -0.5 * PI), a1 = n + min(acos(min(h1, 1.0)) - n + 0.055, 0.5 * PI);
    float cn = cos(n), sn = sin(n);
    seen += plen * 0.25 * ((cn + 2.0 * a0 * sn - cos(2.0 * a0 - n)) + (cn + 2.0 * a1 * sn - cos(2.0 * a1 - n)));
  }
  seen = clamp(seen / float(slices), 0.0, 1.0);
  if (uHero.w > 0.0) {
    // The hero takes more of the sky away than the screen can tell (its far side, its underside): as
    // much as a ball where it is would. It is what makes it stand on a roof instead of over it.
    vec3 to = uHero.xyz - P;
    float l = length(to);
    seen *= 1.0 - clamp(dot(N, to) * uHero.w * uHero.w / (l * l * l), 0.0, 0.85);
  }
  return seen;
}

void main() {
  // One of the four texels of the depth under this pixel, and the ray through it.
  vec2 uv = (floor(gl_FragCoord.xy) * 2.0 + 0.5) * uTexel.xy;
  vec3 ray = rayAt(uv);
  float d = textureLod(uDepth, uv, 0.0).r;
  bool sky = d >= 1.0;
  float z = viewDepth(d);
  // Noise in a 4×4 tile: the blur averages exactly one of them.
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float spin = mod(cell.x * 5.0 + cell.y * 11.0, 16.0) / 16.0;
  float jitter = mod(cell.x * 7.0 + cell.y * 13.0 + 3.0, 16.0) / 16.0 + 0.03;

  float seen = 1.0;
  float metres = z / uMetre;
  if (!sky && uContact.x > 0.5 && metres < 420.0) {
    vec3 P = uToView * (ray * z);
    // Lift the point off its surface by what the depth buffer cannot tell apart.
    seen = contact(P * 0.9992, uv, jitter, spin);
    // A little more than the truth: it is what gives a toy city its weight.
    seen = mix(1.0, pow(seen, uContact.w), 1.0 - smoothstep(260.0, 420.0, metres));
  }

  float beam = 1.0;
  if (uShafts.z > 0.5) {
    float len = length(ray);
    float far = min(z * len, uShafts.y * uMetre);
    vec3 step = ray / len * far;
    int count = int(uShafts.x);
    beam = 0.0;
    for (int i = 0; i < count; i++) {
      float f = (float(i) + jitter) / float(count);
      beam += sunReaches(uEye + step * f * (0.35 + 0.65 * f));
    }
    beam /= float(count);
  }
  gl_FragColor = vec4(seen, beam, packDistance(sky ? 2.0 : z));
}
`;

const BLUR = /* glsl */ `
${PACK}
varying vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uTexel;
void main() {
  vec4 c = textureLod(uSource, vUv, 0.0);
  float z = unpackDistance(c.ba);
  vec3 sum = vec3(c.rg, 1.0);
  // The 4×4 tile round the pixel, less what lies at another depth.
  for (int y = -2; y < 2; y++) {
    for (int x = -2; x < 2; x++) {
      if (x == 0 && y == 0) continue;
      vec4 s = textureLod(uSource, vUv + (vec2(float(x), float(y)) + 0.0) * uTexel, 0.0);
      float w = max(1.0 - abs(unpackDistance(s.ba) - z) / (0.0012 + 0.04 * z), 0.0);
      sum += vec3(s.rg, 1.0) * w;
    }
  }
  gl_FragColor = vec4(sum.rg / sum.z, c.ba);
}
`;

export interface ContactUniforms {
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uTexel: THREE.IUniform<THREE.Vector4>;
  uContact: THREE.IUniform<THREE.Vector4>;
  uShafts: THREE.IUniform<THREE.Vector4>;
  uHero: THREE.IUniform<THREE.Vector4>;
  uToView: THREE.IUniform<THREE.Matrix3>;
  uFocal: THREE.IUniform<number>;
}

export function contactMaterial(light: LightUniforms, rays: RayUniforms, defines: Record<string, number>): { material: THREE.ShaderMaterial; uniforms: ContactUniforms } {
  const uniforms: ContactUniforms = {
    uDepth: { value: null },
    uTexel: { value: new THREE.Vector4() },
    uContact: { value: new THREE.Vector4(2, 3, 3.2, 1) },
    uShafts: { value: new THREE.Vector4(8, 220, 1, 0) },
    uHero: { value: new THREE.Vector4() },
    uToView: { value: new THREE.Matrix3() },
    uFocal: { value: 300 },
  };
  return { material: passMaterial('ScreenLight', CONTACT, { ...light, ...rays, ...uniforms }, defines), uniforms };
}

export interface BlurUniforms {
  uSource: THREE.IUniform<THREE.Texture | null>;
  uTexel: THREE.IUniform<THREE.Vector2>;
}

export function blurMaterial(rays: RayUniforms): { material: THREE.ShaderMaterial; uniforms: BlurUniforms } {
  const uniforms: BlurUniforms = { uSource: { value: null }, uTexel: { value: new THREE.Vector2() } };
  return { material: passMaterial('ScreenLightBlur', BLUR, { uRays: rays.uRays, ...uniforms }), uniforms };
}
