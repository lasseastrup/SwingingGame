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
import { GroundLight, type WallSpan } from '../roads/light';
import { wallsOf, type Wall } from './walls';
import type { Dresser } from './builder';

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
  /** Free ground in front of a wall at x (m from its left end): how far one can walk straight out, up to 16 m. */
  reach(w: Wall, x: number): number;
  /** Parts of walls that are taken already (screens, murals): from, to, m along the wall and up it. */
  taken: { wall: Wall; x0: number; x1: number; y0: number; y1: number }[];
  /** Whether a stretch of wall is still free. */
  open(w: Wall, x0: number, x1: number, y0: number, y1: number): boolean;
  /** Chart position of a point of the building's own metres. */
  chart(x: number, z: number): [number, number];
}

/** Every building's outline at street level, in chart metres. */
export function outlinesOf(plans: readonly LotPlan[]): WallSpan[][] {
  const out: WallSpan[][] = [];
  for (const p of plans) {
    if (!p.building) continue;
    const s = 1 / scaleAt(p.frame.cx, p.frame.cz);
    const fp = p.building.footprint;
    out.push(fp.map((a, i) => {
      const c = fp[(i + 1) % fp.length];
      return { ax: p.frame.cx + a.x * s, az: p.frame.cz + a.z * s, bx: p.frame.cx + c.x * s, bz: p.frame.cz + c.z * s, glow: 0 };
    }));
  }
  return out;
}

const STEPS = [1.6, 2.6, 3.6, 4.8, 6, 7.5, 9, 11, 13.5, 16];

export function siteOf(plan: LotPlan, index: number, room: GroundLight, near: Dresser, far: Dresser): Site {
  const { cx, cz } = plan.frame;
  const s = 1 / scaleAt(cx, cz);
  const chart = (x: number, z: number): [number, number] => [cx + x * s, cz + z * s];
  const b = plan.building!;
  const taken: Site['taken'] = [];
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
    open: (w, x0, x1, y0, y1) => !taken.some((t) => t.wall === w && x0 < t.x1 && x1 > t.x0 && y0 < t.y1 && y1 > t.y0),
    reach(w, x) {
      const px = w.at[0] + w.right[0] * x, pz = w.at[2] + w.right[1] * x;
      let free = 0.8;
      for (const d of STEPS) {
        const [a, c] = chart(px + w.out[0] * d, pz + w.out[1] * d);
        if (room.room(a, c) === 0) break;
        free = d;
      }
      return free;
    },
  };
}
