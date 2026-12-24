/**
 * The sticker album (VISION §5): what there is to be earned, what it takes, and the book that notices.
 * Every sticker looks at the running tallies the career keeps (`stats`) or at what is saved anyway, so
 * nothing has to be remembered twice and an old save gets its stickers the first time it is opened.
 *
 * `art` names a drawing of the interface's (`ui/art/stickers.ts`). A riddle takes the hint's place until
 * the sticker is earned.
 */
import type { Loadout } from '../contracts/cosmetics';
import type { Progress } from '../contracts/game';
import type { StickerView } from '../contracts/meta';
import { CATALOGUE, itemKey } from './catalogue';

/** What there is to go by. */
export interface Facts {
  stat(what: string): number;
  done(mission: string): boolean;
  /** The advert has been on. */
  opened: boolean;
  level: number;
  medals: number;
  golds: number;
  /** The most lost gloves, billboards and sparks found on one planet. */
  gloves: number;
  billboards: number;
  sparks: number;
  /** Cosmetics that did not come with the car. */
  owned: number;
  owns(key: string): boolean;
  loadout: Loadout;
}

/** 0 … 1: how far along. */
type Needs = (f: Facts) => number;

export interface StickerDef {
  id: string;
  name: string;
  hint: string;
  riddle?: string;
  art: string;
  colour: string;
  rare?: boolean;
  needs: Needs;
}

const CORAL = '#ff6b57';
const MUSTARD = '#ffc23d';
const TEAL = '#2fc4b2';
const SKY = '#6cc5ff';
const PINK = '#ff9ac1';
const GRASS = '#7ccf6a';
const NIGHT = '#5a5fd0';
const PLUM = '#b06be0';

/** How many different ones `story/moments.ts` has. */
const MOMENTS = 12;

const share = (n: number, of: number): number => Math.min(1, n / of);
/** So many of something the career counts. */
const count = (what: string, of = 1): Needs => (f) => share(f.stat(what), of);
const sum = (of: number, ...what: string[]): Needs => (f) => share(what.reduce((n, w) => n + f.stat(w), 0), of);
const done = (mission: string): Needs => (f) => (f.done(mission) ? 1 : 0);
const when = (is: (f: Facts) => boolean): Needs => (f) => (is(f) ? 1 : 0);

type Row = [art: string, name: string, hint: string, needs: Needs, colour: string, more?: { id?: string; riddle?: string; rare?: boolean }];

const PAGES: readonly Row[] = [
  // ---- Hands
  ['five', 'First Contact', 'Give somebody a high five.', count('fives'), CORAL],
  ['fiveTen', 'Handy', 'Give 10 high fives.', count('fives', 10), MUSTARD],
  ['fiveHundred', 'Good With People', 'Give 100 high fives.', count('fives', 100), TEAL],
  ['fiveThousand', 'Sore but Happy', 'Give 1 000 high fives.', count('fives', 1000), PINK, { rare: true }],
  ['perfectFive', 'That Sound', 'Give 10 perfect high fives.', count('perfectFives', 10), SKY],
  ['streak', 'Receiving Line', 'Give 10 high fives in a row.', count('fivesInARow', 10), CORAL],
  ['driveBy', 'Didn’t Even Slow Down', 'Give a high five at 90 km/h.', count('fastFives'), TEAL],
  ['fistBump', 'Pat on the Back', 'Slap 25 vehicles. In a friendly way.', count('vehicle.slap', 25), MUSTARD],
  ['thumb', 'Hands-On', 'Slap 100 things.', count('slaps', 100), GRASS],
  ['jazz', 'Jazz', 'Hold jazz hands for two seconds in the air.', count('longestJazz', 4), PLUM],
  ['rock', 'Encore', 'Hold jazz hands for a minute, all in all.', count('trick.jazz', 120), CORAL],
  ['peace', 'No Hard Feelings', 'Give Inspector Clamp a high five.', count('five.norm'), SKY],
  ['heart', 'Knows Everybody', 'Give high fives to seven people whose names you know.', (f) => share(['pip', 'nana', 'mayor', 'norm', 'perigee', 'legs', 'olive', 'bo', 'moon'].filter((w) => f.stat(`five.${w}`) > 0).length, 7), PINK, { rare: true }],
  ['boxing', 'Boop', 'Give 25 high fives in boxing gloves.', count('fivesIn.boxing', 25), CORAL],
  ['mitten', 'Hand-Knitted', 'Give 25 high fives in Nana’s mittens.', count('fivesIn.mittens', 25), TEAL],
  ['paw', 'High Four', 'Give 25 high fives with your toe beans.', count('fivesIn.paws', 25), PINK],
  ['goldenGlove', 'Do Not Bite', 'Own a pair of gold gloves.', when((f) => f.owns('gloves:gold')), MUSTARD, { rare: true }],

  // ---- Getting about
  ['swing', 'Not Normal', 'Swing from something.', count('swings'), SKY],
  ['perfectSwing', 'Let Go of Things', 'Let go at the perfect moment 25 times.', count('perfectSwings', 25), TEAL],
  ['slingshot', 'Twang', 'Slingshot 10 times.', count('slingshots', 10), CORAL],
  ['nearMiss', 'Excuse Me', 'Nearly hit 25 things.', count('nearMisses', 25), MUSTARD],
  ['drift', 'Sideways Is a Direction', 'Drift 10 times.', count('drifts', 10), GRASS],
  ['purpleDrift', 'Purple Is Fine', 'Hold 5 drifts until the smoke turns purple.', count('purpleDrifts', 5), PLUM],
  ['wallRide', 'Vertical Parking', 'Drive along 25 walls.', count('walls', 25), TEAL],
  ['speed', 'It Was Like That When We Got Here', 'Reach 180 km/h.', count('topSpeed', 50), CORAL],
  ['sky', 'Above Its Station', 'Get 250 metres off the ground.', count('apex', 250), SKY],
  ['road', 'As Intended', 'Drive 10 km with your hands to yourself.', (f) => share(f.stat('metres') - f.stat('swung'), 10_000), GRASS],
  ['wind', 'Hands Full', 'Swing 25 km.', count('swung', 25_000), MUSTARD],
  ['roundTheWorld', 'Back Where You Started', 'Go all the way round the planet.', count('laps'), TEAL, { rare: true }],
  ['splash', 'Not a Boat', 'Drive into the sea.', count('splashes'), SKY],
  ['needle', 'A Good Sit-Down', 'Stand on top of the Needle.', count('highest', 148), CORAL],
  ['towers', 'Upstairs', 'Stand on 50 roofs.', count('roofs', 50), PINK],

  // ---- Tricks
  ['backflip', 'Don’t Tell Nana', 'Do a backflip.', count('trick.backflip'), CORAL],
  ['roll', 'Barrel, No Barrel', 'Do 10 rolls.', sum(10, 'trick.rollLeft', 'trick.rollRight'), TEAL],
  ['spin', 'Where Was I', 'Turn three times in one trick.', count('bestTrick', 3), MUSTARD],
  ['bail', 'Meant To', 'Land on your roof 5 times.', count('bails', 5), PLUM],
  ['disco', 'Saturday', 'Do 100 tricks.', count('tricks', 100), PINK],
  ['chain', 'And Another Thing', 'Chain 10 things together.', count('bestChain', 10), SKY],
  ['times', 'Times Table', 'Get the multiplier to ten.', count('bestMultiplier', 10), CORAL],
  ['bank', 'Going Viral', 'Win 10 000 fans with one chain.', count('bestBank', 10_000), MUSTARD, { rare: true }],

  // ---- Vehicles
  ['bus', 'Public Transport', 'Ride on top of a bus.', count('land.bus'), CORAL],
  ['taxi', 'Taxi!', 'Ride on top of a taxi.', count('land.taxi'), MUSTARD],
  ['limo', 'Somebody Important', 'Ride on top of a limousine.', count('land.limo'), NIGHT],
  ['scooter', 'Room for Two', 'Land on a scooter. Then apologise.', count('land.scooter'), PINK],
  ['tractor', 'Scenic Route', 'Ride on top of a tractor.', count('land.tractor'), GRASS],
  ['garbage', 'Smells Like Victory', 'Ride on top of a dustcart.', count('land.garbage'), TEAL],
  ['boat', 'Still Not a Boat', 'Land on a boat.', count('land.boat'), SKY],
  ['blimp', 'Sponsored', 'Stand on the blimp.', count('land.blimp'), PLUM, { rare: true }],
  ['hotAir', 'Drop In', 'Land on a hot-air balloon.', count('land.balloon'), CORAL],
  ['iceCream', 'One Scoop of Car', 'Ride on top of the ice-cream van.', count('land.icecream'), PINK],
  ['hotdog', 'With Everything', 'Ride on top of the hot-dog car.', count('land.hotdog'), MUSTARD],
  ['rushHour', 'Rush Hour', 'Drive through 100 vehicles. They land on their wheels.', count('vehicle.crash', 100), SKY],
  ['busStop', 'Bus Stop', 'Drive through a bus.', count('crash.bus'), TEAL],

  // ---- Things that were standing there
  ['cone', 'Traffic Management', 'Send 50 cones flying.', count('prop.cone', 50), CORAL],
  ['hydrant', 'Free Shower', 'Open 5 hydrants.', count('prop.hydrant', 5), SKY],
  ['bin', 'Collection Day', 'Empty 25 bins.', count('prop.bin', 25), GRASS],
  ['mailbox', 'Air Mail', 'Post 10 letterboxes.', count('prop.mailbox', 10), CORAL],
  ['parkingMeter', 'Keep the Change', 'Relieve 10 parking meters.', count('prop.parkingMeter', 10), TEAL],
  ['bench', 'We Need More Benches', 'Remove 25 benches.', count('prop.bench', 25), MUSTARD],
  ['gnome', 'He Was Looking at You', 'Launch a garden gnome.', count('prop.gnome'), PLUM],
  ['flamingo', 'Migration Season', 'Launch 10 flamingos.', count('prop.flamingo', 10), PINK],
  ['mattress', 'Soft Landing', 'Find a mattress. Hit the mattress.', count('prop.mattress'), SKY],
  ['football', 'Top Corner', 'Hit 10 footballs.', count('prop.football', 10), GRASS],
  ['duck', 'Squeak', 'Hit a rubber duck.', count('prop.duck'), MUSTARD],
  ['teddy', 'Sorry, Ted', 'You know what you did.', count('prop.teddy'), CORAL, { riddle: 'He was sitting so nicely.' }],
  ['umbrella', 'No Refunds', 'Close 10 parasols.', count('prop.parasol', 10), TEAL],
  ['melon', 'Fruit Salad', 'Break 25 melons.', count('prop.melon', 25), GRASS],
  ['bagel', 'Continental Breakfast', 'Clear 20 café tables.', count('prop.cafeTable', 20), MUSTARD],
  ['flower', 'Gardening', 'Repot 10 planters.', count('prop.planter', 10), PINK],

  // ---- The story
  ['advert', 'As Seen on Television', 'Watch the advert until it goes wrong.', when((f) => f.opened), CORAL],
  ['arms', 'It Grew Those', 'Finish CAR WITH ARMS?', done('arms'), CORAL],
  ['pizza', 'Still Warm', 'Finish CAR WITH PIZZA?', done('pizza'), MUSTARD],
  ['hat', 'Elected', 'Finish CAR WITH HAT?', done('hat'), NIGHT],
  ['legs', 'Photo Finish', 'Finish CAR WITH LEGS?', done('legs'), TEAL],
  ['ticket', 'Paid in Full', 'Finish CAR WITH TICKET?', done('ticket'), PINK],
  ['cow', 'One Careful Owner', 'Finish CAR WITH COW?', done('cow'), GRASS],
  ['disguise', 'Nothing to See Here', 'Finish CAR WITH DISGUISE?', done('disguise'), MUSTARD],
  ['friends', 'All of Them', 'Finish CAR WITH FRIENDS?', done('friends'), SKY],
  ['moon', 'Up Top', 'Finish CAR WITH MOON?', done('moon'), NIGHT, { rare: true }],
  ['knitting', 'One Size Fits You', 'Finish CAR WITH NANA?', done('nana'), PINK, { rare: true }],
  ['question', 'And That Was That', 'Drive through everybody’s names.', count('credits'), CORAL, { riddle: 'There is more road after the end.', rare: true }],
  ['announcer', 'Reshoot', 'Do a mission again. It was fine the first time.', count('missionsAgain'), PLUM],
  ['sign', 'Number One Fan', 'High five Pip 5 times.', count('five.pip', 5), CORAL],
  ['balcony', 'Room Service', 'Deliver 10 things to people who were waiting.', count('deliveries', 10), TEAL],
  ['telescope', 'Peer Reviewed', 'High five a professor.', count('five.perigee'), NIGHT],

  // ---- What goes on in the streets
  ['hug', 'People Person', 'Stop for 5 things that are going on in the street.', count('moments', 5), PINK],
  ['balloon', 'Kevin', 'Bring somebody’s balloon back.', count('moment.balloon'), CORAL],
  ['pigeon', 'Standing Ovation', 'Applaud a speech nobody else came to.', count('moment.mayor'), NIGHT],
  ['pizzaTower', 'You Are Too Thin', 'Catch a pizza you did not order.', count('moment.olive'), MUSTARD],
  ['clamp', 'That Did Not Happen', 'Be the inspector’s secret.', count('moment.norm'), SKY],
  ['rainbow', 'Good Neighbour', 'Stop for every kind of thing that goes on in the street.', count('momentKinds', MOMENTS), GRASS, { rare: true }],

  // ---- Being somewhere
  ['cat', 'He Will See You Now', 'High five Mister Business.', count('five.cat'), PLUM, { riddle: 'By appointment only.' }],
  ['rain', 'Weatherproof', 'Give 10 high fives in the rain.', count('rainFives', 10), SKY],
  ['night', 'Past Bedtime', 'Drive 3 km in the dark.', count('nightMetres', 3000), NIGHT],
  ['sunrise', 'Worth Getting Up For', 'Watch the sun come up from 100 metres.', count('sunrises'), MUSTARD, { riddle: 'It happens every day. Hardly anybody goes.' }],
  ['nothing', 'Nothing', 'Do nothing at all for a minute.', count('stillest', 60), TEAL, { riddle: 'Nothing gets you this.' }],
  ['sleepingCat', 'Do Not Disturb', 'Do nothing at all for five minutes.', count('stillest', 300), PLUM, { riddle: 'Even more nothing.', rare: true }],
  ['planet', 'A Second Opinion', 'Try another planet.', count('planets'), GRASS],
  ['lostGlove', 'Lost One?', 'Find a lost glove.', (f) => share(f.gloves, 1), MUSTARD],
  ['allGloves', 'Lost Property Office', 'Find all 24 lost gloves on one planet.', (f) => share(f.gloves, 24), CORAL, { rare: true }],
  ['shootingStar', 'Bright Ideas', 'Collect 100 sparks on one planet.', (f) => share(f.sparks, 100), MUSTARD],

  // ---- Being somebody
  ['newspaper', 'Page Eleven', 'Become an Unusual Car.', (f) => share(f.level, 1), MUSTARD],
  ['crown', 'Would You Mind', 'Become Famous. People will want pictures.', (f) => share(f.level, 5), PLUM],
  ['statue', 'Slight Resemblance', 'Become a Legend. There will be a statue.', (f) => share(f.level, 7), SKY, { rare: true }],
  ['trophy', 'Nothing Left to Prove', 'Become Bigger Than the Moon.', (f) => share(f.level, 8), CORAL, { rare: true, id: 'top' }],
  ['flag', 'Course Correction', 'Win a medal. Any medal.', (f) => share(f.medals, 1), TEAL],
  ['stopwatch', 'Time Off', 'Win 3 gold medals.', (f) => share(f.golds, 3), MUSTARD],
  ['dog', 'Walkies', 'Drive the course of the day on 5 different days.', count('days', 5), GRASS],
  ['medal', 'Heavy Neck', 'Win 8 medals.', (f) => share(f.medals, 8), CORAL],

  // ---- Having things
  ['bolt', 'Rich in Bolts', 'Earn 2 500 bolts.', count('bolts', 2500), SKY],
  ['bag', 'Retail', 'Buy something you do not need.', count('bought'), PINK],
  ['spanner', 'Accessorised', 'Own 25 accessories.', (f) => share(f.owned, 25), TEAL],
  ['horn', 'We Heard You', 'Sound the horn 100 times.', count('horns', 100), CORAL],
  ['cake', 'Statistically, It Is', 'Give a high five in the party hat.', count('fivesHat.party'), PINK],
  ['sock', 'They Do Not Get On', 'Introduce Barry and Linda to 25 people.', count('fivesIn.socks', 25), GRASS],
  ['sunglasses', 'Dressed', 'Change everything about yourself at once.', when((f) => Object.entries(f.loadout).every(([slot, id]) => !CATALOGUE.some((i) => i.slot === slot && i.id === id && i.source.by === 'start'))), NIGHT],
  ['camera', 'Say Cheese', 'Take a photograph.', count('photos'), SKY],
  ['selfie', 'Arms’ Length', 'Take a photograph while striking a pose.', count('selfies'), CORAL],
  ['map', 'You Are Here', 'Unfold the map. Never get it folded again.', count('mapOpened'), GRASS],
  ['album', 'This One', 'Open this book.', count('albumOpened'), MUSTARD, { riddle: 'You are looking at it.' }],
];

export const STICKERS: readonly StickerDef[] = Object.freeze(
  PAGES.map(([art, name, hint, needs, colour, more]): StickerDef => ({ id: more?.id ?? art, name, hint, riddle: more?.riddle, art, colour, rare: more?.rare, needs })),
);

/** What the saved progress says, as the stickers want to hear it. */
export function factsOf(p: Progress, level: number): Facts {
  const most = (r: Record<string, number[]>): number => Math.max(0, ...Object.values(r).map((l) => l.length));
  const medals = Object.values(p.medals);
  return {
    stat: (w) => p.stats[w] ?? 0,
    done: (m) => p.story.done.includes(m),
    opened: p.story.opened,
    level,
    medals: medals.length,
    golds: medals.filter((m) => m === 'gold').length,
    gloves: most(p.gloves),
    billboards: most(p.billboards),
    sparks: most(p.sparks),
    owned: p.owned.length,
    owns: (key) => p.owned.includes(key) || CATALOGUE.some((i) => i.source.by === 'start' && itemKey(i.slot, i.id) === key),
    loadout: p.loadout,
  };
}

/** Sticks in what has been earned since it last looked, and says what that was. */
export function newStickers(p: Progress, level: number): StickerDef[] {
  const f = factsOf(p, level);
  const out = STICKERS.filter((s) => !p.stickers.includes(s.id) && s.needs(f) >= 1);
  for (const s of out) p.stickers.push(s.id);
  return out;
}

export function stickerView(s: StickerDef, p: Progress, f: Facts): StickerView {
  const earned = p.stickers.includes(s.id);
  return {
    id: s.id,
    name: earned || !s.riddle ? s.name : '???',
    hint: earned || !s.riddle ? s.hint : s.riddle,
    earned,
    progress: earned ? 1 : s.riddle ? 0 : s.needs(f),
    art: s.art,
    colour: s.colour,
    rare: s.rare === true,
  };
}
