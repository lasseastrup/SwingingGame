/**
 * The acting: gestures, moods, walking, looking, and the springs that make it all rubber.
 *
 * A gesture is a function that writes where every channel of a pose *wants* to be at a moment; the
 * springs (`relax`) take the puppet there with a little overshoot, so gestures blend into each other
 * without anybody having to write a transition, and hands arrive a beat after the body does.
 * The crowd and the named cast act with the same library.
 *
 * Hand positions are in chest space for a grown-up of 1.5 m: shoulders at 0.83, the head's centre at
 * 1.2 (0.29 wide each way), so a hand at (0.44, 1.36) is well clear of the hair.
 */
import { FOOT_STRIDE, HAND_STRIDE, P, POSE_SIZE, restPose, type Build } from './rig';
import { REST } from './layout';

const PI = Math.PI;
const { sin, cos, abs, max, min } = Math;

/** What a gesture gets to know. */
export interface Cue {
  /** Seconds into the gesture. */
  t: number;
  /** The puppet's own clock (s): never restarts, offset per puppet. */
  clock: number;
  /** Who is acting, 0–1: picks variants and offsets. */
  seed: number;
  /** How much of it, 0–1 and a little over. */
  k: number;
  /** The leading hand is the right one. */
  right: boolean;
  /** Where to, for pointing and offering: yaw (+ left) and pitch (+ down) from the chest (rad). */
  yaw: number;
  pitch: number;
}

export function newCue(): Cue {
  return { t: 0, clock: 0, seed: 0.5, k: 1, right: true, yaw: 0, pitch: 0 };
}

export type Gesture = (p: Float32Array, a: number, c: Cue) => void;

const lent: Cue = newCue();
/** The same cue for a moment, as if by somebody else or at another time (one at a time: it is always the same object). */
export function borrow(c: Cue, seed = c.seed, clock = c.clock): Cue {
  lent.t = c.t;
  lent.clock = clock;
  lent.seed = seed;
  lent.k = c.k;
  lent.right = c.right;
  lent.yaw = c.yaw;
  lent.pitch = c.pitch;
  return lent;
}

// ---------------------------------------------------------------------------------------------
// Small words

/** Place a hand: out, up, forward; pitch, twist, roll, yaw (rig.ts explains the angles). */
function hand(p: Float32Array, a: number, right: boolean, x: number, y: number, z: number, pitch: number, twist: number, roll = 0, yaw = 0): void {
  const h = a + (right ? P.rx : P.lx);
  p[h] = x;
  p[h + 1] = y;
  p[h + 2] = z;
  p[h + 3] = yaw;
  p[h + 4] = pitch;
  p[h + 5] = roll;
  p[h + 6] = twist;
}

function fingers(p: Float32Array, a: number, right: boolean, spread: number, index: number, curl: number, thumb: number, size = 1): void {
  const h = a + (right ? P.rSpread : P.lSpread);
  p[h] = spread;
  p[h + 1] = index;
  p[h + 2] = curl;
  p[h + 3] = thumb;
  p[h + 4] = size;
}

function elbow(p: Float32Array, a: number, right: boolean, bow: number, drop: number): void {
  const h = a + (right ? P.rBow : P.lBow);
  p[h] = bow;
  p[h + 1] = drop;
}

const OPEN = [1, 0, 0, 0] as const;
const open = (p: Float32Array, a: number, right: boolean, size = 1) => fingers(p, a, right, OPEN[0], OPEN[1], OPEN[2], OPEN[3], size);
const fist = (p: Float32Array, a: number, right: boolean) => fingers(p, a, right, 0, 0.95, 0.95, 0.85);
const flat = (p: Float32Array, a: number, right: boolean) => fingers(p, a, right, 0.15, 0.08, 0.1, 0.1);

export const ease = (x: number): number => {
  const t = min(1, max(0, x));
  return t * t * (3 - 2 * t);
};
/** 0 → 1 → 0 over a length, for one-shot moves. */
const hump = (x: number): number => (x <= 0 || x >= 1 ? 0 : sin(x * PI));
/** Slow noise, −1…1, smooth and never the same. */
export const drift = (t: number, s: number): number => (sin(t * 0.73 + s * 41) + sin(t * 1.31 + s * 17) * 0.7 + sin(t * 0.37 + s * 7)) / 2.7;

// ---------------------------------------------------------------------------------------------
// Moods: the face

export type Mood =
  | 'neutral' | 'happy' | 'joy' | 'laugh' | 'awe' | 'startled' | 'scared' | 'unimpressed' | 'sad' | 'angry'
  | 'think' | 'smug' | 'dizzy' | 'shy' | 'asleep' | 'love' | 'worried' | 'eager';

/** lidU lidL browH browA browL pop open curve wide round blush dizzy */
const MOODS: Record<Mood, readonly number[]> = {
  neutral: [0, 0, 0.1, 0.22, 0, 0, 0, 0.5, 1, 0, 0.35, 0],
  happy: [0, 0.12, 0.35, 0.25, 0, 0, 0.12, 0.95, 1.1, 0, 0.55, 0],
  joy: [0, 0.85, 0.6, 0.3, 0, 0, 0.85, 1.05, 1.2, 0, 0.85, 0],
  laugh: [0, 1, 0.7, 0.35, 0, 0, 1.1, 1.05, 1.15, 0, 0.8, 0],
  eager: [0, 0, 0.8, 0.35, 0, 0.12, 0.65, 1.05, 1.15, 0, 0.7, 0],
  awe: [0, 0, 1, 0.5, 0, 0.42, 0.4, 0.2, 0.9, 0.75, 0.5, 0],
  startled: [0, 0, 1.25, 0.3, 0, 1, 0.6, 0, 0.9, 1, 0.3, 0],
  scared: [0, 0, 1.1, 1.1, 0, 1, 1, -0.5, 1.15, 0.2, 0.2, 0],
  unimpressed: [0.46, 0.05, -0.15, -0.25, 0.55, 0, 0, -0.28, 0.75, 0, 0.1, 0],
  sad: [0.16, 0, 0.25, 1.3, 0, 0, 0, -0.9, 0.8, 0, 0.3, 0],
  worried: [0, 0, 0.45, 1.15, 0, 0.1, 0.1, -0.45, 0.8, 0, 0.3, 0],
  angry: [0.12, 0.12, -0.45, -1.2, 0, 0, 0.1, -0.75, 0.95, 0, 0.35, 0],
  think: [0.12, 0, 0.3, -0.05, 0.7, 0, 0, -0.12, 0.6, 0, 0.3, 0],
  smug: [0.42, 0.1, 0.2, -0.2, 0.35, 0, 0, 0.85, 0.9, 0, 0.45, 0],
  dizzy: [0, 0, 0.7, 0.6, 0.3, 0.3, 0.3, 0.35, 0.9, 0.2, 0.6, 1],
  shy: [0.12, 0.15, 0.3, 0.7, 0, 0, 0, 0.6, 0.65, 0, 1.1, 0],
  love: [0, 0.35, 0.6, 0.6, 0, 0.1, 0.25, 0.95, 1, 0, 1.1, 0],
  asleep: [1, 0, 0.1, 0.35, 0, 0, 0.12, 0.1, 0.6, 0.7, 0.35, 0],
};

const MOOD_AT = [P.lidU, P.lidL, P.browH, P.browA, P.browL, P.pop, P.open, P.curve, P.wide, P.round, P.blush, P.dizzy] as const;

export function mood(p: Float32Array, a: number, m: Mood, k = 1): void {
  const v = MOODS[m];
  for (let i = 0; i < MOOD_AT.length; i++) {
    const at = a + MOOD_AT[i];
    p[at] += (v[i] - p[at]) * k;
  }
}

// ---------------------------------------------------------------------------------------------
// Walking

/**
 * A walk cycle over the rest pose. `phase` in cycles (two steps each), `speed` in body metres a
 * second; the planted foot moves back exactly as fast as the body goes forward, so feet do not skate.
 */
export function stride(speed: number): number {
  return 0.5 + 0.36 * speed;
}

export interface Gait {
  bounce: number;
  sway: number;
  /** Leans forward (elders), or back (the proud). */
  stoop: number;
}

export function walk(p: Float32Array, a: number, phase: number, speed: number, amount: number, b: Build, g: Gait): void {
  if (amount <= 0.001) return;
  const run = ease((speed - 2.1) / 1.6);
  const L = stride(speed);
  const planted = 0.62 - 0.24 * run;
  for (let side = 0; side < 2; side++) {
    const f = a + P.flx + side * FOOT_STRIDE;
    let u = phase + side * 0.5;
    u -= Math.floor(u);
    const reach = (L * planted) / 2;
    let z: number;
    let y = 0;
    let pitch: number;
    if (u < planted) {
      const w = u / planted;
      z = reach * (1 - 2 * w);
      // Heel first, then rolling off the toes.
      pitch = -0.42 * (1 - ease(w / 0.22)) + 0.55 * ease((w - 0.72) / 0.28);
      y = 0.045 * ease((w - 0.72) / 0.28);
    } else {
      const w = (u - planted) / (1 - planted);
      z = -reach * cos(w * PI);
      y = 0.045 * (1 - w) + (0.085 + 0.05 * g.bounce + 0.13 * run) * sin(w * PI);
      pitch = 0.75 * cos(w * PI * 0.5) - 0.42 * w * w;
    }
    p[f] += (REST.legX * b.hips * 0.86 - p[f]) * amount;
    p[f + 1] += y * amount;
    p[f + 2] += z * amount;
    p[f + 3] += pitch * amount;
    p[f + 4] *= 1 - 0.7 * amount;
    // Arms go against the legs; in a run the elbows bend.
    const h = a + P.lx + side * HAND_STRIDE;
    const swing = -cos((phase + side * 0.5) * PI * 2 - 0.35) * (0.14 + 0.05 * g.bounce + 0.07 * run);
    p[h + 2] += (swing + 0.16 * run) * amount;
    p[h + 1] += (0.03 * g.bounce + abs(swing) * 0.22 + 0.24 * run) * amount;
    p[h + 4] += (-swing * 1.3 - 1.15 * run) * amount;
    p[h] += -0.04 * run * amount;
  }
  const c2 = phase * PI * 4;
  const s1 = phase * PI * 2;
  // Up over the planted leg, down between steps; a run leaves the ground instead.
  const bob = (0.012 + 0.03 * g.bounce) * cos(c2 - 0.9) + run * 0.05 * abs(sin(c2 * 0.5 - 0.5));
  p[a + P.hipY] += (bob - 0.014 - 0.02 * run) * amount;
  p[a + P.hipX] += 0.022 * (0.5 + g.sway) * sin(s1) * amount;
  p[a + P.hipRoll] += 0.07 * (0.4 + g.sway) * sin(s1) * amount;
  p[a + P.hipYaw] += 0.14 * cos(s1) * amount;
  p[a + P.cheYaw] += -0.24 * cos(s1) * amount;
  p[a + P.cheRoll] += -0.08 * (0.4 + g.sway) * sin(s1) * amount;
  p[a + P.hipPitch] += (0.03 + g.stoop * 0.5 + 0.2 * run) * amount;
  p[a + P.chePitch] += (g.stoop * 0.5 + 0.06 * run) * amount;
  p[a + P.headPitch] += (-(g.stoop * 0.8) - 0.18 * run + 0.03 * cos(c2)) * amount;
  p[a + P.headRoll] += -0.04 * g.sway * sin(s1) * amount;
  p[a + P.squash] += 0.018 * g.bounce * cos(c2 - 0.9) * amount;
  p[a + P.swayZ] += (-0.02 - 0.05 * run) * amount;
  p[a + P.swayX] += 0.015 * sin(s1) * amount;
  p[a + P.flare] += 0.012 * amount;
}

/** Turn the head (and a little of the chest, and the eyes first) towards a direction in body space. */
export function lookAt(p: Float32Array, a: number, yaw: number, pitch: number, k: number): void {
  if (k <= 0.001) return;
  const y = max(-1.9, min(1.9, yaw));
  const q = max(-1.15, min(0.8, pitch));
  const chest = max(-0.5, min(0.5, y * 0.32));
  const head = max(-1.15, min(1.15, y - chest));
  p[a + P.cheYaw] += chest * k;
  p[a + P.headYaw] += (head - p[a + P.headYaw]) * k;
  p[a + P.headPitch] += (q * 0.85 - p[a + P.headPitch]) * k;
  p[a + P.chePitch] += q * 0.12 * k;
  p[a + P.lookX] += (max(-1, min(1, (y - chest - head) * 1.4 + y * 0.35)) - p[a + P.lookX]) * k;
  p[a + P.lookY] += (max(-1, min(1, -q * 0.5)) - p[a + P.lookY]) * k;
}

/** Blinks: a quick close every few seconds, now and then a double. Not while the eyes are popping out. */
export function blink(p: Float32Array, a: number, clock: number, seed: number): void {
  if (p[a + P.pop] > 0.7) return;
  const period = 2.7 + seed * 2.6;
  const u = clock / period + seed * 7;
  const n = Math.floor(u);
  let t = (u - n) * period;
  if ((n & 3) === 1 && t > 0.24) t -= 0.24;
  if (t < 0.15) p[a + P.lidU] = max(p[a + P.lidU], sin((t / 0.15) * PI) * 1.25);
}

// ---------------------------------------------------------------------------------------------
// The gestures

function idle(p: Float32Array, a: number, c: Cue): void {
  const s = drift(c.clock * 0.9, c.seed);
  p[a + P.hipX] += 0.022 * s;
  p[a + P.hipRoll] += 0.055 * s;
  p[a + P.cheRoll] -= 0.07 * s;
  p[a + P.headRoll] += 0.05 * drift(c.clock * 0.6, c.seed + 0.3);
  p[a + P.headYaw] += 0.16 * drift(c.clock * 0.45, c.seed + 0.7);
  p[a + P.squash] += 0.006 * sin(c.clock * 2.1);
  const v = Math.floor(c.seed * 97) % 5;
  if (v === 1) {
    // One hand on the hip.
    hand(p, a, c.right, 0.235, 0.55, 0.05, 2.35, 0.7, 0.6);
    elbow(p, a, c.right, 0.13, 0.1);
  } else if (v === 2) {
    // Holding on to the straps, or to the lapels.
    for (const r of [false, true]) {
      hand(p, a, r, 0.115, 0.735, 0.225, 0.55, 2.2, -0.2);
      elbow(p, a, r, 0.05, 0.5);
      fist(p, a, r);
    }
  } else if (v === 3) {
    // Hands behind the back.
    for (const r of [false, true]) hand(p, a, r, 0.05, 0.5, -0.24, 2.9, 0.4, 0.5);
  }
}

function talk(p: Float32Array, a: number, c: Cue): void {
  idle(p, a, borrow(c, 0));
  gab(p, a, c);
}

/** The hands of somebody explaining something. */
function gab(p: Float32Array, a: number, c: Cue): void {
  const beat = c.clock * (4.2 + c.seed);
  const A = 0.5 + 0.5 * sin(c.clock * 0.9 + c.seed * 9);
  const x = 0.27 + 0.05 * sin(beat * 0.5);
  const y = 0.72 + 0.055 * sin(beat) + 0.08 * A;
  hand(p, a, c.right, x, y, 0.21 + 0.03 * cos(beat * 0.5), 1.15 + 0.3 * sin(beat), 2.1, 0.35);
  fingers(p, a, c.right, 0.5, 0.15, 0.3, 0.2);
  elbow(p, a, c.right, 0.02, 0.7);
  if (A > 0.45) {
    hand(p, a, !c.right, x, y - 0.03 + 0.05 * sin(beat + 2), 0.2, 1.2 + 0.3 * sin(beat + 2), 2.1, 0.35);
    fingers(p, a, !c.right, 0.5, 0.15, 0.3, 0.2);
    elbow(p, a, !c.right, 0.02, 0.7);
  }
  p[a + P.headPitch] += 0.07 * sin(beat * 0.5 + 1);
  p[a + P.headRoll] += 0.07 * sin(beat * 0.31);
  p[a + P.hipPitch] += 0.03 + 0.02 * sin(beat * 0.5);
  mood(p, a, 'happy', 0.6);
  // Lips, unless a voice drives them.
  p[a + P.open] = 0.18 + 0.42 * abs(sin(c.clock * 7.3 + c.seed * 5) * sin(c.clock * 2.9));
}

function wave(p: Float32Array, a: number, c: Cue): void {
  const w = sin(c.t * 9.5 + 0.8);
  hand(p, a, c.right, 0.42 + 0.085 * w, 1.35 - 0.02 * abs(w), 0.1, -0.04, 0, 0.12 + 0.5 * w);
  open(p, a, c.right, 1.22);
  elbow(p, a, c.right, 0.02, 0.3);
  hand(p, a, !c.right, 0.24, 0.52, 0.06, 2.6, 0.9, 0.25);
  const lean = c.right ? -1 : 1;
  p[a + P.hipRoll] += 0.045 * lean + 0.03 * w * lean;
  p[a + P.cheRoll] += 0.06 * lean;
  p[a + P.headRoll] += -0.11 * lean + 0.05 * w * lean;
  p[a + P.y] += 0.055 * c.k * max(0, sin(c.t * 9.5));
  p[a + P.squash] += 0.03 * sin(c.t * 9.5) * c.k;
  mood(p, a, 'eager');
}

/** The hand alone, for while the legs are still busy getting to the kerb. */
function reachUp(p: Float32Array, a: number, c: Cue): void {
  const eager = sin(c.t * 5.2 + c.seed * 6);
  hand(p, a, c.right, 0.35, 1.47 + 0.022 * eager, 0.2, -0.04, 0, 0.06 + 0.05 * eager);
  open(p, a, c.right, 1.4);
  elbow(p, a, c.right, 0.0, 0.35);
  mood(p, a, 'eager');
}

/** Up on the toes with a hand out, waiting for it. `k` 0–1 leans out to meet it. */
function highFive(p: Float32Array, a: number, c: Cue): void {
  const eager = sin(c.t * 5.2 + c.seed * 6);
  reachUp(p, a, c);
  const h = a + (c.right ? P.rx : P.lx);
  p[h + 1] += 0.05 * c.k;
  p[h + 2] += 0.16 * c.k;
  p[h + 4] += 0.16 * c.k;
  p[a + P.hipPitch] += 0.13 * c.k;
  p[a + P.headPitch] -= 0.1 * c.k;
  hand(p, a, !c.right, 0.31, 0.56, -0.06 - 0.12 * c.k, 2.75 + 0.3 * c.k, 0.8, 0.5);
  const lean = c.right ? 1 : -1;
  p[a + P.hipPitch] += 0.07;
  p[a + P.cheRoll] += -0.08 * lean;
  p[a + P.cheYaw] += 0.14 * lean;
  for (const f of [P.flx, P.frx]) {
    p[a + f + 3] = 0.42 + 0.1 * eager;
    p[a + f + 1] = 0.045 + 0.012 * eager;
  }
  p[a + P.hipY] += 0.05 + 0.012 * eager;
  mood(p, a, 'eager');
}

function hops(p: Float32Array, a: number, t: number, height: number, rate: number): void {
  const s = sin(t * rate);
  p[a + P.y] += height * max(0, s);
  p[a + P.squash] += s > 0 ? 0.05 : 0.1 * s;
  const up = max(0, s);
  for (const f of [P.flx, P.frx]) {
    p[a + f + 1] += 0.06 * up;
    p[a + f + 3] += 0.6 * up;
  }
  p[a + P.swayZ] += 0;
  p[a + P.flare] += 0.05 * up;
  p[a + P.skirtUp] += 0.05 * up;
}

function cheer(p: Float32Array, a: number, c: Cue): void {
  const r = 7.2 + c.seed * 1.6;
  hops(p, a, c.clock, 0.2 * c.k, r);
  for (const right of [false, true]) {
    const w = sin(c.clock * r * 1.0 + (right ? 0 : 0.9));
    hand(p, a, right, 0.40 + 0.06 * w, 1.33 + 0.075 * w, 0.06, -0.1, 0, 0.3 + 0.22 * w);
    if (c.seed > 0.55) fist(p, a, right);
    else open(p, a, right, 1.2);
    elbow(p, a, right, 0.03, 0.25);
  }
  p[a + P.headPitch] -= 0.2;
  p[a + P.headRoll] += 0.08 * sin(c.clock * r * 0.5);
  mood(p, a, 'joy');
}

function clap(p: Float32Array, a: number, c: Cue): void {
  const r = 13 + c.seed * 3;
  const w = 0.5 + 0.5 * cos(c.clock * r);
  for (const right of [false, true]) {
    hand(p, a, right, 0.042 + 0.125 * w, 0.86 + 0.02 * w, 0.29, 0.42, 1.5, -0.16 * w);
    flat(p, a, right);
    elbow(p, a, right, 0.07, 0.45);
  }
  p[a + P.squash] += 0.012 * cos(c.clock * r);
  p[a + P.headPitch] += 0.04 * cos(c.clock * r * 0.5);
  mood(p, a, 'happy');
}

function point(p: Float32Array, a: number, c: Cue): void {
  const s = c.right ? -1 : 1;
  const jab = 0.03 * sin(c.t * 6);
  const reach = 0.5 + jab;
  const yaw = max(-1.5, min(1.5, c.yaw)) * s; // + outwards
  const cp = cos(c.pitch);
  hand(p, a, c.right, REST.shoulderX + sin(yaw) * reach * cp, REST.shoulderY + 0.05 - sin(c.pitch) * reach, max(0.12, cos(yaw) * reach * cp), PI / 2 + c.pitch * 0.95, 0.25, 0, -yaw);
  fingers(p, a, c.right, 0.1, 0, 0.98, 0.75, 1.12);
  elbow(p, a, c.right, 0, 0.6);
  p[a + P.hipPitch] += 0.05;
  p[a + P.cheYaw] += 0.16 * -s * 0.6;
  mood(p, a, 'eager', 0.75);
}

function shrug(p: Float32Array, a: number, c: Cue): void {
  const u = ease(c.t / 0.28) * (1 - 0.35 * ease((c.t - 1.1) / 0.5));
  for (const right of [false, true]) {
    hand(p, a, right, 0.4, 0.72 + 0.07 * u, 0.15, 0.1, 1.35, 1.15);
    fingers(p, a, right, 0.7, 0.12, 0.18, 0);
    elbow(p, a, right, 0.02, 0.85);
  }
  p[a + P.neck] -= 0.03 * u;
  p[a + P.hipY] += 0.012 * u;
  p[a + P.headRoll] += 0.24 * u * (c.seed > 0.5 ? 1 : -1);
  mood(p, a, 'worried', 0.55);
  p[a + P.browH] = 0.9;
  p[a + P.curve] = -0.25;
}

function facepalm(p: Float32Array, a: number, c: Cue): void {
  const u = ease(c.t / 0.25);
  // The head goes down to meet the hand, so the hand has to be further out than one would think.
  hand(p, a, c.right, 0.03, 1.1, 0.35 + 0.1 * u, 0.32, PI, 0.42);
  fingers(p, a, c.right, 0.55, 0.12, 0.16, 0.1, 1.1);
  elbow(p, a, c.right, 0.06, 0.9);
  hand(p, a, !c.right, 0.24, 0.55, 0.05, 2.4, 0.7, 0.55);
  elbow(p, a, !c.right, 0.1, 0.2);
  p[a + P.headPitch] += 0.34 * u;
  p[a + P.headYaw] += 0.07 * sin(max(0, c.t - 0.5) * 5) * ease((c.t - 0.5) / 0.4);
  p[a + P.hipPitch] += 0.08 * u;
  mood(p, a, 'sad', 0.6);
  p[a + P.lidU] = 1;
}

function panic(p: Float32Array, a: number, c: Cue): void {
  const f = c.clock * 17;
  for (const right of [false, true]) {
    const s = right ? 1 : -1;
    hand(p, a, right, 0.315 + 0.012 * sin(f * 1.3), 1.17 + 0.02 * sin(f + s), 0.12, 0.1, 1.45, 0.05);
    fingers(p, a, right, 0.8, 0.1, 0.12, 0);
    elbow(p, a, right, 0.12, 0.15);
  }
  p[a + P.x] += 0.01 * sin(f * 1.7);
  p[a + P.headRoll] += 0.07 * sin(f * 0.8);
  p[a + P.hipPitch] += 0.05;
  // Feet that would like to be elsewhere.
  for (let i = 0; i < 2; i++) p[a + (i ? P.fry : P.fly)] += 0.07 * max(0, sin(f + i * PI));
  mood(p, a, 'scared');
}

function jump(p: Float32Array, a: number, c: Cue): void {
  const T = 0.92;
  const u = (c.t % T) / T;
  if (u < 0.26) {
    const w = sin((u / 0.26) * PI);
    p[a + P.squash] -= 0.2 * w;
    p[a + P.hipY] -= 0.07 * w;
    for (const right of [false, true]) hand(p, a, right, 0.3, 0.46, -0.2, 3.4, 0.6);
  } else {
    const w = (u - 0.26) / 0.74;
    const h = 4 * w * (1 - w);
    p[a + P.y] += 0.55 * h * c.k;
    p[a + P.squash] += 0.1 * (1 - 2 * abs(w - 0.5));
    for (const right of [false, true]) {
      hand(p, a, right, 0.44, 1.2, 0.05, 0.1, 0, 0.5);
      open(p, a, right, 1.15);
    }
    for (const f of [P.flx, P.frx]) {
      p[a + f] += 0.07 * h;
      p[a + f + 1] += 0.13 * h;
      p[a + f + 3] += 0.7 * h;
    }
    p[a + P.flare] += 0.07 * h;
    p[a + P.skirtUp] += 0.08 * h;
  }
  mood(p, a, 'joy');
}

function think(p: Float32Array, a: number, c: Cue): void {
  hand(p, a, c.right, 0.035, 0.965 + 0.012 * sin(c.clock * 3), 0.27, 0.35, 2.7, 0.35);
  fingers(p, a, c.right, 0.1, 0.25, 0.9, 0.2);
  elbow(p, a, c.right, 0.05, 1.0);
  hand(p, a, !c.right, 0.0, 0.7, 0.225, 1.5, 1.5, -1.25);
  elbow(p, a, !c.right, 0.06, 0.5);
  const s = c.seed > 0.5 ? 1 : -1;
  p[a + P.headRoll] += 0.14 * s;
  p[a + P.headPitch] -= 0.12;
  mood(p, a, 'think');
  p[a + P.lookX] = 0.65 * s;
  p[a + P.lookY] = 0.7;
}

function bow(p: Float32Array, a: number, c: Cue): void {
  const u = ease(c.t / 0.45) * (1 - ease((c.t - 1.25) / 0.5));
  p[a + P.hipPitch] += 1.0 * u;
  p[a + P.headPitch] += 0.3 * u;
  p[a + P.hipZ] -= 0.12 * u;
  hand(p, a, c.right, 0.02, 0.64, 0.24, 1.7, 1.5, -1.3);
  elbow(p, a, c.right, 0.06, 0.5);
  hand(p, a, !c.right, 0.46, 0.74 + 0.1 * u, -0.12, 1.6, 1.0, 1.1);
  open(p, a, !c.right);
  mood(p, a, 'happy');
  p[a + P.lidU] = max(p[a + P.lidU], u);
}

function dance(p: Float32Array, a: number, c: Cue): void {
  const beat = c.clock * PI * 2 * 1.0; // 120 to the minute, two beats a turn
  const s = sin(beat);
  const s2 = abs(sin(beat));
  const v = Math.floor(c.seed * 53) % 5;
  p[a + P.hipY] += -0.045 + 0.05 * s2;
  p[a + P.squash] += 0.035 * s2 - 0.015;
  p[a + P.swayX] += 0.05 * s;
  p[a + P.flare] += 0.03;
  // Weight from foot to foot.
  p[a + P.hipX] += 0.055 * s;
  p[a + P.fly] += 0.07 * max(0, -s);
  p[a + P.fry] += 0.07 * max(0, s);
  p[a + P.headRoll] += -0.13 * s;
  mood(p, a, v === 3 ? 'smug' : 'joy', 0.9);
  if (v === 0) {
    // Pumping.
    for (const right of [false, true]) {
      const w = right ? s : -s;
      hand(p, a, right, 0.32, 0.98 + 0.28 * w, 0.17, 0.25, 0.6, 0.1);
      fist(p, a, right);
      elbow(p, a, right, 0.06, 0.45);
    }
    p[a + P.cheRoll] += 0.13 * s;
  } else if (v === 1) {
    // The twist.
    p[a + P.hipYaw] += 0.5 * s;
    p[a + P.cheYaw] -= 0.75 * s;
    for (const right of [false, true]) {
      hand(p, a, right, 0.28, 0.72, 0.18 + (right ? 0.06 : -0.06) * s, 1.45, 1.5);
      fist(p, a, right);
      elbow(p, a, right, 0.09, 0.35);
    }
    p[a + P.flYaw] += 0.4 * s;
    p[a + P.frYaw] -= 0.4 * s;
  } else if (v === 2) {
    // Arms overhead, swaying like weed.
    for (const right of [false, true]) {
      const w = sin(beat * 0.5 + (right ? 0 : 0.6));
      hand(p, a, right, 0.36 + 0.13 * w * (right ? -1 : 1), 1.4, 0.05, 0, 0.2, 0.15 + 0.4 * w * (right ? -1 : 1));
      open(p, a, right, 1.1);
    }
    p[a + P.cheRoll] += 0.18 * sin(beat * 0.5);
    p[a + P.hipRoll] -= 0.12 * sin(beat * 0.5);
  } else if (v === 3) {
    // Pointing at everybody, one after the other.
    const r = sin(beat * 0.5) > 0;
    hand(p, a, r, 0.38, 1.2, 0.3, 0.55, 0.3, 0.3);
    fingers(p, a, r, 0.1, 0, 0.98, 0.7, 1.1);
    hand(p, a, !r, 0.24, 0.55, 0.05, 2.4, 0.7, 0.55);
    elbow(p, a, !r, 0.12, 0.2);
    p[a + P.cheYaw] += r ? 0.3 : -0.3;
  } else {
    // Something with the elbows.
    for (const right of [false, true]) {
      const w = right ? s : s;
      hand(p, a, right, 0.2, 0.78 + 0.03 * w, 0.2, 1.0, 1.9, -0.3);
      fist(p, a, right);
      elbow(p, a, right, 0.1 + 0.07 * s2, 0.05);
    }
    p[a + P.hipPitch] += 0.1 * s;
    p[a + P.neck] += 0.02 * s2;
    p[a + P.headPitch] += 0.18 * sin(beat * 2);
  }
}

function handsOnHips(p: Float32Array, a: number, c: Cue): void {
  for (const right of [false, true]) {
    hand(p, a, right, 0.24, 0.555, 0.055, 2.35, 0.7, 0.6);
    fingers(p, a, right, 0.3, 0.3, 0.35, 0.3);
    elbow(p, a, right, 0.15, 0.08);
  }
  p[a + P.chePitch] -= 0.07;
  p[a + P.headPitch] -= 0.04;
  p[a + P.headRoll] += 0.06 * drift(c.clock, c.seed);
  p[a + P.flx] += 0.025;
  p[a + P.frx] += 0.025;
}

function write(p: Float32Array, a: number, c: Cue): void {
  const j = c.clock * 11;
  const line = (c.clock * 0.45) % 1;
  hand(p, a, !c.right, 0.13, 0.8, 0.27, 0.95, 2.95, -0.35);
  fingers(p, a, !c.right, 0.2, 0.45, 0.5, 0.1);
  elbow(p, a, !c.right, 0.05, 0.6);
  hand(p, a, c.right, 0.02 - 0.09 * line + 0.05 + 0.007 * sin(j * 1.3), 0.93 + 0.01 * sin(j), 0.3, 1.05, 1.0, -0.4);
  fingers(p, a, c.right, 0, 0.7, 0.8, 0.6);
  elbow(p, a, c.right, 0.06, 0.4);
  p[a + P.headPitch] += 0.32;
  p[a + P.headYaw] += 0.08 * (c.right ? 1 : -1);
  p[a + P.lookY] = -0.5;
  mood(p, a, 'unimpressed', 0.8);
}

function phone(p: Float32Array, a: number, c: Cue): void {
  hand(p, a, true, 0.1, 0.9, 0.28, 0.45, PI, 0.12);
  fingers(p, a, true, 0.1, 0.3, 0.32, 0.4);
  elbow(p, a, true, 0.03, 0.8);
  if (Math.floor(c.seed * 31) % 2) {
    const tap = max(0, sin(c.clock * 9)) * 0.02;
    hand(p, a, false, 0.02, 0.98 - tap, 0.35 - tap, 0.8, 1.2, -0.45);
    fingers(p, a, false, 0, 0.2, 0.9, 0.5);
  }
  p[a + P.headPitch] += 0.3;
  p[a + P.lookY] = -0.5;
  mood(p, a, 'neutral');
}

/** Filming: the phone up in front of the face. */
function film(p: Float32Array, a: number, c: Cue): void {
  const w = 0.012 * sin(c.clock * 2.3);
  hand(p, a, true, 0.03, 1.14 + w, 0.44, 0.02, PI, 0.0);
  fingers(p, a, true, 0.1, 0.35, 0.36, 0.3);
  elbow(p, a, true, 0.08, 0.5);
  hand(p, a, false, 0.06, 1.1 + w, 0.4, 0.15, 2.6, -0.1);
  fingers(p, a, false, 0.1, 0.5, 0.55, 0.3);
  elbow(p, a, false, 0.08, 0.5);
  p[a + P.headPitch] -= 0.04;
  p[a + P.hipPitch] -= 0.03;
  mood(p, a, 'happy', 0.8);
}

function holdSign(p: Float32Array, a: number, c: Cue): void {
  const r = 5.2 + c.seed;
  const w = sin(c.clock * r);
  p[a + P.extraA] = 0.05 * w; // the sign's own height (crowd and cast put it on node b)
  for (const right of [false, true]) {
    hand(p, a, right, right ? 0.035 : -0.035, (right ? 1.13 : 0.98) + 0.05 * w, 0.31, 0.7, right ? 1.6 : 1.6, right ? -0.5 : -0.5);
    fist(p, a, right);
    elbow(p, a, right, 0.09, 0.4);
  }
  p[a + P.squash] += 0.02 * w;
  p[a + P.hipY] += 0.012 * w;
  p[a + P.headRoll] += 0.06 * sin(c.clock * r * 0.5);
  mood(p, a, 'eager');
}

/** Sitting on something 0.42 m high, feet swinging if they do not reach. */
function sit(p: Float32Array, a: number, c: Cue): void {
  const k = sin(c.clock * 1.9 + c.seed * 5);
  p[a + P.hipY] += 0.075;
  p[a + P.hipZ] -= 0.03;
  p[a + P.hipPitch] -= 0.06;
  p[a + P.flz] = 0.4 + 0.02 * k;
  p[a + P.frz] = 0.41 - 0.02 * k;
  p[a + P.fly] = 0.04 + 0.02 * k;
  p[a + P.fry] = 0.04 - 0.02 * k;
  p[a + P.flPitch] = -0.2;
  p[a + P.frPitch] = -0.2;
  for (const right of [false, true]) {
    hand(p, a, right, 0.13, 0.56, 0.24, 1.75, 0.4, -0.2);
    fingers(p, a, right, 0.2, 0.3, 0.3, 0.2);
  }
  p[a + P.headYaw] += 0.25 * drift(c.clock * 0.5, c.seed);
}

function float(p: Float32Array, a: number, c: Cue): void {
  const t = c.clock * 1.5 + c.seed * 9;
  p[a + P.pitch] += 0.28 * sin(t * 0.53) + 0.12;
  p[a + P.roll] += 0.3 * sin(t * 0.41 + 1);
  p[a + P.hipPitch] += 0.16 * sin(t * 0.8);
  for (let i = 0; i < 2; i++) {
    const right = i === 1;
    const w = t * 1.55 + i * PI * 0.8;
    // Swimming, more or less.
    hand(p, a, right, 0.44 + 0.07 * sin(w), 0.86 + 0.2 * cos(w), 0.12 + 0.2 * sin(w), 1.1 + 0.5 * cos(w), 0.4, 0.7);
    fingers(p, a, right, 0.7, 0.1, 0.12, 0.1);
    const f = a + (right ? P.frx : P.flx);
    p[f] += 0.03;
    p[f + 1] += 0.05 + 0.08 * sin(w * 1.25);
    p[f + 2] += 0.17 * sin(w * 1.25 + 1.2) - 0.06;
    p[f + 3] += 0.55 + 0.3 * sin(w * 1.25);
  }
  p[a + P.headPitch] -= 0.1;
  p[a + P.skirtUp] += 0.09;
  p[a + P.flare] += 0.05 + 0.02 * sin(t * 2);
  mood(p, a, c.seed < 0.3 ? 'scared' : c.seed < 0.65 ? 'awe' : 'joy');
}

function lookUp(p: Float32Array, a: number, c: Cue): void {
  p[a + P.headPitch] -= 0.62;
  p[a + P.chePitch] -= 0.13;
  p[a + P.lookY] = 0.7;
  if (c.seed < 0.45) {
    hand(p, a, c.right, 0.14, 1.36, 0.25, 0.75, 0.35, -1.15);
    flat(p, a, c.right);
    elbow(p, a, c.right, 0.08, 0.2);
  }
  mood(p, a, 'awe', 0.85);
}

function faint(p: Float32Array, a: number, c: Cue): void {
  const sway = hump(c.t / 0.9);
  const fall = ease((c.t - 0.7) / 0.5) ** 2;
  p[a + P.roll] += 0.16 * sin(c.t * 9) * sway;
  p[a + P.pitch] -= 1.5 * fall;
  p[a + P.y] += 0.12 * fall;
  const settle = ease((c.t - 1.2) / 0.4);
  hand(p, a, c.right, 0.06 + 0.5 * settle, 1.28 - 0.35 * settle, 0.27 - 0.42 * settle, 0.3, 2.8 - 2.2 * settle, 0.4 + 0.9 * settle);
  open(p, a, c.right);
  hand(p, a, !c.right, 0.5, 0.86, -0.1 - 0.05 * fall, 1.3, 0.5, 1.2);
  open(p, a, !c.right);
  // One leg goes up, thinks about it, and comes down.
  const leg = hump((c.t - 1.15) / 0.75);
  p[a + P.flz] += 0.34 * leg;
  p[a + P.fly] += 0.16 * leg;
  mood(p, a, c.t < 0.7 ? 'startled' : 'dizzy');
  if (c.t > 2.2) {
    p[a + P.dizzy] = 0;
    p[a + P.lidU] = 1;
    p[a + P.curve] = 0.6;
  }
}

/** As wide as they go: it is usually a big parcel. */
function hug(p: Float32Array, a: number, c: Cue): void {
  const s = sin(c.clock * 2.1 + c.seed * 6);
  for (const right of [false, true]) {
    hand(p, a, right, 0.3 - 0.03 * s, 0.88 + (right ? 0.05 : -0.03), 0.4 + 0.02 * s, 1.05, 1.35, 0.1, 0.25);
    fingers(p, a, right, 0.45, 0.1, 0.16, 0.15);
    elbow(p, a, right, 0.03, 0.3);
  }
  p[a + P.hipRoll] += 0.05 * s;
  p[a + P.hipPitch] += 0.16;
  p[a + P.headRoll] += 0.28 * (c.seed > 0.5 ? -1 : 1);
  mood(p, a, 'love');
  p[a + P.lidU] = 1;
}

function knit(p: Float32Array, a: number, c: Cue): void {
  const w = c.clock * 8.5;
  for (const right of [false, true]) {
    const o = right ? 0 : PI;
    hand(p, a, right, 0.085 + 0.012 * sin(w + o), 0.74 + 0.014 * cos(w + o), 0.26, 1.15, 1.35, -0.35);
    fingers(p, a, right, 0.1, 0.45, 0.65, 0.4);
    elbow(p, a, right, 0.07, 0.35);
  }
  p[a + P.headPitch] += 0.22 + 0.015 * sin(w);
  p[a + P.lookY] = -0.45;
  mood(p, a, 'happy', 0.7);
}

/** Holding on with both hands above the head, everything else trailing. */
function hang(p: Float32Array, a: number, c: Cue): void {
  const t = c.clock * 3.1 + c.seed * 11;
  for (const right of [false, true]) {
    hand(p, a, right, 0.085, 1.74, 0.03, 0.02, 0.5, -0.16);
    fingers(p, a, right, 0.1, 0.75, 0.8, 0.5, 1.12);
    elbow(p, a, right, 0.0, 0.3);
  }
  p[a + P.hipPitch] += 0.12 * sin(t * 0.7);
  p[a + P.hipRoll] += 0.1 * sin(t * 0.5);
  p[a + P.hipY] -= 0.02;
  for (let i = 0; i < 2; i++) {
    const w = t * 1.7 + i * PI;
    const f = a + (i ? P.frx : P.flx);
    p[f] -= 0.02;
    p[f + 1] += 0.05 + 0.04 * sin(w);
    p[f + 2] += 0.15 * sin(w + 0.8);
    p[f + 3] += 0.7 + 0.25 * sin(w);
  }
  p[a + P.skirtUp] -= 0.02;
  p[a + P.headPitch] -= 0.18;
  if (c.seed < 0.45) mood(p, a, 'scared');
  else mood(p, a, 'joy');
}

// Things only the crowd does.

/** Staring at one's own hand: it has touched greatness. */
function awe(p: Float32Array, a: number, c: Cue): void {
  hand(p, a, c.right, 0.12, 1.0 + 0.012 * sin(c.clock * 2.6), 0.34, 0.3, PI * 0.96, 0.1);
  fingers(p, a, c.right, 0.8, 0.12, 0.14, 0.05, 1.18);
  elbow(p, a, c.right, 0.03, 0.85);
  // The other hand holds the wrist, in case it gets away.
  if (c.seed > 0.4) {
    hand(p, a, !c.right, -0.06, 0.88, 0.3, 1.1, 1.7, -0.95);
    fingers(p, a, !c.right, 0.2, 0.6, 0.65, 0.4);
    elbow(p, a, !c.right, 0.1, 0.4);
  }
  p[a + P.headPitch] += 0.2;
  p[a + P.headYaw] += (c.right ? -1 : 1) * 0.16;
  p[a + P.headRoll] += (c.right ? -1 : 1) * 0.08;
  p[a + P.lookY] = -0.35;
  p[a + P.lookX] = c.right ? -0.3 : 0.3;
  mood(p, a, c.t > 1.4 ? 'love' : 'awe');
}

/** "This hand. THIS one." */
function tell(p: Float32Array, a: number, c: Cue): void {
  const j = sin(c.t * 11);
  hand(p, a, c.right, 0.31, 1.1 + 0.02 * j, 0.24, 0.1, 0.5, 0.2);
  open(p, a, c.right, 1.25);
  elbow(p, a, c.right, 0.04, 0.8);
  hand(p, a, !c.right, 0.02 - 0.03 * j, 0.98, 0.33, 0.95, 1.2, -1.1);
  fingers(p, a, !c.right, 0.1, 0, 0.95, 0.7);
  elbow(p, a, !c.right, 0.08, 0.5);
  p[a + P.y] += 0.05 * max(0, sin(c.t * 9));
  p[a + P.squash] += 0.03 * sin(c.t * 9);
  p[a + P.hipPitch] += 0.08;
  mood(p, a, 'eager');
  p[a + P.open] = 0.35 + 0.5 * abs(sin(c.t * 8.3));
}

/** The hand nobody took: looked at, sadly, front and back. */
function leftHanging(p: Float32Array, a: number, c: Cue): void {
  const turn = ease((c.t - 0.5) / 0.35) - ease((c.t - 1.2) / 0.35);
  const down = ease((c.t - 1.7) / 0.6);
  hand(p, a, c.right, 0.14 + 0.1 * down, 0.98 - 0.5 * down, 0.33 - 0.28 * down, 0.3 + 2.6 * down, PI * (1 - turn) * (1 - down) + 1.1 * down, 0.1);
  fingers(p, a, c.right, 0.5 - 0.4 * down, 0.2 + 0.2 * down, 0.25 + 0.25 * down, 0.1);
  elbow(p, a, c.right, 0.03, 0.85);
  p[a + P.headPitch] += 0.28 + 0.12 * down;
  p[a + P.hipPitch] += 0.08;
  p[a + P.neck] -= 0.02;
  p[a + P.lookY] = -0.5;
  mood(p, a, 'sad');
}

/** …or it was only going to stroke one's hair all along. */
function hairStroke(p: Float32Array, a: number, c: Cue): void {
  const u = (c.t * 0.9) % 1;
  hand(p, a, c.right, 0.26 + 0.05 * u, 1.5 - 0.17 * u, 0.12 - 0.3 * u, -0.35 - 0.7 * u, 1.2, 0.65);
  fingers(p, a, c.right, 0.35, 0.25, 0.3, 0.2);
  elbow(p, a, c.right, 0.12, 0.05);
  p[a + P.headRoll] += (c.right ? -1 : 1) * 0.12;
  p[a + P.headYaw] += (c.right ? 1 : -1) * 0.3;
  p[a + P.headPitch] -= 0.1;
  mood(p, a, 'smug');
  p[a + P.lookX] = c.right ? 0.7 : -0.7;
  p[a + P.lookY] = 0.4;
  p[a + P.round] = 0.7;
  p[a + P.open] = 0.12;
}

/** Whoa: arms windmilling after a spin, eyes going round. */
function dizzy(p: Float32Array, a: number, c: Cue): void {
  const w = c.t * 8.5;
  const k = max(0, 1 - c.t / 2.2);
  p[a + P.roll] += 0.16 * sin(w * 0.6) * k;
  p[a + P.pitch] += 0.1 * cos(w * 0.6) * k;
  p[a + P.headRoll] += 0.22 * sin(w * 0.6 + 0.8) * k;
  for (const right of [false, true]) {
    const o = right ? 0 : 1.7;
    hand(p, a, right, 0.45, 0.88 + 0.16 * sin(w * 0.8 + o), 0.12 * cos(w * 0.8 + o), 1.0, 0.5, 1.0);
    fingers(p, a, right, 0.9, 0.05, 0.08, 0);
  }
  mood(p, a, 'dizzy');
  p[a + P.dizzy] = 0.05 + ((c.t * 0.9) % 1);
}

/** Leaning out over the kerb (or a railing) and waving somebody in. */
function lean(p: Float32Array, a: number, c: Cue): void {
  p[a + P.hipPitch] += 0.42;
  p[a + P.headPitch] -= 0.4;
  wave(p, a, c);
}

function shy(p: Float32Array, a: number, c: Cue): void {
  const s = c.seed > 0.5 ? 1 : -1;
  for (const right of [false, true]) {
    hand(p, a, right, 0.03 + 0.012 * sin(c.clock * 3 + (right ? 1 : 0)), 0.6, 0.23, 2.2, 1.4, -0.5);
    fingers(p, a, right, 0.05, 0.4, 0.5, 0.3);
    elbow(p, a, right, 0.04, 0.6);
  }
  p[a + P.hipYaw] += 0.22 * sin(c.clock * 1.6);
  p[a + P.headRoll] += 0.2 * s;
  p[a + P.headPitch] += 0.12;
  p[a + P.frYaw] = -0.3;
  p[a + P.flYaw] = -0.3;
  mood(p, a, 'shy');
  p[a + P.lookX] = 0.5 * s;
  p[a + P.lookY] = 0.3;
}

/** Nose to a shop window. */
function browse(p: Float32Array, a: number, c: Cue): void {
  const v = Math.floor(c.seed * 71) % 3;
  p[a + P.hipPitch] += 0.12;
  p[a + P.headYaw] += 0.3 * drift(c.clock * 0.7, c.seed);
  if (v === 0) think(p, a, c);
  else if (v === 1) {
    for (const right of [false, true]) hand(p, a, right, 0.05, 0.5, -0.24, 2.9, 0.4, 0.5);
    mood(p, a, 'happy', 0.5);
  } else {
    // Hands cupped against the glass.
    for (const right of [false, true]) {
      hand(p, a, right, 0.25, 1.24, 0.3, 0.1, 1.2, -0.25);
      flat(p, a, right);
    }
    p[a + P.hipPitch] += 0.08;
    mood(p, a, 'awe', 0.5);
  }
}

/** Both arms wide open: come here. */
function openArms(p: Float32Array, a: number, c: Cue): void {
  const s = sin(c.clock * 3.4);
  for (const right of [false, true]) {
    hand(p, a, right, 0.52 + 0.02 * s, 1.0 + 0.04 * s, 0.24, 0.55, 0.35, 0.7);
    open(p, a, right, 1.18);
    elbow(p, a, right, 0.0, 0.5);
  }
  p[a + P.hipPitch] += 0.14;
  p[a + P.chePitch] -= 0.05;
  p[a + P.y] += 0.03 * max(0, s);
  mood(p, a, 'joy', 0.9);
}

/** Two hands on a bar at waist height: prams, rollators, trolleys. */
function push(p: Float32Array, a: number, _c: Cue): void {
  for (const right of [false, true]) {
    hand(p, a, right, 0.13, 0.66, 0.33, 1.65, 0.1, 0);
    fist(p, a, right);
    elbow(p, a, right, 0.05, 0.7);
  }
  p[a + P.hipPitch] += 0.05;
}

function strum(p: Float32Array, a: number, c: Cue): void {
  const w = sin(c.clock * PI * 4);
  hand(p, a, true, 0.06, 0.64 + 0.05 * w, 0.27, 1.6, 1.5, -1.1);
  fingers(p, a, true, 0.1, 0.4, 0.5, 0.3);
  elbow(p, a, true, 0.13, 0.25);
  hand(p, a, false, 0.4, 0.84 + 0.02 * sin(c.clock * 1.7), 0.22, 0.6, 2.6, -0.2);
  fingers(p, a, false, 0.2, 0.7, 0.75, 0.2);
  p[a + P.headRoll] += 0.12 * sin(c.clock * PI * 2);
  p[a + P.hipY] += 0.012 * abs(w);
  p[a + P.fry] += 0.0;
  p[a + P.frPitch] = -0.35 * max(0, sin(c.clock * PI * 4));
  mood(p, a, 'joy', 0.8);
  p[a + P.open] = 0.3 + 0.4 * abs(sin(c.clock * 3.1));
}

/** Met at speed: a spinning top with its arms out. `k` is how fast it still turns (1 at the start). */
function whirl(p: Float32Array, a: number, c: Cue): void {
  const k = min(1, max(0, c.k));
  for (const right of [false, true]) {
    const lead = right === c.right;
    hand(p, a, right, 0.3 + 0.3 * k, 0.86 + (lead ? 0.2 : 0.02) * k, 0.1 - 0.1 * k, 1.5 - 0.3 * k, 0.2, 1.25 * k);
    open(p, a, right, 1.15);
    elbow(p, a, right, 0, 0.3);
  }
  // On one leg, the other thrown out behind.
  const f = a + (c.right ? P.flx : P.frx);
  p[f] += 0.12 * k;
  p[f + 1] += 0.2 * k;
  p[f + 2] -= 0.16 * k;
  p[f + 3] += 0.8 * k;
  const g = a + (c.right ? P.frx : P.flx);
  p[g] *= 1 - 0.7 * k;
  p[g + 1] += 0.03 * k;
  p[g + 3] += 0.45 * k;
  p[a + P.roll] += 0.1 * sin(c.t * 7) * k;
  p[a + P.headRoll] += (c.right ? 1 : -1) * 0.2 * k;
  p[a + P.squash] += 0.07 * k;
  p[a + P.flare] += 0.16 * k;
  p[a + P.skirtUp] += 0.13 * k;
  mood(p, a, c.t < 0.22 ? 'startled' : 'joy');
}

/** Out of the way, sideways or straight up: arms and legs everywhere. `k` 0–1 through the jump. */
function leap(p: Float32Array, a: number, c: Cue): void {
  const h = sin(min(1, max(0, c.k)) * PI);
  const v = Math.floor(c.seed * 29) % 3;
  for (const right of [false, true]) {
    const lead = right === c.right;
    if (v === 0) hand(p, a, right, 0.46, 1.28 + (lead ? 0.1 : -0.12), 0.08, 0, 0.1, 0.75);
    else if (v === 1) hand(p, a, right, 0.3, 1.2, 0.3, 0.2, 0, 0.1);
    else hand(p, a, right, lead ? 0.55 : 0.4, lead ? 0.98 : 1.32, 0, 0.7, 0.1, 1.1);
    fingers(p, a, right, 1, 0, 0, 0, 1.15);
  }
  for (const f of [P.flx, P.frx]) {
    p[a + f] += 0.15 * h;
    p[a + f + 1] += (v === 1 ? 0.26 : 0.13) * h;
    p[a + f + 2] += (v === 1 ? 0.12 : 0) * h;
    p[a + f + 3] += (v === 1 ? -0.3 : 0.6) * h;
  }
  p[a + P.squash] += 0.09 * h;
  p[a + P.flare] += 0.09 * h;
  p[a + P.skirtUp] += 0.08 * h;
  mood(p, a, 'startled');
}

/** That was close: a hand across the brow, a long breath out. */
function phew(p: Float32Array, a: number, c: Cue): void {
  const w = ease((c.t - 0.2) / 0.7);
  hand(p, a, c.right, 0.24 - 0.34 * w, 1.36, 0.27, 0.55, 2.5, -1.3 + 0.3 * w);
  flat(p, a, c.right);
  elbow(p, a, c.right, 0.08, 0.3);
  p[a + P.hipPitch] += 0.09;
  p[a + P.squash] -= 0.035 * hump(c.t / 1.1);
  mood(p, a, 'worried', 0.8);
  p[a + P.round] = 0.8;
  p[a + P.open] = 0.2;
}

/** Nobody took it, but the neighbour's was free too. */
function patFive(p: Float32Array, a: number, c: Cue): void {
  const clapAt = ease((c.t - 0.25) / 0.16);
  hand(p, a, c.right, 0.1, 1.12 + 0.05 * clapAt, 0.2 + 0.28 * clapAt, 0.05, 0.1, 0);
  open(p, a, c.right, 1.15);
  p[a + P.y] += 0.12 * hump((c.t - 0.2) / 0.4);
  p[a + P.hipPitch] += 0.08 * clapAt;
  mood(p, a, 'joy', 0.9);
}

/** On the grass with the legs out in front. */
function picnic(p: Float32Array, a: number, c: Cue): void {
  const k = sin(c.clock * 1.3 + c.seed * 6);
  p[a + P.hipY] -= 0.31;
  p[a + P.hipPitch] -= 0.14;
  p[a + P.headPitch] += 0.08;
  p[a + P.flz] = 0.46;
  p[a + P.frz] = 0.44;
  p[a + P.fly] = 0.05;
  p[a + P.fry] = 0.05;
  p[a + P.flPitch] = -1.05 + 0.12 * k;
  p[a + P.frPitch] = -1.05 - 0.12 * k;
  for (const right of [false, true]) {
    hand(p, a, right, 0.27, 0.44, -0.2, 2.2, 0.2, 0.3);
    flat(p, a, right);
  }
  if (c.seed > 0.5) hand(p, a, c.right, 0.12, 0.8 + 0.03 * k, 0.26, 1.1, 1.6, -0.2);
  p[a + P.headYaw] += 0.3 * drift(c.clock * 0.5, c.seed);
  mood(p, a, 'happy');
}

/** In a wheelchair: seated, hands on the rims, pushing along with the walk's own phase in `yaw`. */
function roll(p: Float32Array, a: number, c: Cue): void {
  p[a + P.hipY] += 0.03;
  p[a + P.hipZ] -= 0.02;
  p[a + P.hipPitch] += 0.05 + 0.1 * c.k * sin(c.yaw);
  p[a + P.flz] = 0.38;
  p[a + P.frz] = 0.38;
  p[a + P.fly] = 0.1;
  p[a + P.fry] = 0.1;
  p[a + P.flYaw] = 0.05;
  p[a + P.frYaw] = 0.05;
  const push = c.k * sin(c.yaw);
  for (const right of [false, true]) {
    hand(p, a, right, 0.33, 0.56 - 0.04 * abs(push), 0.1 + 0.16 * push, 2.1 - 0.5 * push, 0.9, 0.1);
    fingers(p, a, right, 0.1, 0.5, 0.55, 0.3);
    elbow(p, a, right, 0.1, 0.2);
  }
}

function asleep(p: Float32Array, a: number, c: Cue): void {
  const b = sin(c.clock * 1.4);
  p[a + P.headPitch] += 0.42 + 0.05 * b;
  p[a + P.headRoll] += 0.14;
  p[a + P.squash] += 0.012 * b;
  mood(p, a, 'asleep');
}

function none(): void {}

export const GESTURES = {
  none, idle, talk, wave, highFive, reachUp, cheer, clap, point, shrug, facepalm, panic, jump, think, bow, dance, handsOnHips, write, phone,
  holdSign, sit, float, lookUp, faint, hug, knit, hang,
  film, awe, tell, leftHanging, hairStroke, dizzy, lean, shy, browse, openArms, push, strum, asleep, gab, whirl, leap, phew, patFive, picnic, roll,
} satisfies Record<string, Gesture>;

export type GestureName = keyof typeof GESTURES;

// ---------------------------------------------------------------------------------------------
// Springs

/** Frequency (rad/s) and damping ratio of each channel; 0 means it goes straight there. */
const W2 = new Float32Array(POSE_SIZE);
const D2 = new Float32Array(POSE_SIZE);

function tune(from: number, count: number, w: number, z: number): void {
  for (let i = from; i < from + count; i++) {
    W2[i] = w * w;
    D2[i] = 2 * z * w;
  }
}
tune(P.x, 3, 0, 0);
tune(P.yaw, 3, 17, 0.8);
tune(P.squash, 1, 24, 0.36);
tune(P.hipX, 3, 18, 0.72);
tune(P.hipYaw, 3, 15, 0.72);
tune(P.cheYaw, 3, 14, 0.66);
tune(P.headYaw, 3, 14, 0.62);
tune(P.neck, 1, 20, 0.5);
for (const h of [P.lx, P.rx]) {
  tune(h, 3, 17, 0.6);
  tune(h + 3, 4, 18, 0.72);
  tune(h + 7, 4, 24, 0.8);
  tune(h + 11, 1, 20, 0.45);
  tune(h + 12, 2, 14, 0.8);
}
tune(P.flx, 10, 0, 0);
tune(P.lookX, 2, 34, 0.9);
tune(P.lidU, 2, 0, 0);
tune(P.browH, 3, 24, 0.7);
tune(P.pop, 1, 26, 0.5);
tune(P.open, 1, 34, 0.85);
tune(P.curve, 3, 22, 0.8);
tune(P.blush, 3, 9, 1);
tune(P.dizzy, 1, 0, 0);
tune(P.swayX, 4, 11, 0.32);
tune(P.extraA, 2, 0, 0);

/**
 * The longest step the springs take (s). The quickest of them, the eyes and the mouth, fly apart
 * beyond 26 ms, which is less than one frame of a game that runs at thirty.
 */
const STEP = 0.02;

/**
 * Move a pose towards its target. Substeps keep the springs stable when a far puppet is only updated
 * every few frames.
 */
export function relax(pose: Float32Array, vel: Float32Array, target: Float32Array, at: number, t: number, dt: number): void {
  const n = dt > STEP ? Math.ceil(dt / STEP) : 1;
  const h = dt / n;
  for (let i = 0; i < POSE_SIZE; i++) {
    const w2 = W2[i];
    const want = target[t + i];
    if (w2 === 0) {
      pose[at + i] = want;
      continue;
    }
    let x = pose[at + i];
    let v = vel[at + i];
    const d = D2[i];
    for (let s = 0; s < n; s++) {
      v += ((want - x) * w2 - v * d) * h;
      x += v * h;
    }
    pose[at + i] = x;
    vel[at + i] = v;
  }
}

/** Put a pose where its target is, at rest. */
export function snap(pose: Float32Array, vel: Float32Array, target: Float32Array, at: number, t: number): void {
  for (let i = 0; i < POSE_SIZE; i++) {
    pose[at + i] = target[t + i];
    vel[at + i] = 0;
  }
}

export { restPose, POSE_SIZE };
