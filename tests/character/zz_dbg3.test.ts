import { it } from 'vitest';

import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim } from '../../src/character/synthetic';
import { FrameState } from '../../src/character/frame';
import { PoseSolver } from '../../src/character/pose';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
import { J } from '../../src/character/rig';
const world = buildPlaceholderWorld(1);
it('dbg', () => {
  const sim = new SyntheticSim(world.query, 'swinging');
  const solver = new PoseSolver();
  const f = new FrameState();
  const prev = newPlayerSnapshot();
  for (let i = 0; i < 120 * 1.4; i++) {
    copyPlayerSnapshot(sim.snapshot, prev);
    sim.step();
    for (const e of sim.events) solver.onEvent(e);
    if (i % 2 === 1) {
      f.set(prev, sim.snapshot, 1);
      solver.update(f, 1 / 60);
    }
    if (i % 12 === 11) {
      const inv = solver.wq[J.pelvis].clone().invert();
      const hip = solver.wp[J.hipL];
      const ank = solver.wp[J.ankleL].clone().sub(hip).applyQuaternion(inv);
      console.log(`${sim.time.toFixed(2)} ${f.mode} th=${(f.swingAngle*57.3).toFixed(0)} ankleL(pelvis)=${ank.toArray().map(v=>v.toFixed(2))} w=${JSON.stringify(Object.fromEntries(Object.entries(solver.weights).filter(([,v])=>v>0.01).map(([k,v])=>[k,v.toFixed(2)])))}`);
    }
  }
});
