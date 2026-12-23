/**
 * One building being dressed: its plan, its walls, how much room there is in front of them, and the two meshes its
 * things go to: `near`, drawn close by only and folding into the wall further off, and `far`, always drawn, for
 * whatever makes the skyline (tanks, billboards, rooftop letters).
 */
import type { DistrictId } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import type { StoreyBuilding } from '../../vendor/storey/storey.js';
import type { LotPlan } from '../buildings/lot';
import { scaleAt } from '../chart';
import { placementOf } from '../buildings/massing';
import type { Dresser } from './builder';
import type { Ground, Span } from './ground';
import { wallsOf, type Wall } from './walls';

/** A way in: m from the left end of its wall, half its width, and what is behind it. */
export interface Door {
  wall: Wall;
  x: number;
  half: number;
  kind: 'front' | 'back' | 'shop';
}

export interface Site {
  plan: LotPlan;
  b: StoreyBuilding;
  /** Its index in the city: the id of its colliders, and what its windows are seeded with. */
  index: number;
  district: DistrictId;
  rng: Rng;
  walls: Wall[];
  near: Dresser;
  far: Dresser;
  /** How far the building is sunk into the ground, so that its front door meets the street (massing.ts), m. */
  sink: number;
  /** Its doors, as `dressWalls` hangs them. */
  doors: Door[];
  /** Free ground in front of a wall at x (m from its left end): how far one can walk straight out before something stands there, up to 16 m. */
  reach(w: Wall, x: number): number;
  /** What stands across from a wall at x within 16 m: how far off, and which building it is. */
  across(w: Wall, x: number): { far: number; who: number } | null;
  /** From a wall to the back of the pavement before it, m, at x along it (or where they are closest); Infinity where it faces none. */
  strip(w: Wall, x?: number): number;
  /** The same from any point of the building's own metres, in a direction [x, z]. */
  toPavement(x: number, z: number, dir: readonly [number, number]): number;
  /** Whether the point z metres out from a wall at x is before a shop window, this building's or a neighbour's. */
  trading(w: Wall, x: number, z: number): boolean;
  /** Parts of walls that are taken already (screens, murals): from, to, m along the wall and up it. */
  taken: { wall: Wall; x0: number; x1: number; y0: number; y1: number }[];
  /** Whether a stretch of wall is still free. */
  open(w: Wall, x0: number, x1: number, y0: number, y1: number): boolean;
  /** Chart position of a point of the building's own metres. */
  chart(x: number, z: number): [number, number];
}

/** Every building's outline at street level, in chart metres: one for each plan, empty where there is no building. */
export function outlinesOf(plans: readonly LotPlan[]): Span[][] {
  return plans.map((p) => {
    if (!p.building) return [];
    const s = 1 / scaleAt(p.frame.cx, p.frame.cz);
    const fp = p.building.footprint;
    return fp.map((a, i) => {
      const c = fp[(i + 1) % fp.length];
      return { ax: p.frame.cx + a.x * s, az: p.frame.cz + a.z * s, bx: p.frame.cx + c.x * s, bz: p.frame.cz + c.z * s };
    });
  });
}

const STEPS = [1.6, 2.6, 3.6, 4.8, 6, 7.5, 9, 11, 13.5, 16];

export function siteOf(plan: LotPlan, index: number, ground: Ground, near: Dresser, far: Dresser): Site {
  const { cx, cz } = plan.frame;
  const s1 = scaleAt(cx, cz), s = 1 / s1;
  const chart = (x: number, z: number): [number, number] => [cx + x * s, cz + z * s];
  const b = plan.building!;
  const taken: Site['taken'] = [];
  /** The chart point d metres out from a wall at x. */
  const before = (w: Wall, x: number, d: number): [number, number] => chart(w.at[0] + w.right[0] * x + w.out[0] * d, w.at[2] + w.right[1] * x + w.out[1] * d);
  return {
    plan,
    b,
    index,
    district: plan.lot.district,
    rng: new Rng(mixSeed(plan.lot.seed, 0xd2e5)),
    walls: wallsOf(b),
    near,
    far,
    chart,
    taken,
    sink: placementOf(plan).sink,
    doors: [],
    open: (w, x0, x1, y0, y1) => !taken.some((t) => t.wall === w && x0 < t.x1 && x1 > t.x0 && y0 < t.y1 && y1 > t.y0),
    reach(w, x) {
      let free = 0.8;
      for (const d of STEPS) {
        const p = before(w, x, d);
        if (ground.building(...p) >= 0 || ground.taken(...p)) break;
        free = d;
      }
      return free;
    },
    across(w, x) {
      for (let d = 0.6; d <= 16; d += 0.8) {
        let who = ground.building(...before(w, x, d));
        if (who < 0) continue;
        let near = d - 0.8, far = d;
        for (let k = 0; k < 5; k++) {
          const m = (near + far) / 2, q = ground.building(...before(w, x, m));
          if (q >= 0) [far, who] = [m, q];
          else near = m;
        }
        return { far, who };
      }
      return null;
    },
    strip(w, x) {
      if (x === undefined) return Math.min(this.strip(w, 0.3), this.strip(w, w.length / 2), this.strip(w, w.length - 0.3));
      return this.toPavement(w.at[0] + w.right[0] * x, w.at[2] + w.right[1] * x, w.out);
    },
    toPavement(x, z, dir) {
      // As far as the pavement is from here is always a safe step towards it.
      for (let k = 0, d = 0; k < 16 && d < 12; k++) {
        const b = ground.behind(...chart(x + dir[0] * d, z + dir[1] * d));
        if (b < 0.02) return d;
        d += b * s1;
      }
      return Infinity;
    },
    trading: (w, x, z) => ground.trading(...before(w, x, z)),
  };
}
