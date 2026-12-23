import type { SpeakerId } from '../../contracts/story';

/** What the radio's display says while it rings: who, and what they will turn out to want. */
export const CALLING: Partial<Record<SpeakerId, { name: string; about: string }>> = {
  nana: { name: 'Nana', about: 'is ringing about her car' },
  pip: { name: 'Pip', about: 'is ringing from the living room' },
  mayor: { name: 'Mayor Biggs', about: 'is ringing with a statement' },
  norm: { name: 'Inspector Norm', about: 'is ringing in triplicate' },
  perigee: { name: 'Professor Perigee', about: 'is ringing about the Moon. Again' },
  legs: { name: 'Car With Legs', about: 'is ringing. It does not have to' },
  olive: { name: 'Chef Olive', about: 'is ringing with feeling' },
  bo: { name: 'Farmer Bo', about: 'is ringing when he gets round to it' },
  gary: { name: 'The Announcer', about: 'is ringing, legally' },
  director: { name: 'The Director', about: 'is ringing. You can hear it anyway' },
  moon: { name: 'The Moon', about: 'has never rung anybody before' },
};

/** And while somebody else has the strip for a moment: whoever rang has not hung up. */
export const STILL_THERE: readonly string[] = Object.freeze(['is still on the phone', 'heard that', 'has put the kettle on', 'is listening, politely']);
