/**
 * The little picture on the samples of photo mode: a street of Handover at any hour, the car waving in
 * it, and what each filter makes of that. The filters themselves are the renderer's (`render/post/film.ts`);
 * these are their likenesses, worked out once on a picture the size of a stamp.
 */
import type { TimeOfDay } from '../../contracts/game';
import type { PhotoFilter } from '../../contracts/meta';
import { paint, paintAt, type Ctx } from '../art/canvas';
import { gloveParts, HOSE } from '../art/glove';
import { INK, area, box, disc, fine, marks, moved, part, star, tube, type Part } from '../art/ink';
import { carFront, moonFace } from '../art/props';

type Hour = Exclude<TimeOfDay, 'cycle'>;

/** Sky from the top down, what the towers are made of, their windows, the street. */
const SKIES: Record<Hour, { sky: [string, string]; walls: [string, string, string]; window: string; street: string; line: string }> = {
  morning: { sky: ['#8cc4f4', '#ffd3bd'], walls: ['#a9b8ea', '#f0b9a6', '#c9b6e6'], window: '#fff1d0', street: '#7f86ae', line: '#ffe9d0' },
  day: { sky: ['#3fa9f2', '#c9eeff'], walls: ['#8fb4f0', '#ffcb5e', '#ff9d80'], window: '#ffffff', street: '#6f7aa8', line: '#ffffff' },
  golden: { sky: ['#ef7f55', '#ffdf86'], walls: ['#c97f8c', '#e8984d', '#a86f9c'], window: '#fff0a8', street: '#8b6a86', line: '#ffe3a4' },
  night: { sky: ['#0f1747', '#3b4298'], walls: ['#2b3576', '#3a2f6e', '#24406f'], window: '#ffd65a', street: '#262e5e', line: '#8f9ae0' },
};

/** Height, width and place of what stands along the street (of a picture 160 by 90). */
const TOWERS = [
  { x: 2, w: 21, y: 26, wall: 0 },
  { x: 25, w: 17, y: 41, wall: 1 },
  { x: 41, w: 13, y: 52, wall: 2 },
  { x: 106, w: 13, y: 50, wall: 0 },
  { x: 118, w: 19, y: 36, wall: 2 },
  { x: 137, w: 21, y: 18, wall: 1 },
] as const;

/** The car, pleased to be in it. */
const waver = (): Part[] => {
  const hand = (x: number, y: number, turn: number, flip: boolean) => moved(gloveParts('open'), { x: x - 50, y: y - 92, turn, scale: 0.42, flip }, 50, 92);
  return [part(tube('M16 58Q-8 50 0 24', 9, HOSE), tube('M84 58Q108 50 100 24', 9, HOSE)), ...hand(0, 24, -12, true), ...hand(100, 24, 12, false), ...carFront()];
};

function street(ctx: Ctx, hour: Hour): void {
  const c = SKIES[hour];
  const sky = ctx.createLinearGradient(0, 0, 0, 78);
  sky.addColorStop(0, c.sky[0]);
  sky.addColorStop(1, c.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(-80, 0, 320, 90);
  if (hour === 'night') {
    paintAt(ctx, moonFace(), 92, 19, 25, { ink: 3.4 });
    ctx.fillStyle = '#fff4db';
    for (let i = 0; i < 16; i++) ctx.fillRect((i * 47) % 160, 4 + ((i * 29) % 34), 1.3, 1.3);
  } else {
    const [x, y, r] = hour === 'morning' ? [66, 45, 8] : hour === 'day' ? [84, 15, 8.5] : [94, 46, 14];
    ctx.fillStyle = 'rgba(255,250,215,.34)';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.75, 0, 7);
    ctx.fill();
    ctx.fillStyle = hour === 'golden' ? '#fff3b4' : '#fffbe4';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  }
  ctx.save();
  // From the grid of the drawing kit (100) to this picture (160 by 90).
  const wall: Part[] = [];
  for (const t of TOWERS) {
    wall.push(part(area(box(t.x, t.y, t.w, 90 - t.y, 1.5), c.walls[t.wall])));
    let d = '';
    for (let y = t.y + 5; y < 72; y += 7) for (let x = t.x + 3.4; x < t.x + t.w - 3; x += 5) d += box(x, y, 2.6, 3.6);
    wall.push(marks(area(d, c.window)));
  }
  paint(ctx, wall, { ink: 1.5 });
  // It is a small planet.
  paint(ctx, [part(area(disc(80, 268, 197), c.street))], { ink: 1.5 });
  ctx.beginPath();
  ctx.arc(80, 268, 188, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
  ctx.setLineDash([9, 7]);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = c.line;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  paintAt(ctx, waver(), 80, 56, 62, { ink: 4 });
}

/** The street and the car at an hour, filling `w` by `h`; `cycle` is a bit of each. */
export function drawScene(ctx: Ctx, w: number, h: number, hour: TimeOfDay): void {
  ctx.save();
  const k = Math.max(w / 160, h / 90);
  ctx.translate((w - 160 * k) / 2, (h - 90 * k) / 2);
  ctx.scale(k, k);
  if (hour !== 'cycle') street(ctx, hour);
  else {
    const all: Hour[] = ['morning', 'day', 'golden', 'night'];
    all.forEach((one, i) => {
      ctx.save();
      ctx.beginPath();
      // Four slices, leaning like the hands of a clock that is late.
      const x = (n: number) => (n === 0 ? -20 : n === 4 ? 190 : 40 * n);
      ctx.moveTo(x(i) + 9, 0);
      ctx.lineTo(x(i + 1) + 9, 0);
      ctx.lineTo(x(i + 1) - 9, 90);
      ctx.lineTo(x(i) - 9, 90);
      ctx.clip();
      street(ctx, one);
      ctx.restore();
    });
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      ctx.moveTo(40 * i + 9, 0);
      ctx.lineTo(40 * i - 9, 90);
    }
    ctx.stroke();
  }
  ctx.restore();
}

const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 1 inside a printer's dot, for that much ink. */
function dot(x: number, y: number, angle: number, size: number, ink: number): number {
  const c = Math.cos(angle), s = Math.sin(angle);
  const u = (c * x - s * y) / size, v = (s * x + c * y) / size;
  const r = Math.sqrt(clamp(ink)) * 0.72;
  const d = Math.hypot(u - Math.floor(u) - 0.5, v - Math.floor(v) - 0.5);
  return clamp((r - d) * size + 0.5);
}

/** What a filter makes of a small picture (RGBA bytes, in place). */
export function applyFilter(px: Uint8ClampedArray, w: number, h: number, filter: PhotoFilter): void {
  if (filter === 'none') return;
  const was = filter === 'toy' || filter === 'dream' || filter === 'vhs' ? px.slice() : px;
  const at = (x: number, y: number, ch: number) => was[(Math.min(h - 1, Math.max(0, y | 0)) * w + Math.min(w - 1, Math.max(0, x | 0))) * 4 + ch] / 255;
  /** Seven samples of a soft copy. */
  const soft = (x: number, y: number, ch: number, r: number) =>
    (at(x, y, ch) + at(x - r, y, ch) + at(x + r, y, ch) + at(x, y - r, ch) + at(x, y + r, ch) + at(x - r * 0.7, y - r * 0.7, ch) + at(x + r * 0.7, y + r * 0.7, ch)) / 7;
  const out = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
      const l = 0.3 * r + 0.59 * g + 0.11 * b;
      // How far from the middle, 0 … about 0.7.
      const off = Math.hypot((x / w - 0.5) * 1.1, y / h - 0.5);
      switch (filter) {
        case 'advert':
          r = l + (r - l) * 1.35 + 0.05;
          g = l + (g - l) * 1.35 + 0.03;
          b = l + (b - l) * 1.35;
          break;
        case 'comic': {
          for (let c = 0; c < 3; c++) {
            const v = clamp(l + ((c === 0 ? r : c === 1 ? g : b) - l) * 1.6) * 3.999;
            const whole = Math.floor(v);
            out[c] = (whole + 1 - dot(x, y, 0.6, 5, 1 - (v - whole))) / 4 + 0.08;
          }
          [r, g, b] = out;
          break;
        }
        case 'noir': {
          let n = clamp((0.42 * r + 0.46 * g + 0.12 * b - 0.1) * 1.15);
          n = n * n * (3 - 2 * n) * (1 - 0.75 * clamp((off - 0.25) / 0.5));
          r = n;
          g = n * 0.985;
          b = n * 0.955;
          break;
        }
        case 'postcard': {
          const e = Math.min(x, y, w - 1 - x, h - 1 - y) / h;
          if (e < 0.05) [r, g, b] = [0.965, 0.94, 0.88];
          else {
            r = Math.pow(0.15 + (l + (r - l) * 1.1) * 0.85, 0.88);
            g = 0.13 + (l + (g - l) * 1.1) * 0.8;
            b = 0.17 + (l + (b - l) * 1.1) * 0.62;
          }
          break;
        }
        case 'newspaper': {
          const n = clamp((l - 0.06) / 0.86);
          const ink = dot(x, y, 0.785, 4.6, 1 - n * n * (3 - 2 * n)) * 0.92;
          r = 0.9 + (0.13 - 0.9) * ink;
          g = 0.87 + (0.125 - 0.87) * ink;
          b = 0.79 + (0.14 - 0.79) * ink;
          break;
        }
        case 'toy': {
          const far = Math.max(0, Math.abs(y / h - 0.62) - 0.2) * h * 0.11;
          for (let c = 0; c < 3; c++) out[c] = far > 0.4 ? soft(x, y, c, far) : at(x, y, c);
          const m = 0.3 * out[0] + 0.59 * out[1] + 0.11 * out[2];
          for (let c = 0; c < 3; c++) out[c] = m + (out[c] - m) * 1.55 + 0.05;
          [r, g, b] = out;
          break;
        }
        case 'dream': {
          const wash = clamp((off - 0.22) / 0.42) * 0.75;
          for (let c = 0; c < 3; c++) {
            const v = 1 - (1 - at(x, y, c)) * (1 - soft(x, y, c, h * 0.05) * 0.6);
            out[c] = v + ([1, 0.92, 0.985][c] - v) * wash;
          }
          [r, g, b] = out;
          break;
        }
        case 'vhs': {
          const wave = y > h * 0.88 ? Math.sin(y * 1.7) * w * 0.05 : 0;
          const m = 0.3 * at(x - wave, y, 0) + 0.59 * at(x - wave, y, 1) + 0.11 * at(x - wave, y, 2);
          const late = w * 0.022;
          const line = y % 3 === 0 ? 0.86 : 1.02;
          r = (m + (at(x - wave - late, y, 0) - m) * 1.1) * 0.9 * line + 0.07;
          g = (m + (at(x - wave, y, 1) - m) * 0.9) * 0.92 * line + 0.05;
          b = (m + (at(x - wave + late, y, 2) - m) * 1.1) * 0.95 * line + 0.09;
          if (y > h * 0.93 && (x * 7 + y * 13) % 11 < 4) r = g = b = 0.9;
          break;
        }
      }
      px[i] = r * 255;
      px[i + 1] = g * 255;
      px[i + 2] = b * 255;
    }
  }
}

/** A sample: that hour, through that filter. */
export function drawSample(ctx: Ctx, w: number, h: number, hour: TimeOfDay, filter: PhotoFilter): void {
  drawScene(ctx, w, h, hour);
  if (filter === 'none') return;
  const img = ctx.getImageData(0, 0, w, h);
  applyFilter(img.data, w, h, filter);
  ctx.putImageData(img, 0, 0);
}

/** The pictures on photo mode's five tools. */
export const TOOL_ART = {
  lens: (): Part[] => [
    part(area(disc(50, 50, 40), '#2b3a86')),
    fine(area(disc(50, 50, 28), '#6cc6ff')),
    fine(area(disc(50, 50, 13), INK)),
    marks(area(disc(39, 38, 7), '#ffffff'), area(disc(61, 63, 4), '#bfe8ff')),
  ],
  filter: (): Part[] => [
    part(area(disc(37, 38, 25), '#ff6b57')),
    part(area(disc(64, 41, 25), '#ffcf3f')),
    part(area(disc(49, 65, 25), '#19c6b5')),
  ],
  frame: (): Part[] => [
    part(area(box(16, 10, 68, 80, 6), '#ffffff')),
    fine(area(box(25, 19, 50, 47, 2), '#6cc6ff')),
    marks(area('M25 66L43 42L55 57L63 48L75 66Z', '#0b8f83'), area(disc(63, 31, 6), '#ffcf3f'), tube('M34 78H66', 4, '#c3cbe6')),
  ],
  pose: (): Part[] => gloveParts('peace'),
  time: (): Part[] => [
    part(area(disc(50, 50, 40), '#ffcf3f')),
    marks(area('M50 10A40 40 0 0 1 50 90Z', '#2b3a86'), area(star(69, 37, 9, 4), '#fff4db'), area(disc(66, 62, 3.4), '#fff4db')),
    fine(tube('M50 50V26M50 50L34 60', 4.5, INK)),
  ],
} satisfies Record<string, () => Part[]>;
export type Tool = keyof typeof TOOL_ART;
