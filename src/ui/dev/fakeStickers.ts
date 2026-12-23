/**
 * An album for the workbench: a name and a hint for a good part of the glyphs. The game's own list is the
 * play layer's; it is welcome to any of these.
 */
import type { AlbumView, StickerView } from '../../contracts/meta';

type Row = [art: string, name: string, hint: string, colour: string, progress?: number | 'got', rare?: boolean];
const C = { coral: '#ff6b57', teal: '#19c6b5', gold: '#ffcf3f', sky: '#6cc6ff', pink: '#ff9ec4', purple: '#8d7bff', orange: '#ff9f2e', green: '#5cc46a' };

/** Where each chapter begins, by the glyph it begins with. */
const CHAPTERS: Record<string, string> = { five: 'Hands', swing: 'Getting about', backflip: 'Tricks', bus: 'Vehicles', crane: 'Things that were standing there', pizza: 'The story', goldenGlove: 'Being somewhere' };

const ROWS: Row[] = [
  ['five', 'Pleased to Meet You', 'Give somebody a high five.', C.coral, 'got'],
  ['fiveTen', 'Ten in a Row', 'Ten high fives without a break. Your hand may tingle.', C.sky, 'got'],
  ['fiveHundred', 'A Hundred Hands', 'High-five a hundred people. Any hundred.', C.orange, 0.64],
  ['perfectFive', 'You Heard That', 'Land a perfect high five.', C.pink, 'got'],
  ['driveBy', 'Drive-by Friendliness', 'Hold SLAP and pass a crowd.', C.gold, 'got'],
  ['hug', 'Bring It In', 'Be hugged by somebody who means it.', C.teal],
  ['swing', 'Hanging About', 'Swing from something that is not yours.', C.teal, 'got'],
  ['perfectSwing', 'Let Go at the Right Time', 'Ten perfect swings. In life, one will do.', C.pink, 0.7],
  ['slingshot', 'Wheee', 'Let the city throw you.', C.green, 'got'],
  ['nearMiss', 'That Was Close', 'Miss something by very little, on purpose.', C.gold, 0.3],
  ['purpleDrift', 'Purple Is Faster', 'Drift until the smoke changes its mind.', C.coral],
  ['splash', 'Car Wash', 'Fall into the harbour.', C.gold, 'got'],
  ['backflip', 'The Wrong Way Up', 'Do a backflip and land it.', C.sky, 'got'],
  ['bail', 'Plastered', 'Do not land it.', C.green, 'got'],
  ['chain', 'One Thing After Another', 'Bank a chain of twelve.', C.gold, 0.5],
  ['times', 'Showing Off', 'Get a chain to ×10.', C.coral],
  ['bus', 'Standing Room Only', 'Land on a bus. Stay for two stops.', C.gold, 0.5],
  ['limo', 'VIP Parking', 'Land on a limousine.', C.pink],
  ['iceCream', 'Mind the Sprinkles', 'Land on the ice cream van.', C.pink],
  ['garbage', 'Smells Like Victory', 'Ride the bin lorry.', C.purple],
  ['boat', 'Not a Boat', 'Land on a boat.', C.coral, 'got'],
  ['blimp', 'Above the Fold', 'Slap the Mayor’s blimp.', C.sky, undefined, true],
  ['crane', 'Table Three', 'Deliver a pizza to a crane.', C.teal, 'got'],
  ['hydrant', 'Hydrated', 'Give a hydrant a good reason.', C.green, 0.2],
  ['bin', 'Bin There', 'Knock over fifty bins. They were asking.', C.gold, 0.42],
  ['parkingMeter', 'Time’s Up', 'Settle things with a parking meter.', C.coral],
  ['gnome', 'He Saw Everything', 'Send a gnome on holiday.', C.orange],
  ['flamingo', 'One Leg Is Enough', 'Meet a flamingo at speed.', C.teal],
  ['melon', 'Seasonal Fruit', 'Slap a melon. It is what it wanted.', C.teal, 'got'],
  ['mattress', 'Forty Winks', 'Land on something soft for once.', C.pink],
  ['pizza', 'Still Warm', 'Finish the first delivery hot.', C.sky, 'got'],
  ['hat', 'A Hat on a Hat', 'Return something tall to someone important.', C.pink],
  ['legs', 'He Walked It', 'Beat Car With Legs in a race.', C.green],
  ['ticket', 'Being a Car', 'Collect ten parking tickets.', C.gold, 0.1],
  ['cow', 'They Do That', 'Put a cow down gently.', C.coral],
  ['disguise', 'Nobody Here but Us Boxes', 'Do not be found.', C.sky],
  ['friends', 'All Together Now', 'Hold as many hands as it takes.', C.orange],
  ['moon', 'It Waved Back', 'High-five something very large.', C.purple, undefined, true],
  ['knitting', 'Sleeves', 'Finish the story. She is waiting.', C.green],
  ['goldenGlove', 'All Twenty-Four', 'Find every lost glove.', C.purple, 0.25, true],
  ['cat', 'Mister Business', 'Get him down. He was not stuck.', C.sky, 'got'],
  ['dog', 'Best Audience', 'High-five a dog. Paws count.', C.teal],
  ['pigeon', 'Local Wildlife', 'Annoy a pigeon. It started it.', C.pink, 'got'],
  ['bagel', 'Dropped Bagel', 'Apologise, in your own way.', C.gold],
  ['rain', 'Wet Paint', 'Drive through a whole shower.', C.purple, 'got'],
  ['night', 'Night Shift', 'Stay out until the lights come on.', C.coral],
  ['roundTheWorld', 'Back Where You Started', 'Go all the way round the planet.', C.green],
  ['nothing', 'Nothing', 'Do nothing at all for a minute.', C.teal],
];

export function fakeAlbum(share = 1): AlbumView {
  let page = '';
  const stickers: (StickerView & { page: string })[] = ROWS.map(([art, name, hint, colour, progress, rare], i) => ({
    id: art,
    page: (page = CHAPTERS[art] ?? page),
    name,
    hint,
    colour,
    art,
    rare: rare ?? false,
    earned: share >= 2 || (progress === 'got' && i < ROWS.length * share),
    progress: progress === 'got' ? 1 : (progress ?? 0),
  }));
  return {
    stickers,
    stats: [
      { label: 'High fives', value: '1,204' },
      { label: 'In a row, at best', value: '31' },
      { label: 'People who ducked', value: '1' },
      { label: 'Metres swung', value: '48,210' },
      { label: 'Things sent flying', value: '862' },
      { label: 'Of which bins', value: '212' },
      { label: 'Longest chain', value: '×9' },
      { label: 'Best single go', value: '12,400' },
      { label: 'Buses borrowed', value: '17' },
      { label: 'Pizzas, warm', value: '9' },
      { label: 'Pizzas, crispy', value: '4' },
      { label: 'Times wet', value: '26' },
      { label: 'Landings, all kinds', value: '116' },
    ],
  };
}
