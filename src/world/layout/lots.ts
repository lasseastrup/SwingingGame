/**
 * Blocks into lots (DESIGN §9.4), per district style (`LOT_STYLE`): how deep lots run back from the
 * street, how wide their frontage is, how far apart they stand.
 *
 * - **Rectangular blocks** (most of a neighbourhood's grid, at whatever angle it runs) are ringed
 *   with lots round a courtyard, in the block's own frame: a row along the first and third sides
 *   owning the corners, a column along the other two between them. A block too small for a
 *   courtyard gets two rows back to back. Every lot is a rectangle and fronts a road.
 * - **Other blocks** (triangles and trapezoids where a grid meets a radial or the Ring, and the
 *   quays) are split in half across their longest side until each lot is about the district's
 *   size; pieces with no side on a road are courtyard and left empty. Corners sharper than the
 *   contract allows are cut off flatiron-style, square to the corner's bisector.
 *
 * Gaps between neighbouring lots are made by moving their shared sides apart, never their fronts.
 */
import type { DistrictId, Point2 } from '../../contracts/city';
import { Rng } from '../../core/rng';
import { FACING_RANK, type Block, type Facing } from './blocks';
import { LOT_STYLE, MIN_LOT_ANGLE_DEG, MIN_LOT_WIDTH } from './params';
import { SAME, area, cleanPolygon, edgeLength, interiorAngle, minWidth, sideOf, validOutline, type Polygon } from './polygon';

export interface LotDraft {
  outline: Polygon;
  frontEdge: number;
  district: DistrictId;
  /** What the front faces (for landmarks and storeys). */
  front: Facing;
  /** The block it came from (index into the block list). */
  block: number;
}

/** A lot before gaps: its outline and, per edge, whether that edge is frontage (on the block's rim). */
interface Piece {
  poly: Polygon;
  front: boolean[];
  facing: Facing[];
}

export function lotsForBlocks(blocks: readonly Block[], rng: Rng): LotDraft[] {
  const out: LotDraft[] = [];
  blocks.forEach((block, index) => {
    const style = LOT_STYLE[block.district];
    const pieces = block.rect ? rotatedRectLots(block, rng) : splitLots(block, rng);
    for (const piece of pieces) {
      const gapped = applyGaps(piece, style.gap / 2);
      if (!gapped) continue;
      const lot = finish(gapped, block.district, index);
      if (lot) out.push(lot);
    }
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Rectangles

/**
 * Lots for a rectangle at any angle: in its own frame (u along its first side, v square to it,
 * into the block) it is [0, W] × [0, D] with its sides in the order `rectLots` expects.
 */
function rotatedRectLots(block: Block, rng: Rng): Piece[] {
  const [o, c1] = block.polygon;
  const w = Math.hypot(c1[0] - o[0], c1[1] - o[1]);
  const ux = (c1[0] - o[0]) / w;
  const uz = (c1[1] - o[1]) / w;
  // The left normal: into a polygon with positive area.
  const vx = -uz;
  const vz = ux;
  const toLocal = ([x, z]: Point2): Point2 => [(x - o[0]) * ux + (z - o[1]) * uz, (x - o[0]) * vx + (z - o[1]) * vz];
  const toChart = ([a, b]: Point2): Point2 => [o[0] + a * ux + b * vx, o[1] + a * uz + b * vz];
  const local = block.polygon.map(toLocal);
  // Square the local corners off exactly (they are within a degree and a half of square).
  const W = (local[1][0] + local[2][0]) / 2;
  const D = (local[2][1] + local[3][1]) / 2;
  const square: Block = { ...block, polygon: [[0, 0], [W, 0], [W, D], [0, D]] };
  return rectLots(square, rng).map((piece) => ({ ...piece, poly: piece.poly.map(toChart) }));
}

function rectLots(block: Block, rng: Rng): Piece[] {
  const style = LOT_STYLE[block.district];
  const [[x0, z0], , [x1, z1]] = block.polygon;
  const W = x1 - x0;
  const D = z1 - z0;
  const [fN, fE, fS, fW] = block.facing;
  const pieces: Piece[] = [];

  // A lot from x0..x1, z0..z1, with its frontage on the named sides.
  const lot = (ax: number, az: number, bx: number, bz: number, n: boolean, e: boolean, s: boolean, w: boolean): Piece => ({
    poly: [
      [ax, az],
      [bx, az],
      [bx, bz],
      [ax, bz],
    ],
    front: [n, e, s, w],
    facing: [n ? fN : 'none', e ? fE : 'none', s ? fS : 'none', w ? fW : 'none'],
  });

  // Cut [a, b] into lots of about the district's frontage; returns the cut positions.
  const cuts = (a: number, b: number): number[] => {
    const len = b - a;
    const [lo, hi] = style.frontage;
    const target = lo + rng.next() * (hi - lo);
    const k = Math.max(1, Math.round(len / target));
    const out = [a];
    for (let i = 1; i < k; i++) {
      // A little irregularity, so a street of lots is not a ruler.
      const jitter = (rng.next() - 0.5) * 0.3 * (len / k);
      out.push(a + (len * i) / k + jitter);
    }
    out.push(b);
    return out;
  };

  const d = style.depth;
  if (W >= 2 * d + 8 && D >= 2 * d + 8) {
    // Rows along the avenues (north and south, owning the corners), columns along the streets.
    for (const [za, zb, north] of [
      [z0, z0 + d, true],
      [z1 - d, z1, false],
    ] as [number, number, boolean][]) {
      const xs = cuts(x0, x1);
      for (let i = 0; i + 1 < xs.length; i++) {
        pieces.push(lot(xs[i], za, xs[i + 1], zb, north, i === xs.length - 2, !north, i === 0));
      }
    }
    for (const [xa, xb, west] of [
      [x0, x0 + d, true],
      [x1 - d, x1, false],
    ] as [number, number, boolean][]) {
      const zs = cuts(z0 + d, z1 - d);
      for (let i = 0; i + 1 < zs.length; i++) pieces.push(lot(xa, zs[i], xb, zs[i + 1], false, !west, false, west));
    }
    return pieces;
  }

  // Too small for a courtyard: two rows back to back, or one if it is shallow.
  if (D >= 2 * Math.min(d, D / 2) && D > 24) {
    const mid = z0 + D / 2;
    for (const [za, zb, north] of [
      [z0, mid, true],
      [mid, z1, false],
    ] as [number, number, boolean][]) {
      const xs = cuts(x0, x1);
      for (let i = 0; i + 1 < xs.length; i++) {
        pieces.push(lot(xs[i], za, xs[i + 1], zb, north, i === xs.length - 2, !north, i === 0));
      }
    }
    return pieces;
  }
  const xs = cuts(x0, x1);
  for (let i = 0; i + 1 < xs.length; i++) pieces.push(lot(xs[i], z0, xs[i + 1], z1, true, i === xs.length - 2, true, i === 0));
  return pieces;
}

// ---------------------------------------------------------------------------------------------
// The boulevard's pieces

function splitLots(block: Block, rng: Rng): Piece[] {
  const style = LOT_STYLE[block.district];
  const target = style.depth * ((style.frontage[0] + style.frontage[1]) / 2);
  const start: Piece = { poly: block.polygon, front: block.facing.map((f) => f !== 'none'), facing: block.facing.slice() };
  const done: Piece[] = [];
  const queue = [start];
  while (queue.length > 0) {
    const piece = queue.pop()!;
    const a = area(piece.poly);
    // Longest side, and whether the piece is still bigger than a lot.
    let longest = 0;
    let li = 0;
    for (let i = 0; i < piece.poly.length; i++) {
      const l = edgeLength(piece.poly, i);
      if (l > longest + SAME) {
        longest = l;
        li = i;
      }
    }
    if (a <= target * 1.4 && longest <= style.frontage[1] * 1.6) {
      if (piece.front.some(Boolean)) done.push(piece);
      continue;
    }
    // Cut square across the longest side, somewhere near its middle.
    const p = piece.poly[li];
    const q = piece.poly[(li + 1) % piece.poly.length];
    const dx = (q[0] - p[0]) / longest;
    const dz = (q[1] - p[1]) / longest;
    const t = longest * (0.42 + rng.next() * 0.16);
    const c = dx * (p[0] + dx * t) + dz * (p[1] + dz * t);
    const halves = [splitPiece(piece, dx, dz, c), splitPiece(piece, -dx, -dz, -c)];
    for (const h of halves) if (h.poly.length >= 3 && area(h.poly) > 20) queue.push(h);
  }
  return done.map((piece) => chamferAcute(piece));
}

/** The part of a piece where dx·x + dz·z ≥ c; the new edge along the cut is not frontage. */
function splitPiece(piece: Piece, nx: number, nz: number, c: number): Piece {
  const p = piece.poly;
  const poly: Polygon = [];
  const front: boolean[] = [];
  const facing: Facing[] = [];
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    const da = nx * a[0] + nz * a[1] - c;
    const db = nx * b[0] + nz * b[1] - c;
    const sa = sideOf(da);
    const sb = sideOf(db);
    const crossing = sa * sb < 0;
    const at = (): Point2 => {
      const t = da / (da - db);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    if (sa >= 0) {
      poly.push(a);
      // (From a corner on the line, out: the next side runs along the cut.)
      const along = sa === 0 && sb < 0;
      front.push(!along && piece.front[i]);
      facing.push(along ? 'none' : piece.facing[i]);
      if (crossing) {
        poly.push(at());
        front.push(false);
        facing.push('none');
      }
    } else if (crossing) {
      poly.push(at());
      front.push(piece.front[i]);
      facing.push(piece.facing[i]);
    }
  }
  return { poly, front, facing };
}

/**
 * Cut every corner sharper than the contract allows square to its bisector, the way the Flatiron
 * Building's prow is cut: the new edge is `length` long and both new corners are 90° + θ/2.
 */
function chamferAcute(piece: Piece, length = 3): Piece {
  let cur = piece;
  for (let pass = 0; pass < 4; pass++) {
    const p = cur.poly;
    let worst = -1;
    let worstAngle = MIN_LOT_ANGLE_DEG;
    for (let i = 0; i < p.length; i++) {
      const ang = interiorAngle(p, i);
      if (ang < worstAngle - SAME) {
        worstAngle = ang;
        worst = i;
      }
    }
    if (worst < 0) return cur;
    const v = p[worst];
    const prev = p[(worst + p.length - 1) % p.length];
    const next = p[(worst + 1) % p.length];
    const ux = prev[0] - v[0], uz = prev[1] - v[1];
    const wx = next[0] - v[0], wz = next[1] - v[1];
    const lu = Math.hypot(ux, uz), lw = Math.hypot(wx, wz);
    let bx = ux / lu + wx / lw;
    let bz = uz / lu + wz / lw;
    const lb = Math.hypot(bx, bz) || 1;
    bx /= lb;
    bz /= lb;
    const half = (worstAngle * Math.PI) / 360;
    const depth = length / 2 / Math.tan(half);
    // The chamfer's own edge faces whatever the two sides it cuts between face, the better of them.
    const before = cur.facing[(worst + p.length - 1) % p.length];
    const after = cur.facing[worst];
    const label = FACING_RANK[before] >= FACING_RANK[after] ? before : after;
    const cut = splitPiece(cur, bx, bz, bx * v[0] + bz * v[1] + depth);
    // `splitPiece` marks the new edge as an inside cut; it is on the rim here, facing the junction.
    for (let i = 0; i < cut.poly.length; i++) {
      if (!cut.front[i] && cut.facing[i] === 'none' && onLine(cut.poly[i], cut.poly[(i + 1) % cut.poly.length], bx, bz, bx * v[0] + bz * v[1] + depth)) {
        cut.front[i] = label !== 'none';
        cut.facing[i] = label;
      }
    }
    cur = cut;
  }
  return cur;
}

function onLine(a: Point2, b: Point2, nx: number, nz: number, c: number): boolean {
  return Math.abs(nx * a[0] + nz * a[1] - c) < 1e-6 && Math.abs(nx * b[0] + nz * b[1] - c) < 1e-6;
}

// ---------------------------------------------------------------------------------------------
// Gaps and the finished lot

/**
 * Move every side that is not frontage inward by `half` (half the gap: the neighbour moves its side
 * the other way), keeping each corner where its two moved sides now meet.
 */
function applyGaps(piece: Piece, half: number): Piece | null {
  if (half <= 0) return piece;
  const p = piece.poly;
  const n = p.length;
  const lines: { nx: number; nz: number; c: number; dx: number; dz: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const dx = (b[0] - a[0]) / l;
    const dz = (b[1] - a[1]) / l;
    const nx = -dz;
    const nz = dx;
    const off = piece.front[i] ? 0 : half;
    lines.push({ nx, nz, c: nx * a[0] + nz * a[1] + off, dx, dz });
  }
  const poly: Polygon = [];
  for (let i = 0; i < n; i++) {
    const L0 = lines[(i + n - 1) % n];
    const L1 = lines[i];
    const det = L0.nx * L1.nz - L0.nz * L1.nx;
    if (Math.abs(det) < 1e-9) {
      // Two sides in line: the corner moves straight in by the side's own offset.
      const off = L1.c - (L1.nx * p[i][0] + L1.nz * p[i][1]);
      poly.push([p[i][0] + L1.nx * off, p[i][1] + L1.nz * off]);
      continue;
    }
    poly.push([(L0.c * L1.nz - L1.c * L0.nz) / det, (L0.nx * L1.c - L1.nx * L0.c) / det]);
  }
  if (area(poly) <= 0) return null;
  return { poly, front: piece.front, facing: piece.facing };
}

function finish(piece: Piece, district: DistrictId, block: number): LotDraft | null {
  // Clean up, keeping each surviving edge's frontage flag (by matching edges to the originals).
  const poly = cleanPolygon(piece.poly, 0.3, 0.5);
  if (poly.length < 3 || area(poly) < 40 || minWidth(poly) < MIN_LOT_WIDTH) return null;
  let frontEdge = -1;
  let best = -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const k = matchEdge(piece, a, b);
    if (k < 0 || !piece.front[k]) continue;
    const score = FACING_RANK[piece.facing[k]] * 1000 + edgeLength(poly, i);
    if (score > best + SAME) {
      best = score;
      frontEdge = i;
    }
  }
  if (frontEdge < 0 || !validOutline(poly, 70)) return null;
  const k = matchEdge(piece, poly[frontEdge], poly[(frontEdge + 1) % poly.length]);
  return { outline: poly, frontEdge, district, front: piece.facing[k], block };
}

/** Which edge of the piece a cleaned edge lies along (−1 if none). */
function matchEdge(piece: Piece, a: Point2, b: Point2): number {
  const p = piece.poly;
  for (let i = 0; i < p.length; i++) {
    const s = p[i];
    const e = p[(i + 1) % p.length];
    const dx = e[0] - s[0], dz = e[1] - s[1];
    const l = Math.hypot(dx, dz);
    if (l < 1e-9) continue;
    const off = (q: Point2) => Math.abs((q[0] - s[0]) * dz - (q[1] - s[1]) * dx) / l;
    if (off(a) < 1e-4 && off(b) < 1e-4 && (b[0] - a[0]) * dx + (b[1] - a[1]) * dz > 0) return i;
  }
  return -1;
}
