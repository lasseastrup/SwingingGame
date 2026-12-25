/**
 * Things on their way to somebody: a pizza to a balcony, a clamp back to where it came from. A throw
 * always arrives; what the player does is get near enough, and look good. It flies a proper arc to where
 * the catcher will be (they lean out of windows, they sail past), slower the farther, spinning.
 *
 * Engine-free: this says where each thing is, `view.ts` draws it.
 */
import type { CarryId } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import { addScaled, clamp, copy, dist, dot, lerpV, normalize, sub, v3 } from '../sim/vec';

/** Somebody waiting for something. */
export interface Catcher {
  /** Where they would catch it now; false while they cannot. */
  at(out: Vec3): boolean;
  /** Near enough to throw to (m). */
  readonly reach: number;
  /** What they are waiting for; anything, when left out. */
  readonly wants?: CarryId;
  /** It arrived, thrown from `distance` metres away, `flying` when the car was in the air. */
  caught(distance: number, flying: boolean): void;
}

export interface Flight {
  item: CarryId | null;
  position: Vec3;
  /** Its own up and how far it has turned about it (rad). */
  up: Vec3;
  spin: number;
}

interface Flying extends Flight {
  from: Vec3;
  target: Vec3;
  to: Catcher | null;
  time: number;
  length: number;
  height: number;
  distance: number;
  flying: boolean;
}

const SPEED = 30;
const POOL = 10;

export class Throws {
  readonly catchers = new Set<Catcher>();
  readonly flights: readonly Flight[];
  /** What hangs about in the air until somebody takes it (a balloon with a mind of its own): whoever put it there moves it. */
  readonly loose: Flight[] = [];
  private readonly pool: Flying[];
  private readonly t = v3();
  private readonly d = v3();

  constructor() {
    this.pool = Array.from({ length: POOL }, () => ({
      item: null, position: v3(), up: v3(0, 1, 0), spin: 0, from: v3(), target: v3(), to: null, time: 0, length: 1, height: 0, distance: 0, flying: false,
    }));
    this.flights = this.pool;
  }

  /**
   * Who would get a throw from `p` now, looking along `ahead` (unit): the nearest who wants `item`, those
   * in front before those behind. Their place goes to `at`. Nobody who has one on its way to them already: a thumb
   * that comes down twice is not to throw them somebody else's.
   */
  best(item: CarryId, p: Vec3, ahead: Vec3, at: Vec3): Catcher | null {
    let best: Catcher | null = null;
    let bestCost = Infinity;
    for (const c of this.catchers) {
      if ((c.wants && c.wants !== item) || this.comes(c) || !c.at(this.t)) continue;
      const d = dist(this.t, p);
      if (d > c.reach) continue;
      sub(this.d, this.t, p);
      const behind = 1 - dot(this.d, ahead) / Math.max(1e-3, d);
      const cost = d * (1 + 0.5 * behind);
      if (cost >= bestCost) continue;
      best = c;
      bestCost = cost;
      copy(at, this.t);
    }
    return best;
  }

  /** One is on its way to them. */
  comes(to: Catcher): boolean {
    for (const f of this.pool) if (f.item !== null && f.to === to) return true;
    return false;
  }

  /** `seconds` is how long it takes, for those who have to be given a chance. */
  throwTo(item: CarryId, from: Vec3, up: Vec3, to: Catcher, flying: boolean, seconds?: number): void {
    const f = this.pool.find((x) => x.item === null) ?? this.pool[0];
    f.item = item;
    f.to = to;
    f.flying = flying;
    f.time = 0;
    f.spin = 0;
    copy(f.from, from);
    copy(f.position, from);
    copy(f.up, up);
    if (!to.at(f.target)) copy(f.target, from);
    f.distance = dist(f.from, f.target);
    f.length = seconds ?? clamp(f.distance / SPEED, 0.28, 1.4);
    f.height = (1 + 0.09 * f.distance) * (seconds ? 1.5 : 1);
  }

  update(dt: number): void {
    for (const f of this.pool) {
      if (f.item === null) continue;
      f.time += dt;
      const t = Math.min(1, f.time / f.length);
      f.to?.at(f.target);
      lerpV(f.position, f.from, f.target, t);
      normalize(this.t, f.position, f.up);
      addScaled(f.position, f.position, this.t, f.height * 4 * t * (1 - t));
      copy(f.up, this.t);
      f.spin += dt * 16;
      if (t < 1) continue;
      const to = f.to;
      f.item = null;
      f.to = null;
      to?.caught(f.distance, f.flying);
    }
  }

  /** Something hangs there from now on, until the returned function takes it away. */
  hang(item: CarryId, position: Vec3): { readonly at: Flight; remove(): void } {
    const at: Flight = { item, position: { ...position }, up: v3(), spin: 0 };
    normalize(at.up, position);
    this.loose.push(at);
    return {
      at,
      remove: () => {
        const i = this.loose.indexOf(at);
        if (i >= 0) this.loose.splice(i, 1);
      },
    };
  }

  clear(): void {
    this.catchers.clear();
    this.loose.length = 0;
    for (const f of this.pool) {
      f.item = null;
      f.to = null;
    }
  }
}
