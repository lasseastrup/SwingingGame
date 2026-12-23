/**
 * An actor's body in the world: where it stands and which way it is turned, where it is going and how
 * it gets there, what it has been told to do. What that looks like is its *part* (human.ts and the
 * files in parts/), which turns this state into a pose.
 *
 * Positions are planet-local metres (on another world: that world's own). "Up" is away from the
 * centre unless `place` says otherwise.
 */
import type { Object3D } from 'three';
import type { Actor, ActorGesture, ActorOptions, CastId } from '../../contracts/story';
import type { LifeFocus } from '../../contracts/life';
import type { Vec3 } from '../../contracts/world';
import { Aside } from './aside';
import { newCue, type Cue } from './puppet/acting';
import { newStand, type Stand } from './puppet/rig';
import type { Floor } from './floor';
import type { Troupe } from './troupe';
import { hypot } from './puppet/hypot';

const { min, max, abs, sqrt, exp, sin, cos, atan2, PI } = Math;

/** What a character is made of, and how it moves. One for each actor. */
export interface Part {
  /** From the ground to the top of the head when standing (m): until it has been posed for the first time. */
  readonly tall: number;
  /** The palm it would hold up, likewise. */
  readonly reach: number;
  /** Metres of hat over what `head` calls the top of the head: marks float over that. */
  readonly over?: number;
  /** Radius of the shade under it (m), 0 for none. */
  readonly shade: number;
  /** Work out and write the pose for this frame, then say where the palm and the crown are (`p.palmAt`, `p.headAt`, world space). */
  act(p: Player, dt: number, cut: boolean): void;
  /** Queue the draws. `near` in full detail, `lit` false when only the shadow can be seen. */
  show(p: Player, t: Troupe, near: boolean, shadow: boolean, lit: boolean): void;
  /** Metres a whole stride (two steps) covers at a speed. */
  strideOf(v: number): number;
  /** How quickly it gets going (m/s²). */
  readonly push?: number;
  /** Turns as it stands to look at things, or only its eyes and head move. */
  readonly turns?: boolean;
  /** A world of its own: it is placed by its middle, and there is no floor under it. */
  readonly afloat?: boolean;
  limb?(side: 'left' | 'right', grown: number): void;
  /** Not to be seen, for now (parts with meshes of their own). */
  hide?(): void;
  release(t: Troupe): void;
}

interface Leap {
  t: number;
  for: number;
  /** From and to: distance from the centre. */
  r0: number;
  r1: number;
  /** Over the straight line between them (m). */
  high: number;
  /** Ground covered altogether (m), and so far. */
  far: number;
  done: number;
}

export interface Mark {
  set(kind: 'question' | 'done' | null): void;
}

export class Player implements Actor {
  readonly stand: Stand = newStand();
  readonly cue: Cue = newCue();
  gesture: ActorGesture = 'idle';
  /** What it goes back to when a gesture with a length is over. */
  private base: ActorGesture = 'idle';
  private left = Infinity;
  /** Seconds since this gesture was asked for, and the one before it. */
  before: ActorGesture = 'idle';

  visible = true;
  /** Never been placed, or not been seen last frame: nothing to swing on from. */
  private cut = true;
  private shown = false;

  readonly at: Vec3 = { x: 0, y: 700, z: 0 };
  private readonly up: Vec3 = { x: 0, y: 1, z: 0 };
  /** The heading it was placed with, or walked with. */
  private readonly ahead: Vec3 = { x: 0, y: 0, z: 1 };
  upright = true;
  /** Turned from there (rad, + left), to face something. */
  turn = 0;
  private turnV = 0;
  /** How busy the feet are with turning (0–1). */
  shuffle = 0;

  /** The thing it faces; the reference is kept, so it is followed as it moves. */
  target: Vec3 | null = null;
  private told = false;
  /** Where that is from its head, in its own directions: yaw (+ left), pitch (+ down), distance; how much it cares (0–1). */
  yaw = 0;
  pitch = 0;
  far = 0;
  heed = 0;

  private going = false;
  private readonly goal: Vec3 = { x: 0, y: 0, z: 0 };
  private pace = 1;
  arrived = true;
  /** Speed over the ground (m/s) and how far through its stride (cycles). */
  v = 0;
  phase = 0;
  leap: Leap | null = null;
  /** 0 on the ground … 1 at the top of a leap … 0; and seconds since it came down. */
  air = 0;
  landed = 9;

  level = 0;
  private heard = 9;

  /** World space, as drawn. */
  readonly palmAt: Vec3 = { x: 0, y: 0, z: 0 };
  readonly headAt: Vec3 = { x: 0, y: 0, z: 0 };
  /** The same from the feet, in its own directions: right whenever it is placed somewhere else in between. */
  private readonly palmOff: Vec3;
  private readonly headOff: Vec3;

  private readonly aside: Aside;
  private readonly q: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly w: Vec3 = { x: 0, y: 0, z: 0 };
  readonly focus: { hero: Vec3; heading: Vec3; camera: Vec3; speed: number; night: number; lift: number } = { hero: { x: 0, y: 0, z: 0 }, heading: { x: 0, y: 0, z: 1 }, camera: { x: 0, y: 0, z: 0 }, speed: 0, night: 0, lift: 0 };
  limb?: (side: 'left' | 'right', grown: number) => void;

  constructor(
    readonly who: CastId,
    readonly o: ActorOptions,
    readonly root: Object3D,
    readonly part: Part,
    private readonly floor: Floor,
    readonly badge: Mark,
  ) {
    this.aside = new Aside(who);
    this.palmOff = { x: 0, y: part.reach, z: 0.2 };
    this.headOff = { x: 0, y: part.tall, z: 0 };
    if (part.limb) this.limb = (side, grown) => part.limb!(side, grown);
  }

  // -------------------------------------------------------------------------------------------
  // What the story says

  place(position: Vec3, heading: Vec3, up?: Vec3): void {
    const { at, ahead } = this;
    const far = hypot(position.x - at.x, position.y - at.y, position.z - at.z);
    at.x = position.x;
    at.y = position.y;
    at.z = position.z;
    ahead.x = heading.x;
    ahead.y = heading.y;
    ahead.z = heading.z;
    this.upright = !up;
    if (up) {
      const l = hypot(up.x, up.y, up.z) || 1;
      this.up.x = up.x / l;
      this.up.y = up.y / l;
      this.up.z = up.z / l;
    } else if (!this.part.afloat) this.raise(this.floor.settle(at));
    // A jump to somewhere else is a cut; anything less is being carried along.
    if (far > (this.part.afloat ? this.part.tall : 3.5)) {
      this.cut = true;
      this.turn = this.turnV = 0;
    }
    if (this.going || this.leap) this.v = 0;
    this.going = false;
    this.leap = null;
    this.arrived = true;
    this.frame();
  }

  goTo(target: Vec3, speed: number): void {
    this.goal.x = target.x;
    this.goal.y = target.y;
    this.goal.z = target.z;
    this.pace = max(0.05, speed);
    if (!this.going) {
      // Whatever it is turned to, it sets off from there.
      this.heading(this.ahead);
      this.turn = this.turnV = 0;
    }
    this.going = true;
    this.arrived = false;
  }

  face(target: Vec3 | null): void {
    this.target = target;
    this.told = true;
  }

  play(gesture: ActorGesture, seconds?: number): void {
    const again = gesture === this.gesture && this.cue.t < 0.35;
    if (seconds === undefined) {
      this.base = gesture;
      this.left = Infinity;
    } else this.left = seconds;
    if (again) return;
    if (gesture === this.gesture && !ONCE.has(gesture)) return;
    this.before = this.gesture;
    this.gesture = gesture;
    this.cue.t = 0;
  }

  mouth(level: number): void {
    this.level = min(1, max(0, level));
    this.heard = 0;
  }

  /** A voice drives the mouth (rather than the acting). */
  get speaking(): boolean {
    return this.heard < 0.25;
  }

  mark(kind: 'question' | 'done' | null): void {
    this.badge.set(kind);
  }

  palm(out: Vec3): Vec3 {
    return this.outward(this.palmOff, out);
  }

  head(out: Vec3): Vec3 {
    return this.outward(this.headOff, out);
  }

  position(out: Vec3): Vec3 {
    out.x = this.at.x;
    out.y = this.at.y;
    out.z = this.at.z;
    return out;
  }

  private outward(o: Vec3, out: Vec3): Vec3 {
    const s = this.stand;
    out.x = s.x + s.lx * o.x + s.ux * o.y + s.fx * o.z;
    out.y = s.y + s.ly * o.x + s.uy * o.y + s.fy * o.z;
    out.z = s.z + s.lz * o.x + s.uz * o.y + s.fz * o.z;
    return out;
  }

  private inward(p: Vec3, out: Vec3): void {
    const s = this.stand;
    const x = p.x - s.x, y = p.y - s.y, z = p.z - s.z;
    out.x = s.lx * x + s.ly * y + s.lz * z;
    out.y = s.ux * x + s.uy * y + s.uz * z;
    out.z = s.fx * x + s.fy * y + s.fz * z;
  }

  // -------------------------------------------------------------------------------------------
  // Every frame

  /** Move, turn, look; then have the part pose it. */
  update(dt: number, f: LifeFocus): void {
    const { cue } = this;
    const see = this.focus;
    see.hero.x = f.position.x;
    see.hero.y = f.position.y;
    see.hero.z = f.position.z;
    see.heading.x = f.heading.x;
    see.heading.y = f.heading.y;
    see.heading.z = f.heading.z;
    see.camera.x = f.camera.x;
    see.camera.y = f.camera.y;
    see.camera.z = f.camera.z;
    see.speed = f.speed;
    see.night = f.night;
    see.lift = f.lift;
    if (!this.visible) {
      if (this.shown) this.part.hide?.();
      this.shown = false;
      if (this.going && dt > 0) this.travel(dt);
      return;
    }
    const cut = this.cut || !this.shown;
    this.cut = false;
    this.shown = true;
    this.left -= dt;
    if (this.left <= 0) this.play(this.base);
    cue.t += dt;
    cue.clock += dt;
    this.heard += dt;
    if (!this.speaking) this.level = max(0, this.level - dt * 6);
    this.landed += dt;
    if (this.going) this.travel(dt);
    else this.v = max(0, this.v - dt * 12);
    this.look(dt, cut);
    this.lift();
    const { aside } = this;
    const hopped = aside.air > 0;
    aside.update(dt, this.at, this.up, this.upright, cut, f);
    if (!this.leap) {
      this.air = aside.air;
      if (hopped && !aside.air) this.landed = 0;
    }
    this.frame();
    this.part.act(this, dt, cut);
    this.inward(this.palmAt, this.palmOff);
    this.inward(this.headAt, this.headOff);
    this.root.position.set(this.stand.x, this.stand.y, this.stand.z);
  }

  /** What it looks at, and how it turns to it. */
  private look(dt: number, cut: boolean): void {
    let to = this.target;
    let care = to ? 1 : 0;
    if (!to && !this.told) {
      // Nobody has said where to look: at whoever comes to talk.
      const h = this.focus.hero;
      const d = hypot(h.x - this.at.x, h.y - this.at.y, h.z - this.at.z);
      care = 0.85 * (1 - min(1, max(0, (d - 11) / 7)));
      if (care > 0) to = h;
    }
    let want = 0;
    if (to) {
      // Relative to the heading it was placed with.
      const { at, up, ahead } = this;
      this.lift();
      const eye = this.part.tall * 0.86;
      const x = to.x - at.x - up.x * eye, y = to.y - at.y - up.y * eye, z = to.z - at.z - up.z * eye;
      const u = x * up.x + y * up.y + z * up.z;
      // The home frame: ahead and its left.
      const d = ahead.x * up.x + ahead.y * up.y + ahead.z * up.z;
      let fx = ahead.x - up.x * d, fy = ahead.y - up.y * d, fz = ahead.z - up.z * d;
      const l = hypot(fx, fy, fz) || 1;
      fx /= l;
      fy /= l;
      fz /= l;
      const lx = up.y * fz - up.z * fy, ly = up.z * fx - up.x * fz, lz = up.x * fy - up.y * fx;
      const a = x * lx + y * ly + z * lz;
      const b = x * fx + y * fy + z * fz;
      const angle = atan2(a, b);
      this.far = hypot(x, y, z);
      this.pitch = -atan2(u, max(0.3, hypot(a, b)));
      if (this.target && this.part.turns !== false && !this.going) want = angle;
      this.yaw = wrap(angle - this.turn);
    }
    this.heed += (care - this.heed) * min(1, dt * 7);
    if (cut) this.heed = care;
    // The body follows the eyes, unhurried and without overshoot; the feet have to be moved for it.
    const err = wrap(want - this.turn);
    if (cut) {
      this.turn += err;
      this.turnV = 0;
      this.yaw = wrap(this.yaw - err);
    } else {
      const n = max(1, Math.ceil(dt / 0.02));
      for (let i = 0; i < n; i++) {
        const h = dt / n;
        this.turnV += (wrap(want - this.turn) * 42 - this.turnV * 12.5) * h;
        this.turnV = min(7, max(-7, this.turnV));
        this.turn += this.turnV * h;
      }
      this.turn = wrap(this.turn);
    }
    const busy = min(1, max(0, (abs(this.turnV) - 0.5) / 1.4));
    this.shuffle += (busy - this.shuffle) * min(1, dt * 14);
    if (this.shuffle > 0.05 && this.v < 0.2) this.phase += dt * (1.1 + abs(this.turnV) * 0.32);
  }

  // -------------------------------------------------------------------------------------------
  // Going places

  private travel(dt: number): void {
    const { at, goal, q } = this;
    if (this.part.afloat) return this.glide(dt);
    const r = hypot(at.x, at.y, at.z);
    const rg = hypot(goal.x, goal.y, goal.z);
    // The way there, level.
    const k = 1 / r;
    const ux = at.x * k, uy = at.y * k, uz = at.z * k;
    let dx = goal.x - at.x, dy = goal.y - at.y, dz = goal.z - at.z;
    const u = dx * ux + dy * uy + dz * uz;
    dx -= ux * u;
    dy -= uy * u;
    dz -= uz * u;
    const d = hypot(dx, dy, dz);
    const push = this.part.push ?? 5;
    if (d > 1e-4) {
      dx /= d;
      dy /= d;
      dz /= d;
      // The body leads with its nose, soon.
      const t = 1 - exp(-dt * (this.v > 4 ? 9 : 7));
      this.ahead.x += (dx - this.ahead.x) * t;
      this.ahead.y += (dy - this.ahead.y) * t;
      this.ahead.z += (dz - this.ahead.z) * t;
      const l = hypot(this.ahead.x, this.ahead.y, this.ahead.z);
      if (l < 0.05) {
        // It was facing exactly away: turn by the left.
        this.ahead.x = uy * dz - uz * dy;
        this.ahead.y = uz * dx - ux * dz;
        this.ahead.z = ux * dy - uy * dx;
      } else {
        this.ahead.x /= l;
        this.ahead.y /= l;
        this.ahead.z /= l;
      }
    }
    const leap = this.leap;
    if (leap) {
      leap.t += dt;
      const s = min(1, leap.t / leap.for);
      const go = min(d, leap.far * s - leap.done);
      leap.done = leap.far * s;
      this.v = leap.far / leap.for;
      this.move(dx, dy, dz, go);
      this.raise(leap.r0 + (leap.r1 - leap.r0) * s + leap.high * 4 * s * (1 - s));
      this.air = sin(s * PI);
      this.phase += (min(this.v, 4) / this.part.strideOf(4)) * dt * 0.4;
      if (s >= 1) {
        this.leap = null;
        this.air = 0;
        this.landed = 0;
        this.settleOn(leap.r1);
      }
      return;
    }
    // Off and up to speed; down again just before the mark.
    this.v = min(this.v + push * dt, min(this.pace, sqrt(2 * push * 0.8 * d) + 0.25));
    const go = min(d, this.v * dt);
    this.phase += (this.v / this.part.strideOf(this.v)) * dt;
    this.move(dx, dy, dz, go);
    const left = d - go;
    if (left < 0.04) {
      this.raise(this.floor.settle(goal));
      this.v *= 0.5;
      this.going = false;
      this.arrived = true;
      return;
    }
    // The floor on the way: known, or else the straight line from here to there.
    const guess = r + (rg - r) * min(1, go / max(0.3, d));
    const here = this.floor.under(at, r, 0.95, 1.1);
    const to = here > 0 ? here : guess;
    this.raise(r + (to - r) * (1 - exp(-dt * 16)));
    if (abs(rg - r) < 0.5 && d < 3) return;
    // An edge, a parapet or a step up in a moment: over it.
    const look = this.v * 0.09 + 0.3;
    if (left <= look) {
      if (abs(rg - r) > 0.7) this.spring(left, rg);
      return;
    }
    this.point(dx, dy, dz, look, r, q);
    if (this.floor.under(q, r, 0.8, 0.9) > 0 || here < 0) {
      if (here > 0) return;
      // Nobody knows of any floor (or there is none here): only a goal much higher or lower is worth a leap.
      if (abs(rg - r) > 0.7) this.spring(min(d, max(2, abs(rg - r) * 1.2)), rg);
      return;
    }
    const top = max(r, rg) + 3.5, bottom = min(r, rg) - 1.5;
    for (let s = look; s < min(left, 46); s += 0.55) {
      this.point(dx, dy, dz, s, r, q);
      const f = this.floor.under(q, top, 0, top - bottom);
      if (f < 0) continue;
      this.point(dx, dy, dz, min(left, s + 0.9), r, q);
      const f1 = this.floor.under(q, top, 0, top - bottom);
      if (f1 > 0 && abs(f1 - f) < 0.5) {
        this.spring(min(left, s + 0.55), f);
        return;
      }
    }
    this.spring(left, rg);
  }

  /** Through space, straight there, slowing down in time. */
  private glide(dt: number): void {
    const { at, goal } = this;
    const x = goal.x - at.x, y = goal.y - at.y, z = goal.z - at.z;
    const d = hypot(x, y, z);
    this.v = min(this.v + 0.4 * this.pace * dt, this.pace, 0.02 * this.pace + 0.8 * d);
    const k = d > 1e-3 ? min(1, (this.v * dt) / d) : 1;
    at.x += x * k;
    at.y += y * k;
    at.z += z * k;
    if (k < 1) return;
    this.going = false;
    this.arrived = true;
  }

  private spring(far: number, r1: number): void {
    const r0 = hypot(this.at.x, this.at.y, this.at.z);
    const rise = r1 - r0;
    const high = 0.35 + 0.055 * far + (rise < 0 ? 0 : 0.12 * rise);
    // As long as it takes to get there at this speed, and never faster than things fall.
    const t = max(far / max(2, this.v), 0.36, sqrt((2 * (abs(rise) + high)) / 30));
    this.leap = { t: 0, for: t, r0, r1, high, far, done: 0 };
  }

  private point(dx: number, dy: number, dz: number, s: number, r: number, out: Vec3): void {
    const { at } = this;
    out.x = at.x + dx * s;
    out.y = at.y + dy * s;
    out.z = at.z + dz * s;
    const k = r / hypot(out.x, out.y, out.z);
    out.x *= k;
    out.y *= k;
    out.z *= k;
  }

  private move(dx: number, dy: number, dz: number, s: number): void {
    const { at } = this;
    this.point(dx, dy, dz, s, hypot(at.x, at.y, at.z), at);
  }

  private settleOn(r: number): void {
    const f = this.floor.under(this.at, r, 0.9, 0.9);
    this.raise(f > 0 ? f : r);
  }

  /** Stand this far from the centre. */
  private raise(r: number): void {
    const { at } = this;
    const k = r / (hypot(at.x, at.y, at.z) || 1);
    at.x *= k;
    at.y *= k;
    at.z *= k;
  }

  /** Up, when nobody has said otherwise. */
  private lift(): void {
    if (!this.upright || this.part.afloat) return;
    const { at, up } = this;
    const l = hypot(at.x, at.y, at.z) || 1;
    up.x = at.x / l;
    up.y = at.y / l;
    up.z = at.z / l;
  }

  /** Which way it is turned now. */
  private heading(out: Vec3): void {
    out.x = this.stand.fx;
    out.y = this.stand.fy;
    out.z = this.stand.fz;
  }

  /** The frame it stands in, from where it is, its heading and how far it has turned from that. */
  frame(): void {
    this.lift();
    const { at, up, ahead, stand: s, w } = this;
    const d = ahead.x * up.x + ahead.y * up.y + ahead.z * up.z;
    w.x = ahead.x - up.x * d;
    w.y = ahead.y - up.y * d;
    w.z = ahead.z - up.z * d;
    let l = hypot(w.x, w.y, w.z);
    if (l < 1e-5) {
      // Told to face straight up: any way round will do.
      const a = abs(up.y) < 0.9 ? 1 : 0;
      w.x = (1 - a) - up.x * up.x * (1 - a) - up.x * up.y * a;
      w.y = a - up.y * up.y * a - up.y * up.x * (1 - a);
      w.z = -up.z * up.y * a - up.z * up.x * (1 - a);
      l = hypot(w.x, w.y, w.z) || 1;
    }
    w.x /= l;
    w.y /= l;
    w.z /= l;
    const lx = up.y * w.z - up.z * w.y, ly = up.z * w.x - up.x * w.z, lz = up.x * w.y - up.y * w.x;
    const c = cos(this.turn), n = sin(this.turn);
    const { off, hop } = this.aside;
    s.x = at.x + off.x + up.x * hop;
    s.y = at.y + off.y + up.y * hop;
    s.z = at.z + off.z + up.z * hop;
    s.ux = up.x;
    s.uy = up.y;
    s.uz = up.z;
    s.fx = w.x * c + lx * n;
    s.fy = w.y * c + ly * n;
    s.fz = w.z * c + lz * n;
    s.lx = lx * c - w.x * n;
    s.ly = ly * c - w.y * n;
    s.lz = lz * c - w.z * n;
  }
}

/** Gestures that happen once and are over; asked for again, they are done again. */
const ONCE = new Set<ActorGesture>(['shrug', 'facepalm', 'bow', 'faint']);

const wrap = (a: number): number => {
  a = (a + PI) % (PI * 2);
  return a < 0 ? a + PI : a - PI;
};
