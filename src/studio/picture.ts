/**
 * From a set to the screen: the scene in light, the haze that hangs in a studio with its beams, the
 * lens (lens.ts), the film. The film and its glow are the game's own passes (render/post), so the
 * commercial and the city are shot on the same stock; the air and the lens are the studio's, and one
 * program between them.
 */
import * as THREE from 'three';
import { Bloom } from '../render/post/bloom';
import { filmMaterials } from '../render/post/film';
import { ScreenPass, passMaterial, renderTarget } from '../render/post/pass';
import { RAYS_GLSL, rayUniforms, updateRays } from '../render/post/rays';
import { discs, LENS_GLSL } from './lens';
import { LAMPS, LIGHT_GLSL, LIGHT_UNIFORMS, type StudioLight } from './light';

const AIR = /* glsl */ `
${RAYS_GLSL}
varying vec2 vUv;
varying vec3 vRay;
uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform float uStep; // 0: the air, then the lens: 1 halves the picture, 2 gathers the discs, 3 lays them over it
${LENS_GLSL}
uniform vec4 uHaze; // how thick, how far it is looked through, exposure, dust in the beam
uniform float uSmoke; // how much the car's own lamps show in it
uniform vec4 uFlare[2]; // the car's headlights in the lens: where (clip space), how bright, the picture's shape
${LIGHT_UNIFORMS}
${LIGHT_GLSL}
float h3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float n3(vec3 p) {
  vec3 i = floor(p), w = fract(p);
  w = w * w * (3.0 - 2.0 * w);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), w.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), w.x), w.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), w.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), w.x), w.y), w.z);
}
void main() {
  if (uStep > 0.5) {
    gl_FragColor = uStep < 1.5 ? halved() : uStep < 2.5 ? gathered() : vec4(focused(), 1.0);
    return;
  }
  vec4 scene = sane(textureLod(uScene, vUv, 0.0));
  vec3 c = scene.rgb;
  float len = length(vRay);
  vec3 d = vRay / len;
  // (Alpha is how much of the pixel has anything in it at all. What shows past an edge is the smoke behind.)
  float solid = scene.a;
  float far = min((solid > 0.01 && solid < 0.99 ? nearest(vUv) : depthAt(vUv)) * len, uHaze.y);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (uHaze.x > 0.0) {
    // Every lamp glows in the haze before it, as much as the ray passes near it (in closed form).
    vec3 glow = vec3(0.0), bank = vec3(0.0);
    for (int i = 0; i < ${LAMPS}; i++) {
      vec4 l = uLampLight[i];
      if (l.r + l.g + l.b < 1e-4) continue;
      if (i == 4) {
        // The one that hangs far behind the car lights a bank of smoke: an oval glow, before which things
        // stand black. What is nearer than the bank has only the thin air in front of it.
        vec3 x = uLampX[i].xyz, y = uLampY[i].xyz, m = cross(x, y);
        float t = dot(uLampAt[i].xyz - uEye, m) / dot(d, m);
        if (t < 0.0) continue;
        vec3 h = uEye + d * t - uLampAt[i].xyz;
        vec2 u = vec2(dot(h, x) / dot(x, x), dot(h, y) / dot(y, y));
        float oval = exp(-0.9 * dot(u, u)) + 0.12 * exp(-0.16 * dot(u, u));
        bank += l.rgb * uHaze.x * oval * mix(1.0, mix(0.012, 1.0, smoothstep(0.75, 1.3, far / t)), solid);
        continue;
      }
      vec3 q = uEye - uLampAt[i].xyz;
      vec3 n = cross(uLampX[i].xyz, uLampY[i].xyz);
      float half_ = length(n);
      float b = dot(q, d);
      float h = sqrt(max(dot(q, q) - b * b, 0.0) + half_ * 0.5 + 0.05);
      vec3 closest = q + d * clamp(-b, 0.0, far);
      float face = smoothstep(-0.35, 0.9, dot(normalize(closest + n / half_ * 0.2), n / half_));
      // (The first four are close over the car, to light it; what draws in the smoke hangs behind it.)
      glow += l.rgb * (i < 4 ? uSmoke : 1.0) * half_ * (atan((far + b) / h) - atan(b / h)) / h * (0.08 + 0.92 * face);
    }
    c = c * exp(-uHaze.x * min(far, 14.0) * 0.03) + glow * uHaze.x * 0.05 + bank;
    c += (uFill[1] + uFill[0]) * (1.0 - exp(-uHaze.x * far * 0.02));
  }
  // Headlights reach out into it.
  if (uHeadLight.r * uHaze.x > 1e-4) {
    vec3 mid = (uHeadAt[0] + uHeadAt[1]) * 0.5 + uHeadDir * 1.7;
    vec3 q = uEye - mid;
    float b = dot(q, d), D = b * b - dot(q, q) + 6.2;
    if (D > 0.0) {
      D = sqrt(D);
      float t0 = max(-b - D, 0.0), t1 = min(-b + D, far);
      if (t1 > t0) {
        float sum = 0.0;
        for (float k = 0.0; k < 9.0; k++) {
          vec3 P = uEye + d * mix(t0, t1, (k + jitter) / 9.0);
          float edge = 1.0 - smoothstep(1.6, 2.49, distance(P, mid));
          sum += (headAt(P - uHeadAt[0]) + headAt(P - uHeadAt[1])) * edge;
        }
        // (Whoever looks into the lamps gets a flare instead of a fog.)
        c += uHeadLight * sum / 9.0 * (t1 - t0) * uHaze.x * 0.035 * smoothstep(-0.95, -0.2, dot(d, uHeadDir));
      }
    }
  }
  // The moonbeam, seen from the side: marched, with slow smoke in it.
  if (uBeamLight.r + uBeamLight.g + uBeamLight.b > 1e-4) {
    vec3 q = uEye - uBeamAt.xyz;
    vec3 a = d - uBeamDir * dot(d, uBeamDir), e = q - uBeamDir * dot(q, uBeamDir);
    float R = uBeamAt.w * 1.75;
    float A = max(dot(a, a), 1e-5), B = dot(a, e), C = dot(e, e) - R * R;
    float D = B * B - A * C;
    if (D > 0.0) {
      D = sqrt(D);
      float t0 = max((-B - D) / A, 0.0), t1 = min((-B + D) / A, far);
      if (t1 > t0) {
        float sum = 0.0;
        const float STEPS = 14.0;
        for (float k = 0.0; k < STEPS; k++) {
          vec3 P = uEye + d * mix(t0, t1, (k + jitter) / STEPS);
          vec3 s = P * vec3(1.3, 0.8, 1.3) + vec3(0.06, -0.05, 0.04) * uSetTime;
          sum += beamAt(P) * (0.35 + 1.3 * n3(s) * n3(s * 2.3 + 5.0));
        }
        // (Light shines on through dust: more of it towards whoever looks up the beam.)
        float on = 0.75 + 0.9 * pow(max(-dot(d, uBeamDir), 0.0), 3.0);
        c += uBeamLight * sum / STEPS * (t1 - t0) * uHaze.w * on;
      }
    }
  }
  // A lamp in the lens: a halo, and the long line that wide-screen glass draws through it.
  for (int k = 0; k < 2; k++) {
    float on = uFlare[k].z;
    if (on < 1e-3) continue;
    vec2 q = (vUv * 2.0 - 1.0 - uFlare[k].xy) * vec2(uFlare[k].w, 1.0);
    float line_ = exp(-abs(q.y) * 85.0) * (0.75 * exp(-abs(q.x) * 2.6) + 0.35 * exp(-abs(q.x) * 0.9)) + 0.18 * exp(-abs(q.y) * 16.0) * exp(-abs(q.x) * 2.2);
    c += on * (vec3(0.55, 0.75, 1.0) * line_ * 0.55 + vec3(1.0, 0.8, 0.55) * 0.1 * exp(-dot(q, q) * 5.0));
  }
  gl_FragColor = sane(vec4(c * uHaze.z, 1.0));
}
`;

/** How a picture is taken: written by the shots and the cues. */
export interface Exposure {
  exposure: number;
  /** Haze in the room, how much the lamps close over the car show in it, how strongly the beam draws in it. */
  haze: number;
  smoke: number;
  dust: number;
  /** How much a headlight flares in the lens. */
  flare: number;
  /** View depth in focus (m), how deep it is sharp, how much is blurred (0 … 1). */
  focus: number;
  range: number;
  blur: number;
  bloom: number;
  vignette: number;
  grain: number;
  fringe: number;
  saturation: number;
  contrast: number;
  warmth: number;
  /** Shadows lean to teal, lights to amber: how far. */
  split: number;
}

export const EXPOSURE: Readonly<Exposure> = {
  exposure: 1, haze: 0, smoke: 0.012, dust: 0.1, flare: 0.25, focus: 6, range: 2, blur: 0, bloom: 0.12, vignette: 0.35, grain: 0.14, fringe: 0, saturation: 1.08, contrast: 1.05, warmth: 0, split: 0.12,
};

export class Picture {
  readonly now: Exposure = { ...EXPOSURE };
  readonly scene: THREE.WebGLRenderTarget;
  /** What was drawn, for measurements. */
  readonly screen = new ScreenPass();
  private readonly rays = rayUniforms();
  private readonly focus = { value: new THREE.Vector4(6, 2, 0, 0) };
  private readonly uStep = { value: 0 };
  private readonly uSoft: THREE.IUniform<THREE.Texture | null> = { value: null };
  private readonly uDiscs = { value: new THREE.Vector4() };
  private readonly uPixel = { value: new THREE.Vector2() };
  private readonly air: THREE.ShaderMaterial;
  private readonly uHaze = { value: new THREE.Vector4(0, 60, 1, 0.1) };
  private readonly uSmoke = { value: 0.1 };
  private readonly uFlare = { value: [new THREE.Vector4(), new THREE.Vector4()] };
  private readonly picture = renderTarget('studio-picture');
  /** The picture halved (and halved again: its mipmaps), the discs gathered from it, and the two laid together. */
  private readonly half = renderTarget('studio-half');
  private readonly soft = renderTarget('studio-soft');
  private readonly seen: THREE.WebGLRenderTarget;
  private readonly bloom: Bloom;
  private readonly film: ReturnType<typeof filmMaterials>;
  private width = 1;
  private height = 1;

  constructor(renderer: THREE.WebGLRenderer, private readonly light: StudioLight, samples: number) {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.scene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture, depthBuffer: true, stencilBuffer: false });
    this.scene.texture.name = 'studio-scene';
    this.air = passMaterial('StudioAir', AIR, { ...this.rays, ...light, uScene: { value: this.scene.texture }, uDepth: { value: depthTexture }, uSoft: this.uSoft, uFocus: this.focus, uStep: this.uStep, uDiscs: this.uDiscs, uPixel: this.uPixel, uHaze: this.uHaze, uSmoke: this.uSmoke, uFlare: this.uFlare });
    this.half.texture.generateMipmaps = true;
    this.half.texture.minFilter = THREE.LinearMipmapLinearFilter;
    // (The same formats as in the city: a program is compiled once for each.)
    const packed = renderer.extensions.has('EXT_color_buffer_float');
    const film = packed ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: THREE.HalfFloatType, format: THREE.RGBAFormat };
    this.bloom = new Bloom(this.rays, film);
    this.seen = renderTarget('studio-seen', film.type, film.format);
    // (In the city the film lays the blur over the picture as well. Here that is done by then.)
    this.film = filmMaterials(this.rays, { value: new THREE.Vector4(6, 2, 0, 0) });
    const f = this.film.uniforms;
    f.uDepth.value = depthTexture;
    f.uShadowTone.value.set(0.36, 0.48, 0.66);
    f.uLightTone.value.set(1, 0.88, 0.7);
  }

  resize(width: number, height: number): void {
    const w = (this.width = Math.max(1, Math.floor(width)));
    const h = (this.height = Math.max(1, Math.floor(height)));
    this.scene.setSize(w, h);
    this.picture.setSize(w, h);
    this.seen.setSize(w, h);
    this.uPixel.value.set(1 / w, 1 / h);
    this.soft.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.half.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.bloom.setSize(w, h, 6);
    this.film.uniforms.uSize.value.set(w, h, 1 / w, 1 / h);
  }

  /** Draw a scene through the lens, to the screen (or a target of somebody's own). */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number, upscale: number, to: THREE.WebGLRenderTarget | null = null): void {
    const { now, screen } = this;
    updateRays(this.rays, camera, true);
    renderer.setRenderTarget(this.scene);
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    renderer.setClearAlpha(alpha);
    this.uHaze.value.set(now.haze, 60, now.exposure, now.dust);
    this.uSmoke.value = now.smoke;
    this.flare(camera, now.flare);
    this.pass(renderer, 0, this.scene, null, this.picture);
    let shown = this.picture;
    this.focus.value.set(now.focus, now.range, now.blur, 0);
    if (now.blur > 0) {
      discs(this.uDiscs.value, this.width, this.height, now.blur);
      this.pass(renderer, 1, this.picture, null, this.half);
      this.pass(renderer, 2, this.picture, this.half, this.soft);
      this.pass(renderer, 3, this.picture, this.soft, this.seen);
      shown = this.seen;
    }
    const f = this.film.uniforms;
    f.uPicture.value = shown.texture;
    if (now.bloom > 0) this.bloom.render(renderer, screen, this.picture);
    f.uGlow.value = this.bloom.texture;
    f.uBloom.value = now.bloom;
    f.uTime.value = time % 100;
    f.uTone.value.set(now.split, now.saturation, now.contrast, now.warmth);
    f.uLens.value.set(now.vignette, now.grain, now.fringe, Math.min(1, Math.max(0, (upscale - 1) * 1.1)));
    screen.draw(renderer, this.film.plain, to);
  }

  /** One step of the studio's own program. (Nothing may be read while it is drawn on: hence `soft` each time.) */
  private pass(renderer: THREE.WebGLRenderer, step: number, from: THREE.WebGLRenderTarget, soft: THREE.WebGLRenderTarget | null, to: THREE.WebGLRenderTarget): void {
    this.uStep.value = step;
    this.air.uniforms.uScene.value = from.texture;
    this.uSoft.value = soft?.texture ?? null;
    this.screen.draw(renderer, this.air, to);
  }

  /** Where the car's headlights are in the lens, if they shine into it. */
  private flare(camera: THREE.PerspectiveCamera, much: number): void {
    const { uHeadAt, uHeadDir, uHeadLight } = this.light;
    for (let k = 0; k < 2; k++) {
      const f = this.uFlare.value[k];
      f.z = 0;
      const on = uHeadLight.value.r * much;
      if (on < 1e-3) continue;
      const facing = toLens.setFromMatrixPosition(camera.matrixWorld).sub(uHeadAt.value[k]).normalize().dot(uHeadDir.value);
      if (facing < 0.3) continue;
      toLens.copy(uHeadAt.value[k]).project(camera);
      const k_ = (facing - 0.3) / 0.7;
      f.set(toLens.x, toLens.y, on * k_ * k_ * (3 - 2 * k_), camera.aspect);
    }
  }

  /** The studio's own pass and the game's, for compiling ahead. */
  compile(renderer: THREE.WebGLRenderer): void {
    const mesh = screenMesh(this.screen);
    const before = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.picture);
      for (const m of [this.air, this.bloom.down, this.bloom.up]) {
        mesh.material = m;
        renderer.compile(this.screen.scene, this.screen.camera);
      }
      renderer.setRenderTarget(null);
      mesh.material = this.film.plain;
      renderer.compile(this.screen.scene, this.screen.camera);
    } finally {
      renderer.setRenderTarget(before);
    }
  }

  get pixels(): number {
    return this.width * this.height;
  }

  dispose(): void {
    this.scene.depthTexture?.dispose();
    for (const t of [this.scene, this.picture, this.seen, this.soft, this.half]) t.dispose();
    this.air.dispose();
    this.film.plain.dispose();
    this.film.filters.dispose();
    this.bloom.dispose();
    this.screen.dispose();
  }
}

const toLens = new THREE.Vector3();
const screenMesh = (s: ScreenPass): THREE.Mesh => s.scene.children[0] as THREE.Mesh;
