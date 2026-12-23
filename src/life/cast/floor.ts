/**
 * What there is to stand on: the pavement and the road (the city's ground is one sphere to the
 * simulation, but a kerb higher where people walk), and roofs, quays and steps, asked of the world.
 *
 * Works without a world as well (tests, the title screen): then nobody knows of any floor, and
 * whoever walks goes straight to where they were sent.
 */
import type { LifeContext } from '../../contracts/life';
import { newRayHit, type Vec3, type WorldQuery } from '../../contracts/world';
import { GROUND_RADIUS, localToChart } from '../../world/chart';
import { Streets, inPolygon } from '../crowd/network';
import { hypot } from './puppet/hypot';

const PAVEMENT = 0.15;
const LAWN = 0.03;

export class Floor {
  private readonly hit = newRayHit();
  private readonly from: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly down: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly chart: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly query: WorldQuery | null;
  private streets: Streets | null = null;

  constructor(private readonly ctx: LifeContext) {
    this.query = ctx.query ?? null;
  }

  /**
   * How far from the centre a point given on the city's ground really is (m): on the pavement if that
   * is where it is. Points higher than a kerb, or on another world, stay as they are.
   */
  settle(p: Vec3): number {
    const r = hypot(p.x, p.y, p.z);
    const y = r - GROUND_RADIUS;
    if (y < -0.25 || y > PAVEMENT || !this.ctx.layout) return r;
    return Math.max(r, GROUND_RADIUS + this.pavement(p));
  }

  /** Height of the pavement, the road or the grass over the city's ground sphere. */
  pavement(p: Vec3): number {
    const { layout } = this.ctx;
    if (!layout) return 0;
    this.streets ??= new Streets(layout.streets);
    const c = localToChart(p.x, p.y, p.z, this.chart);
    // Out of town there are no kerbs.
    if (this.streets.clearance(c.x, c.z) < 0.12 || !inPolygon(layout.outline, c.x, c.z)) return 0;
    for (const park of layout.parks) if (inPolygon(park, c.x, c.z)) return LAWN;
    return PAVEMENT;
  }

  /**
   * The floor under a point, looked for from `above` over a radius down to `below` under it: how far
   * from the centre it is, or −1 when there is none (or when there is nobody to ask).
   */
  under(p: Vec3, radius: number, above: number, below: number): number {
    const { query, from, down, hit } = this;
    if (!query) return -1;
    const r = hypot(p.x, p.y, p.z) || 1;
    const top = (radius + above) / r;
    from.x = p.x * top;
    from.y = p.y * top;
    from.z = p.z * top;
    down.x = -p.x / r;
    down.y = -p.y / r;
    down.z = -p.z / r;
    if (!query.raycast(from, down, above + below, hit)) return -1;
    const q = hit.point;
    return this.settle(q);
  }
}
