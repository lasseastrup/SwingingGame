/**
 * The energy ledger (diagnostics for tools/bots/diagnose.mjs): it books every change of the hero's
 * mechanical energy to a cause, and watching does not change what happens.
 */
import { describe, expect, it } from 'vitest';
import { CITY_LOOP_START, MasherBot, chartSpawn } from '../../src/sim/bots';
import { newEnergyLedger, type LedgerCause } from '../../src/sim/player';
import { Simulation } from '../../src/sim/simulation';
import { standIn } from './helpers';

function run(withLedger: boolean) {
  const sim = new Simulation(standIn().query, { spawn: chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]) });
  const ledger = newEnergyLedger();
  if (withLedger) {
    sim.player.ledger = ledger;
    ledger.last = sim.player.energy();
  }
  const start = sim.player.energy();
  const bot = new MasherBot({ seed: 5 });
  for (let i = 0; i < 120 * 30; i++) {
    bot.act(sim);
    sim.step();
    sim.clearEvents();
  }
  return { sim, ledger, start };
}

describe('energy ledger', () => {
  it('books every change to a cause: the causes add up to the change, nothing is left unexplained', () => {
    const { sim, ledger, start } = run(true);
    const causes = Object.keys(ledger).filter((k) => k !== 'last') as LedgerCause[];
    const total = causes.reduce((s, c) => s + ledger[c], 0);
    expect(total).toBeCloseTo(sim.player.energy() - start, 6);
    expect(Math.abs(ledger.other)).toBeLessThan(1);
    // A masher's half minute: drag takes, the pump gives.
    expect(ledger.drag).toBeLessThan(-100);
    expect(ledger.pump).toBeGreaterThan(100);
  });

  it('does not change the run', () => {
    const a = run(true).sim.snapshot;
    const b = run(false).sim.snapshot;
    expect(a.position).toEqual(b.position);
    expect(a.velocity).toEqual(b.velocity);
  });
});
