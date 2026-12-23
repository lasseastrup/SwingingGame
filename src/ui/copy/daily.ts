/** What is said about the course of the day. */

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const inWords = (n: number): string => WORDS[n] ?? String(n);

export const DAILY = Object.freeze({
  /** On the results. */
  kind: 'Course of the day',
  /** On the star that is stuck to today's sheet. */
  star: ['Today', 'only'] as const,
  /** Under the name of the course. */
  same: 'Everybody has the same one. Tomorrow it is gone.',
  done: 'The next one is printed at midnight.',
  row: (n: number): string => (n === 1 ? 'day so far' : 'days in a row'),
  /** Round the edge of the stamp: over the top, and under. */
  stamp: ['DRIVEN TODAY', 'BY HAND'] as const,
  again: 'Twice in one day. The course is flattered.',
});

/** After a course of the day: how many that makes in a row. */
export function daysInARow(n: number): string {
  if (n <= 1) return 'Tomorrow there is another. It will be somewhere else.';
  return `${inWords(n)} days in a row. Tomorrow would make ${inWords(n + 1).toLowerCase()}.`;
}
