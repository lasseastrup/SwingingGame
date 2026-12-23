/**
 * What the trailer's shots are made with. They are scripts for the story's own stage (`Stage`,
 * `src/story/stage.ts`), run in place of the story (`__sandbox.direct`), and counted in frames: the
 * music decides when things happen, to the frame (`grid.mjs`).
 */
import type { SimAdapter } from '../../src/app/sim';
import type { Point2 } from '../../src/contracts/city';
import type { DynamicBody } from '../../src/contracts/life';
import type { CueId, GameEvent } from '../../src/contracts/game';
import type { ActorOptions, CastId, GloveShape } from '../../src/contracts/story';
import type { Vec3 } from '../../src/contracts/world';
import { goalFor, PlannerBot } from '../../src/modes/bot';
import { addScaled, copy, cross, dot, len, lerpV, normalize, projectOnPlane, rotateAround, scale, sub, v3 } from '../../src/sim/vec';
import { beside, smooth, type Shot } from '../../src/story/camera';
import type { Flow } from '../../src/story/flow';
import { above, hourAt, upAt } from '../../src/story/missions/kit';
import type { Spot } from '../../src/story/places';
import type { Stage } from '../../src/story/stage';
import { ringCourse } from '../../src/world/content/courses';
import { pointAlong, streetGraph } from '../../src/world/content/route';
import { BAR, BEAT } from './grid.mjs';

export { above, beside, hourAt, smooth, upAt };
export type { Flow, Shot, Spot, Stage };

// ---------------------------------------------------------------------------------------------
// Time

/** So many frames, whatever the clock makes of them. */
export function* frames(n: number): Flow {
  for (let i = 0; i < Math.round(n); i++) yield;
}
/** The frame the film is at; the first one that is seen is 0. */
export function clock(k: Stage, from = 0): () => number {
  let f = from;
  k.each(() => void f++);
  return () => f;
}
/** What is heard besides, by the frame of the film (the shot having begun `lead` frames before it): how loud (0–1), and where. */
export function heard(k: Stage, lead: number, list: readonly (readonly [frame: number, cue: CueId, strength?: number, at?: () => Vec3])[]): void {
  for (const [f, cue, strength, at] of list) {
    k.fork(
      (function* (): Flow {
        yield* frames(lead + f);
        k.cue(cue, at?.(), strength);
      })(),
    );
  }
}
export const beats = (n: number): Flow => frames(n * BEAT);
export const bars = (n: number): Flow => frames(n * BAR);

// ---------------------------------------------------------------------------------------------
// Light

/**
 * The sun as it stands over `at` at an hour, at once; with everything else about the picture put back. The
 * shutter is a film camera's, open for half of every frame: in play it is half of that.
 */
export function light(k: Stage, at: Pick<Spot, 'x'>, hour: number, o: Parameters<Stage['look']>[0] = {}): void {
  // Players are shown what they could hold on to. An audience is not.
  k.host.staging(true);
  k.own(() => k.host.staging(false));
  k.look({ hour: hourAt(at, hour), rain: 0, wet: 0, fog: 0, wind: 0.35, snow: 0, moonSize: 1, moonFace: 0, moonEyes: 0, moonArms: false, moonToward: null, motionBlur: 1, ...o, snap: true });
}

// ---------------------------------------------------------------------------------------------
// Flying

export interface Flight {
  /** Chart points, corners and all. */
  route: Point2[];
  /** How high its way goes, at the i-th place (m), and how far apart these are. */
  height: number | ((i: number) => number);
  spacing?: number;
  /** Metres into the route to be put down at; how high above the street, and how fast it is going already (m/s). */
  from?: number;
  up?: number;
  speed?: number;
}

/** The car swings along a route by itself: the bot that finds out the medal times is the stunt driver. */
export function fly(k: Stage, f: Flight): { along: (metres: number, right?: number, height?: number) => Vec3 } {
  const { sim, query, places } = k.host;
  const real = (sim as unknown as SimAdapter).sim;
  const height = typeof f.height === 'number' ? () => f.height as number : f.height;
  const spec = { id: 'film', route: () => f.route, spacing: f.spacing ?? 52, first: 40, exit: 30, entry: 14, last: 10, radius: 9, height };
  const warnings: string[] = [];
  const course = ringCourse(spec as Parameters<typeof ringCourse>[0], places.layout, streetGraph(places.layout), query, warnings);
  if (!course) throw new Error(`No way to fly: ${warnings.join('; ')}`);
  if (warnings.length) console.info('[trailer]', warnings.join('; '));
  k.host.controls('stick');
  const free = k.hero.hold();
  const a = pointAlong(f.route, f.from ?? 0);
  const s = places.spot(a.x, a.z, a.dx, a.dz, 0);
  k.hero.place(s, f.up ?? 0);
  if (f.speed) sim.push(addScaled(v3(), scale(v3(), s.ahead, f.speed), upAt(s.point), f.speed * 0.25));
  const bot = new PlannerBot({ goal: goalFor(course), scheme: 'stick' });
  // The bot has the stick and the button in its own hands, whatever the app reads off the glass.
  const own = real as unknown as { step?: () => void; setStick?: (dir: Vec3 | null, amount: number) => void };
  const buttons = real.player as unknown as { actionDown?: () => boolean };
  buttons.actionDown = () => false;
  const proto = Object.getPrototypeOf(real) as { step: () => void; setStick: (dir: Vec3 | null, amount: number) => void };
  let driving = false;
  own.setStick = (dir, amount) => void (driving && proto.setStick.call(real, dir, amount));
  own.step = () => {
    driving = true;
    bot.act(real);
    driving = false;
    proto.step.call(real);
  };
  k.own(() => {
    delete own.step;
    delete own.setStick;
    delete buttons.actionDown;
    free();
  });
  return {
    along: (metres, right = 0, h = 1.5) => {
      const p = pointAlong(f.route, metres);
      const q = places.spot(p.x, p.z, p.dx, p.dz, 0);
      return beside(q.point, q.ahead, 0, h, right, v3());
    },
  };
}

/** On the end of a line to something that moves, `length` metres under `point` on it (or where `from` says): until `own` says otherwise. */
export function hang(k: Stage, side: 'left' | 'right', body: DynamicBody, point: Vec3, length: number, from?: { at?: Vec3; velocity?: Vec3; ahead?: Vec3 }): void {
  const up = upAt(point);
  k.host.sim.teleport(from?.at ?? addScaled(v3(), point, up, -length), from?.ahead ?? body.forward);
  k.host.sim.push(from?.velocity ?? body.velocity);
  k.own(hold(k, side, body, point, length));
  // It would look where it is being taken.
  k.play.acts.out.facing = from?.ahead ?? null;
  k.own(() => void (k.play.acts.out.facing = null));
}

/** The end of a line on something, from wherever the car is now. Returns how to let go. */
export function hold(k: Stage, side: 'left' | 'right', body: DynamicBody, point: Vec3, length = len(sub(v3(), point, k.hero.at))): () => void {
  const rope = (k.host.sim as unknown as SimAdapter).sim.player.rope(side);
  const d = sub(v3(), point, body.position);
  rope.reset();
  rope.local.x = dot(d, body.right);
  rope.local.y = dot(d, body.up);
  rope.local.z = dot(d, body.forward);
  copy(rope.anchor, point);
  copy(rope.tip, point);
  copy(rope.pivot, point);
  scale(rope.normal, upAt(point), -1);
  rope.bodyId = rope.objectId = body.id;
  rope.kind = 'body';
  rope.surface = 'prop';
  rope.phase = 'attached';
  rope.length = rope.targetLength = rope.maxLength = length;
  rope.active = true;
  happened(k, { type: 'lineFired', hand: side, target: { ...point } });
  happened(k, { type: 'lineAttached', hand: side, point: { ...point }, surface: 'prop' });
  return () => letGo(k, side);
}

export function letGo(k: Stage, side: 'left' | 'right'): void {
  const rope = (k.host.sim as unknown as SimAdapter).sim.player.rope(side);
  if (rope.active) happened(k, { type: 'lineReleased', hand: side, quality: 0.8, perfect: false, boost: 0, streak: 0 });
  rope.reset();
}

/** What was arranged here instead of done by a player is heard and seen like everything else. */
function happened(k: Stage, e: GameEvent): void {
  ((k.host.sim as unknown as SimAdapter).sim.player as unknown as { emit(e: GameEvent): void }).emit(e);
}

/** Something to hold on to where there is nothing: `length` metres above the lowest point of a swing. */
export function hook(k: Stage, at: Vec3): DynamicBody {
  const b = k.body('crate', { x: 0.1, y: 0.1, z: 0.1 }, { solid: false });
  copy(b.position, at);
  copy(b.up, upAt(at));
  copy(b.forward, k.hero.ahead);
  cross(b.right, b.forward, b.up);
  normalize(b.right, b.right);
  return b;
}

/**
 * A swing that is always the same one: from `hook`, through its lowest point `low` along `way`. It
 * starts `angle` degrees before that, already going at `speed` m/s.
 */
export function swing(k: Stage, side: 'left' | 'right', o: { low: Vec3; way: Vec3; length: number; angle: number; speed: number }): void {
  const up = upAt(o.low);
  const top = addScaled(v3(), o.low, up, o.length);
  const a = (o.angle * Math.PI) / 180;
  const at = addScaled(v3(), top, up, -o.length * Math.cos(a));
  addScaled(at, at, o.way, -o.length * Math.sin(a));
  const velocity = scale(v3(), o.way, o.speed * Math.cos(a));
  addScaled(velocity, velocity, up, -o.speed * Math.sin(a));
  hang(k, side, hook(k, top), top, o.length, { at, velocity, ahead: o.way });
}

// ---------------------------------------------------------------------------------------------
// Cameras

/** Something that is followed a little late. */
export class Late {
  readonly p = v3();
  private on = false;
  constructor(private readonly rate: number) {}
  to(q: Vec3, dt: number): Vec3 {
    if (!this.on) {
      copy(this.p, q);
      this.on = true;
    }
    return lerpV(this.p, this.p, q, 1 - Math.exp(-this.rate * dt));
  }
}

/** From one place, turning after the car. */
export function pan(k: Stage, eye: Vec3 | (() => Vec3), o: { fov: number; fovTo?: number; seconds?: number; lead?: number; up?: number; late?: number }): Shot {
  const aim = new Late(o.late ?? 16);
  const p = v3();
  let last = 0;
  return (t, out) => {
    const dt = Math.max(0, t - last);
    last = t;
    copy(out.position, typeof eye === 'function' ? eye() : eye);
    normalize(out.up, out.position);
    addScaled(p, k.hero.at, k.hero.now.velocity, o.lead ?? 0.05);
    addScaled(p, p, out.up, o.up ?? 0.4);
    copy(out.target, aim.to(p, dt));
    out.fov = o.fov + ((o.fovTo ?? o.fov) - o.fov) * smooth(t / (o.seconds ?? 2));
  };
}

/** Along with the car, from a place that is reckoned from the way it is going: `ahead` (behind: negative), `up`, `right`. */
export function along(k: Stage, o: { ahead: number; up: number; right: number; to?: { ahead?: number; up?: number; right?: number }; seconds?: number; fov: number; fovTo?: number; look?: number; lift?: number; late?: number; roll?: number }): Shot {
  const way = v3();
  const f = new Late(5);
  const eye = new Late(o.late ?? 14);
  const w = v3();
  const p = v3();
  const side = v3();
  let last = 0;
  return (t, out) => {
    const dt = Math.max(0, t - last);
    last = t;
    const e = smooth(t / (o.seconds ?? 2));
    const mix = (a: number, b: number | undefined) => a + ((b ?? a) - a) * e;
    normalize(out.up, k.hero.at);
    projectOnPlane(way, k.hero.now.velocity, out.up);
    if (len(way) < 2) copy(way, k.hero.ahead);
    normalize(way, way);
    copy(w, f.to(way, dt));
    normalize(w, w);
    beside(k.hero.at, w, mix(o.ahead, o.to?.ahead), mix(o.up, o.to?.up), mix(o.right, o.to?.right), p);
    copy(out.position, eye.to(p, dt));
    // Late, but not left behind: what is a constant way off stays so.
    addScaled(out.position, out.position, k.hero.now.velocity, 1 / (o.late ?? 14));
    addScaled(out.target, k.hero.at, w, o.look ?? 0);
    addScaled(out.target, out.target, out.up, o.lift ?? 0.3);
    if (o.roll) {
      cross(side, w, out.up);
      addScaled(out.up, out.up, side, Math.sin((o.roll * Math.PI) / 180));
      normalize(out.up, out.up);
    }
    out.fov = mix(o.fov, o.fovTo);
  };
}

// ---------------------------------------------------------------------------------------------
// People

/** Closed for filming: nobody passes, parks or stands about within `radius` (or only the people may stay, a crowd of the shot's own among them). */
export function empty(k: Stage, at: Vec3, radius = 12, o: { people?: boolean } = {}): void {
  k.sweep(at, radius);
  k.clearRoad(at, radius + 8, 60);
  if (o.people) return;
  const people = k.host.crowd.vacate?.(at, at, radius);
  if (people) k.own(people);
}

/** Somebody, standing where the shot wants them. */
export function put(k: Stage, who: CastId, at: Spot, o?: ActorOptions) {
  const a = k.actor(who, at, o);
  a.place(at.point, at.ahead);
  a.visible = true;
  return a;
}

/** The direction from one point to another along the ground of the first. */
export function towards(from: Vec3, to: Vec3): Vec3 {
  const d = projectOnPlane(v3(), sub(v3(), to, from), upAt(from));
  normalize(d, d);
  return d;
}

export { addScaled, copy, cross, dot, len, lerpV, normalize, projectOnPlane, rotateAround, scale, sub, v3 };

// ---------------------------------------------------------------------------------------------
// Hands

/**
 * One of the car's hands goes where the shot wants it: `path(t)` in seconds since the shot began writes
 * where the palm is and which way it looks, and says how far open the story has it (0: let go).
 */
export function hand(k: Stage, side: 'left' | 'right', path: (t: number, target: Vec3, palm: Vec3) => number, shape: GloveShape = 'open'): void {
  const acting = k.play.acts.out[side];
  let t = 0;
  k.own(() => void (acting.weight = 0));
  k.each((_gdt, dt) => {
    acting.shape = shape;
    acting.weight = path(t, acting.target, acting.palm);
    t += dt;
  });
}
