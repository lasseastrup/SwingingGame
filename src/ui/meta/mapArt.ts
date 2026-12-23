/**
 * The map of Handover, painted: a folded tourist map with the streets as they are and everything else as
 * somebody remembers it. `drawMap` paints any piece of it at any scale on a canvas, so the screen can
 * have one soft picture of the whole sheet to slide about, and a sharp one of whatever it comes to rest on.
 */
import type { DistrictId, Point2 } from '../../contracts/city';
import { face, paintAt, paintWord, type Ctx } from '../art/canvas';
import { gloveParts } from '../art/glove';
import { INK, area, box, disc, fine, marks, part, poly, star, tube, type Part } from '../art/ink';
import { boat, carSide, cow, crane, moonFace, needle, pizzaSlice, telescope, topHat, tree } from '../art/props';
import { DISTRICTS, SHEET } from '../copy/map';
import { PAINTS, type LetterShape } from '../lettering/word';
import { ADVERT_RECT, FRAME, INSET_RECT, ROSE, SHEET_RECT, TITLE_RECT, type Block, type MapPlan, type Rect, type Sight } from './mapPlan';

const PAPER = '#fff4db';
const WATER = '#86d3ee';
const COUNTRY = '#d2e7a3';
const ROAD = '#fffaf0';
const MAIN = '#ffdf85';
const CASING = '#b8975c';

const GROUND: Record<DistrictId, string> = { downtown: '#cfdcf7', midtown: '#ffe3ad', oldtown: '#ffd0c6', park: '#b5e08d', harbour: '#dcd8e8', residential: '#d6eccb' };
/** Roof, wall, and the wall in shade. */
type Tone = readonly [string, string, string];
const TONES: Record<DistrictId, readonly Tone[]> = {
  downtown: [['#b9d4ff', '#7fa2e8', '#5d80cb'], ['#d6e6ff', '#94b3ee', '#6d8fd6'], ['#a7e3ee', '#62b8cc', '#4597ad'], ['#e2dcff', '#a99be8', '#8375cb'], ['#c4dcff', '#87a9ea', '#6486cf']],
  midtown: [['#ffd27a', '#e3a044', '#c08030'], ['#ffc3a0', '#e08c62', '#bd6d48'], ['#ffe5a8', '#e2b563', '#bd9246'], ['#f7b5c6', '#d67f98', '#b3627b'], ['#ffd9a0', '#e0a35c', '#bb8142']],
  oldtown: [['#ff8f78', '#ffe6c8', '#e6c39a'], ['#f47c69', '#ffd9b3', '#dfb184'], ['#ffa07c', '#fff0d8', '#e6cda6'], ['#e98a9d', '#ffe2d4', '#e0b9a8'], ['#ffb27a', '#fbe3bd', '#dcbb89']],
  park: [['#fff0c8', '#dcbf80', '#b99c60']],
  harbour: [['#a9b8d8', '#cfd8ea', '#9ba9c9'], ['#ff9c86', '#d8dff0', '#a5b0cc'], ['#8fc7c0', '#d5e4e4', '#9fb8b8']],
  residential: [['#a8dcc4', '#fff3dc', '#dcc9a2'], ['#ffd98e', '#fff0d2', '#d9c295'], ['#c5d8f4', '#f6efe0', '#cfc3a9'], ['#ffc2ae', '#ffeedd', '#dabfa6'], ['#d9e8a6', '#fdf2d6', '#d3c598']],
};
const LEAVES = [['#6fc067', '#8ed682'], ['#5cb478', '#7fce97'], ['#8cc65a', '#aadb7c']] as const;

/** District names: the big lettering, but flatter, so that it lies on the paper. */
const NAME_SHAPE: Readonly<LetterShape> = Object.freeze({ pen: 30, gap: 22, outline: 9, rim: 8, depth: 5 });

const NAME_PAINT = Object.freeze({ ...PAINTS.cream, hi: '#ffffff', lo: '#fff1cf', rim: 'rgba(255,250,236,.55)' });

const trace = (ctx: Ctx, p: readonly Point2[], closed = true, up = 0): void => {
  ctx.moveTo(p[0][0], p[0][1] - up);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1] - up);
  if (closed) ctx.closePath();
};

export function drawMap(ctx: Ctx, plan: MapPlan, scale: number, at: Rect): void {
  const s = SHEET_RECT;
  // What is outside the piece is not drawn; tall things reach into it from below.
  const seen = (x: number, y: number, r: number) => x > at.x - r && x < at.x + at.w + r && y > at.y - r && y < at.y + at.h + r;
  ctx.setTransform(scale, 0, 0, scale, -at.x * scale, -at.y * scale);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.fillStyle = PAPER;
  ctx.fillRect(s.x, s.y, s.w, s.h);

  ctx.save();
  ctx.beginPath();
  ctx.rect(s.x + FRAME, s.y + FRAME, s.w - 2 * FRAME, s.h - 2 * FRAME);
  ctx.clip();
  country(ctx, seen);
  for (const sea of plan.sea) water(ctx, sea, seen);
  city(ctx, plan);
  roads(ctx, plan);
  for (const t of plan.trees) if (seen(t.x, t.y, 24)) treeAt(ctx, t.x, t.y, t.r, t.tone);
  // What stands in the city, from the back to the front.
  let k = 0;
  for (const b of plan.blocks) {
    while (k < plan.landmarks.length && plan.landmarks[k].y < b.front) landmark(ctx, plan.landmarks[k++], seen);
    if (seen(b.base[0][0], b.front, 90)) block(ctx, b, scale);
  }
  while (k < plan.landmarks.length) landmark(ctx, plan.landmarks[k++], seen);
  for (const g of plan.sights) if (seen(g.x, g.y, g.size)) sight(ctx, g);
  writing(ctx, plan, seen, scale);
  rose(ctx);
  title(ctx);
  advert(ctx);
  inset(ctx);
  ctx.restore();
  frame(ctx);
  wear(ctx);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

type Seen = (x: number, y: number, r: number) => boolean;

/** A steady number in 0 … 1 for a place. */
const at01 = (x: number, y: number): number => {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** Little marks all over: grass, waves. */
function sprinkle(step: number, seen: Seen, mark: (x: number, y: number, v: number) => void): void {
  const s = SHEET_RECT;
  for (let y = s.y; y < s.y + s.h; y += step) {
    for (let x = s.x; x < s.x + s.w; x += step) {
      const v = at01(x, y);
      const [a, b] = [x + (at01(y, x) - 0.5) * step, y + (v - 0.5) * step];
      if (v > 0.35 && seen(a, b, 10)) mark(a, b, v);
    }
  }
}

function country(ctx: Ctx, seen: Seen): void {
  const s = SHEET_RECT;
  ctx.fillStyle = COUNTRY;
  ctx.fillRect(s.x, s.y, s.w, s.h);
  ctx.beginPath();
  sprinkle(210, () => true, (x, y, v) => {
    ctx.moveTo(x + 60 + v * 60, y);
    ctx.ellipse(x, y, 60 + v * 60, 30 + v * 26, v, 0, 7);
  });
  ctx.fillStyle = '#c6de92';
  ctx.fill();
  ctx.beginPath();
  sprinkle(34, seen, (x, y) => {
    ctx.moveTo(x - 3.2, y - 4);
    ctx.lineTo(x - 1.4, y);
    ctx.lineTo(x, y - 5);
    ctx.lineTo(x + 1.4, y);
    ctx.lineTo(x + 3.2, y - 4);
  });
  ctx.strokeStyle = '#a5c56e';
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

function water(ctx: Ctx, sea: readonly Point2[], seen: Seen): void {
  ctx.beginPath();
  trace(ctx, sea);
  ctx.strokeStyle = '#ffeab8';
  ctx.lineWidth = 26;
  ctx.stroke();
  ctx.fillStyle = WATER;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Shallower towards the shore, in steps, as maps have it.
  for (const [w, c] of [[84, '#97dbf2'], [50, '#abe4f6'], [22, '#c6effa'], [7, '#f2fdff']] as const) {
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
    ctx.stroke();
  }
  ctx.beginPath();
  sprinkle(47, seen, (x, y) => {
    ctx.moveTo(x - 7, y);
    ctx.quadraticCurveTo(x - 3.5, y - 4, x, y);
    ctx.quadraticCurveTo(x + 3.5, y - 4, x + 7, y);
  });
  ctx.strokeStyle = 'rgba(255,255,255,.75)';
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.restore();
}

function city(ctx: Ctx, plan: MapPlan): void {
  ctx.beginPath();
  trace(ctx, plan.outline);
  ctx.save();
  ctx.translate(0, 5);
  ctx.strokeStyle = 'rgba(70,60,30,.3)';
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#f7ebcb';
  ctx.fill();
  ctx.strokeStyle = '#8d7748';
  ctx.lineWidth = 3;
  ctx.stroke();
  for (const d of plan.districts) {
    ctx.fillStyle = GROUND[d.id];
    ctx.beginPath();
    for (const p of d.polygons) trace(ctx, p);
    ctx.fill();
  }
  ctx.beginPath();
  for (const p of plan.parks) trace(ctx, p);
  ctx.fillStyle = '#a4da7c';
  ctx.fill();
  ctx.strokeStyle = '#7dbb57';
  ctx.lineWidth = 2.4;
  ctx.stroke();
}

function roads(ctx: Ctx, plan: MapPlan): void {
  const all = plan.roads;
  const pass = (list: typeof all, colour: string, wider: number) => {
    ctx.strokeStyle = colour;
    for (const r of list) {
      ctx.lineWidth = r.width + wider;
      ctx.beginPath();
      trace(ctx, r.points, r.closed);
      ctx.stroke();
    }
  };
  const small = all.filter((r) => r.role === 'street');
  const main = all.filter((r) => r.role !== 'street');
  pass(all, CASING, 4.4);
  pass(small, ROAD, 1);
  pass(main, MAIN, 1);
  ctx.save();
  ctx.setLineDash([7, 9]);
  ctx.strokeStyle = '#fffdf2';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const r of main) trace(ctx, r.points, r.closed);
  ctx.stroke();
  ctx.restore();
}

/** A building seen from the south: its roof further up the paper, and the walls that face us. */
function block(ctx: Ctx, b: Block, scale: number): void {
  const tones = TONES[b.district];
  const [roof, wall, shade] = tones[b.tone % tones.length];
  const p = b.base;
  const n = p.length;
  const h = b.rise;
  const walls: [Point2, Point2][] = [];
  for (let i = 0; i < n; i++) if (p[(i + 1) % n][0] < p[i][0] - 0.05) walls.push([p[i], p[(i + 1) % n]]);
  const quad = ([a, c]: [Point2, Point2]) => {
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.lineTo(c[0], c[1] - h);
    ctx.lineTo(a[0], a[1] - h);
    ctx.closePath();
  };
  ctx.beginPath();
  trace(ctx, p);
  ctx.fillStyle = 'rgba(60,45,20,.22)';
  ctx.save();
  ctx.translate(2.4, 2);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  for (const w of walls) quad(w);
  trace(ctx, p, true, h);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  for (const w of walls) {
    const [a, c] = w;
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    // A wall that turns to the east is in the shade.
    const east = (c[1] - a[1]) / len;
    ctx.beginPath();
    quad(w);
    ctx.fillStyle = east > 0.28 ? shade : wall;
    ctx.fill();
    if (len < 5 || h < 6 || scale < 0.7) continue;
    ctx.beginPath();
    for (let y = 4.4; y < h - 1.6; y += 4.6) {
      const m = 1.8 / len;
      ctx.moveTo(a[0] + (c[0] - a[0]) * m, a[1] + (c[1] - a[1]) * m - y);
      ctx.lineTo(c[0] - (c[0] - a[0]) * m, c[1] - (c[1] - a[1]) * m - y);
    }
    ctx.save();
    ctx.setLineDash([1.9, 2.3]);
    ctx.lineCap = 'butt';
    ctx.lineWidth = 2.1;
    ctx.strokeStyle = b.district === 'downtown' ? 'rgba(255,255,255,.72)' : 'rgba(62,62,110,.5)';
    ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();
  trace(ctx, p, true, h);
  ctx.fillStyle = roof;
  ctx.fill();
  if (n === 4 && (b.district === 'oldtown' || b.district === 'harbour')) ridge(ctx, p, h);
  else if (h > 14) {
    // Something on the roof: a hut, for the stairs.
    let [cx, cy] = [0, -h];
    for (const [x, y] of p) {
      cx += x / n;
      cy += y / n;
    }
    ctx.fillStyle = shade;
    ctx.fillRect(cx - 3, cy - 2.6, 6.4, 3.4);
    ctx.fillStyle = wall;
    ctx.fillRect(cx - 3, cy - 4.6, 6.4, 3);
  }
}

/** The far side of a pitched roof is lighter: split along the longer way. */
function ridge(ctx: Ctx, p: readonly Point2[], h: number): void {
  const d = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const mid = (a: Point2, b: Point2): Point2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const along = d(p[0], p[1]) + d(p[2], p[3]) > d(p[1], p[2]) + d(p[3], p[0]);
  const [a, b, c, e] = along ? [p[0], p[1], p[2], p[3]] : [p[1], p[2], p[3], p[0]];
  const [m, q] = [mid(b, c), mid(e, a)];
  const south = a[1] + b[1] > c[1] + e[1] ? [a, b, m, q] : [q, m, c, e];
  ctx.beginPath();
  trace(ctx, south, true, h);
  ctx.fillStyle = 'rgba(90,20,20,.17)';
  ctx.fill();
  ctx.beginPath();
  trace(ctx, [m, q], false, h);
  ctx.strokeStyle = 'rgba(255,255,255,.6)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
}

function treeAt(ctx: Ctx, x: number, y: number, r: number, tone: number): void {
  const [dark, light] = LEAVES[tone];
  ctx.fillStyle = 'rgba(60,80,30,.25)';
  ctx.beginPath();
  ctx.ellipse(x + 1.6, y + 1, r * 0.95, r * 0.42, 0, 0, 7);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - r * 0.6);
  ctx.strokeStyle = '#8a5a34';
  ctx.lineWidth = 2;
  ctx.stroke();
  const top = y - r * 1.25;
  ctx.beginPath();
  ctx.arc(x, top, r, 0, 7);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = dark;
  ctx.fill();
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.arc(x - r * 0.22, top - r * 0.24, r * 0.62, 0, 7);
  ctx.fill();
}

export const waterTower = (): Part[] => [
  part(tube('M34 94L42 52M66 94L58 52M50 94V52', 4, '#7a5636')),
  part(area('M26 30H74V58Q50 66 26 58Z', '#c98a52'), area('M22 32L50 10L78 32Z', '#8d5a35')),
  marks(tube('M40 34V60M52 35V62M63 34V60', 2.4, '#a56c3c')),
];

function landmark(ctx: Ctx, l: MapPlan['landmarks'][number], seen: Seen): void {
  if (!seen(l.x, l.y, 150)) return;
  if (l.kind === 'needle') paintAt(ctx, needle(), l.x, l.y - 62, 150, { ink: 3.4, rim: 3 });
  else if (l.kind === 'crane') paintAt(ctx, crane(), l.x, l.y - 24, 62, { ink: 4 });
  else paintAt(ctx, waterTower(), l.x, l.y - 22, 56, { ink: 4 });
}

/** Asleep, and quite deep down. */
const fish = (): Part[] => [
  part(area('M10 56Q34 28 66 50L90 32Q84 56 90 80L66 62Q34 84 10 56Z', '#ff9d6e')),
  marks(area('M38 42Q46 56 38 70Q50 68 58 56Q50 44 38 42Z', '#ffc09c'), tube('M20 54Q24 58 29 54', 4, INK)),
];
/** A field, by somebody who was told to colour it in. */
const field = (): Part[] => [
  part(area('M2 72L24 40H48L34 72Z', '#f3cf6a'), area('M34 72L48 40H72L66 72Z', '#b9dd7a'), area('M66 72L72 40H93L99 72Z', '#e6a765')),
  marks(tube('M10 72L30 40M18 72L36 40M26 72L42 40', 2.6, '#dcae42'), tube('M42 72L54 40M50 72L60 40M58 72L66 40', 2.6, '#93bf56'), tube('M75 72L78 40M83 72L83.5 40M91 72L88.5 40', 2.6, '#c98746')),
];
const mud = (): Part[] => [part(area('M12 58Q8 40 32 42Q46 28 62 40Q90 36 90 56Q94 74 66 72Q46 84 32 72Q14 74 12 58Z', '#a9794c')), marks(tube('M30 54Q42 48 54 54M58 62Q68 58 76 62', 4, '#c9996a'))];
const picnic = (): Part[] => {
  const squares = [0, 1, 2, 3].flatMap((i) => [0, 1, 2].flatMap((k) => ((i + k) % 2 ? [] : [area(poly(12 + i * 19 + k * 6, 40 + k * 15, 31 + i * 19 + k * 6, 40 + k * 15, 37 + i * 19 + k * 6, 55 + k * 15, 18 + i * 19 + k * 6, 55 + k * 15), '#ff6b57')])));
  return [part(area('M12 40H88L106 85H30Z', '#ffffff')), marks(...squares)];
};
const signpost = (): Part[] => [
  part(area(box(46, 6, 9, 90, 3), '#8a5a34')),
  part(area('M2 16H78L96 27L78 38H2Z', '#fffaf0')),
  part(area('M98 46H22L4 57L22 68H98Z', '#fffaf0')),
];

function sight(ctx: Ctx, g: Sight): void {
  const { x, y, size, flip } = g;
  const foot = y + size / 2;
  const put = (parts: Part[], ink = 5) => paintAt(ctx, parts, x, y, size, { ink, flip });
  switch (g.kind) {
    case 'cow':
      return put(cow());
    case 'thinker': {
      put(cow());
      // It has been at this for a while.
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      for (const [dx, dy, r] of [[14, -17, 2.4], [20, -23, 3.4]] as const) dot(ctx, x + dx, y + dy, r);
      ctx.beginPath();
      ctx.ellipse(x + 37, y - 36, 17, 12.5, 0, 0, 7);
      ctx.stroke();
      ctx.fill();
      paintWord(ctx, '?', x + 37, y - 36, 14, { paint: PAINTS.orange, shape: { ...NAME_SHAPE, rim: 0 } });
      return;
    }
    case 'boat':
      return put(boat());
    case 'fish':
      put(fish());
      say(ctx, 'z', x - 21, y - 14, 10, '#ffffff', { weight: 900 });
      return say(ctx, 'z', x - 27, y - 23, 13, '#ffffff', { weight: 900 });
    case 'telescope':
      return put(telescope());
    case 'picnic':
      put(picnic(), 4);
      return paintAt(ctx, pizzaSlice(), x + 4, y - 3, size * 0.42, { ink: 6, turn: 30 });
    case 'tree':
      put(tree(), 4);
      // Famous things have a rope round them.
      ctx.strokeStyle = '#ff6b57';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(x - 30, foot - 9);
      ctx.quadraticCurveTo(x - 15, foot + 2, x, foot - 7);
      ctx.quadraticCurveTo(x + 15, foot + 2, x + 30, foot - 9);
      ctx.stroke();
      ctx.fillStyle = '#ffcf3f';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      for (const dx of [-30, 0, 30]) dot(ctx, x + dx, foot - 9, 2.6);
      return;
    case 'field':
      return put(field(), 3);
    case 'mud':
      return put(mud());
    case 'signpost':
      put(signpost(), 4);
      say(ctx, SHEET.sign[0], x - size * 0.06, y - size * 0.225, 7.4, INK, { weight: 900 });
      return say(ctx, SHEET.sign[1], x + size * 0.075, y + size * 0.075, 6.6, INK, { weight: 900 });
    case 'hill': {
      const w = size / 2;
      for (const [dx, k, c, l] of [[w * 0.5, 0.72, '#9dcb6d', '#b4dc86'], [-w * 0.3, 1, '#a8d477', '#c1e595']] as const) {
        const cx = x + (flip ? -dx : dx);
        ctx.beginPath();
        ctx.moveTo(cx - w * k, foot);
        ctx.quadraticCurveTo(cx, foot - 76 * k, cx + w * k, foot);
        ctx.closePath();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = c;
        ctx.fill();
        ctx.save();
        ctx.clip();
        ctx.fillStyle = l;
        ctx.beginPath();
        ctx.ellipse(cx - w * 0.36 * k, foot - 18, w * 0.5 * k, 26 * k, 0.3, 0, 7);
        ctx.fill();
        ctx.restore();
      }
      return;
    }
    case 'glove':
      // Somebody out there is waving. Or it is only a glove.
      paintAt(ctx, gloveParts('open'), x, y - 4, size, { ink: 5, turn: 8 });
      ctx.fillStyle = WATER;
      ctx.beginPath();
      ctx.ellipse(x, foot - 1, 16, 6, 0, 0, 7);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      for (const r of [16, 25]) {
        ctx.beginPath();
        ctx.ellipse(x, foot - 5, r, r * 0.3, 0, 0.1, Math.PI - 0.1);
        ctx.stroke();
      }
  }
}

function dot(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.stroke();
  ctx.fill();
}

/** Text with a halo of paper, so that it can be read over anything. */
function say(ctx: Ctx, text: string, x: number, y: number, px: number, colour: string, o: { weight?: 700 | 900; halo?: string; turn?: number; space?: number } = {}): void {
  ctx.save();
  ctx.translate(x, y);
  if (o.turn) ctx.rotate((o.turn * Math.PI) / 180);
  ctx.font = face(px, o.weight ?? 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (o.space && 'letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${o.space.toFixed(2)}px`;
  if (o.halo) {
    ctx.strokeStyle = o.halo;
    ctx.lineWidth = px * 0.42;
    ctx.strokeText(text, 0, 0);
  }
  ctx.fillStyle = colour;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function writing(ctx: Ctx, plan: MapPlan, seen: Seen, scale: number): void {
  for (const r of plan.roadNames) if (seen(r.x, r.y, 100)) say(ctx, r.text, r.x, r.y + 0.6, 8.2, '#80591c', { weight: 900, turn: r.turn, space: 0.7, halo: MAIN });
  // Nobody can read these from far away, which is the idea; nobody should pay for them either.
  if (scale > 0.55) for (const n of plan.notes) if (seen(n.x, n.y, 70)) say(ctx, n.text, n.x, n.y, 6.6, '#27305f', { turn: n.turn, halo: 'rgba(255,250,236,.86)' });
  for (const d of plan.names) {
    if (!seen(d.x, d.y, 140)) continue;
    const t = DISTRICTS[d.id];
    const leading = d.size * 1.3;
    const top = d.y - ((d.lines.length - 1) * leading) / 2 - (d.again ? 0 : 8);
    // The last line first: what hangs under the letters of one line does not lie on the next.
    for (let i = d.lines.length - 1; i >= 0; i--) paintWord(ctx, d.lines[i], d.x, top + i * leading, d.size, { shape: NAME_SHAPE, paint: NAME_PAINT, jitter: 2 });
    if (!d.again) say(ctx, t.line, d.x, top + (d.lines.length - 1) * leading + d.size * 0.5 + 14, 10, INK, { weight: 700, halo: 'rgba(255,250,236,.9)' });
  }
}

/** The compass: north is where the finger points. */
function rose(ctx: Ctx): void {
  const { x, y, r } = ROSE;
  const k = r / 50;
  const parts: Part[] = [
    part(area(disc(50, 50, 48), PAPER)),
    fine(area(disc(50, 50, 38), '#bfe7f5')),
    fine(area(star(50, 50, 46, 11, 4, 45), '#ffcf3f')),
    fine(area(star(50, 50, 48, 13, 4), '#ff6b57')),
    marks(area(poly(50, 2, 50, 50, 59, 41), '#ffb3a6'), area(poly(98, 50, 50, 50, 59, 59), '#ffb3a6'), area(poly(50, 98, 50, 50, 41, 59), '#ffb3a6'), area(poly(2, 50, 50, 50, 41, 41), '#ffb3a6')),
  ];
  paintAt(ctx, parts, x, y, r * 2, { ink: 3.4 });
  paintAt(ctx, gloveParts('point'), x, y - 6 * k, r * 1.5, { ink: 5, rim: 3 });
  say(ctx, SHEET.north, x, y + r + 17, 13, INK, { weight: 900, halo: 'rgba(255,250,236,.8)' });
}

/** A label pasted on the sheet: paper, an outline and a coloured line inside it. */
function plate(ctx: Ctx, { x, y, w, h }: Rect, line: string, fill: string = PAPER): void {
  ctx.fillStyle = 'rgba(20,30,70,.2)';
  round(ctx, x + 5, y + 8, w, h, 16);
  ctx.fill();
  ctx.fillStyle = fill;
  round(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = line;
  ctx.lineWidth = 2.4;
  round(ctx, x + 9, y + 9, w - 18, h - 18, 9);
  ctx.stroke();
}

function title(ctx: Ctx): void {
  const { x, y, w, h } = TITLE_RECT;
  const cx = x + w / 2;
  plate(ctx, TITLE_RECT, '#ff6b57');
  say(ctx, SHEET.over, cx, y + 31, 14, INK, { weight: 900, space: 3 });
  paintWord(ctx, SHEET.title, cx, y + 77, 54, { paint: PAINTS.coral, jitter: 3, maxWidth: w - 44 });
  say(ctx, SHEET.under, cx, y + 128, 16.5, INK, { weight: 700 });
  // The scale: how far it is, in cars.
  const cars = 5;
  const step = 46;
  const left = cx - (cars * step) / 2;
  for (let i = 0; i < cars; i++) paintAt(ctx, i % 2 ? [...carSide('#19c6b5', '#0c9486')] : [...carSide()], left + step * (i + 0.5), y + 155, 42, { ink: 5 });
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(left, y + 173);
  ctx.lineTo(left + cars * step, y + 173);
  for (const i of [0, 1, cars]) {
    ctx.moveTo(left + i * step, y + 168);
    ctx.lineTo(left + i * step, y + 178);
  }
  ctx.stroke();
  say(ctx, SHEET.scale[0], left, y + 187, 9.5, INK);
  say(ctx, SHEET.scale[1], left + step, y + 187, 9.5, INK);
  say(ctx, SHEET.scale[2], left + cars * step, y + 187, 9.5, INK);
  say(ctx, SHEET.drawn, cx, y + h - 22, 9, '#6b6480');
}

/** Maps like this one are paid for by somebody. */
function advert(ctx: Ctx): void {
  const { x, y, w, h } = ADVERT_RECT;
  const a = SHEET.advert;
  plate(ctx, ADVERT_RECT, INK, '#ffcf3f');
  paintAt(ctx, topHat(), x + 54, y + 74, 78, { ink: 4, turn: -10 });
  const cx = x + w - 82;
  say(ctx, a.over, x + w / 2, y + 21, 6.6, INK, { weight: 700, space: 1.4 });
  paintWord(ctx, a.name, cx, y + 54, 40, { paint: PAINTS.coral, jitter: 4, maxWidth: 122 });
  say(ctx, a.line, cx, y + 88, 11.4, INK, { weight: 900 });
  say(ctx, a.small, cx, y + h - 30, 8.2, INK);
}

/** Everywhere else, as far as anybody here is concerned. */
function inset(ctx: Ctx): void {
  const { x, y, w, h } = INSET_RECT;
  const t = SHEET.inset;
  const [cx, cy, r] = [x + w / 2, y + 133, 57];
  plate(ctx, INSET_RECT, '#19c6b5', '#223069');
  say(ctx, t.title, cx, y + 25, 12, '#fff4db', { weight: 900, space: 0.6 });
  ctx.fillStyle = '#fff4db';
  for (let i = 0; i < 16; i++) {
    const [a, b] = [at01(i, 3), at01(7, i)];
    const [sx, sy] = [x + 20 + a * (w - 40), y + 40 + b * (h - 74)];
    if (Math.hypot(sx - cx, sy - cy) > r + 9) ctx.fillRect(sx, sy, 2.4, 2.4);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 7);
  ctx.stroke();
  ctx.fillStyle = '#a8d477';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = WATER;
  ctx.beginPath();
  ctx.ellipse(cx + 34, cy + 6, 26, 44, 0.5, 0, 7);
  ctx.ellipse(cx - 44, cy - 20, 22, 20, 0.2, 0, 7);
  ctx.fill();
  ctx.fillStyle = 'rgba(16,24,80,.2)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 7);
  ctx.arc(cx - 14, cy - 12, r + 2, 0, 7, true);
  ctx.fill();
  ctx.restore();
  for (const [dx, dy] of [[-22, 14], [-6, 34], [-34, -2 + 34]] as const) paintAt(ctx, cow(), cx + dx, cy + dy, 19, { ink: 6 });
  // Handover, with its Needle, on top of it all, where it thinks it belongs.
  ctx.fillStyle = '#ffd0c6';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  for (const [dx, bh] of [[-15, 9], [-8, 14], [8, 12], [15, 8]] as const) {
    ctx.beginPath();
    ctx.rect(cx + dx - 3.4, cy - r - bh + 2, 6.8, bh);
    ctx.stroke();
    ctx.fill();
  }
  paintAt(ctx, needle(), cx, cy - r - 12, 32, { ink: 5 });
  paintAt(ctx, moonFace(false), x + w - 42, y + 66, 38, { ink: 5 });
  say(ctx, t.here, x + 51, y + 52, 8, '#fff4db');
  ctx.strokeStyle = '#fff4db';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x + 66, y + 60);
  ctx.quadraticCurveTo(x + 76, y + 70, x + 92, y + 68);
  ctx.moveTo(x + 86, y + 63);
  ctx.lineTo(x + 92, y + 68);
  ctx.lineTo(x + 87, y + 74);
  ctx.stroke();
  say(ctx, t.line, cx, y + h - 25, 9, '#fff4db');
}

function round(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The printed edge: a scale in black and white, and the squares by letter and number. */
function frame(ctx: Ctx): void {
  const s = SHEET_RECT;
  const [x0, y0, x1, y1] = [s.x + FRAME, s.y + FRAME, s.x + s.w - FRAME, s.y + s.h - FRAME];
  const t = 7;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  ctx.strokeRect(x0 - t, y0 - t, x1 - x0 + 2 * t, y1 - y0 + 2 * t);
  ctx.fillStyle = INK;
  const cols = 16;
  const rows = 10;
  const [cw, ch] = [(x1 - x0) / cols, (y1 - y0) / rows];
  for (let i = 0; i < cols; i += 2) {
    ctx.fillRect(x0 + i * cw, y0 - t, cw, t);
    ctx.fillRect(x0 + (i + 1) * cw, y1, cw, t);
  }
  for (let i = 0; i < rows; i += 2) {
    ctx.fillRect(x0 - t, y0 + i * ch, t, ch);
    ctx.fillRect(x1, y0 + (i + 1) * ch, t, ch);
  }
  for (let i = 0; i < cols / 2; i++) {
    const letter = 'ABCDEFGH'[i];
    say(ctx, letter, x0 + (2 * i + 1) * cw, y0 - t - 10, 13, INK, { weight: 900 });
    say(ctx, letter, x0 + (2 * i + 1) * cw, y1 + t + 11, 13, INK, { weight: 900 });
  }
  // There is always one that was measured wrong.
  ['1', '2', '3', '3½', '4'].forEach((n, i) => {
    say(ctx, n, x0 - t - 11, y0 + (2 * i + 1) * ch, 13, INK, { weight: 900 });
    say(ctx, n, x1 + t + 11, y0 + (2 * i + 1) * ch, 13, INK, { weight: 900 });
  });
}

/** It has been folded, unfolded, folded wrong and had a cup put on it. */
function wear(ctx: Ctx): void {
  const s = SHEET_RECT;
  const crease = (g: CanvasGradient, up: boolean): CanvasGradient => {
    g.addColorStop(0, 'rgba(90,60,10,0)');
    g.addColorStop(0.49, up ? 'rgba(80,60,30,.13)' : 'rgba(255,255,255,.22)');
    g.addColorStop(0.51, up ? 'rgba(255,255,255,.26)' : 'rgba(80,60,30,.11)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    return g;
  };
  for (let i = 1; i < 6; i++) {
    const x = s.x + (s.w * i) / 6;
    ctx.fillStyle = crease(ctx.createLinearGradient(x - 34, 0, x + 34, 0), i % 2 === 1);
    ctx.fillRect(x - 34, s.y, 68, s.h);
  }
  const y = s.y + s.h / 2;
  ctx.fillStyle = crease(ctx.createLinearGradient(0, y - 30, 0, y + 30), true);
  ctx.fillRect(s.x, y - 30, s.w, 60);
  const [cx, cy] = [s.x + s.w - 420, s.y + s.h - 128];
  ctx.strokeStyle = 'rgba(120,70,20,.2)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy, 54, 0.4, 5.9);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 48, 1.2, 6.6);
  ctx.stroke();
}

