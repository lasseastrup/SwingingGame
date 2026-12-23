/** The small print of the sticker album. A running head has to fit beside the Back button: 44 characters. */
export const PAGE_HEADS: readonly string[] = Object.freeze([
  'Stick firmly. Regret slowly.',
  'Please do not feed the page.',
  'Contains no nuts. Contains bolts.',
  'This side up. That side also up.',
  'Do not lick. They remember.',
  'Smooth out any bubbles. And any doubts.',
  'If found, please high-five.',
  'The next page will not turn itself.',
  'Swapping is allowed. Good luck finding who.',
  'Collect them all. Or some. Nana is proud.',
  'Best viewed from the front.',
  'Smells faintly of glue and victory.',
  'Keep away from cats. They have asked.',
  'Every sticker was once a tree. Or a cow.',
  'Holding the album also counts as holding.',
  'You are here. So are the stickers.',
  'No stickers were harmed. One was surprised.',
  'Pages may contain other pages.',
  'Sticky side down. You will only ask once.',
  'This page has been approved by a pigeon.',
  'Handle with hands.',
  'Not a map. Do not swing by it.',
  'Shiny ones are shiny on purpose.',
  'Almost the end. Stickers know no end.',
]);

/** Pages with nothing on them, which a book has when its numbers do not work out. */
export const BLANK_PAGES: readonly { title: string; line: string }[] = Object.freeze([
  { title: 'This page was left blank on purpose.', line: 'The purpose has been lost.' },
  { title: 'Notes', line: 'Remember to buy notes.' },
]);

/** Where a chapter ends early there is room for small ads. */
export const SMALL_ADS: readonly { title: string; line: string }[] = Object.freeze([
  { title: 'YOUR ADVERT HERE', line: 'It would stick.' },
  { title: 'LOST', line: 'One question mark. Answers to “huh”.' },
  { title: 'FOR SALE', line: 'Hat, tall. Worn once, from above.' },
  { title: 'WANTED', line: 'Right gloves. Twenty-four would do.' },
  { title: 'NAP CLUB', line: 'Meets often. Nobody comes.' },
  { title: 'STRONG GLUE', line: 'Holds everything but a grudge.' },
  { title: 'ROOM TO LET', line: 'Second floor. Occasional car.' },
  { title: 'LEARN TO DRIVE', line: 'Bring your own hands.' },
  { title: 'THANK YOU', line: 'To whoever moved the bus.' },
  { title: 'FREE BENCH', line: 'Must collect. It is still moving.' },
]);

export const OWNER = Object.freeze({
  belongs: 'This album belongs to',
  name: 'CAR',
  found: 'If found, please wave. It will wave back.',
  none: 'Nothing stuck yet. The page is not angry.',
  all: 'Every last one. The page is speechless.',
  stats: 'Numbers people like',
  /** The list of what is where. */
  contents: 'Contents',
  contentsLine: 'may have shifted.',
  /** What the numbers come to, in that list. */
  some: 'Sixteen, roughly',
  /** Stamped on a page with nothing left to do. */
  full: 'ALL OF THEM',
  /** The chart at the end, a pizza: how much of it (they add up to 1), and what that is. */
  pie: { title: 'Fig. 1. Where the time went.', slices: [{ share: 0.58, label: 'Swinging' }, { share: 0.25, label: 'Falling, with style' }, { share: 0.17, label: 'Explaining' }] },
  figures: 'All figures approximate. One is a guess.',
});
