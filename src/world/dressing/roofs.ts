/**
 * Rooftops as places (VISION §7): what stands on each roof, decided for the whole city at once so that there are a
 * couple of dozen billboards, eight names in letters and one of each giant, spread out; then roof by roof, by district
 * and by how much room there is.
 *
 * The plan is made with the buildings, because whatever is solid goes into the city's colliders (massing.ts) before
 * anybody can play; the looks follow later (assemble.ts) from the same plan. Both run the same code (things.ts), once
 * with the drawing switched off.
 *
 * What the swing uses stays clear: nothing solid stands within `EDGE` of a roof's edge or corner, things keep a car's
 * width apart, and together the solid ones cover no more than a quarter of a roof.
 */
import type { DistrictId } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { fpAt, isPitched, roofParts, roofY, styleAt, type StoreyBuilding, type XZ } from '../../vendor/storey/storey.js';
import type { LotPlan } from '../buildings/lot';
import { area2, areaCentroid } from '../buildings/polygon';
import { scaleAt } from '../chart';
import { SAME } from '../layout/polygon';
import { shuffled } from '../signs/deck';
import { ADVERTS, ROOF_LETTERS } from '../signs/jokes';
import { lettersWidth } from '../signs/letters';
import { billboard, roofLetters } from '../signs/stand';
import { Dresser, blend, tone, type V3 } from './builder';
import * as things from './things';
import type { Kit } from './things';
import { wallsOf } from './walls';

type Builder = (k: Kit) => void;

/** Every kind of thing: how it is built, and the room it wants, m (along the street front, and across). */
const KINDS = {
  billboard: { build: billboard, w: 13, d: 2.4 },
  letters: { build: roofLetters, w: 0, d: 1.6 },
  giant: { build: things.giant, w: 8.4, d: 6.6 },
  helipad: { build: things.helipad, w: 13, d: 13 },
  court: { build: things.court, w: 14, d: 8.5 },
  hut: { build: things.hut, w: 3.6, d: 4.4 },
  tank: { build: things.tank, w: 3.4, d: 3.4 },
  plant: { build: things.plant, w: 6, d: 3.4 },
  coolers: { build: things.coolers, w: 5.4, d: 2.6 },
  mast: { build: things.mast, w: 1.2, d: 1.2 },
  dish: { build: things.dish, w: 2.4, d: 2 },
  solar: { build: things.solar, w: 6.4, d: 4.2 },
  skylight: { build: things.skylight, w: 3.4, d: 2 },
  vents: { build: things.vents, w: 2.6, d: 1.2 },
  garden: { build: things.garden, w: 7.4, d: 5.6 },
  pool: { build: things.pool, w: 6.6, d: 3.6 },
  chess: { build: things.chess, w: 3.4, d: 3.2 },
  pigeons: { build: things.pigeons, w: 3.4, d: 3.4 },
  tent: { build: things.tent, w: 4, d: 6 },
  allotment: { build: things.allotment, w: 7.6, d: 5 },
  washing: { build: things.washing, w: 5.4, d: 1.8 },
  band: { build: things.band, w: 3.6, d: 3 },
} satisfies Record<string, { build: Builder; w: number; d: number }>;
export type RoofKind = keyof typeof KINDS;

/** How far solid things keep from a roof's edge, m; on a small roof, and for what is not solid. */
export const EDGE = 3;
const EDGE_SMALL = 2.3;
const EDGE_SOFT = 1.2;
/** Free floor between two things, m. */
const APART = 1.9;
/** What cannot be run into. */
const SOFT = new Set<RoofKind>(['helipad', 'court', 'skylight', 'vents', 'pool', 'washing']);
/** The most of a roof solid things may cover. */
const COVER = 0.25;

export interface RoofSpot {
  kind: RoofKind;
  /** The middle of its rectangle, in the roof's frame (right along the street front, out towards the street), m. */
  x: number;
  z: number;
  /** Quarter turns. */
  turn: 0 | 1 | 2 | 3;
  w: number;
  d: number;
  which: number;
  seed: number;
}

export interface RoofPlan {
  /** The roof's middle in the building's own metres, and its frame. */
  at: V3;
  right: [number, number];
  out: [number, number];
  /** Its outline in that frame, [x, z]. */
  outline: [number, number][];
  spots: RoofSpot[];
  chimneys: { x: number; z: number; y: number; half: number; pots: number }[];
}

/** A closed shape to run into, in the building's own metres. */
export interface RoofSolid {
  pos: number[];
  idx: number[];
}

interface Roof extends RoofPlan {
  plan: LotPlan;
  b: StoreyBuilding;
  rng: Rng;
  area: number;
  /** Room across the outline's narrower way, m. */
  narrow: number;
  height: number;
  district: DistrictId;
  /** Chart position of the middle. */
  cx: number;
  cz: number;
  /** A water tower on its legs, which the rest keeps clear of (in the roof's frame), m. */
  tower: { x: number; z: number; half: number } | null;
}

/** Every building's roof plan, in the plans' order; null where there is nothing to stand on or by. */
export function planRoofs(plans: readonly LotPlan[]): (RoofPlan | null)[] {
  const roofs = plans.map(roofOf);
  const all = roofs.filter((r): r is Roof => !!r && !r.chimneys.length && r.outline.length > 0);
  // What there is only so many of goes where there is not a landmark already.
  const flat = all.filter((r) => !r.tower);
  const rng = new Rng(mixSeed(plans[0]?.lot.seed ?? 1, 0x4007));
  const far = (list: readonly Roof[], r: Roof, d: number) => list.every((q) => Math.hypot(q.cx - r.cx, q.cz - r.cz) > d);
  /** Up to n roofs, in a random order, `apart` metres from each other, on which a w × d rectangle fits. */
  const choose = (n: number, apart: number, ok: (r: Roof) => boolean, put: (r: Roof, i: number) => boolean): Roof[] => {
    const got: Roof[] = [];
    for (const i of shuffled(flat.length, rng)) {
      if (got.length >= n) break;
      const r = flat[i];
      if (ok(r) && far(got, r, apart) && put(r, got.length)) got.push(r);
    }
    return got;
  };
  // Names in letters, along the front edge, as large as it takes them.
  choose(ROOF_LETTERS.length, 80, (r) => r.height > 14 && r.height < 90, (r, i) => {
    for (const size of [3.6, 3.1, 2.7, 2.3, 2]) if (atFront(r, 'letters', lettersWidth(ROOF_LETTERS[i], size) + 0.8, KINDS.letters.d, i)) return true;
    return false;
  });
  // Billboards: towards the street, on roofs lower than their neighbours' windows.
  const adverts = shuffled(ADVERTS.length, rng);
  choose(26, 52, (r) => r.height > 9 && r.height < 75 && !r.spots.length && r.district !== 'residential', (r, i) => atFront(r, 'billboard', KINDS.billboard.w, KINDS.billboard.d, adverts[i % adverts.length]));
  choose(6, 60, (r) => r.height > 9 && r.height < 40 && !r.spots.length && r.district === 'residential', (r, i) => atFront(r, 'billboard', KINDS.billboard.w, KINDS.billboard.d, adverts[(i + 9) % adverts.length]));
  // One of each giant, wherever there is room for one, low enough to be seen from the street.
  choose(things.GIANTS.length, 110, (r) => r.height > 8 && r.height < 60 && !r.spots.length, (r, i) => put(r, 'giant', KINDS.giant.w, KINDS.giant.d, i));
  choose(4, 80, (r) => r.district === 'downtown' && r.height > 60, (r) => put(r, 'helipad', KINDS.helipad.w, KINDS.helipad.d));
  choose(5, 90, (r) => r.district !== 'downtown' && !r.spots.length, (r) => put(r, 'court', KINDS.court.w, KINDS.court.d) || put(r, 'court', KINDS.court.d, KINDS.court.w));
  for (const r of all) furnish(r);
  return roofs;
}

const centroid = (p: readonly XZ[]): [number, number] => areaCentroid(p.map((q) => [q.x, q.z] as [number, number]));

function roofOf(plan: LotPlan): Roof | null {
  const b = plan.building;
  if (!b) return null;
  const N = b.floors.length, top = fpAt(b, N);
  const wall = wallsOf(b).filter((w) => w.k1 === N).reduce((a, w) => (w.edge < a.edge ? w : a));
  const [ox, oz] = centroid(top);
  const { right, out } = wall;
  const rng = new Rng(mixSeed(plan.lot.seed, 0x4001));
  const s = 1 / scaleAt(plan.frame.cx, plan.frame.cz);
  const outline = top.map((p): [number, number] => [(p.x - ox) * right[0] + (p.z - oz) * right[1], (p.x - ox) * out[0] + (p.z - oz) * out[1]]);
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
  const height = roofY(b);
  const roof: Roof = {
    plan,
    b,
    rng,
    at: [ox, height, oz],
    right,
    out,
    outline,
    spots: [],
    chimneys: [],
    area: Math.abs(area2(top)) / 2,
    narrow: Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)),
    height,
    district: plan.lot.district,
    cx: plan.frame.cx + ox * s,
    cz: plan.frame.cz + oz * s,
    tower: null,
  };
  if (isPitched(b)) {
    roof.outline = [];
    if (plan.lot.district !== 'harbour') chimneysOn(roof);
    return roof.chimneys.length ? roof : null;
  }
  const mark = plan.landmark;
  if (mark?.kind === 'waterTower') {
    const x = mark.x - ox, z = mark.z - oz;
    roof.tower = { x: x * right[0] + z * right[1], z: x * out[0] + z * out[1], half: mark.radius + 0.2 };
  } else if (mark) return null;
  return roof;
}

/** One or two stacks through a pitched roof, near its ridge and clear of the ridge's ends (which are anchors). */
function chimneysOn(r: Roof): void {
  const R = roofParts(r.b);
  if (!R) return;
  let hi = -Infinity;
  for (const p of R.parts) if (p.kind === 'roof') for (const q of p.pts) hi = Math.max(hi, q[1]);
  const ridge: [number, number][] = [];
  for (const p of R.parts) if (p.kind === 'roof') for (const q of p.pts) if (q[1] > hi - 0.05 && !ridge.some((s) => Math.hypot(s[0] - q[0], s[1] - q[2]) < 0.5)) ridge.push([q[0], q[2]]);
  if (!ridge.length) return;
  // The two ridge points furthest apart: the ridge itself.
  let a = ridge[0], c = ridge[0];
  for (const p of ridge) for (const q of ridge) if (Math.hypot(p[0] - q[0], p[1] - q[1]) > Math.hypot(a[0] - c[0], a[1] - c[1]) + SAME) [a, c] = [p, q];
  const l = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const n = l > 12 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const t = l < 5 ? 0.5 : n === 1 ? r.rng.range(0.35, 0.65) : i ? r.rng.range(0.68, 0.76) : r.rng.range(0.24, 0.32);
    // A little down the slope, where stacks come through.
    const side = r.rng.chance(0.5) ? 1 : -1, off = l < 0.5 ? 1.5 : 1.1;
    const nx = l > 0.5 ? (-(c[1] - a[1]) / l) * side : side, nz = l > 0.5 ? ((c[0] - a[0]) / l) * side : 0;
    r.chimneys.push({ x: a[0] + (c[0] - a[0]) * t + nx * off, z: a[1] + (c[1] - a[1]) * t + nz * off, y: hi, half: r.rng.range(0.42, 0.6), pots: r.rng.int(1, 2) });
  }
}

/** What people have made of the rest of a flat roof. */
function furnish(r: Roof): void {
  const { rng, area, district, height } = r;
  const has = (k: RoofKind) => r.spots.some((s) => s.kind === k);
  const size = (k: RoofKind): [number, number] => {
    const { w, d } = KINDS[k];
    switch (k) {
      case 'coolers': return [Math.min(9, Math.max(1.9, Math.round(area / 180) * 1.75 + 1.9)), d];
      case 'plant': return [Math.min(10, 5 + area / 160), d];
      case 'dish': return [rng.chance(0.4) ? 4.4 : w, d];
      case 'solar': return [rng.pick([4.8, 6.3, 7.8]), rng.pick([4.0, 5.9])];
      case 'garden': return [w + rng.range(-0.6, 1.4), d + rng.range(-0.4, 0.8)];
      default: return [w, d];
    }
  };
  const add = (k: RoofKind, chance = 1): boolean => {
    if (!rng.chance(chance)) return false;
    const [w, d] = size(k);
    return put(r, k, w, d) || put(r, k, d, w, 0, true);
  };
  if (area > 90) add('hut', district === 'downtown' ? 0.6 : 0.8);
  const big = area > 420 ? 2 : 1;
  if (district === 'downtown') {
    for (let i = 0; i < big; i++) add('plant', 0.8);
    add('coolers', 0.7);
    if (height > 45) add('mast', 0.7);
    add('dish', 0.4);
    add('solar', 0.35);
  } else if (district === 'midtown') {
    add('tank', height > 18 ? 0.6 : 0.35);
    add('coolers', 0.7);
    add('mast', height > 40 ? 0.45 : 0.12);
    add('dish', 0.35);
    add('solar', 0.25);
  } else if (district === 'harbour') {
    add('coolers', 0.6);
    add('solar', 0.5);
    add('mast', 0.4);
  } else {
    if (!r.tower) add('tank', 0.14);
    add('solar', 0.25);
    add('dish', 0.4);
  }
  add('skylight', 0.5);
  // The good part: two or three on a big roof, one on a small one.
  const life: Record<string, [RoofKind, number][]> = {
    downtown: [['garden', 3], ['chess', 1], ['band', 1], ['pool', 1], ['tent', 1]],
    midtown: [['garden', 3], ['pool', 2], ['chess', 1.5], ['pigeons', 1.5], ['tent', 1], ['band', 1], ['allotment', 1.5], ['washing', 1]],
    harbour: [['pigeons', 2], ['garden', 1], ['band', 1], ['washing', 1]],
    oldtown: [['garden', 2], ['washing', 3], ['pigeons', 2], ['chess', 1.5], ['pool', 1], ['allotment', 1.5]],
    residential: [['garden', 3], ['pool', 2.5], ['washing', 2], ['allotment', 2], ['tent', 1], ['chess', 1], ['pigeons', 1], ['band', 0.7]],
  };
  const pick = [...(life[district] ?? life.midtown)];
  const wanted = (area > 700 ? 3 : area > 300 ? 2 : 1) + (rng.chance(0.3) ? 1 : 0);
  for (let i = 0, tries = 0; i < wanted && pick.length && tries < 6; tries++) {
    const total = pick.reduce((s, p) => s + p[1], 0);
    let x = rng.next() * total, j = 0;
    while (j < pick.length - 1 && (x -= pick[j][1]) > 0) j++;
    const [k] = pick.splice(j, 1)[0];
    if (!has(k) && add(k)) i++;
  }
  for (let i = 0, n = Math.min(2, Math.round(area / 260)); i < n; i++) add('vents');
}

// ------------------------------------------------------------------------------------------------ fitting

/** Try for a place for a w × d thing; `turned`: its own length runs across the roof. */
function put(r: Roof, kind: RoofKind, w: number, d: number, which = 0, turned = false): boolean {
  const { rng, outline } = r;
  if (!outline.length) return false;
  const solid = !SOFT.has(kind);
  if (solid && covered(r) + w * d * 0.55 > r.area * COVER) return false;
  const edge = !solid ? EDGE_SOFT : r.narrow < 15 ? EDGE_SMALL : EDGE;
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
  const x0 = Math.min(...xs) + edge + w / 2, x1 = Math.max(...xs) - edge - w / 2, z0 = Math.min(...zs) + edge + d / 2, z1 = Math.max(...zs) - edge - d / 2;
  if (x1 < x0 || z1 < z0) return false;
  let best: { x: number; z: number } | null = null, score = -Infinity;
  for (let i = 0; i < 14; i++) {
    const x = rng.range(x0, x1), z = rng.range(z0, z1);
    if (!clear(outline, x, z, w / 2, d / 2, edge) || !free(r, x, z, w, d)) continue;
    // Works go to the back, life to the front; big things to the middle.
    const back = kind === 'hut' || kind === 'plant' || kind === 'coolers' || kind === 'tank' ? -z : kind === 'giant' || kind === 'helipad' ? -Math.hypot(x, z) : z * 0.4;
    const s = back + rng.range(0, 2);
    if (s > score) [score, best] = [s, { x, z }];
  }
  if (!best) return false;
  const turn = (turned ? (rng.chance(0.5) ? 1 : 3) : kind === 'giant' || kind === 'hut' || kind === 'helipad' ? 0 : rng.chance(0.5) ? 0 : 2) as RoofSpot['turn'];
  r.spots.push({ kind, x: best.x, z: best.z, turn, w: turned ? d : w, d: turned ? w : d, which, seed: rng.int(1, 1 << 30) });
  return true;
}

/** The same along the street front, facing it. */
function atFront(r: Roof, kind: RoofKind, w: number, d: number, which: number): boolean {
  const { outline, rng } = r;
  if (!outline.length) return false;
  const front = Math.max(...outline.map((p) => p[1]));
  const z = front - EDGE - d / 2;
  for (const x of [0, 1.5, -1.5, 3, -3, 5, -5]) {
    if (!clear(outline, x, z, w / 2, d / 2, EDGE) || !free(r, x, z, w, d)) continue;
    r.spots.push({ kind, x, z, turn: 0, w, d, which, seed: rng.int(1, 1 << 30) });
    return true;
  }
  return false;
}

/** A spot's rectangle in the roof's frame: half its size along x and z. */
const halves = (s: RoofSpot): [number, number] => (s.turn % 2 ? [s.d / 2, s.w / 2] : [s.w / 2, s.d / 2]);

function covered(r: Roof): number {
  return r.spots.reduce((a, s) => a + (SOFT.has(s.kind) ? 0 : s.w * s.d * 0.55), 0);
}

function free(r: Roof, x: number, z: number, w: number, d: number): boolean {
  const t = r.tower;
  if (t && Math.abs(t.x - x) < t.half + w / 2 + 1 && Math.abs(t.z - z) < t.half + d / 2 + 1) return false;
  return r.spots.every((s) => {
    const [hw, hd] = halves(s);
    return Math.abs(s.x - x) > hw + w / 2 + APART || Math.abs(s.z - z) > hd + d / 2 + APART;
  });
}

/** Whether a rectangle lies in the outline, `edge` from all of it. */
export function clear(outline: readonly (readonly [number, number])[], x: number, z: number, hw: number, hd: number, edge: number): boolean {
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) if (!inside(outline, x + a * hw, z + b * hd)) return false;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length];
    // (What stands along the front is exactly `edge` from it: no rounding error may push it off the roof.)
    if (toRectangle(p, q, x, z, hw, hd) < edge - SAME) return false;
  }
  return true;
}

/** Distance from a segment to a rectangle it does not cross, m: it is least at an end of the one or a corner of the other. */
function toRectangle(p: readonly [number, number], q: readonly [number, number], x: number, z: number, hw: number, hd: number): number {
  let best = Infinity;
  for (const e of [p, q]) {
    const a = Math.max(0, Math.abs(e[0] - x) - hw), b = Math.max(0, Math.abs(e[1] - z) - hd);
    best = Math.min(best, a * a + b * b);
  }
  const dx = q[0] - p[0], dz = q[1] - p[1], l2 = dx * dx + dz * dz || 1;
  for (let i = 0; i < 4; i++) {
    const cx = x + (i & 1 ? hw : -hw), cz = z + (i & 2 ? hd : -hd);
    const t = Math.max(0, Math.min(1, ((cx - p[0]) * dx + (cz - p[1]) * dz) / l2));
    const a = p[0] + dx * t - cx, b = p[1] + dz * t - cz;
    best = Math.min(best, a * a + b * b);
  }
  return Math.sqrt(best);
}

function inside(poly: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
  }
  return r;
}

// ------------------------------------------------------------------------------------------------ building

/** Told of every panel that carries a picture of its own: the billboards. */
export type OnPanel = (panel: { which: number; x: number; y: number; z: number; w: number; h: number; from: number; to: number; frame: (p: V3) => V3; spot: RoofSpot }) => void;

/** Build a roof's things into two dressers standing in the building's own metres; what is solid goes to `solids`. */
export function buildRoof(plan: LotPlan, roof: RoofPlan, near: Dresser, far: Dresser, solids: RoofSolid[] | null, decide?: (s: RoofSpot) => { fame: number; photo: number }, onPanel?: OnPanel): void {
  const b = plan.building!;
  const st = styleAt(b, b.floors.length);
  const wall = tone(st.wall, 1), trim = tone(st.trim, 1), accent = tone(plan.look.accent, 1);
  near.onRoof = far.onRoof = true;
  for (const s of roof.spots) {
    const a = (s.turn * Math.PI) / 2, c = Math.round(Math.cos(a)), q = Math.round(Math.sin(a));
    const right: [number, number] = [roof.right[0] * c + roof.out[0] * q, roof.right[1] * c + roof.out[1] * q];
    const out: [number, number] = [roof.out[0] * c - roof.right[0] * q, roof.out[1] * c - roof.right[1] * q];
    const at: V3 = [
      roof.at[0] + roof.right[0] * s.x + roof.out[0] * s.z,
      roof.at[1],
      roof.at[2] + roof.right[1] * s.x + roof.out[1] * s.z,
    ];
    const frame = (p: V3): V3 => [at[0] + right[0] * p[0] + out[0] * p[2], at[1] + p[1], at[2] + right[1] * p[0] + out[1] * p[2]];
    near.frame(at, right, out).fold('floor');
    far.frame(at, right, out).fold('none');
    const kit: Kit = {
      near,
      far,
      rng: new Rng(s.seed),
      wall,
      trim,
      accent,
      which: s.which,
      wide: s.w,
      deep: s.d,
      solid(x0, x1, y0, y1, z0, z1) {
        if (!solids) return;
        const pos: number[] = [];
        for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]] as V3[]) pos.push(...frame([x, y, z]));
        solids.push({ pos, idx: [...BOX] });
      },
      solidMesh(pos, idx) {
        if (!solids) return;
        const out3: number[] = [];
        for (let i = 0; i < pos.length; i += 3) out3.push(...frame([pos[i], pos[i + 1], pos[i + 2]]));
        solids.push({ pos: out3, idx });
      },
      ...(decide?.(s) ?? { fame: 2, photo: 1 }),
      panel: (x, y, z, w, h, from, to) => onPanel?.({ which: s.which, x, y, z, w, h, from, to, frame, spot: s }),
    };
    KINDS[s.kind].build(kit);
  }
  near.onRoof = far.onRoof = false;
  if (roof.chimneys.length) {
    far.frame([0, 0, 0], [1, 0], [0, 1]).fold('none');
    const brick = blend(st.wall, '#8a4f42', 0.6);
    for (const c of roof.chimneys) {
      const y0 = c.y - 2.4, y1 = c.y + 1.1;
      things.chimney(far, c.x, c.z, y0, y1, c.half, brick, c.pots);
      const h = c.half, e = c.half * 0.8;
      solids?.push({
        pos: [c.x - h, y0, c.z - e, c.x + h, y0, c.z - e, c.x + h, y0, c.z + e, c.x - h, y0, c.z + e, c.x - h, y1, c.z - e, c.x + h, y1, c.z - e, c.x + h, y1, c.z + e, c.x - h, y1, c.z + e],
        idx: [...BOX],
      });
    }
  }
}

/** A box's twelve triangles over its corners as `solid` lists them, anticlockwise from outside (the frame is right-handed). */
const BOX = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0];

/** What of a roof is solid, without building anything. */
export function roofSolids(plan: LotPlan, roof: RoofPlan): RoofSolid[] {
  const out: RoofSolid[] = [];
  buildRoof(plan, roof, MUTE, MUTE, out);
  return out;
}
const MUTE = new Dresser([0, 0, 0]);
MUTE.mute = true;
