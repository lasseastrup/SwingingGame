/** Holding a button through a scene goes to its end, whatever else was going on when it began. */
import { describe, expect, it } from 'vitest';
import type { Mission } from '../../src/story/mission';
import { MISSIONS } from '../../src/story/missions';
import { only, theatre } from './theatre';

describe('a scene that is skipped', () => {
  it('ends, though its first line was still waiting for somebody in the street to finish', () => {
    let skipped = false;
    const mission: Mission = {
      ...MISSIONS[1],
      id: 'scene',
      beats: ['one'],
      *play(k) {
        yield* k.beat('one', function* (k) {
          k.chat('moment.cleaner1');
          yield* k.scene(function* (k) {
            yield* k.say('disguise.test');
            yield* k.say('disguise.madeYou');
            skipped = k.fast;
          });
        });
      },
    };
    const t = theatre({ script: only(mission) });
    t.robot['o'].skip = true;
    t.story.begin();
    expect(t.onward(() => t.story.isDone('scene') && !t.story.busy)).toBe(true);
    expect(skipped).toBe(true);
  }, 30_000);
});
