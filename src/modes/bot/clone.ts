/**
 * Copying a `Simulation`'s state into another one built on the same world, so a bot can try a move on
 * the copy and see exactly what the real one would do (the simulation is deterministic: the same state
 * and the same input give the same steps).
 *
 * The copy is generic: every own field is copied deeply, except functions (each simulation keeps its
 * own event sink and target source wired to itself) and the world query (shared, read-only). That
 * relies on the simulation's state being plain data (numbers, vectors, arrays, typed arrays, plain
 * objects and class instances made by its constructor), which `tests/modes/bot.test.ts` checks by
 * stepping a copy beside the original.
 */
import type { WorldQuery } from '../../contracts/world';
import { Simulation } from '../../sim/simulation';

type Bag = Record<string, unknown>;

/**
 * What is not copied: the world (shared), the swing's reference back to its own car, and the aims' lists of
 * candidates, which are written afresh by every update before anything reads them.
 */
const OWN = new Set(['world', 'body', 'candidates']);

export function copySimulation(dst: Simulation, src: Simulation): void {
  if (dst.world !== src.world) throw new Error('copySimulation: the two simulations must share a world');
  copyInto(dst as unknown as Bag, src as unknown as Bag, src.world);
}

function copyInto(dst: Bag, src: Bag, world: WorldQuery): void {
  for (const key of Object.keys(src)) {
    const v = src[key];
    if (typeof v === 'function' || OWN.has(key) || v === world) continue;
    if (v === null || typeof v !== 'object') {
      dst[key] = v;
      continue;
    }
    if (ArrayBuffer.isView(v)) {
      (dst[key] as Float64Array).set(v as Float64Array);
      continue;
    }
    if (Array.isArray(v)) {
      const d = dst[key] as unknown[];
      d.length = v.length;
      for (let i = 0; i < v.length; i++) {
        const e = v[i];
        if (e === null || typeof e !== 'object') d[i] = e;
        else {
          if (d[i] === null || typeof d[i] !== 'object') d[i] = Array.isArray(e) ? [] : Object.create(Object.getPrototypeOf(e));
          copyInto(d[i] as Bag, e as Bag, world);
        }
      }
      continue;
    }
    if (dst[key] === null || typeof dst[key] !== 'object') dst[key] = Object.create(Object.getPrototypeOf(v));
    copyInto(dst[key] as Bag, v as Bag, world);
  }
}

/**
 * A simulation for trying moves on: a copy of `like` whose aim assist only runs when asked
 * (`refreshAim`). The per-step aim update is nine tenths of a step's cost, and a move that has been
 * pressed does not need it; the planner refreshes the targets before each press it tries.
 */
export class Scratch {
  readonly sim: Simulation;
  constructor(like: Simulation) {
    this.sim = new Simulation(like.world, { assist: like.assist });
    this.sim.setTuning({ ...like.tuning });
    const s = this.sim as unknown as { updateAim: (hand: 'left' | 'right') => unknown; targetLeft: unknown; targetRight: unknown };
    s.updateAim = (hand) => (hand === 'left' ? s.targetLeft : s.targetRight);
  }

  /** Become a copy of `src` (tuning included). */
  load(src: Simulation): void {
    copySimulation(this.sim, src);
    this.sim.clearEvents();
  }

  /** Recompute both hands' targets now, as the real aim assist would, and show them in the snapshot. */
  refreshAim(): void {
    const proto = Simulation.prototype;
    proto.updateAim.call(this.sim, 'left');
    proto.updateAim.call(this.sim, 'right');
    const s = this.sim as unknown as { targetLeft: { valid: boolean }; targetRight: { valid: boolean } };
    this.sim.snapshot.targetLeft.valid = s.targetLeft.valid;
    this.sim.snapshot.targetRight.valid = s.targetRight.valid;
  }
}
