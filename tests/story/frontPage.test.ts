/** The picture on the front page: the last one taken, or one more if that is there no longer. */
import { expect, it } from 'vitest';
import type { Mission } from '../../src/story/mission';
import { MISSIONS } from '../../src/story/missions';
import { only, theatre } from './theatre';

/** The number of the photograph that is printed; `after` its first one something happens. */
async function printed(after: (t: ReturnType<typeof theatre>) => void): Promise<number | undefined> {
  const mission: Mission = {
    ...MISSIONS[1],
    id: 'scene',
    beats: ['one'],
    *play(k) {
      k.photograph();
      yield* k.wait(0.5);
      after(t);
      yield* k.wait(0.5);
    },
  };
  const t = theatre({ script: only(mission) });
  let taken = 0;
  t.host.photograph = async () => ({ width: ++taken }) as HTMLCanvasElement;
  t.story.begin();
  for (let i = 0; i < 600 && !t.notes.results.length; i++) {
    t.frame();
    await null;
  }
  return t.notes.results[0]?.photo?.width;
}

it('is the one the mission took', async () => {
  expect(await printed(() => {})).toBe(1);
});

it('is taken again if the graphics card went, and the first one with it', async () => {
  expect(await printed((t) => t.story.losePhotograph())).toBe(2);
});
