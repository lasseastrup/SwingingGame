/** What comes before the first mission and after the last: both play by themselves, and by hand. */
import { describe, expect, it } from 'vitest';
import type { StudioSet } from '../../src/story/host';
import type { Mission } from '../../src/story/mission';
import { advert } from '../../src/story/advert';
import { credits } from '../../src/story/credits';
import type { StoryScript } from '../../src/story/story';
import { theatre } from './theatre';

/** A mission in which nothing happens, for what lies around it. */
const nothing: Mission = {
  id: 'nothing',
  number: 1,
  title: { lead: 'CAR WITH', word: 'NOTHING?', line: 'title.arms', colour: 'sky' },
  giver: { who: 'norm' },
  where: (p) => p.spot(0, 0),
  place: '',
  reward: { fans: 0, bolts: 0 },
  front: { headline: '', subhead: '' },
  scenes: [],
  beats: [],
  *play() {},
};

function set(): StudioSet & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    enter: (s) => void log.push(`enter ${s}`),
    leave: () => void log.push('leave'),
    shot: (n) => void log.push(`shot ${n}`),
    set() {},
    cue: (n) => void log.push(`cue ${n}`),
  };
}

describe('the advert', () => {
  const script: StoryScript = { missions: [nothing], advert, *credits() {} };

  for (const [how, helped] of [['when somebody gives a hand', true], ['when nobody does', false]] as const) {
    it(`goes wrong on time ${how}`, () => {
      const studio = set();
      const t = theatre({ script, opened: false, studio });
      t.story.begin();
      let arms = 0;
      let first = 0;
      let second = 0;
      expect(t.play.acts.out.arms).toBeDefined();
      const over = t.untilBy(() => studio.log.includes('leave'), 150, () => {
        const a = t.play.acts.out;
        const now = a.arms === 0 ? 0 : a.rightGone ? 1 : 2;
        if (studio.log.length > 0 && !studio.log.includes('leave')) {
          if (now === 1 && arms === 0) first = t.story.s.time;
          if (now === 2 && arms === 1) second = t.story.s.time;
          arms = now;
        }
      }, helped);
      expect(over).toBe(true);
      expect(first).toBeGreaterThan(20);
      expect(second).toBeGreaterThan(first + 4);
      expect(t.notes.said.join(' ')).toContain('That’s two arms.');
      if (!helped) expect(t.notes.said).toContain('Anybody? I just need a hand!');
      expect(studio.log[0]).toBe('enter advert');
      expect(studio.log.at(-1)).toBe('leave');
      expect(studio.log).toContain('cue collapse');
      expect(t.progress.story.opened).toBe(true);
      expect(t.play.acts.out.arms).toBe(1);
      expect(t.play.acts.out.rightGone).toBe(false);
      console.log(`advert (${how}): first arm after ${first.toFixed(0)} s, over after ${t.story.s.time.toFixed(0)} s`);
    }, 30_000);
  }

  it('is not shown twice', () => {
    const studio = set();
    const t = theatre({ script, opened: true, studio });
    t.story.begin();
    t.until(() => false, 5);
    expect(studio.log).toEqual([]);
  });
});

describe('the credits', () => {
  const script: StoryScript = { missions: [nothing], *advert() {}, credits };

  for (const skip of [false, true]) {
    it(skip ? 'can be skipped through' : 'end, and then have an idea', () => {
      const t = theatre({ script });
      if (skip) t.robot['o'].skip = true;
      t.story.begin();
      const done = t.onward(() => t.notes.results.length > 0, 200);
      expect(done).toBe(true);
      if (!skip) {
        expect(t.notes.titles.map((c) => `${c.lead} ${c.word}`.trim())).toEqual(['THE END.', 'SUN WITH SUNGLASSES?']);
        // The robot leaps from name to name and misses some of what it drives past.
        expect(t.notes.small.length).toBeGreaterThan(4);
        console.log(`credits: ${t.story.s.time.toFixed(0)} s; ${t.notes.small.join(' | ')}`);
      }
      t.until(() => !t.story.busy, 5);
      t.frame();
      expect(t.actors.size).toBe(0);
      expect(t.groups.size).toBe(0);
    }, 60_000);
  }
});
