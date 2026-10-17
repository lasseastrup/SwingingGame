import { it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim, SIM_DT } from '../../src/character/synthetic';
import { HeroView } from '../../src/character/view';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
import { PARENT } from '../../src/character/rig';
const world = buildPlaceholderWorld(1);
it('limb', () => {
  const sim = new SyntheticSim(world.query, (process.env.SCEN ?? 'tour') as never);
  const hero = new HeroView();
  const prev = newPlayerSnapshot(); const next = newPlayerSnapshot();
  copyPlayerSnapshot(sim.snapshot, prev); copyPlayerSnapshot(sim.snapshot, next);
  let acc = 0; const dt = 1 / 60;
  const t0 = Number(process.env.T0 ?? 0.8), t1 = Number(process.env.T1 ?? 1.0);
  const j = Number(process.env.J ?? 8); // limb root joint
  const last = [new Quaternion(), new Quaternion(), new Quaternion()]; const loc = new Quaternion(); const inv = new Quaternion();
  for (let frame = 0; frame < 60 * t1 + 1; frame++) {
    acc += dt;
    const evs: string[] = [];
    while (acc >= SIM_DT) { copyPlayerSnapshot(next, prev); sim.step(); copyPlayerSnapshot(sim.snapshot, next); for (const e of sim.events) { hero.onEvent(e); evs.push(e.type); } acc -= SIM_DT; }
    hero.update(prev, next, acc / SIM_DT, dt);
    const s = hero.solver;
    const d: string[] = [];
    for (let k = 0; k < 3; k++) {
      loc.copy(inv.copy(s.wq[PARENT[j + k]]).invert()).multiply(s.wq[j + k]);
      d.push((loc.angleTo(last[k]) * 57.3).toFixed(0));
      last[k].copy(loc);
    }
    if (sim.time >= t0) {
      const root = s.wp[j], mid = s.wp[j + 1], end = s.wp[j + 2];
      const reach = new Vector3().subVectors(end, root);
      const m = new Vector3().subVectors(mid, root);
      const bend = m.clone().sub(reach.clone().multiplyScalar(m.dot(reach) / reach.lengthSq()));
      const w = Object.entries(s.weights).filter(([, v]) => v > 0.02).map(([k, v]) => `${k}${v.toFixed(2)}`).join(' ');
      console.log(`${sim.time.toFixed(3)} ${hero.frame.mode} d=${d.join('/')} reach=${reach.length().toFixed(3)} bend=${bend.length().toFixed(3)} ${w} ${s.currentMove} ${evs.join(',')}`);
    }
  }
}, 60000);
