/** The bubble beside the buttons (`Stage.hint`, `teach`, `prompt`): there is one of it, and nobody takes away what somebody else has just said. */
import { describe, expect, it } from 'vitest';
import type { PromptView } from '../../src/contracts/story';
import type { Mission } from '../../src/story/mission';
import { MISSIONS } from '../../src/story/missions';
import { FRAME, only, theatre } from './theatre';

const slap: PromptView = { button: 'slap', action: 'tap', text: 'SLAP it' };
const hand: PromptView = { button: 'hand', action: 'hold', text: 'Hold HAND' };
const both: PromptView = { button: 'both', action: 'tap', text: 'Now both' };

describe('hints', () => {
  it('take turns, whichever was there first, and come back when they are still of use', () => {
    const of = { slap: false, hand: false, done: false, over: false };
    const mission: Mission = {
      ...MISSIONS[1],
      id: 'hints',
      beats: ['one'],
      *play(k) {
        yield* k.beat('one', function* (k) {
          k.hint(slap, () => of.slap);
          k.hint(hand, () => of.hand);
          yield* k.teach(both, () => of.done, 1);
          yield* k.until(() => of.over);
        });
      },
    };
    const t = theatre({ script: only(mission) });
    let shown: PromptView | null = null;
    const { ui } = t.story.host;
    const prompt = ui.prompt.bind(ui);
    ui.prompt = (p) => {
      shown = p;
      prompt(p);
    };
    const now = (seconds = 0.1) => {
      for (let s = 0; s < seconds; s += FRAME) t.frame(FRAME, false);
      return shown;
    };
    t.story.begin();
    expect(t.until(() => t.story.busy, 5)).toBe(true);
    expect(now()).toBe(null);
    of.slap = true;
    expect(now()).toBe(slap);
    of.hand = true;
    expect(now()).toBe(slap);
    of.slap = false;
    expect(now()).toBe(hand);
    // The first one again, and the other is done: neither has taken the other's words away.
    of.slap = true;
    expect(now()).toBe(hand);
    of.hand = false;
    expect(now()).toBe(slap);
    // Something is to be learnt now, and after that the reminder is back.
    expect(now(1.2)).toBe(both);
    of.done = true;
    expect(now()).toBe(slap);
    of.over = true;
    expect(t.until(() => !t.story.busy, 5)).toBe(true);
    expect(shown).toBe(null);
  }, 30_000);
});
