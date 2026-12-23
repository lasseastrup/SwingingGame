/**
 * The album for the workbench: the game's own stickers and their own rules, with the career of somebody
 * who has been playing for a while behind them.
 */
import { DEFAULT_LOADOUT } from '../../contracts/cosmetics';
import type { AlbumView, StickerView } from '../../contracts/meta';
import { STICKERS, stickerView, type Facts } from '../../meta/stickers';
import { newProgress } from '../storage';

/** Where each chapter begins, by the sticker it begins with. */
const CHAPTERS: Record<string, string> = {
  five: 'Hands',
  swing: 'Getting about',
  backflip: 'Tricks',
  bus: 'Vehicles',
  cone: 'Things that were standing there',
  advert: 'The story',
  cat: 'Being somewhere',
  newspaper: 'Being somebody',
  bolt: 'Having things',
};

const STATS: Record<string, number> = {
  fives: 412, fivesInARow: 31, perfectFives: 7, fastFives: 3, slaps: 862, 'vehicle.slap': 19, longestJazz: 4, 'trick.jazz': 44, 'five.pip': 3, 'five.nana': 1, 'five.mayor': 1, 'five.norm': 1, 'fivesIn.mittens': 11,
  swings: 940, perfectSwings: 18, slingshots: 26, nearMisses: 14, drifts: 41, purpleDrifts: 2, walls: 12, topSpeed: 46, apex: 212, metres: 61_840, swung: 14_210, splashes: 6, highest: 96, roofs: 23,
  'trick.backflip': 8, 'trick.rollLeft': 3, 'trick.rollRight': 2, bestTrick: 2, bails: 9, tricks: 64, bestChain: 9, bestMultiplier: 7, bestBank: 4200,
  'land.bus': 4, 'land.taxi': 1, 'land.garbage': 1, 'land.boat': 1, 'land.icecream': 1,
  props: 1204, 'prop.cone': 38, 'prop.hydrant': 5, 'prop.bin': 21, 'prop.mailbox': 3, 'prop.parkingMeter': 10, 'prop.bench': 27, 'prop.gnome': 1, 'prop.flamingo': 2, 'prop.duck': 1, 'prop.melon': 25, 'prop.cafeTable': 9, 'prop.planter': 4,
  missionsAgain: 1, deliveries: 9, 'five.cat': 1, rainFives: 4, nightMetres: 3100, stillest: 71, bolts: 1840, bought: 3, horns: 58, photos: 4, mapOpened: 6, albumOpened: 3,
};

const NUMBERS: AlbumView['stats'] = [
  { label: 'High fives given', value: '412' },
  { label: 'Most in a row', value: '31' },
  { label: 'Driven, in one sense or another', value: '61.8 km' },
  { label: 'Of which: not on the road', value: '14.2 km' },
  { label: 'Fastest (allegedly)', value: '166 km/h' },
  { label: 'Highest', value: '212 m' },
  { label: 'Tricks', value: '64' },
  { label: 'Tricks, in the other sense', value: '9' },
  { label: 'Longest chain', value: '9' },
  { label: 'Most fans at once', value: '4,200' },
  { label: 'Things sent flying', value: '1,204' },
  { label: 'Benches', value: '27' },
  { label: 'Vehicles patted', value: '19' },
  { label: 'Things delivered', value: '9' },
  { label: 'Times the horn was necessary', value: '58' },
  { label: 'Times it was necessary', value: '0' },
];

/** `share` of what a while of playing brings: 0 an empty album, 1 a good start, 2 all of it. */
export function fakeAlbum(share = 1): AlbumView {
  const facts: Facts = {
    stat: (what) => (STATS[what] ?? 0) * share,
    done: (mission) => share >= 1 && ['arms', 'pizza', 'hat'].includes(mission),
    opened: share > 0,
    level: Math.round(2 * share),
    medals: Math.round(3 * share),
    golds: Math.round(share),
    gloves: Math.round(7 * share),
    billboards: 2,
    sparks: 46 * share,
    owned: Math.round(9 * share),
    owns: () => false,
    loadout: DEFAULT_LOADOUT,
  };
  const p = newProgress();
  p.stickers = STICKERS.filter((s) => share >= 2 || s.needs(facts) >= 1).map((s) => s.id);
  let page = '';
  const stickers: (StickerView & { page: string })[] = STICKERS.map((s) => ({ ...stickerView(s, p, facts), page: (page = CHAPTERS[s.id] ?? page) }));
  return { stickers, stats: NUMBERS, clippings: [], photos: [] };
}
