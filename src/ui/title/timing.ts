/**
 * When everything on a title card happens, in seconds after `titleCard()`. The landings are the same
 * for every word, however long, so the announcer can be cut to them: "Car with…" lands at
 * `lead`, a beat, and the word at `word`.
 */
import type { TitleCard } from '../../contracts/story';

export const TITLE = Object.freeze({
  /** The field of colour has covered the screen. */
  cover: 0.2,
  /** "CAR" lands; "WITH" `step` later. */
  lead: 0.3,
  step: 0.16,
  /** The word lands. This is the slam. */
  word: 1.2,
  /** Its question mark (or a very sure full stop), a hair behind it. */
  mark: 1.31,
  kicker: 1.85,
  finePrint: 2.15,
  /** The gag of the word, if it has one. */
  gag: 1.95,
  /** How long before the end the hand comes in to take the card away. */
  out: 0.72,
});

export interface DropTiming {
  /** The question mark comes loose and hangs by a corner. */
  loose: number;
  /** The corner gives. */
  slip: number;
  /** It has left the screen. */
  gone: number;
  /** It lands somewhere below. */
  thud: number;
  /** Its dot settles beside the word: a full stop. */
  stop: number;
  /** The title stands up straight. */
  proud: number;
}

export interface TitleTiming {
  /** Null when the card has no lead. */
  lead: number | null;
  /** From "CAR" to "WITH". */
  step: number;
  word: number;
  /** The question mark, or the full stop of someone who has nothing to ask. */
  mark: number | null;
  /** The exit begins. */
  out: number;
  end: number;
  drop: DropTiming | null;
}

/** The card's timetable, for whoever syncs a voice or a sound to it. */
export function titleTiming(card: TitleCard): TitleTiming {
  const end = Math.max(1.6, card.seconds);
  // A card too short for the beat keeps its order and gives up some of the pause.
  const k = Math.min(1, end / 2.6);
  const line = card.word || card.lead;
  const asks = line.includes('?');
  // Played in by a band: one word to a beat, and the slam on the third.
  const word = card.beat ? TITLE.lead + 2 * card.beat : TITLE.word * k;
  const t: TitleTiming = {
    lead: card.lead ? (card.beat ? TITLE.lead : TITLE.lead * k) : null,
    step: card.beat ?? TITLE.step,
    word,
    mark: card.word && /[?.!]$/.test(card.word) ? word + (TITLE.mark - TITLE.word) * k : null,
    out: end - TITLE.out * Math.min(1, k),
    end,
    drop: null,
  };
  if (card.dropQuestion !== undefined && asks) {
    const loose = Math.max(t.word + 0.5, card.dropQuestion);
    // The whole business takes 4.4 s; less if the card ends sooner, but never less than half of that.
    const p = Math.min(1, Math.max(0.5, (end - 0.5 - loose) / 4.4));
    t.drop = { loose, slip: loose + 1.75 * p, gone: loose + 2.3 * p, thud: loose + 2.62 * p, stop: loose + 3.3 * p, proud: loose + 3.55 * p };
  }
  return t;
}
