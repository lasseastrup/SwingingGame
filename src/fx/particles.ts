/**
 * Instanced particles (DESIGN §14): dust on landings and wall-runs, spray on water, sparks where a
 * line lands, a puff for a fizzled press, and motes in the air at speed. Every particle is a
 * camera-facing soft quad, optionally stretched along a velocity; all of them are one instanced
 * draw call. Simulated on the CPU with gravity toward the planet's centre and linear drag; only the
 * live range of the instance buffers is uploaded each frame.
 *
 * The chase camera runs a few metres behind the hero, through the air the hero has just left, so
 * whatever the hero kicks up drifts toward the lens. Two guards keep a particle from ever filling
 * the view: it fades out as it comes nearer the camera than `nearFade` (set each frame from how
 * far away the hero is, so what lies between the two goes first), and its size on screen is capped.
 */
import * as THREE from 'three';

export const MAX_PARTICLES = 384;

const VERT = /* glsl */ `
attribute vec2 corner;
attribute vec3 iPos;
attribute vec3 iStretch;
attribute float iSize;
attribute vec4 iColor;
uniform vec2 uNearFade;
uniform float uMaxSize;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  // Sizes are metres in the particle's own frame: scale them like the frame is scaled.
  float unit = length(modelViewMatrix[0].xyz);
  float dist = -mv.z / max(unit, 1e-9);
  // Never more than uMaxSize of its distance across (an angular cap), however near it drifts.
  float size = min(iSize, uMaxSize * max(dist, 0.0));
  vec2 sv = (modelViewMatrix * vec4(iStretch, 0.0)).xy / max(unit, 1e-9);
  float sl = length(sv);
  vec2 ax = sl > 1e-4 ? sv / sl : vec2(1.0, 0.0);
  vec2 ay = vec2(-ax.y, ax.x);
  float along = size + sl;
  mv.xy += (ax * corner.x * along + ay * corner.y * size) * unit;
  gl_Position = projectionMatrix * mv;
  vUv = corner;
  vColor = iColor;
  vColor.a *= smoothstep(uNearFade.x, uNearFade.y, dist);
}
`;

const FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vColor;
void main() {
  float r2 = dot(vUv, vUv);
  float a = 1.0 - smoothstep(0.0, 1.0, r2);
  gl_FragColor = vec4(vColor.rgb, vColor.a * a * a);
  #include <colorspace_fragment>
}
`;

export interface Spawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Start and end size (m, half-width). */
  size0: number;
  size1: number;
  life: number;
  /** Linear colour and peak alpha. */
  r: number;
  g: number;
  b: number;
  a: number;
  /** Acceleration toward the planet's centre (m/s²; negative rises). */
  gravity: number;
  /** Linear drag (1/s). */
  drag: number;
  /** How much the quad stretches along its velocity (s: the streak is velocity × this long). */
  stretch: number;
  /** A fixed streak vector instead of the velocity (motes that hang in the air but streak past). */
  sx?: number;
  sy?: number;
  sz?: number;
}

export class Particles {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly iPos: Float32Array;
  private readonly iStretch: Float32Array;
  private readonly iSize: Float32Array;
  private readonly iColor: Float32Array;
  // Simulation state, structure of arrays.
  private readonly p = new Float32Array(MAX_PARTICLES * 3);
  private readonly v = new Float32Array(MAX_PARTICLES * 3);
  private readonly fixedStreak = new Float32Array(MAX_PARTICLES * 3);
  private readonly hasFixed = new Uint8Array(MAX_PARTICLES);
  private readonly age = new Float32Array(MAX_PARTICLES);
  private readonly life = new Float32Array(MAX_PARTICLES);
  private readonly size0 = new Float32Array(MAX_PARTICLES);
  private readonly size1 = new Float32Array(MAX_PARTICLES);
  private readonly rgba = new Float32Array(MAX_PARTICLES * 4);
  private readonly grav = new Float32Array(MAX_PARTICLES);
  private readonly drag = new Float32Array(MAX_PARTICLES);
  private readonly stretch = new Float32Array(MAX_PARTICLES);
  private n = 0;
  /** Spawns are thinned by this factor (reduce motion). */
  density = 1;
  /** Particles nearer the camera than x metres are gone, beyond y fully there (see the header). */
  readonly nearFade: THREE.Vector2;
  private skip = 0;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    g.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.iPos = new Float32Array(MAX_PARTICLES * 3);
    this.iStretch = new Float32Array(MAX_PARTICLES * 3);
    this.iSize = new Float32Array(MAX_PARTICLES);
    this.iColor = new Float32Array(MAX_PARTICLES * 4);
    const inst = (a: Float32Array, n: number) => new THREE.InstancedBufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', inst(this.iPos, 3));
    g.setAttribute('iStretch', inst(this.iStretch, 3));
    g.setAttribute('iSize', inst(this.iSize, 1));
    g.setAttribute('iColor', inst(this.iColor, 4));
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      name: 'particles',
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uNearFade: { value: new THREE.Vector2(1.2, 2.5) },
        // At most about 7° across: at the feet of a hero 7 m away, under a metre.
        uMaxSize: { value: 0.06 },
      },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.nearFade = this.material.uniforms.uNearFade.value as THREE.Vector2;
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'particles';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  get count(): number {
    return this.n;
  }

  spawn(s: Spawn): void {
    // Thinning for reduce motion: keep every k-th spawn.
    if (this.density < 1) {
      this.skip += this.density;
      if (this.skip < 1) return;
      this.skip -= 1;
    }
    if (this.n >= MAX_PARTICLES) return;
    const i = this.n++;
    this.p[i * 3] = s.x;
    this.p[i * 3 + 1] = s.y;
    this.p[i * 3 + 2] = s.z;
    this.v[i * 3] = s.vx;
    this.v[i * 3 + 1] = s.vy;
    this.v[i * 3 + 2] = s.vz;
    const fixed = s.sx !== undefined;
    this.hasFixed[i] = fixed ? 1 : 0;
    this.fixedStreak[i * 3] = s.sx ?? 0;
    this.fixedStreak[i * 3 + 1] = s.sy ?? 0;
    this.fixedStreak[i * 3 + 2] = s.sz ?? 0;
    this.age[i] = 0;
    this.life[i] = Math.max(0.05, s.life);
    this.size0[i] = s.size0;
    this.size1[i] = s.size1;
    this.rgba[i * 4] = s.r;
    this.rgba[i * 4 + 1] = s.g;
    this.rgba[i * 4 + 2] = s.b;
    this.rgba[i * 4 + 3] = s.a;
    this.grav[i] = s.gravity;
    this.drag[i] = s.drag;
    this.stretch[i] = s.stretch;
  }

  clear(): void {
    this.n = 0;
    this.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.n) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.kill(i);
        continue;
      }
      const k = i * 3;
      const px = this.p[k], py = this.p[k + 1], pz = this.p[k + 2];
      const r = Math.hypot(px, py, pz) || 1;
      const g = this.grav[i] * dt;
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.v[k] = (this.v[k] - (px / r) * g) * d;
      this.v[k + 1] = (this.v[k + 1] - (py / r) * g) * d;
      this.v[k + 2] = (this.v[k + 2] - (pz / r) * g) * d;
      this.p[k] += this.v[k] * dt;
      this.p[k + 1] += this.v[k + 1] * dt;
      this.p[k + 2] += this.v[k + 2] * dt;
      // Write the instance.
      const t = this.age[i] / this.life[i];
      const fade = Math.min(1, t / 0.12) * (1 - smooth01((t - 0.55) / 0.45));
      this.iPos[k] = this.p[k];
      this.iPos[k + 1] = this.p[k + 1];
      this.iPos[k + 2] = this.p[k + 2];
      const st = this.stretch[i];
      if (this.hasFixed[i]) {
        this.iStretch[k] = this.fixedStreak[k] * st;
        this.iStretch[k + 1] = this.fixedStreak[k + 1] * st;
        this.iStretch[k + 2] = this.fixedStreak[k + 2] * st;
      } else {
        this.iStretch[k] = this.v[k] * st;
        this.iStretch[k + 1] = this.v[k + 1] * st;
        this.iStretch[k + 2] = this.v[k + 2] * st;
      }
      this.iSize[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * t;
      this.iColor[i * 4] = this.rgba[i * 4];
      this.iColor[i * 4 + 1] = this.rgba[i * 4 + 1];
      this.iColor[i * 4 + 2] = this.rgba[i * 4 + 2];
      this.iColor[i * 4 + 3] = this.rgba[i * 4 + 3] * fade;
      i++;
    }
    const g = this.geometry;
    g.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n === 0) return;
    for (const [name, size] of INSTANCE_ATTRIBUTES) {
      const a = g.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * size);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }

  /** Remove particle i by moving the last one into its slot. */
  private kill(i: number): void {
    const j = --this.n;
    if (i === j) return;
    copy3(this.p, i, j);
    copy3(this.v, i, j);
    copy3(this.fixedStreak, i, j);
    this.age[i] = this.age[j];
    this.life[i] = this.life[j];
    this.size0[i] = this.size0[j];
    this.size1[i] = this.size1[j];
    this.grav[i] = this.grav[j];
    this.drag[i] = this.drag[j];
    this.stretch[i] = this.stretch[j];
    this.hasFixed[i] = this.hasFixed[j];
    for (let c = 0; c < 4; c++) this.rgba[i * 4 + c] = this.rgba[j * 4 + c];
  }
}

const INSTANCE_ATTRIBUTES: ReadonlyArray<readonly [string, number]> = [
  ['iPos', 3],
  ['iStretch', 3],
  ['iSize', 1],
  ['iColor', 4],
];

function copy3(a: Float32Array, i: number, j: number): void {
  a[i * 3] = a[j * 3];
  a[i * 3 + 1] = a[j * 3 + 1];
  a[i * 3 + 2] = a[j * 3 + 2];
}

function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
