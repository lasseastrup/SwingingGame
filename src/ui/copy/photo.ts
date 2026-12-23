/** What it says in, on and round a photograph. */
import type { TimeOfDay } from '../../contracts/game';
import type { PhotoFilter, PhotoFrame } from '../../contracts/meta';
import type { HeroGesture } from '../../contracts/story';

export const FILTER_NAMES: Readonly<Record<PhotoFilter, string>> = Object.freeze({
  none: 'Normal',
  advert: 'Advert',
  comic: 'Comic',
  noir: 'Mystery',
  postcard: 'Holiday',
  newspaper: 'Newsprint',
  toy: 'Toy town',
  dream: 'Asleep',
  vhs: 'Grandpa’s',
});

export const FRAME_NAMES: Readonly<Record<PhotoFrame, string>> = Object.freeze({
  none: 'Nothing',
  polaroid: 'Instant',
  postcard: 'Postcard',
  frontpage: 'Front page',
  advert: 'Advert',
  wanted: 'Wanted',
  stickers: 'Stickers',
});

/** The poses that make a picture, in the order one would try them. */
export const POSES: readonly { id: HeroGesture | null; name: string }[] = Object.freeze([
  { id: null, name: 'As it is' },
  { id: 'wave', name: 'Hello' },
  { id: 'peace', name: 'Holiday' },
  { id: 'thumbsUp', name: 'Fine' },
  { id: 'jazz', name: 'Jazz' },
  { id: 'heart', name: 'Love' },
  { id: 'flex', name: 'Strong' },
  { id: 'point', name: 'Over there' },
  { id: 'hug', name: 'Come here' },
  { id: 'bow', name: 'Thank you' },
  { id: 'dance', name: 'Dance' },
  { id: 'think', name: 'Thinking' },
  { id: 'shrug', name: 'No idea' },
  { id: 'facepalm', name: 'Oh dear' },
  { id: 'coverEyes', name: 'Not looking' },
  { id: 'salute', name: 'Yes, sir' },
  { id: 'stretch', name: 'Morning' },
  { id: 'sneeze', name: 'Ah…' },
]);

export const HOURS: readonly { id: TimeOfDay; name: string }[] = Object.freeze([
  { id: 'cycle', name: 'Now' },
  { id: 'morning', name: 'Too early' },
  { id: 'day', name: 'Lunch' },
  { id: 'golden', name: 'Golden' },
  { id: 'night', name: 'Late' },
]);

/** The rings of the lens. */
export const WHEELS = Object.freeze({ fov: 'Zoom', roll: 'Tilt', blur: 'Blur', exposure: 'Light' });

/** What stands in the finder, and on its buttons. */
export const CAMERA = Object.freeze({
  tools: { lens: 'Lens', filter: 'Filter', frame: 'Frame', pose: 'Pose', time: 'Time' },
  gone: 'Not here',
  touch: 'Drag to walk round it. Pinch to go closer. Tap for a clear view.',
  mouse: 'Drag to walk round it. Scroll to go closer. Click for a clear view.',
  keys: 'W A S D to walk round it. Plus and minus to go closer.',
  pad: 'Right stick to walk round it. Triggers to go closer.',
  take: 'Take the picture',
  share: 'Show somebody',
  save: 'Keep it',
  saved: 'Kept',
  again: 'One more',
  done: 'Done',
  file: 'Car with arms',
  blank: 'That was the inside of a glove. Once more?',
  alone: 'That one would not be shared. Keep it instead?',
});

export const FRAME_COPY = Object.freeze({
  greetings: 'GREETINGS FROM',
  town: 'HANDOVER',
  wish: 'WISH YOU WERE HERE. BRING ARMS.',
  post: 'HIGH FIVE POST',
  paper: 'The Handover',
  maker: 'NORMAL MOTORS',
  slogan: 'We make cars. Normally.',
  burst: ['NOW', 'WITH ARMS', 'both of them'],
  fine: ['Arms included. Reasons not included. Do not shake hands with a moving vehicle unless it offers.', 'Picture shows a car. Your car may be another car. Any wave is a personal gesture of the car’s and not a turn signal.'],
  wanted: 'WANTED',
  crime: 'FOR WAVING AT STRANGERS',
  reward: 'REWARD: ONE HIGH FIVE',
  approach: 'Approach with an open hand. It will do the rest.',
});

/** What is said over the finished print. */
export const PRINTS: readonly string[] = Object.freeze([
  'That is going on the fridge.',
  'Nobody blinked. Nobody can.',
  'The car says you got its good side. It has four.',
  'Frame it. Or it will frame somebody else.',
  'Slightly better than being there.',
  'Everybody moved. Lovely.',
]);
