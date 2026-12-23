/**
 * Whatever is on the car without being part of it: hat, glasses, a load in a hand or on the roof, a
 * cardboard box over everything. Each hangs on springs of its own (a hat jumps off the roof in a fall
 * and comes back; a tower leans; googly eyes roll), and this writes their bones.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { EyesId, HatId } from '../contracts/cosmetics';
import type { CarryId, HeroActing } from '../contracts/story';
import type { CarArms } from './arms';
import type { CarPose } from './carPose';
import { Dangle } from './dangle';
import { type FrameState, smoothstep } from './frame';
import { EYES, GOOGLY, specsRest } from './hero/eyewear';
import { HATS, type HatForm } from './hero/hats';
import { BOX, FLAG_LINKS, LOADS, type LoadForm, loadCount } from './hero/loads';
import { heroMounts } from './hero/mounts';
import { BONE, CARRY_LINKS, type CarRig } from './hero/rig';
import { Spring, hz } from './spring';
import { F } from './wish';

const m = new Matrix4();
const n = new Matrix4();
const local = new Matrix4();
const q = new Quaternion();
const q2 = new Quaternion();
const e = new Euler();
const p = new Vector3();
const p2 = new Vector3();
const p3 = new Vector3();
const at = new Vector3();
const s = new Vector3();
const one = new Vector3(1, 1, 1);
const SPECS = specsRest();

/** out = turn by `r` about `c`, with a scale about it too. */
function hinge(r: Quaternion, c: Vector3, scale: Vector3 = one, shift: Vector3 | null = null): Matrix4 {
  p2.copy(c).multiply(scale).applyQuaternion(r);
  at.subVectors(c, p2);
  if (shift) at.add(shift);
  return local.compose(at, r, scale);
}

export class Worn {
  hat: Exclude<HatId, 'none'> | null = null;
  eyes: EyesId = 'standard';
  /** What is drawn as the load now, and how many of it. */
  load: Exclude<CarryId, 'arm'> | null = null;
  count = 1;
  roof = false;
  /** 0 … 1: how much of the box is there. */
  boxed = 0;
  private readonly rock = new Dangle(4, 0.2, 0.01, 0.3);
  private readonly tip = new Dangle(3, 0.2, 0.02, 0.5);
  private readonly sway = new Dangle(3, 0.2, 0.01, 0.3);
  /** Height off the roof and how fast; how far it has turned about; how stretched it is. */
  private air = 0;
  private airV = 0;
  private spin = 0;
  private readonly stretch = new Spring(0, hz(2.6), 0.28);
  private readonly slide = new Spring(0, hz(3.4), 0.4);
  /** A load arrives with a bounce. */
  private readonly grow = new Spring(1, hz(4.2), 0.42);
  private readonly drop = new Spring(1, hz(2.4), 0.5);
  private readonly pupils = [new Float32Array(4), new Float32Array(4)];
  private time = 0;

  constructor(private readonly rig: CarRig) {}

  reset(): void {
    this.rock.reset();
    this.tip.reset();
    this.sway.reset();
    this.air = this.airV = 0;
    this.stretch.snap(0);
  }

  wearHat(id: HatId): void {
    const next = id === 'none' ? null : id;
    if (next === this.hat) return;
    this.hat = next;
    if (!next) return;
    const h = HATS[next];
    [this.rock.hz, this.rock.zeta, this.rock.gain, this.rock.limit] = h.rock;
    [this.tip.hz, this.tip.zeta, this.tip.gain, this.tip.limit] = h.tip;
    this.rock.reset();
    this.tip.reset();
    // It drops on from a hand's height.
    this.air = h.hop ? 0.3 : 0;
    this.airV = 0;
  }

  /** A slap on the back, a landing: everything loose jumps. */
  jolt(x: number, z: number, up: number): void {
    this.rock.kick(x, z);
    this.tip.kick(1.6 * x, 1.6 * z);
    this.sway.kick(x, z);
    if (this.hat && HATS[this.hat].hop) this.airV += up;
    for (const g of this.pupils) {
      g[2] += 1.4 * z;
      g[3] += 1.1 * up;
    }
  }

  update(f: FrameState, pose: CarPose, arms: CarArms, face: Float32Array, acting: HeroActing | null, dt: number): void {
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.time += dt;
    this.box(pose, acting, dt);
    this.wearing(f, pose, dt);
    this.glasses(pose, face, dt);
    this.carrying(f, pose, arms, acting, dt);
  }

  // --- The hat -----------------------------------------------------------------------------------

  private wearing(f: FrameState, pose: CarPose, dt: number): void {
    if (!this.hat) return;
    const form: HatForm = HATS[this.hat];
    const { rig } = this;
    const a = pose.accel;
    this.rock.step(a.x, a.z, dt);
    this.tip.step(a.x, a.z, dt);
    // Off the roof when the roof falls away from under it, and back with a bounce.
    const hop = form.hop ?? 0;
    if (hop > 0 && dt > 0) {
      const falling = Math.max(0, -f.velocity.dot(f.up));
      const g = 20 + Math.max(-14, a.y);
      const lift = Math.min(26, 0.06 * falling * falling);
      const steps = Math.max(1, Math.ceil(dt * 120));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        this.airV += (lift - Math.max(4, g) - (90 * this.air * this.air) / hop - 3.5 * this.airV) * h;
        this.air += this.airV * h;
        if (this.air < 0) {
          this.air = 0;
          this.airV = this.airV < -0.7 ? -0.32 * this.airV : 0;
        }
      }
      if (!Number.isFinite(this.air + this.airV)) this.air = this.airV = 0;
      this.air = Math.min(this.air, hop * 1.6);
    } else if (hop === 0) this.air = this.airV = 0;
    const climb = Math.min(1, Math.max(-1, f.velocity.dot(f.up) / 16));
    this.stretch.step((form.rise ?? 0) * 0.34 * climb - Math.min(0.2, Math.max(-0.2, a.y * 0.004)), dt);
    if (!Number.isFinite(this.stretch.x + this.stretch.v)) this.stretch.snap(0);
    const breath = form.breath ? 1 + form.breath * 2.2 * Math.sin(this.time * 1.9) : 1;
    const land = 1 - Math.min(0.16, Math.max(-0.1, -this.airV * (this.air < 0.02 ? 0.05 : 0)));
    q.setFromEuler(e.set(this.rock.x + 0.25 * this.air, 0, this.rock.z));
    const M = n.multiplyMatrices(pose.bodyLocal, heroMounts().roof);
    if (this.boxed > 0) M.multiply(local.makeTranslation(0, (BOX.cy + BOX.y - heroMounts().roof.elements[13] + 0.02) * this.boxed, 0));
    M.multiply(local.compose(p.set(0, this.air, 0), q, s.set(1 / Math.sqrt(land), land * breath, 1 / Math.sqrt(land))));
    rig.set(BONE.hat, M);
    // The loose part.
    const k = 1 + Math.min(0.5, Math.max(-0.3, this.stretch.x));
    let nodX = this.tip.x;
    let nodZ = this.tip.z;
    let turn = 0;
    if (form.spin === 'swish') {
      // Animals look about.
      turn = 0.42 * look(this.time * 0.31) + 0.08 * Math.sin(this.time * 0.9);
      nodX += 0.05 * Math.sin(this.time * 1.9) + 0.1 * look(this.time * 0.23 + 4);
      nodZ += this.hat === 'cow' ? 0.035 * Math.sin(this.time * 5.4) : 0.08 * look(this.time * 0.27 + 9);
    } else if (form.spin === 'peep') turn = 0.3 * look(this.time * 0.8);
    q.setFromEuler(e.set(nodX, turn, nodZ));
    p.fromArray(form.tipAt);
    rig.set(BONE.hatTip, m.multiplyMatrices(M, hinge(q, p, s.set(1 / Math.sqrt(k), k, 1 / Math.sqrt(k)))));
    const c = p.fromArray(form.spinAt ?? form.tipAt);
    switch (form.spin) {
      case 'wind': {
        // Round and round, with the wind; and a little by itself.
        this.spin = (this.spin + (2.5 + 1.15 * f.speed) * dt) % (Math.PI * 200);
        q.setFromEuler(e.set(0, this.spin, 0));
        rig.set(BONE.hatSpin, m.multiplyMatrices(M, hinge(q, c)));
        break;
      }
      case 'swish': {
        const t = this.time;
        q.setFromEuler(e.set(-0.14 + 0.16 * Math.sin(t * 0.83) - 0.5 * smoothstep(8, 40, f.speed), 0.34 * Math.sin(t * 1.27) + 0.22 * Math.sin(t * 2.9 + 1) * look(t * 0.4), this.tip.z * 0.8));
        rig.set(BONE.hatSpin, m.multiplyMatrices(M, hinge(q, c)));
        break;
      }
      case 'peep': {
        // Always hungry.
        const up = 0.035 * Math.abs(Math.sin(this.time * 6.3)) * (0.5 + 0.5 * look(this.time * 0.6));
        q.setFromEuler(e.set(-0.1 + this.tip.x, 0.1 * Math.sin(this.time * 3.1), this.tip.z));
        rig.set(BONE.hatSpin, m.multiplyMatrices(M, hinge(q, c, one, p3.set(0, up, 0))));
        break;
      }
      default:
        rig.set(BONE.hatSpin, M);
    }
  }

  // --- Glasses -----------------------------------------------------------------------------------

  private glasses(pose: CarPose, face: Float32Array, dt: number): void {
    const form = EYES[this.eyes] ?? EYES.standard;
    if (form.googly) {
      for (let k = 0; k < 2; k++) this.pupil(k, pose, dt);
      return;
    }
    // Down the nose for a proper look, and pushed back up.
    this.slide.step(form.slides ? smoothstep(0.35, 0.8, face[F.round] + 0.6 * Math.max(0, face[F.browL] - 0.6)) : 0, dt);
    if (!Number.isFinite(this.slide.x + this.slide.v)) this.slide.snap(0);
    const d = this.slide.x;
    q.setFromEuler(e.set(0.16 * d, 0, 0));
    this.rig.set(BONE.specs, m.multiplyMatrices(pose.bodyLocal, SPECS).multiply(local.compose(p.set(0, -0.16 * d, 0.035 * d), q, one)));
  }

  /** A pupil in a dish: falls to the bottom of it, whichever way that is just now, and rattles. */
  private pupil(k: number, pose: CarPose, dt: number): void {
    const g = this.pupils[k];
    const R = GOOGLY.reach;
    // Down in the eye's plane (the car's up may be anywhere in a flip: weight is what it feels).
    const ax = -pose.accel.x * 0.5;
    const ay = -9 - pose.accel.y * 0.5;
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (let i = 0; i < steps && dt > 0; i++) {
      g[2] += (ax * (1 + 0.15 * k) - 1.1 * g[2]) * h;
      g[3] += (ay * (1 - 0.12 * k) - 1.1 * g[3]) * h;
      g[0] += g[2] * h;
      g[1] += g[3] * h;
      const r = Math.hypot(g[0], g[1]);
      if (r > R) {
        const nx = g[0] / r;
        const ny = g[1] / r;
        g[0] = nx * R;
        g[1] = ny * R;
        const v = g[2] * nx + g[3] * ny;
        if (v > 0) {
          g[2] -= 1.55 * v * nx;
          g[3] -= 1.55 * v * ny;
        }
      }
    }
    if (!Number.isFinite(g[0] + g[1] + g[2] + g[3])) g.fill(0);
    this.rig.set(k === 0 ? BONE.specs : BONE.spare, m.multiplyMatrices(pose.bodyLocal, heroMounts().eye[k]).multiply(local.makeTranslation(g[0], g[1], GOOGLY.z)));
  }

  // --- The load ----------------------------------------------------------------------------------

  /** What the story has the car carry, as far as it is a thing of its own (a pulled-off arm is drawn by the arms). */
  want(acting: HeroActing | null): void {
    const c = acting?.carry;
    const item = c && c.item && c.item !== 'arm' && c.item in LOADS ? c.item : null;
    if (item !== this.load) {
      this.load = item;
      this.grow.snap(0.25);
      this.sway.reset();
      if (item) [this.sway.hz, this.sway.zeta, this.sway.gain, this.sway.limit] = LOADS[item].sway;
    }
    if (!item || !c) return;
    const count = loadCount(item, c.count);
    if (count !== this.count) this.sway.kick(1.2, 0.8);
    this.count = count;
    this.roof = c.roof === true;
  }

  private carrying(f: FrameState, pose: CarPose, arms: CarArms, acting: HeroActing | null, dt: number): void {
    const id = this.load;
    if (!id || !acting) return;
    const form: LoadForm = LOADS[id];
    const c = acting.carry;
    this.grow.step(1, dt);
    if (!Number.isFinite(this.grow.x + this.grow.v)) this.grow.snap(1);
    this.sway.step(pose.accel.x, pose.accel.z, dt);
    const num = (x: number): number => (Number.isFinite(x) ? Math.min(1.4, Math.max(-1.4, x)) : 0);
    // Its lean from the play layer (+ to the car's right, + ahead), and some of its own.
    const leanZ = num(c.leanX) + this.sway.z;
    let leanX = num(c.leanZ) + this.sway.x;
    const wind = smoothstep(3, 34, f.speed);
    if (form.floats) leanX -= 1.15 * wind + 0.05 * Math.sin(this.time * 1.7);
    s.setScalar(Math.min(1.25, Math.max(0.05, this.grow.x)));
    const M = n;
    if (this.roof) {
      M.multiplyMatrices(pose.bodyLocal, heroMounts().roof);
      if (this.boxed > 0) M.multiply(local.makeTranslation(0, (BOX.cy + BOX.y - heroMounts().roof.elements[13]) * this.boxed, 0));
      if (form.roof) M.multiply(form.roof);
      M.multiply(local.makeScale(s.x, s.y, s.z));
    } else {
      // In the hand, but standing up straight: it is the car's floor that is level, not the wrist.
      const left = c.hand !== 'right';
      if (form.grip === 'between') {
        arms.palmOf('left', p);
        arms.palmOf('right', p2);
        p.add(p2).multiplyScalar(0.5);
      } else arms.palmOf(left ? 'left' : 'right', p);
      if (form.grip === 'fist') p.addScaledVector(arms.palmDirection(left ? 'left' : 'right', p2), 0.035);
      M.compose(p, pose.bodyQ, s);
    }
    this.chain(id, form, M, leanX, leanZ, f);
  }

  private chain(id: Exclude<CarryId, 'arm'>, form: LoadForm, M: Matrix4, leanX: number, leanZ: number, f: FrameState): void {
    const { rig } = this;
    const t = this.time;
    if (id === 'cat') {
      const h = HATS.cat;
      const breath = 1 + 0.026 * Math.sin(t * 1.9);
      m.copy(M).multiply(local.compose(p.set(0, 0, 0), q.setFromEuler(e.set(leanX * 0.3, 0, leanZ * 0.3)), s.set(1, breath, 1)));
      rig.set(BONE.carry0, m);
      M.copy(m);
      q.setFromEuler(e.set(leanX * 0.5 + 0.05 * Math.sin(t * 1.9), 0.42 * look(t * 0.31), leanZ * 0.5 + 0.08 * look(t * 0.27 + 9)));
      rig.set(BONE.carry0 + 1, m.multiplyMatrices(M, hinge(q, p.fromArray(h.tipAt))));
      q.setFromEuler(e.set(-0.14 + 0.16 * Math.sin(t * 0.83), 0.34 * Math.sin(t * 1.27) + 0.2 * Math.sin(t * 2.9 + 1), leanZ));
      rig.set(BONE.carry0 + 2, m.multiplyMatrices(M, hinge(q, p.fromArray(h.spinAt!))));
      return;
    }
    if (id === 'flag') {
      q.setFromEuler(e.set(leanX, 0, leanZ));
      m.copy(M).multiply(local.makeRotationFromQuaternion(q));
      rig.set(BONE.carry0, m);
      const wind = 0.35 + 0.65 * smoothstep(2, 22, f.speed);
      for (let k = 0; k < FLAG_LINKS.length; k++) {
        const a = (0.16 + 0.13 * k) * wind * Math.sin(t * (6 + 7 * wind) - k * 1.15);
        // With no wind at all it hangs.
        m.multiply(hinge(q.setFromEuler(e.set(k === 0 ? 0.35 * (1 - wind) : 0.12 * (1 - wind), a, 0)), p.set(0, 0.98, FLAG_LINKS[k])));
        rig.set(BONE.carry0 + 1 + k, m);
      }
      return;
    }
    // A tower: each link leans its share, the ones further along more.
    const joints = form.joints(this.count);
    const links = Math.min(CARRY_LINKS, joints.length + 1);
    const total = (links * (links + 1)) / 2;
    m.copy(M);
    for (let k = 0; k < CARRY_LINKS; k++) {
      if (k < links) {
        const share = (k + 1) / total;
        let ax = leanX * share * (form.floats ? 1 : 1.25);
        let az = leanZ * share * (form.floats ? 1 : 1.25);
        if (form.life === 'kick' && k >= 2) {
          // Swimming for the shore.
          ax += 0.26 * Math.sin(t * 9 + k * 0.9) + (this.roof ? 0.12 * k * smoothstep(6, 30, f.speed) : 0);
          az += 0.12 * Math.sin(t * 7.3 + k);
        } else if (form.life === 'kick') ax += 0.05 * Math.sin(t * 5 + k);
        q2.setFromEuler(e.set(ax, 0, az));
        m.multiply(hinge(q2, k === 0 ? p.set(0, 0, 0) : p.set(0, joints[k - 1], 0)));
      }
      rig.set(BONE.carry0 + k, m);
    }
  }

  // --- The box -----------------------------------------------------------------------------------

  private box(pose: CarPose, acting: HeroActing | null, dt: number): void {
    const on = acting?.disguise === true;
    // It comes down over the car, and goes up and away.
    this.drop.step(on ? 0 : 1, dt);
    if (!Number.isFinite(this.drop.x + this.drop.v)) this.drop.snap(on ? 0 : 1);
    const k = on ? this.drop.x : 1;
    this.boxed = on ? Math.min(1, Math.max(0, 1 - Math.abs(k))) : 0;
    if (!on) {
      this.drop.snap(1);
      return;
    }
    const lift = Math.max(-0.02, 1.7 * k);
    q.setFromEuler(e.set(0.05 * Math.sin(this.time * 0.9) * k + pose.accel.z * -0.0016, 0, pose.accel.x * 0.0018));
    this.rig.set(BONE.disguise, m.multiplyMatrices(pose.bodyLocal, hinge(q, p.set(0, 0.2, 0), one, p3.set(0, lift, 0))));
  }
}

/** Glances: somewhere for a while, then somewhere else, quickly (−1 … 1). */
function look(t: number): number {
  const i = Math.floor(t);
  const u = t - i;
  const a = hash(i);
  const b = hash(i + 1);
  return a + (b - a) * smoothstep(0.82, 1, u);
}

function hash(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}
