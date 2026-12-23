/**
 * Speed lines (DESIGN §14): thin streaks at the edges of the screen from about 24 m/s, so that they come
 * with the bottom of a good swing and go with the top of it, radiating from the point the hero is heading
 * for, denser with each flow level. Drawn in clip space by the
 * vertex shader from a fixed set of seeded quads, so the CPU only sets a few uniforms per frame:
 * one draw call, nothing uploaded.
 */
import * as THREE from 'three';
import { SANE_GLSL } from '../render/shaders/sane';

export const MAX_SPEED_LINES = 72;

const VERT = /* glsl */ `
attribute vec4 seed;   // angle, phase, speed, length (all 0..1)
attribute vec2 corner; // x across (−1..1), y along (0..1)
attribute float index;
uniform float uTime;
uniform float uCount;
uniform float uIntensity;
uniform vec2 uFocus;
uniform float uAspect;
uniform float uPixel; // one device pixel in NDC (y)
uniform float uPunch; // a jolt: from nearer the middle, thicker
varying float vAlong;
varying float vFade;
void main() {
  if (index >= uCount || uIntensity <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen: culled
    return;
  }
  float angle = seed.x * 6.2831853;
  vec2 dir = vec2(cos(angle), sin(angle));
  // Radial distance from the focus, in aspect-corrected units: streaks fly outward and recycle,
  // and only live near the screen's edges.
  float t = fract(seed.y + uTime * (0.9 + 1.4 * seed.z));
  float r0 = 0.75 + 0.15 * seed.w - 0.3 * uPunch;
  float r = r0 + t * 1.1;
  float len = (0.12 + 0.3 * seed.w) * (0.6 + 0.6 * uIntensity);
  float rr = r + corner.y * len;
  vec2 p = uFocus * vec2(uAspect, 1.0) + dir * rr;
  vec2 across = vec2(-dir.y, dir.x) * corner.x * uPixel * (1.0 + 1.6 * seed.z) * (1.6 + 2.2 * uPunch);
  p += across;
  gl_Position = vec4(p.x / uAspect, p.y, 0.0, 1.0);
  vAlong = corner.y;
  // Fade in as a streak appears, out as it leaves.
  vFade = smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(0.7, 1.0, t));
}
`;

const FRAG = /* glsl */ `
${SANE_GLSL}
uniform float uIntensity;
uniform vec3 uColor;
varying float vAlong;
varying float vFade;
void main() {
  // Tapered at both ends, brightest at the head.
  float a = smoothstep(0.0, 0.35, vAlong) * (1.0 - smoothstep(0.75, 1.0, vAlong));
  gl_FragColor = sane(vec4(uColor, a * vFade * uIntensity * 0.7));
  #include <colorspace_fragment>
}
`;

export class SpeedLines {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;
  private time = 0;
  private intensity = 0;
  /** Override the speed-based intensity (sandbox and tests). */
  force: number | null = null;
  /** A jolt (a high five): how much of it is left, and where it came from (the game group's frame). */
  private jolt = 0;
  private readonly joltAt = new THREE.Vector3();
  private cold = true;
  private readonly dirView = new THREE.Vector3();
  private readonly bufSize = new THREE.Vector2();

  constructor(seed = 7) {
    const n = MAX_SPEED_LINES;
    const seeds = new Float32Array(n * 4 * 4);
    const corners = new Float32Array(n * 4 * 2);
    const index = new Float32Array(n * 4);
    const idx: number[] = [];
    let s = seed >>> 0;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < n; i++) {
      // Spread the angles evenly with jitter, so no side of the screen is bare.
      const a = (i + rnd() * 0.8) / n;
      const sd = [((a * 7.0) % 1 + 1) % 1, rnd(), rnd(), rnd()];
      const cs = [-1, 0, 1, 0, 1, 1, -1, 1];
      for (let k = 0; k < 4; k++) {
        seeds.set(sd, (i * 4 + k) * 4);
        corners[(i * 4 + k) * 2] = cs[k * 2];
        corners[(i * 4 + k) * 2 + 1] = cs[k * 2 + 1];
        index[i * 4 + k] = i;
      }
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const g = new THREE.BufferGeometry();
    // `position` is required by three; the shader ignores it.
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 4 * 3), 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    g.setAttribute('corner', new THREE.BufferAttribute(corners, 2));
    g.setAttribute('index', new THREE.BufferAttribute(index, 1));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      name: 'speed-lines',
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCount: { value: 0 },
        uIntensity: { value: 0 },
        uFocus: { value: new THREE.Vector2() },
        uAspect: { value: 2 },
        uPixel: { value: 0.003 },
        uPunch: { value: 0 },
        uColor: { value: new THREE.Color(0xf4f8ff) },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      // Streaks point every way round the focus, so half of them wind clockwise on screen.
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'speed-lines';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    this.mesh.visible = false;
    this.mesh.onAfterRender = () => {
      this.cold = false;
    };
    this.mesh.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(this.bufSize);
      this.material.uniforms.uPixel.value = 2 / Math.max(1, this.bufSize.y);
    };
  }

  /** The whole picture jolts away from a point (planet-local metres), for a fifth of a second. */
  punch(at: { x: number; y: number; z: number }, strength: number): void {
    this.jolt = Math.max(this.jolt, Math.min(1, strength));
    this.joltAt.set(at.x, at.y, at.z);
  }

  /**
   * `speed` in m/s, `worldDir` the unit velocity in world (scene) axes, `flowLevel` 0–3. `reduce`
   * thins and dims the lines (the reduce-motion setting). `frame` places the game group in the world.
   */
  update(camera: THREE.PerspectiveCamera, worldDir: THREE.Vector3, speed: number, flowLevel: number, reduce: boolean, dt: number, frame?: THREE.Matrix4): void {
    this.time += dt * (1 + 1.5 * this.jolt);
    const want = (this.force ?? smoothstep(22, 36, speed)) * (reduce ? 0.4 : 1);
    this.intensity += (want - this.intensity) * Math.min(1, dt * 5);
    this.jolt = Math.max(0, this.jolt - dt * 4.2);
    const u = this.material.uniforms;
    u.uTime.value = this.time;
    u.uIntensity.value = Math.min(1.2, this.intensity + this.jolt);
    u.uPunch.value = this.jolt;
    const count = (18 + 14 * flowLevel + 54 * this.jolt) * (reduce ? 0.4 : 1);
    u.uCount.value = Math.min(MAX_SPEED_LINES, Math.round(count));
    u.uAspect.value = camera.aspect;
    // The vanishing point of the velocity: its direction in view space, projected.
    this.dirView.copy(worldDir).transformDirection(camera.matrixWorldInverse);
    const focus = u.uFocus.value as THREE.Vector2;
    if (this.dirView.z < -1e-3) {
      const e = camera.projectionMatrix.elements;
      const fx = (e[0] * this.dirView.x) / -this.dirView.z;
      const fy = (e[5] * this.dirView.y) / -this.dirView.z;
      focus.set(Math.max(-0.6, Math.min(0.6, fx)), Math.max(-0.6, Math.min(0.6, fy)));
    } else focus.set(0, 0);
    if (this.jolt > 0 && frame) {
      this.dirView.copy(this.joltAt).applyMatrix4(frame).applyMatrix4(camera.matrixWorldInverse);
      if (this.dirView.z < 0) {
        this.dirView.applyMatrix4(camera.projectionMatrix);
        const w = Math.min(1, this.jolt * 2);
        focus.set(focus.x + (clamp1(this.dirView.x) - focus.x) * w, focus.y + (clamp1(this.dirView.y) - focus.y) * w);
      }
    }
    // (Drawn once with nothing in it, so that its program is ready when it is wanted.)
    this.mesh.visible = this.intensity + this.jolt > 0.01 || this.cold;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

function clamp1(x: number): number {
  return Math.min(0.85, Math.max(-0.85, x));
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
