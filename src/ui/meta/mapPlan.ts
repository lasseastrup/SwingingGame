/**
 * What goes where on the map of Handover: a pure reading of the `CityLayout` (chart metres, x east, y
 * south, as the map lies). Which side the sea is on, every building as a little block seen from the
 * south, where there is room for a district's name, and where the map-maker had something to add.
 * The painting is `mapArt.ts`.
 */
import type { CityLayout, DistrictId, LandmarkKind, Lot, Point2, StreetLine } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { AT_SEA, DISTRICTS, IN_THE_COUNTRY, NOTES, ROADS } from '../copy/map';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The sheet of paper: the city with some sea and some country round it. */
export const SHEET_RECT: Readonly<Rect> = Object.freeze({ x: -880, y: -625, w: 1840, h: 1165 });
/** The printed frame's width, along every edge. */
export const FRAME = 34;

export interface Block {
  base: Point2[];
  /** How far up the paper its roof is drawn (m). */
  rise: number;
  district: DistrictId;
  /** Picks one of the district's colours. */
  tone: number;
  /** Southernmost point: blocks further south stand in front. */
  front: number;
}
export interface Writing {
  x: number;
  y: number;
  /** Degrees. */
  turn: number;
  text: string;
}
export interface DistrictName {
  id: DistrictId;
  /** One line, or two where the district is a narrow one. */
  lines: readonly string[];
  /** The middle of it. */
  x: number;
  y: number;
  /** Letter height (m). */
  size: number;
  /** The second name, for another part of the same district. */
  again: boolean;
}
export interface Tree {
  x: number;
  y: number;
  r: number;
  tone: number;
}
export interface MapPlan {
  outline: Point2[];
  /** The sea, as closed shapes that reach beyond the sheet. */
  sea: Point2[][];
  districts: CityLayout['districts'];
  parks: Point2[][];
  roads: readonly StreetLine[];
  blocks: Block[];
  landmarks: { kind: LandmarkKind; x: number; y: number }[];
  trees: Tree[];
  names: DistrictName[];
  roadNames: Writing[];
  notes: Writing[];
  sights: Sight[];
}
export type SightKind = 'cow' | 'thinker' | 'boat' | 'hill' | 'glove' | 'fish' | 'telescope' | 'picnic' | 'tree' | 'field' | 'mud' | 'signpost';
export interface Sight {
  kind: SightKind;
  /** The middle of the drawing; the words stand under it. */
  x: number;
  y: number;
  size: number;
  flip: boolean;
}

export const inside = (p: readonly Point2[], x: number, y: number): boolean => {
  let on = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [x0, y0] = p[i];
    const [x1, y1] = p[j];
    if (y0 > y !== y1 > y && x < ((x1 - x0) * (y - y0)) / (y1 - y0) + x0) on = !on;
  }
  return on;
};

const centre = (p: readonly Point2[]): Point2 => {
  let x = 0;
  let y = 0;
  for (const [a, b] of p) {
    x += a;
    y += b;
  }
  return [x / p.length, y / p.length];
};

const toSegment = (x: number, y: number, a: Point2, b: Point2): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
};
const toLine = (x: number, y: number, p: readonly Point2[], closed: boolean): number => {
  let d = Infinity;
  for (let i = closed ? 0 : 1; i < p.length; i++) d = Math.min(d, toSegment(x, y, p[(i + p.length - 1) % p.length], p[i]));
  return d;
};

/** How far out the city goes at an angle (from +x toward +y). */
function reach(outline: readonly Point2[], a: number): number {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  let far = 0;
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[(i + 1) % outline.length];
    const den = c * (by - ay) - s * (bx - ax);
    if (Math.abs(den) < 1e-9) continue;
    const t = (ax * (by - ay) - ay * (bx - ax)) / den;
    const u = (ax * s - ay * c) / den;
    if (t > 0 && u >= 0 && u <= 1) far = Math.max(far, t);
  }
  return far;
}

const STEPS = 180;
/**
 * The sea is wherever the harbour is: the city's outline runs along the shore there. One closed shape for
 * each stretch of shore, from the quay out past the edge of the paper, with a coast that wanders.
 */
function seaOf(layout: CityLayout, rng: Rng): Point2[][] {
  const quays = layout.districts.filter((d) => d.id === 'harbour').flatMap((d) => d.polygons);
  if (quays.length === 0) return [];
  const angle = (i: number) => (i / STEPS) * 2 * Math.PI;
  const wet: boolean[] = [];
  for (let i = 0; i < STEPS; i++) {
    const r = reach(layout.outline, angle(i));
    const [x, y] = [r * Math.cos(angle(i)), r * Math.sin(angle(i))];
    wet.push(quays.some((q) => inside(q, x * 0.985, y * 0.985) || toLine(x, y, q, true) < 26));
  }
  // A gap of a few degrees in the harbour is not a headland.
  const smooth = wet.map((_, i) => {
    let n = 0;
    for (let k = -4; k <= 4; k++) if (wet[(i + k + STEPS) % STEPS]) n++;
    return n >= 4;
  });
  if (smooth.every(Boolean) || !smooth.some(Boolean)) return [];
  const out: Point2[][] = [];
  for (let i = 0; i < STEPS; i++) {
    if (!smooth[i] || smooth[(i + STEPS - 1) % STEPS]) continue;
    let n = 1;
    while (smooth[(i + n) % STEPS]) n++;
    const [from, to] = [angle(i) - 0.02, angle(i + n - 1) + 0.02];
    const shape: Point2[] = [];
    for (let k = 0; k <= n * 2; k++) {
      const a = from + ((to - from) * k) / (n * 2);
      const r = reach(layout.outline, a) + 3;
      shape.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    // Out along one coast, round the back, and in along the other. Both drift away from the city.
    const coast = (a: number, away: number): Point2[] => {
      const r0 = reach(layout.outline, a);
      const [p, q] = [rng.range(0, 6), rng.range(0, 6)];
      return Array.from({ length: 24 }, (_, k): Point2 => {
        const t = (k + 1) / 24;
        const r = r0 + t * 1500;
        const b = a + away * (0.3 * t + 0.11 * Math.sin(t * 9 + p) * Math.min(1, t * 6) + 0.05 * Math.sin(t * 23 + q) * Math.min(1, t * 6));
        return [r * Math.cos(b), r * Math.sin(b)];
      });
    };
    const there = coast(to, 1);
    const back = coast(from, -1).reverse();
    const [a0, a1] = [Math.atan2(there[23][1], there[23][0]), Math.atan2(back[0][1], back[0][0])];
    let sweep = a1 - a0;
    while (sweep > 0) sweep -= 2 * Math.PI;
    while (sweep <= -2 * Math.PI) sweep += 2 * Math.PI;
    const far = Array.from({ length: 24 }, (_, k): Point2 => {
      const a = a0 + (sweep * (k + 1)) / 25;
      return [2100 * Math.cos(a), 2100 * Math.sin(a)];
    });
    out.push([...shape, ...there, ...far, ...back]);
  }
  return out;
}

/** An outline pulled in a little, so that neighbours do not touch. */
function inset(p: readonly Point2[], by: number): Point2[] {
  const [cx, cy] = centre(p);
  return p.map(([x, y]): Point2 => {
    const d = Math.hypot(x - cx, y - cy) || 1;
    const k = Math.max(0.6, (d - by) / d);
    return [cx + (x - cx) * k, cy + (y - cy) * k];
  });
}

const blockOf = (lot: Lot): Block => {
  const storeys = (lot.storeys[0] + lot.storeys[1]) / 2;
  const base = inset(lot.outline, 1.6);
  // Tall ones are kept in the picture: a tower twice as high is not drawn twice as high.
  return { base, rise: 3 + 44 * (1 - Math.exp(-storeys / 26)), district: lot.district, tone: lot.seed % 5, front: Math.max(...base.map((q) => q[1])) };
};

/** Squares of the grid that names are placed on (m). */
const CELL = 10;
/**
 * How much of a box lies in one district: a grid of the city with a running total from its north-west
 * corner, so that any box is four look-ups. Names are tried in every place there is.
 */
class Cover {
  private readonly x0: number;
  private readonly y0: number;
  readonly nx: number;
  readonly ny: number;
  private readonly sum: Uint16Array;

  constructor(polygons: readonly Point2[][], outline: readonly Point2[]) {
    this.x0 = Math.min(...outline.map((p) => p[0]));
    this.y0 = Math.min(...outline.map((p) => p[1]));
    this.nx = Math.ceil((Math.max(...outline.map((p) => p[0])) - this.x0) / CELL) + 1;
    this.ny = Math.ceil((Math.max(...outline.map((p) => p[1])) - this.y0) / CELL) + 1;
    const w = this.nx + 1;
    this.sum = new Uint16Array(w * (this.ny + 1));
    for (const p of polygons) {
      const [xs, ys] = [p.map((q) => q[0]), p.map((q) => q[1])];
      for (let j = this.row(Math.min(...ys)); j <= this.row(Math.max(...ys)); j++) {
        for (let i = this.column(Math.min(...xs)); i <= this.column(Math.max(...xs)); i++) {
          if (inside(p, this.x(i), this.y(j))) this.sum[(j + 1) * w + i + 1] = 1;
        }
      }
    }
    for (let j = 1; j <= this.ny; j++) for (let i = 1; i <= this.nx; i++) this.sum[j * w + i] += this.sum[j * w + i - 1] + this.sum[(j - 1) * w + i] - this.sum[(j - 1) * w + i - 1];
  }
  x(i: number): number {
    return this.x0 + (i + 0.5) * CELL;
  }
  y(j: number): number {
    return this.y0 + (j + 0.5) * CELL;
  }
  private column(x: number): number {
    return Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.x0) / CELL)));
  }
  private row(y: number): number {
    return Math.max(0, Math.min(this.ny - 1, Math.floor((y - this.y0) / CELL)));
  }
  /** 0 … 1: how much of the box round (x, y) is this district. */
  part(x: number, y: number, w: number, h: number): number {
    const [i0, i1] = [Math.round((x - w / 2 - this.x0) / CELL), Math.round((x + w / 2 - this.x0) / CELL)];
    const [j0, j1] = [Math.round((y - h / 2 - this.y0) / CELL), Math.round((y + h / 2 - this.y0) / CELL)];
    const at = (i: number, j: number) => this.sum[Math.max(0, Math.min(this.ny, j)) * (this.nx + 1) + Math.max(0, Math.min(this.nx, i))];
    return (at(i1, j1) - at(i0, j1) - at(i1, j0) + at(i0, j0)) / Math.max(1, (i1 - i0) * (j1 - j0));
  }
}

const boxesMeet = (a: Rect, b: Rect): boolean => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
/** Letters of this height are about this much wider each (`NAME_SHAPE`). */
const LETTER = 0.98;

export function planMap(layout: CityLayout): MapPlan {
  const rng = new Rng(mixSeed(layout.seed, 0x3a9));
  const { outline, parks, streets } = layout;
  const sea = seaOf(layout, rng);
  const atSea = (x: number, y: number) => sea.some((s) => inside(s, x, y));
  const inCity = (x: number, y: number) => inside(outline, x, y);
  const s = SHEET_RECT;
  const onPaper = (x: number, y: number, by: number) => x > s.x + FRAME + by && x < s.x + s.w - FRAME - by && y > s.y + FRAME + by && y < s.y + s.h - FRAME - by;

  const blocks = layout.lots.filter((l) => !l.landmark).map(blockOf);
  blocks.sort((a, b) => a.front - b.front);
  const landmarks = layout.lots.flatMap((l) => (l.landmark ? [{ kind: l.landmark, x: centre(l.outline)[0], y: centre(l.outline)[1] }] : []));
  landmarks.sort((a, b) => a.y - b.y);

  // Names: the big part of a district first, then a part far enough away to deserve its own. The boxes
  // have their middles at x, y; what stands up out of the city already is not written over.
  const names: DistrictName[] = [];
  const taken: Rect[] = landmarks.map((l) => (l.kind === 'needle' ? { x: l.x, y: l.y - 62, w: 76, h: 166 } : { x: l.x, y: l.y - 22, w: 54, h: 62 }));
  for (const id of ['downtown', 'park', 'oldtown', 'midtown', 'residential', 'harbour'] as const) {
    const d = layout.districts.find((x) => x.id === id);
    if (!d || d.polygons.length === 0) continue;
    const cover = new Cover(id === 'park' ? parks.map((p) => [...p]) : d.polygons, outline);
    const t = DISTRICTS[id];
    for (const again of [false, true]) {
      if (again && (id === 'downtown' || id === 'park')) break;
      const size = again ? 17 : 25;
      const words = (again ? t.again : t.name).split(' ');
      const half = Math.ceil(words.length / 2);
      const ways = words.length > 1 ? [[words.join(' ')], [words.slice(0, half).join(' '), words.slice(half).join(' ')]] : [words];
      let best: (DistrictName & { box: Rect }) | null = null;
      let score = again ? 0.72 : 0.1;
      for (const lines of ways) {
        const w = Math.max(...lines.map((l) => l.length)) * size * LETTER;
        const h = lines.length * size * 1.3 + (again ? 0 : 16);
        for (let j = 0; j < cover.ny; j += 2) {
          for (let i = 0; i < cover.nx; i += 2) {
            const [x, y] = [cover.x(i), cover.y(j)];
            // Well inside its district first, and in the middle of what there is of it second.
            const v = cover.part(x, y, w, h) * 0.75 + cover.part(x, y, w + 70, h + 60) * 0.3 - (lines.length - 1) * 0.1;
            if (v <= score) continue;
            const box = { x, y, w: w + 14, h: h + 12 };
            if (taken.some((o) => boxesMeet(o, box))) continue;
            if (again && names.some((n) => n.id === id && Math.hypot(n.x - x, n.y - y) < 330)) continue;
            score = v;
            best = { id, lines, x, y, size, again, box };
          }
        }
      }
      if (!best) break;
      taken.push(best.box);
      const { box: _, ...name } = best;
      names.push(name);
    }
  }
  const spots = names.map((n): Point2 => [n.x, n.y]);

  // The names of the roads, each on the straightest piece it has.
  const roadNames: Writing[] = [];
  let radial = 0;
  for (const r of streets) {
    const text = r.role === 'ring' ? ROADS.ring : r.role === 'edge' ? ROADS.edge : r.role === 'radial' ? ROADS.radial[radial++ % ROADS.radial.length] : '';
    if (!text) continue;
    const long = text.length * 6.4 + 10;
    const at = straight(r, long, spots);
    if (at) roadNames.push({ ...at, text });
  }

  // Small print: one note to a neighbourhood, never on a name or on another note.
  const notes: Writing[] = [];
  const free = (x: number, y: number, w: number) =>
    !taken.some((o) => boxesMeet(o, { x, y, w, h: 10 })) &&
    !notes.some((n) => Math.abs(n.x - x) < 62 + w / 2 && Math.abs(n.y - y) < 26) &&
    !roadNames.some((n) => Math.hypot(n.x - x, n.y - y) < 44);
  const say = [...NOTES];
  for (let tries = 0; tries < 500 && say.length > 0; tries++) {
    const b = blocks[rng.int(0, blocks.length - 1)];
    const [x] = centre(b.base);
    const y = b.front + 4.6;
    const text = say[0];
    if (!free(x, y, text.length * 3.2) || !inCity(x, y)) continue;
    notes.push({ x, y, turn: rng.range(-5, 5), text });
    say.shift();
  }
  const sights: Sight[] = [];
  const scatter = (list: readonly { text: string; sight?: SightKind; size?: number }[], is: (x: number, y: number) => boolean) => {
    let i = 0;
    for (let tries = 0; tries < 1600 && i < list.length; tries++) {
      const { text, sight, size = 0 } = list[i];
      const [x, y] = [rng.range(s.x + 96, s.x + s.w - 96), rng.range(s.y + 96, s.y + s.h - 72)];
      // The drawing stands above its words, and wants the room.
      if (!is(x, y) || !is(x, y - size) || Math.hypot(x, y) < reach(outline, Math.atan2(y, x)) + 52 + size * 0.7) continue;
      if (inPlate(x, y, size) || sights.some((g) => Math.hypot(g.x - x, (g.y - y) * 1.3) < 74 + (g.size + size) * 0.7)) continue;
      if (notes.some((n) => Math.hypot(n.x - x, (n.y - y) * 1.5) < 118)) continue;
      notes.push({ x, y, turn: rng.range(-6, 6), text });
      if (sight) {
        const herd = sight === 'cow' ? 3 : 1;
        for (let k = 0; k < herd; k++) sights.push({ kind: sight, x: x + (k - (herd - 1) / 2) * size * 1.06, y: y - 9 - size / 2 - (k % 2) * size * 0.34, size, flip: herd > 1 ? k % 2 === 1 : text.startsWith('Same') });
      }
      i++;
    }
  };
  scatter(AT_SEA, (x, y) => atSea(x, y) && atSea(x - 50, y) && atSea(x + 50, y) && atSea(x, y - 40) && atSea(x, y + 30));
  scatter(IN_THE_COUNTRY, (x, y) => !atSea(x, y) && !atSea(x - 46, y) && !atSea(x + 46, y) && !atSea(x, y + 24));
  sights.sort((a, b) => a.y - b.y);

  // Trees: in the parks, along the edge of town and in clumps in the country.
  const trees: Tree[] = [];
  const plant = (x: number, y: number, r: number, gap: number) => {
    if (trees.some((t) => Math.abs(t.x - x) < gap && Math.abs(t.y - y) < gap)) return;
    trees.push({ x, y, r, tone: rng.int(0, 2) });
  };
  for (const p of parks) {
    const xs = p.map((q) => q[0]);
    const ys = p.map((q) => q[1]);
    const size = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    for (let i = 0; i < Math.min(140, size / 260); i++) {
      const [x, y] = [rng.range(Math.min(...xs), Math.max(...xs)), rng.range(Math.min(...ys), Math.max(...ys))];
      const name = names.some((n) => Math.abs(n.x - x) < 95 && Math.abs(n.y - y) < 32);
      // Not on a path either: what crosses a park is a street.
      if (inside(p, x, y) && !name && toLine(x, y, p, true) > 7 && !streets.some((r) => toLine(x, y, r.points, r.closed) < r.width / 2 + 7)) plant(x, y, rng.range(5, 8), 13);
    }
  }
  for (let i = 0; i < 60; i++) {
    const [cx, cy] = [rng.range(s.x + 50, s.x + s.w - 50), rng.range(s.y + 50, s.y + s.h - 50)];
    for (let k = 0; k < rng.int(3, 9); k++) {
      const [x, y] = [cx + rng.range(-34, 34), cy + rng.range(-20, 20)];
      if (!onPaper(x, y, 14) || atSea(x, y) || atSea(x - 14, y) || atSea(x + 14, y) || atSea(x, y + 14) || inPlate(x, y, 0)) continue;
      if (Math.hypot(x, y) < reach(outline, Math.atan2(y, x)) + 14) continue;
      if (notes.some((n) => Math.abs(n.x - x) < 62 && Math.abs(n.y - y) < 20) || sights.some((g) => Math.hypot(g.x - x, g.y - y) < g.size * 0.8)) continue;
      plant(x, y, rng.range(6, 10), 9);
    }
  }
  trees.sort((a, b) => a.y - b.y);

  return { outline, sea, districts: layout.districts, parks, roads: streets, blocks, landmarks, trees, names, roadNames, notes, sights };
}

/** What is printed in the corners of every sheet, whatever is under it: a title, a compass, a small advert, and the rest of the planet. */
const EDGE = { x0: SHEET_RECT.x + FRAME, y0: SHEET_RECT.y + FRAME, x1: SHEET_RECT.x + SHEET_RECT.w - FRAME, y1: SHEET_RECT.y + SHEET_RECT.h - FRAME };
export const TITLE_RECT: Readonly<Rect> = Object.freeze({ x: EDGE.x0 + 22, y: EDGE.y0 + 22, w: 400, h: 226 });
export const ROSE = Object.freeze({ x: EDGE.x0 + 128, y: EDGE.y1 - 128, r: 62 });
export const ADVERT_RECT: Readonly<Rect> = Object.freeze({ x: EDGE.x1 - 22 - 236, y: EDGE.y0 + 22, w: 236, h: 138 });
export const INSET_RECT: Readonly<Rect> = Object.freeze({ x: EDGE.x1 - 22 - 236, y: EDGE.y1 - 22 - 236, w: 236, h: 236 });
const inPlate = (x: number, y: number, size: number): boolean =>
  [TITLE_RECT, ADVERT_RECT, INSET_RECT].some((r) => x > r.x - 66 - size / 2 && x < r.x + r.w + 66 + size / 2 && y > r.y - 26 && y < r.y + r.h + 26 + size) || Math.hypot(x - ROSE.x, y - ROSE.y) < ROSE.r + 90 + size / 2;

/** The straightest piece of a road that is long enough to write on, away from what is written already. */
function straight(r: StreetLine, long: number, taken: readonly Point2[]): { x: number; y: number; turn: number } | null {
  let best: { x: number; y: number; turn: number } | null = null;
  let score = -Infinity;
  const p = r.points;
  const n = p.length;
  for (let i = 0; i < (r.closed ? n : n - 1); i++) {
    let run = 0;
    let j = i;
    while (run < long && j - i < n - 1 && (r.closed || j < n - 1)) {
      run += Math.hypot(p[(j + 1) % n][0] - p[j % n][0], p[(j + 1) % n][1] - p[j % n][1]);
      j++;
    }
    if (run < long) break;
    const [a, b] = [p[i], p[j % n]];
    const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let bend = 0;
    for (let k = i + 1; k < j; k++) bend = Math.max(bend, toSegment(p[k % n][0], p[k % n][1], a, b));
    const near = Math.min(400, ...taken.map(([u, v]) => Math.hypot(u - x, v - y)));
    let turn = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (turn > 90) turn -= 180;
    if (turn < -90) turn += 180;
    // Straight above all, and no steeper than one has to turn the map for.
    const v = -bend * 40 + near * 0.3 - Math.abs(turn) * 0.8;
    if (v > score) {
      score = v;
      best = { x, y, turn };
    }
  }
  return best;
}
