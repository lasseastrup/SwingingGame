/**
 * Free Swing with hand-made snapshots (src/modes/free.ts): sparks collected by passing near them,
 * never twice, with the ones collected before kept; the nearest spark as the objective; the run's
 * stats.
 */
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { FreeSwingMode } from '../../src/modes/free';
import type { Spark } from '../../src/world/content/types';
import { at, placement, snapAt } from './helpers';

const sparks: Spark[] = [
  { id: 0, position: at(1100, 15, 0), kind: 'street' },
  { id: 1, position: at(1200, 15, 2), kind: 'street' },
  { id: 2, position: at(1300, 40, 0), kind: 'roof' },
  { id: 3, position: at(1400, 15, -2.5), kind: 'street' },
];

function flyAlong(mode: FreeSwingMode, x0: number, x1: number, h: number, z: number, out: GameEvent[], step = 8): void {
  let t = 0;
  for (let x = x0; x <= x1; x += step) mode.update(1 / 60, snapAt(x, h, z, (t += 0.3)), [], out);
}

describe('FreeSwingMode', () => {
  it('collects a spark the hero passes within the radius, even between two far-apart updates', () => {
    const mode = new FreeSwingMode(sparks, placement(1000, 0));
    const out: GameEvent[] = [];
    // Steps of 8 m: no update lands within 3 m of a spark, the path between them does.
    flyAlong(mode, 1004, 1500, 15, 0, out);
    expect(out).toEqual([
      { type: 'collect', kind: 'spark', id: 0, count: 1, total: 4 },
      { type: 'collect', kind: 'spark', id: 1, count: 2, total: 4 },
      { type: 'collect', kind: 'spark', id: 3, count: 3, total: 4 },
    ]);
    expect(mode.status.sparks).toEqual({ count: 3, total: 4 });
    expect(mode.isCollected(2)).toBe(false);
    // Again over the same street: nothing new.
    out.length = 0;
    flyAlong(mode, 1004, 1500, 15, 0, out);
    expect(out).toEqual([]);
  });

  it('keeps the sparks collected before and counts on from them', () => {
    const mode = new FreeSwingMode(sparks, placement(1000, 0), { collected: [1, 3, 99] });
    expect(mode.status.sparks).toEqual({ count: 2, total: 4 });
    const out: GameEvent[] = [];
    flyAlong(mode, 1004, 1500, 15, 0, out);
    expect(out).toEqual([{ type: 'collect', kind: 'spark', id: 0, count: 3, total: 4 }]);
    expect(mode.collectedIds()).toEqual([0, 1, 3]);
  });

  it('points at the nearest uncollected spark in range', () => {
    const mode = new FreeSwingMode(sparks, placement(1000, 0), { collected: [0], objectiveRange: 400 });
    mode.update(1 / 60, snapAt(1150, 15, 0, 0), [], []);
    expect(mode.status.objective).toEqual(sparks[1].position);
    mode.update(1 / 60, snapAt(2600, 15, 0, 1), [{ type: 'respawned' }], []);
    expect(mode.status.objective).toBeNull();
  });

  it('starts at the spawn it was given', () => {
    const spawn = placement(1000, 0);
    expect(new FreeSwingMode(sparks, spawn).start()).toBe(spawn);
  });

  it('keeps style points, top speed, the longest chain and laps of the planet', () => {
    const mode = new FreeSwingMode(sparks, placement(1000, 0));
    const release = (perfect: boolean): GameEvent => ({ type: 'lineReleased', hand: 'left', quality: perfect ? 1 : 0.5, perfect, boost: 4, streak: perfect ? 1 : 0 });
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(0, 15, 0, 0, { speed: 31, flowLevel: 2 }), [release(true)], out);
    mode.update(1 / 60, snapAt(5, 15, 0, 0.1, { speed: 20 }), [release(false), { type: 'landed', impact: 3, surface: 'ground', roll: false }], out);
    mode.update(1 / 60, snapAt(10, 15, 0, 0.2), [release(false)], out);
    expect(mode.stats.topSpeed).toBe(31);
    // The status carries the same tallies, live, for the HUD and the pause screen.
    expect(mode.status.stats).toBe(mode.stats);
    expect(mode.stats.longestChain).toBe(2);
    expect(mode.stats.chain).toBe(1);
    // (10·2 + 25)·3 for the perfect at level 2, 15 for each half-quality release at level 0.
    expect(mode.stats.style).toBeCloseTo(135 + 15 + 15, 6);
    // Once round the city's centre, 300 m out, in 2° steps.
    for (let k = 0; k <= 185; k++) {
      const a = (k * 2 * Math.PI) / 180;
      mode.update(1 / 60, snapAt(300 * Math.cos(a), 15, 300 * Math.sin(a), 1 + k), [], out);
    }
    expect(mode.stats.laps).toBe(1);
  });
});
