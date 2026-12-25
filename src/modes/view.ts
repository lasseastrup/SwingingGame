/**
 * What the running mode puts in the world (DESIGN §14): sparks as glowing, bobbing orbs, rings as
 * glowing hoops (the next one brighter, with an arrow toward the one after), the start line, the
 * Lap's start and finish gate and the Summit's goal round the Needle's tip.
 *
 * Four draw calls at most, whatever the mode: one instanced mesh of sparks, one of rings (the
 * Summit's goal is a ring too), one arrow and one mesh for the line and its posts. Everything is in
 * planet-local metres: add `root` to the game group. The shaders write linear colour above 1 and are
 * not tone mapped, so the planet renderer's bloom makes them glow; with no bloom they read as bright.
 *
 *   const view = new ModesView(content);
 *   gameGroup.add(view.root);
 *   view.setMode(mode);                       // whenever the mode changes (or null for none)
 *   for (const e of events) view.onEvent(e);  // collect and ringPassed pop their spark or ring; a missed one goes red
 *   view.update(dt);                          // every frame
 *
 * A frame writes a few uniforms and nothing else; instance data changes only when a spark is
 * collected or a ring passed or missed.
 */
import * as THREE from 'three';
import type { GameEvent } from '../contracts/game';
import type { Vec3 } from '../contracts/world';
import { SANE_GLSL } from '../render/shaders/sane';
import type { CityContent, Course, Spark } from '../world/content/types';
import { ChallengeMode } from './challenge';
import { FreeSwingMode } from './free';

/** Linear colours (values above 1 bloom). */
const SPARK_CORE = new THREE.Vector3(2.6, 2.1, 0.95);
const SPARK_RIM = new THREE.Vector3(2.0, 0.55, 0.05);
const RING_NEXT = new THREE.Vector3(0.75, 2.4, 2.8);
const RING_LATER = new THREE.Vector3(0.25, 0.75, 0.95);
const RING_LOST = new THREE.Vector3(2.4, 0.4, 0.22);
const LINE = new THREE.Vector3(2.4, 2.1, 1.2);

/** Seconds a collected spark or a passed ring takes to pop, and a missed ring to be gone. */
const POP = 0.35;
/**
 * A spark is never drawn smaller than the first of these angles (rad), so it reads from far off, nor larger than the
 * second: the camera comes along behind the hero, right through where the spark was.
 */
const SPARK_MIN_ANGLE = 0.008;
const SPARK_MAX_ANGLE = 0.12;
const SPARK_SIZE = 0.7;

type Mode = FreeSwingMode | ChallengeMode | null;

export class ModesView {
  readonly root = new THREE.Group();
  private readonly sparks: SparkMesh;
  private readonly rings: RingMesh;
  private readonly arrow: THREE.Mesh;
  private readonly arrowMaterial: THREE.ShaderMaterial;
  private line: THREE.Mesh | null = null;
  private readonly lineMaterial: THREE.ShaderMaterial;
  private mode: Mode = null;
  private time = 0;
  /** The ring index the arrow and highlight show. */
  private shownNext = -1;

  constructor(content: Pick<CityContent, 'sparks'>) {
    this.root.name = 'modes';
    this.sparks = new SparkMesh(content.sparks);
    this.rings = new RingMesh(32);
    this.root.add(this.sparks.mesh, this.rings.mesh);
    this.arrowMaterial = new THREE.ShaderMaterial({
      name: 'modes-arrow',
      vertexShader: ARROW_VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uOrigin: { value: new THREE.Vector3() },
        uDir: { value: new THREE.Vector3(1, 0, 0) },
        uCore: { value: RING_NEXT },
        uRim: { value: RING_NEXT },
        uRimPower: { value: 1.5 },
      },
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.arrow = new THREE.Mesh(arrowGeometry(), this.arrowMaterial);
    this.arrow.name = 'modes-arrow';
    this.arrow.frustumCulled = false;
    this.arrow.visible = false;
    this.root.add(this.arrow);
    this.lineMaterial = glowMaterial('modes-line', LINE, LINE.clone().multiplyScalar(0.5));
    this.setMode(null);
  }

  /** Show what `mode` needs: Free Swing's sparks, or a challenge's rings, line and goal. */
  setMode(mode: Mode): void {
    this.mode = mode;
    this.sparks.mesh.visible = mode instanceof FreeSwingMode;
    if (mode instanceof FreeSwingMode) this.sparks.sync(mode);
    this.rings.clear();
    this.shownNext = -1;
    if (this.line) {
      this.root.remove(this.line);
      this.line.geometry.dispose();
      this.line = null;
    }
    if (mode instanceof ChallengeMode) {
      const c = mode.course;
      if (c.kind === 'rings') this.rings.show(c.rings);
      else if (c.kind === 'summit') this.rings.show([{ center: c.goal, normal: upOf(c.goal), radius: c.goalRadius }]);
      this.line = new THREE.Mesh(lineGeometry(c), this.lineMaterial);
      this.line.name = 'modes-line';
      this.root.add(this.line);
    }
    this.syncRings();
  }

  onEvent(e: GameEvent): void {
    if (e.type === 'collect' && this.mode instanceof FreeSwingMode) this.sparks.pop(e.id, this.time);
    else if (e.type === 'ringPassed') this.rings.pop(e.index, this.time);
    else if (e.type === 'ringMissed') this.rings.lose(e.index, this.time);
  }

  update(dt: number): void {
    this.time += dt;
    this.sparks.material.uniforms.uTime.value = this.time;
    this.rings.material.uniforms.uTime.value = this.time;
    this.arrowMaterial.uniforms.uTime.value = this.time;
    this.lineMaterial.uniforms.uTime.value = this.time;
    this.syncRings();
  }

  dispose(): void {
    this.sparks.dispose();
    this.rings.dispose();
    this.arrow.geometry.dispose();
    this.arrowMaterial.dispose();
    this.line?.geometry.dispose();
    this.lineMaterial.dispose();
  }

  /** Highlight the next ring and point the arrow from it to the one after. */
  private syncRings(): void {
    const m = this.mode;
    if (!(m instanceof ChallengeMode) || (m.course.kind !== 'rings' && m.course.kind !== 'summit')) {
      this.arrow.visible = false;
      return;
    }
    // The Summit's goal is ring 0 until the climb is done.
    const next = m.phase === 'finished' ? -1 : m.course.kind === 'summit' ? 0 : m.next;
    if (next === this.shownNext) return;
    this.shownNext = next;
    this.rings.setNext(next);
    if (m.course.kind === 'summit') {
      this.arrow.visible = false;
      return;
    }
    const rings = m.course.rings;
    if (next < 0 || next >= rings.length) {
      this.arrow.visible = false;
      return;
    }
    // From the next ring toward the one after it, or on through the last one.
    const a = rings[next];
    const to = next + 1 < rings.length ? rings[next + 1].center : add(a.center, a.normal, 30);
    placeArrow(this.arrowMaterial, a.center, a.radius, to);
    this.arrow.visible = true;
  }
}

// ---------------------------------------------------------------------------------------------
// Sparks

const SPARK_VERT = /* glsl */ `
attribute float aPop;
uniform float uTime;
uniform float uSize;
uniform float uMinAngle;
uniform float uMaxAngle;
varying vec3 vNormalV;
varying vec3 vViewDir;
varying float vPop;
void main() {
  vec3 centre = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  // Up is away from the planet's centre, which is the game group's origin.
  vec3 up = normalize((instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz);
  float phase = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2831853;
  float dist = length(cameraPosition - centre);
  float metre = length((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  // Collected it flares up, and shrinks away.
  float pop = (1.0 + 4.0 * aPop) * (1.0 - aPop) * (1.0 - aPop);
  float size = min(max(uSize * metre, dist * uMinAngle) * pop, dist * uMaxAngle) * step(aPop, 0.999);
  // A slow spin about the local up, so the facets catch the light.
  float a = uTime * 0.9 + phase;
  vec3 ax = normalize(cross(up, abs(up.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 az = cross(ax, up);
  vec3 dx = ax * cos(a) + az * sin(a);
  vec3 dz = cross(dx, up);
  vec3 local = dx * position.x + up * position.y + dz * position.z;
  vec3 n = dx * normal.x + up * normal.y + dz * normal.z;
  vec3 world = centre + (mat3(modelMatrix) * up) * sin(uTime * 2.1 + phase) * 0.35 + normalize(mat3(modelMatrix) * local) * length(local) * size;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vNormalV = normalize(mat3(viewMatrix) * normalize(mat3(modelMatrix) * n));
  vViewDir = normalize(-mv.xyz);
  vPop = aPop;
  gl_Position = projectionMatrix * mv;
}
`;

const GLOW_FRAG = /* glsl */ `
${SANE_GLSL}
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uRimPower;
varying vec3 vNormalV;
varying vec3 vViewDir;
varying float vPop;
void main() {
  float facing = min(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.0);
  float rim = pow(1.0 - facing, uRimPower);
  vec3 c = mix(uCore, uRim, rim) * (1.0 + 1.5 * vPop);
  gl_FragColor = sane(vec4(c, 1.0));
  #include <colorspace_fragment>
}
`;

class SparkMesh {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  private readonly popAt: Float32Array;
  private readonly popAttr: THREE.InstancedBufferAttribute;
  private readonly popStart: Float32Array;
  private popping = 0;

  constructor(private readonly sparks: readonly Spark[]) {
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    this.popAt = new Float32Array(Math.max(1, sparks.length));
    this.popStart = new Float32Array(Math.max(1, sparks.length));
    this.popAttr = new THREE.InstancedBufferAttribute(this.popAt, 1);
    this.popAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPop', this.popAttr);
    this.material = new THREE.ShaderMaterial({
      name: 'modes-sparks',
      vertexShader: SPARK_VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: SPARK_SIZE },
        uMinAngle: { value: SPARK_MIN_ANGLE },
        uMaxAngle: { value: SPARK_MAX_ANGLE },
        uCore: { value: SPARK_CORE },
        uRim: { value: SPARK_RIM },
        // A wide warm rim round a white-hot core.
        uRimPower: { value: 0.8 },
      },
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, Math.max(1, sparks.length));
    this.mesh.name = 'modes-sparks';
    this.mesh.count = sparks.length;
    const m = new THREE.Matrix4();
    sparks.forEach((s, i) => this.mesh.setMatrixAt(i, m.makeTranslation(s.position.x, s.position.y, s.position.z)));
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
    // The vertex shader moves and sizes the orbs: never cull the batch by its unmoved bounds.
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = () => this.animate();
  }

  /** Show every spark, hiding the ones the mode has collected. */
  sync(mode: FreeSwingMode): void {
    for (let i = 0; i < this.sparks.length; i++) this.popAt[i] = mode.isCollected(this.sparks[i].id) ? 1 : 0;
    this.popping = 0;
    this.popAttr.needsUpdate = true;
  }

  pop(id: number, time: number): void {
    const i = this.sparks.findIndex((s) => s.id === id);
    if (i < 0 || this.popAt[i] >= 1) return;
    this.popStart[i] = time;
    this.popAt[i] = 0.001;
    this.popping++;
    this.popAttr.needsUpdate = true;
  }

  private animate(): void {
    if (this.popping === 0) return;
    const t = this.material.uniforms.uTime.value as number;
    let still = 0;
    for (let i = 0; i < this.sparks.length; i++) {
      const p = this.popAt[i];
      if (p <= 0 || p >= 1) continue;
      this.popAt[i] = Math.min(1, Math.max(0.001, (t - this.popStart[i]) / POP));
      if (this.popAt[i] < 1) still++;
    }
    this.popping = still;
    this.popAttr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

// ---------------------------------------------------------------------------------------------
// Rings

const RING_VERT = /* glsl */ `
attribute float aState;
uniform float uTime;
uniform float uNext;
varying vec3 vNormalV;
varying vec3 vViewDir;
varying float vPop;
varying float vNext;
varying float vLost;
void main() {
  // aState: 0 still to come, 1 to 2 popping (passed), 2 gone, 3 to 4 shrinking away (missed), 4 gone.
  float missed = step(2.5, aState);
  float pop = clamp(aState - 1.0, 0.0, 1.0) * (1.0 - missed);
  float lost = clamp(aState - 3.0, 0.0, 1.0);
  float next = 1.0 - step(0.5, abs(float(gl_InstanceID) - uNext));
  float pulse = 1.0 + next * 0.04 * sin(uTime * 6.0);
  vec3 p = position * (1.0 + 0.6 * pop) * pulse * mix(1.0 - step(1.999, aState), 1.0 - lost * lost, missed);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vViewDir = normalize(-mv.xyz);
  vPop = pop;
  vNext = next;
  vLost = missed;
  gl_Position = projectionMatrix * mv;
}
`;

const RING_FRAG = /* glsl */ `
${SANE_GLSL}
uniform vec3 uCore;
uniform vec3 uRim;
uniform vec3 uLater;
uniform vec3 uLost;
uniform float uTime;
varying vec3 vNormalV;
varying vec3 vViewDir;
varying float vPop;
varying float vNext;
varying float vLost;
void main() {
  float facing = min(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.0);
  float rim = pow(1.0 - facing, 1.2);
  vec3 next = mix(uCore, uRim, rim) * (1.0 + 0.25 * sin(uTime * 6.0));
  vec3 later = uLater * (0.7 + 0.6 * rim);
  vec3 c = mix(mix(later, next, max(vNext, vPop)) * (1.0 + 2.0 * vPop), uLost * (0.7 + 0.6 * rim), vLost);
  gl_FragColor = sane(vec4(c, 1.0));
  #include <colorspace_fragment>
}
`;

interface RingShape {
  center: Vec3;
  normal: Vec3;
  radius: number;
}

class RingMesh {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  private readonly state: Float32Array;
  private readonly stateAttr: THREE.InstancedBufferAttribute;
  private readonly popStart: Float32Array;
  private popping = 0;

  constructor(private readonly capacity: number) {
    // A tube a twelfth of the radius thick: about half a metre on a 6–7 m ring.
    const geometry = new THREE.TorusGeometry(1, 0.075, 10, 64);
    this.state = new Float32Array(capacity);
    this.popStart = new Float32Array(capacity);
    this.stateAttr = new THREE.InstancedBufferAttribute(this.state, 1);
    this.stateAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aState', this.stateAttr);
    this.material = new THREE.ShaderMaterial({
      name: 'modes-rings',
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uNext: { value: -1 },
        uCore: { value: RING_NEXT },
        uRim: { value: RING_NEXT.clone().multiplyScalar(0.55) },
        uLater: { value: RING_LATER },
        uLost: { value: RING_LOST },
      },
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
    this.mesh.name = 'modes-rings';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = () => this.animate();
  }

  show(rings: readonly RingShape[]): void {
    const n = Math.min(rings.length, this.capacity);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const z = new THREE.Vector3(0, 0, 1);
    const dir = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const r = rings[i];
      // The torus's axis is its local z: turn it onto the ring's normal.
      q.setFromUnitVectors(z, dir.set(r.normal.x, r.normal.y, r.normal.z).normalize());
      m.compose(pos.set(r.center.x, r.center.y, r.center.z), q, s.setScalar(r.radius));
      this.mesh.setMatrixAt(i, m);
      this.state[i] = 0;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.stateAttr.needsUpdate = true;
    this.popping = 0;
  }

  clear(): void {
    this.mesh.count = 0;
    this.material.uniforms.uNext.value = -1;
  }

  /** Rings before `next` are gone, `next` is lit; −1 lights none. */
  setNext(next: number): void {
    this.material.uniforms.uNext.value = next;
    for (let i = 0; i < this.mesh.count; i++) {
      if (next >= 0 && i >= next) this.state[i] = 0;
      else if (this.state[i] < 1) this.state[i] = 2;
    }
    this.stateAttr.needsUpdate = true;
  }

  pop(index: number, time: number): void {
    this.leave(index, time, 1);
  }

  /** It was missed: it turns red and shrinks to nothing. */
  lose(index: number, time: number): void {
    this.leave(index, time, 3);
  }

  private leave(index: number, time: number, from: 1 | 3): void {
    if (index < 0 || index >= this.mesh.count) return;
    this.popStart[index] = time;
    this.state[index] = from + 0.001;
    this.popping++;
    this.stateAttr.needsUpdate = true;
  }

  private animate(): void {
    if (this.popping === 0) return;
    const t = this.material.uniforms.uTime.value as number;
    let still = 0;
    for (let i = 0; i < this.mesh.count; i++) {
      const from = this.state[i] > 3 ? 3 : 1;
      if (this.state[i] <= from || this.state[i] >= from + 1) continue;
      this.state[i] = Math.min(from + 1, from + Math.max(0.001, (t - this.popStart[i]) / POP));
      if (this.state[i] < from + 1) still++;
    }
    this.popping = still;
    this.stateAttr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

// ---------------------------------------------------------------------------------------------
// The arrow, the line, and their material

const PLAIN_VERT = /* glsl */ `
varying vec3 vNormalV;
varying vec3 vViewDir;
varying float vPop;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  vPop = 0.0;
  gl_Position = projectionMatrix * mv;
}
`;

function glowMaterial(name: string, core: THREE.Vector3, rim: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name,
    vertexShader: PLAIN_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: { uTime: { value: 0 }, uCore: { value: core }, uRim: { value: rim }, uRimPower: { value: 1.5 } },
    toneMapped: false,
  });
}

/**
 * The arrow: a flat chevron in (u, v) (u along the arrow, v across), placed by the vertex shader at
 * `uOrigin` pointing along `uDir` and turned about that direction to face the camera, so it reads
 * from the side and from above as well as it can; seen straight along it, the next ring is ahead
 * anyway. It slides forward a little, over and over, to catch the eye.
 */
const ARROW_VERT = /* glsl */ `
uniform vec3 uOrigin;
uniform vec3 uDir;
uniform float uTime;
varying vec3 vNormalV;
varying vec3 vViewDir;
varying float vPop;
void main() {
  vec3 o = (modelMatrix * vec4(uOrigin, 1.0)).xyz;
  vec3 d = normalize(mat3(modelMatrix) * uDir);
  float metre = length((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  vec3 toCam = normalize(cameraPosition - o);
  vec3 side = cross(d, toCam);
  side = length(side) > 1e-4 ? normalize(side) : normalize(cross(d, vec3(0.0, 1.0, 0.0)));
  float slide = fract(uTime * 0.8) * 1.2;
  vec3 world = o + (d * (position.x + slide) + side * position.y) * metre;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vNormalV = normalize(mat3(viewMatrix) * normalize(cross(side, d)));
  vViewDir = normalize(-mv.xyz);
  vPop = 0.0;
  gl_Position = projectionMatrix * mv;
}
`;

/** A chevron 2.6 m long and 2.4 m across, in (u, v): two bars meeting at the tip. */
function arrowGeometry(): THREE.BufferGeometry {
  const t = 0.55; // bar thickness (m)
  const L = 2.6;
  const W = 1.2;
  // Outline of a ">" pointing along +u, as two quads sharing the tip.
  const pts = [
    [L, 0], [0, W], [-t, W - t * 0.9], [L - t * 1.6, 0],
    [L, 0], [L - t * 1.6, 0], [-t, -(W - t * 0.9)], [0, -W],
  ];
  const pos: number[] = [];
  for (const [u, v] of pts) pos.push(u, v, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pts.length * 3).fill(0), 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  // Placed by the shader: never culled by these unplaced bounds.
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  return g;
}

/** Point the arrow from just over the ring's top toward `to` (at the same height over it). */
function placeArrow(material: THREE.ShaderMaterial, center: Vec3, radius: number, to: Vec3): void {
  const up = upOf(center);
  const lift = radius + 2.5;
  const o = material.uniforms.uOrigin.value as THREE.Vector3;
  o.set(center.x + up.x * lift, center.y + up.y * lift, center.z + up.z * lift);
  const u2 = upOf(to);
  const d = material.uniforms.uDir.value as THREE.Vector3;
  d.set(to.x + u2.x * lift - o.x, to.y + u2.y * lift - o.y, to.z + u2.z * lift - o.z).normalize();
}

/**
 * The start line across the street at the course's start (and for the Lap its line with two posts
 * and a bar over the avenue): flat strips a little above the ground and boxes, in planet-local metres.
 */
function lineGeometry(c: Course): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const up = upOf(c.start.position);
  const h = c.start.heading;
  const across = new THREE.Vector3(h.x, h.y, h.z).cross(new THREE.Vector3(up.x, up.y, up.z)).normalize();
  let a: THREE.Vector3;
  let b: THREE.Vector3;
  if (c.kind === 'lap') {
    a = new THREE.Vector3(c.line.a.x, c.line.a.y, c.line.a.z);
    b = new THREE.Vector3(c.line.b.x, c.line.b.y, c.line.b.z);
  } else {
    // A line 3 m ahead of the start, 12 m across.
    const p = new THREE.Vector3(c.start.position.x, c.start.position.y, c.start.position.z).addScaledVector(new THREE.Vector3(up.x, up.y, up.z), -1);
    p.addScaledVector(new THREE.Vector3(h.x, h.y, h.z), 3);
    a = p.clone().addScaledVector(across, -6);
    b = p.clone().addScaledVector(across, 6);
  }
  parts.push(strip(a, b, 0.8, 0.08));
  if (c.kind === 'lap') {
    for (const end of [a, b]) parts.push(box(end, upOf(end), 0.35, 7));
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const u = upOf(mid);
    parts.push(beam(a.clone().addScaledVector(new THREE.Vector3(u.x, u.y, u.z), 7), b.clone().addScaledVector(new THREE.Vector3(u.x, u.y, u.z), 7), 0.45));
  }
  const g = mergeSimple(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** A flat strip from a to b, `width` wide, `lift` above the ground. */
function strip(a: THREE.Vector3, b: THREE.Vector3, width: number, lift: number): THREE.BufferGeometry {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const u = upOf(mid);
  const up = new THREE.Vector3(u.x, u.y, u.z);
  const along = b.clone().sub(a);
  const side = along.clone().cross(up).normalize().multiplyScalar(width / 2);
  const lifted = (p: THREE.Vector3) => p.clone().addScaledVector(upOfV(p), lift);
  const corners = [lifted(a).sub(side), lifted(b).sub(side), lifted(b).add(side), lifted(a).add(side)];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [up.x, up.y, up.z]), 3));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  return g;
}

/** A square post of side `size`, `height` tall, standing at `at` along `up`. */
function box(at: THREE.Vector3, up: Vec3, size: number, height: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(size, height, size);
  g.translate(0, height / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(up.x, up.y, up.z));
  g.applyQuaternion(q);
  g.translate(at.x, at.y, at.z);
  return g;
}

/** A square bar from a to b, `size` thick. */
function beam(a: THREE.Vector3, b: THREE.Vector3, size: number): THREE.BufferGeometry {
  const l = a.distanceTo(b);
  const g = new THREE.BoxGeometry(size, size, l);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
  g.applyQuaternion(q);
  const m = a.clone().add(b).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}

/** Positions and normals of several geometries in one (no other attributes). */
function mergeSimple(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (const g of parts) {
    const base = pos.length / 3;
    const P = g.getAttribute('position');
    const N = g.getAttribute('normal');
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i));
      nrm.push(N.getX(i), N.getY(i), N.getZ(i));
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) idx.push(base + i);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

function upOf(p: Vec3): Vec3 {
  const r = Math.hypot(p.x, p.y, p.z);
  return { x: p.x / r, y: p.y / r, z: p.z / r };
}

function upOfV(p: THREE.Vector3): THREE.Vector3 {
  return p.clone().normalize();
}

function add(a: Vec3, d: Vec3, k: number): Vec3 {
  return { x: a.x + d.x * k, y: a.y + d.y * k, z: a.z + d.z * k };
}
