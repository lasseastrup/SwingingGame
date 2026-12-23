/**
 * Anybody: a person of the crowd (life/crowd/people.ts) as an actor. The seed says who, so number 71
 * is the same person wherever the story meets them, and could well walk past later.
 *
 * Six of them have a voice and a portrait of their own (`ActorOptions.as`, bystanders.ts). And
 * whoever it is can be a statue (statue.ts).
 */
import type { ActorOptions } from '../../../contracts/story';
import { makePerson } from '../../crowd/people';
import type { Style } from '../human';
import type { ModelSource } from '../troupe';
import { personGeometry } from '../puppet/person';
import { BYSTANDERS } from './bystanders';
import { statue } from './statue';

export const PERSON: ModelSource = { key: 'person', build: personGeometry };

export function anybody(o: ActorOptions): Style {
  const s = o.as ? BYSTANDERS[o.as](o) : passer(o);
  return (o.variant as string | undefined) === 'statue' ? statue(s) : s;
}

function passer(o: ActorOptions): Style {
  const who = makePerson((o.seed ?? 1) * 7919 + 13);
  who.look.build.scale *= o.scale ?? 1;
  // Both hands free: they are going to need them.
  who.look.prop = 0;
  return {
    model: PERSON,
    look: who.look,
    mood: 'happy',
    moodK: 0.5,
    lids: who.lids,
    gait: { bounce: who.bounce, sway: who.sway, stoop: who.stoop },
    seed: ((o.seed ?? 1) * 0.6180339887) % 1,
  };
}
