/**
 * What stands out of the walls: doors, awnings, balconies, fire escapes, pipes, window boxes, air conditioners,
 * cornices, flags (VISION §7: what makes a district's silhouette). All of it is near dressing: it folds into the wall
 * at a distance, and what is `small` at half of it. Sizes are a toy's, a little chunkier than life. The shop signs are
 * in ../signs/place.ts.
 */
import { escapesAt, styleAt } from '../../vendor/storey/storey.js';
import { SIGN_ATLAS, rectOf } from '../signs/atlas';
import { FACE, KIND, LEAVES, PETALS, blend, tone, type Dresser } from './builder';
import type { Site } from './site';
import { alongWall, bayAt, shopsOf, storeysOf, type ShopUnit, type Storey, type Wall } from './walls';

const P = SIGN_ATLAS.patterns;
export const PATTERN = Object.fromEntries(Object.entries(P).map(([k, c]) => [k, rectOf(c)])) as unknown as Record<keyof typeof P, ReturnType<typeof rectOf>>;

const IRON = 0x2b3338;
const BRASS = 0xc49a4c;

/** Put the dresser's frame on a wall, at x along it and `y` above the building's ground floor. */
export function onWall(d: Dresser, w: Wall, x: number, y: number): Dresser {
  return d.frame([w.at[0] + w.right[0] * x, w.at[1] + y, w.at[2] + w.right[1] * x], w.right, w.out).fold('wall');
}

/** A walk along a wall's frame does not need `onWall` again: only its own x and y. */
type Trim = { trim: string; wall: string; accent: string; frame: string };

export function dressWalls(s: Site): void {
  const st = styleAt(s.b, 0);
  const t: Trim = { trim: st.trim, wall: st.wall, accent: s.plan.look.accent, frame: s.plan.look.frame };
  const { rng, near: d, b } = s;
  const N = b.floors.length;
  // Habits of the whole house, so its walls agree.
  const flat = st.windows === 'curtain' || st.windows === 'ribbon';
  const homely = !flat && s.district !== 'downtown' && s.district !== 'harbour';
  const balconies = homely && N >= 3 && rng.chance(s.district === 'residential' ? 0.6 : s.district === 'oldtown' ? 0.45 : 0.25);
  const style = {
    every: rng.pick([2, 3, 3]),
    offset: rng.int(0, 2),
    rail: rng.int(0, 2),
    plants: rng.range(0.25, 0.8),
  };
  const boxes = homely && !balconies ? rng.range(0.15, 0.5) : homely ? 0.08 : 0;
  const coolers = s.district === 'midtown' && !flat ? rng.range(0.03, 0.12) : s.district === 'oldtown' || s.district === 'harbour' ? 0.03 : 0;
  const awnings = rng.chance(s.district === 'oldtown' ? 0.85 : s.district === 'downtown' ? 0.25 : 0.55);

  for (const w of s.walls) {
    if (w.length < 1.5) continue;
    const storeys = storeysOf(b, w);
    const free = s.reach(w, w.length / 2);
    if (w.k0 === 0) {
      groundFloor(s, w, storeys[0], t, free, awnings);
      pipes(s, w, t, free);
    }
    const columns = balconyColumns(w, style.every, style.offset);
    if (balconies && w.bays >= 2 && free > 3) {
      for (const f of storeys) {
        if (f.k === 0 || !f.window || f.k > 9) continue;
        for (const j of columns) if (s.open(w, bayAt(w, j) - 1.6, bayAt(w, j) + 1.6, f.y - 0.3, f.y + 1.3)) balcony(d, w, bayAt(w, j), f, t, style.rail, rng.chance(style.plants), rng.next());
      }
    }
    for (const f of storeys) {
      if (f.k === 0 || !f.window || f.k > 5 || free < 3) continue;
      for (let j = 0; j < w.bays; j++) {
        const r = rng.next();
        if ((balconies && free > 3 && columns.has(j)) || !s.open(w, bayAt(w, j) - 0.9, bayAt(w, j) + 0.9, f.y, f.y + f.h)) continue;
        if (r < boxes) windowBox(d, w, bayAt(w, j), f, t, rng.next());
        else if (r > 1 - coolers) cooler(d, w, bayAt(w, j), f);
      }
    }
    if (w.k1 === N && s.district !== 'harbour') cornice(s, w, t);
  }
  escapes(s, t);
}

/** Which bays have balconies: a stack at both ends of a long wall and one or two between, not a rash of them. */
function balconyColumns(w: Wall, every: number, offset: number): Set<number> {
  const n = w.bays, out = new Set<number>();
  if (n <= 5) for (let j = offset % every; j < n; j += every) out.add(j);
  else {
    const at = offset % 2;
    for (const j of [at, n - 1 - at]) out.add(j);
    if (n >= 9) for (const j of n % 2 ? [(n - 1) / 2] : [n / 2 - 1, n / 2]) out.add(j);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ street level

function groundFloor(s: Site, w: Wall, f: Storey, t: Trim, free: number, awnings: boolean): void {
  const { near: d, rng } = s;
  const shops = f.window?.kind === 'storefront' ? shopsOf(w, s.index) : [];
  if (shops.length) {
    for (const u of shops) s.doors.push({ wall: w, x: u.door, half: w.bay / 2, kind: 'shop' });
    if (free < 3.4) return;
    for (const u of shops) if (awnings && rng.chance(0.62)) awning(d, w, u, f, rng.next());
    return;
  }
  // The front door, and on long walls a side door: these floors have windows only.
  if (w.edge === 0) {
    const e = s.b.entrances[0];
    const x = w.length * (w.reversed ? 1 - (e?.t ?? 0.5) : e?.t ?? 0.5);
    const at = Math.max(2.2, Math.min(w.length - 2.2, x));
    s.doors.push({ wall: w, x: at, half: s.district === 'downtown' || s.district === 'midtown' ? 1.9 : 1.1, kind: 'front' });
    entrance(s, w, at, t);
  } else if (free > 4 && w.length > 9 && rng.chance(0.55)) {
    const at = w.length * rng.range(0.25, 0.75);
    s.doors.push({ wall: w, x: at, half: 0.72, kind: 'back' });
    backDoor(d, w, at, t, rng.next());
  }
}

const STRIPES = [
  [0xc2453f, 0xfaf0dc], [0x1f7a78, 0xfaf0dc], [0x2f4d86, 0xfaf0dc], [0x3f7f55, 0xf5e8cc], [0xd9698e, 0xfdf3e6], [0x7c2430, 0xe9c9a4], [0xf0e2c4, 0x8fb5a8],
] as const;

/** A striped awning over a shop, its valance cut in tongues. */
export function awning(d: Dresser, w: Wall, u: ShopUnit, f: Storey, r: number): void {
  const [a, b] = STRIPES[Math.floor(r * STRIPES.length)];
  const x0 = u.x0 + 0.12, width = u.x1 - u.x0 - 0.24;
  const top = f.h - 1.12, drop = 0.62, out = 1.35;
  onWall(d, w, x0, f.y + top);
  const n = Math.max(6, Math.round(width / 0.5)), k = width / n;
  for (let i = 0; i < n; i++) {
    const p = i * k, q = p + k, c = i % 2 ? b : a;
    // By night the shop's light comes through the cloth.
    d.paint(c, 0.06);
    d.quad([p, -drop, out], [q, -drop, out], [q, 0, 0.02], [p, 0, 0.02], 1, 0.9);
    d.paint(tone(c, 0.94), 0.1);
    d.quad([p, -drop - 0.2, out], [q, -drop - 0.2, out], [q, -drop, out], [p, -drop, out]);
  }
  // Its shade side, seen from the pavement: one cloth, the stripes showing through as their mean.
  d.paint(tone(blend(a, b, 0.5), 0.55), 0.6);
  d.quad([width, -drop, out], [0, -drop, out], [0, 0, 0.02], [width, 0, 0.02]);
  d.quad([width, -drop - 0.2, out - 0.01], [0, -drop - 0.2, out - 0.01], [0, -drop, out - 0.01], [width, -drop, out - 0.01]);
  d.paint(tone(a, 0.9), 0.08);
  for (const x of [0, width]) {
    const s = x ? 1 : -1;
    const p0: [number, number, number] = [x, -drop - 0.02, out], p1: [number, number, number] = [x, 0, 0.02], p2: [number, number, number] = [x, -drop - 0.02, 0.02];
    if (s > 0) d.quad(p0, p2, p1, p1);
    else d.quad(p2, p0, p1, p1);
  }
  d.small().paint(0xd8d2c4);
  d.rod([0, -drop - 0.02, out], [0, -drop - 0.02, 0], 0.025, 3);
  d.rod([width, -drop - 0.02, out], [width, -drop - 0.02, 0], 0.025, 3);
}

/** A front door as somebody planned it: a surround, steps, something overhead, a lamp and a number. */
export function entrance(s: Site, w: Wall, x: number, t: Trim): void {
  const { near: d, rng } = s;
  const grand = s.district === 'downtown' || s.district === 'midtown';
  const half = grand ? 1.5 : 0.78, h = grand ? 2.9 : 2.35, lip = 0.2;
  onWall(d, w, x, 0).small();
  const stone = tone(t.trim, 1);
  // The surround: two posts and a lintel, proud of the wall.
  d.paint(stone);
  d.box(-half - 0.34, -half, 0, h, 0, lip);
  d.box(half, half + 0.34, 0, h, 0, lip);
  d.box(-half - 0.46, half + 0.46, h, h + 0.42, 0, lip + 0.08);
  // The door in it.
  const leaf = grand ? tone(BRASS, 1) : tone(t.accent, 1);
  d.picture(grand ? PATTERN.doorGlass : PATTERN.door, leaf);
  if (grand) {
    d.panel(-half, 0, 0.12, h, 0.05);
    d.panel(0, half, 0.12, h, 0.05);
  } else {
    d.panel(-half, half, 0.12, h - 0.42, 0.05);
    d.paint(0x8a7a5c, 0.55);
    d.panel(-half, half, h - 0.42, h, 0.05);
  }
  // Steps.
  d.paint(tone(0xb9ac98, 1));
  d.box(-half - 0.5, half + 0.5, -0.5, 0.12, 0, 0.95);
  if (!grand) d.box(-half - 0.3, half + 0.3, -0.5, 0.02, 0.95, 1.3);
  if (grand) {
    // A canopy on rods, its edge lit from under.
    const cy = h + 0.62;
    d.paint(tone(t.accent, 0.92));
    d.box(-half - 0.9, half + 0.9, cy, cy + 0.2, 0, 1.75);
    d.paint(BRASS);
    d.box(-half - 0.93, half + 0.93, cy + 0.2, cy + 0.27, 0, 1.79);
    d.paint(0xffe2b0, 0.9);
    d.quad([-half - 0.6, cy - 0.01, 0.3], [half + 0.6, cy - 0.01, 0.3], [half + 0.6, cy - 0.01, 1.5], [-half - 0.6, cy - 0.01, 1.5]);
    d.paint(IRON);
    for (const k of [-half - 0.6, half + 0.6]) d.rod([k, cy + 0.2, 1.6], [k, cy + 1.5, 0], 0.035, 4);
    for (const k of [-half - 1.35, half + 1.35]) topiary(d, k, 0.75, rng.next());
  } else {
    const kind = rng.int(0, 2);
    if (kind === 0) {
      // A little gabled porch.
      d.paint(tone(t.accent, 0.95));
      const y = h + 0.42, a = half + 0.62, up = 0.55, z = 1.0;
      d.quad([-a, y, z], [0, y + up, z], [0, y + up, 0], [-a, y, 0]);
      d.quad([0, y + up, z], [a, y, z], [a, y, 0], [0, y + up, 0]);
      d.paint(stone);
      d.quad([-a, y, z], [a, y, z], [0, y + up, z], [0, y + up, z]);
      d.paint(tone(stone, 0.6));
      d.quad([a, y, z], [-a, y, z], [-a, y, 0], [a, y, 0]);
      d.paint(stone);
      for (const k of [-a + 0.12, a - 0.12]) d.box(k - 0.06, k + 0.06, 0.12, y, z - 0.18, z - 0.06, 0);
    } else if (kind === 1) {
      // A cloth hood.
      const [a, b] = STRIPES[rng.int(0, STRIPES.length - 1)];
      const y = h + 0.95, n = 6, wide = half + 0.45;
      for (let i = 0; i < n; i++) {
        const p = -wide + (i / n) * 2 * wide, q = p + (2 * wide) / n;
        d.paint(i % 2 ? a : b);
        d.quad([p, h + 0.3, 1.05], [q, h + 0.3, 1.05], [q, y, 0.02], [p, y, 0.02]);
        d.sheet([p, h + 0.12, 1.05], [q, h + 0.12, 1.05], [q, h + 0.3, 1.05], [p, h + 0.3, 1.05]);
      }
    } else {
      d.paint(stone);
      d.box(-half - 0.55, half + 0.55, h + 0.42, h + 0.58, 0, 0.85);
    }
    if (rng.chance(0.7)) for (const k of [-half - 0.75, half + 0.75]) pot(d, k, 0.55, 0, rng.next());
  }
  // Lamps either side, and the number.
  for (const k of [-half - 0.62, half + 0.62]) {
    d.paint(IRON);
    d.box(k - 0.07, k + 0.07, h - 0.5, h - 0.42, 0, 0.28, 0);
    d.paint(0xffdca0, 1, KIND.bulb);
    d.box(k - 0.1, k + 0.1, h - 0.82, h - 0.5, 0.1, 0.3, 0);
  }
  d.light(0, h - 0.6, 1, 0xffdca0, 0.34);
  d.picture(PATTERN.number);
  d.panel(-0.17, 0.17, h + 0.04, h + 0.38, lip + 0.09);
}

export function backDoor(d: Dresser, w: Wall, x: number, t: Trim, r: number): void {
  onWall(d, w, x, 0).small();
  d.paint(tone(t.trim, 0.9));
  d.box(-0.72, 0.72, -0.4, 2.45, 0, 0.1);
  d.picture(PATTERN.doorShed, tone(r < 0.5 ? t.accent : '#5e6a63', 1));
  d.panel(-0.55, 0.55, 0.05, 2.2, 0.11);
  d.paint(IRON);
  d.box(-0.18, 0.18, 2.6, 2.7, 0, 0.36, 0);
  d.paint(0xffdca0, 0.9, KIND.bulb);
  d.box(-0.1, 0.1, 2.5, 2.6, 0.12, 0.32, FACE.top | FACE.back);
  d.light(0, 2.4, 0.8, 0xffdca0, 0.2);
}

// ------------------------------------------------------------------------------------------------ plants

export function pot(d: Dresser, x: number, z: number, y: number, r: number): void {
  d.paint([0xb0604a, 0xd8c8ac, 0x3f6f74, 0x8a4f43][Math.floor(r * 4)]);
  d.drum(x, z, y, y + 0.42, 0.17, 0.25, 6, false);
  d.leaves(LEAVES[Math.floor(r * 23) % LEAVES.length], 0.3, r > 0.35 ? 0.5 : 0, Math.floor(r * 31) % PETALS.length);
  d.ball(x, y + 0.68, z, 0.32, 0.36, 0.32, 6, 2);
}

export function topiary(d: Dresser, x: number, z: number, r: number): void {
  d.paint(0xd9c9ad);
  d.box(x - 0.32, x + 0.32, 0, 0.6, z - 0.32, z + 0.32, 0);
  d.paint(0x5b4030);
  d.rod([x, 0.6, z], [x, 1.35, z], 0.05, 4);
  d.leaves(LEAVES[Math.floor(r * 5)], 0.15);
  if (r < 0.5) {
    d.ball(x, 1.0, z, 0.36, 0.32, 0.36, 7, 3);
    d.ball(x, 1.62, z, 0.27, 0.26, 0.27, 7, 3);
  } else d.drum(x, z, 0.62, 2.0, 0.36, 0.02, 7);
}

function windowBox(d: Dresser, w: Wall, x: number, f: Storey, t: Trim, r: number): void {
  const win = f.window!;
  const half = win.w / 2 + 0.05;
  onWall(d, w, x, f.y + win.y0 - 0.3).small();
  d.paint(r < 0.5 ? tone(t.accent, 0.95) : 0x9c5a44);
  d.box(-half, half, 0, 0.24, 0.02, 0.3, FACE.back | FACE.top);
  // One long bush, fuller on one side than the other.
  d.leaves(LEAVES[Math.floor(r * 9) % LEAVES.length], 0.25, 0.35 + 0.45 * r, Math.floor(r * 37) % PETALS.length);
  d.ball((r - 0.5) * 0.3 * half, 0.24, 0.17, half * 1.02, 0.25, 0.2, 6, 2);
}

function cooler(d: Dresser, w: Wall, x: number, f: Storey): void {
  const win = f.window!;
  onWall(d, w, x, f.y + win.y0).small();
  d.paint(0xd9d6cc);
  d.box(-0.36, 0.36, -0.04, 0.46, 0, 0.46);
  d.picture(PATTERN.grille, 0xb9b6ac);
  d.panel(-0.32, 0.32, 0, 0.42, 0.465);
}

// ------------------------------------------------------------------------------------------------ balconies

function balcony(d: Dresser, w: Wall, x: number, f: Storey, t: Trim, rail: number, plants: boolean, r: number): void {
  const win = f.window!;
  const half = Math.min(w.bay * 0.47, win.w / 2 + 0.55), out = 0.92, top = 0.98;
  if (x - half < 0.1 || x + half > w.length - 0.1) return;
  onWall(d, w, x, f.y);
  d.paint(tone(t.trim, 0.97));
  d.box(-half, half, -0.16, 0.02, 0, out);
  // Railings: slats, a solid panel, or trellis; both faces.
  const colour = rail === 0 ? tone(IRON, 1.15) : rail === 1 ? tone(t.accent, 1.05) : 0xf2ead8;
  const e = 0.05;
  if (rail === 1) d.paint(colour);
  else d.picture(rail === 0 ? PATTERN.slats : PATTERN.lattice, colour);
  const parts = rail === 1 ? 1 : Math.max(1, Math.round((2 * half) / 1.6));
  for (let i = 0; i < parts; i++) {
    const p = -half + e + ((2 * half - 2 * e) * i) / parts, q = p + (2 * half - 2 * e) / parts;
    d.sheet([p, 0.04, out - e], [q, 0.04, out - e], [q, top, out - e], [p, top, out - e]);
  }
  for (const s of [-1, 1]) d.sheet([s * (half - e), 0.04, 0], [s * (half - e), 0.04, out - e], [s * (half - e), top, out - e], [s * (half - e), top, 0]);
  d.paint(tone(colour, 1.12));
  d.box(-half, half, top, top + 0.06, out - 0.1, out, FACE.back | FACE.bottom | FACE.left | FACE.right);
  d.small();
  if (!plants) {
    // Something of whoever lives there.
    if (r < 0.3) {
      d.paint([0xe2705f, 0x3b8f8a, 0xe9a9b0, 0x5b7fb8, 0xf4e4c6][Math.floor(r * 16)], 0.25, KIND.cloth);
      d.quad([-half * 0.5, top - 0.62, out + 0.015], [half * 0.1, top - 0.62, out + 0.015], [half * 0.1, top + 0.07, out + 0.015], [-half * 0.5, top + 0.07, out + 0.015]);
    }
    return;
  }
  const n = r < 0.6 ? 1 : 2;
  for (let i = 0; i < n; i++) {
    const wide = n === 1 ? half * (0.45 + 0.4 * r) : half * 0.36, k = n === 1 ? (r - 0.3) * half : (i ? 0.52 : -0.5) * half;
    d.leaves(LEAVES[(i * 2 + Math.floor(r * 17)) % LEAVES.length], 0.35, r < 0.8 ? 0.55 : 0, Math.floor(r * 41 + i * 3) % PETALS.length);
    d.ball(k, top - 0.02, out - 0.12, wide, 0.26, 0.2, 6, 2);
  }
}

// ------------------------------------------------------------------------------------------------ iron and stone

/** Rails, posts and stairs for the platforms the massing already has (2.6 × 1.1 m, one a storey). */
function escapes(s: Site, t: Trim): void {
  const { b, near: d } = s;
  if (!b.details?.some((e) => e.kind === 'escape')) return;
  const N = b.floors.length;
  const iron = s.rng.chance(0.4) ? tone(t.accent, 0.85) : IRON;
  for (let k = 0; k < N; k++) {
    for (const e of escapesAt(b, k)) {
      const w = s.walls.find((q) => q.edge === e.i && k >= q.k0 && k < q.k1);
      if (!w) continue;
      const f = storeysOf(b, w)[k - w.k0];
      const x = alongWall(w, e.u);
      onWall(d, w, x, f.y);
      const z0 = 0.06, z1 = 1.04;
      if (e.ladder) {
        // Down to the street: a ladder that stops where a tall person could reach it.
        d.picture(PATTERN.ladder, tone(iron, 1.3));
        d.sheet([0.75, 2.2, 0.62], [1.2, 2.2, 0.62], [1.2, f.h + 0.2, 0.62], [0.75, f.h + 0.2, 0.62]);
        continue;
      }
      const y = 0.24;
      d.paint(iron);
      for (const r of [0.5, 0.98]) {
        d.box(-1.3, 1.3, y + r, y + r + 0.05, z1 - 0.05, z1, 0);
        d.box(-1.3, -1.25, y + r, y + r + 0.05, 0, z1, 0);
        d.box(1.25, 1.3, y + r, y + r + 0.05, 0, z1, 0);
      }
      for (const p of [-1.3, -0.45, 0.42, 1.25]) d.box(p, p + 0.05, y, y + 1.0, z1 - 0.05, z1, FACE.top | FACE.bottom);
      if (k + 1 < N && k + 1 < (e.k1 ?? N)) {
        // The flight up to the next platform.
        const rise = f.h, a = k % 2 ? 1 : -1;
        d.picture(PATTERN.ladder, tone(iron, 1.35));
        const x0 = a * 1.0, x1 = -a * 0.75;
        const za = z0 + 0.12, zb = z0 + 0.66;
        d.sheet([x0, y, za], [x0, y, zb], [x1, y + rise, zb], [x1, y + rise, za]);
        d.paint(iron);
        d.rod([x0, y + 0.85, zb], [x1, y + rise + 0.85, zb], 0.028, 4);
      }
    }
  }
}

function pipes(s: Site, w: Wall, t: Trim, free: number): void {
  if (s.district === 'downtown' || w.length < 6 || !s.rng.chance(free < 5 ? 0.75 : 0.45)) return;
  const d = s.near;
  const last = [...s.walls].reverse().find((q) => q.edge === w.edge && q.k0 === 0);
  if (!last) return;
  const f = storeysOf(s.b, w).at(-1)!;
  const top = f.y + f.h - 0.35;
  const c = s.district === 'harbour' ? 0x9a5a42 : tone(blend(t.trim, '#8a8274', 0.35), 0.92);
  onWall(d, w, s.rng.chance(0.5) ? 0.42 : w.length - 0.42, 0).small();
  d.paint(c);
  d.rod([0, -0.3, 0.12], [0, top, 0.12], 0.075, 5);
  d.box(-0.2, 0.2, top - 0.05, top + 0.32, 0, 0.3);
  for (let y = 2.6; y < top - 1; y += 6.8) d.box(-0.13, 0.13, y, y + 0.09, 0, 0.23, FACE.back | FACE.top | FACE.bottom);
}

/** A cornice along the top of a wall: a moulding on teeth, under the parapet's cap. */
function cornice(s: Site, w: Wall, t: Trim): void {
  const st = styleAt(s.b, w.k0);
  if (st.windows === 'curtain' || w.length < 3 || s.plan.building?.style.roofType !== undefined && s.plan.building.style.roofType !== 'flat') return;
  const d = s.near, b = s.b;
  const f = storeysOf(b, w).at(-1)!;
  const y = f.y + f.h + (st.parapet ? 0.28 : -0.42);
  onWall(d, w, 0, y);
  d.paint(tone(t.trim, 1));
  const L = w.length, z = 0.34;
  d.quad([0, 0.34, z], [L, 0.34, z], [L, 0.52, z], [0, 0.52, z]);
  d.quad([0, 0.52, z], [L, 0.52, z], [L, 0.56, 0], [0, 0.56, 0]);
  d.paint(tone(t.trim, 0.55));
  d.quad([0, 0.34, 0], [L, 0.34, 0], [L, 0.34, z], [0, 0.34, z]);
  d.picture(PATTERN.dentil, tone(t.trim, 0.97));
  const n = Math.max(1, Math.round(L / 2.1));
  for (let i = 0; i < n; i++) d.quad([(i / n) * L, 0, 0.1], [((i + 1) / n) * L, 0, 0.1], [((i + 1) / n) * L, 0.35, 0.16], [(i / n) * L, 0.35, 0.16]);
  d.paint(tone(t.trim, 0.95));
  for (const x of [0, L]) {
    const a: [number, number, number] = [x, 0.34, 0], c: [number, number, number] = [x, 0.34, z], e: [number, number, number] = [x, 0.52, z], g: [number, number, number] = [x, 0.56, 0];
    if (x) d.quad(c, a, g, e);
    else d.quad(a, c, e, g);
  }
}
