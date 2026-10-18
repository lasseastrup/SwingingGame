/**
 * Test scaffolding for the game modes: the real city built once per test file, snapshots made by
 * hand, and small courses laid out on an empty planet for the modes' own logic.
 */
import type { PlayerSnapshot } from '../../src/contracts/game';
import { newPlayerSnapshot } from '../../src/contracts/game';
import type { ChallengeDescriptor } from '../../src/contracts/modes';
import type { Vec3 } from '../../src/contracts/world';
import { chartToLocal, frameAt, newFrame } from '../../src/world/chart';
import { buildHeadlessCity, type HeadlessCity } from '../../src/modes/bot/world';
import type { Placement } from '../../src/world/content/types';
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

export function descriptor(id: string, kind: ChallengeDescriptor['kind'], gold = 30): ChallengeDescriptor {
  return { id, name: id, description: '', kind, medalTimes: { gold, silver: gold * 1.25, bronze: gold * 1.6 } };
}
