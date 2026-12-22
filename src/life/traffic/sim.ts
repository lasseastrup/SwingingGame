/**
 * How the traffic drives: a small simulation of the vehicles round the hero, twenty ticks a second,
 * along the tracks of `roads.ts`. Engine-free and deterministic: the same calls give the same city.
 *
 * What keeps it moving, in the order it matters:
 * - **Following.** Every car keeps its distance to whatever is in front with the Intelligent Driver
 *   Model: the car ahead (on its track, on the turn and the lane after it), the stop line it may not
 *   cross yet, a person, the hero. The strongest reason to brake wins, and on top of that no car
 *   ever moves closer than a hand's width to the one ahead, whatever the model says.
 * - **Junctions are claimed.** Near the line a car asks for its turn, and gets it when no car whose
 *   turn crosses its own holds one (or that car is far enough off to be driven in front of), and
 *   when there is room for the whole car beyond the junction. The road running through asks first;
 *   whoever has waited longer than their patience asks before everybody, and holds the others off.
 * - **Nobody waits for ever.** A car that cannot get into the road it wanted picks another; one that
 *   has stood still absurdly long is `lost`, and the traffic takes it away when nobody looks.
 *
 * Borrowed from the road generator's own traffic layer (src/vendor/roads/traffic): the following
 * model, claims in a total order with a patience, and never blocking the box. That layer is not used
 * itself: it simulates the whole city's network whatever the hero can see, needs a lane network baked
 * from the road generator's graph, and has no notion of anything on the road but traffic.
 */
import { mulberry32 } from '../../core/rng';
import { LANE, TURN, type Roads, type TurnConflict } from './roads';
import { SPECS, type VehicleSpec } from './specs';

/** Seconds per tick. */
export const TICK = 1 / 20;
/** The stop line's near edge is a metre before the gate, and nobody stops with the bumper on it (m). */
const STOP_BACK = 1.4;
/** Room kept to a standing car ahead (m), and the time gap to a moving one (s). */
const STAND_GAP = 1.7;
const TIME_GAP = 0.95;
/** And behind the hero as much again as the camera needs (m): nobody wants to play a boot lid. */
const CAMERA_ROOM = 6.5;
/** Braking that nobody spills their coffee at, and the most there is (m/s²). */
const COMFORT = 3.2;
const HARDEST = 11;
/** Never closer than this to the car ahead (m). */
const TOUCH = 0.35;
/** How far ahead a driver looks for other cars (m). */
const SIGHT = 40;
/** Seconds at a stop line before a driver insists. */
const PATIENCE = 5;
/** Seconds of standing still before a car counts as lost. */
const LOST = 40;

/** Something on the road that is not traffic: the hero, a cow, a crate, a car knocked out of its lane. */
export interface Hazard {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Radius on the road (m). */
  r: number;
  /** The hero: honked at, swerved round. */
  hero: boolean;
  /** Which way the hero is looked at (unit): whoever stops behind it leaves the camera its place. */
  lx: number;
  ly: number;
  lz: number;
  /** Set to a car's index when it is that car itself (a knocked one), which does not mind itself. */
  car: number;
}

/** A place traffic stays out of for a while. */
export interface Zone {
  x: number;
  y: number;
  z: number;
  r: number;
  left: number;
}

export class Car {
  on = false;
  kind = 0;
  spec: VehicleSpec = SPECS[0];
  halfLength = 1;
  halfWidth = 0.8;
  /** The way: the track it is on, the two after it, the two behind it. */
  cur = -1;
  next = -1;
  after = -1;
  back1 = -1;
  back2 = -1;
  /** Its middle, metres along `cur`; how far it came in the last tick. */
  s = 0;
  ds = 0;
  v = 0;
  a = 0;
  /** Neighbours on the same track, by index. */
  ahead = -1;
  behind = -1;
  /** The turn it has asked for or been given, and one it has not quite left. */
  claim = -1;
  granted = false;
  leaving = -1;
  /** Seconds at the line, asking. */
  waited = 0;
  /** Metres to the right of its track, where it wants to be, and its sideways speed. */
  lat = 0;
  latGoal = 0;
  latV = 0;
  dlat = 0;
  /** A lane it is still half in after changing lanes, or −1. */
  ghost = -1;
  /** How it drives compared with others of its kind, and how soon it honks (s). */
  temper = 1;
  patience = 2;
  /** Seconds stood still; seconds held up by a hazard; seconds till it may honk again. */
  still = 0;
  heldUp = 0;
  hush = 0;
  /** −1 passing a hazard on the left, 1 on the right, 0 not passing. */
  passing = 0;
  passHazard = -1;
  /** Pulled over for this many more seconds, staring. */
  stare = 0;
  /** Out of the traffic's hands (knocked about): stands where it is on its track. */
  frozen = false;
  /** Where it is, planet-local, and which way it faces, at the last tick. */
  x = 0;
  y = 0;
  z = 0;
  hx = 0;
  hy = 0;
  hz = 1;
  /** Counts up with every spawn, so a view can tell a new car from the old one in its slot. */
  life = 0;

  constructor(readonly index: number) {}

  get braking(): boolean {
    return this.a < -0.9 || this.v < 0.25;
  }
}

/** Where a car is: the middle of it on the ground, and unit forward, up and right (forward × up). */
export interface CarPose {
  x: number;
  y: number;
  z: number;
  fx: number;
  fy: number;
  fz: number;
  ux: number;
  uy: number;
  uz: number;
  rx: number;
  ry: number;
  rz: number;
}

export function newPose(): CarPose {
  return { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, ux: 0, uy: 1, uz: 0, rx: -1, ry: 0, rz: 0 };
}

const P = { x: 0, y: 0, z: 0 };
const Q = { x: 0, y: 0, z: 0 };
const near = { d: 0 };

export class TrafficSim {
  readonly cars: Car[] = [];
  count = 0;
  /** What is on the road besides the traffic, written by the owner before a tick. */
  readonly hazards: Hazard[] = [];
  hazardCount = 0;
  readonly zones: Zone[] = [];
  /** Where the traffic is wanted: turns towards it are taken a little more often. */
  readonly heart = { x: 0, y: 0, z: 0 };
  /** Called when a driver loses patience. */
  onHonk: ((car: Car, atHero: boolean) => void) | null = null;
  ticks = 0;

  /** By track: the car farthest along it, and the last one. */
  private readonly head: Int16Array;
  private readonly tail: Int16Array;
  /** By lane: metres of cars on their way into it. */
  private readonly inbound: Float64Array;
  /** By junction: cars that hold a turn there, and cars asking for one this tick. */
  private readonly holders: number[][] = [];
  private readonly asking: number[][] = [];
  private readonly askedNodes: number[] = [];
  private readonly insisting: number[] = [];
  private readonly random: () => number;
  /** The nearest car ahead, as `leader` found it. */
  private gap = Infinity;
  private gapSpeed = 0;

  constructor(
    readonly roads: Roads,
    capacity: number,
    seed: number,
  ) {
    const T = roads.tracks;
    for (let i = 0; i < capacity; i++) this.cars.push(new Car(i));
    this.head = new Int16Array(T.count).fill(-1);
    this.tail = new Int16Array(T.count).fill(-1);
    this.inbound = new Float64Array(T.count);
    for (let i = 0; i < roads.nodes.length; i++) {
      this.holders.push([]);
      this.asking.push([]);
    }
    this.random = mulberry32(seed);
    for (let i = 0; i < 24; i++) this.hazards.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 1, hero: false, lx: 0, ly: 0, lz: 0, car: -1 });
  }

  // -------------------------------------------------------------------------------------------
  // Coming and going

  /** A new car on lane `lane`, its middle `s` metres along; null when there is no room for it. */
  spawn(kind: number, lane: number, s: number, speed = 0.75): Car | null {
    const T = this.roads.tracks;
    const spec = SPECS[kind];
    if (spec.wide && !T.wide[lane]) return null;
    const half = spec.length / 2;
    if (s - half < 0.5 || s + half > T.length[lane] - STOP_BACK - 6) return null;
    const v = T.speed[lane] * spec.pace * speed;
    // Room to the cars either side of it, at both their speeds.
    let ahead = -1;
    let behind = this.head[lane];
    while (behind >= 0 && this.cars[behind].s > s) {
      ahead = behind;
      behind = this.cars[behind].behind;
    }
    if (ahead >= 0) {
      const o = this.cars[ahead];
      if (o.s - o.halfLength - s - half < STAND_GAP + 1 + v * 1.1) return null;
    }
    if (behind >= 0) {
      const o = this.cars[behind];
      if (s - half - o.s - o.halfLength < STAND_GAP + 1 + o.v * 1.3) return null;
    } else if (this.inbound[lane] > 0 && s < 26 + half) return null; // Somebody may be turning into the lane this very moment.
    for (const c of this.cars) if (c.on && c.ghost === lane && Math.abs(c.s - s) < half + c.halfLength + 6) return null;
    const car = this.cars.find((c) => !c.on);
    if (!car) return null;
    car.on = true;
    car.life++;
    car.kind = kind;
    car.spec = spec;
    car.halfLength = half;
    car.halfWidth = spec.width / 2;
    car.cur = lane;
    car.back1 = car.back2 = -1;
    car.s = s;
    car.ds = 0;
    car.v = v;
    car.a = 0;
    car.claim = car.leaving = -1;
    car.granted = false;
    car.waited = 0;
    car.lat = car.latGoal = car.latV = car.dlat = 0;
    car.ghost = -1;
    car.temper = 0.9 + this.random() * 0.22;
    car.patience = 1.2 + this.random() * 2.6;
    car.still = car.heldUp = car.hush = 0;
    car.passing = 0;
    car.passHazard = -1;
    car.stare = 0;
    car.frozen = false;
    this.link(car);
    this.place(car);
    car.next = this.choose(car, lane);
    car.after = T.target[car.next];
    this.count++;
    return car;
  }

  despawn(car: Car): void {
    if (!car.on) return;
    this.unlink(car);
    this.dropClaims(car);
    car.on = false;
    this.count--;
  }

  private link(c: Car): void {
    let ahead = -1;
    let behind = this.head[c.cur];
    while (behind >= 0 && this.cars[behind].s > c.s) {
      ahead = behind;
      behind = this.cars[behind].behind;
    }
    c.ahead = ahead;
    c.behind = behind;
    if (ahead >= 0) this.cars[ahead].behind = c.index;
    else this.head[c.cur] = c.index;
    if (behind >= 0) this.cars[behind].ahead = c.index;
    else this.tail[c.cur] = c.index;
  }

  private unlink(c: Car): void {
    if (c.ahead >= 0) this.cars[c.ahead].behind = c.behind;
    else this.head[c.cur] = c.behind;
    if (c.behind >= 0) this.cars[c.behind].ahead = c.ahead;
    else this.tail[c.cur] = c.ahead;
    c.ahead = c.behind = -1;
  }

  private dropClaims(c: Car): void {
    const T = this.roads.tracks;
    if (c.claim >= 0 && c.granted) {
      this.release(c, c.claim);
      this.arrive(c, T.target[c.claim]);
    }
    c.claim = -1;
    c.granted = false;
    if (c.leaving >= 0) this.release(c, c.leaving);
    c.leaving = -1;
  }

  /** The car is in the lane it was on its way to (or will never be): no longer counted as inbound. */
  private arrive(c: Car, lane: number): void {
    const left = this.inbound[lane] - c.spec.length - 2;
    // Sums of lengths taken off in another order leave crumbs; a crumb is not a car.
    this.inbound[lane] = left > 0.5 ? left : 0;
  }

  private release(c: Car, turn: number): void {
    const list = this.holders[this.roads.tracks.node[turn]];
    const i = list.indexOf(c.index);
    if (i < 0) return;
    list[i] = list[list.length - 1];
    list.length--;
  }

  /** Which turn to take at the end of `lane`; not `not`, if there is another. */
  private choose(c: Car, lane: number, not = -1): number {
    const exits = this.roads.tracks.exits[lane];
    let sum = 0;
    for (const x of exits) sum += this.appeal(c, x, not);
    let r = this.random() * sum;
    for (const x of exits) {
      const w = this.appeal(c, x, not);
      r -= w;
      if (w > 0 && r <= 0) return x;
    }
    // Nothing suits: the only way on is the one to avoid.
    for (const x of exits) if (!c.spec.wide || this.roads.tracks.wide[x]) return x;
    return exits[0];
  }

  private appeal(c: Car, x: number, not: number): number {
    const T = this.roads.tracks;
    if (x === not || (c.spec.wide && !T.wide[x])) return 0;
    let w = T.bend[x] === 0 ? 3 : 1.2;
    const to = T.target[x];
    const e = T.first[to] + T.points[to] - 1;
    const h = this.heart;
    const there = (T.x[e] - h.x) ** 2 + (T.y[e] - h.y) ** 2 + (T.z[e] - h.z) ** 2;
    const here = (c.x - h.x) ** 2 + (c.y - h.y) ** 2 + (c.z - h.z) ** 2;
    // Towards the middle of things rather than out of the picture.
    if (there < here) w *= 1.6;
    for (const z of this.zones) if ((T.x[e] - z.x) ** 2 + (T.y[e] - z.y) ** 2 + (T.z[e] - z.z) ** 2 < z.r * z.r) w *= 0.05;
    return w;
  }

  // -------------------------------------------------------------------------------------------
  // A tick

  tick(): void {
    this.ticks++;
    for (let i = this.zones.length - 1; i >= 0; i--) if ((this.zones[i].left -= TICK) <= 0) this.zones.splice(i, 1);
    this.ask();
    this.grant();
    for (const c of this.cars) if (c.on && !c.frozen) this.think(c);
    for (const c of this.cars) {
      if (!c.on) continue;
      if (c.frozen) c.v = c.a = c.ds = c.dlat = 0;
      else this.move(c);
    }
  }

  /** Cars near a stop line ask for their turn. */
  private ask(): void {
    const T = this.roads.tracks;
    for (const n of this.askedNodes) this.asking[n].length = 0;
    this.askedNodes.length = 0;
    for (const c of this.cars) {
      if (!c.on || c.frozen || c.granted || T.kind[c.cur] !== LANE) continue;
      const d = T.length[c.cur] - STOP_BACK - c.s - c.halfLength;
      // The road that runs through asks in time not to brake; the others come up to the line first.
      const from = T.major[c.cur] ? 4 + c.v * 0.5 + (c.v * c.v) / (2 * 2.8) : 3 + (c.v * c.v) / (2 * 2.6);
      if (d > from) {
        c.waited = 0;
        continue;
      }
      // Only the first in the queue: the others could not go anyway.
      if (c.ahead >= 0) continue;
      c.claim = c.next;
      c.waited += TICK;
      const node = T.node[c.cur];
      const list = this.asking[node];
      if (list.length === 0) this.askedNodes.push(node);
      list.push(c.index);
    }
  }

  private rank(c: Car): number {
    const T = this.roads.tracks;
    return (T.major[c.cur] ? 100 : 0) + (c.waited > PATIENCE ? 200 : 0) + Math.min(c.waited, 90) + (T.bend[c.next] < 0 ? -2 : 0) - c.index * 1e-4;
  }

  private grant(): void {
    const T = this.roads.tracks;
    for (const node of this.askedNodes) {
      const list = this.asking[node];
      // Highest rank first; the lists are a handful long.
      for (let i = 1; i < list.length; i++) {
        const v = list[i];
        const r = this.rank(this.cars[v]);
        let j = i - 1;
        while (j >= 0 && this.rank(this.cars[list[j]]) < r) {
          list[j + 1] = list[j];
          j--;
        }
        list[j + 1] = v;
      }
      this.insisting.length = 0;
      for (const i of list) {
        const c = this.cars[i];
        const turn = c.claim;
        if (!this.roomBeyond(c, turn)) {
          // The road it wants is full. Another may not be.
          if (c.waited > 6 && Math.floor(c.waited / TICK) % 60 === 0) this.reroute(c);
          continue;
        }
        let free = true;
        for (const g of this.holders[node]) {
          if (g !== i && !this.passable(c, turn, this.cars[g])) {
            free = false;
            break;
          }
        }
        for (const other of this.insisting) if (free && this.meeting(turn, other)) free = false;
        if (!free) {
          if (c.waited > PATIENCE) this.insisting.push(turn);
          continue;
        }
        c.granted = true;
        this.holders[node].push(i);
        this.inbound[T.target[turn]] += c.spec.length + 2;
      }
    }
  }

  /** Where turn `a` shares ground with turn `b`, or null. */
  private meeting(a: number, b: number): TurnConflict | null {
    for (const k of this.roads.conflictsOf(a)) if (k.other === b) return k;
    return null;
  }

  /** How far the car's back is along `turn` (negative: not there yet; past its length: beyond it). */
  private backAlong(c: Car, turn: number): number {
    const T = this.roads.tracks;
    const back = c.s - c.halfLength;
    if (c.cur === turn) return back;
    if (c.back1 === turn) return T.length[turn] + back;
    if (c.back2 === turn) return T.length[turn] + T.length[c.back1] + back;
    return back - T.length[c.cur];
  }

  /** Whether `c` may take `turn` though `g` holds one: theirs do not cross, or not at the same time. */
  private passable(c: Car, turn: number, g: Car): boolean {
    const T = this.roads.tracks;
    for (let round = 0; round < 2; round++) {
      const theirs = round === 0 ? (g.granted ? g.claim : -1) : g.leaving;
      if (theirs < 0 || T.node[theirs] !== T.node[turn] || T.source[theirs] === T.source[turn]) continue;
      const mine = this.meeting(turn, theirs);
      const its = this.meeting(theirs, turn);
      if (!mine || !its) continue;
      const back = this.backAlong(g, theirs);
      if (back > its.clear) continue;
      if (!g.frozen) {
        // On its way out: gone from the shared ground before this one gets there.
        const line = T.length[c.cur] - c.s;
        const gone = (its.clear - back) / Math.max(g.v, 0.4);
        if (gone + 0.35 < this.timeTo(c, turn, line - c.halfLength + mine.from)) continue;
        // Far enough off to go in front of: it arrives a good second after this one is through.
        const way = its.from - back - 2 * g.halfLength;
        if (way > 8 && way / Math.max(g.v, T.speed[g.cur] * 0.8, 3) > this.timeTo(c, turn, line + mine.clear + c.halfLength) + 1.3) continue;
      }
      return false;
    }
    return true;
  }

  /** Seconds the car needs for the next `d` metres if it goes now, at the pace its turn allows. */
  private timeTo(c: Car, turn: number, d: number): number {
    const a = c.spec.accel * 0.85;
    const top = Math.max(this.roads.tracks.speed[turn], c.v);
    const reach = (top * top - c.v * c.v) / (2 * a);
    return d <= reach ? (Math.sqrt(c.v * c.v + 2 * a * Math.max(0, d)) - c.v) / a : (top - c.v) / a + (d - reach) / top;
  }

  /** Whether the lane beyond has room for the whole car, those already on their way into it counted. */
  private roomBeyond(c: Car, turn: number): boolean {
    const T = this.roads.tracks;
    const lane = T.target[turn];
    const need = c.spec.length + 2;
    const last = this.tail[lane];
    if (last < 0) return this.inbound[lane] === 0 || T.length[lane] - this.inbound[lane] > need;
    const o = this.cars[last];
    // Behind something that is moving off there will be room by the time it is needed.
    const free = o.s - o.halfLength + (o.frozen ? 0 : Math.min(o.v, 8) * 1.2);
    return free - this.inbound[lane] > need;
  }

  /** Another way at the end of the lane, if there is one. */
  private reroute(c: Car): void {
    const T = this.roads.tracks;
    if (c.granted || T.kind[c.cur] !== LANE) return;
    c.next = this.choose(c, c.cur, c.next);
    c.after = T.target[c.next];
    c.claim = -1;
  }

  /** How strongly something `gap` metres ahead moving at `v` pulls on the brake, or `best` if that is more. */
  private brake(c: Car, gap: number, v: number, best: number): number {
    const dv = c.v - v;
    const want = STAND_GAP + Math.max(0, c.v * TIME_GAP + (c.v * dv) / (2 * Math.sqrt(c.spec.accel * COMFORT)));
    const k = want / Math.max(gap, 0.05);
    return Math.max(best, k * k);
  }

  private think(c: Car): void {
    const T = this.roads.tracks;
    const len = T.length[c.cur];
    const front = c.s + c.halfLength;
    const lane = T.kind[c.cur] === LANE;
    const own = c.spec.pace * c.temper;
    let cruise = lane ? T.speed[c.cur] * own : Math.min(T.speed[c.cur], 12 * own);
    // Slow for the turn to come in good time, and for the one after a short lane.
    const toNext = Math.max(0, len - front);
    const vn = lane ? T.speed[c.next] : T.speed[c.next] * own;
    if (vn < cruise) cruise = Math.min(cruise, Math.sqrt(vn * vn + 4.8 * toNext));
    const va = T.speed[c.after];
    if (!lane && va < cruise) cruise = Math.min(cruise, Math.sqrt(va * va + 4.8 * (toNext + T.length[c.next])));

    let pull = 0;
    this.leader(c, front, len);
    const leadGap = this.gap;
    const leadSpeed = this.gapSpeed;
    if (leadGap < Infinity) pull = this.brake(c, leadGap, leadSpeed, pull);
    if (c.granted) pull = this.watchBox(c, front, pull);
    else if (lane && len - front < 46) pull = this.brake(c, Math.max(0, len - STOP_BACK - front) + STAND_GAP - 0.2, 0, pull);
    pull = this.minded(c, front, len, pull);
    if (c.passing !== 0) cruise = Math.min(cruise, 2.6);
    for (const z of this.zones) pull = this.keepOut(c, z, pull);

    if (c.stare > 0) {
      c.stare -= TICK;
      // Pulled over to stare, but never in a junction or with the tail in one.
      if (lane && c.s > c.halfLength + 1 && c.s < len - c.halfLength - 3) {
        cruise = 0;
        c.latGoal = Math.min(0.45, this.sideRoom(c, 1));
      }
    } else if (c.passing === 0) c.latGoal = 0;
    // `minded` may just have asked for a dodge.
    if (this.dodge !== 0) c.latGoal = this.dodge;

    let a: number;
    if (cruise < 0.05) a = -Math.min(HARDEST, 1.2 + c.v * 0.9);
    else {
      const r = c.v / cruise;
      a = c.spec.accel * (1 - r * r * r * r - pull);
      // Over the speed the road is driven at: ease off, do not slam.
      if (r > 1 && pull < 0.5) a = Math.max(a, -2.8);
    }
    a = Math.max(-HARDEST, Math.min(c.spec.accel, a));
    // The wall nobody drives through: the last hand's width to the car ahead.
    let v = Math.max(0, c.v + a * TICK);
    if (v * TICK > leadGap - TOUCH) v = Math.max(0, (leadGap - TOUCH) / TICK);
    c.a = (v - c.v) / TICK;
    c.v = v;

    if (c.v < 0.25) c.still += TICK;
    else c.still = Math.max(0, c.still - 2 * TICK);
    if (c.hush > 0) c.hush -= TICK;
    if (lane && T.beside[c.cur] >= 0 && c.latGoal === 0 && c.lat === 0 && c.ghost < 0 && c.stare <= 0) this.maybeChangeLane(c, front, len, leadGap, leadSpeed, cruise);
  }

  /** The nearest car ahead on the way, into `gap` and `gapSpeed`. */
  private leader(c: Car, front: number, len: number): void {
    const T = this.roads.tracks;
    this.gap = Infinity;
    this.gapSpeed = 0;
    const lane = T.kind[c.cur] === LANE;
    if (c.ahead >= 0) this.see(this.cars[c.ahead], this.cars[c.ahead].s, front);
    else if (len - front < SIGHT || !lane) {
      if (lane) {
        for (const x of T.exits[c.cur]) {
          const t = this.tail[x];
          // The one on this car's own turn, and any that turned off another way with its back still in the lane.
          if (t >= 0 && (x === c.next || this.cars[t].s - this.cars[t].halfLength < this.roads.partsAt(c.next, x))) this.see(this.cars[t], len + this.cars[t].s, front);
        }
      } else {
        // On the turn already, and somebody ahead is still parting from it.
        for (const x of T.exits[T.source[c.cur]]) {
          if (x === c.cur) continue;
          const t = this.tail[x];
          if (t < 0) continue;
          const o = this.cars[t];
          if (o.s > c.s && o.s - o.halfLength < this.roads.partsAt(c.cur, x)) this.see(o, o.s, front);
        }
        const t = this.tail[c.next];
        if (t >= 0) this.see(this.cars[t], len + this.cars[t].s, front);
      }
      const l2 = len + T.length[c.next];
      const t = this.tail[c.after];
      if (this.gap === Infinity && t >= 0 && l2 - front < SIGHT) this.see(this.cars[t], l2 + this.cars[t].s, front);
    }
    // Somebody changing lanes is in both for a moment.
    if (lane && T.beside[c.cur] >= 0) for (const o of this.cars) if (o.on && o.ghost === c.cur && o.s > c.s && o !== c) this.see(o, o.s, front);
  }

  private see(o: Car, at: number, front: number): void {
    const g = at - o.halfLength - front;
    if (g >= this.gap) return;
    this.gap = g;
    this.gapSpeed = o.v;
  }

  /**
   * With a turn in hand, still not into whoever is in the way. Turns that cross may both be granted
   * when one car will be through before the other arrives; that was a guess, and one of them may be
   * slower than it looked. So all the way in, the two agree on who is first (whoever is on the shared
   * ground, or gets there first), and the second slows down for as long as it would arrive too early.
   */
  private watchBox(c: Car, front: number, pull: number): number {
    const T = this.roads.tracks;
    const turn = c.claim;
    const holders = this.holders[T.node[turn]];
    if (holders.length < 2) return pull;
    const mine = c.cur === turn ? front : front - T.length[c.cur];
    for (const k of this.roads.conflictsOf(turn)) {
      const d = k.from - mine;
      if (d < 0 || d > 40) continue;
      for (const g of holders) {
        if (g === c.index) continue;
        const o = this.cars[g];
        const theirs = o.granted && o.claim === k.other ? o.claim : o.leaving === k.other ? o.leaving : -1;
        if (theirs < 0) continue;
        const its = this.meeting(theirs, turn);
        if (!its) continue;
        const back = this.backAlong(o, theirs);
        if (back > its.clear) continue;
        const left = its.from - back - 2 * o.halfLength;
        const eta = this.timeTo(c, turn, d);
        if (left > 0.3) {
          const its1 = this.timeTo(o, theirs, left);
          if (eta < its1 || (eta === its1 && c.index < o.index)) continue;
        }
        const gone = o.frozen ? Infinity : this.timeTo(o, theirs, its.clear - back);
        if (eta > gone + 0.3) continue;
        pull = this.brake(c, d + STAND_GAP - 0.6, 0, pull);
      }
    }
    return pull;
  }

  /** How far it can move to one side (1 right, −1 left) of its track without meeting a kerb, a parked car or the next lane (m). */
  private sideRoom(c: Car, side: number): number {
    const T = this.roads.tracks;
    if (T.kind[c.cur] !== LANE) return 0.8;
    const e = this.roads.edges[T.edge[c.cur]];
    const parked = e.ahead.includes(c.cur) ? e.parkRight : e.parkLeft;
    if (side < 0) return e.cls === 'boulevard' || T.lane[c.cur] === 1 ? 0.7 : 3.1;
    if (T.beside[c.cur] >= 0 && T.lane[c.cur] === 0) return 0.7;
    // From the lane's centre to the kerb (or the parked cars half on it).
    const kerb = e.cls === 'street' ? (parked ? 1.25 : 2.2) : e.cls === 'lane' ? 1.8 : parked ? 3.4 : 2.1;
    return Math.max(0, kerb - c.halfWidth);
  }

  /** Where `minded` wants the car right now to get out of the hero's way (m to the right), 0 for nowhere. */
  private dodge = 0;

  /** The hero, a cow, a crate: stopped for, honked at and, after a while, driven round. */
  private minded(c: Car, front: number, len: number, pull: number): number {
    const T = this.roads.tracks;
    let blocked = false;
    this.dodge = 0;
    for (let i = 0; i < this.hazardCount; i++) {
      const h = this.hazards[i];
      if (h.car === c.index) continue;
      const dx = h.x - c.x, dy = h.y - c.y, dz = h.z - c.z;
      const reach = 26 + c.halfLength;
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      if (dx * c.hx + dy * c.hy + dz * c.hz < -c.halfLength - h.r - 0.4) {
        // Behind it: past, and back to its own side.
        if (c.passHazard === i) c.passing = 0;
        continue;
      }
      // Where on the way it is, and how far to the side of it.
      let track = c.cur;
      let at = T.nearest(track, h.x, h.y, h.z, near);
      let d = near.d;
      let along = at;
      if (at > len - 0.5 || d > 4) {
        const s2 = T.nearest(c.next, h.x, h.y, h.z, near);
        if (near.d < d) {
          d = near.d;
          track = c.next;
          at = s2;
          along = len + s2;
        }
      }
      if (d > 5) continue;
      T.at(track, at, P);
      T.heading(track, at, Q);
      const l = 1 / Math.sqrt(P.x * P.x + P.y * P.y + P.z * P.z);
      const ux = P.x * l, uy = P.y * l, uz = P.z * l;
      // Right = forward × up.
      const side = (h.x - P.x) * (Q.y * uz - Q.z * uy) + (h.y - P.y) * (Q.z * ux - Q.x * uz) + (h.z - P.z) * (Q.x * uy - Q.y * ux);
      const clear = c.halfWidth + h.r + 0.22;
      const speed = h.vx * Q.x + h.vy * Q.y + h.vz * Q.z;
      const round = c.passing !== 0 && c.passHazard === i;
      const room = h.hero && !round && c.hx * h.lx + c.hy * h.ly + c.hz * h.lz > 0.3 ? CAMERA_ROOM : 0;
      const gap = along - h.r - front - room;
      if (Math.abs(side - c.lat) < clear && gap > -c.halfLength * 2) {
        const closing = c.v - speed;
        if (gap < 7 || gap < 3 + closing * 1.6) blocked = true;
        if (round) {
          // On the way round it: crawl while the way is not yet clear, stop short of touching.
          c.latGoal = side + c.passing * (clear + 0.12);
          if (gap < 0.5) pull = this.brake(c, Math.max(0.05, gap), 0, pull);
          else c.v = Math.min(c.v, 1.5);
        } else pull = this.brake(c, gap + 0.2, Math.max(0, speed), pull);
        // Coming at it fast: out of the way, as far as there is room.
        if (h.hero && c.passing === 0 && closing > 7 && gap < closing * 1.1) {
          const s = side >= c.lat ? -1 : 1;
          this.dodge = s * Math.min(1.1, this.sideRoom(c, s));
          if (c.hush <= 0) {
            c.hush = 2.5 + c.patience;
            this.onHonk?.(c, true);
          }
        }
        if (blocked && c.v < 1.2) {
          c.heldUp += TICK;
          if (c.heldUp > c.patience && c.hush <= 0) {
            c.hush = 2 + c.patience * 1.6;
            this.onHonk?.(c, h.hero);
          }
          if (c.heldUp > c.patience + 1.4 && c.passing === 0 && Math.abs(speed) < 1.5) this.goRound(c, i, side, clear + 0.12);
        }
      } else if (round) c.latGoal = side + c.passing * (clear + 0.12); // Level with it: keep the distance.
    }
    if (!blocked) c.heldUp = Math.max(0, c.heldUp - TICK);
    if (c.passing !== 0) {
      const h = c.passHazard < this.hazardCount ? this.hazards[c.passHazard] : null;
      if (!h || (h.x - c.x) ** 2 + (h.y - c.y) ** 2 + (h.z - c.z) ** 2 > (c.halfLength + 9) ** 2) c.passing = 0;
    }
    return pull;
  }

  private goRound(c: Car, hazard: number, side: number, clear: number): void {
    const right = side + clear;
    const left = side - clear;
    const canRight = right <= this.sideRoom(c, 1);
    let canLeft = -left <= this.sideRoom(c, -1);
    // Over the middle of the road only when nobody is coming.
    if (canLeft && left < -0.5) {
      for (const o of this.cars) {
        if (!o.on || o === c) continue;
        const dx = o.x - c.x, dy = o.y - c.y, dz = o.z - c.z;
        const f = dx * c.hx + dy * c.hy + dz * c.hz;
        if (f > -4 && f < 34 && dx * dx + dy * dy + dz * dz < 36 * 36 && o.hx * c.hx + o.hy * c.hy + o.hz * c.hz < -0.5) canLeft = false;
      }
    }
    if (!canRight && !canLeft) return;
    c.passing = !canLeft || (canRight && Math.abs(right - c.lat) < Math.abs(left - c.lat)) ? 1 : -1;
    c.passHazard = hazard;
  }

  /** Stops before a place traffic is kept out of; a car inside drives on out. */
  private keepOut(c: Car, z: Zone, pull: number): number {
    const d2 = (c.x - z.x) ** 2 + (c.y - z.y) ** 2 + (c.z - z.z) ** 2;
    if (d2 < z.r * z.r || d2 > (z.r + c.halfLength + 32) ** 2) return pull;
    for (let d = 1; d < 30; d += 3) {
      this.along(c, c.s + c.halfLength + d, P);
      if ((P.x - z.x) ** 2 + (P.y - z.y) ** 2 + (P.z - z.z) ** 2 < z.r * z.r) {
        // Already in the junction before it: clear that first.
        if (this.roads.tracks.kind[c.cur] === TURN && d > 3) return pull;
        return this.brake(c, d, 0, pull);
      }
    }
    return pull;
  }

  /** On a road with two lanes: past a dawdler, or round somebody standing. */
  private maybeChangeLane(c: Car, front: number, len: number, gap: number, speed: number, cruise: number): void {
    if ((this.ticks + c.index * 7) % 10 !== 0) return;
    // Worth it only right behind somebody much slower, and only once down to their pace.
    if (gap > 22 || speed > cruise * 0.62 || c.v > speed + 3) return;
    if (c.s < c.halfLength + 6 || len - front < 30 || c.granted || c.spec.length > 9) return;
    const T = this.roads.tracks;
    const other = T.beside[c.cur];
    const s = (c.s * T.length[other]) / len;
    let ahead = -1;
    let behind = this.head[other];
    while (behind >= 0 && this.cars[behind].s > s) {
      ahead = behind;
      behind = this.cars[behind].behind;
    }
    if (ahead >= 0) {
      const o = this.cars[ahead];
      if (o.s - o.halfLength - s - c.halfLength < 7 + c.v * 0.5 || o.v < speed + 1) return;
    }
    if (behind >= 0) {
      const o = this.cars[behind];
      if (s - c.halfLength - o.s - o.halfLength < 5 + o.v * 1.4) return;
    } else if (this.inbound[other] > 0 && s < 30) return;
    for (const o of this.cars) if (o.on && o.ghost >= 0 && (o.ghost === other || o.cur === other) && Math.abs(o.s - s) < 16) return;
    T.at(c.cur, c.s, P);
    T.at(other, s, Q);
    const apart = Math.sqrt((P.x - Q.x) ** 2 + (P.y - Q.y) ** 2 + (P.z - Q.z) ** 2);
    this.unlink(c);
    c.ghost = c.cur;
    c.cur = other;
    c.s = s;
    // It is still where it was: to the right of its new track when that is the inner one.
    c.lat = T.lane[other] === 0 ? apart : -apart;
    c.claim = -1;
    this.link(c);
    c.next = this.choose(c, other);
    c.after = T.target[c.next];
  }

  private move(c: Car): void {
    const T = this.roads.tracks;
    c.ds = c.v * TICK;
    c.s += c.ds;
    // Sideways only as it rolls.
    const reach = Math.min(1.7, 0.12 + c.v * 0.42);
    const want = Math.max(-reach, Math.min(reach, (c.latGoal - c.lat) * 2.2));
    c.latV += Math.max(-0.45, Math.min(0.45, want - c.latV));
    c.dlat = c.latV * TICK;
    c.lat += c.dlat;
    if (Math.abs(c.lat - c.latGoal) < 0.012 && Math.abs(c.latV) < 0.1) {
      c.lat = c.latGoal;
      c.latV = 0;
    }
    if (c.ghost >= 0 && Math.abs(c.lat) < 0.8) c.ghost = -1;
    while (c.s >= T.length[c.cur]) {
      this.unlink(c);
      c.s -= T.length[c.cur];
      c.back2 = c.back1;
      c.back1 = c.cur;
      c.cur = c.next;
      c.next = c.after;
      c.ghost = -1;
      if (T.kind[c.cur] === TURN) c.after = this.choose(c, c.next);
      else {
        c.after = T.target[c.next];
        this.arrive(c, c.cur);
        // Through the junction but for its back, which `leaving` still answers for.
        if (c.leaving >= 0) this.release(c, c.leaving);
        c.leaving = c.granted ? c.claim : -1;
        c.claim = -1;
        c.granted = false;
        c.waited = 0;
      }
      this.link(c);
    }
    if (c.leaving >= 0 && this.backAlong(c, c.leaving) > T.length[c.leaving] + 0.3) {
      this.release(c, c.leaving);
      c.leaving = -1;
    }
    if (c.still > 14 && c.heldUp <= 0 && Math.floor(c.still / TICK) % 100 === 0) this.reroute(c);
    this.place(c);
  }

  /** Whether it has stood about so long that the city should quietly take it away. */
  isLost(c: Car): boolean {
    return c.still > LOST;
  }

  private place(c: Car): void {
    const T = this.roads.tracks;
    T.at(c.cur, c.s, P);
    T.heading(c.cur, c.s, Q);
    c.x = P.x;
    c.y = P.y;
    c.z = P.z;
    c.hx = Q.x;
    c.hy = Q.y;
    c.hz = Q.z;
  }

  // -------------------------------------------------------------------------------------------
  // Where a car is

  /** The point `x` metres along the car's way, measured from the start of the track it is on. */
  along(c: Car, x: number, out: { x: number; y: number; z: number }): void {
    const T = this.roads.tracks;
    let t = c.cur;
    if (x > T.length[t]) {
      x -= T.length[t];
      t = c.next;
      if (x > T.length[t]) {
        x -= T.length[t];
        t = c.after;
      }
    } else if (x < 0 && c.back1 >= 0) {
      t = c.back1;
      x += T.length[t];
      if (x < 0 && c.back2 >= 0) {
        t = c.back2;
        x += T.length[t];
      }
    }
    T.at(t, x, out);
  }

  /**
   * The car's place between the last tick and the one before (`alpha` 1: the last tick), standing on
   * its two axles, both on the track: so a bus swings its tail through a corner as a bus does.
   */
  pose(c: Car, alpha: number, out: CarPose): void {
    const s = c.s - c.ds * (1 - alpha);
    const lat = c.lat - c.dlat * (1 - alpha);
    this.along(c, s + c.spec.front, P);
    this.along(c, s - c.spec.rear, Q);
    let fx = P.x - Q.x, fy = P.y - Q.y, fz = P.z - Q.z;
    // The middle of the car is between the axles in proportion.
    const k = c.spec.rear / (c.spec.front + c.spec.rear);
    let x = Q.x + fx * k, y = Q.y + fy * k, z = Q.z + fz * k;
    let l = 1 / Math.sqrt(x * x + y * y + z * z);
    const ux = x * l, uy = y * l, uz = z * l;
    // Forward, square to up.
    let d = fx * ux + fy * uy + fz * uz;
    fx -= ux * d;
    fy -= uy * d;
    fz -= uz * d;
    l = 1 / (Math.sqrt(fx * fx + fy * fy + fz * fz) || 1);
    fx *= l;
    fy *= l;
    fz *= l;
    let rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;
    x += rx * lat;
    y += ry * lat;
    z += rz * lat;
    // Nose where it is going while it moves across.
    d = c.v > 0.05 ? Math.max(-0.5, Math.min(0.5, c.latV / Math.max(c.v, 1.6))) : 0;
    if (d !== 0) {
      fx += rx * d;
      fy += ry * d;
      fz += rz * d;
      l = 1 / Math.sqrt(1 + d * d);
      fx *= l;
      fy *= l;
      fz *= l;
      rx = fy * uz - fz * uy;
      ry = fz * ux - fx * uz;
      rz = fx * uy - fy * ux;
    }
    out.x = x;
    out.y = y;
    out.z = z;
    out.fx = fx;
    out.fy = fy;
    out.fz = fz;
    out.ux = ux;
    out.uy = uy;
    out.uz = uz;
    out.rx = rx;
    out.ry = ry;
    out.rz = rz;
  }

  /** Which way it indicates: −1 left, 1 right, 0 not. */
  indicating(c: Car): number {
    const T = this.roads.tracks;
    if (c.passing !== 0) return c.passing;
    if (T.kind[c.cur] === TURN) return T.bend[c.cur];
    return T.length[c.cur] - c.s < 32 ? T.bend[c.next] : 0;
  }
}
