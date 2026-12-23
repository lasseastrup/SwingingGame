/** The story (VISION §4): the advert, ten missions, the credits, and the machinery that runs them. */
import { advert } from './advert';
import { credits, LETTERS } from './credits';
import { MISSIONS } from './missions';
import type { StoryScript } from './story';

export const STORY: StoryScript = { missions: MISSIONS, advert, credits, letters: LETTERS };
export { Story } from './story';
export type { Mission } from './mission';
