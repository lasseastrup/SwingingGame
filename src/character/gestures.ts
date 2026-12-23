/**
 * What the car does with its hands: every `HeroGesture`, as a function of time.
 *
 * A gesture says where the hands, the body and the face want to be at `t` seconds; springs carry them
 * there (carPose, arms, face), so arrivals overshoot and settle by themselves and one gesture runs
 * into the next. What is keyed here is what a spring cannot know: the wind-up before the move, the
 * beat of it, the hold, and the look that goes with it.
 *
 * Positions are in the body's frame (metres: x out to the side of the hand that does it, y up, z
 * forward), so each is written once and works for either hand. Hands go round the outside of the car:
 * the arms come out of the side windows, and what they do is meant to be seen from behind as well.
 */
import { Vector3 } from 'three';
import type { HeroGesture } from '../contracts/story';
import { smoothstep } from './frame';
import type { HandShape } from './hero/hands';
import { F, type FaceKey, type FacePart, type HandWish, type Wishes } from './wish';

/** What a gesture has to go on. */
export interface Stage {
  /** Seconds into it, on its own clock (run faster if it has to be over sooner than it likes). */
  t: number;
  /** How long it lasts on that clock; Infinity while nobody has said when it ends. */
  len: number;
  w: Wishes;
  /** The hand that does what needs one hand: +1 left, −1 right. */
  main: number;
  /** Which way it looks (unit, body frame), and whether it was told to. */
  look: Vector3;
  told: boolean;
  /** Arms that are gone already. */
  leftGone: boolean;
  rightGone: boolean;
}

/** How long each takes when nobody hurries it (s): a good `gestureLength` for the story. Loops say one round. */
export const GESTURE_SECONDS: Readonly<Record<HeroGesture, number>> = {
  wave: 2.2, thumbsUp: 1.4, thumbsDown: 1.6, shrug: 1.5, facepalm: 2.1, clap: 1.8, jazz: 1.8, point: 1.5, bow: 1.9, flex: 2.2,
  think: 2.6, heart: 2.2, dance: 8, coverEyes: 2.4, pop: 2.4, inspect: 3.4, hug: 2.4, pullOff: 4.4, peace: 1.5, sneeze: 2.4,
  stretch: 2.8, salute: 1.6, shush: 1.8, offer: 2.2, knock: 1.9,
};

/** The least each needs to be read at all (s): asked to be shorter, it is played faster. */
const LEAST: Partial<Record<HeroGesture, number>> = { wave: 0.9, facepalm: 1.3, bow: 1.2, sneeze: 2, pullOff: 3, inspect: 1.8, stretch: 1.8, pop: 1.2, dance: 1, hug: 1.2, knock: 1.1 };

/** Hands go home this long before the end. */
const OUT = 0.22;

type Part = { readonly i: Uint8Array; readonly v: Float32Array };
const part = (p: FacePart): Part => {
  const keys = Object.keys(p) as FaceKey[];
  return { i: Uint8Array.from(keys, (k) => F[k]), v: Float32Array.from(keys, (k) => p[k]!) };
};

/** Pull some of the face `k` of the way to a part of an expression. */
export function put(face: Float32Array, p: Part, k: number): void {
  if (!(k > 0)) return;
  const w = Math.min(1, k);
  for (let n = 0; n < p.i.length; n++) {
    const i = p.i[n];
    if (i >= F.art) {
      if (w > 0.5) face[i] = p.v[n];
    } else face[i] += (p.v[n] - face[i]) * w;
  }
}

const v = new Vector3();

/** Ask a hand to be somewhere: wrist, where the fingers point, where the palm faces; x is outwards. */
export function hand(
  g: { w: Wishes },
  side: number,
  shape: HandShape,
  x: number, y: number, z: number,
  px: number, py: number, pz: number,
  nx: number, ny: number, nz: number,
  hz = 5.2,
  zeta = 0.52,
): HandWish {
  const h = g.w.hand(side);
  h.wrist.set(side * x, y, z);
  h.point.set(side * px, py, pz).normalize();
  h.palm.set(side * nx, ny, nz).normalize();
  h.shape = shape;
  h.hz = hz;
  h.zeta = zeta;
  h.eager = 1;
  return h;
}

/** A hand laid with the middle of its palm at a place (fingers and palm at right angles). */
export function lay(g: { w: Wishes }, side: number, shape: HandShape, x: number, y: number, z: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number, hz = 6, zeta = 0.75): HandWish {
  const lp = Math.hypot(px, py, pz) || 1;
  const ln = Math.hypot(nx, ny, nz) || 1;
  const h = hand(g, side, shape, x - (0.1 * px) / lp - (0.05 * nx) / ln, y - (0.1 * py) / lp - (0.05 * ny) / ln, z - (0.1 * pz) / lp - (0.05 * nz) / ln, px, py, pz, nx, ny, nz, hz, zeta);
  return h;
}

/** 0 → 1 between two times, and a hill: up between a and b, down between c and d. */
const on = smoothstep;
const hill = (t: number, a: number, b: number, c: number, d: number): number => smoothstep(a, b, t) * (1 - smoothstep(c, d, t));
/** A swing that dies away, from t0. */
const ring = (t: number, t0: number, hz: number, decay: number): number => (t < t0 ? 0 : Math.exp(-(t - t0) * decay) * Math.sin((t - t0) * hz * 2 * Math.PI));
const wave = (t: number, hz: number, phase = 0): number => Math.sin(t * hz * 2 * Math.PI + phase);

// ---------------------------------------------------------------------------------------------
// Expressions that go with them

const WINK_L = part({ upL: 1, lowL: 0.7, browL: -0.2, browR: 0.8 });
const WINK_R = part({ upR: 1, lowR: 0.7, browR: -0.2, browL: 0.8 });
const GRIN = part({ smile: 1, open: 0.3, tailSmile: 1, tail: 0.9 });
const BEAM = part({ smile: 1, open: 0.7, width: 0.295, lowL: 0.4, lowR: 0.4, browL: 0.7, browR: 0.7, bow: 0.5, tail: 1, tailSmile: 1 });
const SHUT = part({ upL: 1, upR: 1, lowL: 0.45, lowR: 0.45, bow: 0.6 });
const TIGHT = part({ upL: 0.9, upR: 0.9, lowL: 0.75, lowR: 0.75, bow: -0.9, tilt: -0.4, browL: -0.6, browR: -0.6, browTilt: -0.5 });
const GRIT = part({ smile: -0.25, open: 0.3, width: 0.26, tongue: 0 });
const SKEPTIC = part({ smile: -0.15, open: 0.02, width: 0.2, skew: 0.9, browL: 0.85, browR: 0.7, browTilt: 0.35 });
const NOPE = part({ smile: -0.8, open: 0.05, width: 0.2, upL: 0.3, upR: 0.3, browL: -0.1, browR: -0.1, tailTilt: 0.6, tailSmile: 0 });
const AAH = part({ smile: 0, open: 0.85, round: 1, width: 0.17, tongue: 0.4 });
const OOH = part({ smile: 0, open: 0.34, round: 1, width: 0.12, tongue: 0, browL: 0.9, browR: 0.9 });
const WIDE = part({ upL: 0, upR: 0, lowL: 0, lowR: 0, pupil: 0.62, browL: 1, browR: 1 });
const HEARTS = part({ art: 1, tailArt: 1, smile: 1, open: 0.4, browL: 0.7, browR: 0.7, browTilt: 0.3, tail: 1 });
const PONDER = part({ smile: 0.02, open: 0, width: 0.16, skew: 0.8, upL: 0.18, upR: 0.3, browL: 0.8, browR: -0.2 });
const SMUG = part({ upL: 0.4, upR: 0.48, lowL: 0.2, lowR: 0.24, smile: 0.85, open: 0.1, skew: 0.8, browL: 0.7, browR: -0.2, tailLid: 0.4 });
const SOLEMN = part({ smile: 0.05, open: 0, width: 0.17, upL: 0.16, upR: 0.16, lowL: 0.1, lowR: 0.1, browL: 0.2, browR: 0.2 });
const BLUE = part({ smile: -0.8, open: 0.03, width: 0.17, tilt: 1, upL: 0.26, upR: 0.26, browTilt: 1, browL: 0.3, browR: 0.3, pupil: 1.15, tail: 0.3, tailTilt: 1, tailSmile: 0, ears: 0.8 });
const SMALL = part({ smile: 0.05, open: 0.12, round: 0.9, width: 0.1, tongue: 0 });
const BLAST = part({ smile: 0.2, open: 1, width: 0.29, round: 0.4, tongue: 1, tail: 1.4, ears: 1 });
const SHEEPISH = part({ smile: 0.5, open: 0.02, width: 0.18, skew: 0.8, browL: 0.7, browR: 0.7, browTilt: 0.6, upL: 0.16, upR: 0.16 });
const BITE = part({ smile: -0.1, open: 0.16, width: 0.16, tongue: 0, round: 0 });
/** A smile that has seen things. */
const WRY = part({ smile: 0.35, open: 0, width: 0.17, skew: 1, upL: 0.2, upR: 0.26, lowL: 0.12, lowR: 0.12, browL: 0.95, browR: 0.8, browTilt: 0.85, tilt: 0.55, pupil: 1.12, tail: 0.4, tailTilt: 0.8, ears: 0.4 });
const ASKING = part({ smile: 0.7, open: 0.14, browL: 0.8, browR: 0.8, browTilt: 0.5, pupil: 1.12, ears: -0.5 });

/** The ones the actor borrows for its fidgets. */
export const faces = { PONDER, SMUG, OOH, GRIN, GRIT, TIGHT, SKEPTIC, SHUT, AAH, WIDE } as const;

/** Look somewhere on top of where the eyes go anyway. */
function glance(g: Stage, x: number, y: number, k = 1): void {
  g.w.face[F.gazeX] += x * k;
  g.w.face[F.gazeY] += y * k;
}

// ---------------------------------------------------------------------------------------------

type Act = (g: Stage) => void;

const ACTS: Record<HeroGesture, Act> = {
  wave(g) {
    const { t, w, main: s } = g;
    // Up past the roof from a dip, then side to side from the elbow, the fingers a beat behind.
    const up = on(0.1, 0.34, t);
    const big = 1 - 0.35 * on(0.5, 1.6, t);
    const a = 0.62 * big * wave(t, 2.15) * up;
    const lag = 0.8 * big * wave(t, 2.15, -0.85) * up;
    const y = 0.72 + 0.56 * up;
    const fx = g.told ? g.look.x * s : 0;
    const fz = g.told ? g.look.z : 1;
    hand(g, s, 'open', 1.0 + 0.52 * Math.sin(a), y + 0.52 * Math.cos(a) * up, 0.3, 0.1 + Math.sin(lag), 1.1, 0.05, fx, 0, fz || 0.2, 6.2, 0.5);
    w.roll = -s * 0.05 * wave(t, 2.15, -0.5) * up - s * 0.05 * up;
    w.lift = 0.012 * Math.abs(wave(t, 2.15));
    w.squash = 0.07 * (1 - on(0.05, 0.2, t));
    put(w.face, BEAM, 0.7 * up);
  },

  thumbsUp(g) {
    const { t, w, main: s } = g;
    const go = t > 0.17;
    if (!go) hand(g, s, 'fist', 0.86, 0.78, -0.2, 0.1, -0.1, 1, -1, 0, 0, 7, 0.7);
    else hand(g, s, 'thumb', 0.88, 1.32 + 0.05 * ring(t, 0.55, 3, 5), 0.86, -0.05, 0.1, 1, -1, 0, 0, 7.5, 0.42);
    w.squash = go ? -0.06 * Math.exp(-(t - 0.17) * 6) : 0.1;
    w.lift = go ? 0.03 : -0.02;
    w.pitch = go ? -0.05 : 0.04;
    w.roll = go ? s * 0.05 : 0;
    put(w.face, GRIN, on(0.12, 0.25, t));
    put(w.face, s > 0 ? WINK_L : WINK_R, hill(t, 0.3, 0.38, 0.8, 0.95));
  },

  thumbsDown(g) {
    const { t, w, main: s } = g;
    // Out level, a moment's thought, over it goes.
    const over = on(0.42, 0.6, t);
    const down = 0.07 * Math.max(0, wave(t - 0.62, 1.9)) * over;
    const h = hand(g, s, 'thumb', 0.95, 1.36 - 0.12 * over - down, 0.84, -0.05, 0.05, 1, -Math.cos(Math.PI * over), 0.02 + Math.sin(Math.PI * over), 0, 7.5, 0.5);
    h.slack = 0.1;
    w.roll = -s * 0.05 * over;
    w.pitch = 0.05 * over;
    put(w.face, over > 0.5 ? NOPE : PONDER, on(0.05, 0.2, t));
    w.yaw = 0.05 * wave(t, 2.4) * over;
  },

  shrug(g) {
    const { t, w } = g;
    const up = hill(t, 0.1, 0.3, g.len - OUT - 0.15, g.len - OUT + 0.1);
    for (const s of [1, -1]) {
      const h = hand(g, s, 'tray', 1.08 + 0.1 * up, 0.92 + 0.36 * up, 0.42, 0.85, 0.12, 0.5, 0, 1, 0, 6, 0.42);
      h.root.set(s, -0.35, 0.1);
    }
    w.lift = 0.07 * up;
    w.squash = -0.05 * up;
    w.roll = 0.1 * up;
    glance(g, 0.75, 0.25, up);
    put(w.face, SKEPTIC, on(0.05, 0.2, t));
  },

  facepalm(g) {
    const { t, w, main: s } = g;
    // Draws the arm round in front, thinks better of it, and claps it over the headlights.
    const hit = 0.42;
    if (t < hit) {
      const k = on(0, 0.3, t);
      hand(g, s, 'open', 0.85 - 0.3 * k, 0.95 + 0.1 * k, 1.1 + 0.75 * k, -0.8, 0.45, 0.1, -0.1, 0, -1, 7, 0.7).slack = 0.2;
    } else {
      const drag = 0.17 * on(0.9, 1.7, t);
      const h = lay(g, s, 'flat', 0.12, 0.74 - drag, 1.31, -0.92, 0.3, 0.06, 0, 0, -1, 11, 0.8);
      h.root.set(s * 0.8, 0.12, 0.6);
      h.slack = 0.25;
      // The head goes with it, then shakes slowly.
      w.pitch = 0.2 * Math.exp(-(t - hit) * 3) + 0.1;
      w.yaw = 0.11 * wave(t - 0.8, 1.15) * on(0.8, 1.0, t);
      w.lift = -0.03;
    }
    put(w.face, NOPE, on(0.05, 0.3, t));
    put(w.face, SHUT, on(hit - 0.08, hit, t));
    w.face[F.bow] = -0.3;
  },

  clap(g) {
    const { t, w } = g;
    const beat = t * 3.6;
    const gap = Math.abs(Math.sin(beat * Math.PI));
    const x = 0.075 + 0.34 * gap ** 0.8;
    // Above the windscreen, where both sides of the car can see it.
    for (const s of [1, -1]) {
      const h = hand(g, s, 'open', x, 1.68 + 0.05 * Math.sin(beat * Math.PI * 2), 0.62, -0.12, 0.8, 0.5, -1, 0, 0, 13, 0.75);
      h.root.set(s * 0.8, 0.8, 0.25);
    }
    w.lift = 0.022 * (1 - gap);
    w.pitch = 0.03 * (1 - gap);
    w.roll = 0.045 * wave(t, 0.9);
    put(w.face, BEAM, on(0, 0.15, t));
  },

  jazz(g) {
    const { t, w } = g;
    const open = on(0.08, 0.26, t);
    for (const s of [1, -1]) {
      // The hands shimmer about the forearm, fingers as wide as they go.
      const tw = 0.5 * wave(t, 6.6, s) * open;
      const h = hand(g, s, open > 0.3 ? 'spread' : 'fist', 0.78 + 0.5 * open, 0.95 + 0.62 * open + 0.06 * wave(t, 1.6), 0.4 + 0.08 * wave(t, 1.6, 1.5 * s), 0.35 * open, 0.95, 0.12, Math.sin(tw), 0, Math.cos(tw), 7, 0.45);
      for (let k = 0; k < 3; k++) h.curl[k] = 0.24 * wave(t, 6.6, k * 1.5 + s);
    }
    w.squash = 0.12 * (1 - open) - 0.04 * open;
    w.roll = 0.075 * wave(t, 1.6) * open;
    w.lift = 0.02 * Math.abs(wave(t, 1.6)) + 0.02 * open;
    put(w.face, BEAM, on(0.05, 0.2, t));
  },

  point(g) {
    const { t, w, main: s } = g;
    // Winds back, then the finger goes out as far as the arm will.
    v.copy(g.look);
    if (!g.told) v.set(-0.12 * s, 0.12, 1).normalize();
    const go = t > 0.2;
    const jab = 0.12 * Math.max(0, wave(t - 0.55, 2.4)) * (t > 0.55 && t < 1.4 ? 1 : 0);
    const r = go ? 1.15 + jab : 0.25;
    const h = g.w.hand(s);
    h.eager = 1;
    h.wrist.set(s * 0.72 + v.x * r, 1.16 + v.y * r, 0.05 + v.z * r - (go ? 0 : 0.3));
    h.point.copy(v);
    h.palm.set(0, -1, 0);
    h.shape = go ? 'point' : 'fist';
    h.hz = 7;
    h.zeta = 0.42;
    w.pitch = go ? 0.05 : -0.05;
    w.yaw = 0.16 * Math.max(-1, Math.min(1, v.x)) * (go ? 1 : -0.4);
    put(w.face, OOH, 0.8 * hill(t, 0.05, 0.2, 0.9, 1.2));
    put(w.face, WIDE, 0.6 * hill(t, 0.05, 0.2, 0.9, 1.2));
  },

  bow(g) {
    const { t, w, main: s } = g;
    const end = Number.isFinite(g.len) ? g.len - 0.55 : Infinity;
    const down = hill(t, 0.28, 0.62, end, end + 0.35);
    // One arm wide with a flourish, across the front as it goes down; the other out behind.
    const f = on(0.12, 0.55, t);
    const h = hand(g, s, 'relaxed', 1.35 - 1.05 * f, 1.35 - 0.62 * f, 0.75 + 0.85 * f, -0.95 * f + 0.4, 0.25 - 0.2 * f, 0.6 - 0.5 * f, -0.1, 0.2 * (1 - f), -1, 5, 0.6);
    h.slack = 0.15;
    hand(g, -s, 'tray', 1.25, 1.02 + 0.5 * down, -0.42 - 0.2 * down, 0.75, 0.55, -0.35, 0, 0.75, 0.5, 4.4, 0.55);
    w.pitch = -0.08 * hill(t, 0.05, 0.25, 0.25, 0.45) + 0.36 * down;
    w.lift = -0.035 * down;
    put(w.face, SHUT, down);
    put(w.face, GRIN, 0.7);
    w.face[F.open] *= 0.4;
  },

  flex(g) {
    const { t, w } = g;
    const up = on(0.14, 0.4, t);
    const beat = Math.floor(t * 1.7);
    for (const s of [1, -1]) {
      // Left, right, then both.
      const mine = beat % 3 === 2 || (beat % 3 === 0) === s > 0;
      const pump = up * (mine ? 1 : 0.35);
      const h = hand(g, s, 'fist', 0.98 - 0.14 * pump, 1.05 + 0.68 * up, 0.1, -0.62 * up, 0.75, 0.05, -0.75, -0.6, 0, 6, 0.45);
      h.root.set(s, 0.02, 0.06);
      h.slack = 0.42;
      h.bulge = pump * (0.85 + 0.15 * wave(t, 7));
      w.roll -= s * 0.045 * (mine && beat % 3 !== 2 ? 1 : 0) * up;
    }
    w.squash = 0.1 * (1 - up) - 0.05 * up;
    w.shake = 0.0035 * up;
    glance(g, beat % 3 === 0 ? 0.8 : beat % 3 === 1 ? -0.8 : 0, 0.45, up);
    put(w.face, SMUG, up);
    put(w.face, GRIT, 0.35 * up);
  },

  think(g) {
    const { t, w, main: s } = g;
    const k = on(0.05, 0.35, t);
    const tap = Math.max(0, wave(t, 1.5)) * k;
    const h = hand(g, s, 'point', 0.3, 0.36, 1.62, -0.3, 0.85, -0.3, -0.25, 0.1, -1, 5, 0.7);
    h.root.set(s * 0.8, -0.1, 0.6);
    h.slack = 0.25;
    h.curl[0] = 0.5 * tap;
    w.roll = -s * 0.09 * k;
    w.pitch = -0.05 * k;
    glance(g, -s * 0.55, 0.8, k);
    put(w.face, PONDER, k);
  },

  heart(g) {
    const { t, w } = g;
    // Two hands curl in from the sides, meet over the windscreen, and push it at you.
    const meet = on(0.15, 0.42, t);
    const out = on(0.55, 0.75, t);
    const throb = 1 + 0.05 * wave(t, 2.6) * out;
    for (const s of [1, -1]) {
      const h = hand(g, s, 'heart', 0.62 - 0.36 * meet * throb, 1.36 + 0.3 * meet, 0.5 + 0.28 * out, -0.42, 0.9, 0.06, -0.9, -0.42, 0, 6.5, 0.6);
      h.root.set(s * 0.95, 0.5, 0.15);
      h.slack = 0.1;
    }
    w.roll = 0.05 * wave(t, 1.3) * out;
    w.lift = 0.02 * meet;
    put(w.face, HEARTS, on(0.35, 0.5, t));
    put(w.face, GRIN, meet);
  },

  dance(g) {
    const { t, w } = g;
    const beats = t * 2;
    const b = beats % 1;
    const n = Math.floor(beats);
    const bar = Math.floor(beats / 8) % 4;
    const side = n % 2 === 0 ? 1 : -1;
    const hit = Math.exp(-b * 5);
    const down = 0.5 + 0.5 * Math.cos(b * 2 * Math.PI);
    if (bar === 0) {
      // Raise the roof.
      for (const s of [1, -1]) hand(g, s, 'tray', 0.62, 1.68 + 0.2 * (1 - down), 0.12, 0.3, 0.1, -0.9, 0, 1, 0, 9, 0.5).root.set(s * 0.8, 0.6, 0);
    } else if (bar === 1) {
      // Point at the sky, point at the road.
      const s = side;
      hand(g, s, 'point', 1.12, 1.82, 0.35, 0.5, 0.85, 0.1, 0, 0, 1, 8, 0.45);
      hand(g, -s, 'fist', 0.9, 0.98, 0.3, -0.3, 0.2, 0.9, -1, 0, 0, 8, 0.45);
    } else if (bar === 2) {
      // Round and round each other, like winding wool.
      const a = beats * Math.PI * 1.5;
      for (const s of [1, -1]) {
        const h = hand(g, s, 'fist', 0.16, 1.7 + 0.17 * Math.sin(a + (s > 0 ? 0 : Math.PI)), 0.55 + 0.17 * Math.cos(a + (s > 0 ? 0 : Math.PI)), -1, 0.15, 0.1, 0, -1, 0, 10, 0.6);
        h.root.set(s * 0.95, 0.55, 0.1);
      }
    } else {
      // The twist.
      for (const s of [1, -1]) hand(g, s, 'fist', 0.98, 1.05, 0.2 + 0.42 * s * side * (1 - 0.4 * b), -0.2, 0.2, 1, -1, 0, 0, 6, 0.5);
      w.yaw = 0.2 * side;
    }
    w.lift = 0.055 * (1 - down) - 0.02 * hit;
    w.squash = 0.1 * hit;
    w.roll = 0.1 * side;
    w.hop = 0.07 * Math.max(0, Math.sin(b * Math.PI * 1.4)) * (n % 4 === 3 ? 1.6 : 0.6);
    w.pitch = 0.035 * wave(t, 1);
    put(w.face, BEAM, 0.9);
    if (n % 16 > 13) put(w.face, SHUT, 1);
  },

  coverEyes(g) {
    const { t, w, main } = g;
    const k = on(0.02, 0.18, t);
    // Then one finger moves aside, to see how bad it is.
    const end = Number.isFinite(g.len) ? g.len : 2.4;
    const peek = hill(t, end * 0.48, end * 0.56, end * 0.78, end * 0.84);
    for (const s of [1, -1]) {
      const p = s === main ? peek : 0;
      const h = lay(g, s, p > 0.5 ? 'spread' : 'flat', 0.47 + 0.05 * p, 0.7 - 0.2 * p, 1.32, -0.86, 0.42, 0.04, 0, 0, -1, 9, 0.85);
      h.root.set(s * 0.9, 0.1, 0.5);
      h.slack = 0.22;
      const f = w.face;
      const up = s > 0 ? F.upL : F.upR;
      f[up] += (1 - p - f[up]) * k;
    }
    w.lift = -0.05 * k;
    w.squash = 0.07 * k;
    w.pitch = 0.05 * k;
    w.shake = 0.004 * k * (1 - 0.7 * peek);
    put(w.face, GRIT, k);
    w.face[F.ears] = 1;
    w.face[F.pupil] = 0.62;
  },

  pop(g) {
    const { t, w } = g;
    // Something is in there. It wants out.
    const l = 0.3;
    const r = 0.62;
    if (t < r) {
      w.shake = 0.012 * (0.4 + 0.6 * on(0, l, t));
      w.lift = -0.025;
      put(w.face, WIDE, 1);
      put(w.face, SMALL, 1);
    }
    for (const s of [1, -1]) {
      const at = s > 0 ? l : r;
      const u = t - at;
      if (u < 0) hand(g, s, 'fist', 0.62, 1.0, 0.04, 1, 0.1, 0, 0, -1, 0, 9, 0.8).out = 0;
      else if (u < 0.55) {
        // Straight out, every finger as wide as it goes, and it quivers.
        hand(g, s, 'spread', 1.95, 1.2 + 0.05 * wave(t, 11), 0.12, 1, 0.12, 0.06, 0, 0, 1, 8, 0.32);
      } else {
        // Then it hangs there in front of everybody, having a wiggle.
        const h = hand(g, s, 'open', 1.12, 1.42, 0.62, 0.2, 0.95, 0.12, 0, 0, u < 1.1 ? 1 : -1, 5, 0.5);
        for (let k = 0; k < 3; k++) h.curl[k] = 0.4 * Math.max(0, wave(u, 2.2, -k * 0.9));
      }
      w.roll += s * 0.24 * Math.exp(-Math.max(0, u) * 5) * (u >= 0 ? 1 : 0);
    }
    if (t > l) {
      put(w.face, WIDE, 1 - on(1.4, 2.2, t));
      put(w.face, AAH, 0.9 * (1 - on(1.2, 1.8, t)));
      glance(g, t < r ? 0.95 : t < 1.25 ? -0.95 : 0, 0.2, 1);
    }
  },

  inspect(g) {
    const { t, w } = g;
    // Holds them up in front of the headlights. Fronts. Backs. They do what it thinks.
    const k = on(0.05, 0.5, t);
    const turn = Math.PI * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, (t - 1.15) / 0.45)))) + Math.PI * on(2.3, 2.7, t);
    for (const s of [1, -1]) {
      const h = hand(g, s, 'open', 0.36 + 0.03 * wave(t, 0.7, s), 0.6 + 0.16 * k + 0.03 * wave(t, 0.9, 1 + s), 1.98, -0.12, 1, -0.05, 0.12 * Math.cos(turn) + 0.6 * Math.sin(turn), 0, -Math.cos(turn), 4.2, 0.62);
      h.root.set(s * 0.9, 0.05, 0.55);
      h.slack = 0.1;
      // Fingers one after the other, as if counting them.
      const c = (t - 0.6) * 1.9;
      for (let i = 0; i < 3; i++) h.curl[i] = 0.75 * Math.max(0, wave(c / 1.9, 1.0, -i * 1.1 - (s > 0 ? 0 : 0.6))) * on(0.55, 0.8, t);
    }
    glance(g, t % 1.5 < 0.75 ? 0.36 : -0.36, 0.06, k);
    w.face[F.cross] = 0.2;
    w.pitch = 0.05 * k;
    w.roll = 0.05 * wave(t, 0.45) * k;
    put(w.face, WIDE, 0.75 * k * (1 - on(2.2, 3, t)));
    put(w.face, OOH, k * (1 - on(2.2, 2.9, t)));
    put(w.face, GRIN, on(2.4, 3, t));
  },

  hug(g) {
    const { t, w } = g;
    const wide = hill(t, 0.05, 0.3, 0.42, 0.7);
    const round = on(0.45, 0.8, t);
    const squeeze = round * (0.5 + 0.5 * wave(t, 0.9));
    for (const s of [1, -1]) {
      const h = hand(g, s, round > 0.4 ? 'relaxed' : 'spread', 0.75 + 0.85 * wide - (0.52 + 0.05 * squeeze) * round, 0.95 + 0.1 * wide - 0.12 * round, 0.8 + 0.55 * wide + (1.25 - 0.1 * squeeze) * round, 0.35 - 1.3 * round, 0.15, 0.8 - 0.75 * round, -0.7 * (1 - round), 0, 0.6 - 1.6 * round, 4.4, 0.62);
      h.root.set(s * 0.95, 0, 0.45);
      h.slack = 0.2;
    }
    w.pitch = -0.08 * wide + 0.09 * round;
    w.lift = 0.03 * wide;
    w.squash = -0.05 * wide + 0.06 * squeeze;
    w.roll = 0.045 * wave(t, 0.8) * round;
    put(w.face, GRIN, 1);
    put(w.face, SHUT, round);
  },

  pullOff(g) {
    const { t, w } = g;
    const len = Number.isFinite(g.len) ? g.len : GESTURE_SECONDS.pullOff;
    const n = t / len;
    // The left one first, the right hand helping. The last one has nobody to help it but the mouth.
    const alone = g.leftGone || g.rightGone;
    const s = g.leftGone ? -1 : 1;
    const tug = n < 0.24 ? 0 : Math.max(0, Math.sin(((n - 0.24) / 0.38) * Math.PI * 3)) ** 0.7;
    const step = Math.min(3, Math.floor(((n - 0.24) / 0.38) * 3) + 1);
    const off = n > 0.63;
    const strain = n < 0.24 || off ? 0 : tug * step * 0.34;
    const u = t - 0.63 * len;
    const held = n > 0.2;
    w.pull = alone && !held ? 0 : s;
    w.strain = strain;
    w.loose = off;
    w.bite = alone && held;
    const pulled = g.w.hand(s);
    if (alone) {
      // A last look at it, back and front; then it is in the mouth, and the rest hangs out in front.
      if (!held) {
        hand(g, s, 'open', 0.42, 0.72 + 0.1 * on(0, 0.08, n), 1.95, -0.1, 1, -0.05, 0, 0, n < 0.1 ? -1 : 1, 4.6, 0.6).slack = 0.1;
        glance(g, s * 0.35, 0.05, 1);
      } else {
        const drop = off ? 0.1 * Math.exp(-u * 3) : 0;
        pulled.wrist.set(s * (0.2 + 0.05 * wave(t, 2.7)), 0.12 + 0.1 * strain - drop, 1.72);
        pulled.point.set(0.15 * wave(t, 2.1), -1, 0.25);
        pulled.palm.set(0, -0.1, -1);
        pulled.shape = off ? 'relaxed' : 'spread';
        pulled.hz = 5;
        pulled.zeta = 0.4;
        for (let k = 0; k < 3; k++) pulled.curl[k] = 0.3 * Math.max(0, wave(t, 1.6, -k * 0.7));
      }
    } else if (!off) {
      // It does not know yet.
      hand(g, s, n < 0.2 ? 'open' : 'spread', 1.02 + 0.5 * strain, 1.12 + 0.32 * on(0, 0.08, n) + 0.05 * wave(t, 3.1), 0.62 - 0.4 * on(0.2, 0.3, n), 0.15, 1, 0.1, 0, 0, -1, 4.4, 0.45);
      // The other comes over the roof and takes hold at the shoulder.
      const reach = on(0.12, 0.22, n);
      const h = hand(g, -s, reach > 0.8 ? 'grip' : 'claw', 0.9 - 1.72 * reach - strain * 0.95, 1.2 + 0.7 * hill(n, 0.1, 0.16, 0.17, 0.22) - 0.02 * reach, 0.08, 0.2 - 0.9 * reach, -0.95 * reach, 0.15, 0.95 * reach - 0.2, -0.3, 0, 8, 0.62);
      h.root.set(-s * 0.35, 0.95, 0);
      h.slack = 0.35;
      glance(g, s * 0.9, 0.35, 1 - on(0.2, 0.25, n));
    } else {
      // Holds it up. It hangs there. A finger moves.
      const settle = on(0.18, 0.6, u);
      const h = hand(g, -s, 'grip', -0.7 + 1.5 * settle, 2.0 - 0.28 * settle, 0.35 + 0.35 * settle, 0.1, 0.55, 0.8, -0.2, -0.8, 0.5, 4.6, 0.5);
      h.slack = 0.05;
      pulled.wrist.copy(h.wrist).add(v.set(0.12 * ring(u, 0.1, 1.1, 1.1) + 0.03, -0.78, 0.1 + 0.1 * ring(u, 0.25, 0.9, 1.2)));
      pulled.point.set(0.1 * wave(u, 1.1), -1, 0.12);
      pulled.palm.set(0, 0, -1);
      pulled.shape = 'relaxed';
      pulled.hz = 4;
      pulled.zeta = 0.4;
      for (let k = 0; k < 3; k++) pulled.curl[k] = 0.35 * Math.max(0, wave(u - 0.8, 1.6, -k * 0.7)) * hill(u, 0.8, 0.9, 1.5, 1.7);
      glance(g, -s * 0.75, 0.45, settle);
    }
    if (!off) {
      // It leans away from its own arm.
      w.roll = s * (0.06 + 0.2 * strain) * on(0.2, 0.26, n);
      if (alone) {
        w.pitch = -0.22 * strain;
        w.yaw = -s * 0.3 * strain;
      }
      w.lift = 0.02 * strain;
      w.shake = 0.008 * tug * on(0.24, 0.3, n);
      put(w.face, BLUE, 0.7 * on(0, 0.08, n));
      put(w.face, TIGHT, tug * on(0.24, 0.27, n));
      put(w.face, GRIT, on(0.22, 0.26, n));
    } else {
      w.roll = -s * 0.32 * Math.exp(-u * 4.5) * Math.cos(u * 14);
      w.hop = 0.1 * Math.max(0, Math.sin(Math.min(1, u / 0.25) * Math.PI));
      put(w.face, WIDE, 1 - on(0.25, 0.5, u));
      if (!alone) put(w.face, AAH, 1 - on(0.2, 0.4, u));
      put(w.face, BLUE, on(0.35, 0.7, u));
    }
    if (w.bite) put(w.face, BITE, 1);
  },

  peace(g) {
    const { t, w, main: s } = g;
    const go = on(0.12, 0.26, t);
    hand(g, s, go > 0.3 ? 'peace' : 'fist', 0.95, 0.95 + 0.42 * go, 0.75 + 0.2 * go, 0.12 - 0.25 * go, 1, 0.08, 0, 0.05, 1, 7, 0.45);
    w.roll = s * 0.1 * go;
    w.squash = 0.07 * (1 - go);
    put(w.face, GRIN, go);
    put(w.face, s > 0 ? WINK_R : WINK_L, hill(t, 0.24, 0.34, 1.0, 1.15));
  },

  sneeze(g) {
    const { t, w, main: s } = g;
    // Ah. Ah. AAH …
    const blow = 1.32;
    const step = t < 0.45 ? on(0, 0.2, t) * 0.35 : t < 0.9 ? 0.35 + 0.3 * on(0.45, 0.62, t) : 0.65 + 0.35 * on(0.9, 1.1, t);
    if (t < blow) {
      w.pitch = -0.27 * step;
      w.squash = -0.09 * step;
      w.lift = 0.05 * step;
      const h = hand(g, s, 'point', 0.16, 0.5 + 0.1 * step, 1.62, -0.95, 0.1, 0.05, 0, -0.5, -0.6, 5.5, 0.7);
      h.root.set(s * 0.85, 0, 0.55);
      h.slack = 0.22;
      put(w.face, AAH, step);
      w.face[F.upL] = 0.2 + 0.55 * step;
      w.face[F.upR] = 0.3 + 0.5 * step;
      w.face[F.browL] = w.face[F.browR] = step;
      w.face[F.browTilt] = 0.8 * step;
      glance(g, 0, 0.5 * step);
      w.shake = t > 1.12 ? 0.006 : 0;
    } else {
      const u = t - blow;
      const jolt = Math.exp(-u * 5.5);
      w.pitch = 0.5 * jolt;
      w.squash = 0.3 * jolt;
      w.hop = 0.16 * Math.max(0, Math.sin(Math.min(1, u / 0.3) * Math.PI));
      if (u < 0.32) {
        for (const k of [1, -1]) hand(g, k, 'spread', 1.45, 1.2, -0.75, 0.7, 0.2, -0.7, 0, 0, -1, 9, 0.5);
        put(w.face, TIGHT, 1);
        put(w.face, BLAST, 1);
      } else {
        // … and dabs its grille, hoping nobody saw.
        const h = lay(g, s, 'relaxed', 0.06 + 0.07 * wave(u, 2.4), 0.5, 1.4, -0.95, 0.15, 0, 0, 0, -1, 6, 0.7);
        h.root.set(s * 0.85, 0, 0.55);
        h.slack = 0.22;
        glance(g, 0.7 * wave(u, 0.7), 0.1);
        put(w.face, SHEEPISH, 1);
      }
    }
  },

  stretch(g) {
    const { t, w } = g;
    const end = Number.isFinite(g.len) ? g.len - 0.7 : 2.1;
    const up = hill(t, 0.15, 0.95, end, end + 0.18);
    for (const s of [1, -1]) {
      const h = hand(g, s, up > 0.6 ? 'open' : 'fist', 1.12 - 0.86 * up, 1.0 + 1.35 * up, 0.12 - 0.15 * up, 0.35 * (1 - up) - 0.25 * up, 0.95, 0, 0, up > 0.6 ? 0.2 : 0, up > 0.6 ? 1 : -1, 3.4, 0.6);
      h.root.set(s * 0.9, 0.5, 0);
    }
    const strain = up * on(0.9, 1.3, t);
    w.lift = 0.08 * up;
    w.squash = -0.14 * up;
    w.pitch = -0.1 * up;
    w.roll = 0.1 * wave(t, 0.42) * up;
    w.shake = 0.004 * strain;
    put(w.face, AAH, up);
    put(w.face, SHUT, up);
    w.face[F.open] = Math.max(w.face[F.open], 0.95 * up);
  },

  salute(g) {
    const { t, w, main: s } = g;
    const end = Number.isFinite(g.len) ? g.len - 0.32 : Infinity;
    if (t < 0.12) hand(g, s, 'flat', 1.0, 0.72, 0.35, 0.2, -0.9, 0.3, -1, 0, 0, 8, 0.7);
    else if (t < end) {
      const h = lay(g, s, 'flat', 0.72, 0.98 + 0.012 * ring(t, 0.24, 9, 7), 1.17, -0.9, 0.18, 0.22, 0.05, -0.62, 0.6, 11, 0.62);
      h.root.set(s, 0.3, 0.1);
      h.slack = 0.3;
    } else hand(g, s, 'flat', 0.98, 1.3, 1.5, 0.3, 0.6, 0.8, 0, -0.6, 0.6, 9, 0.6);
    w.squash = -0.08;
    w.lift = 0.025;
    w.pitch = -0.045;
    put(w.face, SOLEMN, on(0, 0.12, t));
    if (t > end) put(w.face, GRIN, 1);
  },

  shush(g) {
    const { t, w, main: s } = g;
    const k = on(0.05, 0.25, t);
    const h = hand(g, s, 'point', 0.07, 0.2, 1.52, -0.12, 1, -0.06, -0.1, 0, -1, 6.5, 0.7);
    h.root.set(s * 0.85, -0.2, 0.55);
    h.slack = 0.25;
    w.pitch = 0.09 * k;
    w.lift = -0.035 * k;
    w.squash = 0.04 * k;
    // Anyone there? Or there?
    glance(g, t < 0.6 ? 0.8 : t < 1.05 ? -0.8 : 0, 0.05, k);
    put(w.face, SMALL, k);
    w.face[F.browL] = 0.7;
    w.face[F.browR] = 0.7;
    w.face[F.ears] = -0.8;
  },

  offer(g) {
    const { t, w, main: s } = g;
    const k = on(0.1, 0.42, t);
    v.copy(g.look);
    if (!g.told) v.set(0, 0, 1);
    const r = 0.45 + 1.5 * k;
    const h = g.w.hand(s);
    h.eager = 1;
    h.wrist.set(s * 0.6 + v.x * r, 0.86 + 0.12 * k + 0.02 * wave(t, 1.2) + v.y * r * 0.6, 0.25 + v.z * r);
    h.point.set(v.x, 0.05, v.z).normalize();
    h.palm.set(0, 1, 0);
    h.shape = 'tray';
    h.hz = 4.4;
    h.zeta = 0.5;
    h.root.set(s * 0.9, 0, 0.5);
    hand(g, -s, 'relaxed', 0.82, 0.86, -0.55, -0.5, -0.5, -0.5, 0, 0, -1, 4, 0.6);
    w.pitch = 0.07 * k;
    w.roll = s * 0.04 * k;
    put(w.face, ASKING, k);
  },

  knock(g) {
    const { t, w, main: s } = g;
    // Three raps, and it listens.
    const u = t % 1.9;
    const rap = u > 0.28 && u < 0.98 ? Math.max(0, Math.sin(((u - 0.28) / 0.7) * Math.PI * 3)) : 0;
    const h = hand(g, s, 'fist', 0.42, 1.0 + 0.04 * rap, 1.52 + 0.2 * rap - 0.05, -0.1, 0.55 - 0.45 * rap, 0.8, -0.85, -0.3, 0, 12, 0.7);
    h.root.set(s * 0.9, 0.25, 0.45);
    w.pitch = 0.025 * rap;
    const listen = on(1.05, 1.25, u) * (1 - on(1.75, 1.9, u));
    w.roll = -s * 0.1 * listen;
    glance(g, s * 0.5, 0.35, listen);
    put(w.face, PONDER, 0.6);
    w.face[F.ears] = -listen;
  },
};

/**
 * The same with no arms. The body and the eyes do it alone, a beat slower, because each time it has
 * forgotten. (The springs in the sockets try: `eager`, arms.ts.)
 */
const BARE: Partial<Record<HeroGesture, Act>> = {
  shrug(g) {
    const { t, w } = g;
    const n = t / (Number.isFinite(g.len) ? g.len : 2);
    // To one side: nothing. To the other: nothing there either. Well.
    const one = hill(n, 0.03, 0.12, 0.2, 0.27);
    const two = hill(n, 0.24, 0.32, 0.4, 0.47);
    const up = hill(n, 0.47, 0.57, 0.74, 0.84);
    const after = on(0.76, 0.88, n);
    for (const s of [1, -1]) {
      const mine = s > 0 ? one : two;
      const h = hand(g, s, 'tray', 1.1 + 0.35 * up + 0.12 * mine, 0.72 + 0.72 * up + 0.2 * mine, 0.2, 1, 0.2, 0.2, 0, 1, 0);
      h.eager = Math.max(up, 0.75 * mine);
    }
    w.roll = -0.1 * one + 0.1 * two + 0.055 * up;
    w.yaw = 0.07 * one - 0.07 * two;
    w.lift = 0.02 * (one + two) + 0.11 * up - 0.045 * after;
    w.squash = -0.13 * up + 0.09 * hill(n, 0.8, 0.86, 0.9, 1);
    w.pitch = -0.04 * up + 0.05 * after;
    // Down at each socket, then straight at whoever is asking.
    glance(g, 1.0 * one - 1.0 * two, -0.35 * (one + two) + 0.2 * up, 1);
    put(w.face, WIDE, 0.6 * Math.max(one, two));
    put(w.face, WRY, on(0.44, 0.54, n));
    w.face[F.tail] = 0.35;
  },

  inspect(g) {
    const { t, w } = g;
    const n = t / (Number.isFinite(g.len) ? g.len : 3.2);
    // Holds them up in front of the headlights, as it always does. Counts them.
    const k = on(0.02, 0.12, n);
    const left = hill(n, 0.06, 0.12, 0.28, 0.33) + hill(n, 0.54, 0.57, 0.62, 0.66);
    const right = hill(n, 0.28, 0.33, 0.48, 0.53);
    const sad = on(0.62, 0.78, n);
    for (const s of [1, -1]) {
      const h = hand(g, s, 'open', 0.5, 0.75, 1.9, 0, 1, 0, 0, 0, -1);
      h.eager = k * (1 - sad);
    }
    glance(g, 0.62 * left - 0.62 * right, -0.3 * k - 0.42 * sad, 1);
    w.face[F.cross] = 0.25 * k * (1 - sad);
    w.pitch = 0.07 * k + 0.05 * sad;
    w.roll = -0.035 * left + 0.035 * right;
    w.lift = 0.02 * k - 0.07 * sad;
    w.squash = 0.06 * sad;
    put(w.face, WIDE, 0.8 * k * (1 - sad));
    put(w.face, SMALL, 0.8 * k * (1 - sad));
    // Perhaps it needs to clean its headlights.
    put(w.face, SHUT, hill(n, 0.485, 0.505, 0.525, 0.545));
    put(w.face, BLUE, sad);
  },

  offer(g) {
    const { t, w, main: s } = g;
    const n = t / (Number.isFinite(g.len) ? g.len : 2.4);
    // Puts its shoulder forward and holds out … ah.
    const k = hill(n, 0.04, 0.2, 0.62, 0.84);
    const sees = on(0.38, 0.44, n);
    const back = on(0.62, 0.8, n);
    v.copy(g.look);
    if (!g.told) v.set(0, 0, 1);
    const h = hand(g, s, 'tray', 0.6 + 1.2 * s * v.x, 0.9, 0.3 + 1.6 * Math.max(0.3, v.z), 0, 0, 1, 0, 1, 0);
    h.eager = k * (1 - 0.5 * back);
    w.yaw = -s * 0.2 * k;
    w.pitch = 0.1 * k + 0.05 * back;
    w.roll = -s * 0.06 * k + s * 0.05 * hill(n, 0.62, 0.7, 0.9, 1);
    w.lift = 0.02 * k - 0.05 * back;
    // Down along the arm that is not there; back up, a little sideways.
    const look = sees * (1 - on(0.72, 0.8, n));
    glance(g, s * 0.75 * look, -0.55 * look - 0.1 * back, 1);
    put(w.face, ASKING, k * (1 - sees));
    put(w.face, WIDE, 0.7 * look);
    put(w.face, SMALL, look);
    put(w.face, WRY, on(0.68, 0.78, n));
    w.face[F.tail] = 0.6 - 0.35 * sees;
  },
};

/**
 * Play a gesture at `time` seconds into it. False when it is over (or on its way out): the hands go
 * home by themselves.
 */
export function playGesture(id: HeroGesture, time: number, length: number, g: Stage): boolean {
  if (!Number.isFinite(time) || time < 0) time = 0;
  const natural = LEAST[id] ?? 0.7;
  const speed = length > 0 && length < natural ? natural / length : 1;
  g.t = time * speed;
  g.len = length > 0 ? length * speed : Infinity;
  // An arm that came off does not go home: whoever asked for it says what happens to it next.
  if (id !== 'pullOff' && g.t > g.len - OUT) return false;
  ((g.leftGone && g.rightGone && BARE[id]) || ACTS[id])?.(g);
  return true;
}

export const HERO_GESTURES = Object.keys(ACTS) as HeroGesture[];
