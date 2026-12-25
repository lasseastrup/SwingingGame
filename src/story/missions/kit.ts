/**
 * What several missions do: open on whoever asked, slam the title over the car, stand somebody on
 * something that moves, wait for something to be handed over.
 */
import type { Point2, StreetLine } from '../../contracts/city';
import type { DynamicBody } from '../../contracts/life';
import type { Actor, CarryId, PromptView } from '../../contracts/story';
import type { Vec3 } from '../../contracts/world';
import { addScaled, copy, cross, len, normalize, projectOnPlane, scale, v3 } from '../../sim/vec';
import { GROUND_RADIUS } from '../../world/chart';
import { chartLength, pointAlong } from '../../world/content/route';
import { around, beside, type AroundOptions } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Places, Spot, Stretch } from '../places';
import type { Ride } from '../ride';
import type { Stage } from '../stage';

/** In front of somebody who stands at `s`, turned to them: where the car stops for a talk. */
export function facing(k: Stage, s: Spot, distance = 4.8, aside = 0): Spot {
  const p = beside(s.point, s.ahead, distance, 0, aside, v3());
  const d = { x: s.point.x - p.x, y: s.point.y - p.y, z: s.point.z - p.z };
  normalize(d, d);
  return k.places.floor(p, d);
}

/** Whoever asked is there (also when the mission was picked from the map), and so is the car. */
export function meet(k: Stage, m: Mission, giver: Actor | null, distance = 4.8): { a: Actor; at: Spot } {
  const at = m.where(k.places);
  const a = giver ?? k.actor(m.giver.who, at, m.giver.options);
  a.mark(null);
  a.place(at.point, at.ahead);
  k.hero.place(facing(k, at, distance));
  return { a, at };
}

/** The title, over the car looking its best. */
export function* titleShot(k: Stage, m: Mission, o: Partial<AroundOptions> = {}): Flow {
  k.camera.cut(around(k.hero.at, k.hero.ahead, { distance: 8.4, distanceTo: 6.4, yaw: -34, yawTo: -20, pitch: 3, fov: 36, lift: 0.5, seconds: 4, ...o }));
  yield* titleOf(k, m);
}

/** Its title, over whatever is in the picture. */
export function* titleOf(k: Stage, m: Mission): Flow {
  yield* k.title({ lead: m.title.lead, word: m.title.word, colour: m.title.colour, finePrint: m.title.finePrint, kicker: `Mission ${m.number}` }, m.title.line);
}

/** About where somebody would catch something. */
export function chest(a: Actor, out: Vec3): Vec3 {
  const feet = a.position(v3());
  a.head(out);
  out.x += (feet.x - out.x) * 0.35;
  out.y += (feet.y - out.y) * 0.35;
  out.z += (feet.z - out.z) * 0.35;
  return out;
}

/** Somebody stands on the roof of something that moves, wherever it goes. */
export function aboard(k: Stage, a: Actor, r: Ride, back = 0): void {
  const p = v3();
  const f = v3();
  const follow = () => {
    r.roof(p);
    r.heading(f);
    addScaled(p, p, f, -back);
    a.place(p, f);
  };
  follow();
  k.each(follow);
}

/** How to get up to what is marked, however high it is (DESIGN §3.12). */
export const UP_TO_IT: PromptView = { button: 'hand', action: 'hold', text: 'Point at the marker and hold HAND' };

/** Hand something over: a marker, somebody waving, a throw that lands. Until it is theirs. */
export function* deliver(k: Stage, a: Actor, o: { item: CarryId; label?: string; reach?: number; ready?: () => boolean }): Flow<{ distance: number; flying: boolean }> {
  return yield* k.part(function* (k) {
    const p = v3();
    let got: { distance: number; flying: boolean } | null = null;
    const ready = o.ready ?? (() => k.play.carry.item === o.item);
    k.marker(() => a.head(p), { kind: 'person', label: o.label, hidden: () => !ready() });
    a.play('wave');
    k.catcher({
      item: o.item,
      reach: o.reach ?? 18,
      at(out) {
        if (got) return false;
        chest(a, out);
        return true;
      },
      caught: (distance, flying) => void (got = { distance, flying }),
    });
    yield* k.until(() => got !== null);
    a.play('cheer', 2.6);
    return got!;
  });
}

/** The nearest bit of road to a point, for something to pull up at. */
export function roadside(p: Places, near: Vec3): { street: Stretch; along: number } {
  const [x, z] = p.chart(near);
  const street = p.stretch([x, z], 36, { turn: 2 });
  return { street, along: 18 };
}

/** The unit vector straight up at a point. */
export function upAt(p: Vec3, out: Vec3 = v3()): Vec3 {
  return scale(out, p, 1 / len(p));
}

/**
 * The city's hour at which it is `hour` by the sun at a place: on a planet this size it gets late a
 * good deal sooner at the eastern end of town.
 */
export function hourAt(s: Pick<Spot, 'x'>, hour: number): number {
  return hour - (2 * Math.atan(s.x / (2 * GROUND_RADIUS)) * 12) / Math.PI;
}

/** A direction in the sky: `degrees` above the horizon of `p`, over whatever lies `toward` there. */
export function skyward(p: Vec3, toward: Vec3, degrees: number): Vec3 {
  const up = upAt(p);
  const out = projectOnPlane(v3(), toward, up);
  normalize(out, out);
  const a = (degrees * Math.PI) / 180;
  scale(out, out, Math.cos(a));
  return addScaled(out, out, up, Math.sin(a));
}

/** A point `height` metres above another. */
export function above(p: Vec3, height: number, out: Vec3 = v3()): Vec3 {
  copy(out, p);
  return addScaled(out, out, upAt(p), height);
}

/**
 * The right-hand lane of a street as a road for a ride, `metres` long from the point nearest `near`.
 * Round and round when the street is a ring.
 */
export function laneOf(street: StreetLine, near: Point2, metres: number, right = Math.min(3.2, street.width * 0.25)): Point2[] {
  const line = street.closed ? [...street.points, street.points[0]] : street.points;
  const total = chartLength(line);
  let from = 0;
  let best = Infinity;
  for (let s = 0; s < total; s += 6) {
    const p = pointAlong(line, s);
    const d = Math.hypot(p.x - near[0], p.z - near[1]);
    if (d >= best) continue;
    best = d;
    from = s;
  }
  const out: Point2[] = [];
  const end = street.closed ? from + metres : Math.min(total, from + metres);
  for (let s = from; s <= end; s += 6) {
    const p = pointAlong(line, street.closed ? s % total : s);
    out.push([p.x - p.dz * right, p.z + p.dx * right]);
  }
  return out;
}

/** The nearest street that comes back to where it began, at least `width` wide: a bus's idea of a day out. */
export function ringRoad(p: Places, near: Point2): StreetLine {
  let best: StreetLine | null = null;
  let bestD = Infinity;
  for (const s of p.layout.streets) {
    if (!s.closed) continue;
    for (const [x, z] of s.points) {
      const d = Math.hypot(x - near[0], z - near[1]);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
  }
  return best ?? p.stretch(near, 200).street;
}

/** A solid box standing there, `half` its size: something to run into, and to park on. */
export function block(k: Stage, foot: Vec3, ahead: Vec3, half: Vec3, kind: DynamicBody['kind'] = 'platform'): DynamicBody {
  const body = k.body(kind, half);
  const up = upAt(foot);
  copy(body.up, up);
  normalize(body.forward, projectOnPlane(body.forward, ahead, up));
  cross(body.right, body.forward, up);
  addScaled(body.position, foot, up, half.y);
  return body;
}

/** Something that hangs in the air over a place and will not keep quite still: a solid box, `half` its size. */
export function hover(k: Stage, kind: DynamicBody['kind'], half: Vec3, foot: Vec3, ahead: Vec3, o: { bob?: number; drift?: number } = {}): { foot: Vec3; ahead: Vec3; body: DynamicBody } {
  const body = k.body(kind, half);
  const up = upAt(foot);
  const f = v3();
  normalize(f, projectOnPlane(f, ahead, up));
  const right = cross(v3(), f, up);
  copy(body.up, up);
  copy(body.forward, f);
  copy(body.right, right);
  const at = copy(v3(), foot);
  const before = copy(v3(), foot);
  let t = 0;
  const place = (dt: number) => {
    t += dt;
    copy(before, at);
    addScaled(at, foot, up, (o.bob ?? 0.5) * Math.sin(t * 0.9));
    addScaled(at, at, right, (o.drift ?? 1.2) * Math.sin(t * 0.31));
    addScaled(body.position, at, up, half.y);
    if (dt <= 0) return;
    for (const c of ['x', 'y', 'z'] as const) body.velocity[c] = (at[c] - before[c]) / dt;
  };
  place(0);
  k.each(place);
  return { foot: at, ahead: f, body };
}

/** A way through the city, measured: for whatever flees, races or floats along it. */
export class Track {
  readonly length: number;
  constructor(
    readonly points: readonly Point2[],
    readonly closed = false,
  ) {
    this.length = chartLength(points);
  }

  /** A street, round and round if it is a ring. */
  static of(street: StreetLine): Track {
    return new Track(street.closed ? [...street.points, street.points[0]] : street.points, street.closed);
  }

  wrap(s: number): number {
    return this.closed ? ((s % this.length) + this.length) % this.length : Math.min(this.length, Math.max(0, s));
  }

  at(s: number): { x: number; z: number; dx: number; dz: number } {
    return pointAlong(this.points, this.wrap(s));
  }

  /** How far along it a chart point is: looked for within `span` metres of where it was last time, or everywhere. */
  find(x: number, z: number, near?: number, span = 70): number {
    // A road with two ends has nothing before the one and nothing after the other: what is asked for out
    // there is the end itself, and whoever stood at it would be found farther and farther away from it.
    const first = this.closed ? -Infinity : 0;
    const last = this.closed ? Infinity : this.length;
    let a = Math.max(first, near === undefined ? 0 : near - span);
    let b = Math.min(last, near === undefined ? this.length : near + span);
    let best = near ?? 0;
    let bestD = Infinity;
    const look = (s: number): void => {
      const p = this.at(s);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= bestD) return;
      bestD = d;
      best = s;
    };
    for (let step = 8; step > 0.4; step /= 4) {
      for (let s = a; s < b; s += step) look(s);
      look(b);
      a = Math.max(first, best - step);
      b = Math.min(last, best + step);
    }
    return best;
  }

  /** On it `s` metres along, `height` above the ground, `right` of its middle. */
  spot(p: Places, s: number, height = 0, right = 0): Spot {
    const a = this.at(s);
    return p.spot(a.x - a.dz * right, a.z + a.dx * right, a.dx, a.dz, height);
  }
}

/**
 * Keeps its place in front of the car along a road, whichever way and however fast the car goes: what
 * fires things at it, or runs away from it.
 */
export class Escort {
  s = 0;
  speed = 0;
  /** The way the car goes round: +1 or −1 along the track. */
  way = 1;
  /** Metres in front it would like to be. */
  gap: number;
  /** Told to stay where it is. */
  halt = false;
  private hero = 0;
  private against = 0;

  constructor(
    private readonly k: Stage,
    readonly track: Track,
    gap: number,
    public right = 0,
    /** The fastest it goes (m/s). */
    public top = 36,
  ) {
    this.gap = gap;
    const [x, z] = k.places.chart(k.hero.at);
    this.hero = track.find(x, z);
    const p = track.at(this.hero);
    const a = k.places.spot(p.x, p.z, p.dx, p.dz).ahead;
    this.way = a.x * k.hero.ahead.x + a.y * k.hero.ahead.y + a.z * k.hero.ahead.z >= 0 ? 1 : -1;
    this.s = this.hero + this.way * gap;
  }

  update(gdt: number): void {
    if (gdt <= 0) return;
    const [x, z] = this.k.places.chart(this.k.hero.at);
    const before = this.hero;
    this.hero = this.track.find(x, z, this.hero);
    const going = (this.hero - before) / gdt;
    // It takes the car a moment of meaning it before everybody turns round.
    this.against = going * this.way < -3 ? this.against + gdt : 0;
    if (this.against > 1.4) {
      this.way = -this.way;
      this.against = 0;
    }
    const want = this.hero + this.way * this.gap;
    const v = this.halt ? 0 : Math.max(-this.top, Math.min(this.top, going * 0.6 + (want - this.s) * 1.1));
    this.speed += (v - this.speed) * Math.min(1, gdt * (this.halt ? 2.4 : 4));
    this.s += this.speed * gdt;
  }

  /** Where it is, facing the way it goes. */
  spot(height = 0): Spot {
    const s = this.track.spot(this.k.places, this.s, height, this.right * this.way);
    if (this.way > 0) return s;
    return { ...s, ahead: scale(v3(), s.ahead, -1) };
  }
}
