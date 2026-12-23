/**
 * The floor of a set, and what it mirrors.
 *
 * In the commercial there is only the floor: black, polished, without an end, and the car standing on
 * its own reflection. When the lights go up it turns out to be a few metres of black vinyl taped to
 * painted boards, on a platform. In the garage it is old concrete with a memory of oil.
 *
 * The reflection is the scene drawn again from under the floor at a lower resolution, read through a
 * shader that knows how polished each spot is; softboxes, which are light and not things, are mirrored
 * exactly, as they are in the paint.
 */
import * as THREE from 'three';
import { LAMPS, LIGHT_GLSL, LIGHT_UNIFORMS, type StudioLight } from './light';

/** Things that may stand on it, for the dark they stand in. */
export const STANDS = 16;
/** Half the platform (m) of the commercial's set: across, and from front to back. */
export const STAGE = { x: 9.6, z: 8.2 } as const;
/** The vinyl on it: half its size, and where its middle is. */
export const VINYL = { x: 4.5, z: 3.7, cz: 0.2 } as const;

const VERT = /* glsl */ `
varying vec3 vAt;
varying vec2 vOn;
varying vec4 vMirror;
varying vec3 vUp;
uniform mat4 uMirrorView;
void main() {
  vOn = position.xz;
  vec4 at = modelMatrix * vec4(position, 1.0);
  vAt = at.xyz;
  vUp = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
  vMirror = uMirrorView * at;
  gl_Position = projectionMatrix * viewMatrix * at;
}
`;

const FRAG = /* glsl */ `
varying vec3 vAt;
varying vec2 vOn;
varying vec4 vMirror;
varying vec3 vUp;
uniform sampler2D uMirror;
uniform vec2 uMirrorTexel;
uniform float uMirrorOn;
uniform float uReveal;
uniform int uFloorKind;
uniform vec4 uStands[${STANDS}];
${LIGHT_UNIFORMS}
${LIGHT_GLSL}
float h2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
float f2(vec2 p) { return n2(p) * 0.55 + n2(p * 2.1 + 7.3) * 0.29 + n2(p * 4.3 + 3.1) * 0.16; }
float box2(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// How far along R from p the car is, about (m).
float toCar(vec3 p, vec3 r) {
  vec3 iv = 1.0 / (r + vec3(1e-5));
  vec3 a = (vec3(-0.74, 0.04, -1.36) - p) * iv, b = (vec3(0.74, 1.36, 1.36) - p) * iv;
  vec3 lo = min(a, b), hi = max(a, b);
  float t0 = max(lo.x, max(lo.y, lo.z)), t1 = min(hi.x, min(hi.y, hi.z));
  return t1 > max(t0, 0.0) ? max(t0, 0.0) : 2.4;
}
float over(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }

void main() {
  vec2 p = vOn;
  float px = max(length(fwidth(p)) * 0.7, 1e-5);
  vec3 N = normalize(vUp);
  vec3 V = normalize(cameraPosition - vAt);
  vec3 color = vec3(0.0);
  float polish = 0.0; // how much of a mirror it is, and how blurred a one
  float rough = 0.0;
  float bump = 0.0;
  if (uFloorKind == 0) {
    float edge = max(abs(p.x) - ${STAGE.x.toFixed(2)}, abs(p.y) - ${STAGE.z.toFixed(2)});
    if (uReveal > 0.5 && edge > 0.0) discard;
    // The vinyl: black, wiped this morning by somebody in a hurry.
    float wipe = f2(vec2(p.x * 1.4 + p.y * 0.5, p.y * 0.35 - p.x * 0.1) * 1.7);
    color = vec3(0.0065, 0.0068, 0.0076);
    polish = 1.0;
    rough = 0.035 + 0.05 * wipe * wipe;
    if (uReveal > 0.5) {
      float v = box2(p - vec2(0.0, ${VINYL.cz.toFixed(2)}), vec2(${VINYL.x.toFixed(2)}, ${VINYL.z.toFixed(2)}), 0.02);
      // Boards: painted grey years ago, walked on since.
      vec2 b = p / vec2(2.44, 1.22);
      b.x += 0.5 * mod(floor(b.y), 2.0);
      vec2 cell = floor(b), in_ = (fract(b) - 0.5) * vec2(2.44, 1.22);
      float seam = -box2(in_, vec2(1.22, 0.61), 0.0);
      float worn = f2(p * 1.1 + 3.0);
      float scuff = smoothstep(0.62, 0.8, f2(vec2(p.x * 0.9, p.y * 6.0) + 9.0)) + smoothstep(0.66, 0.8, f2(vec2(p.x * 6.0, p.y * 0.8) + 2.0));
      vec3 boards = vec3(0.058, 0.06, 0.068) * (0.78 + 0.3 * h2(cell)) * (0.8 + 0.4 * worn);
      boards = mix(boards, vec3(0.16, 0.125, 0.09), 0.34 * clamp(scuff, 0.0, 1.0));
      // Paint from other commercials.
      float drip = smoothstep(0.86, 0.9, n2(p * 5.0 + 31.0)) * step(0.55, h2(cell + 5.0));
      boards = mix(boards, mix(vec3(0.3, 0.42, 0.5), vec3(0.5, 0.18, 0.1), step(0.5, h2(cell + 9.0))), drip * 0.7);
      vec2 screw = abs(in_) - vec2(1.16, 0.55);
      float holes = min(length(screw), length(vec2(abs(in_.x), abs(in_.y) - 0.55)));
      boards *= 1.0 - 0.8 * over(abs(seam) - 0.004, px) - 0.6 * over(holes - 0.009, px);
      float off = smoothstep(-px, px, v);
      color = mix(color, boards, off);
      polish = mix(polish, 0.0, off);
      rough = mix(rough, 0.55, off);
      // Tape round the vinyl, in lengths somebody tore off by hand.
      float along = abs(p.x) / ${VINYL.x.toFixed(2)} > abs(p.y - ${VINYL.cz.toFixed(2)}) / ${VINYL.z.toFixed(2)} ? p.y : p.x;
      float piece = floor(along * 0.8);
      float wob = (n2(vec2(along * 9.0, 4.0)) - 0.5) * 0.004 + (h2(vec2(piece, 3.0)) - 0.5) * 0.022;
      float tape = abs(v + wob) - 0.027;
      float tk = over(tape, px);
      color = mix(color, vec3(0.62, 0.6, 0.55) * (0.85 + 0.2 * n2(p * 40.0)) * (1.0 - 0.35 * over(abs(fract(along * 0.8) - 0.5) - 0.497, px * 0.8)), tk);
      polish = mix(polish, 0.05, tk);
      rough = mix(rough, 0.4, tk);
      // Where everybody is supposed to stand: a cross for the car, a T for the person who holds the boom.
      vec2 m = p - vec2(3.1, 2.6);
      float cross_ = min(box2(m, vec2(0.14, 0.024), 0.0), box2(m, vec2(0.024, 0.14), 0.0));
      m = p - vec2(-3.4, -2.1);
      cross_ = min(cross_, min(box2(m, vec2(0.16, 0.024), 0.0), box2(m - vec2(0.0, 0.1), vec2(0.024, 0.11), 0.0)));
      float ck = over(cross_, px);
      color = mix(color, vec3(0.86, 0.16, 0.32), ck);
      polish *= 1.0 - 0.9 * ck;
      // Footprints in the polish.
      rough += 0.05 * smoothstep(0.6, 0.8, f2(p * 3.0 + 5.0)) * (1.0 - off);
    }
  } else {
    // The garage: concrete, poured in bays, polished by tyres where they turn, dark where something dripped.
    float worn = f2(p * 0.8 + 2.0);
    float fine = f2(p * 9.0);
    color = mix(vec3(0.21, 0.185, 0.16), vec3(0.32, 0.29, 0.25), worn) * (0.86 + 0.24 * fine);
    float r = length(p);
    float oil = smoothstep(0.58, 0.72, f2(p * 1.3 + 14.0)) * smoothstep(1.6, 3.4, r);
    color *= 1.0 - 0.62 * oil;
    vec2 bay = abs(fract(p / 3.2 + 0.5) - 0.5) * 3.2;
    float joint = min(bay.x, bay.y);
    color *= 1.0 - 0.55 * over(joint - 0.006, px);
    // A painted ring round the turntable, and a word of advice (which a wheel has been over).
    float ring = abs(r - 2.62) - 0.05;
    float dash = step(0.5, fract(atan(p.y, p.x) * 3.8197));
    float rk = over(ring, px) * smoothstep(0.2, 0.42, fine + 0.12);
    color = mix(color, mix(vec3(0.62, 0.36, 0.03), vec3(0.03), dash), rk * 0.85);
    polish = 0.14 + 0.3 * oil + 0.16 * smoothstep(0.45, 0.7, worn);
    rough = 0.24 - 0.12 * oil;
  }

  // Light on it.
  float shade;
  vec3 dir;
  vec3 light = uFill[0] * 0.55 + uFill[1] * 0.45;
  vec3 c = (uCarInverse * vec4(vAt, 1.0)).xyz;
  // Under the car nothing gets in from the side; where its tyres stand, nothing at all.
  float under = box2(c.xz, vec2(0.74, 1.32), 0.34);
  float near_ = 1.0 - smoothstep(0.0, 1.2, abs(c.y));
  float ao = mix(1.0, smoothstep(-0.55, 0.62, under), near_ * uCarShade);
  vec2 w = vec2(abs(c.x) - 0.63, abs(c.z) - 0.82);
  ao *= 1.0 - 0.9 * near_ * uCarShade * (1.0 - smoothstep(-0.05, 0.16, box2(w, vec2(0.1, 0.1), 0.06)));
  // What else stands here keeps the light off its own spot.
  if (uReveal > 0.5 || uFloorKind == 1) for (int i = 0; i < ${STANDS}; i++) {
    vec4 s = uStands[i];
    if (s.w > 0.0) ao *= 1.0 - s.w * (1.0 - smoothstep(0.1, 1.0, length(p - s.xy) / s.z));
  }
  light *= ao;
  for (int i = 0; i < ${LAMPS}; i++) {
    if (uLampLight[i].w * (uLampLight[i].r + uLampLight[i].g + uLampLight[i].b) < 1e-4) continue;
    vec3 e = lampOn(i, vAt, N, 0.0, dir);
    light += e * carShadow(vAt, dir, 0.5) * mix(ao, 1.0, 0.3);
  }
  float beam = beamAt(vAt);
  if (beam > 0.0) light += uBeamLight * beam * max(-dot(N, uBeamDir), 0.0) * carShadow(vAt, -uBeamDir, 0.03);
  float low = max(dot(N, uDawnDir), 0.0);
  if (low > 0.0 && uDawnLight.r > 1e-4) light += uDawnLight * low * carShadow(vAt, uDawnDir, 0.05) * mix(ao, 1.0, 0.4);
  light += headsOn(vAt, N);
  vec3 col = color * light;

  // What it mirrors.
  // (Ripples as fine as a pixel is deep, down there where the floor runs away from us, would only be static.)
  vec2 g = vec2(n2(p * 26.0) - 0.5, n2(p * 26.0 + 40.0) - 0.5) * rough * 0.12 * (1.0 - smoothstep(0.002, 0.009, px));
  vec3 Nr = normalize(N + vec3(g.x, 0.0, g.y));
  vec3 R = reflect(-V, Nr);
  float nov = clamp(dot(N, V), 0.0, 1.0);
  float f = (0.05 + 0.95 * pow(1.0 - nov, 5.0)) * mix(0.4, 1.25, polish) * (1.0 - 0.6 * smoothstep(0.3, 0.7, rough));
  vec3 seen = roomAt(R, rough);
  // (A softbox in a floor is a glow with soft shoulders. Ripples would saw at its edges, and so would a
  // polish that comes and goes: what was wiped shows in how bright it is, not in how far it reaches.)
  vec3 glow = vec3(0.0), Rl = reflect(-V, N);
  for (int i = 0; i < ${LAMPS}; i++) glow += lampSeen(i, vAt, Rl, 0.2);
  seen += glow * (0.7 - 2.6 * min(rough, 0.2));
  if (uMirrorOn > 0.0) {
    vec2 uv = vMirror.xy / vMirror.w * 0.5 + 0.5 + g * vec2(0.6, 1.6) / max(vMirror.w, 1.0);
    // A few taps, spread up and down, the way a floor smears what stands on it.
    // (Sharp where it touches the floor, softer the higher up it is.)
    float up = toCar(c, mat3(uCarInverse) * R);
    float wide = rough * 110.0 * clamp(up * 0.8, 0.04, 1.5);
    vec4 m = vec4(0.0);
    float total = 0.0;
    float lod = log2(max(wide * 0.5, 1.0));
    float j = 0.4 * (h2(gl_FragCoord.xy) - 0.5);
    // (Close enough together that nothing falls between them: what noise would hide, it would also show.)
    for (int k = -4; k <= 4; k++) {
      float o = 0.5 * float(k) + 0.3 * j;
      float a = 1.0 - abs(o) * 0.3;
      m += textureLod(uMirror, uv + vec2(o * 0.25, o) * uMirrorTexel * wide, lod) * a;
      total += a;
    }
    m /= total;
    seen = mix(seen, m.rgb / max(m.a, 0.02), clamp(m.a, 0.0, 1.0) * uMirrorOn);
  }
  col += seen * f * mix(1.0, ao, 0.35);
  // The void: beyond the light there is not even a floor.
  if (uFloorKind == 0 && uReveal < 0.5) col *= (1.0 - smoothstep(2.2, 9.0, length(p * vec2(0.9, 1.0))));
  gl_FragColor = sane(vec4(col, 1.0));
}
`;

const plane = new THREE.Vector4();
const at = new THREE.Vector3();
const n = new THREE.Vector3();
const eye = new THREE.Vector3();
const to = new THREE.Vector3();
const up = new THREE.Vector3();
const q = new THREE.Quaternion();

export class Floor {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly camera = new THREE.PerspectiveCamera();
  readonly target: THREE.WebGLRenderTarget;
  /** Hidden while the reflection is drawn. */
  readonly apart: THREE.Object3D[] = [];
  private readonly uMirrorView = { value: new THREE.Matrix4() };
  private readonly uMirrorTexel = { value: new THREE.Vector2(1, 1) };
  private readonly uMirrorOn = { value: 1 };
  /** 0: the void. 1: what the void really was. */
  readonly uReveal = { value: 0 };
  readonly uFloorKind = { value: 0 };
  /** What stands on it: where (x, z), how far its dark reaches (m), how dark (0: nothing there). */
  readonly uStands = { value: Array.from({ length: STANDS }, () => new THREE.Vector4()) };

  constructor(light: StudioLight) {
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.target.texture.name = 'studio-mirror';
    this.material = new THREE.ShaderMaterial({
      name: 'studio-floor',
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...(light as unknown as Record<string, THREE.IUniform>), uMirror: { value: this.target.texture }, uMirrorView: this.uMirrorView, uMirrorTexel: this.uMirrorTexel, uMirrorOn: this.uMirrorOn, uReveal: this.uReveal, uFloorKind: this.uFloorKind, uStands: this.uStands },
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(90, 90).rotateX(-Math.PI / 2), this.material);
    this.mesh.name = 'studio-floor';
    this.mesh.frustumCulled = false;
  }

  resize(width: number, height: number, scale: number): void {
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    this.target.setSize(w, h);
    this.uMirrorTexel.value.set(1 / w, 1 / h);
  }

  /** Draw what the floor sees of the scene, for this camera. `on` false: only its softboxes. */
  reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, on: boolean): void {
    this.uMirrorOn.value = on ? 1 : 0;
    if (!on) return;
    const { mesh, target } = this;
    mesh.updateWorldMatrix(true, false);
    n.set(0, 1, 0).transformDirection(mesh.matrixWorld);
    at.setFromMatrixPosition(mesh.matrixWorld);
    plane.set(n.x, n.y, n.z, -n.dot(at));
    // The camera as far under the floor as it is over it, looking at the reflection of what it looks at.
    eye.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldQuaternion(q);
    to.set(0, 0, -1).applyQuaternion(q);
    up.set(0, 1, 0).applyQuaternion(q);
    const v = this.camera;
    eye.addScaledVector(n, -2 * (n.dot(eye) + plane.w));
    to.addScaledVector(n, -2 * n.dot(to)).add(eye);
    up.addScaledVector(n, -2 * n.dot(up));
    v.position.copy(eye);
    v.up.copy(up);
    v.lookAt(to);
    v.projectionMatrix.copy(camera.projectionMatrix);
    v.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    v.near = camera.near;
    v.far = camera.far;
    v.fov = camera.fov;
    v.updateMatrixWorld(true);
    this.uMirrorView.value.multiplyMatrices(v.projectionMatrix, v.matrixWorldInverse);
    const was = this.apart.map((o) => o.visible);
    for (const o of this.apart) o.visible = false;
    mesh.visible = false;
    const before = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearAlpha(0);
    renderer.clear(true, true, false);
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(scene, v);
    renderer.autoClear = auto;
    renderer.setClearAlpha(alpha);
    renderer.setRenderTarget(before);
    mesh.visible = true;
    this.apart.forEach((o, i) => (o.visible = was[i]));
  }

  get pixels(): number {
    return this.target.width * this.target.height;
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
    this.mesh.geometry.dispose();
  }
}
