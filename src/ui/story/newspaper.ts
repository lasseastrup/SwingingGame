/**
 * The front page (contracts/story.ts, `result`): *The Handover* spins in out of the dark, lands, and has
 * what you earned stamped on it. Laid out in em on a page of its own, whose size the screen decides.
 */
import type { MissionResultView } from '../../contracts/story';
import { boltSvg } from '../hud/cluster';
import { star } from '../art/ink';
import { CAPTIONS, EARS, pickFiller } from '../copy/paper';
import { blocking, button, h } from '../dom';
import { fitText, measureType } from '../fit';
import { formatCount } from '../format';
import { bake, ease, release, ring, span } from '../motion';
import type { TitleHooks } from '../title/card';

/** The page, in em. */
const PAGE = { w: 58, h: 37 };
const WORDS_W = PAGE.w - 4;

export interface PaperHooks {
  cue(id: 'paperShuffle' | 'stamp', strength: number): void;
  reduced(): boolean;
  view: TitleHooks['view'];
}

export class Newspaper {
  readonly el: HTMLElement;
  private sheet: HTMLElement | null = null;
  private timers: number[] = [];
  private edition = 0;
  private next: (() => void) | null = null;

  constructor(
    private readonly hooks: PaperHooks,
    private readonly changed: (on: boolean) => void,
  ) {
    this.el = blocking(h('div', { class: 'np', 'data-nav': 'paper', role: 'dialog', 'aria-label': 'The Handover' }));
    this.el.addEventListener('click', (e) => {
      if ((e.target as Element).closest('[data-action="paper-next"]')) this.turn();
    });
  }

  get open(): boolean {
    return this.sheet !== null;
  }

  show(r: MissionResultView | null): void {
    this.stop();
    if (!r) {
      this.leave();
      return;
    }
    this.sheet?.remove();
    this.next = r.next;
    this.layout();
    const sheet = this.page(r);
    this.sheet = sheet.root;
    this.el.replaceChildren(h('div', { class: 'np__dark' }), sheet.root);
    this.el.classList.add('is-open');
    this.changed(true);
    this.enter(sheet, r);
  }

  /** On resize: the em the page is set in. */
  layout(): void {
    const v = this.hooks.view();
    const w = v.w - v.left - v.right;
    const em = Math.min((v.h - 14) / (PAGE.h + 0.6), (w - 24) / (PAGE.w + 15));
    this.el.style.fontSize = `${Math.min(24, em).toFixed(2)}px`;
  }

  // -------------------------------------------------------------------------------------------

  private page(r: MissionResultView): { root: HTMLElement; paper: HTMLElement; stamps: HTMLElement[]; news: HTMLElement[]; go: HTMLElement } {
    const n = this.edition++;
    const ears = EARS[(n + r.title.length) % EARS.length];
    const measure = measureType(900);
    const head = fitText(r.headline.toUpperCase(), { w: WORDS_W, h: 7.9 }, { max: 5.8, min: 2, leading: 0.98, lines: 2 }, measure);
    const title = h('h1', { class: 'np__head' }, ...head.lines.map((l) => h('span', null, l)));
    title.style.fontSize = `${head.size.toFixed(2)}em`;

    const picture = h('div', { class: 'np__photo' });
    const tall = PAGE.h - 13.2 - head.lines.length * head.size * 0.98 - 3.6;
    // A short headline leaves room for more news.
    const items = pickFiller(r.title, n, tall > 14.5 ? 3 : 2);
    picture.append(print(r.photo, 36, tall));

    const stamps = [this.stamp('fans', r.fans), this.stamp('bolts', r.bolts)].filter((e): e is HTMLElement => e !== null);
    const news = r.unlocked.slice(0, 3).map((u, i) => h('div', { class: `np__new np__new--${i}` }, h('b', null, 'New'), h('span', null, u.name), h('small', null, 'in the garage')));
    const paper = h(
      'div',
      { class: 'np__paper' },
      h('div', { class: 'np__mast' }, h('p', { class: 'np__ear' }, ears[0]), h('div', { class: 'np__name' }, 'The Handover'), h('p', { class: 'np__ear' }, ears[1])),
      h('div', { class: 'np__date' }, h('span', null, `No. ${formatCount(4011 + n)}`), h('span', null, 'Special edition'), h('span', null, r.title)),
      title,
      h('p', { class: 'np__sub' }, r.subhead),
      h(
        'div',
        { class: 'np__cols' },
        h('figure', null, picture, h('figcaption', null, CAPTIONS[(r.title.length + n * 3) % CAPTIONS.length])),
        h('div', { class: 'np__col' }, ...items.map((i) => h('div', { class: 'np__item' }, h('h2', null, i.head), h('p', null, i.body)))),
      ),
      ...stamps,
      ...news,
    );
    const go = h('div', { class: 'np__go' });
    if (r.next) go.append(button('paper-next', 'Next', { variant: 'coral big' }));
    const root = h('div', { class: 'np__sheet' }, h('div', { class: 'np__under' }), paper, go);
    return { root, paper, stamps, news, go };
  }

  private stamp(kind: 'fans' | 'bolts', n: number): HTMLElement | null {
    if (n <= 0) return null;
    const el = h('div', { class: `np__stamp np__stamp--${kind}`, 'aria-label': `${n} ${kind}` });
    const amount = `+${formatCount(n)}`;
    if (kind === 'fans') {
      const size = Math.min(34, 118 / amount.length);
      el.innerHTML = `<svg viewBox="-60 -60 120 120" aria-hidden="true"><g fill="none" stroke="currentColor"><circle r="54" stroke-width="5"/><circle r="46" stroke-width="2"/></g><g fill="currentColor" text-anchor="middle" font-family="Handover" font-weight="900"><path d="${star(0, -27, 9, 4)}"/><path d="${star(-17, -23, 6, 2.6)}"/><path d="${star(17, -23, 6, 2.6)}"/><text y="${8 + size * 0.24}" font-size="${size}">${amount}</text><text y="33" font-size="17" letter-spacing="1">${n === 1 ? 'FAN' : 'FANS'}</text></g></svg>`;
    } else {
      el.append(h('span', { class: 'np__bolt' }), h('b', null, amount), h('small', null, n === 1 ? 'bolt' : 'bolts'));
      el.firstElementChild!.innerHTML = boltSvg();
    }
    return el;
  }

  private enter(s: { root: HTMLElement; paper: HTMLElement; stamps: HTMLElement[]; news: HTMLElement[]; go: HTMLElement }, r: MissionResultView): void {
    const calm = this.hooks.reduced();
    this.hooks.cue('paperShuffle', 1);
    if (calm) {
      s.root.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      return;
    }
    const land = 0.74;
    const hits = [...s.stamps, ...s.news].map((_, i) => land + 0.42 + i * 0.34);
    const end = (hits[hits.length - 1] ?? land) + 0.9;
    // Out of the dark, three and a bit turns, too close, and down.
    bake(s.root, (t, p) => {
      const u = span(t, 0, land);
      const k = ease.out2(u);
      p.r = -1080 * (1 - k) + release(t, land, 0, 1, 1);
      p.sx = p.sy = u < 1 ? 0.04 + 1.1 * ease.in2(Math.min(1, u * 1.02)) : 1;
      if (u >= 1) {
        p.sx = p.sy = 1 + release(t, land, 0.14, 2.6, 9);
        p.r = ring(t, land, 3.4, 2.2, 7);
      }
      // Every stamp is felt by the whole page.
      for (let i = 0; i < hits.length; i++) {
        p.y += ring(t, hits[i], 0.5, 5, 13);
        p.r += ring(t, hits[i], i % 2 ? -0.8 : 0.8, 4.4, 11);
      }
      p.o = span(t, 0, 0.1);
    }, end);
    [...s.stamps, ...s.news].forEach((el, i) => {
      const at = hits[i];
      const lean = el.classList.contains('np__stamp--fans') ? -14 : el.classList.contains('np__stamp--bolts') ? 7 : [-6, 5, -3][i % 3];
      el.style.transform = `rotate(${lean}deg)`;
      bake(el, (t, p) => {
        const u = span(t, at - 0.13, at);
        p.o = t < at - 0.13 ? 0 : Math.min(1, u * 2);
        p.sx = p.sy = u < 1 ? 2.6 - 1.6 * ease.in2(u) : 1 + release(t, at, 0.09, 5, 12);
        p.r = lean + 16 * (1 - u);
      }, end);
      this.at(at, () => this.hooks.cue('stamp', 0.8));
    });
    if (r.next) bake(s.go, (t, p) => {
      const at = Math.min(hits[1] ?? hits[0] ?? land, land + 0.8) + 0.25;
      const u = span(t, at, at + 0.16);
      p.o = u > 0 ? 1 : 0;
      p.sx = p.sy = u < 1 ? 0.2 + 0.8 * u : 1 + release(t, at + 0.16, 0.16, 3.4, 8);
    }, end);
  }

  /** Next: the page goes the way pages go. */
  private turn(): void {
    const run = this.next;
    if (!run) return;
    this.next = null;
    this.hooks.cue('paperShuffle', 0.7);
    run();
  }

  private leave(): void {
    const sheet = this.sheet;
    if (!sheet) return;
    this.sheet = null;
    this.changed(false);
    const done = () => {
      if (this.sheet) return;
      this.el.classList.remove('is-open', 'is-leaving');
      this.el.replaceChildren();
    };
    if (this.hooks.reduced() || typeof sheet.animate !== 'function') return done();
    this.el.classList.add('is-leaving');
    const a = bake(sheet, (t, p) => {
      const u = span(t, 0.06, 0.4);
      p.x = 1.4 * Math.sin(Math.PI * span(t, 0, 0.1)) - 86 * ease.in2(u);
      p.r = -24 * ease.in2(u);
    }, 0.42);
    if (a) a.onfinish = done;
    else done();
  }

  private at(seconds: number, run: () => void): void {
    this.timers.push(window.setTimeout(run, seconds * 1000));
  }
  private stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}

/** The photograph, cropped to its box (em) and printed: warm, and made of dots when looked at closely. */
function print(photo: HTMLCanvasElement | null, wEm: number, hEm: number): HTMLCanvasElement {
  const px = 18;
  const c = h('canvas', { width: Math.round(wEm * px), height: Math.round(hEm * px) });
  const g = c.getContext('2d');
  if (!g) return c;
  const { width: W, height: H } = c;
  if (photo && photo.width > 0) {
    const k = Math.max(W / photo.width, H / photo.height);
    g.drawImage(photo, (W - photo.width * k) / 2, (H - photo.height * k) / 2, photo.width * k, photo.height * k);
  } else {
    // The photographer missed it. This is the thumb.
    g.fillStyle = '#d8b08c';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#c4946c';
    g.beginPath();
    g.ellipse(W * 0.62, H * 0.66, W * 0.42, H * 0.6, -0.5, 0, Math.PI * 2);
    g.fill();
  }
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
  return c;
}
