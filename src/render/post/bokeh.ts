/**
 * Depth of field: what is out of focus opens into discs of light (half resolution, one pass, only drawn
 * when the look asks for it). Each pixel gathers a spiral of its neighbours, each neighbour counting only
 * as far as its own disc reaches, so sharp things keep sharp edges against a soft background, and bright
 * points keep their shape instead of melting.
 */
import * as THREE from 'three';
import { passMaterial } from './pass';
import { RAYS_GLSL, type RayUniforms } from './rays';

/** The size of the disc a depth throws, −1 (in front) … 1 (behind), given `uFocus`. Shared with the final pass. */
export const FOCUS_GLSL = /* glsl */ `
// x: focus distance, y: how far either side of it stays sharp (both view depth, world units),
// z: strength 0…1, w: 1 = the toy filter's: sharp across a band of the picture instead.
uniform vec4 uFocus;
float discAt(float z, vec2 uv) {
  if (uFocus.w > 0.5) return smoothstep(0.1, 0.46, abs(uv.y - 0.46)) * uFocus.z;
  float off = z - uFocus.x;
  float past = max(abs(off) - uFocus.y * 0.5, 0.0);
  // In front, things blur by how near they are; behind, they settle at a largest disc.
  float disc = off > 0.0 ? past / (past + uFocus.x * 0.55 + uFocus.y * 0.5) : past / max(z, 1e-5) * 0.7;
  return clamp(disc, 0.0, 1.0) * uFocus.z * (off < 0.0 ? -1.0 : 1.0);
}
`;

const FRAG = /* glsl */ `
${RAYS_GLSL}
${FOCUS_GLSL}
varying vec2 vUv;
varying vec3 vRay;
uniform sampler2D uSource;
uniform sampler2D uDepth;
uniform vec2 uStep; // the largest disc's radius, in uv
uniform float uTaps;

float disc(vec2 uv) {
  return discAt(viewDepth(textureLod(uDepth, uv, 0.0).r), uv);
}
void main() {
  float own = disc(vUv);
  vec3 sum = textureLod(uSource, vUv, 0.0).rgb;
  float total = 1.0;
  float most = abs(own);
  float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.7;
  for (float i = 0.5; i < uTaps; i++) {
    float r = sqrt(i / uTaps);
    float a = i * 2.39996323 + spin;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uStep * uFocus.z;
    float d = disc(uv);
    // Behind the subject, a neighbour spreads no wider than this pixel's own disc does.
    float reach = d > 0.0 ? min(d, max(abs(own), 0.0) + 0.02) : -d;
    float w = smoothstep(-0.12, 0.05, reach / max(uFocus.z, 1e-3) - r);
    vec3 c = textureLod(uSource, uv, 0.0).rgb;
    // Bright points win their disc, as they do through glass.
    w *= 1.0 + min(max(c.r, max(c.g, c.b)), 6.0) * 0.6;
    sum += c * w;
    total += w;
    most = max(most, -d * step(0.5, w));
  }
  gl_FragColor = vec4(sum / total, most);
}
`;

export interface BokehUniforms {
  uFocus: THREE.IUniform<THREE.Vector4>;
  uSource: THREE.IUniform<THREE.Texture | null>;
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uStep: THREE.IUniform<THREE.Vector2>;
  uTaps: THREE.IUniform<number>;
}

export function bokehMaterial(rays: RayUniforms, focus: THREE.IUniform<THREE.Vector4>): { material: THREE.ShaderMaterial; uniforms: BokehUniforms } {
  const uniforms: BokehUniforms = { uFocus: focus, uSource: { value: null }, uDepth: { value: null }, uStep: { value: new THREE.Vector2() }, uTaps: { value: 36 } };
  return { material: passMaterial('Bokeh', FRAG, { ...rays, ...uniforms }), uniforms };
}
