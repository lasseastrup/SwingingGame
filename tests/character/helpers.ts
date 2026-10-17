/** Shared plumbing for the character tests: play a synthetic scenario through the views. */
import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { copyPlayerSnapshot, newPlayerSnapshot, type GameEvent, type PlayerSnapshot } from '../../src/contracts/game';
import { SIM_DT, type ScenarioName, SyntheticSim } from '../../src/character/synthetic';
import { HeroView } from '../../src/character/view';
import { FxView } from '../../src/fx/view';
import { JOINT_COUNT, PARENT } from '../../src/character/rig';
import { buildPlaceholderWorld } from '../../src/world/placeholder';

let world: ReturnType<typeof buildPlaceholderWorld> | null = null;

export function placeholderWorld(): ReturnType<typeof buildPlaceholderWorld> {
  world ??= buildPlaceholderWorld(1);
  return world;
}

export interface PlayFrame {
  frame: number;
  time: number;
  hero: HeroView;
  fx: FxView | null;
  sim: SyntheticSim;
  events: GameEvent[];
  /** The snapshot position jumped further than the velocity explains (a scenario restarting). */
  teleport: boolean;
  /** CPU time of this frame's view updates (character, and effects when on), ms. */
  updateMs: number;
}

/**
 * Play `scenario` for `seconds` at `fps`, calling `each` after every rendered frame. The simulation
 * steps at 120 Hz and the views interpolate, as in the game.
 */
export function play(scenario: ScenarioName, seconds: number, fps: number, each: (f: PlayFrame) => void, withFx = false): void {
  const sim = new SyntheticSim(placeholderWorld().query, scenario);
  const hero = new HeroView();
  const fx = withFx ? new FxView({ hero }) : null;
  const camera = new PerspectiveCamera(60, 844 / 390, 0.1, 5000);
  const prev: PlayerSnapshot = newPlayerSnapshot();
  const next: PlayerSnapshot = newPlayerSnapshot();
  copyPlayerSnapshot(sim.snapshot, prev);
  copyPlayerSnapshot(sim.snapshot, next);
  const dt = 1 / fps;
  let acc = 0;
  const last = new Vector3();
  const events: GameEvent[] = [];
  for (let frame = 0; frame < seconds * fps; frame++) {
    acc += dt;
    events.length = 0;
    while (acc >= SIM_DT) {
      copyPlayerSnapshot(next, prev);
      sim.step();
      copyPlayerSnapshot(sim.snapshot, next);
      for (const e of sim.events) {
        hero.onEvent(e);
        fx?.onEvent(e);
        events.push(e);
      }
      acc -= SIM_DT;
    }
    const t0 = performance.now();
    hero.update(prev, next, acc / SIM_DT, dt);
    let updateMs = performance.now() - t0;
    if (fx) {
      camera.position.copy(hero.frame.position).addScaledVector(hero.frame.forward, -6).addScaledVector(hero.frame.up, 2);
      camera.up.copy(hero.frame.up);
      camera.lookAt(hero.frame.position);
      camera.updateMatrixWorld();
      const t1 = performance.now();
      fx.update(prev, next, acc / SIM_DT, dt, camera);
      updateMs += performance.now() - t1;
    }
    const p = hero.frame.position;
    const teleport = frame > 0 && p.distanceTo(last) > 3 * hero.frame.speed * dt + 2;
    last.copy(p);
    each({ frame, time: sim.time, hero, fx, sim, events, teleport, updateMs });
  }
}

/** Local rotation of every joint (relative to its parent; the pelvis in the root's frame). */
export function localRotations(hero: HeroView, out: Quaternion[]): Quaternion[] {
  const inv = new Quaternion();
  for (let j = 0; j < JOINT_COUNT; j++) {
    const q = hero.solver.wq[j];
    if (PARENT[j] >= 0) out[j].copy(inv.copy(hero.solver.wq[PARENT[j]]).invert()).multiply(q);
    else out[j].copy(q);
  }
  return out;
}
