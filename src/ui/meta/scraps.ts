/**
 * What is taped into the album besides stickers: front pages about the car, torn out of *The Handover*,
 * and the player's own photographs. On the page they are pieces of paper; held up close, a cutting is the
 * whole front page again and a photograph is a print with everything one can do with it.
 */
import type { ClippingView, PhotoView } from '../../contracts/meta';
import { CUTTINGS, SNAPS } from '../copy/album';
import { ASLEEP } from '../copy/paper';
import { blocking, h } from '../dom';
import { fitText, measureType } from '../fit';
import { handwriting } from '../lettering/hand';
import { play } from '../motion';
import { printSheet } from '../photo/print';
import { frontPage, issue, newsprint } from '../story/frontPage';
import { CUTTING, SNAP, cuttingAt, snapAt, tornPath, type Taped } from './albumPages';

/** Units of the drawings to an em. */
const K = 10;

const place = (el: HTMLElement, at: Taped, size: { w: number; h: number }) => {
  el.style.cssText = `left:${at.x.toFixed(2)}em;top:${at.y.toFixed(2)}em;width:${size.w}em;height:${size.h}em;rotate:${at.turn.toFixed(2)}deg`;
};

/** A strip off the roll, torn at both ends. `w` by `h` in em. */
function tape(w: number, height: number, colour: string, seed: number): string {
  const [W, H] = [w * K, height * K];
  const teeth = (x: number, out: number) => Array.from({ length: 7 }, (_, i) => `${(x + (i % 2 ? out : 0)).toFixed(1)} ${((i / 6) * H).toFixed(1)}`);
  const right = teeth(W - 3, 3);
  const left = teeth(3, -3).reverse();
  return `<svg class="tp" viewBox="0 0 ${W} ${H}" style="width:${w}em;height:${height}em" aria-hidden="true"><path d="M${left[left.length - 1]}L${right.join('L')}L${left.join('L')}Z" fill="${colour}"/><path d="M4 ${(H * (0.2 + (seed % 3) * 0.06)).toFixed(1)}H${W - 4}" stroke="#fff" stroke-opacity=".34" stroke-width="${(H * 0.14).toFixed(1)}"/></svg>`;
}

/** Bent wire, over the edge of the paper. */
const CLIP =
  '<svg class="tp tp--clip" viewBox="0 0 34 84" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M24 24V62A8 8 0 0 1 8 62V16A6.5 6.5 0 0 1 21 16V56" stroke="#0b1030" stroke-width="7.6"/><path d="M24 24V62A8 8 0 0 1 8 62V16A6.5 6.5 0 0 1 21 16V56" stroke="#19c6b5" stroke-width="3.8"/><path d="M7 20V50" stroke="#a9fff4" stroke-width="1.4"/></g></svg>';

const TAPES = ['rgba(255, 207, 63, .84)', 'rgba(25, 198, 181, .74)', 'rgba(255, 158, 196, .84)'];

/** How the `n`th thing is held on to the page: a strip across a corner or two, one on top, or a clip. */
function fasten(el: HTMLElement, n: number, kind: 'cutting' | 'snap'): void {
  const colour = TAPES[(n * 2 + 1) % TAPES.length];
  const on = (markup: string, left: string, top: string, turn: number) => {
    const s = h('span', { class: 'tp__at', style: `left:${left};top:${top};rotate:${turn}deg` });
    s.innerHTML = markup;
    el.append(s);
  };
  const lean = ((n * 37) % 9) - 4;
  if (kind === 'snap') on(tape(4.6, 1.5, colour, n), '50%', '-.1em', lean * 1.6);
  // Where the name of the paper has ended and its number has not begun.
  else if (n % 3 === 1) on(CLIP, '63%', '.5em', lean);
  else if (n % 3 === 0) {
    on(tape(4.4, 1.6, colour, n), '.2em', '1.75em', -44 + lean);
    on(tape(4.6, 1.6, colour, n + 1), 'calc(100% - .8em)', 'calc(100% - 1em)', -43 - lean);
  } else on(tape(6.4, 1.7, colour, n), '52%', '.2em', lean);
}

/** The paper itself: what tore, and inside that what was printed. */
function torn(seed: number): string {
  const [w, height] = [CUTTING.w * K, CUTTING.h * K];
  const edge = tornPath(w, height, seed);
  return (
    `<svg class="ct__torn" viewBox="-12 -12 ${w + 24} ${height + 24}" aria-hidden="true">` +
    `<path d="${edge}" fill="#4a2f08" fill-opacity=".3" transform="translate(2.6 5)"/><path class="ct__focus" d="${edge}"/>` +
    `<path d="${edge}" fill="#fffdf7" stroke="#b9a77c" stroke-width=".9"/><path d="${tornPath(w, height, seed, 1.7)}" fill="#ebe3cc"/></svg>`
  );
}

/** Pictures by their URL, so that a page that is turned back to has them at once. */
export class Pictures {
  private readonly got = new Map<string, Promise<HTMLImageElement | null>>();

  get(url: string): Promise<HTMLImageElement | null> {
    let p = this.got.get(url);
    if (!p) {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      p = (typeof img.decode === 'function' ? img.decode() : new Promise<void>((ok, no) => ((img.onload = () => ok()), (img.onerror = no)))).then(
        () => img,
        () => null,
      );
      this.got.set(url, p);
    }
    return p;
  }

  clear(): void {
    this.got.clear();
  }
}

/** Beside the picture on a cutting: the headline as big as it goes, over what the paper made of it (em). */
export function cuttingHead(headline: string, subhead: string): { size: number; lines: string[]; h: number } {
  const under = Math.ceil(subhead.length / 20) * 1.27 + 0.5;
  const h = 8.7 - under;
  return { ...fitText(headline.toUpperCase(), { w: 11.3, h }, { max: 2.7, min: 1.2, leading: 0.98, lines: 5 }, measureType(900)), h };
}

/** A cutting on its page: `i`th on the page, `n`th of all. */
export function cutting(v: ClippingView, i: number, n: number, side: 'l' | 'r', tall: boolean, pictures: Pictures, calm: boolean): HTMLElement {
  const el = blocking(h('button', { type: 'button', class: 'ct ps-press', 'data-action': 'album-cutting', 'data-n': String(n), 'aria-label': `The Handover: ${v.headline}` }));
  place(el, cuttingAt(i, n, side, tall), CUTTING);
  el.innerHTML = torn(n + 1);
  const pic = h('span', { class: 'ct__pic' });
  const head = cuttingHead(v.headline, v.subhead);
  const title = h('span', { class: 'ct__head' }, ...head.lines.map((l) => h('span', null, l)));
  title.style.fontSize = `${head.size.toFixed(2)}em`;
  el.append(
    h('span', { class: 'ct__mast' }, h('b', null, 'The Handover'), h('small', null, issue(v.chapter))),
    pic,
    h('span', { class: 'ct__col' }, title, h('span', { class: 'ct__sub' }, v.subhead), h('i', { class: 'ct__more' })),
  );
  const put = (img: HTMLImageElement | null) => {
    pic.append(newsprint(img, 13.2, 8.5, 26));
    if (!img) pic.append(h('small', null, ASLEEP));
  };
  if (v.picture === null) put(null);
  else {
    void pictures.get(v.picture).then((img) => {
      put(img);
      if (!calm) play(pic, [{ opacity: 0.2 }, { opacity: 1 }], 160, 'linear');
    });
  }
  fasten(el, n, 'cutting');
  return el;
}

/** Where the next one will go. */
export function room(i: number, n: number, side: 'l' | 'r', tall: boolean): HTMLElement {
  const el = h('div', { class: 'ct ct--none' });
  place(el, cuttingAt(i, n, side, tall), CUTTING);
  el.innerHTML = `<svg class="ct__torn" viewBox="-12 -12 ${CUTTING.w * K + 24} ${CUTTING.h * K + 24}" aria-hidden="true"><path d="${tornPath(CUTTING.w * K, CUTTING.h * K, n + 1, 0.6)}"/></svg>`;
  el.append(byHand(CUTTINGS.room, 'ct__room', 2.1, 20));
  return el;
}

/** What is written under each photograph: always the same, and never what is under its neighbours. */
export function snapLines(photos: readonly PhotoView[]): string[] {
  const { lines } = SNAPS;
  const used = new Set<number>();
  const out: string[] = [];
  // From the oldest on: a new picture leaves the others what they had.
  for (const p of [...photos].reverse()) {
    if (used.size === lines.length) used.clear();
    let i = Math.floor(p.at / 1000) % lines.length;
    while (used.has(i)) i = (i + 7) % lines.length;
    used.add(i);
    out.unshift(lines[i]);
  }
  return out;
}

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

function byHand(text: string, className: string, height: number, most: number): HTMLElement {
  const { svg, aspect } = handwriting(text, { pen: 13 });
  const el = h('span', { class: className });
  el.style.height = `${Math.min(height, most / aspect).toFixed(2)}em`;
  el.innerHTML = svg;
  return el;
}

/** A photograph on its page. */
export function snap(v: PhotoView, line: string, i: number, n: number, tall: boolean): HTMLElement {
  const el = blocking(
    h(
      'button',
      { type: 'button', class: 'sn ps-press', 'data-action': 'album-photo', 'data-n': String(n), 'aria-label': `Photograph: ${line}` },
      h('span', { class: 'sn__film' }, h('img', { src: v.picture, alt: '', draggable: 'false', decoding: 'async' })),
      byHand(line, 'sn__line', 1.9, 10.4),
      byHand(short.format(v.at), 'sn__date', 1.15, 3.4),
    ),
  );
  place(el, snapAt(i, n, tall), SNAP);
  fasten(el, n + 1, 'snap');
  return el;
}

/** An empty one, and how it comes to be full. */
export function waiting(): HTMLElement {
  const el = h('div', { class: 'sn sn--none' }, h('span', { class: 'sn__film' }), byHand(SNAPS.none.title, 'sn__line', 2.6, 18));
  fasten(el, 1, 'snap');
  return h('div', { class: 'al__none' }, el, h('p', null, SNAPS.none.line));
}

/** The whole front page a cutting was torn out of. */
export async function wholePage(v: ClippingView, pictures: Pictures): Promise<HTMLElement> {
  const photo = v.picture === null ? null : await pictures.get(v.picture);
  return h('div', { class: 'np__sheet' }, h('div', { class: 'np__under' }), frontPage({ number: v.chapter, headline: v.headline, subhead: v.subhead, note: CUTTINGS.kept, photo }));
}

/** A photograph in the hand, with what is written on it and when that was. */
export async function wholePrint(v: PhotoView, line: string, pictures: Pictures): Promise<HTMLElement> {
  const { sheet, img } = printSheet(`${line}. ${day.format(v.at)}.`);
  await pictures.get(v.picture);
  img.src = v.picture;
  return sheet;
}
