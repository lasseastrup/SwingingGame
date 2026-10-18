/**
 * The car's arms (CAR WITH ARMS?): rubber-hose cartoon arms, smooth bendy tubes with no elbow, in
 * white cartoon gloves, coming out of the side windows (the left arm is the `left` hand's line, the
 * right arm the `right` one's). The simulation's line physics is the arm: when a line fires, the
 * arm shoots out after its tip, thinning as it stretches, and the glove balls into a fist on the
 * anchor when the line lands; it pulls taut while the car swings and bows a little when slack, and
 * on release it snaps back into the window with a springy overshoot and a wobble. Between lines
 * the arms rest out of the windows, flap in the wind with speed and wave in the air.
 *
 * Both arms and both gloves are one dynamic mesh, rebuilt on the CPU each frame in the root's
 * frame (one draw call, lit like the car). A stretched arm 40 m long is thinner than a pixel at
 * that distance, so its vertex shader fattens any tube ring or glove that would come out smaller
 * than a few device pixels, about its own centre: the arm still reads as a line across the sky,
 * and the glove as a blob on the wall, at a hundred metres.
 */
import * as THREE from 'three';
import type { GameEvent, Hand } from '../contracts/game';
import { createLitMaterial } from '../render/litMaterial';
import { CAR, CAR_COLORS } from './carModel';
import type { CarPose } from './carPose';
import { type FrameState, type RopeFrame, smoothstep } from './frame';
import { HERO_COLORS } from './model';
import { Spring, VecSpring, hz } from './spring';

/**
 * Arm colours that were tried: the car's maroon, and cartoon black. Black is the default: it reads
 * against brick, glass and sky alike and is the rubber-hose look; maroon blends into brick.
 */
export const ARM_COLORS = { maroon: CAR_COLORS.maroon, black: 0x1f1d24 } as const;

const SEG = 22;
/** Segments along an arm (rings: one more). */
export const ARM_SEGMENTS = SEG;
const SIDES = 8;
const RINGS = SEG + 1;
const ARM_VERTS = RINGS * SIDES;
/** Tube radius at rest (m), and the arm length up to which it keeps it. */
const R0 = 0.062;
const L0 = 1.0;
const GLOVE_SCALE = 1.3;
/** From the wrist to the knuckles of a fist, along the glove (m): how far the wrist stays off the wall. */
export const FIST_REACH = 0.18 * GLOVE_SCALE;
/** Smallest radius on screen (device pixels): the tube, and the glove. */
const ARM_MIN_PX = 2.4;
const GLOVE_MIN_PX = 9;

export type ArmPhase = 'rest' | 'reach' | 'hold' | 'retract' | 'poke';
type Phase = ArmPhase;

interface Arm {
  hand: Hand;
  /** +1 for the left (the car's +x), −1 for the right. */
  side: number;
  phase: Phase;
  /** The wrist and the glove's frame (root frame): the glove points along `point`, its back `back`. */
  readonly wrist: THREE.Vector3;
  readonly point: THREE.Vector3;
  readonly back: THREE.Vector3;
  /** The resting hand, in the body's frame (sprung, so it lags and overshoots). */
  readonly rest: VecSpring;
  /** Where a retract or a poke started (root frame), its clock and length. */
  readonly from: THREE.Vector3;
  t: number;
  dur: number;
  readonly pokeDir: THREE.Vector3;
  /** The anchor's surface normal: from the aim target when the line fired. */
  readonly normal: THREE.Vector3;
  wantNormal: boolean;
  /** A wobble across the arm (amplitude m, phase). */
  amp: number;
  wob: number;
  lastTension: number;
  /** This frame: the fist the glove is closing to, how taut the arm is, how far it sags (m), its length. */
  curlTarget: number;
  taut: number;
  slack: number;
  length: number;
  /** 0 open hand … 1 fist. */
  readonly curl: Spring;
  /** The curl the glove's vertices were last bent to. */
  bent: number;
  /** Glove vertices bent by the curl, in the glove's frame. */
  readonly gPos: Float32Array;
  readonly gNrm: Float32Array;
}

// Scratch.
const S = new THREE.Vector3();
const O = new THREE.Vector3();
const P1 = new THREE.Vector3();
const P2 = new THREE.Vector3();
const D = new THREE.Vector3();
const T0 = new THREE.Vector3();
const T3 = new THREE.Vector3();
const sag = new THREE.Vector3();
const lat = new THREE.Vector3();
const restW = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const nrm = new THREE.Vector3();
const bin = new THREE.Vector3();
const tan = new THREE.Vector3();
const qInv = new THREE.Quaternion();
const gloveM = new THREE.Matrix4();
const gloveX = new THREE.Vector3();
const RING_COS = Float32Array.from({ length: SIDES }, (_, s) => Math.cos((s / SIDES) * Math.PI * 2));
const RING_SIN = Float32Array.from({ length: SIDES }, (_, s) => Math.sin((s / SIDES) * Math.PI * 2));
const centres = new Float32Array(RINGS * 3);
const tangents = new Float32Array(RINGS * 3);
const radii = new Float32Array(RINGS);

// ---------------------------------------------------------------------------------------------
// The glove, built once: a flared cuff, a palm, three sausage fingers and a thumb (a right hand,
// thumb on +x, pointing +z with its back up; the left is its mirror image).

interface GloveGeometry {
  pos: Float32Array;
  nrm: Float32Array;
  col: Float32Array;
  /** 0 the palm and cuff, 1–3 fingers, 4 the thumb. */
  part: Uint8Array;
  index: number[];
}

const FINGER_X = [-0.054, 0, 0.054];
const FINGER_PIVOT_Z = 0.1;

function buildGlove(cuffColor: number): GloveGeometry {
  const pos: number[] = [];
  const nrmA: number[] = [];
  const colA: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  const white = new THREE.Color(0xfbfaf4);
  const band = new THREE.Color(cuffColor);
  const add = (g: THREE.BufferGeometry, p: number, color: (y: number) => THREE.Color) => {
    g.computeVertexNormals();
    const base = pos.length / 3;
    const ga = g.getAttribute('position');
    const na = g.getAttribute('normal');
    for (let i = 0; i < ga.count; i++) {
      pos.push(ga.getX(i) * GLOVE_SCALE, ga.getY(i) * GLOVE_SCALE, ga.getZ(i) * GLOVE_SCALE);
      nrmA.push(na.getX(i), na.getY(i), na.getZ(i));
      const c = color(ga.getZ(i));
      colA.push(c.r, c.g, c.b);
      part.push(p);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(base + g.index.getX(i));
    else for (let i = 0; i < ga.count; i++) index.push(base + i);
    g.dispose();
  };
  // Cuff: a lathe round +y, turned to run along −z from the wrist; a band in the hand's colour.
  const profile = [
    [0.05, 0.005],
    [0.056, -0.03],
    [0.066, -0.065],
    [0.068, -0.068],
    [0.078, -0.1],
    [0.08, -0.103],
    [0.092, -0.125],
    [0.094, -0.138],
    [0.082, -0.15],
    [0.055, -0.152],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const cuff = new THREE.LatheGeometry(profile.reverse(), 16);
  cuff.rotateX(Math.PI / 2);
  add(cuff, 0, (z) => (z < -0.066 && z > -0.103 ? band : white));
  add(new THREE.SphereGeometry(1, 16, 10).scale(0.088, 0.055, 0.085).translate(0, 0, 0.05), 0, () => white);
  for (let k = 0; k < 3; k++) {
    const f = new THREE.CapsuleGeometry(0.031, 0.075 - Math.abs(k - 1) * 0.012, 3, 8).rotateX(Math.PI / 2).translate(FINGER_X[k], 0.006, 0.165 - Math.abs(k - 1) * 0.008);
    add(f, k + 1, () => white);
  }
  const thumb = new THREE.CapsuleGeometry(0.03, 0.055, 3, 8).rotateX(Math.PI / 2).rotateY(0.65).translate(0.105, 0.0, 0.075);
  add(thumb, 4, () => white);
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrmA), col: new Float32Array(colA), part: new Uint8Array(part), index };
}

const qCurl = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const pivots = [new THREE.Vector3(), ...FINGER_X.map((x) => new THREE.Vector3(x * GLOVE_SCALE, 0, FINGER_PIVOT_Z * GLOVE_SCALE)), new THREE.Vector3(0.06 * GLOVE_SCALE, 0, 0.035 * GLOVE_SCALE)];
const axisX = new THREE.Vector3(1, 0, 0);
const thumbAxis = new THREE.Vector3(0.25, 0.3, 1).normalize();

/** Bend a glove's fingers into a fist by `curl` (mirrored in x for a left glove). */
function bendGlove(g: GloveGeometry, curl: number, mirror: boolean, outP: Float32Array, outN: Float32Array): void {
  for (let k = 0; k < 3; k++) qCurl[k + 1].setFromAxisAngle(axisX, curl * (2.25 + 0.12 * (k - 1)));
  qCurl[4].setFromAxisAngle(thumbAxis, -curl * 1.5);
  const n = g.part.length;
  for (let i = 0; i < n; i++) {
    const p = g.part[i];
    tmp.fromArray(g.pos, i * 3);
    tmp2.fromArray(g.nrm, i * 3);
    if (p > 0 && curl > 1e-4) {
      tmp.sub(pivots[p]).applyQuaternion(qCurl[p]).add(pivots[p]);
      tmp2.applyQuaternion(qCurl[p]);
    }
    if (mirror) {
      tmp.x = -tmp.x;
      tmp2.x = -tmp2.x;
    }
    tmp.toArray(outP, i * 3);
    tmp2.toArray(outN, i * 3);
  }
}

// ---------------------------------------------------------------------------------------------

const ARM_VERTEX_DECL = /* glsl */ `#include <common>
attribute vec3 aCentre;
attribute vec2 aSize;
uniform float uPixelAngle;`;

/**
 * Never smaller than aSize.y device pixels in radius: scale the vertex about its ring's (or its
 * glove's) centre. Distances are measured in world units against world units, so the game group's
 * scale cancels out.
 */
const ARM_VERTEX_BEGIN = /* glsl */ `#include <begin_vertex>
{
  vec4 armCentreW = modelMatrix * vec4(aCentre, 1.0);
  float armUnit = length(modelMatrix[0].xyz);
  float armNeed = aSize.y * uPixelAngle * length(cameraPosition - armCentreW.xyz);
  float armHave = max(aSize.x * armUnit, 1e-6);
  transformed = aCentre + (transformed - aCentre) * max(1.0, armNeed / armHave);
}`;

const camSize = new THREE.Vector2();
const DYNAMIC: readonly string[] = ['position', 'normal', 'aCentre', 'aSize'];

export interface ArmOptions {
  /** The arms' colour (sRGB); the gloves are white with a cuff band in the hand's colour. */
  color?: number;
}

export class CarArms {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.Material;
  private readonly geometry: THREE.BufferGeometry;
  private readonly pos: Float32Array;
  private readonly nrm: Float32Array;
  private readonly centre: Float32Array;
  private readonly size: Float32Array;
  private readonly glove: Record<Hand, GloveGeometry>;
  private readonly gloveBase: number;
  private readonly gloveVerts: number;
  readonly arms: Record<Hand, Arm>;
  private readonly pixelAngle = { value: 0.002 };
  private time = 0;

  constructor(o: ArmOptions = {}) {
    const armColor = new THREE.Color(o.color ?? ARM_COLORS.black);
    this.glove = { left: buildGlove(HERO_COLORS.left), right: buildGlove(HERO_COLORS.right) };
    const gv = this.glove.left.part.length;
    this.gloveVerts = gv;
    this.gloveBase = 2 * ARM_VERTS;
    const total = 2 * ARM_VERTS + 2 * gv;
    this.pos = new Float32Array(total * 3);
    this.nrm = new Float32Array(total * 3);
    this.centre = new Float32Array(total * 3);
    this.size = new Float32Array(total * 2);
    const color = new Float32Array(total * 3);
    const index: number[] = [];
    // The tubes: open at both ends (the shoulder is inside the car, the wrist inside the cuff).
    for (let a = 0; a < 2; a++) {
      const base = a * ARM_VERTS;
      for (let i = 0; i < ARM_VERTS; i++) {
        // A touch darker along the underside of the hose would need lighting; the paint is flat.
        armColor.toArray(color, (base + i) * 3);
        this.size[(base + i) * 2 + 1] = ARM_MIN_PX;
      }
      for (let r = 0; r < SEG; r++) {
        for (let s = 0; s < SIDES; s++) {
          const i0 = base + r * SIDES + s;
          const i1 = base + r * SIDES + ((s + 1) % SIDES);
          const j0 = i0 + SIDES;
          const j1 = i1 + SIDES;
          index.push(i0, j0, i1, i1, j0, j1);
        }
      }
    }
    // The gloves: the left mirrored, so its winding flips.
    (['left', 'right'] as const).forEach((h, a) => {
      const g = this.glove[h];
      const base = this.gloveBase + a * gv;
      color.set(g.col, base * 3);
      for (let i = 0; i < gv; i++) {
        this.size[(base + i) * 2] = 0.12 * GLOVE_SCALE;
        this.size[(base + i) * 2 + 1] = GLOVE_MIN_PX;
      }
      for (let t = 0; t < g.index.length; t += 3) {
        if (h === 'left') index.push(base + g.index[t], base + g.index[t + 2], base + g.index[t + 1]);
        else index.push(base + g.index[t], base + g.index[t + 1], base + g.index[t + 2]);
      }
    });
    const geo = new THREE.BufferGeometry();
    const dyn = (arr: Float32Array, n: number) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', dyn(this.pos, 3));
    geo.setAttribute('normal', dyn(this.nrm, 3));
    geo.setAttribute('aCentre', dyn(this.centre, 3));
    geo.setAttribute('aSize', dyn(this.size, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.setIndex(total > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.geometry = geo;
    const material = createLitMaterial({ name: 'car-arms', vertexColors: true });
    const pixelAngle = this.pixelAngle;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uPixelAngle = pixelAngle;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', ARM_VERTEX_DECL).replace('#include <begin_vertex>', ARM_VERTEX_BEGIN);
    };
    this.material = material;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'car-arms';
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(camSize);
      const fov = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? (camera as THREE.PerspectiveCamera).fov : 60;
      pixelAngle.value = (2 * Math.tan((fov * Math.PI) / 360)) / Math.max(1, camSize.y);
    };
    this.arms = { left: newArm('left', 1, gv), right: newArm('right', -1, gv) };
  }

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'lineFired':
        this.arms[e.hand].wantNormal = true;
        break;
      case 'lineAttached': {
        const a = this.arms[e.hand];
        a.amp = 0.3;
        a.wob = 0;
        if (e.normal && Number.isFinite(e.normal.x + e.normal.y + e.normal.z) && e.normal.x * e.normal.x + e.normal.y * e.normal.y + e.normal.z * e.normal.z > 0.25) {
          a.normal.set(e.normal.x, e.normal.y, e.normal.z).normalize();
          a.wantNormal = false;
        }
        break;
      }
      case 'lineFizzled': {
        const a = this.arms[e.hand];
        if (a.phase === 'rest' || a.phase === 'retract') {
          a.phase = 'poke';
          a.t = 0;
          a.dur = 0.32;
        }
        break;
      }
      default:
        break;
    }
  }

  /** Forget lines in flight and put both arms at rest (teleports). */
  reset(): void {
    for (const h of ['left', 'right'] as const) {
      const a = this.arms[h];
      a.phase = 'rest';
      a.amp = 0;
      a.t = 0;
      a.rest.x.set(NaN, 0, 0);
    }
  }

  /** The wrist of `hand` (root frame). */
  wristOf(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.arms[hand].wrist);
  }

  /** Where the glove's knuckles are (root frame): the end of the arm, on the anchor while it holds. */
  fistOf(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    const a = this.arms[hand];
    return out.copy(a.wrist).addScaledVector(a.point, FIST_REACH);
  }

  /** The centre of ring `i` (0 at the shoulder … ARM_SEGMENTS at the wrist) of `hand`'s arm, as last built. */
  ring(hand: Hand, i: number, out: THREE.Vector3): THREE.Vector3 {
    const k = ((hand === 'left' ? 0 : 1) * ARM_VERTS + Math.min(SEG, Math.max(0, i)) * SIDES) * 3;
    return out.fromArray(this.centre, k);
  }

  /** The radius of ring `i` of `hand`'s arm, before the shader's minimum size. */
  ringRadius(hand: Hand, i: number): number {
    return this.size[((hand === 'left' ? 0 : 1) * ARM_VERTS + Math.min(SEG, Math.max(0, i)) * SIDES) * 2];
  }

  /** What the arm of `hand` is doing. */
  phase(hand: Hand): Phase {
    return this.arms[hand].phase;
  }

  /** The arm's length from its shoulder to its wrist, as last built (m). */
  length(hand: Hand): number {
    return this.arms[hand].length;
  }

  update(f: FrameState, pose: CarPose, dt: number): void {
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.time += dt;
    qInv.copy(pose.carQ).multiply(pose.bodyQ).invert();
    this.arm(this.arms.left, f.left, f, pose, dt, 0);
    this.arm(this.arms.right, f.right, f, pose, dt, 1);
    const g = this.geometry;
    for (let i = 0; i < DYNAMIC.length; i++) (g.getAttribute(DYNAMIC[i]) as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }

  // -------------------------------------------------------------------------------------------

  /**
   * One arm: what it is doing and where its hand is, the curve from the window to the hand, the
   * tube round it and the glove on its end. Split in four so each part stays small enough for the
   * JIT to optimise (an unoptimised loop boxes every number it computes).
   */
  private arm(a: Arm, rope: RopeFrame, f: FrameState, pose: CarPose, dt: number, slot: number): void {
    S.set(a.side * CAR.shoulder.x, CAR.shoulder.y, CAR.shoulder.z).applyMatrix4(pose.bodyMatrix);
    O.copy(pose.left).multiplyScalar(a.side);
    this.place(a, rope, f, pose, dt);
    this.curve(a, rope, f, pose);
    this.writeTube(slot);
    this.writeGlove(a, pose, slot, dt);
  }

  /** Where the hand goes this frame: resting, reaching for the line's tip, a fist on its anchor. */
  private place(a: Arm, rope: RopeFrame, f: FrameState, pose: CarPose, dt: number): void {
    const side = a.side;
    // Where the hand rests: on the door; streaming back in the wind at speed; waving in the air.
    const wind = smoothstep(4, 24, f.speed);
    const t = this.time;
    let rx: number;
    let ry: number;
    let rz: number;
    if (pose.grounded) {
      rx = side * (1.02 + 0.08 * wind + 0.05 * wind * Math.sin(t * 9.7 + side));
      ry = 0.74 + 0.3 * wind + 0.11 * wind * Math.sin(t * 13 + side * 2);
      rz = 0.12 - 0.85 * wind + 0.06 * wind * Math.sin(t * 11.3 + 1);
    } else {
      rx = side * (1.1 + 0.08 * Math.sin(t * 5 + side));
      ry = 1.45 + 0.12 * Math.sin(t * 7.5 + side * 1.7);
      rz = 0.15 + 0.22 * Math.sin(t * 6.1 + side * 1.3) - 0.5 * wind;
    }
    tmp.set(rx, ry, rz);
    if (!Number.isFinite(a.rest.x.x)) a.rest.snap(tmp);
    else a.rest.step(tmp, dt);
    if (!Number.isFinite(a.rest.x.x + a.rest.x.y + a.rest.x.z + a.rest.v.x + a.rest.v.y + a.rest.v.z)) a.rest.snap(tmp);
    restW.copy(a.rest.x).applyMatrix4(pose.bodyMatrix);

    // The anchor's normal, once the line is out.
    if (a.wantNormal && rope.active) {
      const target = a.hand === 'left' ? f.targetLeft : f.targetRight;
      if (target.valid && target.normal.lengthSq() > 0.25) a.normal.copy(target.normal).normalize();
      else a.normal.subVectors(f.position, rope.anchor).normalize();
      a.wantNormal = false;
    }
    if (!(a.normal.lengthSq() > 0.5)) a.normal.copy(f.up);

    if (rope.active) a.phase = rope.phase === 'attached' ? 'hold' : 'reach';
    else if (a.phase === 'reach' || a.phase === 'hold') {
      a.phase = 'retract';
      a.from.copy(a.wrist);
      a.t = 0;
      a.dur = Math.min(0.32, 0.1 + a.wrist.distanceTo(S) / 220);
    }
    a.curlTarget = 0.3;
    a.taut = 0;
    a.slack = 0;
    switch (a.phase) {
      case 'reach':
        a.wrist.copy(rope.tip);
        a.curlTarget = 0;
        break;
      case 'hold': {
        // A fist on the anchor, knuckles to the surface: the glove points into the wall, turned a
        // little along the arm, and the wrist stays a fist's reach back along it.
        D.subVectors(rope.anchor, S).normalize();
        a.point.copy(a.normal).negate().addScaledVector(D, 1.2);
        if (a.point.lengthSq() < 1e-6) a.point.copy(D);
        a.point.normalize();
        a.wrist.copy(rope.anchor).addScaledVector(a.point, -FIST_REACH);
        a.curlTarget = 1;
        // A zip reels the car in along a taut arm, whatever the line's rest length says.
        a.taut = f.mode === 'zipping' ? 1 : Math.min(1, rope.tension * 3);
        const slack = Math.max(0, rope.length - rope.anchor.distanceTo(f.position));
        const span = a.wrist.distanceTo(S);
        a.slack = Math.min(0.3 * span, Math.sqrt((3 / 8) * span * slack)) * (1 - a.taut);
        // Going slack kicks a lazy wobble.
        if (a.lastTension > 0.3 && rope.tension < 0.05) a.amp = Math.max(a.amp, 0.2);
        a.lastTension = rope.tension;
        break;
      }
      case 'retract': {
        a.t += dt;
        const u = Math.min(1, a.t / Math.max(a.dur, 1e-3));
        // Accelerating, like a tape measure, all the way into the window.
        a.wrist.copy(a.from).lerp(restW, u * u);
        a.curlTarget = 0.5;
        if (u >= 1) {
          a.phase = 'rest';
          // Arrive with the speed it came in at: the resting hand overshoots and wobbles.
          tmp.subVectors(restW, a.from);
          const l = tmp.length();
          if (l > 1e-6) a.rest.v.addScaledVector(tmp.applyQuaternion(qInv).divideScalar(l), -Math.min(7, 2 + l * 0.3));
          a.amp = Math.max(a.amp, 0.14);
        }
        break;
      }
      case 'poke': {
        // A press that found nothing: a quick punch out and back.
        a.t += dt;
        const u = Math.min(1, a.t / a.dur);
        a.pokeDir.copy(pose.forward).multiplyScalar(0.55).addScaledVector(pose.up, 0.6).addScaledVector(O, 0.6).normalize();
        a.wrist.copy(restW).addScaledVector(a.pokeDir, 2.4 * Math.sin(Math.PI * u));
        a.curlTarget = 1;
        if (u >= 1) a.phase = 'rest';
        break;
      }
      default:
        a.wrist.copy(restW);
    }
    if (!Number.isFinite(a.wrist.x + a.wrist.y + a.wrist.z)) a.wrist.copy(restW);
    if (!Number.isFinite(a.wrist.x + a.wrist.y + a.wrist.z)) a.wrist.copy(S);

    // The wobble: kicked by a landing line or a snap back, damped hard once taut.
    a.amp *= Math.exp(-(3 + 9 * a.taut) * dt);
    a.wob += dt * 2 * Math.PI * 5.5;
    if (a.wob > 1e4) a.wob -= 1e4;
  }

  /** The arm's centre line: a cubic Bézier out of the window and round to the hand, sagging and wobbling. */
  private curve(a: Arm, rope: RopeFrame, f: FrameState, pose: CarPose): void {
    D.subVectors(a.wrist, S);
    let L = D.length();
    if (L < 1e-4) {
      D.copy(O);
      L = 1e-4;
    } else D.divideScalar(L);
    a.length = L;
    const long = smoothstep(1.2, 4, L);
    T0.copy(O).addScaledVector(pose.up, 0.25 * (1 - long)).addScaledVector(D, 0.4 + 1.6 * long).normalize();
    if (a.phase === 'hold') T3.copy(a.point);
    else if (a.phase === 'rest' || a.phase === 'retract') T3.copy(D).addScaledVector(pose.up, -0.9 * (1 - long)).normalize();
    else T3.copy(D);
    if (!(T3.lengthSq() > 0.5)) T3.copy(D);
    P1.copy(S).addScaledVector(T0, Math.min(0.4, 0.5 * L));
    P2.copy(a.wrist).addScaledVector(T3, -Math.min(0.42, 0.45 * L));
    // Sag down the planet's up, a wobble across.
    sag.copy(f.up).negate().addScaledVector(D, f.up.dot(D));
    if (sag.lengthSq() < 1e-8) sag.copy(pose.up).negate().addScaledVector(D, pose.up.dot(D));
    if (sag.lengthSq() < 1e-8) sag.set(1, 0, 0).addScaledVector(D, -D.x);
    sag.normalize();
    lat.crossVectors(D, sag).normalize();
    const flying = a.phase === 'reach' ? 0.05 * Math.min(1, L / 4) : 0;
    const lateral = Math.min(1, L / 1.5);
    const depth = a.slack;
    // Thinner as it stretches (a rubber hose keeps its volume), most in the middle.
    let r = R0 * Math.max(0.45, Math.sqrt(L0 / Math.max(L, L0)));
    if (rope.active && rope.elastic) r *= 1 - 0.3 * Math.min(1, rope.tension);
    const pinch = 0.25 * smoothstep(1.5, 12, L);
    const w1 = Math.sin(a.wob);
    const w2 = Math.sin(1.7 * a.wob + 1);
    for (let i = 0; i < RINGS; i++) {
      const u = i / SEG;
      const v = 1 - u;
      const env = Math.sin(Math.PI * u);
      const off = depth * 4 * u * v;
      const wob = (a.amp * (env * w1 + 0.45 * Math.sin(2 * Math.PI * u) * w2) + flying * env * Math.sin(u * 16 - this.time * 50)) * lateral;
      // Cubic Bézier, plus the sag and the wobble.
      const b0 = v * v * v;
      const b1 = 3 * v * v * u;
      const b2 = 3 * v * u * u;
      const b3 = u * u * u;
      const k = i * 3;
      centres[k] = S.x * b0 + P1.x * b1 + P2.x * b2 + a.wrist.x * b3 + sag.x * off + lat.x * wob;
      centres[k + 1] = S.y * b0 + P1.y * b1 + P2.y * b2 + a.wrist.y * b3 + sag.y * off + lat.y * wob;
      centres[k + 2] = S.z * b0 + P1.z * b1 + P2.z * b2 + a.wrist.z * b3 + sag.z * off + lat.z * wob;
      // Its derivative.
      const d0 = 3 * v * v;
      const d1 = 6 * v * u;
      const d2 = 3 * u * u;
      const ds = depth * 4 * (1 - 2 * u);
      tan.set(
        (P1.x - S.x) * d0 + (P2.x - P1.x) * d1 + (a.wrist.x - P2.x) * d2 + sag.x * ds,
        (P1.y - S.y) * d0 + (P2.y - P1.y) * d1 + (a.wrist.y - P2.y) * d2 + sag.y * ds,
        (P1.z - S.z) * d0 + (P2.z - P1.z) * d1 + (a.wrist.z - P2.z) * d2 + sag.z * ds,
      );
      if (tan.lengthSq() < 1e-10) tan.copy(D);
      tan.normalize();
      tangents[k] = tan.x;
      tangents[k + 1] = tan.y;
      tangents[k + 2] = tan.z;
      radii[i] = r * (1 - pinch * env) * (i === SEG ? 0.9 : 1);
    }
    // The first ring's frame, for parallel transport: the car's up across the arm.
    nrm.copy(pose.up);
    tan.fromArray(tangents, 0);
    nrm.addScaledVector(tan, -nrm.dot(tan));
    if (nrm.lengthSq() < 1e-8) nrm.copy(pose.forward).addScaledVector(tan, -pose.forward.dot(tan));
    if (nrm.lengthSq() < 1e-8) nrm.copy(sag);
    nrm.normalize();
  }

  /** The tube: a ring of vertices round each point of the curve, framed by parallel transport. */
  private writeTube(slot: number): void {
    const base = slot * ARM_VERTS;
    const pos = this.pos;
    const nrmA = this.nrm;
    const cen = this.centre;
    const size = this.size;
    for (let i = 0; i < RINGS; i++) {
      const k3 = i * 3;
      tan.set(tangents[k3], tangents[k3 + 1], tangents[k3 + 2]);
      nrm.addScaledVector(tan, -nrm.dot(tan));
      if (nrm.lengthSq() < 1e-10) nrm.copy(sag);
      nrm.normalize();
      bin.crossVectors(tan, nrm);
      const cx = centres[k3];
      const cy = centres[k3 + 1];
      const cz = centres[k3 + 2];
      const ri = radii[i];
      for (let s = 0; s < SIDES; s++) {
        const c = RING_COS[s];
        const sn = RING_SIN[s];
        const nx = nrm.x * c + bin.x * sn;
        const ny = nrm.y * c + bin.y * sn;
        const nz = nrm.z * c + bin.z * sn;
        const v = base + i * SIDES + s;
        const k = v * 3;
        pos[k] = cx + nx * ri;
        pos[k + 1] = cy + ny * ri;
        pos[k + 2] = cz + nz * ri;
        nrmA[k] = nx;
        nrmA[k + 1] = ny;
        nrmA[k + 2] = nz;
        cen[k] = cx;
        cen[k + 1] = cy;
        cen[k + 2] = cz;
        size[v * 2] = ri;
      }
    }
  }

  /** The glove on the arm's end: pointing along it (or into the wall), its back up or outward. */
  private writeGlove(a: Arm, pose: CarPose, slot: number, dt: number): void {
    a.curl.step(a.curlTarget, dt);
    if (!Number.isFinite(a.curl.x + a.curl.v)) a.curl.snap(a.curlTarget);
    const bend = Math.min(1, Math.max(0, a.curl.x));
    if (Math.abs(bend - a.bent) > 0.003) {
      bendGlove(this.glove[a.hand], bend, a.side > 0, a.gPos, a.gNrm);
      a.bent = bend;
    }
    if (a.phase !== 'hold') a.point.fromArray(tangents, SEG * 3);
    if (a.phase === 'rest' || a.phase === 'retract') a.back.copy(O);
    else a.back.copy(pose.up);
    a.back.addScaledVector(a.point, -a.back.dot(a.point));
    if (a.back.lengthSq() < 1e-6) a.back.copy(pose.forward).addScaledVector(a.point, -pose.forward.dot(a.point));
    if (a.back.lengthSq() < 1e-6) a.back.set(a.point.y, a.point.z, a.point.x).addScaledVector(a.point, -a.point.dot(tmp.set(a.point.y, a.point.z, a.point.x)));
    a.back.normalize();
    gloveX.crossVectors(a.back, a.point);
    gloveM.makeBasis(gloveX, a.back, a.point).setPosition(a.wrist);
    const e = gloveM.elements;
    const gb = this.gloveBase + slot * this.gloveVerts;
    const gcx = a.wrist.x + a.point.x * 0.05;
    const gcy = a.wrist.y + a.point.y * 0.05;
    const gcz = a.wrist.z + a.point.z * 0.05;
    const pos = this.pos;
    const nrmA = this.nrm;
    const cen = this.centre;
    const gp = a.gPos;
    const gn = a.gNrm;
    for (let i = 0, n = this.gloveVerts; i < n; i++) {
      const j = i * 3;
      const x = gp[j];
      const y = gp[j + 1];
      const z = gp[j + 2];
      const k = (gb + i) * 3;
      pos[k] = e[0] * x + e[4] * y + e[8] * z + e[12];
      pos[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      pos[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const nx = gn[j];
      const ny = gn[j + 1];
      const nz = gn[j + 2];
      nrmA[k] = e[0] * nx + e[4] * ny + e[8] * nz;
      nrmA[k + 1] = e[1] * nx + e[5] * ny + e[9] * nz;
      nrmA[k + 2] = e[2] * nx + e[6] * ny + e[10] * nz;
      cen[k] = gcx;
      cen[k + 1] = gcy;
      cen[k + 2] = gcz;
    }
  }
}

function newArm(hand: Hand, side: number, gloveVerts: number): Arm {
  const rest = new VecSpring(hz(4.5), 0.32);
  rest.x.set(NaN, 0, 0);
  return {
    hand,
    side,
    phase: 'rest',
    wrist: new THREE.Vector3(),
    point: new THREE.Vector3(0, 0, 1),
    back: new THREE.Vector3(0, 1, 0),
    rest,
    from: new THREE.Vector3(),
    t: 0,
    dur: 0.2,
    pokeDir: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
    wantNormal: false,
    amp: 0,
    wob: 0,
    lastTension: 0,
    curlTarget: 0.3,
    taut: 0,
    slack: 0,
    length: 0,
    curl: new Spring(0.3, hz(9), 0.8),
    bent: -1,
    gPos: new Float32Array(gloveVerts * 3),
    gNrm: new Float32Array(gloveVerts * 3),
  };
}
