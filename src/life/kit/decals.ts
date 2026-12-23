/**
 * Soft marks on the ground under and in front of things: the shade a car stands in, the pool of light
 * its headlights lay on the road, the red behind it. One draw call for all of a system's marks; they
 * are written anew every frame, so whoever moves needs no bookkeeping.
 *
 * Marks darken or add light and never write depth. Each is a small sheet bent to the ground's curve,
 * three centimetres up, pulled towards the camera a little more so that no road marking fights it.
 */
import * as THREE from 'three';
import { SANE_GLSL } from '../../render/shaders/sane';

/** What a mark looks like: a box's shade, a round thing's shade, headlights, a glow. */
export const MARK = { box: 0, round: 1, beams: 2, glow: 3 } as const;

const FLOATS = 16;
const COLUMNS = 2;
const ROWS = 5;
const LIFT = 0.032;

const VERTEX = /* glsl */ `
attribute vec4 mPlace;
attribute vec4 mSide;
attribute vec4 mFore;
attribute vec4 mInk;
varying vec2 vAt;
varying vec4 vInk;
varying float vKind;
void main() {
  vAt = position.xy;
  vInk = mInk;
  vKind = mPlace.w;
  vec3 p = mPlace.xyz + mSide.xyz * position.x + mFore.xyz * position.y;
  // As high above the ground at its corners as in its middle: the ground curves away under it.
  p *= length(mPlace.xyz) / length(p);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAGMENT = /* glsl */ `
${SANE_GLSL}
varying vec2 vAt;
varying vec4 vInk;
varying float vKind;
void main() {
  vec2 a = abs(vAt);
  float f;
  if (vKind < 0.5) f = (1.0 - smoothstep(0.42, 1.0, a.x)) * (1.0 - smoothstep(0.7, 1.0, a.y));
  else if (vKind < 1.5) f = 1.0 - smoothstep(0.25, 1.0, length(vAt));
  else if (vKind < 2.5) {
    // Two beams that widen and run together: v 0 at the bumper, 1 where they give up.
    float v = vAt.y * 0.5 + 0.5;
    float w = mix(0.2, 0.62, v);
    float c = mix(0.36, 0.16, v);
    vec2 u = (vec2(vAt.x - c, vAt.x + c)) / w;
    f = dot(exp(-u * u * 2.4), vec2(0.62)) * smoothstep(0.0, 0.1, v) * (1.0 - v) * (1.0 - v) * (1.0 - smoothstep(0.82, 1.0, a.x));
  } else {
    float d = 1.0 - min(1.0, length(vAt));
    f = d * d;
  }
  gl_FragColor = sane(vInk * f);
}`;

export class Decals extends THREE.Mesh {
  private readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly capacity: number;
  private readonly instanced: THREE.InstancedBufferGeometry;
  private used = 0;

  constructor(name: string, capacity: number) {
    const g = new THREE.InstancedBufferGeometry();
    const p: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLUMNS; i++) p.push((i / COLUMNS) * 2 - 1, (j / ROWS) * 2 - 1, 0);
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLUMNS; i++) {
        const a = j * (COLUMNS + 1) + i;
        idx.push(a, a + COLUMNS + 2, a + 1, a, a + COLUMNS + 1, a + COLUMNS + 2);
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(idx);
    const data = new Float32Array(capacity * FLOATS);
    const buffer = new THREE.InstancedInterleavedBuffer(data, FLOATS);
    buffer.setUsage(THREE.DynamicDrawUsage);
    ['mPlace', 'mSide', 'mFore', 'mInk'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
    g.instanceCount = 0;
    super(
      g,
      new THREE.ShaderMaterial({
        name: 'ground-marks',
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        // Whichever side a caller measures to, left or right: a mark has no back.
        side: THREE.DoubleSide,
        forceSinglePass: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -8,
      }),
    );
    this.name = name;
    this.data = data;
    this.buffer = buffer;
    this.capacity = capacity;
    this.instanced = g;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
    this.userData.castShadow = false;
    this.renderOrder = 1;
    this.raycast = () => {};
  }

  /** Before the frame's marks. */
  begin(): void {
    this.used = 0;
  }

  /**
   * A mark centred at (x, y, z) on the ground, reaching `hx` to either side along the unit vector
   * (sx, sy, sz) and `hz` along (fx, fy, fz). Light is added (r, g, b); `dark` takes away.
   */
  mark(kind: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, fx: number, fy: number, fz: number, hx: number, hz: number, r: number, g: number, b: number, dark: number): void {
    if (this.used >= this.capacity) return;
    const d = this.data;
    const i = this.used++ * FLOATS;
    const k = 1 + LIFT / Math.sqrt(x * x + y * y + z * z);
    d[i] = x * k;
    d[i + 1] = y * k;
    d[i + 2] = z * k;
    d[i + 3] = kind;
    d[i + 4] = sx * hx;
    d[i + 5] = sy * hx;
    d[i + 6] = sz * hx;
    d[i + 8] = fx * hz;
    d[i + 9] = fy * hz;
    d[i + 10] = fz * hz;
    d[i + 12] = r;
    d[i + 13] = g;
    d[i + 14] = b;
    d[i + 15] = dark;
  }

  commit(): void {
    this.instanced.instanceCount = this.used;
    // With none the mesh is left out altogether; the first one brings it back.
    this.visible = this.used > 0;
    if (this.used === 0) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.used * FLOATS);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.material as THREE.Material).dispose();
  }
}
