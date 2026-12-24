/**
 * Every mission can be finished, watched and skipped, and leaves nothing behind.
 *
 * That is on the planet everybody starts with. Other cities have other streets, so before a change to where
 * things happen (`src/story/places.ts`) try some of those too:
 *
 *   SEEDS=1,77,4242 npx vitest run tests/story/missions.test.ts -t "played to the end"
 *
 * And at thirty frames a second. After a change to anything that is moved frame by frame, a slow phone's too
 * (no frame is longer than a tenth of a second, `GameApp`'s MAX_DT):
 *
 *   FPS=10 npx vitest run tests/story/missions.test.ts
 */
import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../../src/story/missions';
import { DEFAULT_PLANET_SEED } from '../../src/world/planet/config';
import { only, theatre } from './theatre';

const SEEDS = process.env.SEEDS ? process.env.SEEDS.split(',').map(Number) : [DEFAULT_PLANET_SEED];

for (const seed of SEEDS) for (const m of MISSIONS) {
  // The first one follows on the commercial (there is none to be seen here), the others on a high five.
  const opened = m !== MISSIONS[0];
  describe(`${m.title.lead} ${m.title.word}${SEEDS.length > 1 || process.env.SEEDS ? ` on planet ${seed}` : ''}`, () => {
    for (const skip of [false, true]) {
      it(skip ? 'can be skipped through' : 'can be played to the end', () => {
        const t = theatre({ seed, script: only(m), opened });
        if (skip) t.robot['o'].skip = true;
        t.story.begin();
        const done = t.onward(() => t.story.isDone(m.id) && !t.story.busy);
        expect(done, `stuck after: ${t.robot.log.slice(-6).join(' | ')} — “${t.notes.objectives.at(-1)}”`).toBe(true);
        expect(t.notes.results).toHaveLength(1);
        // Every beat it says it has, in that order, and there is none to come back to any more.
        expect(t.notes.beats).toEqual([...m.beats]);
        expect(t.progress.story.bookmark).toBeNull();
        t.frame();
        // Nothing of it is left on the street, and the car is an ordinary one again.
        expect(t.actors.size).toBe(0);
        expect(t.groups.size).toBe(0);
        expect(t.hired.size).toBe(0);
        expect(t.play.hands.offers.size + t.play.hands.things.size + t.play.throws.catchers.size).toBe(0);
        expect(t.play.carry.item).toBeNull();
        expect(t.sim.current.gravityScale).toBe(1);
        expect(t.story.s.markers.size).toBe(0);
        expect(t.story.s.hero.held).toBe(false);
        if (!skip) {
          console.log(`${m.id}: ${t.story.s.time.toFixed(0)} s, ${t.notes.said.length} lines, objectives: ${t.notes.objectives.join(' / ')}`);
        }
      }, 60_000);
    }

    it('can be left in the middle', () => {
      const t = theatre({ seed, script: only(m), opened });
      t.story.begin();
      t.until(() => t.story.busy, 60);
      t.until(() => false, 25);
      t.story.abort();
      expect(t.actors.size).toBe(0);
      expect(t.groups.size).toBe(0);
      expect(t.hired.size).toBe(0);
      expect(t.story.s.markers.size).toBe(0);
      expect(t.story.s.hero.held).toBe(false);
      // And taken up again, by itself and where it was left.
      const at = { ...t.progress.story.bookmark! };
      expect(at.mission).toBe(m.id);
      t.story.begin();
      t.frame();
      expect(t.story.mission?.id).toBe(m.id);
      expect(t.progress.story.bookmark).toEqual(at);
    }, 60_000);
  });
}
