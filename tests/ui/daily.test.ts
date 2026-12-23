import { describe, expect, it } from 'vitest';
import { dayOf } from '../../src/modes/daily';
import { tally } from '../../src/ui/art/posters';
import { DAILY, daysInARow } from '../../src/ui/copy/daily';
import { daysLine, sheetOf, sheetsToTear, todayOf } from '../../src/ui/daily';
import { MemoryStore, Preferences } from '../../src/ui/storage';

const NOW = new Date(2027, 2, 1, 8, 30);
const DAY = dayOf(NOW);

describe('the course of the day', () => {
  it('counts the days in a row until a day is missed', () => {
    expect(todayOf({}, NOW)).toEqual({ day: DAY, done: false, run: 0 });
    expect(todayOf({ dayRun: 4, dayLast: DAY }, NOW)).toEqual({ day: DAY, done: true, run: 4 });
    // Yesterday's are still good: today is not over.
    expect(todayOf({ dayRun: 4, dayLast: DAY - 1 }, NOW)).toEqual({ day: DAY, done: false, run: 4 });
    expect(todayOf({ dayRun: 4, dayLast: DAY - 2 }, NOW)).toEqual({ day: DAY, done: false, run: 0 });
  });

  it('prints the right date on the sheets that come off', () => {
    expect(sheetOf(NOW)).toEqual({ number: '1', weekday: 'Monday', month: 'March' });
    expect(sheetOf(NOW, 1)).toEqual({ number: '28', weekday: 'Sunday', month: 'February' });
    // Late at night and just after midnight are the days they are.
    expect(sheetOf(new Date(2026, 11, 31, 23, 59)).number).toBe('31');
    expect(sheetOf(new Date(2027, 0, 1, 0, 1), 1)).toEqual({ number: '31', weekday: 'Thursday', month: 'December' });
  });

  it('tears off a sheet for every day somebody was away, within reason', () => {
    expect(sheetsToTear(null, DAY)).toBe(1);
    expect(sheetsToTear(DAY, DAY)).toBe(0);
    expect(sheetsToTear(DAY - 1, DAY)).toBe(1);
    expect(sheetsToTear(DAY - 40, DAY)).toBe(4);
    // A clock that was set back does not put sheets up again.
    expect(sheetsToTear(DAY + 3, DAY)).toBe(0);
  });

  it('says the same whether the game has counted today yet or not', () => {
    const before = daysLine({ dayRun: 2, dayLast: DAY - 1 }, NOW);
    expect(before).toBe(daysLine({ dayRun: 3, dayLast: DAY }, NOW));
    expect(before).toBe('Three days in a row. Tomorrow would make four.');
    expect(daysLine({}, NOW)).toBe(daysInARow(1));
    expect(daysLine({ dayRun: 9, dayLast: DAY - 3 }, NOW)).toBe(daysInARow(1));
    expect(daysInARow(12)).toBe('12 days in a row. Tomorrow would make 13.');
  });

  it('scratches one stroke for every day', () => {
    for (let n = 1; n <= 10; n++) {
      const t = tally(n);
      expect(t.svg.match(/M/g)).toHaveLength(n);
      expect(t.aspect).toBeGreaterThan(0.1);
      // Ten of them still fit on the sheet beside the words.
      expect(t.aspect).toBeLessThan(2.4);
    }
    expect(DAILY.row(1)).not.toBe(DAILY.row(2));
  });

  it('remembers the day that has been looked at', () => {
    const store = new MemoryStore();
    const prefs = new Preferences(store);
    expect(prefs.daySeen).toBeNull();
    prefs.seeDay(DAY);
    expect(new Preferences(store).daySeen).toBe(DAY);
    expect(new Preferences(store).dayStamped).toBeNull();
    prefs.seeDay(DAY, true);
    prefs.seeDay(DAY + 1);
    expect(new Preferences(store).dayStamped).toBe(DAY);
    prefs.resetProgress();
    expect(prefs.daySeen).toBeNull();
    expect(new Preferences(store).daySeen).toBeNull();
    store.setItem('pocketswing.day', '"soon"');
    expect(new Preferences(store).daySeen).toBeNull();
  });
});
