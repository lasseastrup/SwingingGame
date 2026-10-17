import { it } from 'vitest';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim, SCENARIO_NAMES } from '../../src/character/synthetic';
import { localToChart } from '../../src/world/chart';
const world = buildPlaceholderWorld(1);
it('scenarios', () => {
  const only = process.env.SCEN;
  for (const name of SCENARIO_NAMES) {
    if (only && name !== only) continue;
    const s = new SyntheticSim(world.query, name);
    let lastMode = ''; let lastStep = '';
    const lines: string[] = [];
    for (let i = 0; i < 120 * 30; i++) {
      s.step();
      const c = localToChart(s.p.x, s.p.y, s.p.z, {x:0,y:0,z:0});
      const ev = s.events.filter(e => e.type !== 'footstep' && e.type !== 'flowLevel').map(e => e.type + (('hand' in e) ? ':' + (e as any).hand : '') + (e.type==='landed' ? ':' + (e as any).impact.toFixed(1) : '')).join(',');
      if (s.mode !== lastMode || ev || s.stepName !== lastStep) {
        lines.push(`${s.time.toFixed(2)} ${s.stepName.padEnd(8)} ${s.mode.padEnd(10)} x=${c.x.toFixed(1)} h=${c.y.toFixed(1)} z=${c.z.toFixed(1)} v=${s.v.length().toFixed(1)} th=${(s.swingAngle*57.3).toFixed(0)} ${ev}`);
        lastMode = s.mode; lastStep = s.stepName;
      }
    }
    console.log(`=== ${name}\n` + lines.slice(0, 70).join('\n'));
  }
});
