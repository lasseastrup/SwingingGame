/**
 * Test scaffolding for the game modes: the real city built once per test file, snapshots made by
 * hand, and small courses laid out on an empty planet for the modes' own logic.
 */
import type { PlayerSnapshot } from '../../src/contracts/game';
import { newPlayerSnapshot } from '../../src/contracts/game';
import type { ChallengeDescriptor } from '../../src/contracts/modes';
import type { Vec3 } from '../../src/contracts/world';
import { chartToLocal, frameAt, newFrame } from '../../src/world/chart';
import { CoursePath } from '../../src/modes/bot/path';
import { buildHeadlessCity, type HeadlessCity } from '../../src/modes/bot/world';
import { ringReached } from '../../src/modes/crossing';
import type { Placement, RingCourse } from '../../src/world/content/types';
import { DEFAULT_PLANET_SEED } from '../../src/world/planet/config';

/** The game's own city: the default planet's seed, as the layout seed too. */
export const CITY_SEED = DEFAULT_PLANET_SEED;

let city: HeadlessCity | null = null;
/** The real city the game plays in (built on first use, then kept for the file). */
export function realCity(): HeadlessCity {
  city ??= buildHeadlessCity(CITY_SEED);
  return city;
}

/** Chart (x, h, z) → planet-local metres. */
export function at(x: number, h: number, z: number): Vec3 {
  return chartToLocal(x, h, z, { x: 0, y: 0, z: 0 });
}

/** The planet-local unit vector pointing east at chart (x, z). */
export function east(x: number, z: number): Vec3 {
  const f = frameAt(x, z, newFrame());
  return { x: f.east.x, y: f.east.y, z: f.east.z };
}

/** Standing at chart (x, z), facing east. */
export function placement(x: number, z: number): Placement {
  return { position: at(x, 1, z), heading: east(x, z) };
}

/** A snapshot at a chart point, at simulation time t. */
export function snapAt(x: number, h: number, z: number, t: number, extra: Partial<PlayerSnapshot> = {}): PlayerSnapshot {
  const s = newPlayerSnapshot();
  s.position = at(x, h, z);
  s.time = t;
  s.speed = 20;
  s.mode = 'airborne';
  return Object.assign(s, extra);
}

/**
 * Somebody who follows a ring course from end to end, `high` metres above its line and `aside` metres to its left:
 * the rings they are said to have reached, in the order that was said.
 */
export function ringsAlong(course: RingCourse, high: number, aside: number): number[] {
  const path = new CoursePath(course.path);
  const p = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0 };
  const here = (along: number): Vec3 => {
    path.pointAt(along, p);
    path.pointAt(Math.min(path.length, along + 1), q);
    const r = Math.hypot(p.x, p.y, p.z);
    const up = { x: p.x / r, y: p.y / r, z: p.z / r };
    const f = { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z };
    const l = Math.hypot(f.x, f.y, f.z) || 1;
    const left = { x: (up.y * f.z - up.z * f.y) / l, y: (up.z * f.x - up.x * f.z) / l, z: (up.x * f.y - up.y * f.x) / l };
    return { x: p.x + up.x * high + left.x * aside, y: p.y + up.y * high + left.y * aside, z: p.z + up.z * high + left.z * aside };
  };
  const out: number[] = [];
  let next = 0;
  for (let a = 0, from = here(0); a < path.length - 1 && next < course.rings.length; a += 2) {
    const to = here(a + 2);
    const at = ringReached(course.rings, next, from, to);
    if (at >= 0) {
      out.push(at);
      next = at + 1;
    }
    from = to;
  }
  return out;
}

export function descriptor(id: string, kind: ChallengeDescriptor['kind'], gold = 30): ChallengeDescriptor {
  return { id, name: id, description: '', kind, medalTimes: { gold, silver: gold * 1.25, bronze: gold * 1.6 } };
}
