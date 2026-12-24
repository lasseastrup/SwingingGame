/** What a mission is: a title, somebody with a question mark over their head, and a script. */
import type { StoryProgress } from '../contracts/game';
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
  /**
   * Whose high five starts it. The first mission follows on the commercial by itself, and the last one on the one
   * before it: theirs are there for whoever has walked out of those. Apart from that nothing begins that nobody
   * has asked for.
   */
  giver: {
    who: CastId;
    options?: ActorOptions;
    /** Where they stand, if that is not where the mission is. */
    at?(p: Places): Spot;
    /** The beat it goes on with after their five, if that is not the first: whoever finds them in the street has come down to it already. */
    beat?: string;
  };
  /** Where it is, in this city. */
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
  /** The beats of its script (`Stage.beat`) by name, in order: the places one can come back to. */
  beats: readonly string[];
  play(k: Stage, giver: Actor | null): Flow;
  /** The next one follows at once: no front page between them, and no city to go home to. */
  leadsOn?: boolean;
  /** Later, back on the street: a call from Nana, usually. Once. */
  after?(k: Stage): Flow;
}

/** Where its giver stands and waits. */
export const asks = (m: Mission, p: Places): Spot => (m.giver.at ?? m.where)(p);

/** What Play goes on with: the mission somebody is in the middle of, or else the next one there is. */
export function upNext(missions: readonly Mission[], p: StoryProgress): Mission | null {
  return missions.find((m) => m.id === p.bookmark?.mission) ?? missions.find((m) => !p.done.includes(m.id)) ?? null;
}
