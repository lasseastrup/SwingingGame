/**
 * Two players a semitone (or a minor ninth) apart for longer than it takes to pass are usually a slip
 * of the pen. Used by the tests and by the tool that renders the score for study; the game never asks.
 */
import { noteName } from '../theory';
import { isDrum, type Compiled } from './types';

export interface Clash {
  bar: number;
  step: number;
  /** For how long, in sixteenths. */
  long: number;
  who: string;
}

export function clashes(c: Compiled): Clash[] {
  const all = c.tracks.flatMap(({ name, player, notes }) =>
    isDrum(player.i) || player.i === 'gary'
      ? []
      : notes.flatMap((n) => {
          const line: (readonly [number, number])[] = [[n.at, n.midi], ...(n.to ?? [])];
          return line.map(([at, midi], i) => ({ name, midi, at, end: line[i + 1]?.[0] ?? n.at + n.long }));
        }),
  );
  const seen = new Map<string, Clash>();
  for (const a of all)
    for (const b of all) {
      if (a.name >= b.name) continue;
      const gap = Math.abs(a.midi - b.midi);
      const long = Math.min(a.end, b.end) - Math.max(a.at, b.at);
      if (long < 1.5 || gap === 0 || gap > 25 || gap % 12 !== 1) continue;
      const at = Math.max(a.at, b.at);
      const who = `${a.name} ${noteName(a.midi)} with ${b.name} ${noteName(b.midi)}`;
      seen.set(`${at} ${who}`, { bar: Math.floor(at / 16) + 1, step: at % 16, long, who });
    }
  return [...seen.values()];
}
