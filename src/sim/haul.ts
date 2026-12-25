/**
 * The haul (DESIGN §3.12): the way up.
 *
 * With the thumb at a house, HAND means its roof. One long arm takes hold of the edge up there, pulls the car up
 * in one go, swings it over, and puts it down on its wheels. None of that is left to luck: the whole way is looked
 * at before it is offered (`HaulFinder`), a curve from where the car is, a little out from the wall, over the edge
 * and in (`HaulPath`), and that is the way it then flies. So whoever sees the marker on the edge of a roof gets on
 * to that roof.
 *
 * A house taller than the arm is long is gone up in several pulls: the hand takes hold of the wall as high up as it
 * gets, and from there it reaches for the next.
 *
 * A place that is marked the arm goes to wherever that is: up on a roof or down on to one, down into the street, on to a
 * bus that has come loose and hangs in the air, to somebody who floats there.
 *
 * Engine-free and allocation-free: all scratch lives on the instances.
 */
import type { RayHit, SphereContact, Vec3, WorldQuery } from '../contracts/world';
import { OBJECT_IDS, newGroundSample, newRayHit, newSphereContact } from '../contracts/world';
import type { Tuning } from './tuning';
import { addScaled, clamp, copy, cross, dot, len, lerpV, normalize, projectOnPlane, set, smoothstep, sub, v3 } from './vec';

export interface Haul {
  on: boolean;
  /** What the hand takes hold of: the edge of the roof, or the wall as high up as the arm reaches. */
  readonly hold: Vec3;
  /** Out of the wall there (unit, level). */
  readonly out: Vec3;
  /** It is the top: the car comes down on the roof. Else it is left on the wall. */
  top: boolean;
  /** No wall to go up at all: the roof is level with the car or below it, or it is the street, and it is drawn down on to that. */
  down: boolean;
  /**
   * What is marked there hangs in the air and is nothing to stand on. Somebody who floats (no `objectId`) the car is
   * drawn to, and flies on past; from a balloon or a cow it is left hanging.
   */
  air: boolean;
  /** Where the car's centre is then, standing (or on the wall). */
  readonly land: Vec3;
  objectId: number;
}

export const newHaul = (): Haul => ({ on: false, hold: v3(), out: v3(), top: false, down: false, air: false, land: v3(), objectId: -1 });

export function copyHaul(from: Haul, to: Haul): void {
  to.on = from.on;
  copy(to.hold, from.hold);
  copy(to.out, from.out);
  to.top = from.top;
  to.down = from.down;
  to.air = from.air;
  copy(to.land, from.land);
  to.objectId = from.objectId;
}

/** The wall is met this squarely, or the thumb is not at it (cosine of 48°). */
const SQUARE = 0.67;
/** A marked place is no more than this above what it is on (m): somebody's head, with a question mark over it. */
const STANDS = 7;

/** How far a search got, for the tests and the tools: no house there, no top to it, no place on it, no way to that; or all of it. */
export type HaulStage = 'nothing' | 'house' | 'top' | 'place' | 'way';

/** A wall is looked for from so far above the car (m): over what is parked there, then low, then over the shops. */
const EYES = [3.5, 0.6, 9] as const;
/** Its top is looked for so far behind its front (m): at the parapet first, then behind it, where a balcony or an awning is not the house. */
const INSETS = [0.15, 0.8, 1.5, 2.6] as const;
/** Steps to a side, by a corner (m). */
const SHIFTS = [0, 2.5, -2.5] as const;
/** No parapet is higher than this (m). */
const PARAPET = 2;
/** Of tops at several heights the frontmost that is no more than this below the highest (m). */
const STEP = 3;
/** The car comes down so far in from the edge, and so far to a side of the way up (m): the first of them that is free. */
const DEEP = [3, 4.2, 2, 5.6, 1.3] as const;
const DEEPEST = 5.6;
const ASIDE = [0, 2.2, -2.2, 4.4, -4.4] as const;
/** And no more than so far below the edge or above it (m). */
const DOWN = 5;
const UP = 2.4;
/** Flat enough to stand on, and the room it takes to stand there (m). */
const FLAT = 0.72;
const ROOM = 0.75;
/** Left on a wall, the car is this far below its hand (m), and touches it. */
const UNDER = 4;
const TOUCH = 0.01;
/** It goes over the edge so far above it, and just outside it (m). */
const OVER = 1.5;
const OUTSIDE = 0.25;
/** The curve, bent out from the wall as far as there is room (shares of the full bend). */
const BENDS = [1, 0.5, 0.2] as const;
/** Drawn down on to a roof, it comes in at one of these angles (tangents: shallow first), and this fast (m/s). */
const SLOPES = [0.35, 0.9, 2.2] as const;
const DOWN_SPEED = 6;
/** Off the roof it stands on it hops over the edge of that first, so high if need be (m). */
const HOPS = [0, 6, 12] as const;
/** It is put down so far short of the place (m), and further off than this from it nothing draws a car that is up there (m). */
const SHORT = 2.5;
const DOWN_FAR = 40;
/**
 * Where it is put down by it, seen from where it comes from (m on this side of it, m to a side): in front of it; or at the edge
 * of a roof, where that would be thin air, beside it and a bit further in.
 */
const BY = [[SHORT, 0], [4.5, 0], [0.7, 2.6], [0.7, -2.6], [-1.7, 2.5], [-1.7, -2.5], [7, 0]] as const;
/** No nearer to whoever is there than this (m). */
const ELBOWS = 1.8;
/**
 * If there is no way straight at it (there is a house in between, or a corner of one) it may go round, over another edge of
 * the same roof: the cosine and the sine of how far round. That edge is looked for from so far out (m).
 */
const TURNS = [[1, 0], [0.77, 0.64], [0.77, -0.64], [0.17, 0.985], [0.17, -0.985]] as const;
const OUT_HERE = 24;
/** And past so many walls that stand in front of it. */
const WALLS = 3;
/** To a place in the street it drives, unless it is so much higher than that (m): then it is drawn down there as well. */
const STREET_BELOW = 6;
/** So much more to stand on there is beyond the middle of the car (m). */
const RIM = 0.9;
/** On something that hangs in the air: so far along it from what is marked there, or to a side of it (m). */
const BESIDE = [[0, SHORT], [0, -SHORT], [SHORT, 0], [-SHORT, 0]] as const;
/** With nothing under it for so far (m) a mark is on somebody who floats, and has their middle so far below it. */
const FLOATS = 4;
const MIDDLE = 1;
/** Past them so fast (m/s), and up by this share of the angle it came at. */
const PAST = 12;
const PAST_UP = 0.7;
/** Left hanging from something, it comes there no faster than this (m/s). Nearer than that (m) it is there already. */
const HANGS = 4;
const THERE = 6;
/** Nothing that hangs in the air is longer from its middle than this (m). */
const OUT_THERE = 14;
const SAMPLES = 24;
/** It is looked along at so many places, for something the size of the car (m). */
const LOOKS = 10;
const GIRTH = 0.7;

/**
 * The way itself: a curve from the car up to just over the edge, flown at a speed of its own; and from there a hop, which is
 * left to the planet.
 */
export class HaulPath {
  length = 0;
  /** How far along it the car is (m), and how fast (m/s). */
  along = 0;
  speed = 0;
  /** The velocity at its end: up and over, so that the hop comes down at `land`. */
  readonly end = v3();
  private readonly a = v3();
  private readonly b = v3();
  private readonly c = v3();
  private readonly d = v3();
  /** The way up to each sample (m). */
  private readonly far = new Float64Array(SAMPLES + 1);
  private readonly up = v3();
  private readonly w = v3();
  private readonly q = v3();

  /**
   * Lay it from `p`, where the car is going at `v`, up to the haul's edge, bent so far out from the wall; or down on to the
   * roof, so steeply, and with such a hop at the start. `street`: how far from the planet's centre the car's own is when it
   * stands in the street there (m).
   */
  lay(p: Vec3, v: Vec3, h: Haul, street: number, gravity: number, T: Tuning, bend = 1, hop = 0): void {
    const { a, b, c, d, up, w, q, end } = this;
    normalize(up, h.hold);
    copy(a, p);
    // Where things weigh less the hop over the edge is as high and as wide as anywhere, and takes its time.
    const light = Math.sqrt(gravity / T.gravity);
    if (h.air) {
      copy(d, h.land);
      if (h.objectId >= 0) set(end, -h.out.x * HANGS, -h.out.y * HANGS, -h.out.z * HANGS);
      else {
        sub(w, d, a);
        const rise = dot(w, up);
        const steep = PAST_UP * Math.atan2(rise, Math.max(0.1, Math.sqrt(Math.max(0, dot(w, w) - rise * rise))));
        const flat = PAST * Math.cos(steep);
        set(end, -h.out.x * flat, -h.out.y * flat, -h.out.z * flat);
        addScaled(end, end, up, PAST * Math.sin(steep) * light);
      }
    } else if (h.down) {
      copy(d, h.land);
      const flat = DOWN_SPEED / Math.sqrt(1 + bend * bend);
      set(end, -h.out.x * flat, -h.out.y * flat, -h.out.z * flat);
      addScaled(end, end, up, -bend * flat);
    } else if (h.top) {
      addScaled(d, h.hold, up, OVER);
      addScaled(d, d, h.out, OUTSIDE);
      sub(w, h.land, d);
      const rise = dot(w, up);
      const vu = Math.max(T.haulOver * light, Math.sqrt(Math.max(0, 2 * gravity * (rise + 0.4))));
      const time = (vu + Math.sqrt(Math.max(0, vu * vu - 2 * gravity * rise))) / gravity;
      addScaled(w, w, up, -rise);
      set(end, w.x / time, w.y / time, w.z / time);
      addScaled(end, end, up, vu);
    } else {
      copy(d, h.land);
      sub(end, h.hold, h.land);
      projectOnPlane(end, end, h.out);
      normalize(end, end);
      set(end, end.x * T.wallSpeed, end.y * T.wallSpeed, end.z * T.wallSpeed);
    }
    sub(w, d, a);
    const straight = len(w);
    const last = Math.max(0.1, len(end));
    addScaled(c, d, end, (-(h.down ? 1 : bend) * clamp(0.36 * straight, 1.2, h.air && h.objectId >= 0 ? 3 : 9)) / last);
    // From one hold on a wall to the next it bows out over what stands out of that.
    const bow = h.top || h.air ? 0 : bend * clamp(0.08 * straight, 0.8, 3);
    addScaled(c, c, h.out, bow);
    // It sets off the way the car goes, if it goes anywhere, and has come round by the time it is at the wall.
    sub(w, c, a);
    normalize(w, w);
    const speed = len(v);
    const goes = smoothstep(3, 14, speed);
    if (goes > 0) {
      set(q, v.x / speed, v.y / speed, v.z / speed);
      lerpV(w, w, q, goes);
      normalize(w, w, q);
    }
    let first = Math.max(0.2 * speed, clamp(0.3 * straight, 0.8, 8));
    first = Math.min(first, 0.5 * straight);
    sub(q, a, h.hold);
    const into = -dot(w, h.out);
    if (into > 0.05 && !h.down && !h.air) first = Math.min(first, Math.max(0.3, (dot(q, h.out) - 1.1) / into));
    addScaled(b, a, w, first);
    addScaled(b, b, h.out, bow * (1 - smoothstep(1, 5, dot(q, h.out))));
    addScaled(b, b, up, hop);
    // However fast the car is coming down, its wheels do not go through the street.
    const floor = Math.min(street, len(a));
    let low = 0;
    for (let t = 1 / SAMPLES; t < 0.6; t += 1 / SAMPLES) low = Math.max(low, (floor - len(this.at(t, q))) / (3 * t * (1 - t) * (1 - t)));
    addScaled(b, b, up, low);
    // How long it is, as far as each sample.
    let far = 0;
    copy(w, a);
    this.far[0] = 0;
    for (let i = 1; i <= SAMPLES; i++) {
      this.at(i / SAMPLES, q);
      far += Math.sqrt((q.x - w.x) ** 2 + (q.y - w.y) ** 2 + (q.z - w.z) ** 2);
      this.far[i] = far;
      copy(w, q);
    }
    this.length = far;
    this.along = 0;
    sub(w, b, a);
    normalize(w, w);
    this.speed = Math.max(T.haulFrom, dot(v, w));
  }

  /** The point of the curve at `t` (0 … 1). */
  private at(t: number, out: Vec3): Vec3 {
    const { a, b, c, d } = this;
    const s = 1 - t;
    const ka = s * s * s, kb = 3 * s * s * t, kc = 3 * s * t * t, kd = t * t * t;
    return set(out, ka * a.x + kb * b.x + kc * c.x + kd * d.x, ka * a.y + kb * b.y + kc * c.y + kd * d.y, ka * a.z + kb * b.z + kc * c.z + kd * d.z);
  }

  /** The point `along` metres down it. */
  point(along: number, out: Vec3): Vec3 {
    const { far } = this;
    let i = 1;
    while (i < SAMPLES && far[i] < along) i++;
    const one = far[i] - far[i - 1];
    const f = one > 1e-6 ? clamp((along - far[i - 1]) / one, 0, 1) : 0;
    return this.at((i - 1 + f) / SAMPLES, out);
  }

  /** On along it for `dt`: where it is then, into `out`. False once it is at the end. */
  step(dt: number, T: Tuning, out: Vec3): boolean {
    const left = this.length - this.along;
    const last = len(this.end);
    // Quick off the mark, and slower again before the edge, or it would be thrown over the house.
    const may = Math.min(T.haulSpeed, Math.sqrt(last * last + 2 * T.haulBrake * Math.max(0, left)));
    this.speed = this.speed > may ? Math.max(may, this.speed - 2 * T.haulBrake * dt) : Math.min(may, this.speed + T.haulAccel * dt);
    this.along += this.speed * dt;
    this.point(this.along, out);
    return this.along < this.length;
  }

  /** Whether a car gets along it, and down on to the roof behind it. */
  clear(world: WorldQuery, h: Haul, gravity: number, hit: RayHit, contacts: SphereContact[]): boolean {
    const { w, q, up } = this;
    copy(w, this.a);
    for (let i = 1; i <= LOOKS; i++) {
      this.at(i / LOOKS, q);
      // Close to the wall where it sets off along one, and where it is left on one.
      if (!this.free(world, w, q, i <= 2 || ((!h.top || h.down) && i >= LOOKS - 2) ? 0.4 : GIRTH, hit, contacts)) return false;
      copy(w, q);
    }
    if (!h.top || h.down) return true;
    // The hop.
    sub(q, h.land, this.d);
    const vu = dot(this.end, up);
    const time = (vu + Math.sqrt(Math.max(0, vu * vu - 2 * gravity * dot(q, up)))) / gravity;
    for (let i = 1; i <= 3; i++) {
      const t = (time * i) / 3;
      addScaled(q, this.d, this.end, t);
      addScaled(q, q, up, -0.5 * gravity * t * t);
      if (!this.free(world, w, q, 0.6, hit, contacts)) return false;
      copy(w, q);
    }
    return true;
  }

  private free(world: WorldQuery, from: Vec3, to: Vec3, room: number, hit: RayHit, contacts: SphereContact[]): boolean {
    const n = world.collideSphere(to, room, contacts);
    for (let i = 0; i < n; i++) {
      const c = contacts[i];
      // What it can drive through, what it hops over, and a wall it slides up along are no reason not to.
      if (givesWay(world, c.objectId) || c.surface === 'tree' || dot(c.normal, this.up) > FLAT) continue;
      return false;
    }
    const d = this.dir;
    sub(d, to, from);
    const far = normalize(d, d);
    if (far < 0.01 || !world.raycast(from, d, far, hit)) return true;
    return givesWay(world, hit.objectId) || hit.surface === 'tree' || hit.surface === 'ground' || hit.surface === 'water';
  }
  private readonly dir = v3();
}

/** Something that moves, and is not there to stay. */
const givesWay = (world: WorldQuery, id: number): boolean => id >= OBJECT_IDS.DYNAMIC && world.massOf?.(id) !== Infinity;

/** Looks for a way up. */
export class HaulFinder {
  /** How far the last search got. */
  stage: HaulStage = 'nothing';
  readonly path = new HaulPath();
  private readonly hit = newRayHit();
  private readonly contacts: SphereContact[] = [newSphereContact(), newSphereContact(), newSphereContact(), newSphereContact()];
  /** The house's front: a point of it, out of it, up along it, and along it to a side. */
  private readonly wall = v3();
  private readonly face = v3();
  private readonly rise = v3();
  private readonly side = v3();
  private readonly up = v3();
  private readonly from = v3();
  private readonly dir = v3();
  private readonly t = v3();

  constructor(private readonly world: WorldQuery) {}

  /**
   * From `p`, going at `v`, with the thumb at `way` (a level unit vector): the roof of the house there, if it is no
   * further off than `range` and more or less square on. Into `out`; false if there is none, or no way up to it.
   */
  find(p: Vec3, v: Vec3, way: Vec3, range: number, gravity: number, T: Tuning, out: Haul): boolean {
    out.on = out.down = out.air = false;
    this.stage = 'nothing';
    if (!this.front(p, way, range, out)) return false;
    this.stage = 'house';
    if (!this.over(p, T, out)) return false;
    this.stage = 'top';
    if (out.top && !this.place(out, T, DEEP[0])) return false;
    this.stage = 'place';
    return this.way(p, v, gravity, T, out);
  }

  /**
   * To a marked place (a point of it, or a little over it), from as far off as the arm is long: up on to the roof it is on,
   * over the edge that faces the car, or from above straight down on to it; and there on this side of it. The same if it is
   * on something that hangs in the air; and if there is nothing up there to stand on, up to it. And down into the street,
   * for a car that is up in the air or on a roof. False if that is in the street itself, or it is out of reach, or something
   * is in the way.
   */
  findPlace(p: Vec3, v: Vec3, goal: Vec3, gravity: number, T: Tuning, out: Haul): boolean {
    const { hit, up, from, dir, t, floor, world } = this;
    out.on = out.down = out.air = false;
    this.stage = 'nothing';
    copy(this.goal, goal);
    normalize(up, goal);
    addScaled(from, goal, up, 0.5);
    set(dir, -up.x, -up.y, -up.z);
    const under = world.raycast(from, dir, STANDS + 0.5, hit);
    this.floats = !under || hit.objectId < 0 ? !under || hit.distance > FLOATS + 0.5 : hit.objectId >= OBJECT_IDS.DYNAMIC;
    if (this.floats) {
      copy(floor, under ? hit.point : goal);
      const id = under && hit.objectId >= 0 ? hit.objectId : this.near(goal);
      if (id < 0 || !world.carries?.(id)) return this.upTo(p, v, id, gravity, T, out);
      return this.onto(p, v, id, gravity, T, out);
    }
    if (dot(hit.normal, up) < FLAT) return false;
    copy(floor, hit.point);
    const roof = hit.objectId;
    sub(t, floor, p);
    const rise = dot(t, up);
    if (roof < 0 && rise > -STREET_BELOW) return false;
    if (rise + T.standHeight < T.haulRise) return this.down(p, v, roof, gravity, T, out);
    projectOnPlane(t, t, up);
    const off = normalize(t, t);
    if (off < 1 || off > T.goalReach + 20) return false;
    this.stage = 'house';
    // Straight at it; else the way round that was free a moment ago, and of the others one at a time: it looks again soon.
    copy(this.ahead, t);
    cross(this.across, up, t);
    if (this.overEdge(p, v, 0, off, roof, gravity, T, out)) return true;
    if (this.turn > 0 && this.overEdge(p, v, this.turn, off, roof, gravity, T, out)) return true;
    this.next = 1 + (this.next % (TURNS.length - 1));
    if (this.next === this.turn || !this.overEdge(p, v, this.next, off, roof, gravity, T, out)) return false;
    this.turn = this.next;
    return true;
  }
  private turn = 0;
  private next = 0;
  private readonly ahead = v3();
  private readonly across = v3();
  private readonly toIt = v3();

  /** Over that edge of the roof a marked place is on which faces the car, or one so far round. */
  private overEdge(p: Vec3, v: Vec3, turn: number, off: number, roof: number, gravity: number, T: Tuning, out: Haul): boolean {
    const { hit, up, from, t, toIt, floor } = this;
    const [ahead, across] = TURNS[turn];
    set(toIt, 0, 0, 0);
    addScaled(toIt, toIt, this.ahead, ahead);
    addScaled(toIt, toIt, this.across, across);
    // From out there straight at it, a little below its floor: what is met first; and past that its own house.
    let back = turn === 0 ? Math.min(off - 0.5, 40) : OUT_HERE;
    for (let i = 0; i < WALLS && back > 0.3; i++) {
      addScaled(from, floor, up, -0.4);
      addScaled(from, from, toIt, -back);
      if (!this.world.raycast(from, toIt, back, hit) || hit.objectId < 0 || hit.objectId >= OBJECT_IDS.DYNAMIC) return false;
      const own = hit.objectId === roof;
      back -= hit.distance + 1;
      if ((i > 0 || turn > 0) && !own) continue;
      if (Math.abs(dot(hit.normal, up)) > 0.5) continue;
      copy(this.wall, hit.point);
      out.objectId = hit.objectId;
      out.down = false;
      if (!this.faces(hit.normal, out) || dot(out.out, toIt) > -0.2 || !this.roof(p, PARAPET + 1, T, out) || !out.top) continue;
      sub(t, out.hold, p);
      if (len(t) > T.goalReach) return false;
      this.stage = 'top';
      // Down short of the place itself: somebody may be standing there.
      sub(t, floor, out.hold);
      const deep = -dot(t, out.out);
      if (!this.place(out, T, clamp(deep - SHORT, 1.5, DEEPEST), deep) && !this.place(out, T, clamp(deep - SHORT, 1.5, DEEPEST))) continue;
      this.stage = 'place';
      if (this.way(p, v, gravity, T, out)) return true;
    }
    return false;
  }
  private readonly floor = v3();
  /** The place that `findPlace` was last asked for; and whether that is no place in the city, but something in the air. */
  readonly goal = v3();
  floats = false;
  private readonly spot = v3();
  private readonly axis = v3();

  /** Something that moves, right by this point. */
  private near(p: Vec3): number {
    const n = this.world.collideSphere(p, MIDDLE, this.contacts);
    for (let i = 0; i < n; i++) if (this.contacts[i].objectId >= OBJECT_IDS.DYNAMIC) return this.contacts[i].objectId;
    return -1;
  }

  /** To somebody who floats there, or to something that does and is nothing to stand on. */
  private upTo(p: Vec3, v: Vec3, id: number, gravity: number, T: Tuning, out: Haul): boolean {
    const { hit, up, from, t, world } = this;
    addScaled(out.hold, this.goal, up, -MIDDLE);
    if (id >= 0) {
      // By its underside, under the middle of it.
      set(t, 0, 0, 0);
      if (!world.fromObject?.(id, t, from)) return false;
      addScaled(from, from, up, -STANDS);
      if (!world.raycast(from, up, STANDS, hit) || hit.objectId !== id) return false;
      copy(out.hold, hit.point);
    }
    copy(out.land, out.hold);
    if (id >= 0) addScaled(out.land, out.land, up, -T.minLength);
    sub(t, out.land, p);
    const far = len(t);
    if (far > T.goalReach || far < THERE) return false;
    this.stage = 'house';
    // On past it the way it is from here; from right under it the way the car goes, or any.
    projectOnPlane(t, t, up);
    if (normalize(t, t) < 1) {
      projectOnPlane(t, v, up);
      if (normalize(t, t) < 1) {
        set(t, up.y, up.z, up.x);
        projectOnPlane(t, t, up);
        normalize(t, t);
      }
    }
    set(out.out, -t.x, -t.y, -t.z);
    out.objectId = id;
    out.top = false;
    out.air = true;
    this.stage = 'place';
    return this.way(p, v, gravity, T, out);
  }

  /** On to something that hangs in the air: beside what is marked on it if it is long enough for that, else right there. */
  private onto(p: Vec3, v: Vec3, id: number, gravity: number, T: Tuning, out: Haul): boolean {
    const { hit, up, from, dir, t, floor, spot, axis, world } = this;
    if (!world.toObject?.(id, floor, spot)) return false;
    copy(out.land, floor);
    let least = Infinity;
    for (const [x, z] of BESIDE) {
      let room = true;
      for (let i = 1; i >= 0 && room; i--) {
        const k = 1 + (i * RIM) / SHORT;
        set(t, spot.x + k * x, spot.y, spot.z + k * z);
        world.fromObject!(id, t, from);
        addScaled(from, from, up, UP);
        room = world.raycast(from, dir, 2 * UP, hit) && hit.objectId === id;
      }
      if (!room) continue;
      sub(t, hit.point, p);
      const far = len(t);
      if (far >= least) continue;
      least = far;
      copy(out.land, hit.point);
    }
    copy(floor, out.land);
    sub(t, floor, p);
    const rise = dot(t, up);
    projectOnPlane(t, t, up);
    const off = normalize(t, t);
    if (off * off + rise * rise > T.goalReach * T.goalReach) return false;
    out.objectId = id;
    out.top = true;
    addScaled(out.land, floor, up, T.standHeight);
    if (rise + T.standHeight < T.haulRise) {
      if (off < SHORT || off > DOWN_FAR) return false;
      this.stage = 'place';
      out.down = true;
      set(out.out, -t.x, -t.y, -t.z);
      addScaled(out.hold, floor, t, 1.2);
      return this.steep(p, v, gravity, T, out, HOPS.length);
    }
    this.stage = 'house';
    // Over the side of it that faces the car; or if that is not free, or the car is right under it, over any other.
    for (let i = 0; i < 5; i++) {
      if (i === 0) {
        if (off < SHORT) continue;
        copy(axis, t);
      } else {
        set(this.probe, i === 1 ? 1 : i === 2 ? -1 : 0, 0, i === 3 ? 1 : i === 4 ? -1 : 0);
        world.fromObject!(id, this.probe, axis);
        set(this.probe, 0, 0, 0);
        world.fromObject!(id, this.probe, from);
        sub(axis, axis, from);
        projectOnPlane(axis, axis, up);
        if (normalize(axis, axis) < 0.5) continue;
      }
      addScaled(from, floor, axis, -OUT_THERE);
      addScaled(from, from, up, -0.25);
      if (!world.raycast(from, axis, OUT_THERE, hit) || hit.objectId !== id) continue;
      set(out.out, -axis.x, -axis.y, -axis.z);
      addScaled(out.hold, hit.point, up, 0.25);
      this.stage = 'place';
      if (this.way(p, v, gravity, T, out)) return true;
    }
    return false;
  }
  private readonly probe = v3();

  /** The same from up there: the hand comes down on the roof by the place, or on the street, and the car after it. */
  private down(p: Vec3, v: Vec3, objectId: number, gravity: number, T: Tuning, out: Haul): boolean {
    const { hit, up, from, dir, t, toIt, floor, ahead, across, contacts } = this;
    projectOnPlane(ahead, t, up);
    const off = len(ahead);
    if (off > DOWN_FAR) return false;
    // (Right over it any side will do, the one it flies to if there is one.)
    if (off < 1) projectOnPlane(ahead, v, up);
    if (normalize(ahead, ahead) < 1e-3) projectOnPlane(ahead, set(ahead, up.y, up.z, up.x), up);
    normalize(ahead, ahead);
    cross(across, up, ahead);
    this.stage = 'house';
    for (const [short, aside] of BY) {
      if (aside === 0 && short > off - 0.5) continue;
      addScaled(from, floor, ahead, -short);
      addScaled(from, from, across, aside);
      addScaled(from, from, up, UP);
      set(dir, -up.x, -up.y, -up.z);
      if (!this.world.raycast(from, dir, 2 * UP, hit) || hit.objectId < 0 !== objectId < 0 || hit.objectId >= OBJECT_IDS.DYNAMIC || hit.surface === 'water' || dot(hit.normal, up) < FLAT) continue;
      addScaled(out.land, hit.point, up, T.standHeight + 0.1);
      const n = this.world.collideSphere(out.land, ROOM, contacts);
      let free = true;
      for (let i = 0; i < n && free; i++) free = contacts[i].objectId >= OBJECT_IDS.DYNAMIC || dot(contacts[i].normal, up) > 0.55;
      if (!free) continue;
      this.stage = 'place';
      sub(toIt, out.land, p);
      projectOnPlane(toIt, toIt, up);
      if (normalize(toIt, toIt) < 1) copy(toIt, ahead);
      set(out.out, -toIt.x, -toIt.y, -toIt.z);
      addScaled(out.hold, hit.point, toIt, 1.2);
      // A roof goes on under the back of the car as well.
      addScaled(from, from, ahead, -RIM);
      if (objectId >= 0 && (!this.world.raycast(from, dir, 2 * UP, hit) || hit.objectId < 0)) continue;
      out.top = out.down = true;
      out.objectId = objectId;
      // (Over the edge of where it is now only to the front of it: that is what it hops for.)
      if (this.steep(p, v, gravity, T, out, aside === 0 ? HOPS.length : 1)) return true;
    }
    return false;
  }

  /** The way down on to it, as straight and as shallow as there is room. */
  private steep(p: Vec3, v: Vec3, gravity: number, T: Tuning, out: Haul, hops: number): boolean {
    const street = this.street(p, T);
    for (let i = 0; i < hops; i++) {
      for (const slope of SLOPES) {
        this.path.lay(p, v, out, street, gravity, T, slope, HOPS[i]);
        if (!this.path.clear(this.world, out, gravity, this.hit, this.contacts)) continue;
        this.bend = slope;
        this.stage = 'way';
        out.on = true;
        return true;
      }
    }
    return false;
  }

  /** The curve up there, bent out from the wall as far as there is room. */
  private way(p: Vec3, v: Vec3, gravity: number, T: Tuning, out: Haul): boolean {
    const street = this.street(p, T);
    for (const bend of BENDS) {
      this.path.lay(p, v, out, street, gravity, T, bend);
      if (!this.path.clear(this.world, out, gravity, this.hit, this.contacts)) continue;
      this.bend = bend;
      this.stage = 'way';
      out.on = true;
      return true;
    }
    return false;
  }

  /** How far from the planet's centre the car is when it stands in the street under `p`. */
  private street(p: Vec3, T: Tuning): number {
    return this.world.groundAt(p, this.ground).radius + T.standHeight;
  }
  private readonly ground = newGroundSample();

  /**
   * What there is to hold on to over the point the thumb is at; by the corner of a house, a step to the side of it: as the
   * walls stand parallel and up does not, straight up from there may be past the corner.
   */
  private over(p: Vec3, T: Tuning, out: Haul): boolean {
    const { t, wall, rise, side } = this;
    let moved = 0;
    for (const shift of SHIFTS) {
      addScaled(wall, wall, side, shift - moved);
      moved = shift;
      // As high as the arm gets from here.
      sub(t, wall, p);
      const beside = dot(t, rise);
      addScaled(t, t, rise, -beside);
      const flat = len(t);
      if (flat < T.haulReach && this.roof(p, Math.sqrt(T.haulReach * T.haulReach - flat * flat) - beside, T, out)) return true;
    }
    return false;
  }

  /** How far out the last way found bends. */
  bend = 1;

  /** The front of the house the thumb is at. */
  private front(p: Vec3, way: Vec3, range: number, out: Haul): boolean {
    const { hit, up, from } = this;
    normalize(up, p);
    for (const eye of EYES) {
      addScaled(from, p, up, eye);
      if (!this.world.raycast(from, way, range, hit) || hit.objectId < 0 || hit.objectId >= OBJECT_IDS.TREES) continue;
      copy(this.wall, hit.point);
      out.objectId = hit.objectId;
      normalize(up, hit.point);
      if (this.faces(hit.normal, out) && dot(out.out, way) < -SQUARE) return true;
      normalize(up, p);
    }
    return false;
  }

  /** The wall with this normal: which way is out of it, up along it, and to a side. False if it is no wall. */
  private faces(normal: Vec3, out: Haul): boolean {
    const { face, rise, side, up } = this;
    projectOnPlane(out.out, normal, up);
    if (Math.abs(dot(normal, up)) > 0.5 || normalize(out.out, out.out) < 0.5) return false;
    copy(face, normal);
    // The walls of a house stand parallel, and on a planet this small up does not: up along the wall is something else.
    projectOnPlane(rise, up, face);
    normalize(rise, rise);
    cross(side, rise, face);
    return true;
  }

  /** The top of that front, or if the arm does not reach that the wall as far up as it does: what to hold on to. */
  private roof(p: Vec3, reach: number, T: Tuning, out: Haul): boolean {
    const { hit, from, dir, rise, face, wall, up } = this;
    set(dir, -rise.x, -rise.y, -rise.z);
    let best = -Infinity;
    let inset = 0;
    for (const deep of INSETS) {
      addScaled(from, wall, face, -deep);
      addScaled(from, from, rise, reach);
      if (!this.world.raycast(from, dir, reach + 1, hit) || hit.objectId < 0 || hit.objectId >= OBJECT_IDS.DYNAMIC || dot(hit.normal, up) < 0.5) continue;
      const high = reach - hit.distance;
      if (high <= best + (best > -Infinity ? STEP : 0)) continue;
      best = high;
      inset = deep;
    }
    sub(this.t, wall, p);
    const above = dot(this.t, rise);
    if (best === -Infinity) {
      // Higher than that: the wall itself.
      if (reach + above < T.haulTall) return false;
      addScaled(from, wall, face, 3);
      addScaled(from, from, rise, reach - 1);
      set(dir, -face.x, -face.y, -face.z);
      if (!this.world.raycast(from, dir, 4, hit) || hit.objectId < 0 || hit.objectId >= OBJECT_IDS.TREES || -dot(hit.normal, dir) < 0.9) return false;
      out.top = false;
      copy(out.hold, hit.point);
      addScaled(out.land, hit.point, rise, -UNDER);
      addScaled(out.land, out.land, face, T.bodyRadius - TOUCH);
      return true;
    }
    if (best + above < T.haulRise) return false;
    // Where exactly it ends, a hand's breadth below the top.
    addScaled(from, wall, face, 2.2);
    addScaled(from, from, rise, best - 0.3);
    set(dir, -face.x, -face.y, -face.z);
    if (this.world.raycast(from, dir, 2.2 + inset + 0.5, hit) && hit.objectId >= 0 && hit.objectId < OBJECT_IDS.DYNAMIC) addScaled(out.hold, hit.point, rise, 0.3);
    else {
      addScaled(out.hold, wall, face, -inset);
      addScaled(out.hold, out.hold, rise, best);
    }
    // Further back than the front down here there may be a parapet of its own: that is the edge then.
    addScaled(from, out.hold, face, -0.15);
    addScaled(from, from, rise, PARAPET);
    set(dir, -rise.x, -rise.y, -rise.z);
    if (this.world.raycast(from, dir, PARAPET - 0.2, hit) && hit.objectId >= 0 && hit.objectId < OBJECT_IDS.DYNAMIC && dot(hit.normal, up) > 0.5) addScaled(out.hold, out.hold, rise, PARAPET - hit.distance);
    out.top = true;
    return true;
  }

  /** Room for the car behind that edge, `first` metres in if there is any; and if somebody is there, `deep` metres in, neither on them nor over their head. */
  private place(out: Haul, T: Tuning, first: number, deep = Infinity): boolean {
    const { hit, from, dir, up, side, contacts } = this;
    normalize(up, out.hold);
    set(dir, -up.x, -up.y, -up.z);
    for (const aside of ASIDE) {
      for (let i = -1; i < DEEP.length; i++) {
        const far = i < 0 ? first : DEEP[i];
        if (aside === 0 ? far > deep - ELBOWS : Math.hypot(aside, far - deep) < ELBOWS) continue;
        addScaled(from, out.hold, out.out, -far);
        addScaled(from, from, side, aside);
        addScaled(from, from, up, UP + 1.5);
        if (!this.world.raycast(from, dir, UP + 1.5 + DOWN, hit) || hit.objectId >= OBJECT_IDS.DYNAMIC || hit.surface === 'ground' || dot(hit.normal, up) < FLAT || hit.distance < 1.5) continue;
        addScaled(out.land, hit.point, up, T.standHeight);
        addScaled(this.t, out.land, up, 0.15);
        const n = this.world.collideSphere(this.t, ROOM, contacts);
        let free = true;
        for (let i = 0; i < n && free; i++) free = contacts[i].objectId >= OBJECT_IDS.DYNAMIC || dot(contacts[i].normal, up) > 0.55;
        if (free) return true;
      }
    }
    return false;
  }
}

