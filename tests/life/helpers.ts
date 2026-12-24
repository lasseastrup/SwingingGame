/** The shipped city's streets on bare ground, for the living things that only need somewhere to stand. */
import type { GameEvent } from '../../src/contracts/game';
import type { DynamicBody, LifeContext, LifeFocus } from '../../src/contracts/life';
import type { SphereContact, Vec3, WorldQuery } from '../../src/contracts/world';
import { newLifeFocus } from '../../src/life/index';
import type { GameQuality } from '../../src/render/quality';
import { Bodies } from '../../src/world/bodies';
import { GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../src/world/chart';
import { generateCityPlan, type CityPlan } from '../../src/world/layout/index';

export const SEED = 5150;
export const FRAME = 1 / 60;

/** A plane something can run into: points with n·p < d are inside. */
export interface Wall {
  n: Vec3;
  d: number;
}

export function bareGround(walls: Wall[] = [], sea?: (p: Vec3) => boolean): WorldQuery {
  return {
    raycast: () => false,
    collideSphere(c, r, out: SphereContact[]) {
      let n = 0;
      for (const w of walls) {
        const depth = r - (c.x * w.n.x + c.y * w.n.y + c.z * w.n.z - w.d);
        if (depth <= 0 || n >= out.length) continue;
        const o = out[n++];
        Object.assign(o.normal, w.n);
        o.depth = depth;
        o.surface = 'wall';
        o.objectId = -1;
        o.point.x = c.x - w.n.x * r;
        o.point.y = c.y - w.n.y * r;
        o.point.z = c.z - w.n.z * r;
      }
      return n;
    },
    groundAt(p, out) {
      const l = Math.hypot(p.x, p.y, p.z);
      out.water = sea?.(p) ?? false;
      out.radius = out.water ? GROUND_RADIUS - 2 : GROUND_RADIUS;
      out.normal.x = p.x / l;
      out.normal.y = p.y / l;
      out.normal.z = p.z / l;
      out.surface = out.water ? 'water' : 'ground';
      return out;
    },
    anchorFeaturesNear: () => 0,
  } as WorldQuery;
}

let plan: CityPlan | null = null;
export const cityPlan = (): CityPlan => (plan ??= generateCityPlan(SEED));

export function lifeContext(tier: GameQuality['tier'] = 'high', query: WorldQuery = bareGround()): { ctx: LifeContext; bodies: Bodies; events: GameEvent[] } {
  const bodies = new Bodies();
  const events: GameEvent[] = [];
  const ctx: LifeContext = { seed: SEED, layout: cityPlan().layout, query, solid: query, bodies, quality: { tier } as GameQuality, emit: (e) => void events.push(e) };
  return { ctx, bodies, events };
}

/** The hero at a place in chart metres, looked at from behind. */
export function stand(focus: LifeFocus, x: number, z: number, h = 1.02): void {
  chartToLocal(x, h, z, focus.position);
  const f = frameAt(x, z, newFrame());
  focus.up = { ...f.up };
  focus.heading = { ...f.east };
  focus.cameraForward = { ...f.east };
  const p = focus.position;
  focus.camera = { x: p.x - f.east.x * 6 + f.up.x * 2, y: p.y - f.east.y * 6 + f.up.y * 2, z: p.z - f.east.z * 6 + f.up.z * 2 };
}

export const focusAt = (x: number, z: number, h?: number): LifeFocus => {
  const f = newLifeFocus();
  stand(f, x, z, h);
  return f;
};

export const apart = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const height = (a: Vec3): number => Math.hypot(a.x, a.y, a.z) - GROUND_RADIUS;

/** Every active body in the registry near a point (they are its own objects). */
export function activeNear(bodies: Bodies, p: Vec3, radius: number): DynamicBody[] {
  const out: DynamicBody[] = Array.from({ length: 512 }, () => ({}) as DynamicBody);
  return out.slice(0, bodies.near(p, radius, out));
}
