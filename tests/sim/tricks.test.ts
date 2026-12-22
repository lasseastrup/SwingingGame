import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { DT, at, axes, makePlayer, setVelocity } from './helpers';

const names = (events: GameEvent[]): string[] => events.map((e) => e.type);
const tricksOf = (events: GameEvent[]): GameEvent[] => events.filter((e) => e.type.startsWith('trick'));

/** A player in free air over the open city, moving east, the stick at `angle` degrees left of the travel (null: centred). */
function flying(height = 60, angle: number | null = 0, tune = {}) {
  const r = makePlayer(undefined, tune);
  const { east, south } = axes(0, 0);
  r.player.setStickMode(true);
  r.player.spawn(at(0, height, 0), east);
  setVelocity(r.player, east.clone().multiplyScalar(12));
  r.player.supported = false;
  for (let i = 0; i < 3; i++) r.player.step(DT);
  if (angle !== null) {
    const a = (angle * Math.PI) / 180;
    // Left of east is north: minus south.
    const dir = east.clone().multiplyScalar(Math.cos(a)).addScaledVector(south, -Math.sin(a));
    r.player.setStick(dir, 1);
  }
  r.events.length = 0;
  return r;
}

describe('tricks (VISION §5)', () => {
  it.each([
    [0, 'frontflip'],
    [180, 'backflip'],
    [90, 'rollLeft'],
    [-90, 'rollRight'],
    [45, 'spinLeft'],
    [-45, 'spinRight'],
    [null, 'jazz'],
  ] as const)('the stick at %s° picks a %s', (angle, id) => {
    const { player, events } = flying(60, angle);
    player.slapPress();
    expect(player.tricks.id).toBe(id);
    expect(events[0]).toEqual({ type: 'trickStart', trick: id });
    expect(player.slaps).toBe(0);
  });

  it('a tap is exactly one turn, and leaves the flight alone', () => {
    const a = flying();
    const b = flying();
    a.player.slapPress();
    for (let i = 0; i < 6; i++) {
      a.player.step(DT);
      b.player.step(DT);
    }
    a.player.slapRelease();
    let largest = 0;
    for (let i = 0; i < 90; i++) {
      a.player.step(DT);
      b.player.step(DT);
      largest = Math.max(largest, a.player.tricks.angle);
    }
    expect(names(tricksOf(a.events))).toEqual(['trickStart', 'trickTurn', 'trickEnd']);
    expect(tricksOf(a.events)[2]).toEqual({ type: 'trickEnd', trick: 'frontflip', turns: 1 });
    expect(largest).toBeGreaterThan(5.5);
    expect(largest).toBeLessThan(2 * Math.PI);
    expect(a.player.tricks.id).toBeNull();
    expect(a.player.p).toEqual(b.player.p);
    expect(a.player.flow).toBeGreaterThan(b.player.flow);
  });

  it('held, it keeps turning and counting', () => {
    const { player, events } = flying(140);
    player.slapPress();
    for (let i = 0; i < 120 * 2; i++) player.step(DT);
    const turns = events.filter((e) => e.type === 'trickTurn');
    expect(turns.length).toBe(3);
    expect(player.tricks.turns).toBe(3);
  });

  it('asked for another while turning, it finishes the turn and goes into the next', () => {
    const { player, events } = flying(140, 0);
    const { south } = axes(0, 0);
    player.slapPress();
    for (let i = 0; i < 10; i++) player.step(DT);
    player.slapRelease();
    player.setStick(south, 1);
    player.slapPress();
    player.slapRelease();
    for (let i = 0; i < 120; i++) player.step(DT);
    expect(events.filter((e) => e.type === 'trickEnd')).toEqual([
      { type: 'trickEnd', trick: 'frontflip', turns: 1 },
      { type: 'trickEnd', trick: 'rollRight', turns: 1 },
    ]);
  });

  it('jazz hands become a trick when the stick is flicked after the press', () => {
    const { player } = flying(60, null);
    player.slapPress();
    for (let i = 0; i < 6; i++) player.step(DT);
    expect(player.tricks.id).toBe('jazz');
    player.setStick(axes(0, 0).east, 1);
    player.step(DT);
    expect(player.tricks.id).toBe('frontflip');
  });

  it('landing on whole turns pays out a boost; landing in the middle of one is a wipe-out', () => {
    // From 14 m up it is about 1.1 s to the ground: a tap lands clean.
    const good = flying(14);
    good.player.slapPress();
    good.player.slapRelease();
    for (let i = 0; i < 240 && !good.player.supported; i++) good.player.step(DT);
    expect(names(good.events)).toContain('boost');
    expect(good.player.boost).toBeGreaterThan(0);
    expect(good.player.mode).not.toBe('stumbling');

    // Held down, it meets the ground wherever it happens to be: pick heights until one is half round.
    let bails = 0;
    for (let h = 6; h < 14; h += 1) {
      const r = flying(h);
      r.player.slapPress();
      for (let i = 0; i < 300 && !names(r.events).some((n) => n === 'trickBail' || n === 'landed'); i++) r.player.step(DT);
      if (!names(r.events).includes('trickBail')) continue;
      bails++;
      expect(r.player.mode).toBe('stumbling');
      expect(r.player.supported).toBe(false); // it bounces
      for (let i = 0; i < 300; i++) r.player.step(DT);
      expect(r.player.mode).toBe('running'); // and gets over it
    }
    expect(bails).toBeGreaterThan(0);
    expect(bails).toBeLessThan(8);
  });

  it('a line thrown in the middle of one ends it, with only whole turns counted', () => {
    const { player, targets, events } = flying(60);
    targets.set('left', at(20, 90, -6));
    player.slapPress();
    for (let i = 0; i < 20; i++) player.step(DT);
    player.press('left', player.time);
    for (let i = 0; i < 3; i++) player.step(DT);
    expect(player.tricks.id).toBeNull();
    expect(events.find((e) => e.type === 'trickEnd')).toEqual({ type: 'trickEnd', trick: 'frontflip', turns: 0 });
  });

  it('on the ground the button is a slap', () => {
    const { player } = makePlayer();
    player.spawn(at(0, 1, 0), axes(0, 0).east);
    player.slapPress();
    expect(player.tricks.id).toBeNull();
    expect(player.slaps).toBe(1);
    player.slapPress(); // still held: not another one
    expect(player.slaps).toBe(1);
    player.slapRelease();
    player.slapPress();
    expect(player.slaps).toBe(2);
  });
});
