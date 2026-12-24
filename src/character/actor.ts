/**
 * The actor: decides, every frame, what the car would like to do with its hands, its body and its
 * face (wish.ts), from strongest to weakest:
 *
 * - what the story asks: a gesture (gestures.ts), a mood, somewhere to look, something to carry;
 * - what just happened to it (a five, a crash, a trick landed): a short flash of expression;
 * - what it is doing: jogging along with its fists when it drives, streaming at speed, wings at the
 *   top of a jump, arms up on the way down like on a roller coaster, holding on when it is towed;
 * - and nothing at all, which it cannot stand for long: it drums on its roof, checks its nails,
 *   polishes its bonnet, waves at whoever is holding the phone, and in the end falls asleep.
 *
 * Springs further on (carPose, arms, face) give all of it weight, so poses here may switch at once.
 */
import { Quaternion, Vector3 } from 'three';
import type { GameEvent, Hand } from '../contracts/game';
import type { CarryId, FaceMood, HeroActing, HeroGesture } from '../contracts/story';
import { mulberry32 } from '../core/rng';
import { CAR } from './carModel';
import type { CarPose } from './carPose';
import { MOODS } from './face';
import { type FrameState, smoothstep } from './frame';
import { type Stage, faces, hand, lay, playGesture, put } from './gestures';
import { F, Wishes, mixFace } from './wish';

const qInv = new Quaternion();
const v = new Vector3();
/** Between the headlights: where it looks from (car frame). */
const FACE = new Vector3(0, 0.62, 1.05);
/** How long it has eyes for nothing but a new arm (s). */
const DISCOVERY = 1.6;

const TAU = Math.PI * 2;
const wave = (t: number, hz: number, phase = 0): number => Math.sin(t * hz * TAU + phase);
const pulse = (t: number, hz: number, phase = 0): number => Math.max(0, Math.sin(t * hz * TAU + phase));

/** Something it does when nobody asks anything of it. `t` seconds in; `g.main` the hand it uses. */
interface Fidget {
  len: number;
  /** Only for a pair of sock puppets (true) or only for hands that are not (false). */
  socks?: boolean;
  play(g: Stage): void;
}

const FIDGETS: readonly Fidget[] = [
  {
    // Drums its fingers on its own roof.
    len: 3.6,
    play(g) {
      const h = lay(g, g.main, 'flat', 0.33, 1.392, 0.02, -1, 0.06, 0.12, 0, -1, 0, 4.5, 0.75);
      h.root.set(g.main * 0.8, 0.6, 0);
      const go = smoothstep(0.4, 0.6, g.t);
      for (let k = 0; k < 3; k++) h.curl[k] = go * (0.55 * pulse(g.t, 2.6, -k * 0.95) - 0.2);
      g.w.face[F.gazeX] += 0.6 * wave(g.t, 0.3);
      put(g.w.face, faces.PONDER, 0.7);
    },
  },
  {
    // Looks at its nails, blows on them, buffs them on the door.
    len: 4.2,
    play(g) {
      const { t, main: s } = g;
      if (t < 2.7) {
        const h = hand(g, s, 'claw', 0.34, 0.72, 1.86, -0.25, 1, 0.1, 0.05, 0.12, -1, 4, 0.65);
        h.root.set(s * 0.9, 0, 0.6);
        h.slack = 0.1;
        for (let k = 0; k < 3; k++) h.curl[k] = 0.25 * wave(t, 0.7, k * 0.8);
        g.w.face[F.gazeX] += s * 0.25;
        put(g.w.face, faces.SMUG, 1);
        if (t > 1.5) put(g.w.face, faces.OOH, 1);
      } else {
        const h = lay(g, s, 'fist', 0.74, 0.72, 0.34 + 0.1 * wave(t, 3.2), -0.1, 0.1, 1, -1, 0, 0, 7, 0.7);
        h.slack = 0.2;
        put(g.w.face, faces.SMUG, 1);
      }
      g.w.roll = s * 0.05;
    },
  },
  {
    // Polishes its own bonnet.
    len: 3.8,
    play(g) {
      const { t, main: s } = g;
      const a = t * TAU * 1.5;
      const h = lay(g, s, 'flat', 0.14 + 0.13 * Math.cos(a), 0.835, 0.78 + 0.1 * Math.sin(a), -0.75, 0.02, 0.65, 0, -1, -0.05, 6, 0.8);
      h.root.set(s * 0.9, 0.35, 0.5);
      h.slack = 0.2;
      g.w.pitch = 0.05;
      g.w.roll = 0.025 * Math.cos(a);
      g.w.face[F.gazeY] -= 0.4;
      put(g.w.face, faces.GRIN, 0.6);
      if (t > 2.9) put(g.w.face, faces.SMUG, 1);
    },
  },
  {
    // It knows somebody is behind it.
    len: 2.8,
    play(g) {
      const { t, w, main: s } = g;
      const up = smoothstep(0.15, 0.45, t);
      const a = 0.55 * wave(t, 2.1) * up;
      hand(g, s, 'open', 0.98 + 0.5 * Math.sin(a), 0.8 + 0.95 * up, -0.35, 0.1 + Math.sin(a - 0.4), 1.1, 0, 0, 0.1, -1, 6, 0.5);
      w.yaw = -s * 0.1 * up;
      w.pitch = -0.05 * up;
      w.roll = -s * 0.05 * wave(t, 2.1, -0.5);
      w.face[F.gazeX] -= s * 0.9;
      put(w.face, faces.GRIN, 1);
      w.face[F.tail] = 1.1;
      w.face[F.tailSmile] = 1;
      w.face[F.tailLid] = t > 1.1 && t < 1.45 ? 0.75 : 0;
    },
  },
  {
    // Adjusts a mirror. Adjusts it back.
    len: 2.9,
    play(g) {
      const { t, w, main: s } = g;
      const twist = 0.4 * Math.sign(wave(t, 0.8)) * smoothstep(0.4, 0.6, t);
      const h = lay(g, s, 'pinch', 0.84, 0.97, 0.42 + 0.03 * twist, -0.55, 0.25, 0.7, -0.75, -0.2, -0.5, 6, 0.7);
      h.root.set(s, -0.1, 0.5);
      h.slack = 0.35;
      w.face[F.ears] = twist;
      w.face[F.gazeX] += s * 0.95;
      w.face[F.gazeY] += 0.15;
      w.roll = s * 0.03;
      put(w.face, faces.PONDER, 0.8);
    },
  },
  {
    // Rubs a bit of dust off a headlight, with the headlight shut.
    len: 2.6,
    play(g) {
      const { t, w, main: s } = g;
      const h = lay(g, s, 'relaxed', 0.46 + 0.05 * wave(t, 3), 0.7 + 0.04 * wave(t, 1.5), 1.36, -0.8, 0.5, 0, 0, 0, -1, 7, 0.75);
      h.root.set(s * 0.9, 0.1, 0.5);
      h.slack = 0.2;
      w.face[s > 0 ? F.upL : F.upR] = 1;
      w.face[s > 0 ? F.lowL : F.lowR] = 0.5;
      w.roll = s * 0.05;
      put(w.face, faces.GRIT, 0.5);
    },
  },
  {
    // Scratches its roof: what was it here for?
    len: 2.8,
    play(g) {
      const { t, w, main: s } = g;
      const h = lay(g, s, 'claw', 0.2 + 0.05 * wave(t, 4.2), 1.41, -0.2, -0.9, -0.1, 0.1, 0, -1, 0, 8, 0.7);
      h.root.set(s * 0.8, 0.7, 0);
      for (let k = 0; k < 3; k++) h.curl[k] = 0.25 * wave(t, 4.2, k * 0.3);
      w.roll = -s * 0.07;
      w.face[F.gazeX] -= s * 0.6;
      w.face[F.gazeY] += 0.5;
      put(w.face, faces.PONDER, 1);
    },
  },
  {
    // Whistles, rocking on its springs, as if it had not been told to wait.
    len: 4,
    play(g) {
      const { t, w } = g;
      w.roll = 0.05 * wave(t, 0.8);
      w.lift = 0.015 * Math.abs(wave(t, 1.6));
      w.face[F.gazeX] += 0.8 * wave(t, 0.25);
      w.face[F.gazeY] += 0.4;
      put(w.face, faces.OOH, 0.9);
      w.face[F.width] = 0.1 + 0.02 * wave(t, 3.1);
      w.face[F.browL] = 0.7 * pulse(t, 0.8);
      w.face[F.browR] = 0.7 * pulse(t, 0.8, 1);
    },
  },
  {
    // Knuckles: pushes its hands out in front of it, palms away.
    len: 2.4,
    play(g) {
      const { t, w } = g;
      const out = smoothstep(0.7, 1.0, t) * (1 - smoothstep(1.7, 1.95, t));
      for (const s of [1, -1]) {
        const h = hand(g, s, out > 0.5 ? 'flat' : 'fist', 0.12, 0.92, 1.35 + 0.5 * out, -0.85 + 0.2 * out, 0.35, 0.1, 0, 0.1, out > 0.5 ? 1 : -1, 5, 0.6);
        h.root.set(s * 0.95, 0.1, 0.5);
      }
      w.pitch = 0.06 * out;
      put(w.face, faces.TIGHT, out);
    },
  },
  {
    // Barry and Linda do not get on.
    len: 6.2,
    socks: true,
    play(g) {
      const { t, w } = g;
      for (const s of [1, -1]) {
        // Nose to nose over the windscreen, taking turns; at the end they look the other way.
        const mine = Math.floor(t / 1.25) % 2 === (s > 0 ? 0 : 1);
        const sulk = t > 5;
        const yap = mine && !sulk ? pulse(t, 4.6) : 0;
        const h = hand(g, s, yap > 0.35 ? 'open' : 'fist', 0.36 - 0.05 * yap + (sulk ? 0.12 : 0), 1.62 + 0.06 * yap, 0.62, sulk ? 1 : -1, 0.12 + 0.2 * yap, sulk ? 0.4 : 0.05, 0, -1, 0, 7, 0.55);
        h.root.set(s * 0.9, 0.7, 0.2);
      }
      w.face[F.gazeX] += Math.floor(t / 1.25) % 2 === 0 ? 0.6 : -0.6;
      w.face[F.gazeY] += 0.8;
      put(w.face, faces.SKEPTIC, 1);
    },
  },
];

/** A short look on its face. */
interface Flash {
  mood: FaceMood;
  t: number;
  len: number;
  k: number;
}

export class Actor {
  readonly wishes = new Wishes();
  /** Where the eyes look (body frame, from the middle of the face), and how firmly (0 … 1). */
  readonly look = new Vector3(0, 0, 10);
  hold = 0;
  /** Gloves with faces, and what it wears that changes how it carries itself. */
  puppets = false;
  /** 0 … 1: how much it is asleep. */
  sleep = 0;
  /** For looking at one fidget (the sandbox): which, and how many seconds in. */
  fixed: { index: number; t: number } | null = null;
  private time = 0;
  private jog = 0;
  private idle = 0;
  private bored = 0;
  private fidget = -1;
  private fidgetT = 0;
  private fidgetHand = -1;
  private last = -1;
  private gesture: HeroGesture | null = null;
  private gestureTime = 0;
  private main = -1;
  private readonly flash: Flash = { mood: 'neutral', t: 1, len: 0, k: 0 };
  private tada = 0;
  private startled = 0;
  private readonly startleAt = new Vector3();
  /** The hand that has just burst out of its window, and where it has got to (the view keeps that up to date). */
  news: Hand | null = null;
  readonly newsAt = new Vector3();
  private newsLeft = 0;
  private readonly rand: () => number;
  private readonly stage: Stage;

  constructor(seed = 0xca7) {
    this.rand = mulberry32(seed ^ 0x51d);
    this.stage = { t: 0, len: Infinity, w: this.wishes, main: -1, look: new Vector3(0, 0, 1), told: false, leftGone: false, rightGone: false };
  }

  reset(): void {
    this.idle = 0;
    this.fidget = -1;
    this.sleep = 0;
    this.flash.t = this.flash.len = 0;
    this.tada = 0;
    this.news = null;
  }

  /**
   * An arm has come out. It is as new to the car as to everybody else: until the story wants
   * something of it that hand is all it looks at, and it does not drum with fingers it has only just
   * found out about.
   */
  discover(hand: Hand): void {
    this.news = hand;
    this.newsLeft = DISCOVERY;
    this.fidget = -1;
    this.bored = -DISCOVERY;
  }

  /** Make a face for a moment: `k` how much of it. */
  react(mood: FaceMood, seconds: number, k = 1): void {
    const f = this.flash;
    // A stronger look is not cut short by a weaker one.
    if (f.t < f.len && f.k > k + 0.1 && f.len - f.t > 0.2) return;
    f.mood = mood;
    f.t = 0;
    f.len = seconds;
    f.k = k;
  }

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'highFive':
        this.react('joy', 0.7 + 0.3 * Math.min(1, e.chain / 8), 1);
        break;
      case 'slap':
        if (e.hit !== 'air') this.react(e.hit === 'person' ? 'happy' : 'surprised', 0.4, 0.8);
        break;
      case 'propHit':
        this.react('surprised', 0.45, e.slapped ? 0.5 : 0.8);
        this.lookBack(e.position);
        break;
      case 'vehicleHit':
        this.react(e.how === 'grab' || e.how === 'land' ? 'happy' : e.how === 'crash' ? 'surprised' : 'worried', 0.8, 0.9);
        this.lookBack(e.position);
        break;
      case 'nearMiss':
        this.react('surprised', 0.4, 0.9);
        break;
      case 'trickStart':
        this.react('joy', 0.8, 0.7);
        break;
      case 'trickEnd':
        this.react('joy', 0.9, 1);
        this.tada = 0.75;
        break;
      case 'trickBail':
        this.flash.len = 0;
        this.tada = 0;
        break;
      case 'lineReleased':
        if (e.perfect) this.react('joy', 0.8, 0.9);
        break;
      case 'lineFizzled':
        this.react('worried', 0.45, 0.7);
        break;
      case 'slingshotLaunched':
        this.react('surprised', 0.9, 1);
        break;
      case 'boost':
        this.react('joy', 0.8, 1);
        break;
      case 'chainBanked':
        this.react('joy', 1, 0.9);
        break;
      case 'chainLost':
        this.react('sad', 1.1, 0.8);
        break;
      case 'fame':
        this.react('joy', 2, 1);
        break;
      case 'pickup':
        this.react('happy', 0.7, 0.9);
        break;
      case 'throw':
        this.react('focus', 0.35, 0.8);
        break;
      case 'caught':
        this.react(e.good ? 'joy' : 'worried', 0.8, 0.8);
        break;
      case 'collect':
        this.react('happy', 0.5, 0.7);
        break;
      case 'missionEnd':
        this.react(e.success ? 'joy' : 'sad', 1.6, 1);
        break;
      case 'waterEnter':
        this.react('surprised', 0.8, 1);
        break;
      case 'cue':
        if (e.cue === 'honk' || e.cue === 'setCrash') this.react('surprised', 0.6, 0.9);
        break;
      default:
        break;
    }
  }

  /** `acting` is the story's; null leaves it to itself. The pose is last frame's. */
  update(f: FrameState, pose: CarPose, acting: HeroActing | null, dt: number): void {
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.time += dt;
    if (this.time > 7200) this.time -= 7200;
    const w = this.wishes;
    const g = this.stage;
    w.clear();
    w.face.set(MOODS.neutral);
    qInv.copy(pose.carQ).invert();
    g.leftGone = acting?.leftGone === true;
    g.rightGone = acting?.rightGone === true;
    g.told = false;
    g.look.set(0, 0, 1);

    this.watch(f, pose, acting, dt);
    this.playFace(f, pose);
    this.stance(f, pose, dt);

    const gesture = acting?.gesture ?? null;
    const carrying = acting?.carry.item ?? null;
    const asked = acting !== null && (acting.left.weight > 0.02 || acting.right.weight > 0.02);
    const still = f.inContact && f.speed < 1.2 && f.throttle < 0.08 && f.mode !== 'stumbling' && f.mode !== 'rolling' && !pose.riding && !f.left.active && !f.right.active;
    this.idle = still ? this.idle + dt : 0;
    if (this.fixed) this.show(this.fixed.index, this.fixed.t);
    else if (still && !gesture && !asked && !carrying && acting?.disguise !== true) this.rest(acting, dt);
    else {
      this.fidget = -1;
      this.bored = Math.min(this.bored, 1.5);
      this.sleep = 0;
    }

    if (acting && acting.mood !== 'neutral' && MOODS[acting.mood]) mixFace(w.face, MOODS[acting.mood], 0.94);
    if (gesture) this.perform(gesture, acting!, f);
    else {
      this.gesture = null;
      this.main = -1;
    }
    if (carrying && acting) this.carry(acting.carry, f, pose);
    if (acting?.disguise === true) this.sneak(f);
    const fl = this.flash;
    if (fl.t < fl.len) {
      fl.t += dt;
      // A look comes at once and goes slowly; a gesture's own face has the last word.
      const k = fl.k * smoothstep(0, 0.06, fl.t) * (1 - smoothstep(fl.len * 0.6, fl.len, fl.t));
      mixFace(w.face, MOODS[fl.mood], gesture ? k * 0.35 : k);
    }
    if (pose.dizzy > 0) mixFace(w.face, MOODS.dizzy, smoothstep(0, 0.35, pose.dizzy));
  }

  // --- Eyes ----------------------------------------------------------------------------------------

  private lookBack(p: { x: number; y: number; z: number }): void {
    this.startled = 0.7;
    this.startleAt.set(p.x, p.y, p.z);
  }

  /** What it looks at, in the body's frame. */
  private watch(f: FrameState, pose: CarPose, acting: HeroActing | null, dt: number): void {
    const l = this.look;
    this.startled = Math.max(0, this.startled - dt);
    this.newsLeft -= dt;
    if (this.newsLeft <= 0) this.news = null;
    if (acting?.looking && Number.isFinite(acting.lookAt.x + acting.lookAt.y + acting.lookAt.z)) {
      this.toFace(acting.lookAt, pose, l);
      this.hold = 1;
      this.stage.told = true;
      // From the shoulders, which is where a pointing arm starts.
      this.stage.look.copy(l).add(FACE).sub(v.set(0, CAR.shoulder.y, 0)).normalize();
      return;
    }
    const flying = f.left.active && f.left.phase === 'flying' ? f.left : f.right.active && f.right.phase === 'flying' ? f.right : null;
    if (flying) {
      this.toFace(flying.anchor, pose, l);
      this.hold = 1;
    } else if (this.startled > 0) {
      this.toFace(this.startleAt, pose, l);
      this.hold = 1;
    } else if (this.news && !acting?.gesture) {
      this.toFace(this.newsAt, pose, l);
      this.hold = 1;
    } else if (f.left.active || f.right.active) {
      // Where it is going, with a look up the arm.
      v.copy(f.velDir).applyQuaternion(qInv);
      l.set(v.x * 6 + (f.left.active ? 1.2 : 0) - (f.right.active ? 1.2 : 0), v.y * 5 + 1.5, Math.max(1, v.z * 6));
      this.hold = 0.7;
    } else if (!f.inContact) {
      v.copy(f.velDir).applyQuaternion(qInv);
      l.set(v.x * 6, v.y * 6, Math.max(1.5, v.z * 6));
      this.hold = 0.6;
    } else if (f.speed > 1.5) {
      l.set(f.steer * 5 + f.drift * -3, 0.2, 7);
      this.hold = 0.5 + 0.4 * Math.abs(f.steer);
    } else {
      l.set(0, 0, 10);
      this.hold = 0;
    }
  }

  private toFace(p: { x: number; y: number; z: number }, pose: CarPose, out: Vector3): void {
    out.set(p.x - pose.carPos.x, p.y - pose.carPos.y, p.z - pose.carPos.z).applyQuaternion(qInv).sub(FACE);
    if (!Number.isFinite(out.x + out.y + out.z)) out.set(0, 0, 10);
  }

  // --- The face that goes with driving -------------------------------------------------------------

  private playFace(f: FrameState, pose: CarPose): void {
    const face = this.wishes.face;
    const fast = smoothstep(16, 38, f.speed);
    if (f.inContact) {
      mixFace(face, MOODS.happy, 0.35 + 0.65 * fast);
      if (pose.towed) mixFace(face, MOODS.joy, 0.95);
      else if (pose.riding) mixFace(face, MOODS.happy, 1);
      if (f.mode === 'waterRun') mixFace(face, MOODS.worried, 0.85);
      if (f.mode === 'wallrun') mixFace(face, MOODS.focus, 0.5);
      if (Math.abs(f.drift) > 0.12) mixFace(face, f.driftLevel >= 2 ? MOODS.smug : MOODS.focus, 0.85);
      if (f.boost > 0) mixFace(face, MOODS.joy, 1);
      if (f.mode === 'perched') mixFace(face, MOODS.smug, 0.6);
    } else if (f.left.active || f.right.active) {
      mixFace(face, MOODS.joy, 0.45 + 0.55 * fast);
    } else {
      const fall = smoothstep(9, 26, -f.verticalSpeed);
      mixFace(face, MOODS.happy, 0.9);
      if (f.mode === 'diving') {
        mixFace(face, MOODS.focus, 0.8);
        face[F.smile] = 0.9;
      } else mixFace(face, MOODS.surprised, 0.85 * fall);
    }
    // The wind gets into its mouth.
    face[F.open] = Math.min(1, face[F.open] + 0.16 * smoothstep(24, 55, f.speed));
  }

  // --- How it holds its arms -----------------------------------------------------------------------

  private stance(f: FrameState, pose: CarPose, dt: number): void {
    const w = this.wishes;
    const g = this.stage;
    const t = this.time;
    const s0 = f.speed;
    const vs = f.verticalSpeed;
    this.tada = Math.max(0, this.tada - dt);
    this.jog = (this.jog + dt * (1.25 + 0.07 * Math.min(s0, 24))) % 1024;
    const p = this.jog * TAU;
    for (let k = 0; k < 2; k++) {
      const s = k === 0 ? 1 : -1;
      const own = s > 0 ? f.left : f.right;
      const other = s > 0 ? f.right : f.left;
      if (f.trick) this.trickArm(s, f);
      else if (f.mode === 'rolling') hand(g, s, 'fist', 0.66, 0.92, 0.62, -0.5, 0.5, 0.6, 0, -0.3, -1, 7, 0.7);
      else if (f.mode === 'stumbling' || pose.dizzy > 1.3) {
        // Whirling, to stay up.
        const a = t * 13 * s;
        hand(g, s, 'spread', 1.18 + 0.16 * Math.sin(a), 1.32 + 0.34 * Math.cos(a), 0.05 + 0.4 * Math.sin(a), 0.7, 0.7 * Math.cos(a), 0.5 * Math.sin(a), 0, -1, 0, 7, 0.45);
      } else if (this.tada > 0 && !own.active) hand(g, s, 'spread', 1.08, 1.72, 0.18, 0.45, 1, 0.1, 0, 0, 1, 7, 0.45);
      else if (f.mode === 'perched') this.hips(s);
      else if (f.mode === 'waterRun') {
        // It knows cars sink. Faster.
        const a = p * 2.1 + (s > 0 ? 0 : Math.PI);
        hand(g, s, 'flat', 0.96, 1.42 + 0.22 * Math.sin(a), 0.32 + 0.34 * Math.cos(a), 0.05, 0.8, 0.6, -0.6, 0, 0.5, 8, 0.5);
        w.lift = 0.02;
      } else if (f.climbing) this.climbArm(s, f);
      else if (f.inContact) this.groundArm(s, f, pose, p);
      else if (f.mode === 'diving') hand(g, s, 'flat', 0.8, 0.88 + 0.02 * wave(t, 9, s), -0.95, 0.02, -0.06, -1, -1, 0, 0, 6, 0.6);
      else if (other.active) {
        // Hanging by the other one: this one is out for balance, and up on the way up.
        const up = smoothstep(2, 14, vs);
        const h = hand(g, s, 'spread', 1.3 - 0.3 * up, 1.18 + 0.5 * up + 0.05 * wave(t, 2.3), -0.18 - 0.25 * smoothstep(10, 34, s0), 1 - 0.5 * up, 0.35 + 0.6 * up, -0.35, 0, -0.5, 0.8, 4, 0.5);
        h.curl[1] = 0.08 * wave(t, 5);
      } else this.airArm(s, f, vs);
      // Loose arms trail behind whatever the car does.
      const h = w.hand(s);
      const lag = f.inContact ? 0.007 : 0.004;
      h.wrist.x -= clamp(pose.accel.x * lag, -0.24, 0.24);
      h.wrist.y -= clamp(pose.accel.y * lag * 0.8, -0.2, 0.2);
      h.wrist.z -= clamp(pose.accel.z * lag, -0.26, 0.26);
      // (An empty socket jogs along too, but its heart is not in it.)
      h.eager = f.inContact ? 0.35 * smoothstep(1, 6, s0) : 0.6;
    }
    if (pose.riding) {
      w.roll += 0.05 * wave(t, 0.6);
      w.lift -= 0.015;
    }
  }

  private groundArm(s: number, f: FrameState, pose: CarPose, p: number): void {
    const g = this.stage;
    const w = this.wishes;
    const t = this.time;
    const v0 = f.speed;
    if (pose.towed) {
      // The hand that is not holding on is having the time of its life.
      const a = t * TAU * 1.5;
      hand(g, s, 'open', 1.0 + 0.16 * Math.cos(a), 1.72 + 0.1 * Math.sin(a), -0.05 + 0.16 * Math.sin(a), 0.2 * Math.cos(a), 1, 0.2 * Math.sin(a), 0, 0, 1, 6, 0.5);
      return;
    }
    if (pose.riding) {
      // Surfing.
      hand(g, s, 'flat', 1.22, 1.08 + s * 0.1 * wave(t, 0.6), 0.16 * s, 1, 0.1, 0.12 * s, 0, -1, 0, 3.6, 0.5);
      return;
    }
    const d = f.drift;
    if (Math.abs(d) > 0.12) {
      // Drifting: the arm outside the bend is flung out, the inside one trails its fingers over the road.
      const inside = d > 0 === s > 0;
      const k = Math.min(1, Math.abs(d) * 1.3);
      if (inside) {
        const h = hand(g, s, 'relaxed', 1.12, 0.36 + 0.02 * wave(t, 13), -0.12, 0.28, -0.3, -0.92, -0.1, -1, 0, 5.5, 0.6);
        h.root.set(s, -0.45, 0);
      } else hand(g, s, 'spread', 1.12 + 0.12 * k, 1.42 + 0.22 * k + 0.05 * wave(t, 3), -0.28, 0.75, 0.75, -0.25, 0, 0, 1, 5, 0.45);
      return;
    }
    if (f.boost > 0) {
      hand(g, s, 'flat', 0.92, 1.0 + 0.05 * wave(t, 12, s), -0.98, 0.12, 0.04, -1, -0.2, -1, 0, 7, 0.5);
      return;
    }
    if (pose.accel.z < -9 && v0 > 5 && f.throttle < 0.1) {
      // Whoa.
      hand(g, s, 'flat', 0.8, 1.02, 1.0, 0.05, 0.9, 0.3, 0, -0.1, 1, 6, 0.5);
      return;
    }
    if (v0 < 1.2) {
      if (this.idle > 2) this.hips(s);
      else hand(g, s, 'relaxed', 0.98, 0.74, 0.1, 0.06, -1, 0.14, -0.9, 0, -0.2, 3.6, 0.45);
      w.lift += 0.006 * wave(t, 0.45);
      w.squash += 0.012 * wave(t, 0.45);
      return;
    }
    // Jogging along with its fists; at speed the wind takes the arms.
    const a = p + (s > 0 ? 0 : Math.PI);
    const sw = Math.sin(a);
    const stream = smoothstep(14, 22, v0);
    const amp = 0.22 + 0.16 * smoothstep(1, 9, v0);
    const h = hand(
      g, s, stream > 0.6 ? 'relaxed' : 'fist',
      lerp(0.96, 1.08, stream), lerp(0.98 + 0.16 * Math.max(0, sw), 1.02 + 0.06 * wave(t, 7.5, s) - s * f.steer * 0.24, stream), lerp(0.2 + amp * sw, -0.56 + 0.05 * wave(t, 6, s), stream),
      lerp(-0.12, 0.3, stream), lerp(0.35 + 0.5 * Math.max(0, sw), 0.08, stream), lerp(0.85, -1, stream),
      lerp(-1, 0, stream), lerp(0, -1, stream), 0,
      lerp(6.5, 5, stream), 0.55,
    );
    h.slack = 0.12 * (1 - stream);
    if (s > 0) {
      // The body jogs along.
      w.lift += 0.014 * Math.abs(sw) * (1 - stream);
      w.roll += 0.022 * sw * (1 - stream);
      w.yaw += 0.03 * sw * (1 - stream);
    }
  }

  /** Up a wall, hand over hand: each glove slaps on far ahead, stays where it is while the car drives past it, and lets go. */
  private climbArm(s: number, f: FrameState): void {
    // The simulation's two steps to a cycle: the left hand's lands at 0, the right one's half way.
    const u = (f.gaitPhase + (s > 0 ? 0 : 0.5)) % 1;
    const far = 1.95;
    const near = far - Math.min(2.6, 1.2 + 0.1 * f.speed);
    if (u < 0.5) {
      const h = hand(this.stage, s, 'flat', 0.94, 0.1, lerp(far, near, u * 2), 0, 0.1, 1, 0, -1, 0, 11, 0.7);
      h.slack = 0.05;
      return;
    }
    const k = (u - 0.5) * 2;
    hand(this.stage, s, 'spread', 0.94 + 0.2 * Math.sin(Math.PI * k), 0.1 + 0.85 * Math.sin(Math.PI * k), lerp(near, far, k * k * (3 - 2 * k)), 0, 0.5, 1, 0, -1, 0.5 * k, 10, 0.6);
  }

  private airArm(s: number, f: FrameState, vs: number): void {
    const g = this.stage;
    const t = this.time;
    if (vs > 7 && f.speed > 20) {
      // Up, up and away: one fist first.
      if (s < 0) hand(g, s, 'fist', 0.5, 1.72, 0.82, -0.05, 0.75, 0.75, 0, -0.7, 0.7, 6, 0.55);
      else hand(g, s, 'fist', 0.84, 0.86, -0.72, 0.05, -0.2, -1, -1, 0, 0, 5, 0.55);
      return;
    }
    if (vs > 3) {
      hand(g, s, 'open', 1.14, 0.8 + 0.04 * wave(t, 3, s), -0.3, 0.5, -0.65, -0.5, 0, -0.6, -0.6, 4.2, 0.5);
      return;
    }
    if (vs > -7) {
      // The top of it: wings.
      hand(g, s, 'open', 1.34, 1.24 + 0.1 * wave(t, 1.5), -0.02, 1, 0.1 + 0.25 * wave(t, 1.5, -0.9), 0, 0, -1, 0, 4, 0.5);
      return;
    }
    const drop = smoothstep(20, 32, -vs);
    if (drop > 0.5) {
      // A long way down. Flap.
      const a = t * TAU * 4.6;
      hand(g, s, 'flat', 1.22 - 0.1 * Math.cos(a), 1.35 + 0.44 * Math.sin(a), 0, 0.9, 0.7 * Math.sin(a - 0.8), 0, 0, -1, 0, 9, 0.6);
      return;
    }
    // Arms up, like on a roller coaster.
    hand(g, s, 'spread', 0.86 + 0.05 * wave(t, 6, s), 1.84 + 0.03 * wave(t, 7.3, s), -0.1, 0.16 + 0.12 * wave(t, 6, s), 1, -0.1, 0, 0, 1, 5, 0.5);
  }

  /** Hands on hips, elbows out: king of this roof. */
  private hips(s: number): void {
    const h = lay(this.stage, s, 'relaxed', 0.69, 0.63, 0.16, -0.05, -0.32, 0.95, -1, 0, 0, 4, 0.6);
    h.root.set(s, 0, -0.3);
    h.slack = 0.42;
  }

  private trickArm(s: number, f: FrameState): void {
    const g = this.stage;
    const t = this.time;
    switch (f.trick) {
      case 'frontflip':
      case 'backflip':
        // Tucked for the turn: hands round its knees, had it any.
        lay(g, s, 'relaxed', 0.5, 0.34, 1.42, -0.9, -0.1, 0, 0, 0.1, -1, 8, 0.7).root.set(s, -0.2, 0.4);
        return;
      case 'rollLeft':
      case 'rollRight': {
        const up = f.trick === 'rollLeft' ? s < 0 : s > 0;
        hand(g, s, 'open', up ? 0.7 : 1.05, up ? 1.95 : 0.4, 0, up ? 0.2 : 0.3, up ? 1 : -1, 0, 0, 0, 1, 7, 0.55);
        return;
      }
      case 'spinLeft':
      case 'spinRight':
        // Wide as they go: the hands are what draws the spin.
        hand(g, s, 'spread', 1.55, 1.3 + 0.04 * wave(t, 5, s), -0.1, 1, 0.15, -0.1, 0, -1, 0, 7, 0.5);
        return;
      default: {
        const tw = 0.55 * wave(t, 6.6, s);
        const h = hand(g, s, 'spread', 1.24, 1.56 + 0.06 * wave(t, 1.6), 0.35, 0.4, 0.95, 0.1, Math.sin(tw), 0, Math.cos(tw), 8, 0.45);
        for (let k = 0; k < 3; k++) h.curl[k] = 0.24 * wave(t, 6.6, k * 1.5 + s);
        this.wishes.roll = 0.06 * wave(t, 1.6);
      }
    }
  }

  // --- Left alone ----------------------------------------------------------------------------------

  private rest(acting: HeroActing | null, dt: number): void {
    const w = this.wishes;
    const g = this.stage;
    // The story has it standing somewhere with a face on: it waits, but does not play about.
    const allowed = acting === null || (acting.mood !== 'sad' && acting.mood !== 'worried' && acting.mood !== 'dizzy' && !acting.looking && acting.arms > 0.98);
    if (!allowed || (g.leftGone && g.rightGone)) {
      this.fidget = -1;
      this.sleep = 0;
      return;
    }
    if (this.news) {
      // Do these belong to it? One finger after the other: they do.
      const t = DISCOVERY - this.newsLeft;
      const h = this.news === 'left' ? w.left : w.right;
      const go = smoothstep(0.45, 0.6, t) * (1 - smoothstep(1.35, 1.6, t));
      for (let k = 0; k < 3; k++) h.curl[k] += go * 0.85 * pulse(t, 2.1, -k * 0.95);
      this.sleep = 0;
      return;
    }
    if (this.idle > 34) {
      // Nobody came. It nods off, and wakes itself up now and then.
      const n = this.idle % 11;
      this.sleep = smoothstep(34, 37, this.idle) * (n > 10.2 ? 0 : 1);
      this.fidget = -1;
      mixFace(w.face, MOODS.sleepy, this.sleep);
      if (this.sleep > 0.5) {
        const breath = Math.sin(this.time * 1.5);
        put(w.face, faces.SHUT, 1);
        w.face[F.open] = 0.16 + 0.16 * breath;
        w.face[F.round] = 0.7;
        w.face[F.width] = 0.14;
        w.face[F.tailLid] = 1;
        w.pitch = 0.07 + 0.025 * breath;
        w.roll = 0.05 * Math.sin(this.time * 0.37);
        w.squash = 0.03 * breath;
        w.lift = -0.02;
        for (const s of [1, -1]) hand(g, s, 'relaxed', 0.9, 0.5, 0.02, 0, -1, 0.05, -1, 0, 0, 3, 0.5);
      } else if (n > 10.2) mixFace(w.face, MOODS.surprised, 0.8);
      return;
    }
    this.sleep = 0;
    if (this.fidget < 0) {
      this.bored += dt;
      if (this.idle < 3.2 || this.bored < 1.7) return;
      this.choose();
    }
    const id = this.fidget;
    if (id < 0) return;
    this.fidgetT += dt;
    if (this.idle > 24 && this.idle < 27) {
      playGesture('stretch', this.idle - 24, 3, g);
      return;
    }
    if (!this.show(id, this.fidgetT)) {
      this.fidget = -1;
      this.bored = -1.4 * this.rand();
    }
  }

  private show(id: number, t: number): boolean {
    const f = FIDGETS[id];
    if (!f || t > f.len - 0.2) return false;
    const g = this.stage;
    g.t = t;
    g.len = f.len;
    g.main = this.fidgetHand;
    f.play(g);
    return true;
  }

  private choose(): void {
    let tries = 0;
    do {
      this.fidget = Math.min(FIDGETS.length - 1, Math.floor(this.rand() * FIDGETS.length));
      // Barry and Linda, if it is them, take every chance.
      if (this.puppets && this.rand() < 0.5) this.fidget = FIDGETS.length - 1;
    } while (tries++ < 12 && (this.fidget === this.last || (FIDGETS[this.fidget].socks ?? this.puppets) !== this.puppets && FIDGETS[this.fidget].socks !== undefined));
    if (FIDGETS[this.fidget].socks === true && !this.puppets) this.fidget = 0;
    this.last = this.fidget;
    this.fidgetT = 0;
    this.fidgetHand = this.stage.leftGone ? -1 : this.stage.rightGone ? 1 : this.rand() < 0.62 ? -1 : 1;
  }

  static get fidgets(): number {
    return FIDGETS.length;
  }

  // --- The story's gestures ------------------------------------------------------------------------

  private perform(id: HeroGesture, acting: HeroActing, f: FrameState): void {
    const g = this.stage;
    if (id !== this.gesture || acting.gestureTime < this.gestureTime - 0.05) {
      // The hand that is free does it: the right one by preference.
      const c = acting.carry;
      const busy = (s: number): boolean =>
        (s > 0 ? acting.leftGone : acting.rightGone) || (s > 0 ? f.left.active : f.right.active) || (s > 0 ? acting.left.weight : acting.right.weight) > 0.02 || (c.item !== null && !c.roof && (c.hand === 'left') === s > 0);
      this.main = busy(-1) && !busy(1) ? 1 : -1;
      this.gesture = id;
    }
    this.gestureTime = acting.gestureTime;
    g.main = this.main;
    playGesture(id, acting.gestureTime, acting.gestureLength, g);
  }

  // --- Carrying ------------------------------------------------------------------------------------

  private carry(c: HeroActing['carry'], f: FrameState, pose: CarPose): void {
    const g = this.stage;
    const w = this.wishes;
    if (c.roof) {
      // A hand goes up to steady a tower that leans too far.
      const lean = Math.hypot(c.leanX, c.leanZ);
      if (c.item === 'pizza' && lean > 0.16 && c.count > 2 && !f.left.active && !f.right.active) {
        const s = c.leanX > 0 ? -1 : 1;
        lay(g, s, 'flat', 0.3, 1.5 + 0.04 * c.count, -0.22, -0.2, 1, 0, -1, 0, 0, 7, 0.6).root.set(s * 0.8, 0.7, 0);
        w.face[F.gazeY] += 0.8;
        mixFace(w.face, MOODS.worried, 0.6);
      }
      return;
    }
    const s = c.hand === 'left' ? 1 : -1;
    if (s > 0 ? g.leftGone : g.rightGone) return;
    const t = this.time;
    const bob = 0.02 * wave(t, 1.3);
    HOLD[c.item as CarryId]?.(g, s, bob, t);
    if (c.item === 'arm') {
      // Its own: the one that is not doing the holding. It hangs by the shoulder, and has not
      // entirely understood.
      const h = w.hand(s);
      const o = w.hand(-s);
      w.pull = -s;
      w.loose = true;
      o.wrist.copy(h.wrist).add(v.set(0.03 + 0.07 * wave(t, 0.7), -0.78, 0.1 + 0.06 * wave(t, 0.55, 1)));
      o.wrist.x -= clamp(pose.accel.x * 0.012, -0.3, 0.3);
      o.wrist.z -= clamp(pose.accel.z * 0.012, -0.35, 0.35);
      o.point.set(0.12 * wave(t, 0.7, 0.6), -1, 0.12);
      o.palm.set(0, 0, -1);
      o.shape = 'relaxed';
      o.hz = 3.4;
      o.zeta = 0.35;
      o.root.set(0, 0, 0);
      const twitch = smoothstep(0.86, 0.9, (t * 0.31) % 1);
      for (let k = 0; k < 3; k++) o.curl[k] = 0.4 * twitch * pulse(t, 2.4, -k * 0.7);
    }
  }

  // --- Under the box -------------------------------------------------------------------------------

  private sneak(f: FrameState): void {
    const g = this.stage;
    const w = this.wishes;
    // Fingers out through the box's hand holes; on the move it goes on tiptoe.
    for (const s of [1, -1]) {
      const h = hand(g, s, 'relaxed', 0.79, 0.86 + 0.012 * wave(this.time, 0.8, s), 0.1, 1, -0.05, 0.05, 0, -1, 0, 7, 0.8);
      h.curl[0] = h.curl[1] = h.curl[2] = -0.12;
    }
    const step = smoothstep(0.8, 3, f.speed) * (1 - smoothstep(16, 26, f.speed));
    w.hop = 0.055 * step * Math.abs(Math.sin(this.jog * TAU));
    w.roll = 0.035 * step * Math.sin(this.jog * TAU);
    w.face[F.gazeX] += 0.85 * wave(this.time, 0.45);
  }
}

/** How each thing is held: a wrist, a way to face, a grip. */
const HOLD: Record<CarryId, (g: Stage, s: number, bob: number, t: number) => void> = {
  // Like a waiter: high, on a flat hand.
  pizza: (g, s, bob) => void hand(g, s, 'tray', 0.96, 1.4 + bob, 0.16, 0.25, 0.02, 1, 0, 1, 0, 5, 0.55),
  cat: (g, s, bob) => {
    const h = hand(g, s, 'tray', 0.92, 1.06 + bob, 0.74, -0.45, 0.05, 0.9, 0, 1, 0, 4, 0.7);
    h.root.set(s, -0.15, 0.5);
    g.w.face[F.gazeX] += s * 0.7;
    g.w.face[F.gazeY] += 0.2;
  },
  hat: (g, s, bob) => void hand(g, s, 'pinch', 1.04, 1.3 + bob, 0.34, 0.1, 0.55, 0.8, -0.2, -0.8, 0.5, 4.5, 0.5),
  // At arm's length, away from the paint.
  clamp: (g, s, bob) => void hand(g, s, 'grip', 1.3, 1.02 + bob, 0.12, 0.85, 0.05, 0.4, 0, -1, 0, 4.5, 0.5),
  person: (g, s, bob) => void hand(g, s, 'grip', 1.12, 1.62 + bob, 0.1, 0.2, 1, 0.1, -0.9, 0, 0.2, 4, 0.55),
  icecream: (g, s, bob) => void hand(g, s, 'hold', 0.9, 1.1 + bob, 0.86, -0.2, 0.12, 1, -1, 0, 0, 4.5, 0.6),
  balloon: (g, s, bob) => void hand(g, s, 'hold', 0.98, 1.24 + 2 * bob, 0.24, -0.1, 0.35, 1, -1, 0, 0, 3.5, 0.5),
  flag: (g, s, bob, t) => void hand(g, s, 'hold', 0.98 + 0.12 * wave(t, 1.1), 1.32 + bob, 0.12, -0.1, 0.15, 1, -1, 0, 0, 4.5, 0.55),
  box: (g, s, bob) => {
    for (const k of [1, -1]) {
      const h = lay(g, k, 'flat', 0.27, 0.92 + bob, 1.72, -0.12, -0.15, 1, -1, 0.25, 0, 5, 0.75);
      h.root.set(k * 0.95, -0.1, 0.5);
      h.slack = 0.1;
    }
    void s;
  },
  sign: (g, s, bob, t) => void hand(g, s, 'hold', 1.0, 1.24 + bob + 0.05 * pulse(t, 1.8), 0.22, -0.1, 0.05, 1, -1, 0, 0, 5, 0.55),
  // Two needles, very small steps.
  knitting: (g, _s, bob, t) => {
    for (const k of [1, -1]) {
      const h = hand(g, k, 'hold', 0.27 + 0.02 * wave(t, 2.6, k), 0.98 + bob + 0.03 * wave(t, 2.6, k * 1.5), 1.5, -0.75, 0.1, 0.65, -0.2, -0.9, 0.1, 8, 0.7);
      h.root.set(k * 0.95, 0.05, 0.5);
      h.slack = 0.12;
    }
    g.w.face[F.gazeY] += 0.1;
    g.w.face[F.cross] = 0.2;
    put(g.w.face, faces.PONDER, 0.7);
  },
  // Its own. Held up by the wrist.
  arm: (g, s, bob) => void hand(g, s, 'grip', 0.8, 1.72 + bob, 0.7, 0.1, 0.55, 0.8, -0.2, -0.8, 0.5, 4.6, 0.5),
  flowers: (g, s, bob) => void hand(g, s, 'hold', 0.78, 1.0 + bob, 0.98, -0.2, 0.15, 1, -1, 0, 0, 4.5, 0.6),
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : Number.isFinite(x) ? x : 0;
}
