/**
 * Anchor markers (DESIGN §5, §7, §12.2): where each hand's line will go if pressed now. The left
 * hand's marker is a cyan ring, the right hand's a magenta diamond, so the two differ in shape as
 * well as colour (colour-safe). Each is a bright shape with a dark rim, readable against both sky
 * and buildings, drawn on top of everything, a constant size on screen whatever the distance, with
 * a gentle pulse. A marker that jumps to a new anchor pops, so the change is noticed.
 *
 * With the stick there is one button, and so one marker: the anchor its next press goes to. While the car
 * still hangs from the last one it keeps back, faint and small, until it is time to let go.
 *
 * Both markers are one quad each in a single mesh, shaped in the fragment shader by signed
 * distance functions: one draw call, eight vertices updated per frame.
 */
import * as THREE from 'three';
import type { TargetFrame } from '../character/frame';
import type { Hand } from '../contracts/game';
import { HERO_COLORS } from '../character/model';
import { SANE_GLSL } from '../render/shaders/sane';

const VERT = /* glsl */ `
attribute vec2 corner;
attribute float shape;
attribute float alpha;
attribute float scale;
uniform vec2 uViewport;
uniform float uPixels;
varying vec2 vUv;
varying float vShape;
varying float vAlpha;
void main() {
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // A constant size in pixels: the quad's half-size in NDC, aspect-corrected, times w.
  float half_ = uPixels * scale / uViewport.y;
  clip.xy += corner * vec2(half_ * uViewport.y / uViewport.x, half_) * 2.0 * clip.w;
  gl_Position = clip;
  vUv = corner;
  vShape = shape;
  vAlpha = alpha;
}
`;

const FRAG = /* glsl */ `
${SANE_GLSL}
uniform vec3 uLeft;
uniform vec3 uRight;
uniform vec3 uRim;
varying vec2 vUv;
varying float vShape;
varying float vAlpha;
void main() {
  vec2 p = vUv;
  // Signed distance to the outline: a circle for the left hand, a diamond for the right.
  float d = vShape < 0.5 ? length(p) - 0.6 : (abs(p.x) + abs(p.y)) * 0.7071 - 0.56;
  float band = abs(d) - 0.1;                 // the bright outline band
  float centre = length(p) - 0.15;           // and a dot in the middle
  float s = min(band, centre);
  float aa = fwidth(s) + 0.015;
  float fill = 1.0 - smoothstep(-aa, aa, s);
  float rim = 1.0 - smoothstep(-aa, aa, s - 0.08);   // a dark edge round it, for bright skies
  float glow = exp(-max(s, 0.0) * 8.0) * 0.4 * (1.0 - rim);
  vec3 col = vShape < 0.5 ? uLeft : uRight;
  vec3 c = mix(uRim, col, fill);
  float a = max(rim * 0.8, fill);
  c = mix(c, col, glow / max(a + glow, 1e-3));
  a = max(a, glow);
  gl_FragColor = sane(vec4(c, a * vAlpha));
  #include <colorspace_fragment>
}
`;

const DYNAMIC: readonly string[] = ['position', 'alpha', 'scale'];

/** How much of the next hand's marker is there while the other still swings. */
const WAITING = 0.42;

interface MarkerState {
  alpha: number;
  pop: number;
  readonly point: THREE.Vector3;
  objectId: number;
  had: boolean;
}

export class AnchorMarkers {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;
  private readonly pos: Float32Array;
  private readonly alpha: Float32Array;
  private readonly scale: Float32Array;
  private readonly states: [MarkerState, MarkerState];
  private time = 0;
  enabled = true;
  /** Dimmer and steadier pulse (reduce motion). */
  calm = false;
  /** One button for both hands: the only hand whose marker is shown. Null: both are. */
  only: Hand | null = null;
  /** The car hangs from a line and it is not yet time to let go of it. */
  waiting = false;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(8 * 3);
    this.alpha = new Float32Array(8);
    this.scale = new Float32Array(8);
    const corner = new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1]);
    const shape = new Float32Array([0, 0, 0, 0, 1, 1, 1, 1]);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
    g.setAttribute('shape', new THREE.BufferAttribute(shape, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('scale', new THREE.BufferAttribute(this.scale, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.geometry = g;
    const lin = (hex: number) => new THREE.Color(hex);
    this.material = new THREE.ShaderMaterial({
      name: 'anchor-markers',
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uViewport: { value: new THREE.Vector2(844, 390) },
        uPixels: { value: 15 },
        uLeft: { value: lin(HERO_COLORS.left) },
        uRight: { value: lin(HERO_COLORS.right) },
        uRim: { value: lin(0x0b1020) },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'anchor-markers';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.onBeforeRender = (renderer) => {
      const v = this.material.uniforms.uViewport.value as THREE.Vector2;
      renderer.getDrawingBufferSize(v);
      // About 18 CSS pixels in half-size whatever the pixel ratio.
      this.material.uniforms.uPixels.value = 18 * renderer.getPixelRatio();
    };
    const st = (): MarkerState => ({ alpha: 0, pop: 0, point: new THREE.Vector3(), objectId: -1, had: false });
    this.states = [st(), st()];
  }

  /**
   * Show the current targets. `attachedL`/`attachedR` are the anchors the hands are already on
   * (or null): a marker sitting on its own line's anchor hides, the splat is there instead.
   */
  update(left: TargetFrame, right: TargetFrame, attachedL: THREE.Vector3 | null, attachedR: THREE.Vector3 | null, dt: number): void {
    this.time += dt;
    let any = false;
    for (let i = 0; i < 2; i++) {
      const t = i === 0 ? left : right;
      const att = i === 0 ? attachedL : attachedR;
      const s = this.states[i];
      const mine = this.only === null || (this.only === 'left') === (i === 0);
      const show = this.enabled && mine && t.valid && !(att && att.distanceToSquared(t.point) < 0.5);
      if (show) {
        // A new anchor (or the first): pop.
        if (!s.had || t.point.distanceToSquared(s.point) > 1.0) s.pop = 1;
        s.point.copy(t.point);
        s.objectId = t.objectId;
      }
      s.had = show;
      const most = this.waiting && this.only !== null ? WAITING : 1;
      s.alpha += ((show ? most : 0) - s.alpha) * Math.min(1, dt * (show ? 14 : 10));
      s.pop = Math.max(0, s.pop - dt / 0.18);
      const pulse = this.calm ? 0.03 : 0.08;
      const scale = (1 + pulse * Math.sin(this.time * 2 * Math.PI * 1.4 + i * 1.7)) * (1 + 0.45 * s.pop * s.pop) * (0.62 + 0.38 * Math.max(s.alpha, this.only === null ? 1 : 0));
      for (let k = 0; k < 4; k++) {
        const v = i * 4 + k;
        this.pos[v * 3] = s.point.x;
        this.pos[v * 3 + 1] = s.point.y;
        this.pos[v * 3 + 2] = s.point.z;
        this.alpha[v] = s.alpha;
        this.scale[v] = scale;
      }
      if (s.alpha > 0.01) any = true;
    }
    this.mesh.visible = any;
    for (const name of DYNAMIC) (this.geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Look here: the marker that is there jumps, as if it were new. */
  pop(): void {
    for (const s of this.states) if (s.had) s.pop = 1;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
