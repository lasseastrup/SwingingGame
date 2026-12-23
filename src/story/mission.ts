/** What a mission is: a title, somebody with a question mark over their head, and a script. */
import type { Actor, ActorOptions, CastId, TitleCard } from '../contracts/story';
import type { Flow } from './flow';
import type { PieceKind } from './pieces';
import type { Places, Spot } from './places';
import type { Stage } from './stage';

export interface Mission {
  /** 'pizza': what progress remembers it by, and what cosmetics name as their source. */
  id: string;
  number: number;
  title: { lead: string; word: string; line: string; colour: NonNullable<TitleCard['colour']>; finePrint?: string };
  /** Who starts it with a high five; null when it follows on by itself. */
  giver: { who: CastId; options?: ActorOptions } | null;
  /** Where they stand, in this city. */
  where(p: Places): Spot;
  /** The time of day it opens at, by the sun over that place; without it, whatever time it is. */
  hour?: number;
  /** For the map: "Slice of Life, the high street". */
  place: string;
  reward: { fans: number; bolts: number };
  /** What *The Handover* made of it. */
  front: { headline: string; subhead: string };
  /** The scenes of the script it speaks, to have their voices ready. */
  scenes: readonly string[];
  /** Its stage furniture, to be built before the curtain goes up. */
  furniture?: readonly PieceKind[];
  play(k: Stage, giver: Actor | null): Flow;
  /** The next one follows at once: no front page between them, and no city to go home to. */
  leadsOn?: boolean;
  /** Later, back on the street: a call from Nana, usually. Once. */
  after?(k: Stage): Flow;
}
