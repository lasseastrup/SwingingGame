/** Shared plumbing for the car's tests: play a synthetic scenario through the car and its effects. */
import { PerspectiveCamera, Vector3 } from 'three';
import { copyPlayerSnapshot, newPlayerSnapshot, type GameEvent, type PlayerSnapshot } from '../../src/contracts/game';
import { SIM_DT, type ScenarioName, SyntheticSim } from '../../src/character/synthetic';
import { CarView } from '../../src/character/carView';
import { DEFAULT_BODY_RADIUS } from '../../src/character/carPose';
import { FxView } from '../../src/fx/view';
import { placeholderWorld } from './helpers';

export interface CarFrame {
  frame: number;
  time: number;
  car: CarView;
  fx: FxView | null;
  sim: SyntheticSim;
  events: GameEvent[];
  /** The snapshot position jumped further than the velocity explains (a scenario restarting). */
  teleport: boolean;
  /** CPU time of this frame's view updates (car, and effects when on), ms. */
  updateMs: number;
  camera: PerspectiveCamera;
}

/**
 * Play `scenario` for `seconds` at `fps` through a car (and its effects when `withFx`), calling
 * `each` after every rendered frame. The simulation steps at 120 Hz and the views interpolate, as
 * in the game; its wall-runs keep the collision sphere against the wall, as the real one does.
 */
export function playCar(scenario: ScenarioName, seconds: number, fps: number, each: (f: CarFrame) => void, withFx = false): void {
  const sim = new SyntheticSim(placeholderWorld().query, scenario, { wallDistance: DEFAULT_BODY_RADIUS });
  const car = new CarView();
  const fx = withFx ? new FxView({ hero: car }) : null;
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
        car.onEvent(e);
        fx?.onEvent(e);
        events.push(e);
      }
      acc -= SIM_DT;
    }
    const t0 = performance.now();
    car.update(prev, next, acc / SIM_DT, dt);
    let updateMs = performance.now() - t0;
    if (fx) {
      const f = car.frame;
      camera.position.copy(f.position).addScaledVector(f.forward, -6.5).addScaledVector(f.up, 2);
      camera.up.copy(f.up);
      camera.lookAt(f.position);
      camera.updateMatrixWorld();
      const t1 = performance.now();
      fx.update(prev, next, acc / SIM_DT, dt, camera);
      updateMs += performance.now() - t1;
    }
    const p = car.frame.position;
    const teleport = frame > 0 && p.distanceTo(last) > 3 * car.frame.speed * dt + 2;
    last.copy(p);
    each({ frame, time: sim.time, car, fx, sim, events, teleport, updateMs, camera });
  }
}

/**
 * Record a scenario's snapshot pairs and events once, so the views can be timed or watched for
 * allocations without the synthetic simulation's own work in the way.
 */
export function recordCar(scenario: ScenarioName, seconds: number, fps: number): { prev: PlayerSnapshot; next: PlayerSnapshot; alpha: number; events: GameEvent[] }[] {
  const sim = new SyntheticSim(placeholderWorld().query, scenario, { wallDistance: DEFAULT_BODY_RADIUS });
  const out: { prev: PlayerSnapshot; next: PlayerSnapshot; alpha: number; events: GameEvent[] }[] = [];
  const prev = newPlayerSnapshot();
  const next = newPlayerSnapshot();
  copyPlayerSnapshot(sim.snapshot, prev);
  copyPlayerSnapshot(sim.snapshot, next);
  let acc = 0;
  for (let frame = 0; frame < seconds * fps; frame++) {
    acc += 1 / fps;
    const events: GameEvent[] = [];
    while (acc >= SIM_DT) {
      copyPlayerSnapshot(next, prev);
      sim.step();
      copyPlayerSnapshot(sim.snapshot, next);
      events.push(...sim.events);
      acc -= SIM_DT;
    }
    out.push({ prev: copyPlayerSnapshot(prev, newPlayerSnapshot()), next: copyPlayerSnapshot(next, newPlayerSnapshot()), alpha: acc / SIM_DT, events });
  }
  return out;
}
