import { it } from 'vitest';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim } from '../../src/character/synthetic';
import { localToChart } from '../../src/world/chart';
const world = buildPlaceholderWorld(1);
it('dbg', () => {
  const s = new SyntheticSim(world.query, (process.env.SCEN ?? 'diving') as any);
  for (let i = 0; i < 120 * Number(process.env.T ?? 4); i++) {
    s.step();
    if (i % 12 === 0) {
      const c = localToChart(s.p.x, s.p.y, s.p.z, {x:0,y:0,z:0});
      const hc = localToChart(s.p.x + s.heading.x, s.p.y + s.heading.y, s.p.z + s.heading.z, {x:0,y:0,z:0});
      console.log(`${s.time.toFixed(2)} ${s.stepName} ${s.mode} x=${c.x.toFixed(2)} h=${c.y.toFixed(2)} z=${c.z.toFixed(2)} v=${s.v.length().toFixed(2)} head=(${(hc.x-c.x).toFixed(2)},${(hc.z-c.z).toFixed(2)}) n=${s.contactNormal.length().toFixed(2)} ${s.events.map(e=>e.type).join(',')}`);
    }
  }
});
