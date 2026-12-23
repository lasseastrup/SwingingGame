/**
 * Everybody in the cast who is built like a person: the crowd's puppet, posed by the same acting
 * library, with a character's own look, resting face, gait, habits and loose ends. What makes the
 * Mayor the Mayor is his `Style` (parts/mayor.ts); this is what they all have in common.
 */
import type { ActorGesture } from '../../contracts/story';
import type { Model, ModelSource, Troupe } from './troupe';
import type { Part, Player } from './player';
import { GESTURES, blink, ease, lookAt, mood, relax, restPose, snap, stride, walk, type Gait, type Gesture, type Mood } from './puppet/acting';
import { fitBuild, writeLook, type Look } from './puppet/look';
import { NODE, REST } from './puppet/layout';
import { P, POSE_SIZE, nodePoint, palmPoint, writeMisc, writePuppet } from './puppet/rig';

const { min, max, sin, abs, PI } = Math;

export interface Style {
  readonly model: ModelSource;
  readonly look: Look;
  /** The face at rest: a mood, how much of it, and how heavy the lids are. */
  readonly mood: Mood;
  readonly moodK?: number;
  readonly lids?: number;
  readonly gait: Gait;
  /** The hand that is free to wave and point is the right one (default) or not. */
  readonly right?: boolean;
  /** Which variant of the gestures it favours (0–1). */
  readonly seed?: number;
  /** Top of whatever is on the head, over the neck (m, head space), for marks and cameras. */
  readonly crown?: number;
  /** More hat over that (m, head space). */
  readonly over?: number;
  /** Rolls along without legs. */
  readonly glides?: boolean;
  readonly push?: number;
  readonly shade?: number;
  /** Gestures done in its own way. */
  readonly own?: Partial<Record<ActorGesture, Gesture>>;
  /** What the arms and the back do whatever happens (before the gesture has its say). */
  habit?(p: Float32Array, h: Human, pl: Player): void;
  /** The last word on the pose, before the springs. */
  tweak?(p: Float32Array, h: Human, pl: Player, dt: number): void;
  /** Hats, tools, coat tails: place its free nodes and hoses, now that the body has been posed. */
  dress?(out: Float32Array, h: Human, pl: Player, dt: number, cut: boolean): void;
}

/** How much a gesture leaves the head free to look at things (1 unless listed). */
const FREE: Partial<Record<ActorGesture, number>> = {
  think: 0, facepalm: 0, bow: 0, faint: 0, hug: 0, write: 0.25, phone: 0.15, knit: 0.35, lookUp: 0, panic: 0.7, dance: 0.4, float: 0.6, hang: 0.45,
};

const target = new Float32Array(POSE_SIZE);
const legs = new Float32Array(10);
const other = { x: 0, y: 0, z: 0 };

export class Human implements Part {
  readonly tall: number;
  readonly reach: number;
  readonly shade: number;
  readonly push?: number;
  readonly over: number;
  /** Metres per metre of the puppet. */
  readonly size: number;
  readonly pose = new Float32Array(POSE_SIZE);
  private readonly vel = new Float32Array(POSE_SIZE);
  readonly row: number;
  private readonly model: Model;
  private readonly crown: number;

  constructor(readonly style: Style, private readonly troupe: Troupe) {
    const look = fitBuild(style.look);
    const b = look.build;
    this.size = b.scale;
    this.crown = style.crown ?? (REST.headUp + REST.headH) * look.head[1] + 0.03;
    this.tall = (REST.neckY + b.legs + b.trunk + this.crown) * b.scale;
    this.over = (style.over ?? 0) * b.scale;
    this.reach = 1.55 * b.scale;
    this.shade = style.shade ?? 0.36 * b.scale;
    this.push = style.push;
    this.row = troupe.row();
    writeLook(troupe.looks, this.row, look);
    troupe.dressed();
    this.model = troupe.model(style.model);
  }

  strideOf(v: number): number {
    return stride(v / this.size) * this.size;
  }

  act(pl: Player, dt: number, cut: boolean): void {
    const { style, pose } = this;
    const b = style.look.build;
    const p = target;
    const c = pl.cue;
    restPose(p, 0, b);
    mood(p, 0, style.mood, style.moodK ?? 1);
    p[P.lidU] = max(p[P.lidU], style.lids ?? 0);

    const v = pl.v / b.scale;
    const amount = style.glides || pl.leap ? 0 : ease((v - 0.08) / 0.5);
    const { stoop } = style.gait;
    if (amount < 1) {
      p[P.hipPitch] += stoop * 0.35 * (1 - amount);
      p[P.headPitch] -= stoop * 0.3 * (1 - amount);
    }
    if (amount > 0) walk(p, 0, pl.phase, v, amount, b, style.gait);
    else if (pl.shuffle > 0.03 && !style.glides) walk(p, 0, pl.phase, 0.2, pl.shuffle * 0.75, b, style.gait);
    style.habit?.(p, this, pl);

    c.right = style.right ?? true;
    c.k = 1;
    c.seed = style.seed ?? c.seed;
    const g = pl.gesture;
    if (g === 'point') {
      // At what it is looking at; at the sky up ahead when that is nothing in particular.
      c.yaw = pl.heed > 0.3 ? pl.yaw : 0;
      c.pitch = pl.heed > 0.3 ? pl.pitch * 0.9 : -0.35;
    }
    if (g === 'highFive') c.k = min(1, max(0, 1 - (pl.far - 3.5) / 5)) * pl.heed;
    const act = style.own?.[g] ?? GESTURES[g] ?? GESTURES.idle;
    if (pl.leap) {
      c.k = min(1, pl.leap.t / pl.leap.for);
      GESTURES.leap(p, 0, c);
      mood(p, 0, 'joy', 0.7);
    } else if (amount > 0.3 || pl.shuffle > 0.3) {
      // Legs that are busy are not told what to do by a gesture written for standing still.
      if (g !== 'idle') {
        for (let i = 0; i < 10; i++) legs[i] = p[P.flx + i];
        (g === 'highFive' ? GESTURES.reachUp : act)(p, 0, c);
        for (let i = 0; i < 10; i++) p[P.flx + i] = legs[i];
      }
    } else act(p, 0, c);
    if (g === 'talk') {
      // Everybody explains things in their own temper.
      const open = p[P.open];
      mood(p, 0, style.mood, 0.7);
      p[P.lidU] = max(p[P.lidU], style.lids ?? 0);
      p[P.open] = open;
    }

    const free = FREE[g] ?? 1;
    // Something high overhead is worth it whatever one was told to do with one's head.
    if (pl.heed > 0.01) lookAt(p, 0, pl.yaw, pl.pitch, pl.heed * (g === 'lookUp' && pl.pitch < -0.35 ? 1 : free));
    if (pl.speaking) this.speak(p, pl);
    blink(p, 0, c.clock, c.seed);
    if (pl.landed < 0.5 && dt > 0) {
      const u = pl.landed / 0.5;
      p[P.squash] -= 0.2 * sin(min(1, u * 1.4) * PI);
      p[P.hipY] -= 0.05 * sin(min(1, u * 1.4) * PI);
    }
    style.tweak?.(p, this, pl, dt);

    if (cut) snap(pose, this.vel, p, 0, 0);
    else if (dt > 0) relax(pose, this.vel, p, 0, 0, dt);
    const out = this.troupe.poses;
    writePuppet(out, this.row, pose, 0, b, pl.stand);
    writeMisc(out, this.row, 0.1, 0, 0, 0);
    palmPoint(c.right, pl.palmAt);
    if (g === 'hang') {
      palmPoint(!c.right, other);
      pl.palmAt.x = (pl.palmAt.x + other.x) / 2;
      pl.palmAt.y = (pl.palmAt.y + other.y) / 2;
      pl.palmAt.z = (pl.palmAt.z + other.z) / 2;
    }
    nodePoint(NODE.head, 0, this.crown, 0, pl.headAt);
    style.dress?.(out, this, pl, dt, cut);
  }

  /** The voice opens the mouth; what shape it makes is up to the acting. */
  private speak(p: Float32Array, pl: Player): void {
    const l = pl.level;
    const t = pl.cue.clock;
    p[P.open] = 0.04 + 1.05 * l;
    p[P.round] = min(1, max(0, p[P.round] * 0.4 + 0.35 + 0.5 * sin(t * 12.7) * sin(t * 5.3))) * min(1, l * 3);
    p[P.wide] *= 0.92 + 0.16 * sin(t * 9.1);
    p[P.headPitch] -= 0.07 * l;
    p[P.squash] += 0.018 * l;
    p[P.browH] += 0.3 * max(0, l - 0.35);
  }

  show(pl: Player, t: Troupe, near: boolean, shadow: boolean, lit: boolean): void {
    t.draw(this.model, this.row, near, shadow, lit);
    if (!lit || !pl.upright || pl.gesture === 'float' || pl.gesture === 'hang') return;
    const up = min(1, (abs(this.pose[P.y]) * this.size) / 0.7 + pl.air);
    const s = pl.stand;
    t.blobs.add(s.x + s.ux * 0.02, s.y + s.uy * 0.02, s.z + s.uz * 0.02, this.shade * (1 + 0.35 * up), 0.5 * (1 - 0.8 * up));
  }

  release(t: Troupe): void {
    t.release(this.row);
  }
}
