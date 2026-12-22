/** Fans, fame, bolts, and what they buy. */
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { newPlayerSnapshot, newProgress } from '../../src/contracts/game';
import { FAME_LEVELS } from '../../src/contracts/meta';
import { Career, fameView, levelOf } from '../../src/meta/career';
import { MISSIONS } from '../../src/story/missions';

function career() {
  const events: GameEvent[] = [];
  const c = new Career(newProgress(), (e) => void events.push(e));
  return { c, events };
}

describe('career', () => {
  it('knows its levels', () => {
    expect(levelOf(0)).toBe(0);
    expect(levelOf(499)).toBe(0);
    expect(levelOf(500)).toBe(1);
    expect(levelOf(2_000_000)).toBe(8);
    const v = fameView(1_500);
    expect(v.name).toBe('Unusual Car');
    expect(v.toNext).toBeCloseTo(0.5, 5);
    expect(v.next).toBe('Local Oddity');
    expect(fameView(FAME_LEVELS[8].fans).next).toBeNull();
  });

  it('turns a chain into fans, and enough fans into fame and what comes with it', () => {
    const { c, events } = career();
    c.onEvent({ type: 'chainBanked', fans: 300, links: 8, multiplier: 4 });
    expect(c.progress.fans).toBe(300);
    expect(c.raised).toHaveLength(0);
    c.onEvent({ type: 'chainBanked', fans: 2_300, links: 20, multiplier: 9 });
    expect(c.level).toBe(2);
    expect(events).toContainEqual({ type: 'fame', level: 2, previous: 0 });
    expect(c.raised[0].unlocked.map((i) => i.id)).toEqual(['question']);
    expect(c.owns('trail', 'question')).toBe(true);
    expect(c.progress.bolts).toBe(200);
    expect(c.stat('bestChain')).toBe(20);
  });

  it('pays a mission in full once', () => {
    const { c } = career();
    const items = c.mission('pizza', 2_000, 150, true);
    expect(items.map((i) => `${i.slot}:${i.id}`).sort()).toEqual(['gloves:mittens', 'hat:pizza']);
    expect(c.progress.fans).toBe(2_000);
    const again = c.mission('pizza', 2_000, 150, false);
    expect(again).toEqual([]);
    expect(c.progress.fans).toBe(2_200);
  });

  it('sells what can be bought, to those who can pay', () => {
    const { c } = career();
    expect(c.buy('hat', 'cone')).toBe(false);
    c.bolts(100);
    expect(c.buy('hat', 'cone')).toBe(true);
    expect(c.progress.bolts).toBe(20);
    expect(c.buy('hat', 'cone')).toBe(false);
    expect(c.equip('hat', 'cone')).toBe(true);
    expect(c.progress.loadout.hat).toBe('cone');
    expect(c.equip('hat', 'crown')).toBe(false);
    const view = c.garage((id) => MISSIONS.find((m) => m.id === id)?.title.word ?? id);
    expect(view.entries.find((e) => e.item.slot === 'hat' && e.item.id === 'cone')).toMatchObject({ owned: true, equipped: true });
    expect(view.entries.find((e) => e.item.id === 'crown')?.hint).toBe('Become Famous');
  });

  it('counts metres, but not cuts', () => {
    const { c } = career();
    const s = newPlayerSnapshot();
    c.update(s);
    for (let i = 0; i < 10; i++) {
      s.position.x += 1;
      c.update(s);
    }
    s.position.x += 500;
    c.update(s);
    expect(c.stat('metres')).toBeCloseTo(10, 5);
  });
});
