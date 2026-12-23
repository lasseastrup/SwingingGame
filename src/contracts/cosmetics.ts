/**
 * What the car wears (VISION §5). The catalogue with names, jokes and prices is
 * `src/meta/catalogue.ts`; the looks are made by `src/character/`, `src/fx/` (trails) and
 * `src/audio/` (horns, engines), keyed by these ids.
 *
 * Owned by the orchestrator: change requests go through it.
 */

export type CosmeticSlot = 'paint' | 'gloves' | 'hat' | 'eyes' | 'wheels' | 'trail' | 'horn' | 'engine';

export type PaintId =
  | 'classic' | 'beige' | 'cherry' | 'mint' | 'midnight' | 'bubblegum' | 'taxi' | 'zebra' | 'cow' | 'leopard' | 'racing'
  | 'flames' | 'melon' | 'chrome' | 'gold' | 'galaxy' | 'cardboard' | 'moonrock';
export type GlovesId = 'white' | 'mittens' | 'boxing' | 'dish' | 'oven' | 'surgeon' | 'foam' | 'lobster' | 'socks' | 'paws' | 'gold' | 'moon' | 'wool';
export type HatId =
  | 'none' | 'mayor' | 'cone' | 'cat' | 'pizza' | 'crown' | 'propeller' | 'chef' | 'cowboy' | 'beret' | 'viking' | 'party' | 'nest'
  | 'siren' | 'halo' | 'umbrella' | 'plant' | 'wig' | 'tinfoil' | 'cow';
export type EyesId = 'standard' | 'sleepy' | 'lashes' | 'brows' | 'sunglasses' | 'monocle' | 'googly' | 'cinema' | 'hearts' | 'reading';
export type WheelsId = 'standard' | 'gold' | 'cheese' | 'donut' | 'cookie' | 'wagon' | 'monster' | 'melon' | 'vinyl';
export type TrailId = 'none' | 'rainbow' | 'bubbles' | 'petals' | 'confetti' | 'stars' | 'pizza' | 'question' | 'moondust';
export type HornId = 'beep' | 'clown' | 'moo' | 'gary' | 'opera' | 'duck' | 'doorbell' | 'trombone' | 'crowd' | 'meow';
export type EngineId = 'petrol' | 'mouth' | 'kazoo' | 'purr' | 'sewing' | 'spaceship';

export interface Loadout {
  paint: PaintId;
  gloves: GlovesId;
  hat: HatId;
  eyes: EyesId;
  wheels: WheelsId;
  trail: TrailId;
  horn: HornId;
  engine: EngineId;
}

export const DEFAULT_LOADOUT: Readonly<Loadout> = Object.freeze({
  paint: 'classic',
  gloves: 'white',
  hat: 'none',
  eyes: 'standard',
  wheels: 'standard',
  trail: 'none',
  horn: 'beep',
  engine: 'petrol',
});

/** How an item is come by: bought, or given. */
export type CosmeticSource =
  | { by: 'start' }
  | { by: 'bolts'; price: number }
  | { by: 'mission'; id: string }
  | { by: 'fame'; level: number }
  | { by: 'gloves'; count: number }
  | { by: 'medals'; count: number };

export interface CosmeticItem {
  id: string;
  slot: CosmeticSlot;
  name: string;
  /** One line of catalogue copy. */
  blurb: string;
  source: CosmeticSource;
}
