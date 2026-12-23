/**
 * The course of the day: a different ring run every day, the same for everybody, on the city everybody
 * starts in. The numbers the courses are made from were tried out by the bot (`tools/modes/daily.mjs`),
 * which is also where their medal times come from.
 */
import type { CityLayout } from '../contracts/city';
import type { Progress } from '../contracts/game';
import type { ChallengeDescriptor } from '../contracts/modes';
import type { WorldQuery } from '../contracts/world';
import { dailyCourse } from '../world/content/daily';
import type { CityContent } from '../world/content/types';
import { DEFAULT_PLANET_SEED } from '../world/planet/config';
import { medalTimesFrom } from './challenges';
import list from './daily.json';

export const DAYS: readonly { seed: number; seconds: number }[] = list.days;

/** What the council calls them. */
const NAMES = [
  'The Scenic Route', 'Shortcut, Allegedly', 'Recalculating', 'The School Run', 'Left at the Duck', 'Milk Round', 'Detour', 'Around the Houses',
  'Just Popping Out', 'The Long Way Home', 'Two Wrongs Make a Left', 'Errands', 'Sunday Driver', 'You Missed the Turning', 'No Parking', 'Bin Day',
  'The Other Way Round', 'It Was Here Yesterday', 'Mind the Pigeons', 'Ask a Local', 'As the Crow Drives', 'Third on the Right', 'Nearly There', 'Quick Lunch',
  'Temporary Traffic Lights', 'A Nice Drive Out', 'Forgot the Keys', 'Back for the Keys', 'Residents Only', 'Rush Hour', 'The Bus Goes This Way', 'Roundabout, Without One',
  'Late for Something', 'Follow That Hat', 'Diverted Traffic', 'The Postman’s Knees', 'Through Route', 'Rather Bendy', 'Not on the Map', 'Same Again Tomorrow',
];

/** Days since the first of January 2026, by the clock on the wall. */
export function dayOf(now: Date): number {
  return Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 0, 1)) / 86_400_000);
}

export const dailyId = (day: number): string => `daily:${day}`;

const wrap = (n: number, of: number): number => ((n % of) + of) % of;

/** Which one it is that day: not in the order they were found, or neighbours would look alike. */
export function dailyPick(day: number): { seed: number; seconds: number; name: string } {
  const i = wrap(day * 7, DAYS.length);
  // Seven has to visit all of them.
  const at = DAYS.length % 7 === 0 ? wrap(day, DAYS.length) : i;
  return { ...DAYS[at], name: NAMES[wrap(day * 11, NAMES.length)] };
}

/**
 * Lay out `day`'s course and put it with the others; anybody else's day is taken away. Null on another
 * planet: the bot has not been there.
 */
export function addDaily(content: CityContent, layout: CityLayout, query: WorldQuery, day: number): ChallengeDescriptor | null {
  const id = dailyId(day);
  for (const old of Object.keys(content.courses)) if (old.startsWith('daily:') && old !== id) delete content.courses[old];
  if (content.seed !== DEFAULT_PLANET_SEED || DAYS.length === 0) return null;
  const { seed, seconds, name } = dailyPick(day);
  const course = content.courses[id] ?? dailyCourse(id, seed, layout, query);
  if (!course) return null;
  content.courses[id] = course;
  return { id, name, description: 'Today’s course. Everybody has the same one. Tomorrow it is gone.', kind: 'rings', medalTimes: medalTimesFrom(seconds), daily: true };
}

/** Yesterday’s times and medals are nobody’s business any more. */
export function forgetDays(p: Progress, day: number): void {
  const id = dailyId(day);
  for (const r of [p.bestTimes, p.medals] as Record<string, unknown>[]) for (const k of Object.keys(r)) if (k.startsWith('daily:') && k !== id) delete r[k];
}
