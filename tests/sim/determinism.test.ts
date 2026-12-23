import { describe, expect, it } from 'vitest';
import type { InputEvent, PlayerSnapshot } from '../../src/contracts/game';
import { newInputFrame } from '../../src/contracts/game';
import { CITY_LOOP_START, MasherBot, chartSpawn } from '../../src/sim/bots';
import { SIM_DT, Simulation } from '../../src/sim/simulation';
import { standIn } from './helpers';

function digest(s: PlayerSnapshot): string {
  return [s.time, s.mode, s.position.x, s.position.y, s.position.z, s.velocity.x, s.velocity.y, s.velocity.z, s.flow, s.left.length, s.right.length, s.targetLeft.point.x, s.targetRight.point.z].join(',');
}

describe('determinism (DESIGN §15.5)', () => {
  it('runs the same twice: same seed and input, identical snapshots on every step', () => {
    const world = standIn().query;
    const spawn = chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]);
    const run = () => {
      const sim = new Simulation(world, { spawn });
      const bot = new MasherBot({ seed: 11 });
      const out: string[] = [];
      for (let i = 0; i < 120 * 30; i++) {
        bot.act(sim);
        sim.step();
        out.push(digest(sim.snapshot));
      }
      return out;
    };
    const a = run();
    const b = run();
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) expect(`step ${i}: ${a[i]}`).toBe(`step ${i}: ${b[i]}`);
  }, 60_000);

  it('and so it does under the stick, whose arms swing every anchor in the head first', () => {
    const world = standIn().query;
    const run = () => {
      const sim = new Simulation(world, { spawn: chartSpawn(-600, 0) });
      sim.setControls('stick');
      const out: string[] = [];
      for (let i = 0; i < 120 * 30; i++) {
        // Round and round slowly, the button down for two thirds of every 1.5 s.
        const a = i / 900;
        sim.setStick({ x: Math.cos(a), y: 0, z: Math.sin(a) }, 1);
        if (i % 180 === 20) sim.pushAction({ kind: 'press', time: sim.inputClockNow() });
        if (i % 180 === 140) sim.pushAction({ kind: 'release', time: sim.inputClockNow() });
        sim.step();
        out.push(digest(sim.snapshot));
      }
      return out;
    };
    const a = run();
    const b = run();
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) expect(`step ${i}: ${a[i]}`).toBe(`step ${i}: ${b[i]}`);
    // It got somewhere, on its arms.
    expect(new Set(a.map((s) => s.split(',')[1])).size).toBeGreaterThan(2);
  }, 60_000);

  it('does not depend on frame timing: input lands in the step its timestamp falls in', () => {
    const world = standIn().query;
    const spawn = chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]);
    // A fixed input recording (ms on the input clock, which starts at 1000).
    const script: InputEvent[] = [];
    let t = 1000 + 100;
    for (let i = 0; i < 40; i++) {
      const hand = i % 3 === 0 ? 'left' : 'right';
      script.push({ hand, kind: 'press', time: t + 0.37 * i });
      t += 180 + ((i * 97) % 700);
      script.push({ hand, kind: 'release', time: t });
      t += 40 + ((i * 53) % 300);
    }
    const end = t + 500;
    const run = (frameMs: (k: number) => number) => {
      const sim = new Simulation(world, { spawn });
      sim.syncClock(1000);
      const frame = newInputFrame();
      const states = new Map<number, string>();
      let now = 1000;
      let next = 0;
      for (let k = 0; now < end; k++) {
        now += frameMs(k);
        frame.events = [];
        while (next < script.length && script[next].time <= now) frame.events.push(script[next++]);
        sim.update(frame, now);
        states.set(Math.round(sim.snapshot.time / SIM_DT), digest(sim.snapshot));
      }
      return states;
    };
    const steady = run(() => 1000 / 60);
    const ragged = run((k) => [7, 33, 16.7, 21, 4.2, 50, 12][k % 7]);
    let compared = 0;
    for (const [step, s] of ragged) {
      const other = steady.get(step);
      if (other === undefined) continue;
      expect(s).toBe(other);
      compared++;
    }
    expect(compared).toBeGreaterThan(200);
  }, 60_000);
});
