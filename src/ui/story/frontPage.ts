/**
 * The front page of *The Handover*, flat: its name, the headline, the photograph, and what else there is
 * today. The end of a mission has it spin in and get stamped (`newspaper.ts`); the album has kept a piece
 * of it and opens the same page again (`meta/scraps.ts`). Laid out in em, whose size the screen decides.
 */
import { paintAt, type Ctx } from '../art/canvas';
import { sleepingCat } from '../art/menuArt';
import { camera } from '../art/props';
import { ASLEEP, CAPTIONS, EARS, pickFiller, sumOf, type FillerItem } from '../copy/paper';
import { h } from '../dom';
import { fitText, linesAt, measureType } from '../fit';
import { formatCount } from '../format';

/** The page, in em. */
export const PAGE = { w: 58, h: 37 };
/** Room beside it for what is said about it: buttons, and what is new in the garage. */
export const MARGIN = 14;
const WORDS_W = PAGE.w - 4;
/** The column beside the photograph (`.np__col`, in em): how wide its text is, and what an item takes up. */
const NEWS = { w: 14.6, type: 1.16, line: 1.485, head: 2.133, between: 1.72, most: 3 };
/** How far down the list to look for one that still fits: any further, and the shortest would be in every paper. */
const LOOK = 12;
/** Numbers of the paper that came out before anybody had arms. */
const BEFORE = 4010;

/** A picture that is there to be drawn. */
export type Picture = HTMLCanvasElement | HTMLImageElement;

export interface FrontPage {
  /** Which front page about the car it is, from 1. */
  number: number;
  headline: string;
  subhead: string;
  /** At the right under the name: what it is about, or what has become of it. */
  note: string;
  photo: Picture | null;
}

export const issue = (number: number): string => `No. ${formatCount(BEFORE + Math.max(1, number))}`;

/** The em at which the page, and what stands beside it, fills the screen (px). */
export function pageEm(v: { w: number; h: number; left: number; right: number }): number {
  const w = v.w - v.left - v.right;
  return Math.min(24, (v.h - 14) / (PAGE.h + 0.6), (w - 24) / (PAGE.w + MARGIN + 1));
}

/** What else there is today: as many of this page's items as the column has the height for (em). */
export function otherNews(key: string, high: number): FillerItem[] {
  const measure = measureType(700);
  const list = pickFiller(key, 0, LOOK).map((item) => ({ item, takes: NEWS.head + linesAt(item.body, NEWS.w / NEWS.type, measure) * NEWS.line }));
  // The first leaves room for a second, if any of them does.
  const first = list.find((i) => i.takes <= high / 2) ?? list.reduce((a, b) => (b.takes < a.takes ? b : a));
  const out = [first.item];
  let left = high - first.takes;
  for (const i of list) {
    if (out.length === NEWS.most) break;
    if (i === first || i.takes + NEWS.between > left) continue;
    left -= i.takes + NEWS.between;
    out.push(i.item);
  }
  return out;
}

/** The same page every time it is opened: everything on it goes by the headline. */
export function frontPage(p: FrontPage): HTMLElement {
  const n = sumOf(p.headline);
  const ears = EARS[n % EARS.length];
  const head = fitText(p.headline.toUpperCase(), { w: WORDS_W, h: 7.9 }, { max: 5.8, min: 2, leading: 0.98, lines: 2 }, measureType(900));
  const title = h('h1', { class: 'np__head' }, ...head.lines.map((l) => h('span', null, l)));
  title.style.fontSize = `${head.size.toFixed(2)}em`;
  // What the masthead, the headline and the line under it leave.
  const under = linesAt(p.subhead, WORDS_W / 1.62, measureType(700));
  const cols = PAGE.h - 11.24 - head.size * (0.16 + head.lines.length * 0.98) - 1.86 * under;
  return h(
    'div',
    { class: 'np__paper' },
    h('div', { class: 'np__mast' }, h('p', { class: 'np__ear' }, ears[0]), h('div', { class: 'np__name' }, 'The Handover'), h('p', { class: 'np__ear' }, ears[1])),
    h('div', { class: 'np__date' }, h('span', null, issue(p.number)), h('span', null, 'Special edition'), h('span', null, p.note)),
    title,
    h('p', { class: 'np__sub' }, p.subhead),
    h(
      'div',
      { class: 'np__cols' },
      h('figure', null, h('div', { class: 'np__photo' }, newsprint(p.photo, 36, cols - 1.6)), h('figcaption', null, p.photo ? CAPTIONS[(n >> 2) % CAPTIONS.length] : ASLEEP)),
      h('div', { class: 'np__col' }, ...otherNews(p.headline, cols).map((i) => h('div', { class: 'np__item' }, h('h2', null, i.head), h('p', null, i.body)))),
    ),
  );
}

/** A photograph cropped to its box (em) and printed: warm, and made of dots when looked at closely. Without one, who was to take it. */
export function newsprint(photo: Picture | null, wEm: number, hEm: number, px = 18): HTMLCanvasElement {
  const c = h('canvas', { width: Math.round(wEm * px), height: Math.round(hEm * px) });
  print(c, photo);
  // The graphics card may go while it is being read, and the print with it. A photograph fresh from the camera went the
  // same way (render/canvases.ts), and there is only its photographer to show; one out of the album did not.
  c.addEventListener('contextrestored', () => print(c, photo instanceof HTMLImageElement ? photo : null));
  return c;
}

function print(c: HTMLCanvasElement, photo: Picture | null): void {
  const g = c.getContext('2d');
  if (!g) return;
  const { width: W, height: H } = c;
  const [w, hh] = photo instanceof HTMLImageElement ? [photo.naturalWidth, photo.naturalHeight] : [photo?.width ?? 0, photo?.height ?? 0];
  if (photo && w > 0) {
    const k = Math.max(W / w, H / hh);
    g.drawImage(photo, (W - w * k) / 2, (H - hh * k) / 2, w * k, hh * k);
  } else asleep(g, W, H);
  g.globalCompositeOperation = 'soft-light';
  g.fillStyle = 'rgba(255, 214, 150, .5)';
  g.fillRect(0, 0, W, H);
  const dot = document.createElement('canvas');
  dot.width = dot.height = 6;
  const d = dot.getContext('2d');
  if (d) {
    d.fillStyle = 'rgba(20, 24, 60, .34)';
    for (const [x, y] of [[1.5, 1.5], [4.5, 4.5]]) {
      d.beginPath();
      d.arc(x, y, 1.05, 0, Math.PI * 2);
      d.fill();
    }
    const pattern = g.createPattern(dot, 'repeat');
    if (pattern) {
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = pattern;
      g.fillRect(0, 0, W, H);
    }
  }
}

/** Our photographer, on the job. */
function asleep(g: Ctx, W: number, H: number): void {
  g.fillStyle = '#d6c7a0';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#b9a87c';
  g.fillRect(0, H * 0.8, W, H * 0.2);
  const s = Math.min(W * 0.44, H * 0.74);
  g.fillStyle = 'rgba(70, 50, 20, .3)';
  g.beginPath();
  g.ellipse(W * 0.5, H * 0.87, s * 0.56, s * 0.08, 0, 0, 7);
  g.fill();
  paintAt(g, camera(), W * 0.5, H * 0.87 - s * 0.36, s, { ink: 4.6 });
  paintAt(g, sleepingCat(), W * 0.5, H * 0.87 - s * 0.94, s * 0.78, { ink: 5 });
  g.fillStyle = '#0b1030';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [i, k] of [0.13, 0.17, 0.22].entries()) {
    g.font = `900 ${(s * k).toFixed(1)}px Handover, sans-serif`;
    g.fillText('Z', W * 0.5 - s * (0.5 + i * 0.17), H * 0.87 - s * (0.98 + i * 0.1 + i * i * 0.02));
  }
}
