/**
 * The Normal Motors accessories catalogue (VISION §5): everything the car can wear, with its name,
 * its line of copy and how it is come by. Ids are fixed (contracts/cosmetics.ts); the looks and sounds
 * behind them belong to the character, effects and audio code.
 */
import type { CosmeticItem, CosmeticSlot, CosmeticSource, Loadout } from '../contracts/cosmetics';
import { DEFAULT_LOADOUT } from '../contracts/cosmetics';

const start: CosmeticSource = { by: 'start' };
const bolts = (price: number): CosmeticSource => ({ by: 'bolts', price });
const mission = (id: string): CosmeticSource => ({ by: 'mission', id });
const fame = (level: number): CosmeticSource => ({ by: 'fame', level });
const gloves = (count: number): CosmeticSource => ({ by: 'gloves', count });
const medals = (count: number): CosmeticSource => ({ by: 'medals', count });

type Row = [id: string, name: string, blurb: string, source: CosmeticSource];

const SHELF: { [S in CosmeticSlot]: Row[] } = {
  paint: [
    ['classic', 'Sunny Side Up', 'The colour in the brochure. They ran out of beige.', start],
    ['beige', 'Beige', 'What was ordered. Page one of the catalogue. There is no page two.', bolts(1)],
    ['cherry', 'Getaway Cherry', 'Looks fast while being looked for.', bolts(150)],
    ['mint', 'Dentist Mint', 'Reassuring. A little sharp.', bolts(150)],
    ['midnight', 'After Bedtime', 'You were never here.', bolts(200)],
    ['bubblegum', 'Bubblegum', 'Do not chew the car.', bolts(200)],
    ['taxi', 'Not a Taxi', 'People will still get in.', bolts(350)],
    ['racing', 'Makes It Faster', 'It does not make it faster.', bolts(350)],
    ['zebra', 'Stripy Horse', 'Excellent camouflage in front of a barcode.', bolts(450)],
    ['cow', 'Moo Model', 'Farmer Bo approves. The cows have questions.', mission('cow')],
    ['leopard', 'Fun Aunt', 'Arrives late. Brings gifts.', bolts(600)],
    ['melon', 'Seasonal Fruit', 'Seedless, for safety.', bolts(600)],
    ['flames', 'Small Fire', 'Decorative. Do not call anyone.', bolts(750)],
    ['cardboard', 'Disguise', 'A car, drawn on a box, on a car.', mission('disguise')],
    ['chrome', 'Look at Yourself', 'Everyone will.', bolts(1500)],
    ['galaxy', 'Outer', 'Bigger on the outside.', fame(6)],
    ['gold', 'Employee of the Month', 'There is one employee.', medals(9)],
    ['moonrock', 'Souvenir', 'You were not supposed to take any.', mission('moon')],
  ],
  gloves: [
    ['white', 'Brand New', 'Came with the arms. Nobody asks where the arms came from.', start],
    ['mittens', 'Nana’s Mittens', 'She guessed the size. She always guesses the size.', mission('pizza')],
    ['dish', 'Washing Up', 'For filthy tricks.', bolts(120)],
    ['boxing', 'Gentle Giants', 'Every high five is a boop.', bolts(250)],
    ['oven', 'Oven Mitts', 'Hot hands. Properly rated.', bolts(250)],
    ['surgeon', 'Doctor in the House', 'Is there one? No. Just the gloves.', bolts(300)],
    ['foam', 'Biggest Fan', 'Number one, twice.', fame(3)],
    ['socks', 'Barry and Linda', 'They do not get on.', gloves(6)],
    ['paws', 'Toe Beans', 'Mister Business is not flattered.', gloves(12)],
    ['lobster', 'Catch of the Day', 'Applauds sideways.', bolts(700)],
    ['gold', 'Midas', 'Everything it touches is a door handle.', gloves(24)],
    ['moon', 'Moonlight', 'On loan.', mission('moon')],
    ['wool', 'Good as New', 'Better. Those are wool.', mission('nana')],
  ],
  hat: [
    ['none', 'Nothing', 'A bold choice. The wind says thank you.', start],
    ['cone', 'Traffic Cone', 'Technically it is the road’s.', bolts(80)],
    ['party', 'It’s Somebody’s Birthday', 'Statistically, it always is.', bolts(100)],
    ['pizza', 'Emergency Pizza', 'In case.', mission('pizza')],
    ['propeller', 'Propeller', 'Adds up to one per cent more flying.', bolts(200)],
    ['beret', 'The Artist', 'It is not a car. It is a *work*.', bolts(220)],
    ['chef', 'Yes, Chef', 'Rises when you do.', bolts(260)],
    ['cat', 'Mister Business', 'You do not wear him. He is on you.', mission('arms')],
    ['mayor', 'The Office', 'Comes with responsibilities. Ignore them.', mission('hat')],
    ['cowboy', 'This Town', 'Is quite big, actually.', bolts(400)],
    ['nest', 'Tenants', 'They pay in singing.', bolts(400)],
    ['siren', 'Wee-Woo', 'Not an emergency vehicle. Emotionally, perhaps.', bolts(500)],
    ['plant', 'Fernanda', 'Water twice a week.', bolts(320)],
    ['umbrella', 'Forecast', 'It says rain. It always says rain.', bolts(360)],
    ['viking', 'Pillage People', 'Mostly gift shops.', bolts(550)],
    ['wig', 'Big Hair', 'From the picture you showed them.', bolts(650)],
    ['tinfoil', 'The Professor’s Spare', 'It is for *leftovers*, she says.', mission('friends')],
    ['cow', 'Cow', 'She got on by herself.', mission('cow')],
    ['crown', 'Car King', 'Elected by nobody. Cheered by everybody.', fame(5)],
    ['halo', 'Good Car', 'Yes you are.', mission('nana')],
  ],
  eyes: [
    ['standard', 'Headlights', 'Wide open. Take it all in.', start],
    ['sleepy', 'Monday', 'It has seen the calendar.', bolts(120)],
    ['lashes', 'Good Morning', 'Wiped, waxed, wonderful.', bolts(160)],
    ['brows', 'Opinions', 'It did not say anything. It did not have to.', bolts(160)],
    ['reading', 'Nana’s Other Pair', 'They were on her head.', bolts(240)],
    ['cinema', 'In Depth', 'Everything is coming straight at you. It was anyway.', bolts(300)],
    ['googly', 'Googly', 'Legally these are eyes.', bolts(380)],
    ['sunglasses', 'Established', 'A gift from someone with legs.', mission('legs')],
    ['monocle', 'Old Money', 'Inherited a roundabout.', bolts(800)],
    ['hearts', 'Smitten', 'With whom? With everyone.', fame(4)],
  ],
  wheels: [
    ['standard', 'Round', 'The original shape, and still the best.', start],
    ['wagon', 'Vintage', 'No refunds since 1840.', bolts(220)],
    ['cookie', 'Biscuit', 'Do not drive through milk.', bolts(300)],
    ['donut', 'Doughnut', 'Now you can do two kinds.', bolts(400)],
    ['melon', 'Melon', 'Goes everywhere. Once.', bolts(400)],
    ['cheese', 'Rolling Gouda', 'Mice will follow. Let them.', bolts(520)],
    ['vinyl', 'Hi-Fi', 'Skids sound terrific.', bolts(680)],
    ['monster', 'Overcompensating', 'For what? For the road.', bolts(900)],
    ['gold', 'Goldies', 'For the car that has finished.', medals(5)],
  ],
  trail: [
    ['none', 'Air', 'Classic. Free. Everywhere.', start],
    ['bubbles', 'Bath Night', 'Squeaky clean getaway.', bolts(300)],
    ['petals', 'Wedding Exit', 'Congratulations to whoever it was.', bolts(300)],
    ['confetti', 'Paperwork', 'Shredded by the Department itself.', mission('ticket')],
    ['stars', 'Small Hours', 'Five out of five.', bolts(450)],
    ['rainbow', 'After the Rain', 'No gold at the end. We checked.', bolts(600)],
    ['pizza', 'Extra Toppings', 'Olive must never know.', bolts(500)],
    ['question', 'Wait, What?', 'What everybody behind you is thinking.', fame(2)],
    ['moondust', 'Moondust', 'Gets everywhere.', mission('moon')],
  ],
  horn: [
    ['beep', 'Beep', 'Does what it says.', start],
    ['duck', 'Quack', 'Ducks will hold you to it.', bolts(120)],
    ['clown', 'Honk Honk', 'Room for eleven more.', bolts(180)],
    ['moo', 'Moo', 'Answers itself in the countryside.', mission('cow')],
    ['doorbell', 'Ding-Dong', 'The whole street will get up.', bolts(240)],
    ['trombone', 'Wah-Wah', 'For other people’s parking.', bolts(300)],
    ['meow', 'Meow', 'He did it in one take.', bolts(300)],
    ['opera', 'Soprano', 'Shatters nothing. Moves everyone.', bolts(550)],
    ['crowd', 'Hey!', 'Forty people in the boot.', fame(4)],
    ['gary', 'The Announcer', '“Beep.” (He is a professional.)', mission('nana')],
  ],
  engine: [
    ['petrol', 'Engine', 'Goes brum.', start],
    ['mouth', 'Done by Mouth', 'Goes brum, but it is a man called Phil.', bolts(350)],
    ['sewing', 'Overlocker', 'Hems as you go.', bolts(350)],
    ['kazoo', 'Kazoo', 'Sorry.', bolts(450)],
    ['purr', 'Purr', 'Runs on being stroked.', bolts(650)],
    ['spaceship', 'Prototype', 'From the Department of Not Yet.', fame(7)],
  ],
};

export const CATALOGUE: readonly CosmeticItem[] = Object.freeze(
  (Object.keys(SHELF) as CosmeticSlot[]).flatMap((slot) => SHELF[slot].map(([id, name, blurb, source]) => ({ id, slot, name, blurb, source }))),
);

/** An item's key in saved progress: ids repeat across slots (`gold` paint, `gold` gloves). */
export function itemKey(slot: CosmeticSlot, id: string): string {
  return `${slot}:${id}`;
}

export function findItem(slot: CosmeticSlot, id: string): CosmeticItem | null {
  return CATALOGUE.find((i) => i.slot === slot && i.id === id) ?? null;
}

/** A loadout with every id the catalogue does not know (an older or newer save) put back to the default. */
export function knownLoadout(l: Loadout): Loadout {
  const out = { ...DEFAULT_LOADOUT } as unknown as Record<string, string>;
  for (const slot of Object.keys(DEFAULT_LOADOUT) as CosmeticSlot[]) if (findItem(slot, l[slot])) out[slot] = l[slot];
  return out as unknown as Loadout;
}
