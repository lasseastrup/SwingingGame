/**
 * The Moon: a small round world with somebody in it, who is very old, very large and very shy.
 *
 * It is the ground of the last mission, so nothing it does may move that: all of its acting is in its
 * face, which the shader draws (moon/skin.ts) from the few numbers worked out here, and, once it has
 * been given them, in its arms, which are a puppet's (moon/arms.ts). Asleep, it breathes, and letters
 * rise from it.
 *
 * Nobody up there is in a hurry. Every part of its face goes to where a gesture wants it at a pace of
 * its own: lids first, then the brows, and the smile takes its time.
 *
 * Lengths here are in radii (`ActorOptions.scale` says how many metres one is), in its own frame: x to
 * its left (the right of whoever looks at it), y up, z the way it looks.
 */
import { BufferAttribute, BufferGeometry, Mesh, type IUniform, type Material, type Texture } from 'three';
import type { ActorGesture, ActorOptions } from '../../../contracts/story';
import type { Vec3 } from '../../../contracts/world';
import { FACE, relief } from '../moonShape';
import type { Part, Player } from '../player';
import { LIMB, NODE, POSE_TEXELS, T_HANDS } from '../puppet/layout';
import { writeLook } from '../puppet/look';
import { nodePoint, writeHose, writeMisc, writeNode, writeRoot } from '../puppet/rig';
import type { Troupe } from '../troupe';
import { GLOVE, HOSE, MOON_ARMS, MOON_ZS, PALM, ROOT, aimNode, moonLook } from './moon/arms';
import { moonDust, moonGround } from './moon/ground';
import { moonFace, moonSkin, type MoonFace } from './moon/skin';
import { hypot } from '../puppet/hypot';

const { sin, cos, min, max, abs, exp, sqrt, floor, sign, PI } = Math;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A course of values: [seconds, value], eased from each to the next. */
type Course = readonly (readonly [number, number])[];
function along(course: Course, t: number): number {
  if (t <= course[0][0]) return course[0][1];
  for (let i = 1; i < course.length; i++) {
    const [b, y] = course[i];
    if (t < b) {
      const [a, x] = course[i - 1];
      return mix(x, y, smooth((t - a) / (b - a)));
    }
  }
  return course[course.length - 1][1];
}

// ---------------------------------------------------------------------------------------------
// The ground, for all of them

/**
 * Where the ground comes from: worked out a little at a time from the moment the city stands, a minute
 * or an hour before anybody gets there; at once for whoever cannot wait.
 */
export class Quarry {
  readonly dust: IUniform<Texture | null> = { value: null };
  /** Never drawn: it has the Moon's program made ready with all the others. */
  readonly sample: Mesh;
  private geometry: BufferGeometry | null = null;
  private readonly ground = moonGround();
  private readonly grains = moonDust();

  constructor() {
    const g = new BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['aTone', 2]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(3 * size), size));
    g.setIndex(new BufferAttribute(new Uint16Array(3), 1));
    this.sample = new Mesh(g, moonSkin(moonFace(this.dust)));
    this.sample.name = 'moon-sample';
    this.sample.visible = false;
  }

  /** Work for this many milliseconds. Is there more to do? */
  dig(ms: number): boolean {
    const until = performance.now() + ms;
    do {
      if (!this.dust.value) this.dust.value = this.grains.next().value ?? null;
      else if (!this.geometry) this.geometry = this.ground.next().value ?? null;
      else return false;
    } while (performance.now() < until);
    return true;
  }

  get all(): BufferGeometry {
    while (this.dig(1000));
    return this.geometry!;
  }

  dispose(): void {
    this.dust.value?.dispose();
    this.geometry?.dispose();
    this.sample.geometry.dispose();
    (this.sample.material as Material).dispose();
  }
}

// ---------------------------------------------------------------------------------------------
// The face

/** What it is made of, and how quickly each part of it goes where it is wanted (1/s). */
const PACE = {
  openL: 6,
  openR: 6,
  /** Of the pupils. */
  size: 3.5,
  /** Brows: up, and up in the middle: worried. */
  highL: 3.4,
  tiltL: 2.6,
  highR: 3.4,
  tiltR: 2.6,
  /** The mouth: how much of a smile, half its width, how open and how round. */
  curve: 1.5,
  wide: 2,
  gape: 13,
  round: 7,
  blush: 1,
  /** Eyes shut with joy; full of something; the mouth askew. */
  happy: 3.4,
  tears: 0.8,
  lop: 2.4,
  /** Looking somewhere else than at whatever it was told to: where to (−1 … 1), and how much of that. */
  lookX: 5,
  lookY: 5,
  away: 4.2,
} as const;
type Feature = keyof typeof PACE;
const FEATURES = Object.keys(PACE) as Feature[];
type Face = Record<Feature, number>;

const REST: Face = {
  openL: 0.8, openR: 0.8, size: 1, highL: 0, tiltL: 0.3, highR: 0, tiltR: 0.3, curve: 1.8, wide: 0.14, gape: 0, round: 0,
  blush: 1, happy: 0, tears: 0, lop: 0, lookX: 0, lookY: 0, away: 0,
};

/** Waking takes two and a half seconds: one lid, the other, a blink; and then it notices. */
const LID_1: Course = [[0.3, 0], [0.95, 0.46], [1.4, 0.4], [1.58, 0], [1.72, 0], [2.0, 0.68], [2.12, 0.66], [2.34, 1]];
const LID_2: Course = [[0.85, 0], [1.36, 0.36], [1.42, 0.36], [1.58, 0], [1.74, 0], [2.04, 0.62], [2.12, 0.62], [2.34, 1]];
const NOTICE = 2.1;
/** Dozing off: it fights that a little. */
const NOD: Course = [[0, 0.8], [0.7, 0.34], [1.0, 0.62], [1.7, 0.1], [1.95, 0.3], [2.7, 0]];
/** A breath, out and in (s): the mission's gusts come as often. */
const BREATH = 3.4;

// ---------------------------------------------------------------------------------------------
// The arms

/** Where they go in, for a side whose own direction is +x. */
const SHOULDER = [0.985, -0.15, 0.12] as const;

/** One of them: where its hand is wanted and where that has got to. x is outwards, whichever side it is on. */
class Arm {
  /** 0 not there … 1 full size (and a little over, for the wobble). */
  grown = 0;
  /** Wrist (0–2), the way the palm looks (3–5), the way the fingers point (6–8), where the hose sets out for (9–11); spread, index, curl and thumb (12–15). */
  readonly want = new Float64Array(16);
  readonly now = new Float64Array(16);
  private readonly v = new Float64Array(16);
  private readonly path = new Float64Array(12);

  constructor(readonly side: 1 | -1) {}

  /** The wrist at a point. */
  wrist(x: number, y: number, z: number, nx: number, ny: number, nz: number, fx: number, fy: number, fz: number): this {
    const w = this.want;
    w[0] = x;
    w[1] = y;
    w[2] = z;
    w[3] = nx;
    w[4] = ny;
    w[5] = nz;
    w[6] = fx;
    w[7] = fy;
    w[8] = fz;
    // Out of the shoulder and on in the general direction, hanging a little.
    return this.elbow(0.52, -0.2 + 0.12 * (y - SHOULDER[1]), 0.1 + 0.18 * z);
  }

  /** The middle of the palm at a point. */
  palm(x: number, y: number, z: number, nx: number, ny: number, nz: number, fx: number, fy: number, fz: number): this {
    const lf = hypot(fx, fy, fz);
    fx /= lf;
    fy /= lf;
    fz /= lf;
    const d = nx * fx + ny * fy + nz * fz;
    nx -= fx * d;
    ny -= fy * d;
    nz -= fz * d;
    const ln = hypot(nx, ny, nz);
    nx /= ln;
    ny /= ln;
    nz /= ln;
    const a = PALM[1] * GLOVE, b = PALM[2] * GLOVE;
    return this.wrist(x - fx * a - nx * b, y - fy * a - ny * b, z - fz * a - nz * b, nx, ny, nz, fx, fy, fz);
  }

  elbow(x: number, y: number, z: number): this {
    this.want[9] = x;
    this.want[10] = y;
    this.want[11] = z;
    return this;
  }

  fingers(spread: number, index: number, curl: number, thumb: number): this {
    this.want[12] = spread;
    this.want[13] = index;
    this.want[14] = curl;
    this.want[15] = thumb;
    return this;
  }

  /** The middle of its palm now (x outwards). */
  middle(out: Vec3): Vec3 {
    const w = this.now;
    const a = PALM[1] * GLOVE, b = PALM[2] * GLOVE;
    out.x = w[0] + w[6] * a + w[3] * b;
    out.y = w[1] + w[7] * a + w[4] * b;
    out.z = w[2] + w[8] * a + w[5] * b;
    return out;
  }

  push(x: number, y: number, z: number): void {
    this.v[0] += x;
    this.v[1] += y;
    this.v[2] += z;
  }

  /** Thirty metres of rubber: it gets there in a second, and goes on a little. */
  move(dt: number, cut: boolean): void {
    const { want, now, v } = this;
    if (cut) {
      now.set(want);
      v.fill(0);
      return;
    }
    const n = max(1, Math.ceil(dt / 0.02));
    const h = dt / n;
    for (let i = 0; i < 16; i++) {
      const k = i < 12 ? 27 : 46, c = i < 12 ? 7.1 : 11;
      for (let j = 0; j < n; j++) {
        v[i] += ((want[i] - now[i]) * k - v[i] * c) * h;
        now[i] += v[i] * h;
      }
    }
  }

  write(out: Float32Array, row: number): void {
    const { side: s, now: w, grown: g, path: q } = this;
    const right = s < 0;
    const node = right ? NODE.handR : NODE.handL;
    // It grows out of the shoulder: everything it has is so much of the way there.
    const x = SHOULDER[0] + (w[0] - SHOULDER[0]) * g, y = SHOULDER[1] + (w[1] - SHOULDER[1]) * g, z = SHOULDER[2] + (w[2] - SHOULDER[2]) * g;
    aimNode(node, x * s, y, z, w[3] * s, w[4], w[5], w[6] * s, w[7], w[8], GLOVE * g);
    writeNode(out, row, node);
    const l = 0.36 * g / max(1e-6, hypot(w[6], w[7], w[8]));
    q[0] = SHOULDER[0] * ROOT * s;
    q[1] = SHOULDER[1] * ROOT;
    q[2] = SHOULDER[2] * ROOT;
    q[3] = (SHOULDER[0] + w[9] * g) * s;
    q[4] = SHOULDER[1] + w[10] * g;
    q[5] = SHOULDER[2] + w[11] * g;
    q[6] = (x - w[6] * l) * s;
    q[7] = y - w[7] * l;
    q[8] = z - w[8] * l;
    q[9] = x * s;
    q[10] = y;
    q[11] = z;
    writeHose(out, row, right ? LIMB.armR : LIMB.armL, q, HOSE * g, HOSE * g);
    const o = handAt(row, right);
    for (let i = 0; i < 4; i++) out[o + i] = w[12 + i];
  }
}

/** Where a hand's fingers are in the pose texture. */
const handAt = (row: number, right: boolean) => (row * POSE_TEXELS + T_HANDS + (right ? 1 : 0)) * 4;

// ---------------------------------------------------------------------------------------------
// The whole

export class Moon implements Part {
  readonly afloat = true;
  readonly turns = false;
  readonly shade = 0;
  readonly tall: number;
  readonly reach: number;
  private readonly mesh: Mesh;
  private readonly skin: MoonFace;
  private readonly row: number;
  /** Metres a radius is. */
  private readonly size: number;

  readonly want: Face = { ...REST };
  private readonly now: Face = { ...REST };
  readonly left = new Arm(1);
  readonly right = new Arm(-1);
  /** Both of them there, as good as grown. */
  hands = false;

  private asleep = false;
  /** Something has happened since it was put there sleeping. */
  private roused = false;
  /** Seconds since it fell asleep or began to wake. */
  private since = 99;
  private blinkAt = 3;
  private blinks = 0;
  /** What it looks at, from its middle, and how much it cares; and where that turns each eye. */
  readonly near: Vec3 = { x: 0, y: 0, z: 9 };
  private readonly gaze = new Float64Array(4);
  /** Of the two eyes: how close by the thing is that they look at (0–1). */
  private close = 0;
  private met = 0;
  private zs = 0;
  /** The car, in radii from its middle, and the way that points: whoever is about casts a shade on it. */
  private readonly guest: Vec3 = { x: 0, y: 0, z: 9 };
  private readonly eye: Vec3 = { x: 0, y: 0, z: 9 };

  constructor(
    private readonly o: ActorOptions,
    private readonly troupe: Troupe,
    quarry: Quarry,
  ) {
    this.size = o.scale ?? 60;
    this.tall = this.size * 1.05;
    this.reach = this.size * 0.5;
    this.skin = moonFace(quarry.dust);
    this.mesh = new Mesh(quarry.all, moonSkin(this.skin));
    this.mesh.name = 'moon';
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.userData.castShadow = false;
    troupe.root.add(this.mesh);
    this.row = troupe.row();
    writeLook(troupe.looks, this.row, moonLook());
    troupe.dressed();
    if (o.variant === 'arms') this.left.grown = this.right.grown = 1;
  }

  strideOf(): number {
    return 1;
  }

  limb(side: 'left' | 'right', grown: number): void {
    this[side].grown = max(0, grown);
  }

  // -------------------------------------------------------------------------------------------
  // What the gestures say

  lids(left: number, right = left): void {
    this.want.openL = left;
    this.want.openR = right;
  }

  brows(high: number, worried: number, highR = high, worriedR = worried): void {
    this.want.highL = high;
    this.want.tiltL = worried;
    this.want.highR = highR;
    this.want.tiltR = worriedR;
  }

  mouth(curve: number, wide: number, gape = 0, round = 0, lop = 0): void {
    this.want.curve = curve;
    this.want.wide = wide;
    this.want.gape = gape;
    this.want.round = round;
    this.want.lop = lop;
  }

  feel(blush: number, happy = 0, tears = 0): void {
    this.want.blush = blush;
    this.want.happy = happy;
    this.want.tears = tears;
  }

  /** Look somewhere else for once: to its left (+) and up. */
  glance(x: number, y: number, k = 1): void {
    this.want.lookX = x;
    this.want.lookY = y;
    this.want.away = k;
  }

  // -------------------------------------------------------------------------------------------
  // Every frame

  act(p: Player, dt: number, cut: boolean): void {
    const { want, now } = this;
    const { cue, gesture } = p;
    for (const f of FEATURES) want[f] = REST[f];
    this.hands = min(this.left.grown, this.right.grown) > 0.9;
    if (gesture !== 'idle' && gesture !== 'faint') this.roused = true;
    const asleep = gesture === 'faint' || (this.o.variant === 'asleep' && !this.roused);
    if (cut) this.since = 99;
    else if (asleep !== this.asleep) this.since = 0;
    else this.since += dt;
    this.asleep = asleep;

    this.find(p);
    restHands(this, cue.clock);
    const t = asleep ? this.since : min(cue.t, this.since > 90 ? 99 : max(0, this.since - 1.2));
    (GESTURES[gesture] ?? GESTURES.idle!)(this, t, cue.clock);
    const said = p.speaking ? p.level : gesture === 'talk' && !asleep ? chatter(cue.clock) : 0;
    if (said > 0.02) {
      // Not much of a mouth, and not used to this.
      want.gape = max(want.gape, 0.012 + 0.082 * said);
      want.round = max(want.round, 0.2 + 0.3 * sin(cue.clock * 2.9) + 0.25 * sin(cue.clock * 4.7 + 1));
    }

    let notice = 1;
    if (asleep) this.sleep(cue.clock);
    else if (this.since < 4) notice = this.wake(this.since);
    for (const f of FEATURES) {
      // (Falling asleep and waking are drawn out already.)
      const pace = PACE[f] * (this.since < 3 && (f === 'openL' || f === 'openR') ? 3 : 1);
      now[f] += (want[f] - now[f]) * (cut ? 1 : 1 - exp(-dt * pace));
    }
    this.look(dt, cut, notice);
    this.dress(cue.clock);

    this.left.move(dt, cut);
    this.right.move(dt, cut);
    this.meet(p, dt);
    this.write(p, cue.clock);
  }

  /** What there is to look at, in radii from its middle. */
  private find(p: Player): void {
    const s = p.stand, n = this.near;
    const hero = p.focus.hero;
    let to: Vec3 = hero;
    let care = p.target ? 1 : 0;
    if (p.target) to = p.target;
    let x = to.x - s.x, y = to.y - s.y, z = to.z - s.z;
    const k = 1 / this.size;
    n.x = (s.lx * x + s.ly * y + s.lz * z) * k;
    n.y = (s.ux * x + s.uy * y + s.uz * z) * k;
    n.z = (s.fx * x + s.fy * y + s.fz * z) * k;
    // Nobody has told it where to look: at whoever is on its face.
    if (!p.target && hypot(n.x, n.y, n.z) < 1.8 && n.z > 0.3) care = 0.9;
    this.heed = care;
    const e = p.focus.camera, q = this.eye;
    x = e.x - s.x;
    y = e.y - s.y;
    z = e.z - s.z;
    q.x = (s.lx * x + s.ly * y + s.lz * z) * k;
    q.y = (s.ux * x + s.uy * y + s.uz * z) * k;
    q.z = (s.fx * x + s.fy * y + s.fz * z) * k;
  }
  heed = 0;

  private sleep(clock: number): void {
    const { want, since } = this;
    const open = along(NOD, since);
    this.lids(open, open * 0.86);
    const deep = smooth((since - 2) / 1.5);
    // In through the mouth, which is small for that much air; out again with less of it.
    const u = (clock / BREATH) % 1;
    const into = u < 0.42 ? sin((u / 0.42) * PI) : 0;
    const out = u > 0.46 ? sin(((u - 0.46) / 0.54) * PI) : 0;
    want.gape = deep * (0.052 * into + 0.02 * out);
    want.round = deep * (0.35 * into + 0.75 * out);
    want.curve = mix(1.5, 0.5, max(into, out) * deep);
    want.wide = 0.125;
    this.brows(0.014 * into * deep - 0.004, 0.24 + 0.06 * into);
    want.blush = 0.95;
    want.away = 0;
  }

  /** How much it has noticed anybody yet. */
  private wake(t: number): number {
    const { want } = this;
    const k = 1 - smooth((t - 2.4) / 0.5);
    const seen = smooth((t - NOTICE) / 0.22);
    this.lids(mix(want.openL, along(LID_1, t), k), mix(want.openR, along(LID_2, t), k));
    const oh = 1 - smooth((t - 3.1) / 0.7);
    if (oh > 0) {
      // First the brows, before anything else is up. Then a very small o.
      const stir = sin(min(1, t / 0.7) * PI) * 0.6;
      this.brows(mix(want.highL, 0.012 * stir + 0.05 * seen, oh), mix(want.tiltL, 0.16 + 0.12 * seen, oh));
      want.curve = mix(want.curve, mix(0.7, 0.1, seen), oh);
      want.wide = mix(want.wide, 0.125, oh);
      want.gape = max(want.gape, 0.05 * seen * oh);
      want.round = max(want.round, 0.8 * seen * oh);
      want.blush = mix(want.blush, 0.9, oh);
      want.happy *= 1 - oh;
      want.away *= 1 - oh;
    }
    return seen;
  }

  /** Two eyes, each for itself: a thing on its nose takes both, and they meet over it. */
  private look(dt: number, cut: boolean, notice: number): void {
    const { near, gaze, now } = this;
    const care = this.heed * notice;
    const fast = cut ? 1 : 1 - exp(-dt * (this.since < 3.2 ? 15 : 5));
    let close = 0;
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1;
      const x = near.x - EYE[0] * s, y = near.y - EYE[1], z = near.z - EYE[2];
      const l = hypot(x, y, z) || 1;
      const by = 1 - smooth((l - 0.3) / 1.3);
      close = max(close, by * care);
      const gx = max(-1, min(1, (1.35 * x) / l)) * care, gy = max(-1, min(1, (1.35 * y) / l)) * care;
      gaze[i * 2] += (mix(gx, now.lookX, now.away) - gaze[i * 2]) * fast;
      gaze[i * 2 + 1] += (mix(gy, now.lookY, now.away) - gaze[i * 2 + 1]) * fast;
    }
    this.close += (close * (1 - 0.6 * now.away) - this.close) * fast;
  }

  /** The face as the shader wants it. */
  private dress(clock: number): void {
    const { now, gaze, skin, close } = this;
    // It blinks slowly, and not very often.
    let lid = 1;
    if (!this.asleep && this.since > 3) {
      const t = clock - this.blinkAt;
      if (t > 0.42 || t < -9) {
        this.blinks++;
        const h = sin(this.blinks * 12.9898) * 43758.5453;
        this.blinkAt = clock + 2.2 + 4.5 * (h - floor(h));
      } else if (t > 0) lid = 1 - (t < 0.15 ? smooth(t / 0.15) : 1 - smooth((t - 0.19) / 0.23));
    } else this.blinkAt = clock + 1.5;
    const size = now.size * (1 - 0.37 * close);
    const a = 0.066, b = 0.07;
    skin.uEyeL.value.set(now.openL * lid, gaze[0] * a, gaze[1] * b, size);
    skin.uEyeR.value.set(now.openR * lid, gaze[2] * a, gaze[3] * b, size);
    skin.uBrows.value.set(now.highL, now.tiltL, now.highR, now.tiltR);
    skin.uMouth.value.set(now.curve, now.wide, max(0, now.gape), max(0, min(1, now.round)));
    skin.uMood.value.set(now.blush, now.happy, now.tears, now.lop);
    // Somebody on its nose is worth coming out for.
    const out = 0.026 + 0.03 * close;
    skin.uPop.value.set(out * smooth(now.openL * lid * 1.4), out * smooth(now.openR * lid * 1.4));
  }

  /** A car arrives in the hand that is held up for it: that gives, and swings back. */
  private meet(p: Player, dt: number): void {
    this.met = max(0, this.met - dt);
    if (p.gesture !== 'highFive' || this.right.grown < 0.5 || this.met > 0) return;
    const { near } = this;
    const c = this.right.middle(dir);
    if (hypot(near.x + c.x, near.y - c.y, near.z - c.z) > 0.17) return;
    this.met = 4;
    this.right.push(1.5, 0.12, -0.55);
  }

  /** The way to a car that comes flying at its palm (a unit; x outwards from its right side), or null. */
  coming(): Vec3 | null {
    const { near } = this;
    if (this.met > 0 || near.x > -0.4 || hypot(near.x, near.y, near.z) < 1.02) return null;
    const d = this.right.middle(dir);
    d.x = -near.x - d.x;
    d.y = near.y - d.y;
    d.z = near.z - d.z;
    const l = hypot(d.x, d.y, d.z);
    if (l > 1.4 || l < 0.05) return null;
    d.x /= l;
    d.y /= l;
    d.z /= l;
    return d;
  }

  private write(p: Player, clock: number): void {
    const s = p.stand, k = this.size;
    // (`matrix` is written by hand: the frame it stands in, a radius to the unit.)
    this.mesh.matrix.set(s.lx * k, s.ux * k, s.fx * k, s.x, s.ly * k, s.uy * k, s.fy * k, s.y, s.lz * k, s.uz * k, s.fz * k, s.z, 0, 0, 0, 1);
    this.mesh.matrixWorldNeedsUpdate = true;
    const out = this.troupe.poses;
    const { row } = this;
    writeRoot(out, row, s, k);
    this.left.write(out, row);
    this.right.write(out, row);
    this.shadeOf(p);
    this.snore(out, clock);
    writeMisc(out, row, 0.12, 0.02, 0, 0);
    if (this.right.grown > 0.02) nodePoint(NODE.handR, PALM[0], PALM[1], PALM[2], p.palmAt);
    else {
      p.palmAt.x = s.x - s.lx * k;
      p.palmAt.y = s.y - s.ly * k;
      p.palmAt.z = s.z - s.lz * k;
    }
    // The top of its head, on the side that is seen.
    p.headAt.x = s.x + s.ux * 1.02 * k + s.fx * 0.25 * k;
    p.headAt.y = s.y + s.uy * 1.02 * k + s.fy * 0.25 * k;
    p.headAt.z = s.z + s.uz * 1.02 * k + s.fz * 0.25 * k;
  }

  /** Something dark on the ground under the car, near as it is to that: on the unlit side it would float. */
  private shadeOf(p: Player): void {
    const s = p.stand, f = p.focus, k = 1 / this.size, { guest: g, skin } = this;
    const x = f.hero.x - s.x, y = f.hero.y - s.y, z = f.hero.z - s.z;
    g.x = (s.lx * x + s.ly * y + s.lz * z) * k;
    g.y = (s.ux * x + s.uy * y + s.uz * z) * k;
    g.z = (s.fx * x + s.fy * y + s.fz * z) * k;
    const l = hypot(g.x, g.y, g.z) || 1;
    g.x /= l;
    g.y /= l;
    g.z /= l;
    // (A car's middle is a metre over what it stands on.)
    const high = l > 1.4 ? 99 : (l - relief(g.x, g.y, g.z)) * this.size - 1.1;
    const h = f.heading;
    skin.uGuest.value.set(g.x, g.y, g.z, 1 - smooth(high / 9));
    skin.uAhead.value.set(s.lx * h.x + s.ly * h.y + s.lz * h.z, s.ux * h.x + s.uy * h.y + s.uz * h.z, s.fx * h.x + s.fy * h.y + s.fz * h.z, this.size / (1 + 0.1 * max(0, high)));
  }

  /** Z. One for every breath, up into the dark: from beside its nose for whoever is there, past the side it looks to for whoever sees all of it. The right way up for both. */
  private snore(out: Float32Array, clock: number): void {
    this.zs += ((this.asleep && this.since > 2.6 ? 1 : 0) - this.zs) * 0.06;
    if (this.zs < 0.01) return;
    const c = this.eye;
    const far = hypot(c.x, c.y, c.z);
    // The right of the picture, its up, and the way to whoever is looking.
    const flat = hypot(c.x, c.z) || 1;
    const px = c.z / flat, pz = -c.x / flat;
    const qx = (-c.y * c.x) / (far * flat), qy = flat / far, qz = (-c.y * c.z) / (far * flat);
    const side = pz < -0.3 ? -1 : 1;
    for (let i = 0; i < 3; i++) {
      const u = (clock / BREATH + 0.2 + i) / 3 % 1;
      const n = floor((clock / BREATH + 0.2 + i) / 3);
      // Up is up for whoever is looking: on the ground, that is away from it.
      const near = 1 - smooth((far - 1.3) / 0.5);
      const sway = 0.1 * sin(u * 7 + n * 2);
      const a = side * (0.66 + 0.42 * u + 0.6 * sway), b = 0.52 + 0.86 * u ** 0.85, d = (0.78 - 0.2 * u) / far;
      const x = mix(px * a + qx * b + c.x * d, 0.3 + 0.42 * u + sway, near);
      const y = mix(qy * b + c.y * d, -0.16 + 1.22 * u ** 0.85, near);
      const z = mix(pz * a + qz * b + c.z * d, 1.03 + 0.42 * u - 0.32 * u * u, near);
      const k = this.zs * 0.2 * (0.42 + 0.78 * u) * smooth(u / 0.1) * (1 - smooth((u - 0.86) / 0.14));
      const roll = 0.16 * sin(u * 9 + i * 2);
      const ux = (c.x / far) * near, uy = 1 - near + (c.y / far) * near, uz = (c.z / far) * near;
      let nx = c.x - x, ny = c.y - y, nz = c.z - z;
      const l = hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      const rx = uy * nz - uz * ny, ry = uz * nx - ux * nz, rz = ux * ny - uy * nx;
      aimNode(ZS[i], x, y, z, nx, ny, nz, ux + rx * roll, uy + ry * roll, uz + rz * roll, k);
      writeNode(out, this.row, ZS[i]);
    }
  }

  show(_p: Player, t: Troupe, near: boolean): void {
    this.mesh.visible = true;
    if (this.left.grown > 0.01 || this.right.grown > 0.01) t.draw(t.model(MOON_ARMS), this.row, near, false);
    if (this.zs >= 0.01) t.draw(t.model(MOON_ZS), this.row, near, false);
  }

  hide(): void {
    this.mesh.visible = false;
  }

  release(t: Troupe): void {
    this.mesh.removeFromParent();
    (this.mesh.material as Material).dispose();
    t.release(this.row);
  }
}

const dir: Vec3 = { x: 0, y: 0, z: 0 };
const ZS = [NODE.a, NODE.b, NODE.c];
/** The middle of its left eye. */
const EYE = [FACE.eye[0], FACE.eye[1], sqrt(1 - FACE.eye[0] ** 2 - FACE.eye[1] ** 2) * 1.02] as const;

/** Without a voice to go by: slow syllables. */
function chatter(c: number): number {
  const word = smooth((sin(c * 1.7) + 0.55) / 0.6);
  return word * (0.35 + 0.35 * sin(c * 7.3) + 0.2 * sin(c * 11.9 + 1));
}

// ---------------------------------------------------------------------------------------------
// Gestures

/** What its hands do when nobody asks anything of them: the fingertips find each other, below the chin. */
function restHands(m: Moon, c: number): void {
  const tap = 0.012 * sin(c * 2.1);
  const w = 0.02 * sin(c * 0.8);
  for (const a of [m.left, m.right]) {
    a.wrist(0.5 - tap, -0.86 + w, 1.0, -0.2, 0.5, -0.84, -0.93, 0.36, 0.1);
    a.fingers(0.12, 0.05 + 0.1 * sin(c * 2.1), 0.32, 0.15);
  }
}

type Play = (m: Moon, t: number, c: number) => void;

/** Now and then it is all a bit much, and it looks somewhere else for a moment. */
function coy(m: Moon, c: number, every: number, x: number, y: number): number {
  const u = c / every;
  const k = u - floor(u);
  const on = smooth((k - 0.6) / 0.05) * (1 - smooth((k - 0.8) / 0.06));
  if (on > 0) m.glance(floor(u) % 2 ? x : -x, y, on);
  return on;
}

const GESTURES: Partial<Record<ActorGesture, Play>> = {
  idle(m, _t, c) {
    const on = coy(m, c, 9.5, 0.62, -0.4);
    // Heavy, and lifted for company.
    m.lids(mix(0.74, 0.86, m.heed) - 0.2 * on);
    m.feel(1.1 + 0.4 * on);
  },
  talk(m, t, c) {
    const on = coy(m, c, 6.5, 0.5, 0.45);
    m.lids(0.84);
    m.brows(0.008 + 0.018 * on, 0.34 + 0.1 * sin(c * 0.9));
    m.mouth(2.1, 0.135);
    m.feel(1.15);
    if (!m.hands) return;
    // One hand has something to say as well.
    const k = smooth(t / 0.7);
    const b = sin(c * 1.6);
    m.right.wrist(mix(0.5, 1.0, k), mix(-0.86, -0.62 + 0.05 * b, k), mix(1, 0.98, k), -0.3, 0.75, 0.55, 0.42 + 0.1 * b, 0.42, 0.8).fingers(0.5, 0.12, 0.2, 0.3);
    m.left.wrist(0.36, -0.88, 0.98, -0.15, 0.25, -0.95, -0.8, 0.6, 0.05).fingers(0.1, 0.25, 0.4, 0.2);
  },
  think(m, t, c) {
    if (m.hands) return warm(m, t, c);
    // It looks: no, none on this side. None on the other. That was silly, and everybody saw.
    const first = smooth((t - 0.15) / 0.3) * (1 - smooth((t - 1.15) / 0.3));
    const second = smooth((t - 1.2) / 0.35) * (1 - smooth((t - 2.2) / 0.35));
    const down = smooth((t - 2.25) / 0.4);
    m.glance(1.05 * first - 1.05 * second + 0.4 * down, -0.35 * (first + second) - 0.75 * down, max(first, second, down));
    m.lids(mix(0.95, 0.62, down));
    m.brows(0.012, mix(0.34, 0.56, down));
    m.mouth(mix(0.6, -1.0, down), mix(0.12, 0.095, down), 0, 0, 0.1 * (first - second));
    m.feel(1.1 + 0.8 * down);
  },
  shrug(m, t) {
    const k = smooth(t / 0.4) * (1 - smooth((t - 1.6) / 0.6));
    m.glance(0, 0.4, 0.6 * k);
    m.brows(0.05 * k, 0.3 + 0.2 * k);
    m.mouth(mix(1.8, -0.7, k), mix(0.14, 0.12, k));
    if (!m.hands) return;
    for (const a of [m.left, m.right]) a.wrist(mix(0.5, 1.28, k), mix(-0.86, -0.3 + 0.1 * k, k), mix(1, 0.8, k), -0.1, 0.75, 0.6, 0.75, 0.5, 0.4).fingers(0.5, 0.15, 0.2, 0.4);
  },
  cheer(m, t, c) {
    const k = smooth(t / 0.5);
    const b = sin(c * 4.4);
    m.lids(1);
    m.brows(0.035, 0.12);
    m.mouth(2.7, 0.185, k * (0.125 + 0.02 * b));
    m.feel(1.6, k);
    for (const a of [m.left, m.right]) {
      const w = a.side * 0.12 * sin(c * 2.2);
      a.wrist(1.3 + w, 0.62 + 0.09 * b, 0.42, -0.12, 0, 1, 0.34 + 0.5 * w + 0.08 * b, 0.94, 0.05).fingers(0.75, 0.05, 0.05, 0.6).elbow(0.62, -0.42, 0.06);
    }
  },
  clap(m, t, c) {
    GESTURES.cheer!(m, t, c);
    const u = (c * 1.5) % 1;
    const apart = 0.3 * sin(min(1, u / 0.72) * PI);
    for (const a of [m.left, m.right]) a.wrist(0.13 + apart, -0.72, 1.24, -1, 0, 0.05, 0.05 + 0.3 * apart, 0.92, 0.35).fingers(0.25, 0.05, 0.08, 0.3);
    if (u > 0.72 && u < 0.8) for (const a of [m.left, m.right]) a.push(0.05, 0, 0);
  },
  dance(m, t, c) {
    GESTURES.cheer!(m, t, c);
    const b = sin(c * 2.4);
    m.want.happy = 0.75;
    m.want.lop = 0.08 * b;
    for (const a of [m.left, m.right]) a.wrist(1.22, 0.2 + 0.42 * b * a.side, 0.72, -0.2, 0.1, 1, 0.3 + 0.3 * b * a.side, 0.9, 0.2);
  },
  lookUp(m, t) {
    const k = smooth(t / 0.7);
    m.glance(0, 0.95, k);
    m.lids(1);
    m.brows(0.035 * k, 0.3);
    m.mouth(1.2, 0.12, 0.03 * k, 0.6 * k);
  },
  wave(m, t, c) {
    const k = smooth(t / 0.6);
    const w = sin(c * 3.1);
    m.want.happy = 0.55 * k;
    m.brows(0.025, 0.2);
    m.mouth(2.6, 0.17);
    m.feel(1.45, 0.55 * k);
    m.right.wrist(1.36 + 0.1 * w, 0.36, 0.62, -0.1, 0, 1, 0.42 * w + 0.1, 0.95, 0.12).fingers(0.6, 0.04, 0.05, 0.5).elbow(0.6, -0.4, 0.15);
  },
  highFive(m, t, c) {
    // Up, beside its face, square to whoever comes off its cheek; and then it holds very still, for it is not often asked.
    const k = smooth(t / 0.6);
    const u = (c / 3.1) % 1;
    const on = smooth((u - 0.55) / 0.06) * (1 - smooth((u - 0.85) / 0.06));
    m.lids(1);
    m.brows(0.03, 0.42);
    m.mouth(2.3, 0.15, 0.012 * k, 0.2);
    m.feel(1.45, 0, 0.15);
    const from = m.coming();
    // Between looks at whoever it is, one at its own hand: is this right?
    if (!from) m.glance(-0.95, 0.05, 0.9 * on);
    let nx = -0.56, ny = -0.02, nz = 0.83;
    if (from) {
      // It turns its palm to meet them.
      const l = 0.75;
      nx = mix(nx, from.x, l);
      ny = mix(ny, from.y, l);
      nz = mix(nz, from.z, l);
    }
    m.right.palm(1.55, 0.1, 0.76, nx, ny, nz, 0.1, 0.98, 0.08).fingers(0.55, 0.03, 0.03, 0.55).elbow(0.62, -0.5, 0.1);
    m.left.wrist(0.4, -0.9, 0.96, -0.1, 0.2, -0.95, -0.75, 0.65, 0.05).fingers(0.05, 0.45, 0.6, 0.35);
  },
  hug(m, t) {
    // A hand like a bowl round whoever is on its nose.
    const k = smooth(t / 0.8);
    const n = m.near;
    const here = m.heed > 0 && n.z > 0.75 && hypot(n.x, n.y) < 0.5;
    const x = here ? n.x : 0, y = here ? n.y : 0, z = here ? n.z : 1.03;
    m.lids(0.9);
    m.brows(0.02, 0.4);
    m.mouth(2.7, 0.16);
    m.feel(1.6, 0.45 * k, 0.4 * k);
    m.right.palm(-x + 0.03, y - 0.05, z + 0.2, -0.05, 0.3, -0.95, -0.1, 0.95, 0.3).fingers(0.35, 0.42, 0.42, 0.5).elbow(0.55, -0.6, 0.62);
    m.left.palm(x + 0.3, y - 0.14, z + 0.06, -0.85, 0.35, -0.35, -0.12, 0.9, 0.4).fingers(0.3, 0.34, 0.36, 0.4).elbow(0.55, -0.6, 0.55);
  },
  float(m, _t, c) {
    m.lids(0.62);
    m.brows(0.012, 0.22);
    m.mouth(1.9, 0.14);
    m.glance(0.3 * sin(c * 0.4), 0.45, 0.8);
    for (const a of [m.left, m.right]) {
      const w = sin(c * 0.9 + a.side);
      a.wrist(1.62, 0.02 + 0.16 * w, 0.3, 0.1, -0.95, 0.25, 0.95, 0.12 + 0.25 * cos(c * 0.9 + a.side), 0.2).fingers(0.5, 0.1, 0.14, 0.4).elbow(0.3, 0.05 + 0.1 * w, 0.05);
    }
  },
  facepalm(m, t) {
    const k = smooth(t / 0.45);
    m.lids(mix(0.9, 0, k));
    m.brows(-0.012 * k, mix(0.3, 0.6, k));
    m.mouth(mix(1.5, -1.2, k), 0.11);
    m.feel(1.1 + 0.9 * k);
    for (const a of [m.left, m.right]) a.palm(FACE.eye[0] + 0.01, FACE.eye[1] - 0.02, 1.13, 0.06, 0.02, -1, -0.24, 0.96, 0.05).fingers(0.12, 0.1, 0.1, 0.2).elbow(0.5, -0.45, 0.6);
  },
  panic(m, t, c) {
    const k = smooth(t / 0.3);
    const shake = 0.05 * sin(c * 17);
    m.lids(1);
    m.want.size = 0.72;
    m.brows(0.05, 0.6);
    m.mouth(-1.1, 0.12, 0.05 * k + 0.3 * abs(shake) * k, 0.4);
    m.feel(1.2);
    m.glance(0.7 * sign(sin(c * 3.3)), 0.1, 0.55);
    // Both hands over its eyes, and one of them not quite.
    m.left.palm(FACE.eye[0] + 0.02 + 0.2 * shake, FACE.eye[1] - 0.02, 1.13, 0.06, 0.02, -1, -0.24, 0.96, 0.05).fingers(0.1, 0.1, 0.1, 0.2).elbow(0.5, -0.45, 0.6);
    m.right.palm(FACE.eye[0] + 0.08 + 0.2 * shake, FACE.eye[1] - 0.2, 1.14, 0.06, 0.02, -1, -0.1, 0.99, 0.05).fingers(0.9, 0.06, 0.06, 0.4).elbow(0.5, -0.5, 0.6);
  },
  point(m, t) {
    const k = smooth(t / 0.5);
    m.brows(0.03, 0.2);
    m.mouth(1.9, 0.14);
    const n = m.near;
    const l = hypot(n.x + 1.2, n.y + 0.1, n.z - 0.6) || 1;
    m.right.wrist(1.25, mix(-0.5, -0.2, k), 0.85, -0.6, -0.5, 0.2, m.heed > 0 ? -(n.x + 1.2) / l : 0.2, m.heed > 0 ? (n.y + 0.1) / l : 0.15, m.heed > 0 ? (n.z - 0.6) / l : 1).fingers(0.05, 0, 1.25, 0.9);
  },
  bow(m, t) {
    const k = smooth(t / 0.5) * (1 - smooth((t - 1.5) / 0.6));
    m.lids(mix(0.93, 0, k));
    m.brows(-0.012 * k, 0.2);
    m.mouth(2.2, 0.15);
  },
  jump: (m, t, c) => GESTURES.cheer!(m, t, c),
  faint: () => undefined,
};

/** They are warm. It turns them over, to be sure; and then it puts them where the cold is worst. */
function warm(m: Moon, t: number, c: number): void {
  const there = smooth((t - 1.9) / 0.9);
  const up = smooth(t / 0.7);
  m.lids(mix(1, 0.86, there));
  m.brows(0.022, mix(0.34, 0.6, there));
  m.mouth(mix(0.9, 2.7, there), mix(0.12, 0.145, there), 0.02 * (1 - there) * up, 0.5 * (1 - there));
  m.feel(1.2 + 0.8 * there, 0.3 * there, mix(0.35, 1, there));
  // From one to the other, as somebody who has been told that there are two.
  m.glance(0.62 * sin(t * 2.6) * (1 - there), mix(-0.95, -0.25, there), 1 - 0.55 * there);
  m.want.size = 0.96;
  for (const a of [m.left, m.right]) {
    const i = a.side > 0 ? 0 : 1;
    if (there < 0.5) {
      const w = 0.35 * sin(t * 2.3 + i * 1.2);
      a.wrist(0.56, -0.98, 1.34, -0.12 + 0.4 * w, 0.52, -0.84, -0.12, 0.9, 0.42);
      a.fingers(0.4 + 0.1 * w, 0.2 + 0.2 * sin(c * 3.1 + i), 0.24 + 0.2 * sin(c * 2.6 + i * 2 + 1), 0.4);
    } else {
      const pat = 0.012 * sin(c * 1.7);
      a.palm(0.665, -0.2 + pat, 0.93, -0.66, 0.1, -0.74, 0.32, 0.92, -0.2).fingers(0.22, 0.2, 0.24, 0.3).elbow(0.5, -0.62, 0.42);
    }
  }
}
