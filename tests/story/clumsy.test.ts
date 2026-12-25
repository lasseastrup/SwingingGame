/**
 * Somebody who is not very good at it. The robot of the other tests never comes second, never waves when
 * it should not and never drives into anything; players do, and the story has to go on for them as well.
 */
import { describe, expect, it } from 'vitest';
import type { Mission } from '../../src/story/mission';
import { disguise } from '../../src/story/missions/disguise';
import { friends } from '../../src/story/missions/friends';
import { legs } from '../../src/story/missions/legs';
import { pizza } from '../../src/story/missions/pizza';
import { only, theatre } from './theatre';

/** The mission up to where it asks for something. */
function upTo(m: Mission, objective: string, walking = false) {
  const t = theatre({ script: only(m), walking });
  t.story.begin();
  expect(t.onward(() => t.notes.objectives.at(-1)?.startsWith(objective) ?? false), `never asked for “${objective}”`).toBe(true);
  return t;
}
type Theatre = ReturnType<typeof upTo>;

/** And from here on by somebody who can. */
function finished(t: Theatre, m: Mission): void {
  const done = t.onward(() => t.story.isDone(m.id) && !t.story.busy);
  expect(done, `stuck after: ${t.robot.log.slice(-6).join(' | ')} — “${t.notes.objectives.at(-1)}”`).toBe(true);
  t.frame();
  expect(t.actors.size + t.groups.size + t.hired.size).toBe(0);
  expect(t.play.carry.item).toBeNull();
  expect(t.sim.current.gravityScale).toBe(1);
  expect(t.story.s.hero.held).toBe(false);
}

/** How often a line has been said. */
const times = (t: Theatre, line: string): number => t.notes.said.filter((s) => s.includes(line)).length;

describe('a player who loses', () => {
  it('comes second to a car with legs, twice', () => {
    const t = upTo(legs, 'First to the Needle', true);
    for (let n = 1; n <= 2; n++) {
      // Half the way, and there they stay and look at the view.
      const been = t.robot.log.length;
      expect(t.until(() => t.robot.log.length >= been + 4, 30)).toBe(true);
      expect(t.untilBy(() => times(t, 'I’ve got all leg') === n, 260, () => {}, false), `he never got there (${n})`).toBe(true);
      // Back at the start, both of them, and the buttons are the player's again.
      expect(t.untilBy(() => t.notes.shouts.filter((s) => s === 'GO').length === n + 1, 30, () => {}, false)).toBe(true);
      expect(t.story.s.hero.held).toBe(false);
      expect(t.actors.size).toBe(1);
    }
    finished(t, legs);
  }, 60_000);

  it('lets the arms out in front of the Inspector', () => {
    const t = upTo(disguise, 'Drive normally');
    // Not driving at all is not normal either.
    expect(t.untilBy(() => times(t, 'ARMS!') > 0 && t.play.acts.out.arms === 1, 60, () => {}, false), 'he never noticed').toBe(true);
    expect(t.untilBy(() => !t.story.s.hero.held && t.play.acts.out.arms < 0.5, 20, () => {}, false)).toBe(true);
    expect(t.play.acts.out.disguise).toBe(true);
    finished(t, disguise);
    expect(t.play.acts.out.disguise).toBe(false);
  }, 60_000);

  it('drives like a lunatic with five pizzas, and has five pizzas', () => {
    const t = upTo(pizza, 'Table one');
    // From one wall into the next for a good while, and through every pizza van there is.
    let n = 0;
    const mad = () => {
      t.play.carry.leanX = n % 40 < 20 ? 2 : -2;
      if (++n % 60 === 0) t.host.emit({ type: 'vehicleHit', vehicle: 'pizza', position: t.sim.current.position, speed: 20, how: 'crash' });
    };
    t.untilBy(() => false, 20, mad, false);
    expect(t.play.carry.item).toBe('pizza');
    expect(t.play.carry.count).toBe(5);
    // What fell on the road was the van’s, and Olive has seen it. (Once: a van is not made of pizzas.)
    expect(t.notes.shouts.filter((s) => s === 'SPLAT').length).toBeGreaterThan(2);
    expect(times(t, 'four cheese')).toBe(1);
    finished(t, pizza);
  }, 60_000);

  it('drives into things until everybody has let go', () => {
    const t = upTo(friends, 'Hold on to people');
    const held = () => t.notes.shouts.filter((s) => ['GOT YOU', 'ME TOO', 'HOLD TIGHT', 'AND YOU', 'ROOM FOR ONE MORE'].includes(s)).length;
    expect(t.until(() => held() === 3, 40)).toBe(true);
    const light = t.sim.current.gravityScale;
    for (let i = 0; i < 5; i++) {
      t.host.emit({ type: 'stumble' });
      t.frame(1 / 30, false);
    }
    // Three were held, and more than three cannot be lost.
    expect(t.notes.shouts.filter((s) => s === 'OOPS')).toHaveLength(3);
    expect(t.sim.current.gravityScale).toBeGreaterThan(light);
    finished(t, friends);
  }, 60_000);
});
