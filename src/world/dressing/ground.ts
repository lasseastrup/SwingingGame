/**
 * The open ground between the buildings as the dressing asks about it: which building stands at a point, and how far
 * that point is behind the pavement. Chart metres throughout.
 */
import type { StreetLine } from '../../contracts/city';
import { CURB_WIDTH, ROAD_CLASSES, halfCarriageway } from '../layout/params';
import { toSpot, type YardSpot } from './yards';

/** A stretch of a building's outline. */
export interface Span {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

interface House {
  id: number;
  spans: readonly Span[];
}
/** A piece of a street's centreline, and how far from it the pavement ends. */
interface Stretch extends Span {
  half: number;
}

const CELL = 24;
/** How far from a pavement it is still looked for, m. */
export const PAVEMENT_REACH = 14;
/** How far before a shop window nobody else builds anything, m. */
const SHOP_REACH = 6.5;
const NONE: never[] = [];

export class Ground {
  private readonly houses = new Map<number, House[]>();
  private readonly streets = new Map<number, Stretch[]>();
  private readonly shops = new Map<number, Span[]>();
  private readonly squares = new Map<number, YardSpot[]>();

  /** `outlines`: each building's, closed, at its own index; an empty one where there is none. */
  constructor(outlines: readonly (readonly Span[])[], streets: readonly StreetLine[] = []) {
    outlines.forEach((spans, id) => {
      if (!spans.length) return;
      const xs = spans.map((s) => s.ax), zs = spans.map((s) => s.az);
      put(this.houses, { id, spans }, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), 0);
    });
    for (const s of streets) {
      const half = s.width / 2 + CURB_WIDTH + pavementOf(s);
      const n = s.points.length, last = s.closed ? n : n - 1;
      for (let i = 0; i < last; i++) {
        const [ax, az] = s.points[i], [bx, bz] = s.points[(i + 1) % n];
        put(this.streets, { ax, az, bx, bz, half }, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), half + PAVEMENT_REACH);
      }
    }
  }

  /** The building that stands at (x, z); −1 where there is none. */
  building(x: number, z: number): number {
    for (const h of this.houses.get(keyOf(x, z)) ?? NONE) {
      let inside = false;
      for (const w of h.spans) if (w.az > z !== w.bz > z && x < ((w.bx - w.ax) * (z - w.az)) / (w.bz - w.az) + w.ax) inside = !inside;
      if (inside) return h.id;
    }
    return -1;
  }

  /** Something that stands in the open (yards.ts): it keeps the gardens off its ground. */
  addSquare(s: YardSpot): void {
    const r = Math.hypot(s.w, s.d) / 2 + 2;
    put(this.squares, s, s.x, s.z, s.x, s.z, r * 1.3);
  }

  /** Whether (x, z) is within a step of something that stands in the open. */
  taken(x: number, z: number): boolean {
    for (const s of this.squares.get(keyOf(x, z)) ?? NONE) if (toSpot(s, x, z) < 1) return true;
    return false;
  }

  /** A stretch of wall with shops in it, from its left end to its right as one faces it. */
  addShops(front: Span): void {
    put(this.shops, front, Math.min(front.ax, front.bx), Math.min(front.az, front.bz), Math.max(front.ax, front.bx), Math.max(front.az, front.bz), SHOP_REACH);
  }

  /** Whether (x, z) is before somebody's shop window. */
  trading(x: number, z: number): boolean {
    for (const s of this.shops.get(keyOf(x, z)) ?? NONE) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz);
      const along = ((x - s.ax) * dx + (z - s.az) * dz) / l, out = ((z - s.az) * dx - (x - s.ax) * dz) / l;
      if (along > -0.6 && along < l + 0.6 && out > 0 && out < SHOP_REACH) return true;
    }
    return false;
  }

  /** How far (x, z) lies behind the back of the nearest pavement, m; under 0 on it or on the road, `PAVEMENT_REACH` at most. */
  behind(x: number, z: number): number {
    let best = PAVEMENT_REACH;
    for (const s of this.streets.get(keyOf(x, z)) ?? NONE) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
      best = Math.min(best, Math.hypot(s.ax + dx * t - x, s.az + dz * t - z) - s.half);
    }
    return best;
  }
}

/** The layout gives a street's width from kerb to kerb: its class says how wide the pavement beside that is. */
function pavementOf(s: StreetLine): number {
  const same = Object.values(ROAD_CLASSES).filter((c) => c.kind === s.kind);
  return (same.find((c) => Math.abs(2 * halfCarriageway(c) - s.width) < 0.05) ?? same[0]).sidewalkWidth;
}

const keyOf = (x: number, z: number): number => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);

function put<T>(map: Map<number, T[]>, item: T, x0: number, z0: number, x1: number, z1: number, reach: number): void {
  for (let i = Math.floor((x0 - reach) / CELL); i <= Math.floor((x1 + reach) / CELL); i++) {
    for (let j = Math.floor((z0 - reach) / CELL); j <= Math.floor((z1 + reach) / CELL); j++) {
      const key = i * 4096 + j, list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
  }
}
