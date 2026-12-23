/**
 * What the car leaves on the ground: rubber where it slid, tracks where it was soft, the shade it stands
 * in, and by night the light of its own headlamps on the road ahead. One draw call for all of it.
 *
 * A mark is written once, a short piece at a time, into a ring of them, and fades by the clock in the
 * shader; only the piece under each wheel is rewritten as the wheel rolls on. The light is a small sheet
 * laid over the ground, written every frame it is there. The shade takes the place of the first piece: it
 * is the last hand's breadth of dark, round the tyres and under the sills, that no shadow map and no
 * screen of half the size can draw, and without it a car hangs a little over any road.
 *
 * Marks only darken what is under them, so they are right on any road at any hour.
 */
import * as THREE from 'three';
import { SANE_GLSL } from '../render/shaders/sane';

/** (The first is the car's shade.) */
const PIECES = 420;
/** The sheet of light ahead: pieces across and along. */
const ACROSS = 6;
const ALONG = 12;
const SHEET = (ACROSS + 1) * (ALONG + 1);
const VERTS = PIECES * 4 + SHEET;
/** How long a mark stays (s). */
const STAYS = 16;
/** A new piece every so far (m). */
const STEP = 0.24;
const LIFT = 0.014;
/** How far the shade's sheet reaches from the car's middle (m): across, along. */
const SHADE = { x: 1.15, z: 1.85 } as const;

const VERTEX = /* glsl */ `
attribute vec4 mark;   // across −1…1, when it was made, how dark, 0; the light: across, along, 0, 1; the shade: x, z, 0, 2
varying vec4 vMark;
varying float vAge;
varying float vRun;
uniform float uNow;
void main() {
  vMark = mark;
  vAge = uNow - mark.y;
  vRun = dot(position, vec3(3.1, 4.7, 3.7));
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // A finger's width toward the eye, so that no road paint fights it.
  float unit = length(modelViewMatrix[0].xyz);
  mv.xyz *= 1.0 - 0.02 * unit / max(length(mv.xyz), 1e-9);
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
${SANE_GLSL}
varying vec4 vMark;
varying float vAge;
varying float vRun;
uniform vec3 uBeams;
uniform vec4 uShade; // how dark, how high the car is over the ground, how far out and how large its wheels are
void main() {
  if (vMark.w > 1.5) {
    // The sky its belly hides from the ground, as a board of its size and height would, and the tyres' own
    // corner with the road: dark where they touch and gone a hand further on.
    vec2 q = abs(vMark.xy);
    float h = 0.19 + uShade.y;
    vec2 a = (q + vec2(0.6, 1.16)) / h, b = (q - vec2(0.6, 1.16)) / h;
    vec2 under = 0.5 * (a / sqrt(1.0 + a * a) - b / sqrt(1.0 + b * b));
    vec2 o = max(abs(q - vec2(uShade.z, 0.775)) - vec2(0.115, 0.05) * uShade.w, 0.0);
    float foot = exp(-length(o * vec2(12.0, 7.0)) - 9.0 * uShade.y);
    float dark = 1.0 - (1.0 - 0.5 * under.x * under.y) * (1.0 - 0.62 * foot);
    vec2 edge = 1.0 - smoothstep(vec2(0.8), vec2(1.0), q / vec2(${SHADE.x.toFixed(2)}, ${SHADE.z.toFixed(2)}));
    gl_FragColor = sane(vec4(0.0, 0.0, 0.0, dark * uShade.x * edge.x * edge.y));
    return;
  }
  if (vMark.w > 0.5) {
    // Two lamps' light that widens and runs together: u across, v from the bumper to where it gives up.
    // Brightest well ahead, where a driver wants it and where the camera behind the car sees it.
    float u = vMark.x, v = vMark.y;
    float w = mix(0.17, 0.62, v);
    float c = mix(0.3, 0.14, v);
    vec2 d = vec2(u - c, u + c) / w;
    float f = dot(exp(-d * d * 2.2), vec2(0.62)) * smoothstep(0.0, 0.1, v) * (0.55 + 0.75 * smoothstep(0.1, 0.42, v)) * (1.0 - smoothstep(0.42, 1.0, v));
    f *= 1.0 - smoothstep(0.7, 1.0, abs(u));
    gl_FragColor = sane(vec4(uBeams * f, 0.0));
    return;
  }
  float x = abs(vMark.x);
  // Darker at the shoulders of the tyre than under its middle, streaked along the way.
  float a = (1.0 - smoothstep(0.7, 1.0, x)) * (0.72 + 0.28 * smoothstep(0.25, 0.7, x));
  a *= 0.86 + 0.14 * sin(vMark.x * 13.0) * sin(vRun * 2.0);
  a *= vMark.z * (1.0 - smoothstep(${(STAYS * 0.45).toFixed(1)}, ${STAYS.toFixed(1)}, vAge));
  gl_FragColor = sane(vec4(0.0, 0.0, 0.0, a));
}
`;

interface Wheel {
  down: boolean;
  piece: number;
  /** The near edge of the piece being drawn: its two corners, and how dark it was there. */
  readonly a: THREE.Vector3;
  readonly b: THREE.Vector3;
  dark: number;
}

const side = new THREE.Vector3();
const fwd = new THREE.Vector3();
const p = new THREE.Vector3();

export class GroundMarks {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(VERTS * 3);
  private readonly mark = new Float32Array(VERTS * 4);
  private readonly wheels: Wheel[] = [];
  private readonly ranges = [{ start: 0, count: 0 }, { start: 0, count: 0 }, { start: 0, count: 0 }, { start: 0, count: 0 }];
  private head = 1;
  private used = 1;
  private now = 0;
  private last = -1e6;
  private from = PIECES;
  private to = -1;
  private lit = false;
  private shaded = false;
  private cold = true;

  constructor() {
    const g = this.geometry;
    const mark = new THREE.BufferAttribute(this.mark, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('mark', mark);
    // (Frames may go by undrawn: what was written in them waits for the one that is.)
    mark.onUpload(() => {
      this.from = PIECES;
      this.to = -1;
    });
    const idx = new Uint16Array(PIECES * 6 + ACROSS * ALONG * 6);
    let n = 0;
    // The sheet first, so that both can be drawn in one stretch: it, and as many pieces as there are.
    const s = PIECES * 4;
    for (let j = 0; j < ALONG; j++) {
      for (let i = 0; i < ACROSS; i++) {
        const a = s + j * (ACROSS + 1) + i;
        idx.set([a, a + 1, a + ACROSS + 2, a, a + ACROSS + 2, a + ACROSS + 1], n);
        n += 6;
      }
    }
    for (let i = 0; i < PIECES; i++) {
      const a = i * 4;
      idx.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], n);
      n += 6;
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    for (let j = 0; j <= ALONG; j++) for (let i = 0; i <= ACROSS; i++) this.mark.set([(i / ACROSS) * 2 - 1, j / ALONG, 0, 1], (s + j * (ACROSS + 1) + i) * 4);
    for (let i = 0; i < 4; i++) this.mark.set([i % 2 === 0 ? SHADE.x : -SHADE.x, i < 2 ? SHADE.z : -SHADE.z, 0, 2], i * 4);
    this.material = new THREE.ShaderMaterial({
      name: 'tyre-marks',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uNow: { value: 0 }, uBeams: { value: new THREE.Color(0, 0, 0) }, uShade: { value: new THREE.Vector4(0, 0, 0.6, 1) } },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      // What is under a mark keeps its share of fill light (render/litMaterial.ts).
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'tyre-marks';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.onAfterRender = () => {
      this.cold = false;
    };
    for (let i = 0; i < 4; i++) this.wheels.push({ down: false, piece: -1, a: new THREE.Vector3(), b: new THREE.Vector3(), dark: 0 });
  }

  /**
   * Wheel `i` presses on the ground at `at` (its contact patch): `normal` the ground's, `forward` the way it
   * travels, `wide` its half-width (m), `dark` 0…1 how much of a mark it leaves; 0 lifts the pen.
   */
  press(i: number, at: THREE.Vector3, normal: THREE.Vector3, forward: THREE.Vector3, wide: number, dark: number): void {
    const w = this.wheels[i];
    if (!(dark > 0.02)) {
      w.down = false;
      return;
    }
    side.crossVectors(normal, forward);
    if (side.lengthSq() < 1e-8) return;
    side.normalize().multiplyScalar(wide);
    p.copy(at).addScaledVector(normal, LIFT);
    if (!w.down) {
      w.down = true;
      w.piece = -1;
      w.a.copy(p).add(side);
      w.b.copy(p).sub(side);
      w.dark = 0;
      return;
    }
    const gone = fwd.copy(p).sub(side).distanceTo(w.b);
    // It was picked up and put down somewhere else.
    if (gone > 3) {
      w.down = false;
      return;
    }
    if (gone < 0.02) return;
    if (w.piece < 0) {
      w.piece = this.head;
      this.head = this.head + 1 < PIECES ? this.head + 1 : 1;
      this.used = Math.max(this.used, w.piece + 1);
      this.corner(w.piece * 4, w.a, 1, w.dark);
      this.corner(w.piece * 4 + 1, w.b, -1, w.dark);
    }
    this.corner(w.piece * 4 + 2, fwd.copy(p).add(side), 1, dark);
    this.corner(w.piece * 4 + 3, fwd.copy(p).sub(side), -1, dark);
    this.touch(w.piece);
    if (gone >= STEP) {
      w.a.copy(p).add(side);
      w.b.copy(p).sub(side);
      w.dark = dark;
      w.piece = -1;
    }
    this.last = this.now;
  }

  /**
   * The headlamps on the road: `bright` 0 (off) … 1, from the front wheels' ground point `at` along
   * `forward`. `radius`: how far the ground is from the middle of the world, so the sheet follows its curve
   * (0: flat, y up).
   */
  beams(bright: number, at: THREE.Vector3, normal: THREE.Vector3, forward: THREE.Vector3, radius: number): void {
    this.lit = bright > 0.01;
    (this.material.uniforms.uBeams.value as THREE.Color).setRGB(0.44 * bright, 0.36 * bright, 0.22 * bright);
    if (!this.lit) return;
    side.crossVectors(normal, forward).normalize();
    for (let j = 0; j <= ALONG; j++) {
      const v = j / ALONG;
      const far = 0.5 + 25 * v * (0.4 + 0.6 * v);
      const wide = 0.95 + 4.4 * v;
      for (let i = 0; i <= ACROSS; i++) {
        const u = (i / ACROSS) * 2 - 1;
        // (Across is to the car's left where the shader's u grows.)
        p.copy(at).addScaledVector(forward, far).addScaledVector(side, u * wide).addScaledVector(normal, LIFT);
        if (radius > 0) p.setLength(radius + LIFT + 0.004);
        const k = (PIECES * 4 + j * (ACROSS + 1) + i) * 3;
        this.pos[k] = p.x;
        this.pos[k + 1] = p.y;
        this.pos[k + 2] = p.z;
      }
    }
  }

  /**
   * The shade the car stands in: `dark` 0 (none) … 1, round `at` (the ground under the car's middle), along
   * `forward`. `high`: how far off the ground its wheels are (m), `out` how far from its middle, `size` how
   * large beside the usual ones.
   */
  shade(dark: number, at: THREE.Vector3, normal: THREE.Vector3, forward: THREE.Vector3, high: number, out: number, size: number): void {
    side.crossVectors(normal, forward);
    this.shaded = dark > 0.01 && side.lengthSq() > 1e-8;
    if (!this.shaded) return;
    side.normalize();
    fwd.crossVectors(side, normal).normalize();
    (this.material.uniforms.uShade.value as THREE.Vector4).set(dark, Math.max(0, high), out, size);
    for (let i = 0; i < 4; i++) {
      p.copy(at).addScaledVector(normal, LIFT).addScaledVector(side, i % 2 === 0 ? SHADE.x : -SHADE.x).addScaledVector(fwd, i < 2 ? SHADE.z : -SHADE.z);
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
    }
  }

  clear(): void {
    this.head = this.used = 1;
    this.last = -1e6;
    for (const w of this.wheels) w.down = false;
  }

  update(dt: number): void {
    this.now += dt;
    // Nothing left to see: start over, clock and all, unless a wheel is drawing.
    if (this.used > 1 && this.now - this.last > STAYS) this.clear();
    if (this.used === 1 && this.now > 60) this.now = 0;
    const { uNow, uShade } = this.material.uniforms;
    uNow.value = this.now;
    if (!this.shaded) (uShade.value as THREE.Vector4).x = 0;
    this.mesh.visible = this.used > 1 || this.lit || this.shaded || this.cold;
    const sheet = ACROSS * ALONG * 6;
    this.geometry.setDrawRange(this.lit ? 0 : sheet, (this.lit ? sheet : 0) + this.used * 6);
    this.upload();
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }

  private corner(i: number, at: THREE.Vector3, u: number, dark: number): void {
    this.pos[i * 3] = at.x;
    this.pos[i * 3 + 1] = at.y;
    this.pos[i * 3 + 2] = at.z;
    this.mark[i * 4] = u;
    this.mark[i * 4 + 1] = this.now;
    this.mark[i * 4 + 2] = dark;
    this.mark[i * 4 + 3] = 0;
  }

  private touch(piece: number): void {
    this.from = Math.min(this.from, piece);
    this.to = Math.max(this.to, piece);
  }

  /** The pieces written since the last upload (a stretch that spans them all), the shade, and the sheet while it is lit. */
  private upload(): void {
    const { ranges } = this;
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const mark = this.geometry.getAttribute('mark') as THREE.BufferAttribute;
    if (this.to < 0 && !this.lit && !this.shaded) return;
    pos.updateRanges.length = 0;
    if (this.to >= 0) {
      const a = this.from * 4;
      const n = (this.to - this.from + 1) * 4;
      mark.updateRanges.length = 0;
      range(pos, ranges[0], a * 3, n * 3);
      range(mark, ranges[1], a * 4, n * 4);
      mark.needsUpdate = true;
    }
    if (this.lit) range(pos, ranges[2], PIECES * 4 * 3, SHEET * 3);
    if (this.shaded) range(pos, ranges[3], 0, 4 * 3);
    pos.needsUpdate = true;
  }
}

function range(a: THREE.BufferAttribute, r: { start: number; count: number }, start: number, count: number): void {
  r.start = start;
  r.count = count;
  a.updateRanges.push(r);
}
