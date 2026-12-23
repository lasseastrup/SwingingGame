/**
 * The ground between the buildings: squares downtown, brick yards in midtown, cobbled courts in the old
 * town, cast slabs and quays in the harbour, lawns among the houses. One convex polygon per piece of the
 * street plan, from the back of its footways inwards (a little way under them, so no gap ever shows),
 * laid as a grid in the yard's own frame just above the city ground. Buildings simply stand on it.
 */
import type { CityLayout, DistrictId, Point2 } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { planLot } from '../buildings/lot';
import { scaleAt } from '../chart';
import { PavingIndex } from '../layout/clearance';
import type { YardSpot } from '../dressing/yards';
import type { CityPlan } from '../layout/index';
import { halfWidths } from '../layout/blocks';
import { SAME, area, centroid, clipHalfPlane, edgeLength, type Polygon } from '../layout/polygon';
import { sampleAt } from '../site';
import type { ExtraPiece } from './chunks';
import { GROUND, LAWN_COLOR, type GroundKind, type Rgb } from './ground';
import type { WallSpan } from './light';
import type { FlatMesh } from './refine';

export interface Yard {
  id: number;
  district: DistrictId;
  /** Chart metres, convex, positive area. */
  polygon: Polygon;
  kind: GroundKind;
  color: Rgb;
  /** Picks among the pattern's variations, 0…255. */
  seed: number;
  /** The pattern's frame: from `origin` (the yard's middle, or the Needle's) along `dir` (its longest side). */
  origin: Point2;
  dir: Point2;
  /** Between the Edge Road and the water. */
  quay: boolean;
}

/** Height above the city ground: as the park's lawn, a step down from the footways. */
export const YARD_Y = 0.03;
/** How far a yard reaches under the footways round it, m. */
const TUCK = 0.8;
/** A quay reaches further under: the Edge Road rounds off its bends, and its footway leaves their corners. */
const QUAY_TUCK = 2.6;
/** Yards end at least this far from the carriageway: under the footway, behind its kerb. */
const KERB_KEEP = 0.4;
/** A stretch of the Edge Road has a quay where the outline beyond it is at least this much shore. */
const QUAY_SHORE = 0.35;

const PALETTE: Record<DistrictId, { kind: GroundKind; colors: Rgb[] }> = {
  downtown: { kind: GROUND.inlay, colors: [[192, 176, 150], [184, 174, 158], [196, 172, 144]] },
  park: { kind: GROUND.lawn, colors: [LAWN_COLOR] },
  midtown: { kind: GROUND.bricks, colors: [[156, 100, 82], [146, 94, 80], [168, 120, 98]] },
  oldtown: { kind: GROUND.cobbles, colors: [[150, 130, 114], [158, 134, 118], [142, 128, 120]] },
  harbour: { kind: GROUND.cast, colors: [[154, 150, 142], [148, 148, 144], [160, 152, 140]] },
  residential: { kind: GROUND.lawn, colors: [[84, 130, 60], [78, 124, 58], [92, 136, 64]] },
};

export function cityYards(city: CityPlan): Yard[] {
  const out: Yard[] = [];
  const { plan } = city;
  const hw = halfWidths(city.network.profiles);
  const width = new Map(plan.roads.map((r) => [r.id, hw[r.cls]]));
  const needle = city.layout.lots.find((l) => l.landmark === 'needle');
  const asphalt = new PavingIndex(city.flat.pieces, ['asphalt']);
  const add = (outline: Polygon, district: DistrictId, quay: boolean): void => {
    const polygon = offTheRoad(outline, asphalt);
    if (polygon.length < 3 || area(polygon) < 30) return;
    const rng = new Rng(mixSeed(city.seed, 0x9a4d + out.length));
    const style = PALETTE[district];
    let long = 0;
    for (let i = 1; i < polygon.length; i++) if (edgeLength(polygon, i) > edgeLength(polygon, long) + SAME) long = i;
    const a = polygon[long], b = polygon[(long + 1) % polygon.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const yard: Yard = {
      id: out.length,
      district,
      polygon,
      kind: style.kind,
      color: rng.pick(style.colors),
      seed: rng.int(0, 255),
      origin: centroid(polygon),
      dir: [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
      quay,
    };
    if (needle && holds(polygon, centroid(needle.outline))) {
      yard.kind = GROUND.compass;
      yard.color = [196, 180, 154];
      yard.seed &= 127;
      yard.origin = needleAxis(needle);
    }
    out.push(yard);
  };
  plan.pieces.forEach((piece, i) => {
    if (i === plan.park) return;
    // The Edge Road may bend round a cove, into the piece: a yard for each side of the bend.
    for (const part of convexParts(piece.polygon, piece.roads.map((id) => width.get(id)! - TUCK))) {
      let p: Polygon = part.polygon;
      for (let e = 0; e < part.polygon.length && p.length >= 3; e++) if (part.inset[e] > 0) p = clipIn(p, part.polygon, e, part.inset[e]);
      add(p, piece.district, false);
    }
  });
  // The quays: from the Edge Road to the water, one per stretch, meeting along the rays through its bends.
  const edge = plan.edge;
  for (let i = 0; i < edge.length; i++) {
    const [p, q] = [edge[i], edge[(i + 1) % edge.length]];
    const ap = Math.atan2(p[1], p[0]), aq = Math.atan2(q[1], q[0]);
    if (sampleAt(plan.outline.shore, ap) < QUAY_SHORE || sampleAt(plan.outline.shore, aq) < QUAY_SHORE) continue;
    const at = (a: number, r: number): Point2 => [Math.cos(a) * r, Math.sin(a) * r];
    const near = (k: number): number => {
      // Out along the ray far enough to be that far from the road, which the ray crosses at a slant.
      const [a, b, c] = [edge[(k + edge.length - 1) % edge.length], edge[k % edge.length], edge[(k + 1) % edge.length]];
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]), r = Math.hypot(b[0], b[1]);
      const slant = Math.abs((c[1] - a[1]) * b[0] - (c[0] - a[0]) * b[1]) / (l * r);
      return r + (hw.avenue - QUAY_TUCK) / Math.max(0.6, slant);
    };
    const np = near(i), nq = near(i + 1);
    const op = sampleAt(plan.outline.radius, ap) - 0.5, oq = sampleAt(plan.outline.radius, aq) - 0.5;
    if (op - np < 3 || oq - nq < 3) continue;
    let poly: Polygon = [at(ap, np), at(ap, op), at(aq, oq), at(aq, nq)];
    if (area(poly) < 0) poly = poly.reverse();
    add(poly, 'harbour', true);
  }
  return out;
}

/**
 * The statue stands in the middle of a compass, as the Needle does, laid into its square's own cobbles: past the
 * compass's last hoop the shader goes back to those (`ground.ts`), which it knows by the upper half of the seed.
 */
export function paveSquare(yards: readonly Yard[], squares: readonly YardSpot[]): void {
  for (const s of squares) {
    if (s.kind !== 'statue') continue;
    const yard = yards.find((y) => holds(y.polygon, [s.x, s.z]));
    if (!yard) continue;
    yard.kind = GROUND.compass;
    yard.seed |= 128;
    yard.origin = [s.x, s.z];
    // North on the rose is where the statue looks.
    yard.dir = [s.dx, s.dz];
  }
}

/**
 * A yard with its corners cut back wherever a junction's kerb sweeps into them: the yard lies a hand above
 * the road's own level, so it must end under the footway.
 */
function offTheRoad(polygon: Polygon, asphalt: PavingIndex): Polygon {
  let p = polygon;
  for (let pass = 0; pass < 24; pass++) {
    const i = p.findIndex(([x, z]) => asphalt.pointClearance(x, z, KERB_KEEP) < KERB_KEEP);
    if (i < 0 || p.length < 3) break;
    const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, lc = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
    const nx = (a[0] - b[0]) / la + (c[0] - b[0]) / lc, nz = (a[1] - b[1]) / la + (c[1] - b[1]) / lc;
    const l = Math.hypot(nx, nz);
    if (l < 1e-3) break;
    p = clipHalfPlane(p, nx / l, nz / l, (nx * b[0] + nz * b[1]) / l + 0.6);
  }
  // Where a sharp fork's road swings along a side, the side turns about its far end until it is clear.
  for (let e = 0, tries = 0; e < p.length && p.length >= 3; ) {
    const a = p[e], b = p[(e + 1) % p.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    let hit = -1;
    for (let s = 2; s < l - 1 && hit < 0; s += 2) if (asphalt.pointClearance(a[0] + ux * s, a[1] + uz * s, KERB_KEEP) < KERB_KEEP) hit = s;
    if (hit < 0 || ++tries > 12) {
      e++;
      tries = 0;
      continue;
    }
    const pivot = hit > l / 2 ? a : b;
    // In by a kerb's width where the road was found; the inward normal of a side is (−dz, dx).
    const qx = a[0] + ux * hit - uz * 0.5 - pivot[0], qz = a[1] + uz * hit + ux * 0.5 - pivot[1];
    const lq = Math.hypot(qx, qz) * (hit > l / 2 ? 1 : -1);
    p = clipHalfPlane(p, -qz / lq, qx / lq, (-qz * pivot[0] + qx * pivot[1]) / lq);
  }
  return p;
}

/** A polygon cut at its reflex corners, along their bisectors, into convex ones; a cut keeps no distance. */
function convexParts(polygon: Polygon, inset: number[]): { polygon: Polygon; inset: number[] }[] {
  const n = polygon.length;
  for (let i = 0; i < n; i++) {
    const a = polygon[(i + n - 1) % n], b = polygon[i], c = polygon[(i + 1) % n];
    const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
    const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
    if (lu < 1e-6 || lv < 1e-6 || (ux * vz - uz * vx) / (lu * lv) > -0.02) continue;
    // The line through the corner square to the way the outline runs past it.
    const nx = ux / lu + vx / lv, nz = uz / lu + vz / lv;
    const at = nx * b[0] + nz * b[1];
    const [p, pi] = cut(polygon, inset, nx, nz, at);
    const [q, qi] = cut(polygon, inset, -nx, -nz, -at);
    return [...(p.length >= 3 && area(p) > 1 ? convexParts(p, pi) : []), ...(q.length >= 3 && area(q) > 1 ? convexParts(q, qi) : [])];
  }
  return [{ polygon, inset }];
}

/** The part of a polygon where nx·x + nz·z ≥ c, each edge keeping its distance; the cut has none. */
function cut(p: Polygon, d: number[], nx: number, nz: number, c: number): [Polygon, number[]] {
  const out: Polygon = [];
  const outD: number[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const da = nx * a[0] + nz * a[1] - c, db = nx * b[0] + nz * b[1] - c;
    // A corner on the line belongs to both sides.
    const ina = da > -1e-6, inb = db > -1e-6;
    const t = da / (da - db);
    const x: Point2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (ina) {
      out.push(a);
      if (inb) outD.push(d[i]);
      else if (da > 1e-6) {
        outD.push(d[i]);
        out.push(x);
        outD.push(0);
      } else outD.push(0);
    } else if (inb && db > 1e-6) {
      out.push(x);
      outD.push(d[i]);
    }
  }
  return [out, outD];
}

/** Where the Needle's own middle is, on the chart. */
function needleAxis(lot: CityLayout['lots'][number]): Point2 {
  const plan = planLot(lot);
  const k = 1 / scaleAt(plan.frame.cx, plan.frame.cz);
  const spire = plan.landmark?.kind === 'spire' ? plan.landmark : { x: 0, z: 0 };
  return [plan.frame.cx + spire.x * k, plan.frame.cz + spire.z * k];
}

function clipIn(p: Polygon, of: Polygon, edge: number, d: number): Polygon {
  const a = of[edge], b = of[(edge + 1) % of.length];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
  return clipHalfPlane(p, nx, nz, nx * a[0] + nz * a[1] + d);
}

function holds(p: Polygon, [x, z]: Point2): boolean {
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    if ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false;
  }
  return true;
}

/** The yards as ground pieces, in squares of `cell` metres (the chart bends each a few millimetres). */
export function buildYardPieces(yards: readonly Yard[], cell: number): ExtraPiece[] {
  return yards.map((y) => {
    const [cx, cz] = centroid(y.polygon);
    return {
      cx,
      cz,
      material: y.kind === GROUND.lawn ? 'grass' : 'concrete',
      mesh: gridOver(y.polygon, y.origin, y.dir, cell),
      refined: true,
      ground: { kind: y.kind, color: y.color, seed: y.seed, origin: y.origin, dir: y.dir },
    };
  });
}

/** A convex polygon cut along a square grid: every cell its own convex piece, sharing corners with the next. */
function gridOver(poly: Polygon, [ox, oz]: Point2, [ux, uz]: Point2, cell: number): FlatMesh {
  const local = poly.map(([x, z]) => [(x - ox) * ux + (z - oz) * uz, (z - oz) * ux - (x - ox) * uz] as Point2);
  const positions: number[] = [];
  const indices: number[] = [];
  const seen = new Map<string, number>();
  const vertex = ([s, t]: Point2): number => {
    const key = `${Math.round(s * 1000)},${Math.round(t * 1000)}`;
    let v = seen.get(key);
    if (v === undefined) {
      seen.set(key, (v = positions.length / 3));
      positions.push(ox + s * ux - t * uz, YARD_Y, oz + s * uz + t * ux);
    }
    return v;
  };
  const s0 = Math.floor(Math.min(...local.map((p) => p[0])) / cell), s1 = Math.ceil(Math.max(...local.map((p) => p[0])) / cell);
  for (let i = s0; i < s1; i++) {
    let column = clipHalfPlane(local, 1, 0, i * cell);
    column = clipHalfPlane(column, -1, 0, -(i + 1) * cell);
    if (column.length < 3) continue;
    const t0 = Math.floor(Math.min(...column.map((p) => p[1])) / cell), t1 = Math.ceil(Math.max(...column.map((p) => p[1])) / cell);
    for (let j = t0; j < t1; j++) {
      let square = clipHalfPlane(column, 0, 1, j * cell);
      square = clipHalfPlane(square, 0, -1, -(j + 1) * cell);
      if (square.length < 3 || area(square) < 1e-4) continue;
      const ring = square.map(vertex).filter((v, k, all) => v !== all[(k + 1) % all.length]);
      for (let k = 1; k + 1 < ring.length; k++) indices.push(ring[0], ring[k + 1], ring[k]);
    }
  }
  return { positions, indices };
}

/**
 * Every building's walls at street level, in chart metres, with how brightly its ground floor lights the street
 * at night: shop windows most, a lobby's glass a little less, flats hardly.
 */
export function wallSpans(layout: CityLayout): WallSpan[][] {
  const buildings: WallSpan[][] = [];
  for (const lot of layout.lots) {
    const plan = planLot(lot);
    if (!plan.building) continue;
    const st = plan.building.style;
    const glow = st.ground === 'storefront' ? 1 : st.windows === 'curtain' ? 0.75 : st.ground === 'solid' ? 0.1 : 0.35;
    const k = 1 / scaleAt(plan.frame.cx, plan.frame.cz);
    const fp = plan.building.footprint.map((p) => [plan.frame.cx + p.x * k, plan.frame.cz + p.z * k] as Point2);
    buildings.push(
      fp.map(([ax, az], i) => {
        const [bx, bz] = fp[(i + 1) % fp.length];
        return { ax, az, bx, bz, glow };
      }),
    );
  }
  return buildings;
}
