/**
 * A batch of glowing, camera-facing ribbons and flat glowing shapes, rebuilt on the CPU each frame
 * and drawn in one call: the hero's lines and splats, the flow trail, the release ring.
 *
 * A ribbon is a polyline; each point becomes two vertices that the vertex shader pushes apart
 * across the view direction, so the strip always faces the camera. Widths are metres with a floor
 * in device pixels, so a line 60 m away is still a crisp thread rather than nothing. The camera
 * position comes from `onBeforeRender` in the mesh's own frame, so this works whatever the game
 * group's scale (DESIGN §15.3) and needs no camera passed in. Flat shapes (zero width) keep their
 * vertex positions as given.
 *
 * The fragment shader shapes the glow across the strip from the interpolated `side` attribute: a
 * near-white core fading to the colour at the edges, alpha falling to zero at the rim. Colours are
 * linear (`linearRgb`), converted to the output colour space like any material's, and not tone
 * mapped, so a glow stays as bright as it was made; values above 1 are fine (bloom, later).
 */
import * as THREE from 'three';
import { SANE_GLSL } from '../render/shaders/sane';

const VERT = /* glsl */ `
attribute vec3 tangent;
attribute float side;
attribute float width;
attribute vec4 color;
uniform vec3 uCamera;
uniform float uPixel;
varying vec4 vColor;
varying float vSide;
void main() {
  vec3 p = position;
  if (width > 0.0) {
    vec3 toCam = uCamera - p;
    float dist = length(toCam);
    vec3 across = cross(tangent, toCam);
    float l = length(across);
    across = l > 1e-6 ? across / l : vec3(0.0, 1.0, 0.0);
    // Never thinner than a couple of device pixels at this distance.
    float w = max(width, uPixel * dist);
    p += across * side * w * 0.5;
  }
  vColor = color;
  vSide = side;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAG = /* glsl */ `
${SANE_GLSL}
uniform float uCore;
varying vec4 vColor;
varying float vSide;
void main() {
  float d = abs(vSide);
  float core = 1.0 - smoothstep(0.0, 0.5, d);
  float edge = 1.0 - smoothstep(0.35, 1.0, d);
  vec3 c = mix(vColor.rgb, vec3(1.0), core * uCore);
  gl_FragColor = sane(vec4(c, vColor.a * edge));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface RibbonOptions {
  name?: string;
  maxVertices?: number;
  /** How white the core of a ribbon is (0–1). */
  core?: number;
  /** Minimum width in device pixels. */
  minPixels?: number;
  additive?: boolean;
  renderOrder?: number;
}

/** sRGB hex → linear [r, g, b], the colour space the glow shaders take. */
export function linearRgb(hex: number): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

const RIBBON_ATTRIBUTES: readonly string[] = ['position', 'tangent', 'side', 'width', 'color'];

const camWorld = new THREE.Vector3();
const inv = new THREE.Matrix4();
const bufSize = new THREE.Vector2();

export class RibbonBatch {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;
  private readonly pos: Float32Array;
  private readonly tan: Float32Array;
  private readonly side: Float32Array;
  private readonly width: Float32Array;
  private readonly color: Float32Array;
  private readonly index: Uint16Array;
  private readonly max: number;
  private nv = 0;
  private ni = 0;
  private stripStart = 0;
  private readonly minPixels: number;

  constructor(o: RibbonOptions = {}) {
    this.max = Math.min(65535, o.maxVertices ?? 2048);
    this.minPixels = o.minPixels ?? 2;
    const n = this.max;
    this.pos = new Float32Array(n * 3);
    this.tan = new Float32Array(n * 3);
    this.side = new Float32Array(n);
    this.width = new Float32Array(n);
    this.color = new Float32Array(n * 4);
    this.index = new Uint16Array(n * 3);
    const g = new THREE.BufferGeometry();
    const dyn = <T extends THREE.BufferAttribute>(a: T): T => {
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    g.setAttribute('position', dyn(new THREE.BufferAttribute(this.pos, 3)));
    g.setAttribute('tangent', dyn(new THREE.BufferAttribute(this.tan, 3)));
    g.setAttribute('side', dyn(new THREE.BufferAttribute(this.side, 1)));
    g.setAttribute('width', dyn(new THREE.BufferAttribute(this.width, 1)));
    g.setAttribute('color', dyn(new THREE.BufferAttribute(this.color, 4)));
    g.setIndex(dyn(new THREE.BufferAttribute(this.index, 1)));
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      name: o.name ?? 'ribbons',
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uCamera: { value: new THREE.Vector3() }, uPixel: { value: 0.001 }, uCore: { value: o.core ?? 0.6 } },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = o.name ?? 'ribbons';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = o.renderOrder ?? 5;
    this.mesh.onBeforeRender = (renderer, _scene, camera) => this.beforeRender(renderer, camera);
  }

  begin(): void {
    this.nv = 0;
    this.ni = 0;
  }

  /** Room for `n` more vertices? */
  fits(n: number): boolean {
    return this.nv + n <= this.max && this.ni + n * 3 <= this.index.length;
  }

  /** Add a vertex; returns its index. */
  vertex(x: number, y: number, z: number, tx: number, ty: number, tz: number, side: number, width: number, r: number, g: number, b: number, a: number): number {
    const i = this.nv++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.tan[i * 3] = tx;
    this.tan[i * 3 + 1] = ty;
    this.tan[i * 3 + 2] = tz;
    this.side[i] = side;
    this.width[i] = width;
    this.color[i * 4] = r;
    this.color[i * 4 + 1] = g;
    this.color[i * 4 + 2] = b;
    this.color[i * 4 + 3] = a;
    return i;
  }

  tri(a: number, b: number, c: number): void {
    this.index[this.ni++] = a;
    this.index[this.ni++] = b;
    this.index[this.ni++] = c;
  }

  /** Start a camera-facing strip; add its points with `point`, then call `endStrip`. */
  beginStrip(): void {
    this.stripStart = this.nv;
  }

  /** Add a strip point: position, width (m) and colour. Tangents are filled in by `endStrip`. */
  point(x: number, y: number, z: number, width: number, r: number, g: number, b: number, a: number): void {
    if (!this.fits(2)) return;
    this.vertex(x, y, z, 0, 0, 0, -1, width, r, g, b, a);
    this.vertex(x, y, z, 0, 0, 0, 1, width, r, g, b, a);
  }

  /** Forget the strip: nothing of it will be seen. */
  dropStrip(): void {
    this.nv = this.stripStart;
  }

  /** Something to draw that nobody can see, for a program that has never been drawn with. */
  speck(at: THREE.Vector3): void {
    const a = this.vertex(at.x, at.y, at.z, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    this.tri(a, a, a);
  }

  /** Close the strip: tangents from the neighbouring points, and two triangles per segment. */
  endStrip(): void {
    const s = this.stripStart;
    const n = (this.nv - s) / 2;
    if (n < 2) {
      this.nv = s;
      return;
    }
    if (this.ni + (n - 1) * 6 > this.index.length) {
      this.nv = s;
      return;
    }
    const p = this.pos;
    for (let k = 0; k < n; k++) {
      const a = s + 2 * Math.max(0, k - 1);
      const b = s + 2 * Math.min(n - 1, k + 1);
      const tx = p[b * 3] - p[a * 3];
      const ty = p[b * 3 + 1] - p[a * 3 + 1];
      const tz = p[b * 3 + 2] - p[a * 3 + 2];
      for (let e = 0; e < 2; e++) {
        const v = s + 2 * k + e;
        this.tan[v * 3] = tx;
        this.tan[v * 3 + 1] = ty;
        this.tan[v * 3 + 2] = tz;
      }
      if (k > 0) {
        const v0 = s + 2 * (k - 1);
        const v1 = s + 2 * k;
        this.tri(v0, v0 + 1, v1);
        this.tri(v0 + 1, v1 + 1, v1);
      }
    }
  }

  /** Upload what was written since `begin`. */
  end(): void {
    const g = this.geometry;
    g.setDrawRange(0, this.ni);
    this.mesh.visible = this.ni > 0;
    if (this.ni === 0) return;
    for (const name of RIBBON_ATTRIBUTES) {
      const attr = g.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.nv * attr.itemSize);
      attr.needsUpdate = true;
    }
    const idx = g.index!;
    idx.clearUpdateRanges();
    idx.addUpdateRange(0, this.ni);
    idx.needsUpdate = true;
  }

  get vertexCount(): number {
    return this.nv;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }

  private beforeRender(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    camWorld.setFromMatrixPosition(camera.matrixWorld);
    inv.copy(this.mesh.matrixWorld).invert();
    const u = this.material.uniforms;
    (u.uCamera.value as THREE.Vector3).copy(camWorld).applyMatrix4(inv);
    // World size of one device pixel at unit distance, in the mesh's own units.
    renderer.getDrawingBufferSize(bufSize);
    // Distances are measured in the mesh's frame, so the game group's scale cancels out.
    const fov = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? (camera as THREE.PerspectiveCamera).fov : 60;
    u.uPixel.value = (this.minPixels * 2 * Math.tan(((fov * Math.PI) / 180) / 2)) / Math.max(1, bufSize.y);
  }
}
