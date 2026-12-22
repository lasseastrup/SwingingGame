/** Every mission can be finished, watched and skipped, on more than one planet, and leaves nothing behind. */
import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../../src/story/missions';
import { only, theatre } from './theatre';

for (const m of MISSIONS) {
  describe(`${m.title.lead} ${m.title.word}`, () => {
    for (const skip of [false, true]) {
      it(skip ? 'can be skipped through' : 'can be played to the end', () => {
        const t = theatre({ script: only(m) });
        if (skip) t.robot['o'].skip = true;
        t.story.begin();
        const done = t.onward(() => t.story.isDone(m.id) && !t.story.busy);
        expect(done, `stuck after: ${t.robot.log.slice(-6).join(' | ')} — “${t.notes.objectives.at(-1)}”`).toBe(true);
        expect(t.notes.results).toHaveLength(1);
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
      const t = theatre({ script: only(m) });
      t.story.begin();
      t.until(() => t.story.busy, 60);
      t.until(() => false, 25);
      t.story.abort();
      expect(t.actors.size).toBe(0);
      expect(t.groups.size).toBe(0);
      expect(t.hired.size).toBe(0);
      expect(t.story.s.markers.size).toBe(0);
      expect(t.story.s.hero.held).toBe(false);
      // And taken up again.
      t.story.begin();
      t.until(() => t.story.busy, 60);
      expect(t.story.mission?.id).toBe(m.id);
    }, 60_000);
  });
}
