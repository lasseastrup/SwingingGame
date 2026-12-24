/**
 * The crowns of the trees as what they are: leaves. Nothing is stopped by one, so the simulation does
 * not know them (its world has the trunks alone, `furnitureColliders` in roads/furniture.ts); whoever
 * looks or puts things somewhere asks `physics/leafyWorld.ts`; and whoever wants to know whether something
 * is in among the leaves just now asks here.
 *
 * A crown is an egg standing up straight: a middle, half a width and half a height. The city's trees come
 * first, numbered as they were planted, then the countryside's, bushes included.
 */
import type { LeafSort, Vec3 } from '../contracts/world';

export const LEAF_SORTS: readonly LeafSort[] = ['leaves', 'petals', 'needles', 'fronds'];

/** Crowns as plain numbers: whoever plants trees makes one of these. */
export interface CrownList {
  count: number;
  /** The middle of each, planet-local metres (xyz). */
  middles: Float32Array;
  /** Half its width and half its height (m). */
  sizes: Float32Array;
  /** How thick its trunk is at the bottom, from the middle out (m); 0: a bush, which has none. */
  trunks: Float32Array;
  /** The colour of its leaves, linear (rgb). */
  inks: Float32Array;
  /** An index into `LEAF_SORTS` each. */
  sorts: Uint8Array;
}

export function newCrownList(count: number): CrownList {
  return {
    count,
    middles: new Float32Array(count * 3),
    sizes: new Float32Array(count * 2),
    trunks: new Float32Array(count),
    inks: new Float32Array(count * 3),
    sorts: new Uint8Array(count),
  };
}

/** Side of the cells they are looked up by (m): about one tree each. */
const CELL = 12;
/** Cells either side of the middle of the world: ±1500 m, past the highest tree on the highest hill. */
const HALF = 128;

export class Crowns {
  readonly count: number;
  /** How many of them are the city's: those come first. */
  readonly inCity: number;
  private readonly list: CrownList;
  /** Half the width or height of the largest (m). */
  private readonly largest: number;
  private readonly cells = new Map<number, number>();
  /** The next crown in the same cell, or −1. */
  private readonly next: Int32Array;

  constructor(city: CrownList, ...others: CrownList[]) {
    this.inCity = city.count;
    this.list = others.length ? joined([city, ...others]) : city;
    this.count = this.list.count;
    this.next = new Int32Array(this.count).fill(-1);
    const { middles, sizes } = this.list;
    let largest = 0;
    // From the last to the first, so that a cell lists its crowns in the order they were planted.
    for (let i = this.count - 1; i >= 0; i--) {
      const key = keyOf(cellOf(middles[i * 3]), cellOf(middles[i * 3 + 1]), cellOf(middles[i * 3 + 2]));
      this.next[i] = this.cells.get(key) ?? -1;
      this.cells.set(key, i);
      largest = Math.max(largest, sizes[i * 2], sizes[i * 2 + 1]);
    }
    this.largest = largest;
  }

  /** The crowns that come within `reach` of `p`, or nearly. Writes up to `out.length` of them, returns how many. */
  near(p: Readonly<Vec3>, reach: number, out: Int32Array): number {
    const far = reach + this.largest;
    const { middles, sizes } = this.list;
    const x1 = cellOf(p.x + far), y1 = cellOf(p.y + far), z1 = cellOf(p.z + far);
    let n = 0;
    for (let x = cellOf(p.x - far); x <= x1; x++) {
      for (let y = cellOf(p.y - far); y <= y1; y++) {
        for (let z = cellOf(p.z - far); z <= z1; z++) {
          const first = this.cells.get(keyOf(x, y, z));
          if (first === undefined) continue;
          for (let i = first; i >= 0; i = this.next[i]) {
            const dx = middles[i * 3] - p.x, dy = middles[i * 3 + 1] - p.y, dz = middles[i * 3 + 2] - p.z;
            const r = reach + Math.max(sizes[i * 2], sizes[i * 2 + 1]);
            if (dx * dx + dy * dy + dz * dz > r * r) continue;
            if (n >= out.length) return n;
            out[n++] = i;
          }
        }
      }
    }
    return n;
  }

  /**
   * How deep in a crown something of radius `r` at `p` is: 1 at its very middle, 0 where the two just
   * touch, below 0 outside. It is an egg and not a ball, so this is a share and no distance.
   */
  depth(i: number, p: Readonly<Vec3>, r: number): number {
    const { middles, sizes } = this.list;
    const mx = middles[i * 3], my = middles[i * 3 + 1], mz = middles[i * 3 + 2];
    const long = Math.hypot(mx, my, mz) || 1;
    const x = p.x - mx, y = p.y - my, z = p.z - mz;
    const h = (x * mx + y * my + z * mz) / long;
    const across = Math.max(0, x * x + y * y + z * z - h * h);
    const wide = sizes[i * 2] + r, tall = sizes[i * 2 + 1] + r;
    return 1 - Math.sqrt(across / (wide * wide) + (h * h) / (tall * tall));
  }

  /** How far `p` is from the line its trunk stands in (m). */
  fromTrunk(i: number, p: Readonly<Vec3>): number {
    const { middles } = this.list;
    const mx = middles[i * 3], my = middles[i * 3 + 1], mz = middles[i * 3 + 2];
    const along = (p.x * mx + p.y * my + p.z * mz) / (mx * mx + my * my + mz * mz || 1);
    return Math.hypot(p.x - mx * along, p.y - my * along, p.z - mz * along);
  }

  middle(i: number, out: Vec3): Vec3 {
    const { middles } = this.list;
    out.x = middles[i * 3];
    out.y = middles[i * 3 + 1];
    out.z = middles[i * 3 + 2];
    return out;
  }

  /** Half its width (m). */
  wide(i: number): number {
    return this.list.sizes[i * 2];
  }

  /** Half its height (m). */
  tall(i: number): number {
    return this.list.sizes[i * 2 + 1];
  }

  trunk(i: number): number {
    return this.list.trunks[i];
  }

  sort(i: number): LeafSort {
    return LEAF_SORTS[this.list.sorts[i]];
  }

  /** The colour of its leaves, linear. */
  ink(i: number): readonly [number, number, number] {
    const { inks } = this.list;
    return [inks[i * 3], inks[i * 3 + 1], inks[i * 3 + 2]];
  }
}

function cellOf(x: number): number {
  return Math.min(HALF - 1, Math.max(-HALF, Math.floor(x / CELL)));
}

function keyOf(x: number, y: number, z: number): number {
  return ((x + HALF) * 2 * HALF + (y + HALF)) * 2 * HALF + (z + HALF);
}

function joined(lists: readonly CrownList[]): CrownList {
  const all = newCrownList(lists.reduce((n, l) => n + l.count, 0));
  let at = 0;
  for (const l of lists) {
    all.middles.set(l.middles, at * 3);
    all.sizes.set(l.sizes, at * 2);
    all.trunks.set(l.trunks, at);
    all.inks.set(l.inks, at * 3);
    all.sorts.set(l.sorts, at);
    at += l.count;
  }
  return all;
}
