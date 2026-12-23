/**
 * What stands in the middle of the squares, courts, lawns and quays (VISION §7), decided for the whole city at once: the
 * one statue, one lighthouse and one of each folly go wherever there is most room for them, then the stalls, boats,
 * swings and containers fill what is left, with a car's width between all of it.
 *
 * The plan is made with the roads (../roads/index.ts), because trees and lamps are planted round it and whatever is
 * solid goes into the city's colliders before anybody can play; the looks are built later, with the rest of the
 * dressing (assemble.ts), by the same code (squares.ts).
 *
 * Clearance is worked out on a grid over each yard: how far every point is from the nearest wall, from the yard's own
 * edge and from what stands there already. A piece fits where the grid leaves it its margin all along its rectangle.
 */
import type { CityLayout, DistrictId } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { scaleAt } from '../chart';
import { SAME, contains, pointSegment2 } from '../layout/polygon';
import type { WallSpan } from '../roads/light';
import type { Yard } from '../roads/yards';

/** Where a piece may stand: a district's yards, or the quays between the Edge Road and the water. */
export type Zone = DistrictId | 'quay';

interface Piece {
  /** Its size, m: along its front, and from front to back. */
  w: number;
  d: number;
  /** Where it may go, and how gladly. */
  in: Partial<Record<Zone, number>>;
  /** How many the city has, and how far from each other they stand, m. */
  most?: number;
  apart?: number;
  /** More open ground round it is better, up to this much, m. */
  roomy?: number;
  /** Street lamps beside it: at two of its corners, or all four. */
  lamps?: 2 | 4;
}

/** In the order in which they choose their places. */
export const PIECES = {
  statue: { w: 9.6, d: 9.6, in: { oldtown: 1.5, downtown: 1.2, midtown: 1 }, roomy: 17, lamps: 4 },
  lighthouse: { w: 7, d: 7, in: { quay: 1 }, roomy: 9 },
  fountain: { w: 7.6, d: 7.6, in: { downtown: 1.3, midtown: 0.9, oldtown: 0.8 }, most: 3, apart: 140, roomy: 11, lamps: 2 },
  ring: { w: 9, d: 5, in: { downtown: 1 }, roomy: 11 },
  balls: { w: 5.2, d: 5.2, in: { downtown: 1, midtown: 0.7 }, roomy: 9 },
  floorChess: { w: 10.4, d: 9.4, in: { midtown: 1, downtown: 0.9, oldtown: 0.9 }, lamps: 2 },
  topiary: { w: 7.4, d: 7, in: { residential: 1, midtown: 0.4 }, roomy: 12, lamps: 2 },
  anchor: { w: 5.4, d: 5, in: { harbour: 1, quay: 0.8 }, roomy: 9 },
  bandstand: { w: 8.4, d: 8.8, in: { residential: 1, oldtown: 0.9, midtown: 0.8 }, most: 2, apart: 160, roomy: 9, lamps: 2 },
  court: { w: 17, d: 10, in: { midtown: 1, residential: 0.5 }, most: 2, apart: 120, lamps: 2 },
  pitch: { w: 22, d: 14, in: { residential: 1, midtown: 0.5 }, lamps: 4 },
  pond: { w: 12, d: 9, in: { residential: 1 }, most: 2, apart: 160 },
  well: { w: 4.6, d: 4.6, in: { oldtown: 1 }, most: 2, apart: 90 },
  playground: { w: 12.5, d: 9.5, in: { residential: 1, midtown: 0.9 }, most: 4, apart: 90, lamps: 2 },
  market: { w: 11.4, d: 5.2, in: { oldtown: 1.3, midtown: 1 }, most: 6, apart: 9 },
  bar: { w: 9.4, d: 7.2, in: { quay: 1 }, most: 2, apart: 200 },
  containers: { w: 7.2, d: 8.6, in: { harbour: 1, quay: 1 }, most: 12, apart: 13 },
  boat: { w: 9.4, d: 4.6, in: { quay: 1.1, harbour: 0.7 }, most: 6, apart: 30 },
  cafe: { w: 9, d: 7.2, in: { downtown: 1.1, oldtown: 1, midtown: 0.8 }, most: 7, apart: 60 },
  pingpong: { w: 8, d: 5.6, in: { midtown: 1, residential: 0.6 }, most: 2, apart: 120 },
  allotment: { w: 8.6, d: 6.2, in: { residential: 1, midtown: 0.8 }, most: 6, apart: 60 },
  stores: { w: 5.6, d: 4.8, in: { harbour: 1, quay: 1 }, most: 12, apart: 18 },
} satisfies Record<string, Piece>;
export type YardKind = keyof typeof PIECES;

export interface YardSpot {
  kind: YardKind;
  /** The middle of its rectangle, chart metres. */
  x: number;
  z: number;
  /** Which way its front looks, as a chart direction (x east, z south), unit length. */
  dx: number;
  dz: number;
  /** Its size, m: along its front, and from front to back. */
  w: number;
  d: number;
  which: number;
  seed: number;
}

/** Free ground left between a piece and whatever is next to it, m: a car goes through, with its arms in. */
export const PASSAGE = 2.6;
/** Behind houses with gardens the first few metres are theirs. */
const GARDENS = 4.4;
/** A yard reaches this far under the pavement, m, where a piece keeps only a step back from it (roads/yards.ts TUCK). */
const UNDER_PAVEMENT = 0.8;
/** The grid's cell, m. */
const CELL = 1.5;
/** A yard with nowhere this far from everything holds nothing. */
const LEAST = 4.6;
/** Further than this from a wall is simply open, m. */
const OPEN = 20;

/** One yard's clearances, on a grid along its own axes. */
interface Field {
  yard: Yard;
  zone: Zone;
  /** Local metres to a chart metre here. */
  scale: number;
  u0: number;
  v0: number;
  nu: number;
  nv: number;
  /** Per grid point, m; under 0 outside the yard, 0 inside something. */
  clear: Float32Array;
  most: number;
  /** The best place in it for each kind, until something else is put there. */
  best: Map<YardKind, Place | null>;
}

interface Place {
  score: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
}

export function planYards(yards: readonly Yard[], layout: Pick<CityLayout, 'lots'>, walls: readonly (readonly WallSpan[])[], seed: number): YardSpot[] {
  const rng = new Rng(mixSeed(seed, 0x57a7));
  const loops = [...walls, ...layout.lots.filter((l) => l.landmark).map((l) => l.outline.map(([ax, az], i): Segment => ({ ax, az, bx: l.outline[(i + 1) % l.outline.length][0], bz: l.outline[(i + 1) % l.outline.length][1] })))];
  const fields = yards.map((y) => fieldOf(y, loops)).filter((f) => f.most > LEAST);
  const out: YardSpot[] = [];
  for (const [kind, p] of Object.entries(PIECES) as [YardKind, Piece][]) {
    const turns: Field[] = fields.filter((f) => p.in[f.zone]);
    for (let n = 0; n < (p.most ?? 1); n++) {
      let field: Field | null = null, place: Place | null = null, score = -Infinity;
      for (const f of turns) {
        let b = f.best.get(kind);
        if (b === undefined) f.best.set(kind, (b = bestIn(f, p, rng)));
        if (!b) continue;
        const near = out.some((s) => s.kind === kind && Math.hypot(s.x - b.x, s.z - b.z) < (p.apart ?? 0) + Math.max(p.w, p.d) / 2);
        if (near) {
          // Somewhere else in the same yard may be far enough off, but one of a kind to a yard is plenty.
          if ((p.apart ?? 0) > 20) continue;
        }
        const s = b.score * p.in[f.zone]! + rng.next() * 0.4 - (near ? 100 : 0);
        if (s > score) [field, place, score] = [f, b, s];
      }
      if (!field || !place) break;
      const spot: YardSpot = { kind, x: place.x, z: place.z, dx: place.dx, dz: place.dz, w: p.w, d: p.d, which: out.filter((s) => s.kind === kind).length, seed: rng.int(1, 1 << 30) };
      out.push(spot);
      occupy(field, spot);
    }
  }
  return out;
}

interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

function fieldOf(yard: Yard, loops: readonly (readonly Segment[])[]): Field {
  const { polygon: p, origin: [ox, oz], dir: [ux, uz] } = yard;
  const zone: Zone = yard.quay ? 'quay' : yard.district;
  const scale = scaleAt(ox, oz);
  const us = p.map(([x, z]) => (x - ox) * ux + (z - oz) * uz), vs = p.map(([x, z]) => (z - oz) * ux - (x - ox) * uz);
  const u0 = Math.min(...us), v0 = Math.min(...vs);
  const nu = Math.floor((Math.max(...us) - u0) / CELL + SAME) + 1, nv = Math.floor((Math.max(...vs) - v0) / CELL + SAME) + 1;
  const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs) - OPEN, Math.max(...xs) + OPEN, Math.min(...zs) - OPEN, Math.max(...zs) + OPEN];
  const close = loops.filter((l) => l.some((s) => s.ax > x0 && s.ax < x1 && s.az > z0 && s.az < z1));
  const margin = zone === 'residential' ? GARDENS - PASSAGE : 0, edge = yard.quay ? 0 : UNDER_PAVEMENT;
  const clear = new Float32Array(nu * nv);
  let most = 0;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const u = u0 + i * CELL, v = v0 + j * CELL, x = ox + u * ux - v * uz, z = oz + u * uz + v * ux;
      let c = -1;
      if (contains(p, x, z)) {
        // To the yard's edge, then to the walls: squared until the end.
        let e = Infinity, w = OPEN * OPEN;
        for (let k = 0; k < p.length; k++) e = Math.min(e, pointSegment2(x, z, p[k][0], p[k][1], p[(k + 1) % p.length][0], p[(k + 1) % p.length][1]));
        for (const l of close) {
          let inside = false;
          for (const s of l) {
            w = Math.min(w, pointSegment2(x, z, s.ax, s.az, s.bx, s.bz));
            if (s.az > z !== s.bz > z && x < ((s.bx - s.ax) * (z - s.az)) / (s.bz - s.az) + s.ax) inside = !inside;
          }
          if (inside) w = -1;
          if (w < 0) break;
        }
        c = w < 0 ? 0 : Math.max(0, Math.min(Math.sqrt(e) + edge, Math.sqrt(w) - margin)) * scale;
      }
      clear[i * nv + j] = c;
      most = Math.max(most, c);
    }
  }
  return { yard, zone, scale, u0, v0, nu, nv, clear, most, best: new Map() };
}

/** Clearance at a point of the yard's own axes, m. */
function clearAt(f: Field, u: number, v: number): number {
  // (Often asked about a point of the grid itself: a hair makes it that point's own cell, and not the one before.)
  const a = (u - f.u0) / CELL + SAME, b = (v - f.v0) / CELL + SAME, i = Math.floor(a), j = Math.floor(b);
  if (i < 0 || j < 0 || i >= f.nu - 1 || j >= f.nv - 1) return -1;
  const s = a - i, t = b - j, k = i * f.nv + j;
  const c = f.clear;
  return (c[k] * (1 - t) + c[k + 1] * t) * (1 - s) + (c[k + f.nv] * (1 - t) + c[k + f.nv + 1] * t) * s;
}

/** The best place for a piece in a yard: roomy, square to the yard, its front towards the nearest pavement. */
function bestIn(f: Field, p: Piece, rng: Rng): Place | null {
  const { yard: { origin: [ox, oz], dir: [ux, uz] } } = f;
  const k = 1 / f.scale, half = Math.min(p.w, p.d) / 2, across = Math.hypot(p.w, p.d) / 2;
  let best: Place | null = null;
  for (let i = 0; i < f.nu; i++) {
    for (let j = 0; j < f.nv; j++) {
      const c = f.clear[i * f.nv + j];
      if (c < half + PASSAGE) continue;
      const u = f.u0 + i * CELL, v = f.v0 + j * CELL;
      for (const turned of [false, true]) {
        const hu = ((turned ? p.d : p.w) / 2) * k, hv = ((turned ? p.w : p.d) / 2) * k;
        if (c < across + PASSAGE && !fits(f, u, v, hu, hv)) continue;
        const score = Math.min(c, p.roomy ?? 6) + rng.next() * 0.8;
        if (best && score <= best.score) continue;
        const front = frontOf(f, u, v, turned);
        best = { score, x: ox + u * ux - v * uz, z: oz + u * uz + v * ux, dx: front[0] * ux - front[1] * uz, dz: front[0] * uz + front[1] * ux };
      }
    }
  }
  return best;
}

function fits(f: Field, u: number, v: number, hu: number, hv: number): boolean {
  const nu = Math.ceil((2 * hu) / CELL), nv = Math.ceil((2 * hv) / CELL);
  for (let i = 0; i <= nu; i++) for (const s of [-1, 1]) if (clearAt(f, u - hu + (2 * hu * i) / nu, v + s * hv) < PASSAGE) return false;
  for (let j = 0; j <= nv; j++) for (const s of [-1, 1]) if (clearAt(f, u + s * hu, v - hv + (2 * hv * j) / nv) < PASSAGE) return false;
  return true;
}

/** Of the two ways its front can look, the one that gets out of the yard first without a wall in between. */
function frontOf(f: Field, u: number, v: number, turned: boolean): [number, number] {
  let best: [number, number] | null = null, least = Infinity;
  for (const s of [1, -1]) {
    const du = turned ? s : 0, dv = turned ? 0 : s;
    for (let d = CELL; d < 90; d += CELL) {
      const c = clearAt(f, u + du * d, v + dv * d);
      // Out of the yard; or at a wall.
      if (c < -0.01) {
        if (d < least) [least, best] = [d, [du, dv]];
        break;
      }
      if (c < 0.3 && !(clearAt(f, u + du * (d + CELL), v + dv * (d + CELL)) < -0.01)) break;
    }
  }
  return best ?? [turned ? 1 : 0, turned ? 0 : 1];
}

/** Nothing else goes where this is. */
function occupy(f: Field, s: YardSpot): void {
  const { origin: [ox, oz], dir: [ux, uz] } = f.yard;
  for (let i = 0; i < f.nu; i++) {
    for (let j = 0; j < f.nv; j++) {
      const k = i * f.nv + j;
      if (f.clear[k] <= 0) continue;
      const u = f.u0 + i * CELL, v = f.v0 + j * CELL;
      f.clear[k] = Math.min(f.clear[k], toSpot(s, ox + u * ux - v * uz, oz + u * uz + v * ux));
    }
  }
  f.best.clear();
}

/** How far a chart point is from a piece's rectangle, m; 0 in it. */
export function toSpot(s: YardSpot, x: number, z: number): number {
  const k = scaleAt(s.x, s.z), ex = (x - s.x) * k, ez = (z - s.z) * k;
  const a = Math.abs(ex * s.dz - ez * s.dx) - s.w / 2, b = Math.abs(ex * s.dx + ez * s.dz) - s.d / 2;
  return Math.hypot(Math.max(0, a), Math.max(0, b));
}

/** Street lamps beside the pieces that are still in use after dark: just off a corner, the arm over the piece. */
export function yardLamps(spots: readonly YardSpot[]): { x: number; z: number; dx: number; dz: number; glow: number }[] {
  const out: { x: number; z: number; dx: number; dz: number; glow: number }[] = [];
  for (const s of spots) {
    const p: Piece = PIECES[s.kind];
    if (!p.lamps) continue;
    const k = 1 / scaleAt(s.x, s.z);
    for (const [a, b] of p.lamps === 4 ? [[-1, 1], [1, -1], [1, 1], [-1, -1]] : s.which % 2 ? [[-1, -1], [1, 1]] : [[1, -1], [-1, 1]]) {
      // Its right is (dz, −dx) as one faces it.
      const u = a * (s.w / 2 + 0.7) * k, v = b * (s.d / 2 + 0.7) * k;
      const x = s.dz * u + s.dx * v, z = -s.dx * u + s.dz * v, l = Math.hypot(x, z);
      // They stand closer together than along a street, so each gives less.
      out.push({ x: s.x + x, z: s.z + z, dx: -x / l, dz: -z / l, glow: p.lamps === 4 ? 0.4 : 0.6 });
    }
  }
  return out;
}
