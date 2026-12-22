/**
 * Bloom: light that is too bright for the film spills over what is round it. Half a dozen halvings of
 * the picture and back up again (13 taps down, a 3×3 tent up), each step keeping some of its own size,
 * which makes one glow both tight and very wide for the price of a third of a screen's worth of pixels.
 *
 * Only what is brighter than a white wall takes part (a soft knee round 1 after exposure): lamps, neon,
 * the sun and its glints. The first halving weighs its samples by their inverse brightness, so a single
 * sparkling pixel cannot flicker the whole screen.
 */
import * as THREE from 'three';
import { passMaterial, renderTarget, type ScreenPass } from './pass';
import type { RayUniforms } from './rays';

const DOWN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uFirst;
vec3 at(float x, float y) {
  return textureLod(uSource, vUv + vec2(x, y) * uTexel, 0.0).rgb;
}
vec3 bright(vec3 c) {
  float b = max(c.r, max(c.g, c.b));
  float soft = clamp(b - 0.62, 0.0, 1.1);
  float keep = max(soft * soft / 2.2, b - 1.17) / max(b, 1e-4);
  return c * keep;
}
float weigh(vec3 c) {
  return 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
}
void main() {
  vec3 a = at(-2.0, 2.0), b = at(0.0, 2.0), c = at(2.0, 2.0);
  vec3 d = at(-2.0, 0.0), e = at(0.0, 0.0), f = at(2.0, 0.0);
  vec3 g = at(-2.0, -2.0), h = at(0.0, -2.0), i = at(2.0, -2.0);
  vec3 j = at(-1.0, 1.0), k = at(1.0, 1.0), l = at(-1.0, -1.0), m = at(1.0, -1.0);
  vec3 col;
  if (uFirst > 0.5) {
    vec3 b0 = bright((a + b + d + e) * 0.25), b1 = bright((b + c + e + f) * 0.25);
    vec3 b2 = bright((d + e + g + h) * 0.25), b3 = bright((e + f + h + i) * 0.25);
    vec3 b4 = bright((j + k + l + m) * 0.25);
    float w0 = weigh(b0), w1 = weigh(b1), w2 = weigh(b2), w3 = weigh(b3), w4 = weigh(b4) * 4.0;
    col = (b0 * w0 + b1 * w1 + b2 * w2 + b3 * w3 + b4 * w4) / (w0 + w1 + w2 + w3 + w4);
  } else {
    col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const UP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uKeep;
void main() {
  vec4 o = uTexel.xyxy * vec4(-1.0, -1.0, 1.0, 1.0);
  vec3 c = textureLod(uSource, vUv, 0.0).rgb * 4.0;
  c += (textureLod(uSource, vUv + vec2(o.x, 0.0), 0.0).rgb + textureLod(uSource, vUv + vec2(o.z, 0.0), 0.0).rgb
    + textureLod(uSource, vUv + vec2(0.0, o.y), 0.0).rgb + textureLod(uSource, vUv + vec2(0.0, o.w), 0.0).rgb) * 2.0;
  c += textureLod(uSource, vUv + o.xy, 0.0).rgb + textureLod(uSource, vUv + o.zy, 0.0).rgb
    + textureLod(uSource, vUv + o.xw, 0.0).rgb + textureLod(uSource, vUv + o.zw, 0.0).rgb;
  // Laid over the next size up: this much of the wider glow, the rest its own (the blend does the sum).
  gl_FragColor = vec4(c / 16.0 * (1.0 - uKeep), uKeep);
}
`;

export class Bloom {
  readonly down: THREE.ShaderMaterial;
  readonly up: THREE.ShaderMaterial;
  private readonly targets: THREE.WebGLRenderTarget[] = [];
  private levels = 0;

  constructor(rays: RayUniforms, private readonly type: { type: THREE.TextureDataType; format: THREE.PixelFormat }) {
    this.down = passMaterial('BloomDown', DOWN, { uRays: rays.uRays, uSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 1 } });
    this.up = passMaterial('BloomUp', UP, { uRays: rays.uRays, uSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uKeep: { value: 0.45 } });
    this.up.blending = THREE.CustomBlending;
    this.up.blendEquation = THREE.AddEquation;
    this.up.blendSrc = THREE.OneFactor;
    this.up.blendDst = THREE.SrcAlphaFactor;
    this.up.transparent = true;
  }

  /** The glow, at half the picture's size. */
  get texture(): THREE.Texture | null {
    return this.targets[0]?.texture ?? null;
  }

  setSize(width: number, height: number, levels: number): void {
    // Down to a dozen pixels high at most.
    const most = Math.max(1, Math.floor(Math.log2(height / 12)));
    this.levels = Math.min(levels, most);
    while (this.targets.length > this.levels) this.targets.pop()!.dispose();
    let w = width, h = height;
    for (let i = 0; i < this.levels; i++) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      this.targets[i] ??= renderTarget(`bloom${i}`, this.type.type, this.type.format);
      this.targets[i].setSize(w, h);
    }
  }

  render(renderer: THREE.WebGLRenderer, screen: ScreenPass, source: THREE.WebGLRenderTarget): void {
    const d = this.down.uniforms, u = this.up.uniforms;
    let from = source;
    for (let i = 0; i < this.levels; i++) {
      d.uSource.value = from.texture;
      (d.uTexel.value as THREE.Vector2).set(1 / from.width, 1 / from.height);
      d.uFirst.value = i === 0 ? 1 : 0;
      screen.draw(renderer, this.down, this.targets[i]);
      from = this.targets[i];
    }
    // Back up over the same targets: what is in them must stay.
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = this.levels - 1; i > 0; i--) {
      const small = this.targets[i];
      u.uSource.value = small.texture;
      (u.uTexel.value as THREE.Vector2).set(1 / small.width, 1 / small.height);
      screen.draw(renderer, this.up, this.targets[i - 1]);
    }
    renderer.autoClear = clear;
  }

  /** Pixels in all its targets. */
  get pixels(): number {
    let n = 0;
    for (const t of this.targets) n += t.width * t.height;
    return n;
  }

  get bytes(): number {
    return this.pixels * (this.type.type === THREE.HalfFloatType ? 8 : 4);
  }

  dispose(): void {
    for (const t of this.targets) t.dispose();
    this.targets.length = 0;
    this.down.dispose();
    this.up.dispose();
  }
}
