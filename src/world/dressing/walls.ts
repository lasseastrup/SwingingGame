/**
 * A building's walls as the dressing needs them: every stretch of facade with its own frame (right, up, out, seen from
 * the street) and where its windows are, storey by storey. The numbers are those Storey's massing hands the facade
 * shader (`buildLOD2`, massing.ts), so an awning hangs over the shop the shader draws and a balcony stands at a window.
 */
import {
  T_EXT, bayLayout, blankAt, corners, edgeInfo, facadeSpan, floorBase, floorH, fpAt, groundKind, miter, styleAt, tierGeo, tiers, winSpec,
  type StoreyBuilding,
} from '../../vendor/storey/storey.js';
import { windowSeed } from '../buildings/windows';
import type { V3 } from './builder';

export interface Wall {
  /** Index of its edge in the tier's outline (0 on the street front), and the tier's storeys [k0, k1). */
  edge: number;
  k0: number;
  k1: number;
  /** The left end of its face (as you face it) at the building's ground floor; unit [x, z] to the right, and out. */
  at: V3;
  right: [number, number];
  out: [number, number];
  length: number;
  /** Bays: how many, how wide, where the first begins (m from the left end). None on a blank wall. */
  bays: number;
  bay: number;
  start: number;
  /** Storey counts bays along the outline, which may be from right to left. */
  reversed: boolean;
  /** Where along its edge of the outline the left end is. */
  from: number;
}

export interface Storey {
  k: number;
  /** Floor level and height, m. */
  y: number;
  h: number;
  /** The windows in each bay: width, and from where to where above the floor. Null where there are none. */
  window: { w: number; y0: number; y1: number; kind: string } | null;
}

export function wallsOf(b: StoreyBuilding): Wall[] {
  const out: Wall[] = [];
  for (const t of tiers(b)) {
    const st = styleAt(b, t.k0);
    const blank = blankAt(b, t.k0);
    const g = tierGeo(b, fpAt(b, t.k0));
    for (let i = 0; i < g.fp.length; i++) {
      const { a, L, u, w } = edgeInfo(g.Wp, i, g.ccw);
      const m = miter(g.cor, i, L);
      const [uS, uE] = facadeSpan(m, L);
      const s = m.S.s + m.S.k * T_EXT, e = m.E.s + m.E.k * T_EXT;
      const { n, bay } = blank.includes(i) ? { n: 0, bay: 0 } : bayLayout(st, uS, uE);
      // Facing the wall, the outline runs to the left if it is anticlockwise in (x, z).
      const rev = g.ccw;
      const from = rev ? e : s;
      out.push({
        edge: i,
        k0: t.k0,
        k1: t.k1,
        at: [a[0] + u[0] * from + w[0] * T_EXT, 0, a[1] + u[1] * from + w[1] * T_EXT],
        right: rev ? [-u[0], -u[1]] : [u[0], u[1]],
        out: [w[0], w[1]],
        length: e - s,
        bays: n,
        bay,
        start: rev ? e - uE : uS - s,
        reversed: rev,
        from,
      });
    }
  }
  return out;
}

export function storeysOf(b: StoreyBuilding, w: Wall): Storey[] {
  const out: Storey[] = [];
  const st = styleAt(b, w.k0);
  for (let k = w.k0; k < w.k1; k++) {
    const h = floorH(b, k);
    const kind = k === 0 ? groundKind(st) : st.windows;
    const spec = w.bays ? winSpec(kind, h, st) : null;
    const wide = spec ? (spec.full != null ? w.bay - spec.full : Math.min(spec.w ?? 0, w.bay - 0.5)) : 0;
    out.push({ k, y: floorBase(b, k), h, window: spec && wide >= 0.45 ? { w: wide, y0: spec.y0, y1: spec.y1, kind } : null });
  }
  return out;
}

/** A place along the wall's edge of the outline, as Storey measures it, in m from the wall's left end. */
export const alongWall = (w: Wall, u: number): number => (w.reversed ? w.from - u : u - w.from);

/** The middle of bay j (counted from the left), m from the wall's left end. */
export const bayAt = (w: Wall, j: number): number => w.start + (j + 0.5) * w.bay;

export interface ShopUnit {
  /** From, to: m from the wall's left end. */
  x0: number;
  x1: number;
  /** The middle of its door's bay. */
  door: number;
  bays: number;
  /** Which of the facade shader's shop paints it wears (facade.ts FC_SHOPS). */
  hash: number;
}

/** The shops the facade shader draws along a ground-floor wall (facade.ts): two or three bays each, the first a door. */
export function shopsOf(w: Wall, building: number): ShopUnit[] {
  if (!w.bays || w.k0 !== 0) return [];
  const seed = windowSeed(building, w.edge, 0);
  const f = Math.fround(seed * 0.0137) % 1;
  const bays = f >= 0.55 ? 3 : 2;
  const out: ShopUnit[] = [];
  for (let u = 0; u * bays < w.bays; u++) {
    const j0 = u * bays, j1 = Math.min(w.bays, j0 + bays);
    // Counted along the outline; turned round where that runs to the left.
    const a = w.reversed ? w.bays - j1 : j0, c = w.reversed ? w.bays - j0 : j1;
    out.push({
      x0: w.start + a * w.bay,
      x1: w.start + c * w.bay,
      door: bayAt(w, w.reversed ? w.bays - 1 - j0 : j0),
      bays: j1 - j0,
      hash: shaderHash(u + 1, seed * 0.173),
    });
  }
  return w.reversed ? out.reverse() : out;
}

/** The facade shader's `fcHash`, near enough for picking a colour. */
function shaderHash(x: number, y: number): number {
  const fr = (v: number) => v - Math.floor(v);
  let a = fr(x * 0.1031), b = fr(y * 0.1031), c = fr(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d;
  b += d;
  c += d;
  return fr((a + b) * c);
}

/** The corners of an outline that stand out, for drainpipes and cornices: indices into it. */
export function convexCorners(b: StoreyBuilding, k: number): boolean[] {
  const g = tierGeo(b, fpAt(b, k));
  return corners(g.fp, g.ccw).map((c) => c.sg > 0);
}
