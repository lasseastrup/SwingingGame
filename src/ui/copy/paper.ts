/** What else is in *The Handover* today. Never the reason you bought it. */
export interface FillerItem {
  head: string;
  body: string;
}

export const FILLER: readonly FillerItem[] = Object.freeze([
  { head: 'Bus on time', body: 'Passengers were unprepared. Several had brought books.' },
  { head: 'Weather', body: 'Some. More is expected later, in places.' },
  { head: 'Moon same size', body: 'So says a man who has not looked up since Tuesday.' },
  { head: 'Lost: one glove', body: 'White, left hand, waves back. See also pages 2 to 25.' },
  { head: 'Found: one cat', body: 'On top of this newspaper, where it has asked to remain.' },
  { head: 'Bagel outlook', body: 'Stable at the edges. Experts see nothing in the middle.' },
  { head: 'Pigeon promoted', body: 'The rooftop committee praised its experience of rooftops.' },
  { head: 'Correction', body: 'Yesterday’s correction was correct. We regret the correction.' },
  { head: 'For sale: ladder', body: 'One owner. Reason for sale: came down.' },
  { head: 'Lift repaired', body: 'Engineers are proud to announce that it now also goes down.' },
  { head: 'Chess club draws', body: 'Members say that drawing is much easier than chess.' },
  { head: 'Traffic', body: 'It was there again. Nobody will say who invites it.' },
  { head: 'Crossword', body: '1 Across: see 1 Down. 1 Down: see 1 Across. (Five letters.)' },
  { head: 'Recipe: toast', body: 'Part nine of forty. This week, the other side.' },
  { head: 'Planet still round', body: 'Walkers who set off on Monday confirm it, from behind.' },
  { head: 'Statue blinked', body: 'The statue has declined to comment, as before.' },
  { head: 'Cow on crane', body: 'The crane company says that she has the right certificate.' },
  { head: 'Umbrella Day', body: 'It was celebrated by all. It rained, but only to be polite.' },
  { head: 'Second Bank grows', body: 'The Second Bank has opened its third branch, which is its first.' },
  { head: 'Man nods', body: 'He had been asked a question. Full interview on page 6.' },
  { head: 'Clock is right', body: 'For the second time today. Crowds gathered on both occasions.' },
  { head: 'Escalator news', body: 'Up.' },
  { head: 'Fountain tested', body: 'It works. The testers are drying on page 4.' },
  { head: 'Quiet Street', body: 'Residents have asked us to print this item a little smaller.' },
  { head: 'Boat moved', body: 'It was the lighthouse that moved, says the boat.' },
  { head: 'Your stars', body: 'All signs: a car will pass you today. Hold up a hand.' },
  { head: 'Bolt steady', body: 'One bolt still buys one bolt. Economists call this healthy.' },
  { head: 'Sport', body: 'The home side won. So did the other one. Everybody is pleased.' },
  { head: 'Dog walks man', body: 'The man is making good progress and can nearly stay.' },
  { head: 'Tower finished', body: 'The architect has asked for it to be turned round.' },
  { head: 'Paint dries', body: 'A crowd of forty watched. Two stayed for the second coat.' },
  { head: 'Door', body: 'It says pull. We thought people should know.' },
  { head: 'Hat out of river', body: 'The river gave it back. “It suited neither of us,” says the river.' },
  { head: 'Queue celebrates', body: 'The queue outside the bakery is ten years old. It has a cake.' },
]);

/** Under the photograph. */
export const CAPTIONS: readonly string[] = Object.freeze([
  'Picture: somebody who was standing there.',
  'Our photographer has asked for a longer lens and a shorter day.',
  'The scene, seconds before it was over.',
  'Not to scale. The city, however, is.',
  'Pictured: this.',
  'The car (centre), other things (edges).',
  'Readers may keep the photograph. We have another.',
  'Taken by hand. Whose hand is being looked into.',
]);

/** Under the photograph, when there is none. */
export const ASLEEP = 'Our photographer was asleep.';

/** The boxes either side of the name. */
export const EARS: readonly (readonly [string, string])[] = Object.freeze([
  ['Weather: some', 'Price: one bolt. The crossword is extra'],
  ['Inside: the other pages', 'Now with a back'],
  ['Largest paper on the planet', 'Smallest planet with a paper'],
  ['Folds twice', 'Still warm'],
  ['Weather: see window', 'Horoscope: see weather'],
]);

/** A number that belongs to a text. */
export function sumOf(key: string): number {
  let n = 0;
  for (let i = 0; i < key.length; i++) n += key.charCodeAt(i) * (i + 7);
  return n;
}

/** `count` items for a story, the same ones each time that edition is read, never two alike. */
export function pickFiller(key: string, edition: number, count = 2): FillerItem[] {
  const n = edition * count + sumOf(key);
  // 13 has nothing in common with the list's length, so neighbours in the list are never neighbours on the page.
  return Array.from({ length: Math.min(count, FILLER.length) }, (_, i) => FILLER[(n + i * 13) % FILLER.length]);
}
