/**
 * The car's face: headlights with lids, painted peaks for brows, a grille that is a mouth, mirrors
 * for ears; and from behind, where the player nearly always is, tail lamps that make the same face.
 *
 * The actor says what face to make (wish.ts); here it is sprung (a face has overshoot too), blinks
 * are laid over it, the eyes are pointed at what they look at, and the result goes to the shader's
 * uniforms and the few bones that move: brows, mirrors, wipers, the dog in the back window.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { FaceMood } from '../contracts/story';
import { mulberry32 } from '../core/rng';
import type { CarPose } from './carPose';
import { type FrameState, smoothstep } from './frame';
import { heroMounts } from './hero/mounts';
import { BONE, type CarRig } from './hero/rig';
import type { HeroUniforms } from './hero/shader';
import { type SpringCoefficients, Spring, hz, springCoefficients } from './spring';
import { F, faceOf } from './wish';

/** What each mood does to the face. */
export const MOODS: Readonly<Record<FaceMood, Float32Array>> = {
  neutral: faceOf({}),
  happy: faceOf({ upL: 0, upR: 0, lowL: 0.2, lowR: 0.2, smile: 0.95, open: 0.22, browL: 0.35, browR: 0.35, tail: 0.8, tailSmile: 0.7 }),
  joy: faceOf({ upL: 0, upR: 0, lowL: 0.44, lowR: 0.44, bow: 0.5, pupil: 1.1, smile: 1, open: 0.8, width: 0.295, browL: 0.8, browR: 0.8, tail: 1, tailSmile: 1, ears: -0.4 }),
  surprised: faceOf({ upL: 0, upR: 0, pupil: 0.6, smile: 0, open: 0.72, width: 0.15, round: 1, tongue: 0, browL: 1, browR: 1, browTilt: 0.15, tail: 1, ears: -1 }),
  worried: faceOf({ upL: 0.14, upR: 0.14, lowL: 0.08, lowR: 0.08, tilt: 0.75, pupil: 0.84, smile: -0.4, open: 0.14, width: 0.2, browL: 0.4, browR: 0.4, browTilt: 0.8, tail: 0.5, tailTilt: 0.7, tailSmile: 0, ears: 0.4 }),
  angry: faceOf({ upL: 0.36, upR: 0.36, lowL: 0.22, lowR: 0.22, tilt: -0.9, pupil: 0.8, smile: -0.7, open: 0.24, width: 0.25, tongue: 0, browL: -0.5, browR: -0.5, browTilt: -1, tail: 1, tailTilt: -0.9, tailSmile: 0, ears: 0.8 }),
  dizzy: faceOf({ upL: 0.12, upR: 0.02, lowL: 0.05, lowR: 0.14, smile: -0.15, open: 0.5, width: 0.2, skew: 0.5, browL: 0.7, browR: -0.1, browTilt: 0.4, tail: 0.8, ears: 0.5, art: 2, tailArt: 2 }),
  smug: faceOf({ upL: 0.36, upR: 0.46, lowL: 0.2, lowR: 0.24, tilt: -0.1, smile: 0.8, open: 0.05, width: 0.24, skew: 0.9, browL: 0.75, browR: -0.25, tail: 0.6, tailLid: 0.42, tailSmile: 0.5 }),
  sad: faceOf({ upL: 0.3, upR: 0.3, lowL: 0.06, lowR: 0.06, tilt: 1, pupil: 1.14, gazeY: -0.25, smile: -0.9, open: 0.03, width: 0.18, browL: 0.25, browR: 0.25, browTilt: 1, tail: 0.32, tailTilt: 1, tailSmile: 0, ears: 0.8 }),
  sleepy: faceOf({ upL: 0.62, upR: 0.7, lowL: 0.1, lowR: 0.1, bow: -0.2, pupil: 0.95, smile: 0.1, open: 0.12, width: 0.17, browL: -0.2, browR: -0.2, browTilt: 0.2, tail: 0.24, tailLid: 0.62, ears: 0.5 }),
  love: faceOf({ upL: 0, upR: 0, lowL: 0.12, lowR: 0.12, smile: 1, open: 0.36, browL: 0.7, browR: 0.7, browTilt: 0.3, tail: 1, tailSmile: 0.5, ears: -0.4, art: 1, tailArt: 1 }),
  focus: faceOf({ upL: 0.28, upR: 0.28, lowL: 0.2, lowR: 0.2, tilt: -0.4, pupil: 0.9, smile: 0.12, open: 0.02, width: 0.19, skew: 0.35, browL: -0.2, browR: -0.2, browTilt: -0.5, tail: 0.6, tailLid: 0.25, ears: 0.3 }),
};

/** Nobody in there: a lamp, a lamp, and a grille. */
const PLAIN = faceOf({ upL: 0, upR: 0, lowL: 0, lowR: 0, tilt: 0, bow: 0, pupil: 1, smile: 0.22, open: 0, width: 0.27, skew: 0, browL: 0, browR: 0, browTilt: 0, tail: 0.6, tailTilt: 0, tailLid: 0, tailSmile: 0, ears: 0 });

const BLINK = 0.15;
const m = new Matrix4();
const q = new Quaternion();
const qa = new Quaternion();
const p = new Vector3();
const s = new Vector3();
const look = new Vector3();
const co: SpringCoefficients = { a: 1, b: 0, c: 0, d: 1 };
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

export class Face {
  /** The face as it is now (names in wish.ts), and how fast it is changing. */
  readonly now = faceOf({});
  private readonly v = new Float32Array(F.count);
  /** Added by what it wears on its eyes: heavy lids, hearts, one eyebrow up. */
  lidBase = 0;
  artBase = 0;
  /**
   * How much it is only a car (1): plain headlights, a plain grille, nobody in there. The commercial
   * starts like that. In between it is waking up.
   */
  asleep = 0;
  /** The headlights switched on (0 … 1 and more), whatever the hour. */
  beams = 0;
  posh = 0;
  /** Where the eyes look, −1 … 1 (+ its left, + up). */
  readonly gaze = new Vector3();
  blink = 0;
  private readonly gazeX = new Spring(0, hz(11), 0.85);
  private readonly gazeY = new Spring(0, hz(11), 0.85);
  private readonly nod = new Spring(0, hz(2.6), 0.16);
  private readonly wag = new Spring(0, hz(6), 0.25);
  private nextBlink = 1.4;
  private blinkT = -1;
  private twice = false;
  /** Little jumps of the eyes when nothing in particular holds them. */
  private readonly dart = new Vector3();
  private nextDart = 1;
  private time = 0;
  /** 0 parked … 1: wipers going (rain, tears). */
  wipe = 0;
  private wipePhase = 0;
  private night = 0;
  private readonly rand: () => number;

  constructor(
    private readonly rig: CarRig,
    private readonly uniforms: HeroUniforms,
    seed = 0xca7,
  ) {
    this.rand = mulberry32(seed);
  }

  /** How brightly its headlamps shine on what is in front of it: by night, eyes open. */
  get shining(): number {
    return this.night * (1 - this.asleep) * (1 - this.blink);
  }

  setNight(a: number): void {
    this.night = a;
  }

  startle(): void {
    if (this.blinkT < 0) this.blinkT = 0;
  }

  /**
   * `wish`: the face to make. `lookAt`: where the eyes go, in the body's frame (metres from the
   * middle of the face), or null for nowhere in particular. `hold` 0 … 1: how much that holds them.
   */
  update(f: FrameState, pose: CarPose, wish: Float32Array, lookAt: Vector3, hold: number, snap: boolean, dt: number): void {
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.time += dt;
    const x = this.now;
    const v = this.v;
    // Lids and mouth are quick, and everything overshoots a touch.
    springCoefficients(hz(7.5), 0.62, dt, co);
    for (let i = 0; i < F.art; i++) {
      const to = Number.isFinite(wish[i]) ? wish[i] : 0;
      if (snap) {
        x[i] = to;
        v[i] = 0;
        continue;
      }
      const d = x[i] - to;
      x[i] = to + co.a * d + co.b * v[i];
      v[i] = co.c * d + co.d * v[i];
      if (!Number.isFinite(x[i] + v[i])) {
        x[i] = to;
        v[i] = 0;
      }
    }
    x[F.art] = wish[F.art] || this.artBase;
    x[F.tailArt] = wish[F.tailArt] || (this.artBase === 1 ? 1 : 0);
    if (this.asleep > 0) this.sleep(this.asleep);

    // --- Eyes ---
    look.copy(lookAt);
    if (!(look.lengthSq() > 1e-6) || !Number.isFinite(look.lengthSq())) look.set(0, 0, 10);
    const near = look.length();
    this.nextDart -= dt;
    if (this.nextDart <= 0) {
      this.nextDart = 0.5 + 1.9 * this.rand();
      this.dart.set((this.rand() - 0.5) * 0.7, (this.rand() - 0.5) * 0.3, 0);
      if (this.rand() < 0.4) this.dart.set(0, 0, 0);
    }
    const free = 1 - Math.min(1, Math.max(0, hold));
    let gx = clamp(Math.atan2(look.x, Math.max(look.z, 0.12 * near)) / 0.95, -1, 1) + x[F.gazeX] + this.dart.x * free;
    let gy = clamp(Math.atan2(look.y, Math.hypot(look.x, look.z)) / 0.85, -1, 1) + x[F.gazeY] + this.dart.y * free;
    if (x[F.art] === 2) {
      gx = 0;
      gy = 0;
    }
    gx = clamp(gx, -1, 1);
    gy = clamp(gy, -1, 1);
    if (snap) {
      this.gazeX.snap(gx);
      this.gazeY.snap(gy);
    } else {
      this.gazeX.step(gx, dt);
      this.gazeY.step(gy, dt);
    }
    if (!Number.isFinite(this.gazeX.x + this.gazeX.v)) this.gazeX.snap(0);
    if (!Number.isFinite(this.gazeY.x + this.gazeY.v)) this.gazeY.snap(0);
    this.gaze.set(this.gazeX.x, this.gazeY.x, 0);
    const u = this.uniforms;
    // Things close by make it squint inwards.
    const cross = x[F.cross] + clamp((0.32 / Math.max(near, 0.5) - 0.04) * hold, 0, 0.3);
    u.uGaze.value.set(clamp(this.gazeX.x, -1.1, 1.1), clamp(this.gazeY.x, -1.1, 1.1), clamp(x[F.pupil], 0.3, 1.4), clamp(cross, -0.1, 0.4));
    this.blinks(dt);
    const shut = this.blink;
    const base = this.lidBase;
    const tilt = clamp(x[F.tilt], -1, 1);
    const bow = clamp(x[F.bow], -1, 1);
    u.uLidL.value.set(lid(x[F.upL], base, shut), Math.max(clamp(x[F.lowL], 0, 1), shut * 0.55), tilt, bow);
    u.uLidR.value.set(lid(x[F.upR], base + 0.3 * this.posh, shut), Math.max(clamp(x[F.lowR], 0, 1), shut * 0.55), tilt, bow);
    u.uEyeArt.value.x = x[F.art];
    u.uEyeArt.value.y = this.asleep;
    u.uEyeArt.value.z = Math.max(this.night * 1.5, this.beams);
    u.uMisc.value.w = this.night;

    // --- Mouth ---
    // The smile lives a little: it breathes, and quivers when it is very unhappy.
    const quiver = x[F.smile] < -0.6 ? 0.05 * Math.sin(this.time * 31) : 0;
    u.uMouth.value.set(clamp(x[F.smile] + quiver, -1, 1), clamp(x[F.open], 0, 1), clamp(x[F.width], 0.1, 0.32), clamp(x[F.skew], -1, 1));
    const round = clamp(x[F.round], 0, 1);
    // (A round mouth has no teeth to show.)
    u.uMouth2.value.set(1 - round, clamp(x[F.tongue], 0, 1), round, 0);

    // --- Behind ---
    const brake = f.inContact && f.throttle < 0.02 && pose.accel.z < -6 ? 0.8 : 0;
    u.uTail.value.set(clamp(x[F.tail] + brake + 0.25 * this.night, 0, 1.6), x[F.tailArt], clamp(x[F.tailTilt], -1, 1), clamp(Math.max(x[F.tailLid], shut * 0.8), 0, 1));

    // --- Things that move ---
    const M = heroMounts();
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      const lift = clamp(k === 0 ? x[F.browL] + 0.5 * this.posh : x[F.browR] - 0.2 * this.posh, -1.2, 1.4);
      const t = clamp(x[F.browTilt], -1.2, 1.2);
      // Peaks ride up over the lens, or come down over it, and lean.
      q.setFromAxisAngle(Z, -side * 0.3 * t).multiply(qa.setFromAxisAngle(X, -0.12 * Math.max(0, lift)));
      p.set(0, lift > 0 ? 0.05 * lift : 0.034 * lift, 0.012 * Math.abs(lift));
      p.y -= 0.012 * Math.max(0, -t);
      this.rig.set(k === 0 ? BONE.browL : BONE.browR, m.multiplyMatrices(pose.bodyLocal, M.eye[k]).multiply(local.compose(p, q, s.set(1, 1, 1))));
      this.rig.set(k === 0 ? BONE.eyeL : BONE.eyeR, m.multiplyMatrices(pose.bodyLocal, M.eye[k]));
    }
    // Ears: folded back by the wind or by worry, pricked by surprise; they lag and waggle.
    const wind = smoothstep(14, 45, f.speed);
    this.wag.step(clamp(x[F.ears], -1, 1) * 0.55 + 0.3 * wind + 0.05 * wind * Math.sin(this.time * 47), dt);
    if (!Number.isFinite(this.wag.x + this.wag.v)) this.wag.snap(0);
    const fold = clamp(this.wag.x, -0.6, 1.1);
    const flop = clamp(-pose.accel.y * 0.006, -0.25, 0.25);
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      q.setFromAxisAngle(Y, side * fold).multiply(qa.setFromAxisAngle(Z, side * (flop - 0.35 * Math.max(0, x[F.ears]) + 0.22 * Math.max(0, -x[F.ears]))));
      this.rig.set(k === 0 ? BONE.mirrorL : BONE.mirrorR, m.multiplyMatrices(pose.bodyLocal, M.mirror[k]).multiply(local.compose(p.set(0, 0, 0), q, s.set(1, 1, 1))));
    }
    this.wipers(pose, dt);
    // The dog agrees with every bump.
    this.nod.step(clamp(pose.accel.z * 0.03 - pose.accel.y * 0.035, -1, 1), dt);
    if (!Number.isFinite(this.nod.x + this.nod.v)) this.nod.snap(0);
    u.uCabin.value.z = clamp(this.nod.x * 1.6, -1.2, 1.2);
    u.uCabin.value.w = clamp(x[F.tailSmile], 0, 1);
    u.uMisc.value.x = (u.uMisc.value.x + dt) % 3600;
  }

  /** Whatever it feels, it does not show: every part of the face on its way back to being a car. */
  private sleep(k: number): void {
    const x = this.now;
    for (let i = 0; i < F.art; i++) x[i] += (PLAIN[i] - x[i]) * k;
    if (k > 0.5) x[F.art] = x[F.tailArt] = 0;
  }

  private blinks(dt: number): void {
    // One every couple of seconds, now and then two together (a car that is only a car does not).
    this.nextBlink -= dt * (this.asleep > 0.5 ? 0 : 1);
    if (this.nextBlink <= 0 && this.blinkT < 0) {
      this.blinkT = 0;
      this.nextBlink = 1.5 + 3.4 * this.rand();
      this.twice = this.rand() < 0.22;
    }
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const u = this.blinkT / BLINK;
      // Down fast, up slower.
      this.blink = u >= 1 ? 0 : u < 0.4 ? smoothstep(0, 0.4, u) : 1 - smoothstep(0.45, 1, u);
      if (u >= 1) {
        this.blinkT = this.twice ? 0 : -1;
        this.twice = false;
      }
    } else this.blink = 0;
  }

  private wipers(pose: CarPose, dt: number): void {
    const on = clamp(this.wipe, 0, 1);
    if (on > 0.01 || this.wipePhase > 0) {
      this.wipePhase += dt * 1.5;
      if (this.wipePhase >= 1) this.wipePhase = on > 0.01 ? this.wipePhase - 1 : 0;
    }
    const sweep = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.wipePhase);
    const M = heroMounts();
    for (let k = 0; k < 2; k++) {
      const parked = k === 0 ? 1.38 : 1.42;
      this.rig.set(k === 0 ? BONE.wiperL : BONE.wiperR, m.multiplyMatrices(pose.bodyLocal, M.wiper[k]).multiply(local.makeRotationZ(parked - 1.75 * sweep)));
    }
  }
}

const local = new Matrix4();

function lid(up: number, base: number, shut: number): number {
  const u = clamp(up, 0, 1);
  // Heavy lids stay heavy, but a wide-eyed face still opens them half way.
  return Math.max(u + base * (1 - u) * 0.9, shut);
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : Number.isFinite(x) ? x : 0;
}
