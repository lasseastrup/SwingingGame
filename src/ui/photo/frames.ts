/**
 * What a photograph is put into: a polaroid, a postcard, the front page, an advert, a wanted poster, a
 * handful of stickers. One function for both the viewfinder (on a transparent canvas over the game) and
 * the finished picture (over the photograph itself), so that they cannot differ.
 *
 * It paints on whatever transform the canvas has; inside, a picture is 1000 high and as wide as it is.
 */
import type { PhotoFrame } from '../../contracts/meta';
import { face, paintAt, paintWord, pathOf, type Ctx } from '../art/canvas';
import { gloveParts } from '../art/glove';
import { INK, area, part, star, type Part } from '../art/ink';
import { bolt, cat, cow, heart, moonFace, pizzaSlice, topHat } from '../art/props';
import { CAPTIONS, EARS, pickFiller } from '../copy/paper';
import { FRAME_COPY as COPY } from '../copy/photo';
import { layoutWord, PAINTS } from '../lettering/word';

export interface PhotoInfo {
  /** "CAR WITH ARMS?" */
  title: string;
  /** A headline. */
  line: string;
  date: string;
}
interface Window {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the pictures say when nobody has anything better. */
export const PHOTO_INFO: Readonly<PhotoInfo> = Object.freeze({ title: 'CAR WITH ARMS?', line: 'CAR SEEN AGAIN', date: 'TODAY' });

export function drawPhotoFrame(ctx: Ctx, width: number, height: number, frame: PhotoFrame, info: PhotoInfo): void {
  if (frame === 'none' || width <= 0 || height <= 0) return;
  // Drawn for a wide picture; on a narrower one everything is as much smaller.
  const k = Math.min(height, (width * 9) / 16) / 1000;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.scale(k, k);
  ctx.lineCap = ctx.lineJoin = 'round';
  FRAMES[frame](ctx, width / k, height / k, info);
  ctx.restore();
}

/** Where the picture shows through, for a frame that covers a good part of it: 0 … 1 of its width and height. */
export const WINDOWS: Readonly<Partial<Record<PhotoFrame, (w: number, h: number) => Window>>> = Object.freeze({
  polaroid: (w, h) => ({ x: 52, y: 52, w: w - 104, h: h - 248 }),
  postcard: (w, h) => ({ x: 62, y: 62, w: w - 124, h: h - 124 }),
  frontpage: (w, h) => ({ x: 300, y: 208, w: w - 600, h: h - 412 }),
  wanted: (w, h) => ({ x: w / 2 - 500, y: 214, w: 1000, h: h - 450 }),
});

type Drawer = (ctx: Ctx, w: number, h: number, info: PhotoInfo) => void;

const FRAMES: Record<Exclude<PhotoFrame, 'none'>, Drawer> = { polaroid, postcard, frontpage, advert, wanted, stickers };

// ------------------------------------------------------------------------------------ The tools

/** A steady number in 0 … 1 for each `i`. */
const noise = (i: number, salt = 0): number => {
  const v = Math.sin(i * 12.9898 + salt * 78.233 + 1) * 43758.5453;
  return v - Math.floor(v);
};

function round(ctx: Ctx, { x, y, w, h }: Window, r: number): void {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Paper with a window in it, and the shade of its edge on the picture. */
function mount(ctx: Ctx, w: number, h: number, win: Window, r: number, paper: string | CanvasGradient): void {
  ctx.beginPath();
  round(ctx, win, r);
  ctx.strokeStyle = 'rgba(8,10,30,.3)';
  ctx.lineWidth = 16;
  ctx.stroke();
  ctx.beginPath();
  ctx.rect(-2, -2, w + 4, h + 4);
  round(ctx, win, r);
  ctx.fillStyle = paper;
  ctx.fill('evenodd');
}

function shaded(ctx: Ctx, h: number, top: string, bottom: string): CanvasGradient {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

interface PenOptions {
  colour: string;
  /** Of a letter 100 high. */
  pen?: number;
  align?: 'left' | 'center' | 'right';
  turn?: number;
  maxWidth?: number;
  /** 0 is print, 1 is somebody in a hurry. */
  hand?: number;
}
/** The big letters again, but with one stroke of a felt pen, by hand. */
function pen(ctx: Ctx, text: string, x: number, y: number, height: number, o: PenOptions): void {
  const width = o.pen ?? 12;
  const hand = o.hand ?? 1;
  const { letters, width: wide } = layoutWord(text.toUpperCase(), { pen: width, gap: 20, outline: 0, rim: 0, depth: 0 });
  const k = Math.min(height / 100, o.maxWidth ? o.maxWidth / (wide + width) : Infinity);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(((o.turn ?? 0) * Math.PI) / 180);
  ctx.transform(k, 0, -0.16 * hand * k, k, 0, 0);
  ctx.translate(o.align === 'left' ? width / 2 : o.align === 'right' ? -wide - width / 2 : -wide / 2, -50);
  ctx.strokeStyle = o.colour;
  ctx.lineWidth = width;
  letters.forEach((l, i) => {
    ctx.save();
    ctx.translate(l.x + l.glyph.w / 2, 50 + (noise(i, 2) - 0.5) * 11 * hand);
    ctx.rotate((noise(i, 5) - 0.5) * 0.13 * hand);
    const s = 1 + (noise(i, 9) - 0.5) * 0.12 * hand;
    ctx.scale(s, s);
    ctx.translate(-l.glyph.w / 2, -50);
    ctx.stroke(pathOf(l.glyph.d));
    ctx.restore();
  });
  ctx.restore();
}

interface TypeOptions {
  weight?: 700 | 900;
  align?: CanvasTextAlign;
  space?: number;
  turn?: number;
}
function type(ctx: Ctx, text: string, x: number, y: number, px: number, colour: string, o: TypeOptions = {}): void {
  ctx.save();
  ctx.translate(x, y);
  if (o.turn) ctx.rotate((o.turn * Math.PI) / 180);
  ctx.font = face(px, o.weight ?? 700);
  ctx.textAlign = o.align ?? 'center';
  ctx.textBaseline = 'middle';
  if (o.space && 'letterSpacing' in ctx) ctx.letterSpacing = `${o.space}px`;
  ctx.fillStyle = colour;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** Text in a column. Returns where the next thing goes. */
function column(ctx: Ctx, text: string, x: number, y: number, w: number, px: number, leading: number, colour: string, weight: 700 | 900 = 700): number {
  ctx.font = face(px, weight);
  let line = '';
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(longer).width > w) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  lines.push(line);
  for (const [i, l] of lines.entries()) type(ctx, l, x, y + (i + 0.5) * px * leading, px, colour, { align: 'left', weight });
  return y + lines.length * px * leading;
}

function rule(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, thick: number, colour: string): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineCap = 'butt';
  ctx.strokeStyle = colour;
  ctx.lineWidth = thick;
  ctx.stroke();
  ctx.lineCap = 'round';
}

// --------------------------------------------------------------------------------------- Frames

function polaroid(ctx: Ctx, w: number, h: number, info: PhotoInfo): void {
  mount(ctx, w, h, WINDOWS.polaroid!(w, h), 8, shaded(ctx, h, '#fffef8', '#efe8d8'));
  pen(ctx, info.title, w / 2 + 10, h - 106, 92, { colour: '#1d2c78', turn: -1.4, maxWidth: w - 620 });
  pen(ctx, info.date, w - 84, h - 66, 40, { colour: '#6d78b4', align: 'right', turn: -2 });
  // Somebody has drawn a heart, in one go.
  ctx.save();
  ctx.translate(150, h - 104);
  ctx.rotate(-0.2);
  ctx.strokeStyle = '#f4523c';
  ctx.lineWidth = 11;
  ctx.stroke(pathOf('M4 38C-22 16 -58 -4 -44 -32C-32 -54 -6 -44 2 -20C10 -46 42 -52 50 -28C58 0 22 20 -2 42'));
  ctx.restore();
  for (const [x, turn] of [[78, -39], [w - 78, 38]] as const) {
    ctx.save();
    ctx.translate(x, 58);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.fillStyle = 'rgba(255,207,63,.86)';
    ctx.beginPath();
    // Torn off, not cut.
    ctx.moveTo(-170, -34);
    ctx.lineTo(170, -34);
    for (let i = 0; i < 5; i++) ctx.lineTo(170 + (i % 2 ? 9 : 0), -34 + ((i + 0.5) * 68) / 5);
    ctx.lineTo(170, 34);
    ctx.lineTo(-170, 34);
    for (let i = 4; i >= 0; i--) ctx.lineTo(-170 - (i % 2 ? 9 : 0), -34 + ((i + 0.5) * 68) / 5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    ctx.fillRect(-170, -22, 340, 9);
    ctx.restore();
  }
}

function postcard(ctx: Ctx, w: number, h: number, info: PhotoInfo): void {
  const win = WINDOWS.postcard!(w, h);
  mount(ctx, w, h, win, 12, '#fffdf4');
  // By air.
  ctx.save();
  ctx.beginPath();
  ctx.rect(12, 12, w - 24, h - 24);
  ctx.rect(46, 46, w - 92, h - 92);
  ctx.clip('evenodd');
  const colours = ['#ff6b57', '#fffdf4', '#19c6b5', '#fffdf4'];
  for (let i = -20; i < w / 38 + 4; i++) {
    ctx.fillStyle = colours[((i % 4) + 4) % 4];
    ctx.beginPath();
    ctx.moveTo(i * 38, h);
    ctx.lineTo(i * 38 + 38, h);
    ctx.lineTo(i * 38 + 38 + h * 0.6, 0);
    ctx.lineTo(i * 38 + h * 0.6, 0);
    ctx.fill();
  }
  ctx.restore();

  paintWord(ctx, COPY.town, 112, 286, 158, { paint: PAINTS.mustard, jitter: 3, turn: -4, align: 'left', maxWidth: w * 0.56 });
  paintWord(ctx, COPY.greetings, 116, 158, 50, { paint: PAINTS.white, jitter: 2, turn: -4, align: 'left', maxWidth: w * 0.4 });

  stamp(ctx, w - 330, 110, 206, 246);
  postmark(ctx, w - 356, 326, info.date);

  // What was written on it, by somebody with a pen and one idea.
  ctx.save();
  ctx.translate(108, h - 196);
  ctx.rotate(-0.014);
  ctx.fillStyle = 'rgba(8,10,40,.28)';
  ctx.fillRect(7, 9, 800, 88);
  ctx.fillStyle = '#fffdf4';
  ctx.fillRect(0, 0, 800, 88);
  pen(ctx, COPY.wish, 400, 45, 42, { colour: '#1d2c78', maxWidth: 740 });
  ctx.restore();
}

/** A stamp, perforated: worth five. */
function stamp(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.045);
  const teeth = (n: number, dx: number, dy: number, turn: number) => {
    for (let i = 0; i < n; i++) ctx.arc(dx * (i + 0.5) + (dy ? 0 : 0), dy * (i + 0.5), Math.abs(dx || dy) * 0.3, turn, turn + Math.PI);
  };
  ctx.beginPath();
  // Each side a row of bumps.
  ctx.moveTo(0, 0);
  teeth(8, w / 8, 0, Math.PI);
  ctx.lineTo(w, 0);
  ctx.translate(w, 0);
  teeth(10, 0, h / 10, -Math.PI / 2);
  ctx.translate(-w, h);
  for (let i = 7; i >= 0; i--) ctx.arc((w / 8) * (i + 0.5), 0, (w / 8) * 0.3, 0, Math.PI);
  ctx.translate(0, -h);
  for (let i = 9; i >= 0; i--) ctx.arc(0, (h / 10) * (i + 0.5), (h / 10) * 0.3, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
  ctx.fillStyle = 'rgba(8,10,40,.3)';
  ctx.save();
  ctx.translate(6, 9);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fffdf4';
  ctx.fill();
  ctx.fillStyle = '#2b3a86';
  ctx.fillRect(17, 17, w - 34, h - 34);
  ctx.fillStyle = '#fff4db';
  for (let i = 0; i < 14; i++) ctx.fillRect(26 + noise(i, 1) * (w - 56), 26 + noise(i, 4) * (h - 110), 4, 4);
  paintAt(ctx, moonFace(), w / 2, h * 0.43, w * 0.66, { ink: 4 });
  type(ctx, '5', w - 44, h - 49, 58, '#ffcf3f', { weight: 900 });
  type(ctx, COPY.post, 26, h - 34, 15.5, '#fff4db', { weight: 900, align: 'left' });
  ctx.restore();
}

function postmark(ctx: Ctx, x: number, y: number, date: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.2);
  // Ink on a dark picture would be gone: it has a pale one under it.
  for (const [colour, thick] of [['rgba(255,253,244,.62)', 12], ['rgba(16,20,60,.85)', 6]] as const) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = thick;
    ctx.beginPath();
    for (const r of [92, 58]) {
      ctx.moveTo(r, 0);
      ctx.arc(0, 0, r, 0, 7);
    }
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k <= 19; k++) {
        const px = -108 - k * 11;
        const py = -48 + i * 32 + 9 * Math.sin(k * 0.9);
        if (k) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
    }
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 89, 0, 7);
  ctx.fillStyle = 'rgba(255,253,244,.5)';
  ctx.fill();
  const round = 'HANDOVER · HANDOVER · ';
  for (let i = 0; i < round.length; i++) {
    ctx.save();
    ctx.rotate((i / round.length) * Math.PI * 2);
    type(ctx, round[i], 0, -76, 22, 'rgba(16,20,60,.85)', { weight: 900 });
    ctx.restore();
  }
  type(ctx, date, 0, 1, Math.min(30, 190 / Math.max(4, date.length)), 'rgba(16,20,60,.88)', { weight: 900 });
  ctx.restore();
}

function frontpage(ctx: Ctx, w: number, h: number, info: PhotoInfo): void {
  const ink = '#1a1d38';
  const soft = '#565b7c';
  const win = WINDOWS.frontpage!(w, h);
  mount(ctx, w, h, win, 0, shaded(ctx, h, '#f8efda', '#ece0c4'));
  ctx.strokeStyle = ink;
  ctx.lineWidth = 6;
  ctx.strokeRect(win.x, win.y, win.w, win.h);

  type(ctx, COPY.paper, w / 2, 82, 150, ink, { weight: 900 });
  const [a, b] = EARS[info.title.length % EARS.length];
  for (const [x, text] of [[44, a], [w - 288, b]] as const) {
    ctx.beginPath();
    round(ctx, { x, y: 32, w: 244, h: 96 }, 9);
    ctx.lineWidth = 4;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.font = face(24, 900);
    const words = text.split(' ');
    const lines = [''];
    for (const word of words) {
      const longer = `${lines[lines.length - 1]} ${word}`.trim();
      if (ctx.measureText(longer).width > 214 && lines[lines.length - 1]) lines.push(word);
      else lines[lines.length - 1] = longer;
    }
    lines.forEach((l, i) => type(ctx, l, x + 122, 81 + (i - (lines.length - 1) / 2) * 28, 24, ink, { weight: 900 }));
  }
  rule(ctx, 40, 156, w - 40, 156, 9, ink);
  type(ctx, 'No. 4,011', 44, 178, 21, ink, { weight: 900, align: 'left' });
  type(ctx, 'Special edition', w / 2, 178, 21, ink, { weight: 900 });
  type(ctx, info.date, w - 44, 178, 21, ink, { weight: 900, align: 'right' });
  rule(ctx, 40, 195, w - 40, 195, 3, ink);

  // Two columns of other news, as many items as there is room for.
  const items = pickFiller(info.line, 0, 6);
  for (const [side, x] of [[0, 44], [1, w - 276]] as const) {
    let y = 210;
    for (let i = side; i < items.length; i += 2) {
      const { head, body } = items[i];
      const tall = 44 * (head.length > 15 ? 2 : 1) + Math.ceil(body.length / 20) * 29 + 40;
      if (y + tall > win.y + win.h + 28) break;
      y = column(ctx, head, x, y, 232, 37, 1.04, ink, 900) + 6;
      y = column(ctx, body, x, y, 232, 22, 1.28, '#34395e') + 17;
      rule(ctx, x, y, x + 232, y, 2.5, '#9d9478');
      y += 14;
    }
  }
  type(ctx, CAPTIONS[(info.line.length * 3) % CAPTIONS.length], w / 2, win.y + win.h + 24, 21, soft);

  // The headline has the rest of the page.
  const text = info.line.toUpperCase();
  ctx.font = face(100, 900);
  const size = Math.min(142, ((w - 90) / ctx.measureText(text).width) * 100);
  type(ctx, text, w / 2, h - 88 + (142 - size) * 0.08, size, ink, { weight: 900 });
  rule(ctx, 40, h - 16, w - 40, h - 16, 5, ink);
}

function advert(ctx: Ctx, w: number, h: number, info: PhotoInfo): void {
  const dark = ctx.createLinearGradient(0, h - 520, 0, h);
  dark.addColorStop(0, 'rgba(9,13,40,0)');
  dark.addColorStop(0.55, 'rgba(9,13,40,.62)');
  dark.addColorStop(1, 'rgba(9,13,40,.95)');
  ctx.fillStyle = dark;
  ctx.fillRect(0, h - 520, w, 520);

  // The name as the logo has it, when it is that kind of name.
  const named = /^(.+? WITH) (.+)$/.exec(info.title.toUpperCase());
  if (named) paintWord(ctx, named[1], 74, h - 356, 64, { paint: PAINTS.teal, jitter: 2, align: 'left' });
  paintWord(ctx, named ? named[2] : info.title.toUpperCase(), 66, h - 214, 122, { paint: PAINTS.orange, jitter: 3, align: 'left', maxWidth: w * 0.56 });

  type(ctx, COPY.maker, w - 92, h - 208, 58, '#ffffff', { weight: 900, align: 'right', space: 4 });
  type(ctx, COPY.slogan, w - 92, h - 154, 32, '#c7d0f5', { align: 'right' });
  type(ctx, COPY.fine[0], w / 2, h - 60, 21, '#c7d0f5');
  type(ctx, COPY.fine[1], w / 2, h - 32, 21, '#c7d0f5');

  ctx.save();
  ctx.translate(w - 214, 214);
  ctx.rotate(0.2);
  const burst: Part[] = [part(area(star(50, 50, 49, 40, 18), '#ff6b57'))];
  paintAt(ctx, burst, 0, 0, 356, { ink: 2.6, rim: 3 });
  type(ctx, COPY.burst[0], 0, -66, 60, '#ffffff', { weight: 900 });
  type(ctx, COPY.burst[1], 0, 0, 54, '#ffffff', { weight: 900 });
  type(ctx, COPY.burst[2], 0, 56, 34, INK, { weight: 900 });
  ctx.restore();
}

function wanted(ctx: Ctx, w: number, h: number, info: PhotoInfo): void {
  const brown = '#4a240f';
  const win = WINDOWS.wanted!(w, h);
  mount(ctx, w, h, win, 0, shaded(ctx, h, '#f0d9a4', '#dcb975'));
  // The sun and the rain have been at it, from the edges.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  round(ctx, win, 0);
  ctx.clip('evenodd');
  const burnt = ctx.createRadialGradient(w / 2, h / 2, h * 0.5, w / 2, h / 2, w * 0.62);
  burnt.addColorStop(0, 'rgba(120,64,16,0)');
  burnt.addColorStop(1, 'rgba(120,64,16,.55)');
  ctx.fillStyle = burnt;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(110,62,20,.2)';
  for (let i = 0; i < 90; i++) {
    ctx.beginPath();
    ctx.arc(noise(i, 1) * w, noise(i, 2) * h, 1.5 + noise(i, 3) * 4.5, 0, 7);
    ctx.fill();
  }
  // Torn, with the fence showing behind it.
  ctx.fillStyle = '#57361b';
  ctx.beginPath();
  ctx.rect(-4, -4, w + 8, h + 8);
  const along = (n: number, at: (t: number, d: number) => [number, number], salt: number) => {
    for (let i = 0; i <= n; i++) {
      const [x, y] = at(i / n, 7 + noise(i, salt) * 17);
      if (i === 0 && salt === 11) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  };
  along(46, (t, d) => [12 + t * (w - 24), d], 11);
  along(26, (t, d) => [w - d, 12 + t * (h - 24)], 12);
  along(46, (t, d) => [w - 12 - t * (w - 24), h - d], 13);
  along(26, (t, d) => [d, h - 12 - t * (h - 24)], 14);
  ctx.closePath();
  ctx.fill('evenodd');
  ctx.restore();

  ctx.strokeStyle = brown;
  ctx.lineWidth = 11;
  ctx.strokeRect(win.x - 5, win.y - 5, win.w + 10, win.h + 10);
  ctx.lineWidth = 4;
  ctx.strokeRect(win.x - 20, win.y - 20, win.w + 40, win.h + 40);
  pen(ctx, COPY.wanted, w / 2, 82, 86, { colour: brown, pen: 36, hand: 0 });
  type(ctx, COPY.crime, w / 2, 173, 32, brown, { weight: 900, space: 5 });
  type(ctx, `“${info.title}”`, w / 2, win.y + win.h + 45, 35, brown, { weight: 900 });
  pen(ctx, COPY.reward, w / 2, h - 125, 60, { colour: '#8f2415', pen: 27, hand: 0, maxWidth: w - 420 });
  type(ctx, COPY.approach, w / 2, h - 58, 28, brown);
  for (const side of [-1, 1]) paintAt(ctx, gloveParts('point'), w / 2 + side * (win.w / 2 + 178), h * 0.49, 250, { ink: 4.6, turn: -side * 86, flip: side > 0 });
  for (const [x, y] of [[66, 66], [w - 66, 66], [66, h - 66], [w - 66, h - 66]]) {
    ctx.fillStyle = 'rgba(50,25,5,.4)';
    ctx.beginPath();
    ctx.ellipse(x + 8, y + 11, 21, 19, 0, 0, 7);
    ctx.fill();
    const nail = ctx.createRadialGradient(x - 6, y - 7, 2, x, y, 20);
    nail.addColorStop(0, '#f4f6ff');
    nail.addColorStop(1, '#6d748f');
    ctx.fillStyle = nail;
    ctx.beginPath();
    ctx.arc(x, y, 19, 0, 7);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.stroke();
  }
}

function stickers(ctx: Ctx, w: number, h: number): void {
  const put = (parts: Part[], x: number, y: number, size: number, turn: number, flip = false) => {
    // A sticker casts a little shadow, even a small one.
    ctx.save();
    ctx.globalAlpha = 0.28;
    paintAt(ctx, parts, x + 7, y + 11, size, { ink: 4.6, rim: 5, rimColour: INK, flat: INK, turn, flip });
    ctx.restore();
    paintAt(ctx, parts, x, y, size, { ink: 4.6, rim: 5, turn, flip });
  };
  const sun: Part[] = [part(area(star(50, 50, 44, 21, 5), '#ffcf3f'))];
  put(cow(), 176, h - 170, 262, 9);
  put(gloveParts('peace'), 130, 150, 250, -20);
  put(sun, 330, 92, 176, 12);
  put(pizzaSlice(), 92, h * 0.47, 196, -14);
  put(topHat(), w - 122, h * 0.45, 216, 12);
  put(heart(), w - 330, h - 92, 150, -12);
  put(moonFace(), w - 150, h - 152, 262, -10);
  put(bolt(), 402, h - 88, 158, -16);
  put(cat(), w * 0.5 + 250, h - 74, 176, 5);
  paintWord(ctx, 'BOING!', w - 268, 128, 88, { paint: PAINTS.coral, jitter: 5, turn: 7 });
  paintWord(ctx, 'HONK', w * 0.42, h - 82, 72, { paint: PAINTS.teal, jitter: 4, turn: -5 });
}
