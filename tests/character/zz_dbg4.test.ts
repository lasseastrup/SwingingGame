import { it } from 'vitest';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim } from '../../src/character/synthetic';
import { localToChart } from '../../src/world/chart';
const world = buildPlaceholderWorld(1);
it('dbg', () => {
  const sim = new SyntheticSim(world.query, 'swinging');
  for (let i = 0; i < 120 * 5.2; i++) {
    sim.step();
    if (i % 12 === 0 && sim.time > 1.9) {
      const c = localToChart(sim.p.x, sim.p.y, sim.p.z, { x: 0, y: 0, z: 0 });
      const r = sim.ropes.left;
      const a = localToChart(r.anchor.x, r.anchor.y, r.anchor.z, { x: 0, y: 0, z: 0 });
      console.log(`${sim.time.toFixed(2)} ${sim.mode} th=${(sim.swingAngle * 57.3).toFixed(0)} p=(${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)}) v=${sim.v.length().toFixed(1)} anchor=(${a.x.toFixed(1)},${a.y.toFixed(1)},${a.z.toFixed(1)}) L=${r.length.toFixed(1)} goal=${r.goal.toFixed(1)} ten=${r.tension.toFixed(2)}`);
    }
  }
});
