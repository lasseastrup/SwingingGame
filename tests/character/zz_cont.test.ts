import { it } from 'vitest';
import { Quaternion } from 'three';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { SyntheticSim, SIM_DT, SCENARIO_NAMES } from '../../src/character/synthetic';
import { HeroView } from '../../src/character/view';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
import { JOINT_COUNT, PARENT, JOINT_NAMES } from '../../src/character/rig';
const world = buildPlaceholderWorld(1);
it('continuity', () => {
  for (const name of SCENARIO_NAMES) {
    const sim = new SyntheticSim(world.query, name);
    const hero = new HeroView();
    const prev = newPlayerSnapshot(); const next = newPlayerSnapshot();
    copyPlayerSnapshot(sim.snapshot, prev); copyPlayerSnapshot(sim.snapshot, next);
    let acc = 0; const dt = 1 / 60;
    const lastLocal = Array.from({ length: JOINT_COUNT }, () => new Quaternion());
    const loc = new Quaternion(); const inv = new Quaternion();
    const worst: number[] = new Array(JOINT_COUNT).fill(0);
    const worstAt: string[] = new Array(JOINT_COUNT).fill('');
    let lastPos = hero.frame.position.clone();
    for (let frame = 0; frame < 60 * 25; frame++) {
      acc += dt;
      let teleport = false;
      while (acc >= SIM_DT) { copyPlayerSnapshot(next, prev); sim.step(); copyPlayerSnapshot(sim.snapshot, next); for (const e of sim.events) hero.onEvent(e); acc -= SIM_DT; }
      hero.update(prev, next, acc / SIM_DT, dt);
      if (hero.frame.position.distanceTo(lastPos) > 3 * hero.frame.speed * dt + 2) teleport = true;
      lastPos.copy(hero.frame.position);
      for (let j = 0; j < JOINT_COUNT; j++) {
        const q = hero.solver.wq[j];
        if (PARENT[j] >= 0) loc.copy(inv.copy(hero.solver.wq[PARENT[j]]).invert()).multiply(q); else loc.copy(q);
        if (frame > 2 && !teleport) {
          const a = loc.angleTo(lastLocal[j]) * 57.3;
          if (a > worst[j]) { worst[j] = a; worstAt[j] = `${sim.time.toFixed(2)} ${hero.frame.mode} ${hero.solver.currentMove}`; }
        }
        lastLocal[j].copy(loc);
      }
    }
    console.log(name.padEnd(10), JOINT_NAMES.map((n, j) => `${n}:${worst[j].toFixed(0)}`).join(' '));
    const k = worst.indexOf(Math.max(...worst));
    console.log('   worst', JOINT_NAMES[k], worst[k].toFixed(1), 'at', worstAt[k]);
  }
});
it('pelvis', () => {
  const sim = new SyntheticSim(world.query, 'perched');
  const hero = new HeroView();
  const prev = newPlayerSnapshot(); const next = newPlayerSnapshot();
  copyPlayerSnapshot(sim.snapshot, prev); copyPlayerSnapshot(sim.snapshot, next);
  let acc = 0; const dt = 1 / 60; const last = new Quaternion(); let lastPos = hero.frame.position.clone();
  for (let frame = 0; frame < 60 * 25; frame++) {
    acc += dt; const evs: string[] = [];
    while (acc >= SIM_DT) { copyPlayerSnapshot(next, prev); sim.step(); copyPlayerSnapshot(sim.snapshot, next); for (const e of sim.events) { hero.onEvent(e); evs.push(e.type); } acc -= SIM_DT; }
    hero.update(prev, next, acc / SIM_DT, dt);
    const tele = hero.frame.position.distanceTo(lastPos) > 3 * hero.frame.speed * dt + 2; lastPos.copy(hero.frame.position);
    const a = hero.solver.wq[0].angleTo(last) * 57.3; last.copy(hero.solver.wq[0]);
    if (a > 30 && !tele && frame > 2) console.log('pelvis jump', a.toFixed(1), sim.time.toFixed(3), hero.frame.mode, sim.stepName, hero.solver.currentMove, evs.join(','), JSON.stringify(Object.fromEntries(Object.entries(hero.solver.weights).filter(([, v]) => v > 0.02).map(([k, v]) => [k, v.toFixed(2)]))));
  }
});
