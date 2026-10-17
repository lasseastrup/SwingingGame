import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { newInputFrame } from '../../src/contracts/game';
import { CITY_LOOP_START, chartSpawn } from '../../src/sim/bots';
import { SIM_DT, Simulation } from '../../src/sim/simulation';
import { DT, at, axes, makePlayer, openWorld, setVelocity, standIn } from './helpers';

const types = (events: GameEvent[]) => events.map((e) => e.type);

describe('input (DESIGN §2.2)', () => {
  it('buffers a press with no anchor for 150 ms while the finger is down', () => {
    for (const [appearAfter, fires] of [
      [0.1, true],
      [0.2, false],
    ] as const) {
      const { player, targets, events } = makePlayer(openWorld());
      const { east } = axes(0, 0);
      player.spawn(at(0, 30, 0), east);
      player.standing = false;
      setVelocity(player, east.clone().multiplyScalar(10));
      targets.set('left', null);
      player.press('left', 0);
      expect(types(events)).toContain('lineFizzled');
      while (player.time < appearAfter) player.step(DT);
      targets.set('left', at(20, 55, -10));
      for (let i = 0; i < 5; i++) player.step(DT);
      expect(types(events).includes('lineFired')).toBe(fires);
    }
  });

  it('a buffered press does not fire once the finger is up', () => {
    const { player, targets, events } = makePlayer(openWorld());
    player.spawn(at(0, 30, 0), axes(0, 0).east);
    player.standing = false;
    targets.set('right', null);
    player.press('right', 0);
    player.step(DT);
    player.release('right', DT);
    targets.set('right', at(20, 55, 10));
    for (let i = 0; i < 10; i++) player.step(DT);
    expect(types(events)).not.toContain('lineFired');
  });

  it('applies a press in the step its timestamp falls in, keeping its exact time', () => {
    const sim = new Simulation(standIn().query, { spawn: chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]) });
    sim.syncClock(5000);
    const frame = newInputFrame();
    sim.update(frame, 5000 + 100); // 12 steps
    expect(sim.time).toBeCloseTo(12 * SIM_DT, 9);
    // A press 3.5 ms into step 15, delivered late in a frame that covers several steps.
    const pressMs = 5000 + 15 * SIM_DT * 1000 + 3.5;
    frame.events = [{ hand: 'right', kind: 'press', time: pressMs }];
    let firedAtStep = -1;
    for (let k = 0; k < 10; k++) {
      sim.update(frame, 5000 + 100 + (k + 1) * 4);
      frame.events = [];
      if (firedAtStep < 0 && sim.player.right.active) firedAtStep = Math.round(sim.time / SIM_DT);
    }
    // Fired during step 15 (the snapshot after it is at step 16), stamped with the finger's time.
    expect(firedAtStep).toBe(16);
    expect(sim.player.right.firedAt).toBeCloseTo((pressMs - 5000) / 1000, 9);
  });
});
