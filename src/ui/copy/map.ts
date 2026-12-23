/** What is written on the map of Handover, most of it very small. */
import type { DistrictId } from '../../contracts/city';
import type { SightKind } from '../meta/mapPlan';

/** The districts by the names people use, and what the map-maker thought of them. The second name is for when there is more of it. */
export const DISTRICTS: Readonly<Record<DistrictId, { name: string; line: string; again: string }>> = Object.freeze({
  downtown: { name: 'DOWNTOWN', line: 'mostly up', again: 'STILL DOWNTOWN' },
  midtown: { name: 'MIDTOWN', line: 'between things', again: 'STILL MIDTOWN' },
  oldtown: { name: 'OLD TOWN', line: 'was here first', again: 'OLDER TOWN' },
  park: { name: 'THE PARK', line: 'please do', again: 'MORE PARK' },
  harbour: { name: 'HARBOUR', line: 'wet on one side', again: 'ALSO WET' },
  residential: { name: 'THE QUIET BIT', line: 'until recently', again: 'ALSO QUIET' },
});

/** The straight roads out of the middle, and the two round ones. */
export const ROADS = Object.freeze({
  ring: 'THE RING (KEEP GOING)',
  edge: 'EDGE ROAD. MIND THE EDGE',
  radial: ['AVENUE AVENUE', 'STRAIGHT ON', 'THE LONG WAY', 'FIRST LEFT', 'THE OTHER AVENUE', 'NORMAL STREET', 'SCENIC ROUTE', 'THIS ROAD'],
});

/** Beside a building somewhere. Nobody else has mapped these. */
export const NOTES: readonly string[] = Object.freeze([
  'Bench (nice)',
  'Bench (has seen things)',
  'Good corner',
  'Better corner',
  'Do not ask',
  'We asked',
  'Lamp post 4',
  'Smells of toast',
  'Toast (source)',
  'Shortcut (long)',
  'Slightly haunted',
  'Owner: a cat',
  'Soup happened here',
  'Statue of a statue',
  'Meeting in progress',
  'Meeting about meeting',
  'Stairs, both ways',
  'Somebody waved here',
  'A very tall door',
  'Nice curtains',
  'Regret, turn left',
  'Best puddle',
  'Second-best puddle',
  'Queue starts here',
  'Queue ends here',
  'Under construction',
  'Over construction',
  'Here, roughly',
  'Wet floor since May',
  'Lost: one glove',
  'Found: the other one',
  'Quiet. Shh',
  'Loud',
  'Roof (recommended)',
  'Gary was here',
  'Gary is still here',
  'Piano, falling (Tues.)',
  'Echo. Echo',
  'Pigeon in charge',
  'Mind the gnome',
  'Nana (knock first)',
  'Used to be a hill',
  'Free parking (a lie)',
  'Hat found here',
  'The good bakery',
  'Everybody’s aunt',
  'Third door is a wall',
  'Nap spot',
]);

/** Out on the water, and out of town: what it says, and what is drawn above it (metres across). */
export const AT_SEA: readonly { text: string; sight?: SightKind; size?: number }[] = Object.freeze([
  { text: 'Not a road', sight: 'glove', size: 50 },
  { text: 'Sea' },
  { text: 'Boat (borrowed)', sight: 'boat', size: 40 },
  { text: 'Fish (asleep)', sight: 'fish', size: 44 },
  { text: 'More sea' },
  { text: 'Boat (ours)', sight: 'boat', size: 34 },
  { text: 'Deep' },
  { text: 'Less deep' },
  { text: 'Wet throughout' },
]);
export const IN_THE_COUNTRY: readonly { text: string; sight?: SightKind; size?: number }[] = Object.freeze([
  { text: 'It is a small planet', sight: 'signpost', size: 66 },
  { text: 'Cows', sight: 'cow', size: 25 },
  { text: 'Hill', sight: 'hill', size: 74 },
  { text: 'Field. No arms', sight: 'field', size: 82 },
  { text: 'One cow, thinking', sight: 'thinker', size: 34 },
  { text: 'View of field', sight: 'telescope', size: 38 },
  { text: 'More cows', sight: 'cow', size: 25 },
  { text: 'Picnic, abandoned', sight: 'picnic', size: 46 },
  { text: 'Same hill, other side', sight: 'hill', size: 74 },
  { text: 'Tree (famous)', sight: 'tree', size: 60 },
  { text: 'Mud, seasonal', sight: 'mud', size: 48 },
  { text: 'Mostly grass' },
  { text: 'Scenic nothing' },
]);

export const SHEET = Object.freeze({
  over: 'A MAP OF',
  title: 'HANDOVER',
  under: 'and most of what is in it',
  scale: ['0', 'one car', 'more cars'],
  drawn: 'Drawn from memory. Not ours.',
  north: 'This way up',
  /** What it says on the signpost: the same town, the short way and round the planet. */
  sign: ['HANDOVER 0', 'HANDOVER 4.4 km'],
  inset: { title: 'THE REST OF THE PLANET', here: 'You are up here', line: 'Not to scale. Nothing is.' },
  advert: { over: 'ADVERTISEMENT', name: 'BOB’S', line: 'PRETTY GOOD HATS', small: 'Open now. Open then. Hats.' },
});

export const HERO = 'You are here. So is the car.';

/** What the button on a pin's card says, by the kind of pin; and the kinds' names in the key. */
export const KINDS = Object.freeze({
  mission: { go: 'Go and ask', name: 'Questions' },
  replay: { go: 'Again!', name: 'Answered' },
  course: { go: 'Race', name: 'Courses' },
  glove: { go: 'Visit', name: 'Lost gloves' },
  billboard: { go: 'Take me there', name: 'Billboards' },
  landmark: { go: 'Take me there', name: 'Sights' },
  home: { go: 'Go home', name: 'Home' },
  hero: { go: 'Stay here', name: 'You' },
});
