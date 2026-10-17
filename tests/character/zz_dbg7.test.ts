import { it } from 'vitest';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim, SIM_DT } from '../../src/character/synthetic';
import { HeroView } from '../../src/character/view';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
const world = buildPlaceholderWorld(1);
it('dbg', () => {
  const sim = new SyntheticSim(world.query, 'zipping');
  const hero = new HeroView();
  const prev = newPlayerSnapshot(); const next = newPlayerSnapshot();
  copyPlayerSnapshot(sim.snapshot, prev); copyPlayerSnapshot(sim.snapshot, next);
  let acc = 0; const dt = 1 / 60;
  for (let frame = 0; frame < 60 * 18.45; frame++) {
    acc += dt;
    while (acc >= SIM_DT) { copyPlayerSnapshot(next, prev); sim.step(); copyPlayerSnapshot(sim.snapshot, next); for (const e of sim.events) hero.onEvent(e); acc -= SIM_DT; }
    hero.update(prev, next, acc / SIM_DT, dt);
    if (sim.time > 18.37) {
      const s = hero.solver as unknown as { contacts: { point: { x: number; y: number; z: number } }[]; limbs: { contactW: { x: number }; goal: { x: { x: number; y: number; z: number } } }[] };
      const f = hero.frame;
      const rel = (p: { x: number; y: number; z: number }) => `(${(p.x - f.position.x).toFixed(2)},${(p.y - f.position.y).toFixed(2)},${(p.z - f.position.z).toFixed(2)})`;
      console.log(`${sim.time.toFixed(3)} ${f.mode} contactL=${rel(s.contacts[2].point)} cw=${s.limbs[2].contactW.x.toFixed(3)} goal=${JSON.stringify(s.limbs[2].goal.x)} n=(${f.normal.x.toFixed(2)},${f.normal.y.toFixed(2)},${f.normal.z.toFixed(2)}) v=(${f.velocity.x.toFixed(1)},${f.velocity.y.toFixed(1)},${f.velocity.z.toFixed(1)})`);
    }
  }
}, 60000);
