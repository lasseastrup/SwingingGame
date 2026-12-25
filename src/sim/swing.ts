/**
 * The stick's swing (DESIGN §3.2): one line, one car, and nothing done to the car that the player
 * cannot see being done.
 *
 * - **A line only pulls.** Flying toward its anchor the car flies on and the line comes in with it; it
 *   takes the weight when the flight has bent round to the arc by itself, so there is no jolt and no
 *   shove. Past the line's end the pull turns the car's speed along the arc and never eats any of it.
 * - **The arm gives.** It pulls so hard and no harder: a fall caught late, or a corner taken fast on a
 *   short line, draws the line out instead of wrenching the car round.
 * - **The anchor turns the car.** The line pulls the car to the side its anchor is on: a little when the
 *   player goes straight, so a street is swung from side to side, hand over hand; with all it has when
 *   the stick points that way, round the corner it holds on to. Leaning does the small corrections.
 * - **The arm winds in** only when the arc would otherwise end in the road, and only as fast as it must.
 *
 * Engine-free and allocation-free: all scratch lives on the instance.
 */
import type { StreetSample, Vec3, WorldQuery } from '../contracts/world';
import { newRayHit, newStreetSample } from '../contracts/world';
import type { Rope } from './rope';
import type { Tuning } from './tuning';
import { DEG, addScaled, clamp, copy, cross, dot, len, lerp, normalize, projectOnPlane, smoothstep, sub, v3 } from './vec';

/** Something to go through: a ring of a course, for as long as it is the next one (`on`). */
export interface Through {
  on: boolean;
  readonly center: Vec3;
  /** Unit vector: the way through. */
  readonly normal: Vec3;
  radius: number;
}

export const newThrough = (): Through => ({ on: false, center: v3(), normal: v3(), radius: 0 });

/** What a swing works on: the car, and what the thumb asks for. */
export interface SwingBody {
  readonly p: Vec3;
  readonly v: Vec3;
  readonly up: Vec3;
  readonly heading: Vec3;
  readonly through: Through;
  /** Height above the ground (m). */
  altitude: number;
  time: number;
}

/** The stick: a horizontal unit direction and how far it is pushed (0: let go). */
export interface Wish {
  readonly dir: Vec3;
  amount: number;
}

/** A wall beside the swing is looked for this far to the side (m). */
const WALL_REACH = 22;
/** From this far on the next ring says where the middle of the street is (m). */
const RING_FAR = 80;
/** So far off the street it is meant to follow (rad), the car needs a turn after all; and from here on the stick means back. */
const STRAYED = 48 * DEG;
export const BACK = 115 * DEG;
/**
 * The same lean takes a slow car round further than a fast one: slower than this (m/s) the angle that takes a turn
 * grows by as much, up to here (rad). A car that has only just left the road is still swung about by its line.
 */
const TURN_SPEED = 16;
const TURN_MOST = 75 * DEG;

/** How much of a turn a thumb asks for that is so far over from the way the car goes, to the side of the arm in question (rad): 0…1. */
export function turnAsked(toward: number): number {
  return smoothstep(18 * DEG, 62 * DEG, toward);
}

/**
 * How low over the road the arc may come (m) of a line from an anchor `high` over it that takes hold of a car at this
 * height. Low down the arm lifts the car as it swings, a few metres with every line, until it is up among the houses;
 * from high up it may swoop right down to the traffic, which is where the speed is, and what brings it up again. (On
 * the way to a ring the ring says how high; and round a corner, for as much of a turn as is asked for, it takes a long
 * arm. From something low the lift is less, and for a fast car: what is left of the line has to be long enough to swing
 * on, or it only whips round.)
 */
export function arcFloor(altitude: number, high: number, speed: number, turn: number, ring: Through | null, T: Tuning): number {
  if (T.liftTo <= T.clearance || ring?.on) return T.clearance;
  const lift = (1 - turn) * (1 - smoothstep(T.liftTo, T.liftOff, altitude));
  const to = Math.min(altitude + T.liftBy, T.liftTo, T.clearance + T.liftShare * (high - T.clearance), high - T.liftSwing * speed);
  return lerp(T.clearance, Math.max(T.clearance, to), lift);
}

export class StickSwing {
  /** How often a wall beside the swing is looked for (s), and how often the street it is in (0: at every step). */
  lookEvery = 1 / 30;
  streetEvery = 0;
  /** Sideways lean now (m/s², + to the left). */
  lean = 0;
  /** The share of the anchor's sideways offset that is taken out of the pull now (0..1). */
  over = 0;
  /** How far the travel is off the way wanted (rad, + to the left), as of the last `read`. */
  off = 0;
  /** And how surely the thumb only means the street the car is in (0..1). */
  private means = 0;
  /** The speed along the ground, as of the last `way` (m/s). */
  private speed = 0;
  /** When an arm last drew the car in, and how much of its strength it has back for this line (0..1). */
  private drewAt = -10;
  private fresh = 1;
  /** Room left beside the car on the line's side (0: at the wall … 1). */
  private room = 1;
  private wallAt = -1;
  private streetAt = -1;
  private inStreet = false;
  private readonly hit = newRayHit();
  private readonly street: StreetSample = newStreetSample();
  private readonly f = v3();
  private readonly left = v3();
  private readonly n = v3();
  private readonly t = v3();
  private readonly w = v3();

  constructor(
    private readonly world: WorldQuery,
    private readonly body: SwingBody,
  ) {}

  /** A line has caught: the swing starts from the pull the line is drawn with. */
  begin(rope: Rope, T: Tuning): void {
    this.lean = 0;
    this.over = T.swingOver;
    // Drawing the car in takes strength, and that takes a moment to come back: swinging is faster than
    // snatching at one line after another.
    this.fresh = smoothstep(0.4 * T.tugRest, T.tugRest, this.body.time - this.drewAt);
    this.drewAt = this.body.time;
    this.room = 1;
    this.wallAt = -1;
    this.streetAt = -1;
    copy(rope.pivot, rope.anchor);
    this.way();
    this.place(rope);
    rope.length = this.reach(rope);
  }

  /** The travel along the ground (`f`) and its left; returns the speed along the ground. */
  private way(): number {
    const b = this.body;
    projectOnPlane(this.f, b.v, b.up);
    const speed = len(this.f);
    this.speed = speed;
    if (speed < 2) copy(this.f, b.heading);
    normalize(this.f, this.f);
    cross(this.left, b.up, this.f);
    return speed;
  }

  /** A new start (a respawn): nothing is left of the last swing. */
  rest(): void {
    this.drewAt = -10;
  }

  private angle(a: Vec3, b: Vec3): number {
    cross(this.w, a, b);
    return Math.atan2(dot(this.w, this.body.up), dot(a, b));
  }

  /**
   * The pivot: the anchor, less `over` of its offset to the side of the travel. Not so for something that moves: that
   * would drift away from over a car that hangs there, and the arm would have to grow after it.
   */
  private place(rope: Rope): void {
    const b = this.body;
    copy(rope.pivot, rope.anchor);
    if (rope.bodyId >= 0) return;
    sub(this.w, rope.anchor, b.p);
    const side = dot(this.w, this.left);
    addScaled(rope.pivot, rope.pivot, this.left, -side * this.over);
  }

  private reach(rope: Rope): number {
    sub(this.w, this.body.p, rope.pivot);
    return len(this.w);
  }

  /** Before the forces: what the thumb asks for, and so where the pull comes from and how the car leans. */
  steer(rope: Rope, wish: Wish, T: Tuning, dt: number): void {
    const b = this.body;
    const speed = this.way();
    const f = this.f;
    const max = T.lean * this.read(wish, T);
    const off = this.off;
    let leanWant = clamp(off * T.leanGain * speed, -max, max);

    // Which side the pull comes from is where the anchor is, not which hand holds on to it.
    sub(this.w, rope.anchor, b.p);
    const side = dot(this.w, this.left) >= 0 ? 1 : -1;
    const toward = off * side;
    let over = toward >= 0 ? T.swingOver * (1 - smoothstep(8 * DEG, 50 * DEG, toward)) : T.swingOver + (1 - T.swingOver) * smoothstep(0, 20 * DEG, -toward);

    // A wall on that side: the pull lets up in time.
    if (b.time >= this.wallAt) {
      this.wallAt = b.time + this.lookEvery;
      this.room = this.look(side, speed, T);
    }
    // Back the way it came: what it holds on to is what pulls it there, on whichever side that is.
    if (Math.abs(off) > BACK) over = 0;
    over = 1 - (1 - over) * this.room;
    if (this.room < 0.5 && toward < 40 * DEG) leanWant = clamp(leanWant - side * T.lean * (1 - 2 * this.room), -T.lean, T.lean);

    const k = 1 - Math.exp(-dt / T.leanEase);
    this.lean += (leanWant - this.lean) * k;
    this.over += (over - this.over) * k;

    // The pivot follows, and the line with it: moving the point it pulls from is no pull by itself.
    const before = this.reach(rope);
    this.place(rope);
    rope.length = Math.max(T.minLength, rope.length + this.reach(rope) - before);

    // Winding in, if the arc would end in the road.
    let reel = 0;
    const low = rope.length - rope.maxLength;
    if (low > 0) {
      sub(this.w, rope.pivot, b.p);
      const ahead = dot(this.w, f);
      const time = Math.max(0.18, ahead / Math.max(4, speed));
      if (ahead > 0 || dot(b.v, b.up) < 0) reel = Math.min(T.reelSpeed, (1.4 * low) / time);
    }
    const step = T.reelAccel * dt;
    rope.reelRate = Math.max(0, rope.reelRate + clamp(reel - rope.reelRate, -2 * step, step));
  }

  /** Reads the thumb against the way the car goes (`f`): `off` and `means`. Returns how much it counts (0..1). */
  private read(wish: Wish, T: Tuning): number {
    const b = this.body;
    const f = this.f;
    const dir = wish.amount > 0 ? wish.dir : f;
    this.off = wish.amount > 0 ? this.angle(f, dir) : 0;
    this.means = 0;
    // A thumb that points about along the street means the street, down the middle of it. Pushed further
    // over it means what it says: nobody is held in a street they want to leave.
    if (b.time >= this.streetAt) {
      this.streetAt = b.time + this.streetEvery;
      this.inStreet = T.streetSteer > 0 && this.world.streetAt !== undefined && this.world.streetAt(b.p, dir, this.street);
    }
    const s = this.street;
    if (!this.inStreet || s.distance >= s.halfWidth + 12) return wish.amount;
    this.means = 1 - smoothstep(0.4 * T.stickSnap * DEG, T.stickSnap * DEG, Math.abs(this.angle(dir, s.direction)));
    if (this.means > 0) this.off = lerp(this.off, this.angle(f, s.direction) - T.streetCentre * Math.atan2(this.fromMiddle(s), 40), this.means);
    return Math.max(wish.amount, 0.5 * this.means);
  }

  /** On a line: is a turn what the thumb asks for, as of the last `steer`, or will a lean do? */
  turns(T: Tuning): boolean {
    return this.asksTurn(Math.min(TURN_MOST, T.stickTurn * DEG * Math.max(1, TURN_SPEED / Math.max(1, this.speed))));
  }

  /** The same in flight, where there is no line to lean on, however slow the car. */
  turnsInFlight(wish: Wish, T: Tuning): boolean {
    if (this.way() < 4) return false;
    this.read(wish, T);
    return this.asksTurn(T.stickTurn * DEG);
  }

  /**
   * Further off than `leans`: a turn. But a thumb that means the street the car is in asks for none: it wants the car
   * back in the middle of that street, and that takes no more than a lean.
   */
  private asksTurn(leans: number): boolean {
    return Math.abs(this.off) > lerp(leans, Math.max(leans, STRAYED), this.means);
  }

  /**
   * How far to the left of the middle of the street the car is (m). Where a ring of a course hangs in it, the
   * line through that one is its middle: a line to follow, because whoever steers at the ring itself is still
   * going sideways when they get there.
   */
  private fromMiddle(s: StreetSample): number {
    const b = this.body;
    const { on, center, normal } = b.through;
    if (!on || dot(normal, s.direction) < 0.94) return s.offset;
    const from = this.t;
    sub(from, b.p, center);
    const ahead = -dot(from, normal);
    if (ahead < 0 || ahead > RING_FAR) return s.offset;
    cross(this.w, b.up, normal);
    return dot(from, this.w);
  }

  /** How much of the pull to `side` there is room for (0..1), from the wall there and how fast it comes. */
  private look(side: number, speed: number, T: Tuning): number {
    const b = this.body;
    const d = this.t;
    let room = 1;
    // Straight out to the side, and slanting ahead.
    for (let i = 0; i < 2; i++) {
      const c = i === 0 ? 0 : Math.SQRT1_2;
      const s = i === 0 ? 1 : Math.SQRT1_2;
      d.x = this.f.x * c + this.left.x * side * s;
      d.y = this.f.y * c + this.left.y * side * s;
      d.z = this.f.z * c + this.left.z * side * s;
      if (!this.world.raycast(b.p, d, WALL_REACH, this.hit)) continue;
      if (this.hit.surface === 'ground' || this.hit.surface === 'water' || this.hit.surface === 'terrain') continue;
      // A wall across the way is no wall beside it: the front of the next block is what a turn passes.
      if (-dot(this.hit.normal, this.left) * side < 0.5) continue;
      // How far off the wall is, square to it, and how fast it comes.
      const away = -dot(d, this.hit.normal) * this.hit.distance;
      const comes = -dot(b.v, this.hit.normal);
      const may = Math.sqrt(2 * T.lean * Math.max(0, away - 2));
      room = Math.min(room, clamp((may - comes) / 5, 0, 1));
    }
    return speed > 4 ? room : 1;
  }

  /**
   * What the car does on the line, besides hanging from it: it is drawn in, it leans, it works itself up
   * (`flow`: as far as its cap times this). Returns the work done, per second.
   */
  forces(rope: Rope, a: Vec3, T: Tuning, flow: number): number {
    const b = this.body;
    const speed = len(b.v);
    const age = b.time - rope.attachedAt;
    let work = 0;
    // The arm takes hold and draws the car in, along the line that is seen.
    if (age < T.tugTime) {
      const strength = this.fresh * lerp(T.tugSlow, T.tug, smoothstep(6, 24, speed)) * smoothstep(0, 0.06, age + 1 / 120) * (1 - smoothstep(0.45 * T.tugTime, T.tugTime, age));
      sub(this.n, rope.anchor, b.p);
      normalize(this.n, this.n);
      addScaled(a, a, this.n, strength);
      work += strength * dot(this.n, b.v);
    }
    // Leaning: square to the way the car goes, so it turns it and neither speeds it up nor slows it.
    addScaled(a, a, this.left, this.lean);
    // Working itself up, as anyone does on a swing: most at the bottom, hard while it is slow, and nothing
    // once it is fast.
    sub(this.n, b.p, rope.pivot);
    const d = normalize(this.n, this.n);
    const hang = -dot(this.n, b.up);
    if (rope.taut && d > 1 && hang > 0) {
      projectOnPlane(this.t, b.v, this.n);
      const vt = normalize(this.t, this.t);
      if (vt > 1) {
        const push = lerp(T.pumpSlow, T.pumpFast, smoothstep(14, 27, speed)) * hang * clamp((T.swingCap * flow - speed) / T.capBand, 0, 1);
        addScaled(a, a, this.t, push);
        work += push * vt;
      }
    }
    return work;
  }

  /**
   * A line caught late, low over the road: the arm holds the car off it, as hard as it takes. It bends the
   * fall round and does not throw the car: whatever speed the pull would add is let go again.
   */
  private brace(rope: Rope, T: Tuning, dt: number): void {
    const b = this.body;
    const fall = -dot(b.v, b.up);
    const room = b.altitude - T.clearance;
    if (fall <= 0 || room > 12) return;
    const need = (fall * fall) / (2 * Math.max(0.5, room)) + T.gravity;
    if (need < 1.6 * T.gravity) return;
    const n = this.n;
    sub(n, rope.pivot, b.p);
    normalize(n, n);
    const lift = dot(n, b.up);
    if (lift < 0.15) return;
    const before = len(b.v);
    addScaled(b.v, b.v, n, Math.min(T.pullHard, need / Math.max(0.4, lift)) * smoothstep(1.6 * T.gravity, 2.4 * T.gravity, need) * dt);
    this.limit(Math.max(before, T.reelCap));
  }

  private limit(may: number): void {
    const v = this.body.v;
    const now = len(v);
    if (now <= may) return;
    const k = may / now;
    v.x *= k;
    v.y *= k;
    v.z *= k;
  }

  /** After the car has moved: the line holds it. */
  hold(rope: Rope, T: Tuning, dt: number): void {
    const b = this.body;
    const n = this.n;
    this.brace(rope, T, dt);
    sub(n, b.p, rope.pivot);
    const d = normalize(n, n);
    if (d < rope.length) rope.length = Math.max(T.minLength, d);
    const reel = rope.reelRate;
    if (reel > 0) rope.length = Math.max(T.minLength, rope.length - reel * dt);
    const out = dot(b.v, n) + reel;
    const before = len(b.v);
    rope.taut = false;
    if (d < rope.length - 1e-9 || out <= 0) {
      rope.tension = 0.05;
      return;
    }
    rope.taut = true;
    const most = (rope.length < rope.maxLength ? T.pullMax : T.pullHard) * dt;
    const take = Math.min(out, most);
    const speed = before;
    addScaled(b.v, b.v, n, -take);
    if (reel > 0) {
      // Winding in is there to clear the road, not to launch the car: it speeds it up so far and no further.
      this.limit(Math.max(speed, T.reelCap));
    } else {
      // The line turns the car; it does not brake it. What the pull took goes along the arc, or, in a
      // fall straight down past the anchor, the way the car faces.
      const vr = dot(b.v, n);
      const t = this.t;
      projectOnPlane(t, b.v, n);
      const vt = len(t);
      if (vt < 0.5 * speed) {
        projectOnPlane(this.w, b.heading, n);
        addScaled(t, t, this.w, 0.5 * speed - vt);
      }
      if (normalize(t, t) > 1e-3) {
        const along = Math.sqrt(Math.max(0, speed * speed - vr * vr));
        b.v.x = t.x * along + n.x * vr;
        b.v.y = t.y * along + n.y * vr;
        b.v.z = t.z * along + n.z * vr;
      }
    }
    if (take < out) {
      // More than the arm holds: it draws out.
      rope.length = d;
    } else if (d > rope.length) {
      addScaled(b.p, rope.pivot, n, rope.length);
    }
    rope.tension = clamp(take / dt / (2 * T.gravity), 0.2, 1);
  }

  /** How far past the bottom of its arc the car is (rad): negative on the way down, positive on the way up. */
  angleOf(rope: Rope): number {
    const b = this.body;
    sub(this.n, b.p, rope.pivot);
    const hang = -dot(this.n, b.up);
    projectOnPlane(this.w, this.n, b.up);
    const angle = Math.atan2(len(this.w), hang);
    return dot(this.w, b.v) >= 0 ? angle : -angle;
  }
}
