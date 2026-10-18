/**
 * M5 review of the simulation's clock (Simulation.update): regression tests for the review's
 * findings, each named in its comment. All were fixed in the M5 movement merge.
 */
import { describe, expect, it } from 'vitest';
import { newInputFrame } from '../../src/contracts/game';
import { chartSpawn } from '../../src/sim/bots';
import { Simulation } from '../../src/sim/simulation';
import { openWorld } from '../sim/helpers';

describe('review: Simulation.update and its clock', () => {
  // Finding "clock robustness" (a): the MAX_CATCH_UP clamp moves the clock's origin after the frame's
  // input has been queued against the old origin, so input that arrived during a long hitch is
  // applied as late as the hitch was long (minus 0.25 s).
  it('applies a press made during a long hitch within a frame of the hitch ending', () => {
    const sim = new Simulation(openWorld(), { spawn: chartSpawn(200, 0, 40) });
    const f = newInputFrame();
    let now = 1000;
    sim.update(f, now);
    for (let i = 0; i < 30; i++) sim.update(f, (now += 1000 / 60));
    const pressAt = now + 990; // the finger goes down 10 ms before the end of a 1 s hitch
    now += 1000;
    f.events = [{ hand: 'right', kind: 'press', time: pressAt }];
    sim.update(f, now);
    f.events = [];
    let lateMs = Infinity;
    for (let i = 0; i < 120; i++) {
      if (sim.player.handDown('right')) {
        lateMs = now - pressAt;
        break;
      }
      sim.update(f, (now += 1000 / 60));
    }
    expect(lateMs).toBeLessThan(50); // today: 760 ms
  });

  // Finding "clock robustness" (b): a non-finite clock leaves `alpha` NaN (render interpolation then
  // draws everything at NaN for that frame).
  it('keeps alpha finite when handed a non-finite clock', () => {
    const sim = new Simulation(openWorld(), { spawn: chartSpawn(200, 0, 40) });
    sim.update(newInputFrame(), 1000);
    sim.update(newInputFrame(), Number.NaN);
    expect(Number.isFinite(sim.alpha)).toBe(true);
  });
});
