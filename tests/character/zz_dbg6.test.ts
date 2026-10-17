import { it } from 'vitest';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim, SIM_DT } from '../../src/character/synthetic';
import { HeroView } from '../../src/character/view';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
const world = buildPlaceholderWorld(1);
it('dbg', () => {
  const sim = new SyntheticSim(world.query, 'airborne');
  const hero = new HeroView();
  const prev = newPlayerSnapshot(); const next = newPlayerSnapshot();
  copyPlayerSnapshot(sim.snapshot, prev); copyPlayerSnapshot(sim.snapshot, next);
  let acc = 0; const dt = 1 / 60;
  for (let frame = 0; frame < 60 * 22.8; frame++) {
    acc += dt;
    while (acc >= SIM_DT) { copyPlayerSnapshot(next, prev); sim.step(); copyPlayerSnapshot(sim.snapshot, next); for (const e of sim.events) hero.onEvent(e); acc -= SIM_DT; }
    hero.update(prev, next, acc / SIM_DT, dt);
    if (sim.time > 22.72) {
      const sv = hero.solver as unknown as { limbs: { goal: { x: { x: number; y: number; z: number } }; pole: { x: { x: number; y: number; z: number } }; contactW: { x: number } }[]; needsSnap: boolean; lastBend: { x: number; y: number; z: number }[] };
      const l = sv.limbs[3];
      const g = l.goal.x, p = l.pole.x, b = sv.lastBend[3];
      console.log(`${sim.time.toFixed(3)} goal=(${g.x.toFixed(2)},${g.y.toFixed(2)},${g.z.toFixed(2)}) pole=(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}) cw=${l.contactW.x.toExponential(1)} bend=(${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)}) pos=${hero.frame.position.length().toFixed(3)} v=${hero.frame.speed.toFixed(2)}`);
    }
  }
}, 60000);
