import { it } from 'vitest';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim } from '../../src/character/synthetic';
import { localToChart } from '../../src/world/chart';
const world = buildPlaceholderWorld(1);
it('dbg', () => {
  const sim = new SyntheticSim(world.query, 'idle');
  for (let i = 0; i < 180; i++) sim.step();
  const c = (v: { x: number; y: number; z: number }) => { const r = localToChart(v.x, v.y, v.z, { x: 0, y: 0, z: 0 }); return `(${r.x.toFixed(1)},${r.y.toFixed(1)},${r.z.toFixed(1)})`; };
  console.log('hero', c(sim.snapshot.position), 'L', c(sim.snapshot.targetLeft.point), 'R', c(sim.snapshot.targetRight.point));
});
