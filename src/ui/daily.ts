/**
 * The course of the day, as far as the menus care: which sheet of the calendar is up, whether it has been
 * driven, and how many days in a row that makes. Which course goes with a day is the game's business
 * (`modes/daily.ts`), and so is the counting (`meta/career.ts`).
 */
import { dayOf } from '../modes/daily';
import { daysInARow } from './copy/daily';

type Stats = Readonly<Record<string, number>>;

export interface Today {
  /** The day's number, as the game counts them. */
  day: number;
  /** Driven to its end already. */
  done: boolean;
  /** Days in a row up to now. Yesterday's still count until today is over. */
  run: number;
}

export function todayOf(stats: Stats, now = new Date()): Today {
  const day = dayOf(now);
  const done = stats.dayLast === day;
  return { day, done, run: done || stats.dayLast === day - 1 ? (stats.dayRun ?? 0) : 0 };
}

/** What is printed on a sheet of the calendar. */
export interface Sheet {
  number: string;
  weekday: string;
  month: string;
}

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long' });

/** Today's sheet, or the one of `back` days ago. */
export function sheetOf(now = new Date(), back = 0): Sheet {
  // At noon, so that a night on which the clocks change cannot make it the day before.
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 12);
  return { number: String(d.getDate()), weekday: WEEKDAY.format(d), month: MONTH.format(d) };
}

/** How many sheets come off while the player watches: one for every day they were away, up to a handful. */
export const sheetsToTear = (looked: number | null, today: number): number => (looked === null ? 1 : Math.max(0, Math.min(4, today - looked)));

/** What is said after it has been driven. The game may count today before the results are up, or after. */
export function daysLine(stats: Stats, now = new Date()): string {
  const { done, run } = todayOf(stats, now);
  return daysInARow(done ? run : run + 1);
}
