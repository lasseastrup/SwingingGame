/**
 * What the chain makes of things: what each move is called when it goes up on the screen, what it is
 * worth, and what counts as the same move again. The names are jokes first and labels second.
 */
import type { TrickId } from '../contracts/game';
import type { PropKind, VehicleKind } from '../contracts/life';
import type { LeafSort } from '../contracts/world';

export const PROP_MOVES: Readonly<Record<PropKind, readonly [label: string, points: number]>> = Object.freeze({
  bin: ['RUBBISH', 5],
  cone: ['CONED', 5],
  hydrant: ['FREE SHOWER', 15],
  mailbox: ['AIR MAIL', 8],
  newsbox: ['BREAKING NEWS', 8],
  bench: ['BENCHED', 8],
  cafeChair: ['MUSICAL CHAIRS', 5],
  cafeTable: ['TABLE FOR NONE', 6],
  parasol: ['THROWING SHADE', 8],
  planter: ['GARDENING', 6],
  melon: ['ONE IN A MELON', 7],
  crate: ['UNBOXING', 6],
  cardboardBox: ['SPECIAL DELIVERY', 5],
  barrier: ['NO BOUNDARIES', 6],
  sign: ['GOOD SIGN', 8],
  parkingMeter: ['TIME’S UP', 8],
  barrel: ['BARREL OF LAUGHS', 7],
  binBag: ['BAG FOR LIFE', 5],
  gnome: ['GNOME RUN', 10],
  flamingo: ['FLAMIN-GO', 10],
  lamp: ['LIGHTS OUT', 10],
  pizzaBox: ['EXTRA TOPPINGS', 6],
  hat: ['HAT TRICK', 10],
  mattress: ['GOOD NIGHT', 8],
  football: ['BACK OF THE NET', 8],
  duck: ['DUCK', 10],
  drum: ['DRUM SOLO', 8],
  letter: ['YOU’VE GOT MAIL', 4],
  clamp: ['UNCLAMPED', 12],
  glove: ['LEND A HAND', 8],
  balloon: ['POP', 5],
  teddy: ['UNBEARABLE', 8],
});

/** Through a tree, by what came off it, and what that is worth. */
export const LEAF_MOVES: Readonly<Record<LeafSort, readonly [label: string, points: number]>> = Object.freeze({
  leaves: ['BRANCHING OUT', 6],
  petals: ['PETAL TO THE METAL', 8],
  needles: ['PINES AND NEEDLES', 6],
  fronds: ['FACE PALM', 8],
});

/** With their article: "LANDED ON A BUS". */
export const VEHICLE_NAMES: Readonly<Record<VehicleKind, string>> = Object.freeze({
  hatchback: 'A HATCHBACK',
  sedan: 'A SENSIBLE CAR',
  taxi: 'A TAXI',
  van: 'A VAN',
  pickup: 'A PICKUP',
  bus: 'A BUS',
  truck: 'A TRUCK',
  pizza: 'A PIZZA VAN',
  icecream: 'AN ICE-CREAM VAN',
  garbage: 'THE BINS',
  limo: 'A VERY LONG CAR',
  hotdog: 'A HOT DOG',
  tractor: 'A TRACTOR',
  dnv: 'THE GOVERNMENT',
  scooter: 'A SCOOTER',
  boat: 'A BOAT',
  blimp: 'A BLIMP',
  balloon: 'A BALLOON',
});

/** Driven through. The big ones are worth more: there is more of them to go through. (The two that fly by themselves stay where they are.) */
export const CRASH_MOVES: Readonly<Record<Exclude<VehicleKind, 'blimp' | 'balloon'>, readonly [label: string, points: number]>> = Object.freeze({
  hatchback: ['DOWN THE HATCH', 8],
  sedan: ['NOT SO SENSIBLE', 8],
  taxi: ['TAXI FOR TAKE-OFF', 8],
  van: ['VAN GONE', 9],
  pickup: ['PICK-ME-UP', 8],
  bus: ['DIDN’T MISS THE BUS', 16],
  truck: ['KEEP ON TRUCKING', 16],
  pizza: ['THIN CRUST', 9],
  icecream: ['ICE-CREAM FLOAT', 10],
  garbage: ['TOOK THE BINS OUT', 14],
  limo: ['LONG STORY SHORT', 14],
  hotdog: ['FROM BAD TO WURST', 10],
  tractor: ['PLOUGHED THROUGH', 12],
  dnv: ['OVERRULED', 12],
  scooter: ['SCOOT', 6],
  boat: ['ROCKED THE BOAT', 12],
});

/** "BUS SURFING": standing on one that is moving. */
export function surfingLabel(kind: VehicleKind | null): string {
  switch (kind) {
    case 'bus':
      return 'BUS SURFING';
    case 'blimp':
      return 'BLIMP SURFING';
    case 'boat':
      return 'BOATING, SORT OF';
    case 'garbage':
      return 'BIN DAY';
    case 'dnv':
      return 'ABOVE THE LAW';
    case 'icecream':
      return 'BRAIN FREEZE';
    case 'hotdog':
      return 'RELISH THE MOMENT';
    default:
      return 'CAR ON A CAR';
  }
}

export const TRICK_MOVES: Readonly<Record<TrickId, readonly [move: string, label: string, points: number]>> = Object.freeze({
  frontflip: ['frontflip', 'FRONT FLIP', 20],
  backflip: ['backflip', 'BACKFLIP', 24],
  rollLeft: ['roll', 'BARREL ROLL', 18],
  rollRight: ['roll', 'BARREL ROLL', 18],
  spinLeft: ['spin', 'FULL TURN', 16],
  spinRight: ['spin', 'FULL TURN', 16],
  jazz: ['jazz', 'JAZZ HANDS', 6],
});
