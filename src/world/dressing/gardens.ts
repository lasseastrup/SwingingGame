/**
 * What lies round a building's foot: front gardens with their paths and hedges, planters before the offices, tubs by
 * the doors, beds of vegetables and somebody's flamingos in the passages between the houses; what hangs across those
 * passages, washing and strings of lights; and the pots on the terraces of the towers.
 *
 * Nothing here is solid: it is soft, or no higher than a car's bonnet. What the car runs into stands in the yards
 * (yards.ts). All of it is near dressing, built on the building's own frame but standing on the ground, which falls
 * away from that frame as the planet does.
 */
import { floorBase, roofY } from '../../vendor/storey/storey.js';
import { GROUND_RADIUS } from '../chart';
import { YARD_Y } from '../roads/yards';
import { FACE, KIND, LEAVES, PETALS, blend, tone, type Dresser, type V3 } from './builder';
import { PATTERN, onWall, pot, topiary } from './facades';
import type { Site } from './site';
import { CLOTHS, CREAM, DARK, TIMBER, chair, deckchair, duck, lights, line, parasol, planter, table, terrace } from './things';
import { bayAt, storeysOf, type Wall } from './walls';

const SOIL = 0x5a4232;
const SLAB = 0xe2d6c2;

/** A wall's foot: its frame, and how high the ground is before it. */
interface Foot {
  s: Site;
  d: Dresser;
  w: Wall;
  /** The ground's height at x along the wall and z out from it, in the building's metres. */
  y(x: number, z: number): number;
}

function footOf(s: Site, w: Wall): Foot {
  const { at, right, out } = w;
  return {
    s,
    w,
    d: s.near,
    y(x, z) {
      const px = at[0] + right[0] * x + out[0] * z, pz = at[2] + right[1] * x + out[1] * z;
      return s.sink + YARD_Y - (px * px + pz * pz) / (2 * GROUND_RADIUS);
    },
  };
}

/** The dresser in the wall's own frame, for what runs along it. */
const along = (g: Foot): Dresser => onWall(g.d, g.w, 0, 0).fold('floor');

/** The dresser standing on the ground before the wall. */
function stand(g: Foot, x: number, z: number): Dresser {
  const { at, right, out } = g.w;
  return g.d.frame([at[0] + right[0] * x + out[0] * z, g.y(x, z), at[2] + right[1] * x + out[1] * z], right, out).fold('floor');
}

/** How far out from a wall something runs, at x along it. */
type Line = (x: number) => number;

/** The habits of a house, so that its garden is one garden. */
interface Habits {
  edging: 'hedge' | 'pickets' | 'wall' | 'open';
  leaf: number;
  paint: number;
  brick: number;
  bloom: number;
  petal: number;
}

/** Where a tower steps in, somebody has put out pots: against the wall, for its outer edge is for landing on. */
export function dressTerraces(s: Site): void {
  for (const w of s.walls) {
    const under = w.k0 ? s.walls.find((v) => v.edge === w.edge && v.k1 === w.k0) : undefined;
    if (!under || s.b.floors[w.k0].terraceRoof) continue;
    const deep = (under.at[0] - w.at[0]) * w.out[0] + (under.at[2] - w.at[2]) * w.out[1];
    if (deep > 1.7) terrace(onWall(s.near, w, 0, floorBase(s.b, w.k0)).small(), w.length, deep, s.rng, s.rng.pick([0xb9ac98, 0x9c5a44, 0x4f6b66]));
  }
}

export function dressGround(s: Site, sites: readonly (Site | undefined)[]): void {
  const { rng } = s;
  const h: Habits = {
    edging: rng.pick(['hedge', 'hedge', 'pickets', 'pickets', 'wall', 'open']),
    leaf: rng.pick(LEAVES),
    paint: rng.chance(0.6) ? 0xfaf3e4 : blend(s.plan.look.accent, '#ffffff', 0.35),
    brick: blend(rng.pick([0xa9604f, 0xb8806a, 0x8f5a4c]), s.plan.building!.style.wall, 0.25),
    bloom: rng.chance(0.4) ? 0.3 : 0,
    petal: rng.int(0, PETALS.length - 1),
  };
  const ground = s.walls.filter((w) => w.k0 === 0 && w.length > 2.5);
  for (const w of ground) {
    const g = footOf(s, w);
    const facing = s.across(w, w.length / 2), strip = s.strip(w);
    if (strip < 10 && (!facing || facing.far > strip)) street(g, h, strip, ground);
    else if (!facing || facing.far > 2.4) passage(g, h, facing?.far ?? 14, sites);
  }
}

// ------------------------------------------------------------------------------------------------ to the street

/** The gaps the doors of a wall need, m along it. */
const gapsOf = (g: Foot, half: number): [number, number][] =>
  g.s.doors.filter((d) => d.wall === g.w && d.kind !== 'shop').map((d) => [d.x - half, d.x + half] as [number, number]).sort((a, b) => a[0] - b[0]);

function street(g: Foot, h: Habits, strip: number, ground: readonly Wall[]): void {
  const { s, w } = g, { rng, district } = s;
  if (strip < 1.2) return;
  const shops = s.doors.some((d) => d.wall === w && d.kind === 'shop');
  if (district === 'residential') {
    if (shops) {
      slabs(g, 0, w.length, () => 0, (x) => Math.min(s.strip(w, x), strip + 4) + 0.5, 2.1);
      for (const end of ['left', 'right'] as const) apron(g, end, ground);
    } else frontGarden(g, h, Math.min(strip, 5.5), ground);
    return;
  }
  if (district === 'harbour') return quayside(g);
  if (district === 'oldtown') return doorsteps(g, h, strip);
  if (shops) {
    // A row of clipped trees at the outer edge, where a tower stands back far enough for people to pass behind them.
    if (strip > 4.2) for (let x = 2.5; x < w.length - 2; x += 5.5) topiary(stand(g, x, strip - 0.9).small(), 0, 0, rng.next());
    return;
  }
  // Offices: long planters under the windows, clear of the doors.
  const stone = district === 'downtown' ? 0xd9ccb4 : tone(h.brick, 0.95);
  const long = district === 'downtown' ? 3.2 : 2.2, gaps = gapsOf(g, 2.9);
  const z = strip > 4 ? strip - 1.1 : 0.95, r = rng.next();
  for (let x = 1.2; x + long < w.length - 0.8; x += long + rng.range(1.4, 3.2)) {
    if (gaps.some(([a, b]) => x < b && x + long > a)) continue;
    if (district === 'midtown' && rng.chance(0.45)) continue;
    const d = stand(g, x + long / 2, z);
    if (district === 'downtown') {
      d.paint(stone);
      d.box(-long / 2, long / 2, -0.2, 0.5, -0.42, 0.42, FACE.bottom | FACE.top);
      d.paint(tone(stone, 1.12));
      d.box(-long / 2 - 0.05, long / 2 + 0.05, 0.5, 0.58, -0.47, 0.47, FACE.bottom);
      boxHedge(d, -long / 2 + 0.12, long / 2 - 0.12, 0.55, 0.92, 0.32, h.leaf, 0, 0);
      d.small();
      for (const k of [-1, 0, 1]) d.leaves(LEAVES[(Math.floor(r * 5) + k + 5) % LEAVES.length], 0.12, r < 0.5 ? 0.55 : 0, h.petal).ball(k * long * 0.32, 0.92, 0, 0.3, 0.28, 0.3, 6, 2, true);
    } else planter(d, -long / 2, long / 2, -0.36, 0.36, 0.46, stone, rng.next());
  }
}

/** Two metres of garden between a house and the pavement: a path, flowers under the windows, and something to lean on. */
function frontGarden(g: Foot, h: Habits, strip: number, ground: readonly Wall[]): void {
  const { s, w } = g, { rng } = s, L = w.length;
  // A pace inside the pavement, bend as it may; round the corner it runs on straight.
  const line = new Map<number, number>();
  const z = (x: number): number => {
    const at = Math.max(0, Math.min(L, Math.round(x * 2) / 2));
    let v = line.get(at);
    if (v === undefined) line.set(at, (v = Math.min(s.strip(w, at), strip + 2.5, 5.5) - 0.42));
    return v;
  };
  for (const d of s.doors) if (d.wall === w && d.kind !== 'shop') path(g, d.x, d.kind === 'front' ? 1.25 : 0.1, z(d.x) + 0.87, d.kind === 'front' ? 0.75 : 0.45);
  const gaps = gapsOf(g, 0.95);
  if (strip > 1.9 && h.edging !== 'open') {
    // As far as the neighbour's, or round the corner to this house's own;
    // but not across anybody's shop windows.
    let x0 = -reach(g, 'left', z(0), ground), x1 = L + reach(g, 'right', z(L), ground);
    for (let x = 0; x > x0; x -= 0.5) if (s.trading(w, x, z(0))) x0 = Math.min(0, x + 0.4);
    for (let x = L; x < x1; x += 0.5) if (s.trading(w, x, z(L))) x1 = Math.max(L, x - 0.4);
    let from = x0;
    for (const [a, b] of [...gaps, [x1, x1] as [number, number]]) {
      edging(g, h, from, Math.min(a, x1), z, from > x0, b < x1);
      from = b;
    }
  }
  // Beds under the windows.
  let from = 0.5;
  for (const [a, b] of [...gapsOf(g, 1.7), [L - 0.5, L] as [number, number]]) {
    if (a - from > 1.4 && rng.chance(0.8)) bed(g, from, a, h, rng.next());
    from = Math.max(from, b);
  }
}

/** The wall that comes after this one at one of its ends, where the outline stands out there. */
function beyond(g: Foot, end: 'left' | 'right', ground: readonly Wall[]): Wall | null {
  const { s, w } = g, n = s.b.footprint.length;
  const next = ground.find((q) => q.edge === (end === 'left' === w.reversed ? w.edge + 1 : w.edge + n - 1) % n);
  return next && (end === 'left' ? -1 : 1) * (w.right[0] * next.out[0] + w.right[1] * next.out[1]) > 0.05 ? next : null;
}

/** The forecourt's corner: paving in the wedge between two walls, as far as the pavement round it. */
function apron(g: Foot, end: 'left' | 'right', ground: readonly Wall[]): void {
  const { s, w } = g, next = beyond(g, end, ground);
  if (!next) return;
  // The other wall does its half, unless it has a garden there.
  const both = s.doors.some((d) => d.wall === next && d.kind === 'shop'), x0 = end === 'left' ? 0 : w.length;
  const cx = w.at[0] + w.right[0] * x0, cz = w.at[2] + w.right[1] * x0;
  const mid: [number, number] = [w.out[0] + next.out[0], w.out[1] + next.out[1]], l = Math.hypot(mid[0], mid[1]);
  const to = both ? ([mid[0] / l, mid[1] / l] as const) : next.out;
  const n = Math.max(1, Math.round(Math.acos(Math.max(-1, Math.min(1, w.out[0] * to[0] + w.out[1] * to[1]))) / 0.45));
  const rim: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = w.out[0] + ((to[0] - w.out[0]) * i) / n, b = w.out[1] + ((to[1] - w.out[1]) * i) / n, k = Math.hypot(a, b);
    const far = s.toPavement(cx, cz, [a / k, b / k]);
    if (far > 9) return;
    rim.push([(a * w.right[0] + b * w.right[1]) / k, (a * w.out[0] + b * w.out[1]) / k, far + 0.5]);
  }
  const d = along(g);
  d.picture(PATTERN.stone, SLAB);
  const at = ([a, b, far]: readonly [number, number, number], t: number): V3 => [x0 + a * far * t, g.y(x0 + a * far * t, b * far * t) + 0.03, b * far * t];
  for (let i = 0; i < n; i++) {
    const [p, q] = end === 'left' ? [rim[i + 1], rim[i]] : [rim[i], rim[i + 1]];
    for (const [t0, t1] of [[0.01, 0.5], [0.5, 1]] as const) d.quad(at(p, t1), at(q, t1), at(q, t0), at(p, t0));
  }
}

/** How far a front hedge goes on past the wall's end: to meet the one round the corner, or half way to the neighbour. */
function reach(g: Foot, end: 'left' | 'right', z: number, ground: readonly Wall[]): number {
  const { s, w } = g, next = beyond(g, end, ground);
  // Before shops there is nothing to meet.
  if (!next || s.doors.some((d) => d.wall === next && d.kind === 'shop')) return 0;
  // Along this wall and away from it, at that end.
  const k = end === 'left' ? -1 : 1, across = k * (w.right[0] * next.out[0] + w.right[1] * next.out[1]);
  if (across < 0.3) return 0;
  const beside = s.across(next, end === 'left' ? next.length - 0.5 : 0.5), open = s.strip(next);
  const z2 = beside && beside.far < Math.min(open, 11) ? beside.far / 2 : Math.min(open, 5.5) - 0.42;
  return Math.max(0, (z2 - z * (w.out[0] * next.out[0] + w.out[1] * next.out[1])) / across);
}

/** A length of whatever the house has round it; posts where a gate would be. */
function edging(g: Foot, h: Habits, x0: number, x1: number, z: Line, postA: boolean, postB: boolean): void {
  if (x1 - x0 < 0.7) return;
  if (h.edging === 'hedge') hedge(g, x0, x1, z, 0.74, 0.52, h);
  else if (h.edging === 'pickets') pickets(g, x0, x1, z, h.paint);
  else lowWall(g, x0, x1, z, h.brick);
  for (const [x, on] of [[x0, postA], [x1, postB]] as const) {
    if (!on) continue;
    const d = stand(g, x, z(x));
    if (h.edging === 'hedge') d.leaves(h.leaf, 0.1).ball(0, 0.72, 0, 0.42, 0.42, 0.42, 7, 3);
    else {
      d.paint(h.edging === 'wall' ? h.brick : h.paint);
      d.box(-0.17, 0.17, -0.15, 0.84, -0.17, 0.17, FACE.bottom | FACE.top);
      d.paint(h.edging === 'wall' ? 0xe9dfcd : h.paint);
      d.box(-0.22, 0.22, 0.84, 0.92, -0.22, 0.22, FACE.bottom);
      d.ball(0, 1.02, 0, 0.13, 0.13, 0.13, 6, 3);
    }
  }
}

/** A hedge clipped square, its shoulders rounded off, following the ground. */
function hedge(g: Foot, x0: number, x1: number, z: Line, high: number, thick: number, h: Habits): void {
  const d = along(g), n = Math.max(1, Math.round((x1 - x0) / 2.8));
  d.leaves(h.leaf, 0.08, h.bloom, h.petal);
  for (let i = 0; i < n; i++) {
    const p = x0 + ((x1 - x0) * i) / n, q = x0 + ((x1 - x0) * (i + 1)) / n;
    section(d, p, q, g.y(p, z(p)), g.y(q, z(q)), z(p), z(q), high, thick / 2, i === 0, i === n - 1);
  }
}

/** The same, level, on whatever the frame stands on (a planter). */
function boxHedge(d: Dresser, x0: number, x1: number, y0: number, y1: number, half: number, leaf: number, bloom: number, petal: number): void {
  d.leaves(leaf, 0.08, bloom, petal);
  section(d, x0, x1, y0, y0, 0, 0, y1 - y0, half, true, true);
}

function section(d: Dresser, p: number, q: number, yp: number, yq: number, zp: number, zq: number, high: number, a: number, first: boolean, last: boolean): void {
  const b = Math.min(0.13, a * 0.5);
  const S = [[a, -0.25], [a, high - b], [a - b, high], [b - a, high], [-a, high - b], [-a, -0.25]] as const;
  for (let k = 0; k < 5; k++) {
    const [z0, y0] = S[k], [z1, y1] = S[k + 1];
    d.quad([p, yp + y0, zp + z0], [q, yq + y0, zq + z0], [q, yq + y1, zq + z1], [p, yp + y1, zp + z1], k === 0 ? 0.6 : 1, k === 4 ? 0.6 : 1);
  }
  if (first) d.quad([p, yp - 0.25, zp - a], [p, yp - 0.25, zp + a], [p, yp + high - b, zp + a], [p, yp + high - b, zp - a], 0.6, 1);
  if (last) d.quad([q, yq - 0.25, zq + a], [q, yq - 0.25, zq - a], [q, yq + high - b, zq - a], [q, yq + high - b, zq + a], 0.6, 1);
}

/** Pointed slats on two rails. */
function pickets(g: Foot, x0: number, x1: number, line: Line, colour: number): void {
  const d = along(g), L = x1 - x0;
  d.paint(tone(colour, 0.88));
  const m = Math.max(1, Math.round(L / 2.6));
  for (let i = 0; i < m; i++) {
    const p = x0 + (L * i) / m, q = x0 + (L * (i + 1)) / m, a = line(p) - 0.015, b = line(q) - 0.015, yp = g.y(p, a), yq = g.y(q, b);
    for (const r of [0.2, 0.52]) d.sheet([p, yp + r, a], [q, yq + r, b], [q, yq + r + 0.08, b], [p, yp + r + 0.08, a]);
  }
  d.paint(colour);
  const n = Math.max(2, Math.round(L / 0.29)), w = 0.082;
  for (let i = 0; i < n; i++) {
    const x = x0 + (L * (i + 0.5)) / n, z = line(x), y = g.y(x, z), foot = y + 0.05, neck = y + 0.66, top = y + 0.79;
    for (const s of [1, -1]) {
      const zz = z + (s > 0 ? 0.03 : 0), a = d.vertex(x - w * s, foot, zz, 0, 0, s, 0, 0, 0.8);
      d.vertex(x + w * s, foot, zz, 0, 0, s, 0, 0, 0.8);
      d.vertex(x + w * s, neck, zz, 0, 0, s, 0, 0);
      d.vertex(x, top, zz, 0, 0, s, 0, 0);
      d.vertex(x - w * s, neck, zz, 0, 0, s, 0, 0);
      d.triangle(a, a + 1, a + 2);
      d.triangle(a, a + 2, a + 4);
      d.triangle(a + 4, a + 2, a + 3);
    }
  }
}

/** Knee-high brickwork with a coping to sit on. */
function lowWall(g: Foot, x0: number, x1: number, line: Line, brick: number): void {
  const d = along(g), L = x1 - x0, n = Math.max(1, Math.round(L / 1.2)), h = 0.48, t = 0.13;
  const r = PATTERN.brick, part = [r[0], r[1] + (r[3] - r[1]) * 0.6, r[2], r[3]] as const;
  for (let i = 0; i < n; i++) {
    const p = x0 + (L * i) / n, q = x0 + (L * (i + 1)) / n, a = line(p), b = line(q), yp = g.y(p, a), yq = g.y(q, b);
    /** From y0 to y1 up the wall's face, or its back, k metres out from its middle. */
    const face = (k: number, y0: number, y1: number, foot: number): void =>
      k > 0
        ? d.quad([p, yp + y0, a + k], [q, yq + y0, b + k], [q, yq + y1, b + k], [p, yp + y1, a + k], foot, 1)
        : d.quad([q, yq + y0, b + k], [p, yp + y0, a + k], [p, yp + y1, a + k], [q, yq + y1, b + k], foot, 1);
    d.picture(part, brick);
    for (const k of [t, -t]) face(k, -0.05, h, 0.8);
    d.paint(0xe9dfcd);
    for (const k of [0.19, -0.19]) face(k, h - 0.01, h + 0.08, 1);
    d.quad([p, yp + h + 0.08, a + 0.19], [q, yq + h + 0.08, b + 0.19], [q, yq + h + 0.08, b - 0.19], [p, yp + h + 0.08, a - 0.19]);
  }
}

/** Paving laid out from a wall: slabs of about `size` m, from x0 to x1, and out from z0 to z1. */
function slabs(g: Foot, x0: number, x1: number, z0: Line, z1: Line, size: number): void {
  const m = (x0 + x1) / 2, d = along(g), nx = Math.max(1, Math.round((x1 - x0) / size)), nz = Math.max(1, Math.round((z1(m) - z0(m)) / size));
  d.picture(PATTERN.stone, SLAB);
  const y = (x: number, z: number) => g.y(x, z) + 0.03;
  for (let i = 0; i < nx; i++) {
    const p = x0 + ((x1 - x0) * i) / nx, q = x0 + ((x1 - x0) * (i + 1)) / nx, p0 = z0(p), q0 = z0(q), pz = z1(p) - p0, qz = z1(q) - q0;
    for (let j = 0; j < nz; j++) {
      const a = p0 + (pz * j) / nz, b = p0 + (pz * (j + 1)) / nz, c = q0 + (qz * j) / nz, e = q0 + (qz * (j + 1)) / nz;
      d.quad([p, y(p, b), b], [q, y(q, e), e], [q, y(q, c), c], [p, y(p, a), a]);
    }
  }
}

const path = (g: Foot, x: number, z0: number, z1: number, half: number): void => slabs(g, x - half, x + half, () => z0, () => z1, half * 2);

/** A bed along the foot of the wall: earth, and what has come up in it. */
function bed(g: Foot, x0: number, x1: number, h: Habits, r: number): void {
  const d = along(g), deep = 0.62, n = Math.max(1, Math.round((x1 - x0) / 4));
  d.paint(SOIL);
  for (let i = 0; i < n; i++) {
    const p = x0 + ((x1 - x0) * i) / n, q = x0 + ((x1 - x0) * (i + 1)) / n;
    d.quad([p, g.y(p, deep) + 0.035, deep], [q, g.y(q, deep) + 0.035, deep], [q, g.y(q, 0) + 0.05, 0], [p, g.y(p, 0) + 0.05, 0]);
  }
  const m = Math.max(2, Math.round((x1 - x0) / 0.85));
  for (let i = 0; i < m; i++) {
    const k = (i * 0.618 + r) % 1, x = x0 + ((x1 - x0) * (i + 0.5)) / m;
    d.leaves(LEAVES[Math.floor(k * 5)], 0.2, k < 0.72 ? 0.6 : 0, (h.petal + (i % 3 === 1 ? 3 : 0)) % PETALS.length);
    d.ball(x, g.y(x, 0.3), 0.3, 0.4, 0.24 + 0.3 * k, 0.29, 6, 2, true);
  }
}

// ------------------------------------------------------------------------------------------------ old town, harbour

/** Tubs and barrels before the houses, one by each shop's side. */
function doorsteps(g: Foot, h: Habits, strip: number): void {
  const { s, w } = g, { rng } = s;
  const doors = s.doors.filter((d) => d.wall === w);
  for (let x = 0.55; x < w.length - 0.4; x += rng.range(1.7, 4.2)) {
    if (doors.some((d) => Math.abs(d.x - x) < d.half + 0.5) || !rng.chance(0.62)) continue;
    const d = stand(g, x, Math.min(0.42, strip / 2)).small(), r = rng.next();
    if (r < 0.3) barrel(d, 0, 0, h.petal, rng.next());
    else if (r < 0.75) {
      pot(d, 0, 0, 0, rng.next());
      if (rng.chance(0.6)) pot(d, 0.52, 0.06, 0, rng.next());
    } else topiary(d, 0, 0, rng.next());
  }
}

/** Half a barrel with something growing in it. */
function barrel(d: Dresser, x: number, z: number, petal: number, r: number): void {
  d.picture(PATTERN.deck, 0xf0dcc4);
  d.drum(x, z, 0, 0.24, 0.27, 0.33, 9, false);
  d.drum(x, z, 0.24, 0.5, 0.33, 0.29, 9, false);
  d.paint(DARK);
  for (const y of [0.1, 0.36]) d.drum(x, z, y, y + 0.05, 0.325, 0.335, 9, false);
  d.leaves(LEAVES[Math.floor(r * 5)], 0.22, 0.55, (petal + 2) % PETALS.length);
  d.ball(x, 0.5, z, 0.36, 0.3, 0.36, 7, 2, true);
}

/** Along a warehouse: pallets, rope, buoys that have been to sea and are resting. */
function quayside(g: Foot): void {
  const { s, w } = g, { rng } = s;
  const doors = s.doors.filter((d) => d.wall === w);
  for (let x = 1.2; x < w.length - 1; x += rng.range(2.4, 6)) {
    if (doors.some((d) => Math.abs(d.x - x) < d.half + 0.9)) continue;
    const r = rng.next(), d = stand(g, x, 0.75).small();
    if (r < 0.4) {
      // Pallets, not quite in line.
      for (let i = 0, n = rng.int(2, 5); i < n; i++) {
        d.shift(0, i * 0.14, 0, rng.range(-0.07, 0.07));
        d.picture(PATTERN.deck, tone(0xffffff, 0.92));
        d.quad([-0.6, 0.13, 0.5], [0.6, 0.13, 0.5], [0.6, 0.13, -0.5], [-0.6, 0.13, -0.5]);
        d.paint(tone(TIMBER, 0.8));
        d.box(-0.6, 0.6, 0.02, 0.13, -0.5, 0.5, FACE.top | FACE.bottom);
      }
    } else if (r < 0.66) {
      // A coil of rope.
      d.paint(0xcbb48c);
      for (let i = 0; i < 3; i++) d.drum(0, 0, i * 0.11, i * 0.11 + 0.1, 0.42 - i * 0.03, 0.42 - i * 0.03, 10, i === 2);
      d.paint(SOIL);
      d.disc(0, 0.335, 0, 0.17, 8);
    } else {
      // Buoys on the wall.
      const b = onWall(g.d, w, x, 1.7 + rng.next() * 0.5).small();
      for (let i = 0; i < 3; i++) {
        const c = rng.pick([0xe0644f, 0xf4ead6, 0x2f8a85, 0xd97fa0]);
        b.paint(DARK).rod([i * 0.55 - 0.55, 0.52, 0.12], [i * 0.55 - 0.55, 0.2, 0.2], 0.015, 3);
        b.paint(c).ball(i * 0.55 - 0.55, 0, 0.22, 0.19, 0.24, 0.19, 7, 3);
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ between the houses

function passage(g: Foot, h: Habits, far: number, sites: readonly (Site | undefined)[]): void {
  const { s, w } = g, { rng, district } = s;
  if (district === 'residential') backyard(g, h, far);
  else if (district === 'oldtown' || district === 'midtown') {
    for (let x = 1; x < w.length - 1; x += rng.range(3, 7)) {
      if (!rng.chance(0.4) || s.doors.some((d) => d.wall === w && Math.abs(d.x - x) < d.half + 0.6)) continue;
      const d = stand(g, x, 0.45).small();
      if (rng.chance(0.5)) pot(d, 0, 0, 0, rng.next());
      else if (rng.chance(0.5)) barrel(d, 0, 0, h.petal, rng.next());
      else if (far > 4) {
        // Two chairs, for a smoke or a game.
        chair(d, -0.6, 0.3, 0.4, CLOTHS[Math.floor(rng.next() * 4)]);
        chair(d, 0.6, 0.3, -0.5, CLOTHS[Math.floor(rng.next() * 4)]);
        table(d, 0, 0.5, 0.34, CREAM);
      }
    }
  }
  overhead(g, far, sites);
}

/** Behind and beside the houses, where nobody has tidied for visitors. */
function backyard(g: Foot, h: Habits, far: number): void {
  const { s, w } = g, { rng } = s, L = w.length;
  const other = s.across(w, L / 2);
  // The hedge between two houses is the business of the first of them.
  if (other && other.who > s.index && far > 4) {
    const cut = Math.max(0.4, L * rng.range(0, 0.12));
    if (h.edging === 'pickets') pickets(g, cut, L - cut, () => far / 2, h.paint);
    else hedge(g, cut, L - cut, () => far / 2, 0.78, 0.5, { ...h, bloom: 0 });
  }
  const room = far / 2 - 0.4;
  for (const d of s.doors) if (d.wall === w) path(g, d.x, 0.1, Math.min(room, 2.4), 0.45);
  if (room < 1.4) return;
  for (let x = 2; x < L - 1.6; x += rng.range(3.4, 5.6)) {
    if (s.doors.some((d) => d.wall === w && Math.abs(d.x - x) < d.half + 1.4)) continue;
    const r = rng.next(), d = stand(g, x, Math.min(1.35, room * 0.55));
    if (r < 0.2) {
      // Washing, along the wall.
      d.paint(CREAM);
      for (const k of [-1.6, 1.6]) d.rod([k, 0, 0], [k, 1.95, 0], 0.04, 4);
      line(d, [-1.6, 1.92, 0], [1.6, 1.92, 0], rng, 0.9);
    } else if (r < 0.42) {
      // Vegetables.
      for (const k of room > 2.4 ? [-0.55, 0.55] : [0]) {
        d.small(false).paint(TIMBER);
        d.box(-1.3, 1.3, -0.1, 0.24, k - 0.38, k + 0.38, FACE.bottom | FACE.top);
        d.paint(SOIL);
        d.quad([-1.3, 0.21, k + 0.38], [1.3, 0.21, k + 0.38], [1.3, 0.21, k - 0.38], [-1.3, 0.21, k - 0.38]);
        const leaf = rng.pick(LEAVES), n = 5, petal = rng.int(0, 1);
        for (let i = 0; i < n; i++) d.small().leaves(leaf, 0.12, rng.chance(0.3) ? 0.3 : 0.04, petal).ball(-1.05 + i * 0.52, 0.2, k, 0.25, 0.16 + 0.14 * rng.next(), 0.27, 5, 2, true);
      }
    } else if (r < 0.58) {
      // Lunch.
      const c = rng.pick(CLOTHS);
      parasol(d, 0, 0, 1.15, c, CREAM);
      d.small();
      table(d, 0, 0, 0.5, CREAM);
      for (const t of [0.3, 2.5, 4.4]) chair(d, Math.cos(t) * 0.95, Math.sin(t) * 0.95, t + Math.PI / 2, c);
    } else if (r < 0.7) {
      d.small();
      deckchair(d, -0.5, 0, rng.range(-0.4, 0.4), rng.pick(CLOTHS), CREAM);
      if (rng.chance(0.6)) deckchair(d, 0.55, 0.1, rng.range(-0.4, 0.4), rng.pick(CLOTHS), CREAM);
    } else if (r < 0.8) {
      // A pool for one, and the duck has it.
      const c = rng.pick(CLOTHS);
      d.paint(c).drum(0, 0, -0.05, 0.3, 0.95, 0.98, 11, false);
      d.paint(0x63c3d6, 0.5, KIND.water).disc(0, 0.22, 0, 0.97, 11);
      duck(d.small(), rng.range(-0.4, 0.4), 0.28, rng.range(-0.4, 0.4));
    } else kennel(d.small(), rng.next());
  }
}

/** A dog's own house, with its bowl. */
function kennel(d: Dresser, r: number): void {
  const c = [0xc8564a, 0x3e78b8, 0x58975a, 0xe9dfcd][Math.floor(r * 4)], w = 0.48, h = 0.62, z = 0.6;
  d.picture(PATTERN.planks, c);
  d.box(-w, w, -0.05, h, -z, z, FACE.bottom | FACE.top);
  d.quad([-w, h, z], [w, h, z], [0, h + 0.4, z], [0, h + 0.4, z]);
  d.quad([w, h, -z], [-w, h, -z], [0, h + 0.4, -z], [0, h + 0.4, -z]);
  d.paint(tone(c, 0.6));
  d.quad([w + 0.1, h - 0.08, z + 0.08], [w + 0.1, h - 0.08, -z - 0.08], [0, h + 0.44, -z - 0.08], [0, h + 0.44, z + 0.08]);
  d.quad([-w - 0.1, h - 0.08, -z - 0.08], [-w - 0.1, h - 0.08, z + 0.08], [0, h + 0.44, z + 0.08], [0, h + 0.44, -z - 0.08]);
  d.paint(0x2a2320);
  d.panel(-0.2, 0.2, 0.02, 0.36, z + 0.01);
  d.quad([-0.2, 0.36, z + 0.01], [0.2, 0.36, z + 0.01], [0.1, 0.5, z + 0.01], [-0.1, 0.5, z + 0.01]);
  d.paint(0xe0644f).drum(0.75, z + 0.35, 0, 0.09, 0.17, 0.13, 8);
}

/** Washing and lights from wall to wall, over everybody's heads. */
function overhead(g: Foot, far: number, sites: readonly (Site | undefined)[]): void {
  const { s, w } = g, { rng, district } = s;
  if (far < 2.6 || w.length < 5) return;
  const chance = { oldtown: 0.8, midtown: 0.34, residential: 0.1, downtown: 0.4, harbour: 0, park: 0 }[district];
  const storeys = storeysOf(s.b, w), n = Math.max(1, w.bays);
  for (let x = w.bays ? bayAt(w, 0) + w.bay / 2 : 2.5; x < w.length - 1.5; x += Math.max(2.6, w.bays ? w.bay * rng.int(1, 2) : rng.range(3, 5))) {
    if (!rng.chance(chance)) continue;
    const other = s.across(w, x);
    // One end's business, not both's.
    if (!other || other.who < s.index || other.far > 10.5) continue;
    const mate = sites[other.who];
    if (!mate) continue;
    const top = Math.min(roofY(s.b), roofY(mate.b)) - 1.2;
    const lamps = district === 'downtown' || rng.chance(district === 'midtown' ? 0.6 : 0.32);
    const rise = lamps ? (district === 'downtown' ? 5.2 : 4) : storeys[Math.min(storeys.length - 1, rng.int(1, Math.min(3, n)))].y + 0.35;
    if (rise > top || rise < 3.2 || !s.open(w, x - 1.5, x + 1.5, rise - 1.5, rise + 1)) continue;
    const d = onWall(g.d, w, x, 0).fold('none');
    if (lamps) lights(d, [0, rise, 0.03], [rng.range(-1.2, 1.2), rise + rng.range(-0.3, 0.3), other.far], 0.09 * other.far, rng.int(0, 9));
    else line(d, [0, rise, 0.03], [rng.range(-0.4, 0.4), rise + rng.range(-0.2, 0.2), other.far], rng, 0.85);
  }
}
