/**
 * Everybody in the cast on four legs. A beast is a row of the same textures as a person, on the same
 * nodes: a body along z that bends between two of them (over the hips and over the shoulders), paws
 * where hands and feet would be, four hoses for legs, one for the neck and one for the tail. What
 * makes it a cat or a cow is its `Creature` (parts/cat.ts, parts/cow.ts).
 *
 * The pose is the person's eighty numbers (rig.ts `P`), read a little differently: `hip…` is where
 * the hip joint is from its place over the hind legs and how the rear is turned, `che…` how the front
 * is turned against that, a hand is a fore paw in *body* space (out, up, ahead, pitch), and the head
 * is turned in body space, on a neck whose end is `reach` from the shoulders.
 */
import type { ActorGesture } from '../../contracts/story';
import type { Model, ModelSource, Troupe } from './troupe';
import type { Part, Player } from './player';
import { blink, drift, ease, mood, relax, snap, type Cue, type Mood } from './puppet/acting';
import { Bob } from './puppet/dangle';
import { LIMB, NODE, REST } from './puppet/layout';
import { writeLook, type Look } from './puppet/look';
import { P, POSE_SIZE, bodyPoint, jointNode, nodePoint, pivotNode, setNode, writeFace, writeHose, writeMisc, writeNode, writeStance, type Point } from './puppet/rig';
import { hypot } from './puppet/hypot';

const { sin, cos, max, min, abs, PI, floor } = Math;

/** What it is built on, in its own metres. */
export interface Skeleton {
  /** The hip joint is this far behind the middle of the spine, the shoulders as far ahead. */
  long: number;
  /** The spine over the ground when it stands. */
  high: number;
  /** Where the legs begin: out from the spine and below it; and where the paws stand: out, ahead of the joint. */
  fore: readonly [number, number, number, number];
  hind: readonly [number, number, number, number];
  /** Radius of a leg at the top and at the ankle; how high the ankle is over the sole. */
  leg: readonly [number, number, number];
  /** How far knees stick out: the elbows back, the knees forward and the hocks back. */
  knee: readonly [number, number, number];
  /** The neck: from (up, ahead of the shoulder joint); radius at either end; where it meets the head, from its middle (up, ahead). */
  neck: readonly [number, number, number, number, number, number];
  /** Where the middle of the head is from the shoulder joint, when it stands: up, ahead. */
  head: readonly [number, number];
  /** Size of the head against a person's, and of the paws. */
  skull: number;
  paw: number;
}

export type Act = (p: Float32Array, c: Cue, me: Beast, pl: Player) => void;

export interface Creature {
  readonly model: ModelSource;
  readonly look: Look;
  readonly bones: Skeleton;
  readonly mood: Mood;
  readonly moodK?: number;
  readonly lids?: number;
  /** Top of the head over its middle, and the palm of a raised fore paw in the paw's own space (head and paw sizes apart). */
  readonly crown: number;
  readonly palm: readonly [number, number, number];
  readonly shade: number;
  readonly reach: number;
  /** Metres a whole stride covers at a speed, both in its own metres. */
  stride(v: number): number;
  /** At which speeds it breaks into a trot, and into a gallop. */
  readonly gaits: readonly [number, number];
  readonly push?: number;
  readonly acts: Partial<Record<ActorGesture, Act>> & { idle: Act };
  /** How much of its attention a gesture leaves (`cares`, or else 1, unless listed). */
  readonly free?: Partial<Record<ActorGesture, number>>;
  readonly cares?: number;
  tweak?(p: Float32Array, me: Beast, pl: Player, dt: number): void;
  /** Ears, tail, whatever it wears: the free nodes and the tail's hose, now that the body has been posed. */
  dress(out: Float32Array, me: Beast, pl: Player, dt: number, cut: boolean): void;
}

const target = new Float32Array(POSE_SIZE);
const hose = new Float64Array(12);
const a: Point = { x: 0, y: 0, z: 0 };
const b: Point = { x: 0, y: 0, z: 0 };

export class Beast implements Part {
  readonly tall: number;
  readonly reach: number;
  readonly shade: number;
  readonly push?: number;
  readonly size: number;
  readonly row: number;
  readonly pose = new Float32Array(POSE_SIZE);
  private readonly vel = new Float32Array(POSE_SIZE);
  private readonly model: Model;
  /** Where the head wants to be from the shoulders this frame (own metres: left, up, ahead), and where it is. */
  readonly nod = { x: 0, y: 0, z: 0 };
  private readonly neck = [new Bob(10, 0.72), new Bob(10, 0.72), new Bob(10, 0.72)];
  /** The middle of the head and the shoulder joint, body space. */
  readonly skull: Point = { x: 0, y: 0, z: 0 };
  readonly shoulder: Point = { x: 0, y: 0, z: 0 };
  /** What its acts have to say to its `dress`: tail up, tail round the paws, ears (− back, + forward), fur on end. */
  readonly say = { tail: 0, wrap: 0, ears: 0, puff: 0 };
  /** The neck as drawn (body space, four control points). */
  private readonly throat = new Float64Array(12);

  constructor(readonly is: Creature, private readonly troupe: Troupe) {
    const { look, bones } = is;
    this.size = look.build.scale;
    this.tall = (bones.high + bones.head[0] + is.crown) * this.size;
    this.reach = is.reach * this.size;
    this.shade = is.shade * this.size;
    this.push = is.push;
    this.row = troupe.row();
    writeLook(troupe.looks, this.row, look);
    troupe.dressed();
    this.model = troupe.model(is.model);
  }

  strideOf(v: number): number {
    return this.is.stride(v / this.size) * this.size;
  }

  act(pl: Player, dt: number, cut: boolean): void {
    const { is, pose, nod, say } = this;
    const { bones } = is;
    const p = target;
    const c = pl.cue;
    p.fill(0);
    p[P.squash] = 1;
    p[P.wide] = 1;
    p[P.teeth] = 0;
    p[P.tongue] = 1;
    for (const h of [P.lx, P.rx]) {
      p[h] = bones.fore[2];
      p[h + 2] = bones.long + bones.fore[3];
    }
    for (const f of [P.flx, P.frx]) {
      p[f] = bones.hind[2];
      p[f + 2] = -bones.long + bones.hind[3];
    }
    nod.x = 0;
    nod.y = bones.head[0];
    nod.z = bones.head[1];
    say.tail = 0;
    say.wrap = 0;
    say.ears = 0;
    say.puff = 0;
    mood(p, 0, is.mood, is.moodK ?? 1);
    p[P.lidU] = max(p[P.lidU], is.lids ?? 0);

    c.k = 1;
    c.right = true;
    const v = pl.v / this.size;
    const going = pl.leap ? 1 : ease((v - 0.04) / 0.3);
    const busy = going < 0.5 && pl.shuffle > 0.15;
    const g = pl.gesture;
    const afloat = g === 'float' || g === 'hang';
    if (going < 0.5 || afloat) (is.acts[g] ?? is.acts.idle)(p, c, this, pl);
    else if (g === 'panic') mood(p, 0, 'scared');
    // Whoever sits or lies turns round on the spot; whoever stands has to move its feet.
    const stands = p[P.hipY] > -0.2 * bones.high && abs(p[P.hipPitch]) < 0.4;
    if (going >= 0.5 && !afloat) this.go(p, pl, v);
    else if (busy && !afloat && stands) this.go(p, pl, 0.12);

    if (pl.heed > 0.01 && !(pl.leap && going)) {
      const k = pl.heed * (is.free?.[g] ?? is.cares ?? 1);
      const yaw = max(-1.35, min(1.35, pl.yaw));
      const pitch = max(-1.1, min(0.7, pl.pitch));
      p[P.headYaw] += (yaw - p[P.headYaw]) * k;
      p[P.headPitch] += (pitch * 0.85 - p[P.headPitch]) * k;
      p[P.lookX] += (max(-1, min(1, (pl.yaw - yaw) * 1.2 + yaw * 0.25)) - p[P.lookX]) * k;
      p[P.lookY] += (max(-1, min(1, -pitch * 0.4)) - p[P.lookY]) * k;
    }
    if (pl.speaking) {
      p[P.open] = 0.03 + 1.0 * pl.level;
      p[P.round] = min(1, 0.4 + 0.4 * sin(c.clock * 9));
      p[P.headPitch] -= 0.16 * pl.level;
      p[P.browH] += 0.3 * pl.level;
    }
    blink(p, 0, c.clock, c.seed);
    if (pl.landed < 0.45 && dt > 0) {
      const u = sin(min(1, (pl.landed / 0.45) * 1.4) * PI);
      p[P.squash] -= 0.2 * u;
      p[P.hipY] -= 0.05 * u * bones.high;
    }
    is.tweak?.(p, this, pl, dt);

    if (cut) snap(pose, this.vel, p, 0, 0);
    else if (dt > 0) relax(pose, this.vel, p, 0, 0, dt);
    if (going >= 0.5) {
      // Paws that are on the ground stay on it: no springs.
      for (const h of [P.lx, P.rx]) for (let i = 0; i < 5; i++) pose[h + i] = p[h + i];
    }
    const [nx, ny, nz] = this.neck;
    if (cut) {
      nx.set(nod.x);
      ny.set(nod.y);
      nz.set(nod.z);
    } else {
      nx.step(nod.x, dt);
      ny.step(nod.y, dt);
      nz.step(nod.z, dt);
    }
    this.write(pl);
    const out = this.troupe.poses;
    nodePoint(NODE.handR, is.palm[0], is.palm[1], is.palm[2], pl.palmAt);
    if (g === 'hang') {
      nodePoint(NODE.handL, is.palm[0], is.palm[1], is.palm[2], a);
      pl.palmAt.x = (pl.palmAt.x + a.x) / 2;
      pl.palmAt.y = (pl.palmAt.y + a.y) / 2;
      pl.palmAt.z = (pl.palmAt.z + a.z) / 2;
    }
    nodePoint(NODE.head, 0, REST.headUp * is.look.head[1] + is.crown / bones.skull, 0, pl.headAt);
    is.dress(out, this, pl, dt, cut);
  }

  /** On its way somewhere: an amble, a trot or a gallop, whichever the speed asks for. */
  private go(p: Float32Array, pl: Player, v: number): void {
    const { is, nod, say } = this;
    const { bones } = is;
    const [toTrot, toRun] = is.gaits;
    const trot = ease((v - toTrot * 0.7) / (toTrot * 0.6));
    const run = pl.leap ? 1 : ease((v - toRun * 0.75) / (toRun * 0.5));
    const duty = 0.62 - 0.12 * trot - 0.14 * run;
    const stride = min(is.stride(v), bones.long * 4.4);
    const lift = bones.high * (0.13 + 0.1 * trot + 0.12 * run);
    const w = pl.phase * PI * 2;
    for (let i = 0; i < 4; i++) {
      const left = i % 2 === 0;
      const fore = i < 2;
      // Four beats walking, two trotting (diagonal pairs), and in a gallop the hind pair, then the fore pair.
      const off = fore ? (left ? 0.25 + 0.25 * trot : 0.75 + 0.25 * trot - 0.38 * run) : left ? 0 : 0.5 - 0.38 * run;
      const u = frac(pl.phase + off);
      const h = fore ? (left ? P.lx : P.rx) : left ? P.flx : P.frx;
      const joint = fore ? bones.long + bones.fore[3] : -bones.long + bones.hind[3];
      let z: number;
      let y = 0;
      let pitch = 0;
      if (pl.leap) {
        // Stretched out, all four of them.
        const s = min(1, pl.leap.t / pl.leap.for);
        z = (fore ? 1 : -1) * bones.long * (0.9 - 0.7 * ease((s - 0.6) / 0.4));
        y = bones.high * 0.3;
        pitch = fore ? 0.5 : 0.9;
      } else if (u < duty) z = stride * duty * (0.5 - u / duty);
      else {
        const s = (u - duty) / (1 - duty);
        z = stride * duty * (ease(s) - 0.5);
        y = lift * sin(s * PI);
        pitch = 1.1 * sin(s * PI) * (1 - s * 0.7);
      }
      p[h] = (fore ? bones.fore[2] : bones.hind[2]) * (1 - 0.25 * run);
      p[h + 1] = y;
      p[h + 2] = joint + z;
      p[h + (fore ? 4 : 3)] = pitch;
    }
    const H = bones.high;
    const beat = cos(w * 2);
    p[P.y] += H * (0.03 * trot * abs(sin(w)) + 0.1 * run * max(0, sin(w + 0.6)));
    p[P.hipY] += H * (-0.02 + 0.014 * beat);
    p[P.hipX] += 0.03 * H * sin(w) * (1 - run);
    p[P.hipRoll] += 0.05 * sin(w) * (1 - run);
    p[P.hipYaw] += 0.07 * sin(w) * (1 - run);
    p[P.cheYaw] -= 0.12 * sin(w) * (1 - run);
    p[P.hipPitch] += 0.17 * run * sin(w + 0.5);
    p[P.chePitch] -= 0.3 * run * sin(w + 0.9);
    nod.y += H * (0.03 * cos(w * 2 + 0.7) * (1 - run) + 0.06 * run * sin(w + 1.2));
    nod.z += H * 0.05 * sin(w * 2 + 0.7) * (1 - trot) + H * 0.12 * run;
    p[P.headPitch] += 0.05 * sin(w * 2) + 0.1 * run;
    say.tail = 0.6 + 0.4 * trot;
    say.ears = -0.5 * run;
  }

  private write(pl: Player): void {
    const { pose: p, is, row, skull, shoulder } = this;
    const { bones } = is;
    const out = this.troupe.poses;
    const L = bones.long;
    writeStance(out, row, p, 0, this.size, pl.stand);
    jointNode(NODE.hips, 0, 0, -L, p[P.hipX], bones.high + p[P.hipY], -L + p[P.hipZ], p[P.hipYaw], p[P.hipPitch], p[P.hipRoll]);
    pivotNode(NODE.chest, NODE.hips, 0, 0, 0, p[P.cheYaw], p[P.chePitch], p[P.cheRoll]);
    bodyPoint(NODE.chest, 0, 0, L, shoulder);
    const turn = p[P.hipYaw] + p[P.cheYaw];
    const nx = this.neck[0].x, ny = this.neck[1].x, nz = this.neck[2].x;
    skull.x = shoulder.x + cos(turn) * nx + sin(turn) * nz;
    skull.y = shoulder.y + ny;
    skull.z = shoulder.z - sin(turn) * nx + cos(turn) * nz;
    const hy = REST.headUp * is.look.head[1];
    jointNode(NODE.head, 0, hy, 0, skull.x, skull.y, skull.z, turn + p[P.headYaw], p[P.headPitch], p[P.headRoll], bones.skull);
    for (const n of [NODE.hips, NODE.chest, NODE.head]) writeNode(out, row, n);
    this.leg(LIMB.armL, NODE.handL, P.lx, 1, true);
    this.leg(LIMB.armR, NODE.handR, P.rx, -1, true);
    this.leg(LIMB.legL, NODE.footL, P.flx, 1, false);
    this.leg(LIMB.legR, NODE.footR, P.frx, -1, false);
    // The neck: out of the body the way the spine points, into the back of the head.
    const [up, ahead, r0, r1, hu, ha] = bones.neck;
    bodyPoint(NODE.chest, 0, up, L + ahead, a);
    bodyPoint(NODE.head, 0, hy + hu / bones.skull, ha / bones.skull, b);
    bodyPoint(NODE.chest, 0, up, L + ahead + 1, NEXT);
    const far = hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const k = 0.36 * far;
    hose[0] = a.x;
    hose[1] = a.y;
    hose[2] = a.z;
    hose[3] = a.x + (NEXT.x - a.x) * k;
    hose[4] = a.y + (NEXT.y - a.y) * k;
    hose[5] = a.z + (NEXT.z - a.z) * k;
    hose[6] = b.x + (a.x - b.x) * 0.36;
    hose[7] = b.y + (a.y - b.y) * 0.36;
    hose[8] = b.z + (a.z - b.z) * 0.36;
    hose[9] = b.x;
    hose[10] = b.y;
    hose[11] = b.z;
    writeHose(out, row, LIMB.b, hose, r0, r1);
    this.throat.set(hose);
    writeFace(out, row, p, 0);
    writeMisc(out, row, 0.1, 0, 0, 0);
  }

  /** Where a collar goes: the front of the neck, `t` of the way up it (body space). */
  collar(t: number, out: Point): Point {
    const n = this.throat;
    const [, , r0, r1] = this.is.bones.neck;
    const u = 1 - t;
    const c0 = u * u * u, c1 = 3 * u * u * t, c2 = 3 * u * t * t, c3 = t * t * t;
    const d0 = u * u, d1 = 2 * u * t, d2 = t * t;
    const ty = (n[4] - n[1]) * d0 + (n[7] - n[4]) * d1 + (n[10] - n[7]) * d2;
    const tz = (n[5] - n[2]) * d0 + (n[8] - n[5]) * d1 + (n[11] - n[8]) * d2;
    const r = (r0 + (r1 - r0) * t) / (hypot(ty, tz) || 1);
    out.x = n[0] * c0 + n[3] * c1 + n[6] * c2 + n[9] * c3;
    out.y = n[1] * c0 + n[4] * c1 + n[7] * c2 + n[10] * c3 - tz * r;
    out.z = n[2] * c0 + n[5] * c1 + n[8] * c2 + n[11] * c3 + ty * r;
    return out;
  }

  private leg(limb: number, node: number, h: number, side: number, fore: boolean): void {
    const { pose: p, is, row } = this;
    const { bones } = is;
    const out = this.troupe.poses;
    const from = fore ? bones.fore : bones.hind;
    const pitch = p[h + (fore ? 4 : 3)];
    setNode(node, side * p[h], p[h + 1], p[h + 2], side * (fore ? p[h + 3] : p[h + 4]), pitch, fore ? side * -p[h + 5] : 0, bones.paw);
    writeNode(out, row, node);
    bodyPoint(fore ? NODE.chest : NODE.hips, side * from[0], -from[1], fore ? bones.long : -bones.long, a);
    bodyPoint(node, 0, bones.leg[2] / bones.paw, 0, b);
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = hypot(dx, dy, dz);
    const slack = max(0, bones.high - from[1] - bones.leg[2] - len);
    const [elbow, knee, hock] = bones.knee;
    const out1 = fore ? -(elbow + slack * 0.75) : knee + slack * 0.9;
    const out2 = fore ? -(elbow * 0.3 + slack * 0.35) : -(hock + slack * 0.15);
    hose[0] = a.x;
    hose[1] = a.y;
    hose[2] = a.z;
    hose[3] = a.x + dx * 0.34 + side * slack * 0.25;
    hose[4] = a.y + dy * 0.34;
    hose[5] = a.z + dz * 0.34 + out1;
    hose[6] = a.x + dx * 0.7 + side * slack * 0.1;
    hose[7] = a.y + dy * 0.7;
    hose[8] = a.z + dz * 0.7 + out2;
    hose[9] = b.x;
    hose[10] = b.y;
    hose[11] = b.z;
    writeHose(out, row, limb, hose, bones.leg[0], bones.leg[1]);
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

const NEXT: Point = { x: 0, y: 0, z: 0 };
const frac = (x: number) => x - floor(x);

/** Now and then, for `long` seconds, something twitches: 0 → 1 → 0, once in about `every` seconds, never on the beat. */
export function twitch(clock: number, seed: number, every: number, long: number): number {
  const u = clock / every + seed * 7.3;
  const n = floor(u);
  const at = frac(sin(n * 12.9898 + seed * 78.233) * 43758.5453) * (1 - long / every);
  const x = ((u - n - at) * every) / long;
  return x <= 0 || x >= 1 ? 0 : sin(x * PI);
}

/** Put a paw somewhere: out from the middle, up and ahead (body space); how far its toes point down; turned out. */
export function paw(p: Float32Array, which: 'foreL' | 'foreR' | 'hindL' | 'hindR', out: number, up: number, ahead: number, pitch = 0, turn = 0): void {
  const h = which === 'foreL' ? P.lx : which === 'foreR' ? P.rx : which === 'hindL' ? P.flx : P.frx;
  const fore = which === 'foreL' || which === 'foreR';
  p[h] = out;
  p[h + 1] = up;
  p[h + 2] = ahead;
  p[h + (fore ? 4 : 3)] = pitch;
  p[h + (fore ? 3 : 4)] = turn;
}

/** Adrift: everything paddles, nothing gets anywhere. */
export function paddle(p: Float32Array, c: Cue, me: Beast, how = 1): void {
  const { bones } = me.is;
  const t = c.clock * 1.4 * how + c.seed * 9;
  p[P.pitch] += 0.3 * sin(t * 0.47) - 0.05;
  p[P.roll] += 0.34 * sin(t * 0.37 + 1);
  p[P.hipPitch] += 0.1 * sin(t * 0.9);
  p[P.chePitch] -= 0.16 * sin(t * 0.9 + 0.6);
  p[P.hipYaw] += 0.1 * sin(t * 0.6);
  for (let i = 0; i < 4; i++) {
    const fore = i < 2;
    const h = fore ? (i ? P.rx : P.lx) : i === 3 ? P.frx : P.flx;
    const w = t * 2.1 + i * 2.2 + (fore ? 0 : 1);
    p[h] *= 1.15;
    p[h + 1] += bones.high * (0.16 + 0.12 * sin(w));
    p[h + 2] += bones.long * (0.38 * cos(w) + (fore ? 0.25 : -0.25));
    p[h + (fore ? 4 : 3)] = 0.6 + 0.4 * sin(w + 1);
  }
  me.nod.y += bones.high * 0.05 * sin(t);
  p[P.headRoll] += 0.14 * drift(c.clock * 0.7, c.seed);
}
