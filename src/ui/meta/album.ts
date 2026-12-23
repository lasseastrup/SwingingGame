/**
 * The sticker album (VISION §5): a book that lies open. Its pages turn, with a finger, a swipe, an arrow
 * or the shoulder buttons; what was earned since last time is stuck in while the player watches; a tap
 * takes a sticker up close, with what it was for or what it still wants.
 */
import type { AlbumView, StickerView } from '../../contracts/meta';
import type { CueId } from '../../contracts/game';
import { area, disc, fine, marks, part } from '../art/ink';
import { art } from '../art/menuArt';
import { placeSvg, stickerSvg } from '../art/stickers';
import { FINE } from '../copy/fine';
import { BLANK_PAGES, OWNER, PAGE_HEADS, SMALL_ADS } from '../copy/album';
import { blocking, h, svg } from '../dom';
import { icon } from '../icons';
import { PAINTS, STICKER_SHAPE, wordArt } from '../lettering/word';
import { play, release, sample, kick } from '../motion';
import { backButton } from '../screens/parts';
import { CHART_ROWS, albumPages, chaptersOf, spreadOfStats, spreadOfSticker, stuckAt, type AlbumPage, type Chapter } from './albumPages';

export interface AlbumHooks {
  cue(id: CueId, strength: number): void;
  tap(): void;
  reduced(): boolean;
  /** Stickers the player has already seen in the album; the rest get stuck in while they watch. */
  seen(id: string): boolean;
  see(ids: readonly string[]): void;
}

/** A sticker may say which page of the album it belongs to; without that they are stuck in one after the other. */
type Sticker = StickerView & { page?: string };
/** The name of a sticker that is still a riddle: its place must not give it away either. */
const SECRET = '???';

/** Numbers to a page. */
const ROWS = 10;
const PLACE = '#f4e5c4';
const PLACE_LINE = '#dcc592';
const SHADOW = '#dcc594';
/** A page's turn (ms), and when it lands on the other side. */
const TURN = 620;

/** A sticker coming down: held above its place, pressed on, and a last wobble. */
const STICK = sample((t, p) => {
  const down = Math.min(1, t / 0.2);
  const fall = down * down;
  p.o = Math.min(1, t / 0.05);
  p.x = 1.6 * (1 - fall);
  p.y = -3.2 * (1 - fall);
  const s = release(t, 0.2, 0.22, 3.4, 9);
  p.sx = 1 + 0.5 * (1 - fall) + s;
  p.sy = 1 + 0.5 * (1 - fall) - s;
  p.r = -20 * (1 - fall);
}, 0.8, { unit: 'em' });

const TOPPINGS = ['#ffcf3f', '#e0334a', '#19c6b5'];

/** A pie chart. It is a pizza. */
function pie(): HTMLElement {
  const { title, slices } = OWNER.pie;
  const at = (a: number, r: number, cx = 50, cy = 50) => `${(cx + r * Math.sin(a * 2 * Math.PI)).toFixed(1)} ${(cy - r * Math.cos(a * 2 * Math.PI)).toFixed(1)}`;
  let from = 0.04;
  const parts = [part(area(disc(50, 50, 46), '#d8893c'))];
  slices.forEach((s, i) => {
    const to = from + s.share;
    // The last slice is on its way to somebody.
    const out = i === slices.length - 1 ? 13 : 0;
    const [cx, cy] = [50 + out * Math.sin((from + to) * Math.PI), 50 - out * Math.cos((from + to) * Math.PI)];
    const path = (r: number) => `M${cx.toFixed(1)} ${cy.toFixed(1)}L${at(from, r, cx, cy)}A${r} ${r} 0 ${s.share > 0.5 ? 1 : 0} 1 ${at(to, r, cx, cy)}Z`;
    if (out) parts.push(part(area(path(46), '#d8893c')));
    parts.push(fine(area(path(38), TOPPINGS[i])));
    for (let k = 1; k * 0.085 < s.share; k++) {
      const [x, y] = at(from + k * 0.085, k % 2 ? 27 : 17, cx, cy).split(' ').map(Number);
      parts.push(marks(area(disc(x, y, 3.6), i === 1 ? '#ffb3a6' : i === 2 ? '#0b1030' : '#ff6b57')));
    }
    from = to;
  });
  const picture = h('div', { class: 'al__pizza' });
  picture.innerHTML = art(parts, { ink: 3.4 });
  return h('figure', { class: 'al__pie' }, picture, h('figcaption', null, h('b', null, title), ...slices.map((s, i) => h('span', null, h('i', { style: `background:${TOPPINGS[i]}` }), `${s.label}, ${Math.round(s.share * 100)}%`))));
}

const uri = (markup: string) => `url("data:image/svg+xml,${encodeURIComponent(markup)}")`;

export class AlbumScreen {
  readonly el: HTMLElement;
  private readonly book = h('div', { class: 'al__book' });
  private readonly halves = [h('div', { class: 'al__half al__half--l' }), h('div', { class: 'al__half al__half--r' })] as const;
  private readonly turners: [HTMLElement, HTMLElement];
  private readonly count = h('div', { class: 'al__count' });
  private readonly numbers: HTMLElement;
  private readonly close = h('div', { class: 'al__close' });
  private view: AlbumView | null = null;
  private pages: AlbumPage[] = [];
  private chapters: Chapter[] = [];
  private spread = 0;
  private perPage = 6;
  /** Lines of numbers on a page. */
  private rows = ROWS;
  private flip: { end(): void } | null = null;
  private opened: { s: StickerView; from: HTMLElement | null } | null = null;
  private timers: number[] = [];
  private swipe: { id: number; x: number; y: number } | null = null;
  private swiped = false;

  constructor(private readonly hooks: AlbumHooks) {
    const turner = (way: 'prev' | 'next', label: string) => {
      const b = blocking(h('button', { type: 'button', class: `al__turn al__turn--${way} ps-press`, 'data-action': 'album-turn', 'data-page': way, 'aria-label': label }));
      b.innerHTML = `<svg viewBox="0 0 60 60" aria-hidden="true"><path class="al__under" d="M4 60L60 4V48A12 12 0 0 1 48 60Z"/><path class="al__curl" d="M4 60Q22 44 19 19Q44 22 60 4Z"/></svg><i></i>`;
      b.append(icon('back'));
      return b;
    };
    this.turners = [turner('prev', 'Page before'), turner('next', 'Next page')];
    this.numbers = blocking(h('button', { type: 'button', class: 'al__tab ps-press', 'data-action': 'album-ribbon' }, h('span', null, 'Numbers')));
    this.book.append(h('div', { class: 'al__board' }), this.numbers, ...this.halves, h('div', { class: 'al__spine' }), ...this.turners);
    this.el = blocking(h('section', { class: 'ps-screen al', 'data-screen': 'album', role: 'dialog', 'aria-label': 'Sticker album' }, this.book, backButton(), this.close));
    this.close.hidden = true;
    this.book.addEventListener('pointerdown', (e) => {
      this.swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.swiped = false;
    });
    this.book.addEventListener('pointerup', (e) => this.swiping(e));
    this.book.addEventListener('pointercancel', () => (this.swipe = null));
  }

  show(view: AlbumView): void {
    const first = this.view === null;
    this.view = view;
    const tall = window.innerHeight / window.innerWidth > 0.66;
    this.perPage = tall ? 9 : 6;
    this.el.classList.toggle('is-tall', tall);
    this.chapters = chaptersOf(view.stickers as readonly Sticker[]);
    this.rows = tall ? ROWS + 3 : ROWS;
    this.pages = albumPages(view.stickers.length, this.chapters, view.stats.length, this.perPage, this.rows);
    const last = this.pages.length / 2 - 1;
    const fresh = view.stickers.findIndex((s) => s.earned && !this.hooks.seen(s.id));
    if (fresh >= 0) this.spread = spreadOfSticker(this.pages, fresh);
    else if (first) this.spread = 0;
    this.spread = Math.min(last, this.spread);
    this.lay();
  }

  /** Off the screen: the next visit starts with whatever is new by then. */
  leave(): void {
    this.flip?.end();
    this.shut(true);
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  /** What has the keys: a sticker held up close, or the book. */
  get layer(): HTMLElement {
    return this.opened ? this.close : this.el;
  }

  /** Back, once: puts down the sticker that is held up. False when there is none. */
  escape(): boolean {
    if (!this.opened) return false;
    this.shut();
    return true;
  }

  handle(action: string, el: HTMLElement): boolean {
    if (action === 'album-turn') {
      if (!this.opened) this.turn(el.dataset.page === 'prev' ? -1 : 1);
    } else if (action === 'album-ribbon') {
      // From the front to the numbers, and from anywhere else to the front.
      this.goTo(this.spread === 0 ? spreadOfStats(this.pages) : 0);
    } else if (action === 'album-page') {
      this.goTo(Number(el.dataset.to));
    } else if (action === 'album-open') {
      // The end of a swipe is not a tap.
      if (!this.swiped) this.look(el);
    } else if (action === 'album-shut') this.shut();
    else return false;
    return true;
  }

  // ------------------------------------------------------------------------------------- Pages

  private lay(): void {
    this.flip?.end();
    this.halves.forEach((half, i) => half.replaceChildren(this.page(this.spread * 2 + i)));
    this.settle();
  }

  /** After a turn: which corners still lead somewhere, and whatever is new gets stuck in. */
  private settle(): void {
    const v = this.view!;
    const last = this.pages.length / 2 - 1;
    const fresh = v.stickers.map((s, i) => (s.earned && !this.hooks.seen(s.id) ? spreadOfSticker(this.pages, i) : -1)).filter((i) => i >= 0);
    this.turners[0].hidden = this.spread === 0;
    this.turners[1].hidden = this.spread >= last;
    this.turners[0].classList.toggle('has-news', fresh.some((i) => i < this.spread));
    this.turners[1].classList.toggle('has-news', fresh.some((i) => i > this.spread));
    this.numbers.hidden = this.spread === 0 && v.stats.length === 0;
    this.numbers.classList.toggle('is-here', this.spread > 0);
    this.numbers.firstElementChild!.textContent = this.spread === 0 ? 'Numbers' : this.chapters.length ? 'Contents' : 'Front';
    // The keys begin on the page, not on the way out of it.
    this.book.querySelector('[data-default]')?.removeAttribute('data-default');
    this.book.querySelector('.al__half :is(.as.is-new, .ac)')?.setAttribute('data-default', '');
    if (!this.book.querySelector('[data-default]')) this.book.querySelector('.al__half .as')?.setAttribute('data-default', '');
    this.stickIn();
  }

  private stickIn(): void {
    const news = [...this.book.querySelectorAll<HTMLElement>('.al__half .as.is-new')];
    if (news.length === 0) return;
    this.hooks.see(news.map((el) => el.dataset.id!));
    news.forEach((el, i) => {
      el.classList.remove('is-new');
      if (this.hooks.reduced()) return;
      const art = el.querySelector<HTMLElement>('.as__art')!;
      const at = 0.42 + i * 0.15;
      // Over its neighbours until it is down.
      el.classList.add('is-coming');
      const down = kick(art, STICK, at, true);
      if (down) down.onfinish = () => el.classList.remove('is-coming');
      else el.classList.remove('is-coming');
      this.shine(art, el.dataset.id!, at + 0.24);
      if (i < 5) this.timers.push(window.setTimeout(() => this.hooks.cue('stamp', 0.45), (at + 0.18) * 1000));
    });
  }

  /** A band of light runs over it, and only over it. */
  private shine(on: HTMLElement, id: string, delay = 0): void {
    const s = this.view?.stickers.find((x) => x.id === id);
    if (!s || this.hooks.reduced()) return;
    const i = h('i', { class: 'as__shine' }, h('b'));
    const shape = uri(placeSvg({ art: s.art, colour: s.colour }, '#000', '#000'));
    i.style.setProperty('-webkit-mask-image', shape);
    i.style.setProperty('mask-image', shape);
    on.append(i);
    const band = i.firstElementChild as HTMLElement;
    const a = band.animate?.([{ transform: 'translateX(-130%) skewX(-18deg)' }, { transform: 'translateX(330%) skewX(-18deg)' }], { duration: 640, delay: delay * 1000, easing: 'ease-in-out', fill: 'both' });
    if (a) a.onfinish = () => i.remove();
    else i.remove();
  }

  private goTo(spread: number): void {
    const way = Math.sign(spread - this.spread) as -1 | 0 | 1;
    if (way) this.turn(way, spread);
  }

  private turn(way: -1 | 1, to = this.spread + way): void {
    this.flip?.end();
    const last = this.pages.length / 2 - 1;
    if (to < 0 || to > last) return;
    const from = this.spread;
    this.spread = to;
    this.hooks.cue('paperShuffle', 0.7);
    if (this.hooks.reduced()) return this.lay();
    // The leaf that turns has the old page on the side we see and the new one on its back; under it
    // lies the page after that already.
    const [l, r] = this.halves;
    const front = (way > 0 ? r : l).firstElementChild ?? this.page(from * 2 + (way > 0 ? 1 : 0));
    const back = this.page(to * 2 + (way > 0 ? 0 : 1));
    const under = this.page(to * 2 + (way > 0 ? 1 : 0));
    const shade = h('i', { class: 'al__shade' });
    const leaf = h('div', { class: `al__leaf al__leaf--${way > 0 ? 'next' : 'prev'}` }, h('div', { class: 'al__side' }, front), h('div', { class: 'al__side al__side--back' }, back, shade));
    const side = way > 0 ? r : l;
    const other = way > 0 ? l : r;
    side.replaceChildren(under);
    this.book.append(leaf);
    this.el.classList.add('is-turning');
    const deg = way > 0 ? -180 : 180;
    const a = play(leaf, [{ transform: 'rotateY(0deg)' }, { transform: `rotateY(${deg}deg)` }], TURN, 'cubic-bezier(.42,.02,.24,1)', 'forwards');
    play(shade, [{ opacity: 0.55 }, { opacity: 0.55, offset: 0.4 }, { opacity: 0 }], TURN, 'linear', 'forwards');
    const end = () => {
      if (this.flip !== flip) return;
      this.flip = null;
      other.replaceChildren(back);
      leaf.remove();
      this.el.classList.remove('is-turning');
      this.settle();
    };
    const flip = { end };
    this.flip = flip;
    if (a) a.onfinish = end;
    else end();
  }

  private swiping(e: PointerEvent): void {
    const s = this.swipe;
    this.swipe = null;
    if (!s || s.id !== e.pointerId || this.opened) return;
    const dx = e.clientX - s.x;
    if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(e.clientY - s.y) * 1.3) return;
    this.swiped = true;
    window.setTimeout(() => (this.swiped = false), 60);
    this.turn(dx < 0 ? 1 : -1);
  }

  private page(index: number): HTMLElement {
    const p = this.pages[index];
    const v = this.view!;
    const el = h('div', { class: `al__page al__page--${p?.kind ?? 'blank'}`, 'data-side': index % 2 ? 'r' : 'l' });
    if (!p) return el;
    if (p.kind !== 'owner') el.append(this.head(p, index), h('p', { class: 'al__no' }, String(index)));
    if (p.kind === 'stickers') {
      el.append(h('div', { class: 'al__grid' }, ...v.stickers.slice(p.from, p.to).map((s, i) => this.cell(s, p.from + i))));
      // A whole row of nothing: somebody has bought the space.
      const rows = Math.ceil((p.to - p.from) / 3);
      if (rows < this.perPage / 3 && this.chapters.length) {
        const ad = SMALL_ADS[index % SMALL_ADS.length];
        el.append(h('div', { class: 'al__ad', style: `--row:${rows}` }, h('div', null, h('b', null, ad.title), h('span', null, ad.line))));
      }
    } else if (p.kind === 'stats') {
      el.append(
        h(
          'div',
          { class: 'al__numbers' },
          h('dl', null, ...v.stats.slice(p.from, p.to).map((s) => h('div', null, h('dt', null, s.label), h('i'), h('dd', null, s.value)))),
          // A page of numbers with room at the end gets a chart: numbers people like even more.
          p.from > 0 && p.to - p.from <= this.rows - CHART_ROWS ? pie() : null,
        ),
      );
    } else if (p.kind === 'blank') {
      const b = BLANK_PAGES[p.which % BLANK_PAGES.length];
      el.append(h('div', { class: 'al__blank' }, h('b', null, b.title), h('span', null, b.line)));
    } else if (p.kind === 'contents') el.append(this.contents());
    else this.owner(el);
    return el;
  }

  /** A chapter's name where it begins; anywhere else the page has something to say. */
  private head(p: AlbumPage, index: number): HTMLElement {
    if (p.kind === 'contents') return h('p', { class: 'al__head is-title' }, OWNER.contents, ' ', h('small', null, OWNER.contentsLine));
    if (p.kind === 'stats' && p.from === 0) return h('p', { class: 'al__head is-title is-long' }, OWNER.stats);
    if (p.kind === 'stickers' && p.first && p.chapter >= 0) {
      const c = this.chapters[p.chapter];
      const full = this.got(c) === c.to - c.from;
      return h('p', { class: `al__head is-title${c.name.length > 18 ? ' is-long' : ''}` }, c.name, full ? h('i', null, OWNER.full) : null);
    }
    return h('p', { class: 'al__head' }, p.kind === 'stats' ? OWNER.figures : PAGE_HEADS[index % PAGE_HEADS.length]);
  }

  private got(c: Chapter): number {
    let n = 0;
    for (let i = c.from; i < c.to; i++) if (this.view!.stickers[i].earned) n++;
    return n;
  }

  /** What is where, each with the first sticker that is in, and how far along (below 0: not a matter of that). */
  private contents(): HTMLElement {
    const v = this.view!;
    const row = (spread: number, picture: string, name: string, line: string, part: number) => {
      const b = h('button', { type: 'button', class: `ac ps-press${part >= 1 ? ' is-full' : ''}`, 'data-action': 'album-page', 'data-to': String(spread) });
      const pic = h('span', { class: 'ac__pic' });
      pic.innerHTML = picture;
      b.append(pic, h('span', { class: 'ac__text' }, h('b', null, name), part < 0 ? null : h('span', { class: 'ac__bar' }, h('i', { style: `transform:scaleX(${part.toFixed(3)})` })), h('small', null, line)));
      return b;
    };
    const rows = this.chapters.map((c) => {
      const got = this.got(c);
      const of = c.to - c.from;
      const s = v.stickers.slice(c.from, c.to).find((x) => x.earned);
      return row(spreadOfSticker(this.pages, c.from), s ? stickerSvg(s) : placeSvg(v.stickers[c.from], PLACE, PLACE_LINE), c.name, got === of ? `All ${of}` : `${got} of ${of}`, got / of);
    });
    if (v.stats.length) rows.push(row(spreadOfStats(this.pages), stickerSvg({ art: 'stopwatch', colour: '#ff9ec4' }), OWNER.stats, OWNER.some, -1));
    return h('div', { class: 'al__contents', 'data-rows': rows.length > 10 ? 'many' : 'few' }, ...rows);
  }

  private owner(el: HTMLElement): void {
    const v = this.view!;
    const got = v.stickers.reduce((n, s) => n + (s.earned ? 1 : 0), 0);
    const title = h('div', { class: 'al__title' });
    title.append(svg(wordArt('STICKERS', { shape: STICKER_SHAPE, paint: PAINTS.coral, jitter: 3 }).svg));
    const hero = h('div', { class: 'al__hero' });
    hero.innerHTML = stickerSvg({ art: 'arms', colour: '#ffcf3f' }, { shadow: SHADOW });
    const name = h('div', { class: 'al__name' }, h('small', null, OWNER.belongs), svg(wordArt(OWNER.name, { paint: PAINTS.teal, jitter: 5 }).svg));
    this.count.replaceChildren(h('b', null, String(got)), ` of ${v.stickers.length} stuck`);
    const line = got === 0 ? OWNER.none : got === v.stickers.length ? OWNER.all : OWNER.found;
    el.append(title, hero, name, this.count, h('p', { class: 'al__fine' }, line), h('p', { class: 'al__fine al__fine--2' }, FINE.album));
  }

  /** The sticker, or a question mark in its place while it is a riddle. */
  private known(s: StickerView): { art: string; colour: string; rare?: boolean } {
    return s.earned || s.name !== SECRET ? s : { art: 'question', colour: s.colour };
  }

  private cell(s: StickerView, n: number): HTMLElement {
    const fresh = s.earned && !this.hooks.seen(s.id);
    const b = h('button', { type: 'button', class: `as ps-press${s.earned ? ' is-got' : ''}${fresh ? ' is-new' : ''}${s.rare ? ' is-rare' : ''}`, 'data-action': 'album-open', 'data-id': s.id, 'aria-label': `${s.name}${s.earned ? '' : ', not yet'}` });
    const at = stuckAt(n);
    // The place stays printed on the page under the sticker.
    const spot = h('span', { class: 'as__spot' });
    spot.innerHTML = placeSvg(this.known(s), PLACE, PLACE_LINE);
    const art = h('span', { class: 'as__art' });
    if (s.earned) {
      art.innerHTML = stickerSvg(s, { shadow: SHADOW });
      art.style.rotate = `${at.turn}deg`;
      art.style.translate = `${at.x}em ${at.y}em`;
    } else if (s.progress > 0) spot.append(h('i', { class: 'as__bar' }, h('i', { style: `transform:scaleX(${Math.min(1, s.progress).toFixed(3)})` })));
    b.append(h('span', { class: 'as__pic' }, spot, art), h('span', { class: `as__name${s.name.length > 24 ? ' is-long' : ''}` }, s.name));
    return b;
  }

  // ----------------------------------------------------------------------------------- Up close

  private look(from: HTMLElement): void {
    const s = this.view?.stickers.find((x) => x.id === from.dataset.id);
    if (!s) return;
    this.hooks.tap();
    this.opened = { s, from };
    const n = this.view!.stickers.indexOf(s) + 1;
    const art = h('div', { class: 'al__big' });
    art.innerHTML = s.earned ? stickerSvg(s, { shadow: '#0b1030' }) : placeSvg(this.known(s), '#3a4688', '#5a68b4');
    const done = Math.round(Math.min(1, s.progress) * 100);
    const card = h(
      'div',
      { class: 'al__card paper' },
      h('small', null, `No. ${n}${s.rare ? ', and a shiny one' : ''}`),
      h('h3', { class: s.name.length > 26 ? 'is-longer' : s.name.length > 16 ? 'is-long' : '' }, s.name),
      h('p', null, s.hint),
      s.earned
        ? h('div', { class: 'al__state is-on' }, icon('check'), 'Stuck')
        : s.progress > 0
          ? h('div', { class: 'al__bar' }, h('i', null, h('i', { style: `transform:scaleX(${done / 100})` })), `${done}%`)
          : h('div', { class: 'al__state' }, 'Not yet'),
    );
    const ok = blocking(h('button', { type: 'button', class: 'al__shut', 'data-action': 'album-shut', 'data-default': '', 'aria-label': 'Put it back' }));
    this.close.replaceChildren(ok, art, card);
    this.close.hidden = false;
    this.el.classList.add('is-close');
    if (this.hooks.reduced()) return;
    // It comes up from its own place on the page.
    const a = from.querySelector('.as__pic')!.getBoundingClientRect();
    const b = art.getBoundingClientRect();
    const k = a.width / b.width;
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    play(art, [{ transform: `translate(${dx}px,${dy}px) scale(${k})` }, { transform: 'none' }], 460, 'cubic-bezier(.3,1.5,.5,1)');
    play(card, [{ opacity: 0, transform: 'translateX(-4rem) rotate(-6deg)' }, { opacity: 1, offset: 0.4 }, { opacity: 1, transform: 'none' }], 420, 'cubic-bezier(.3,1.4,.5,1)');
    if (s.earned) this.timers.push(window.setTimeout(() => this.opened?.s === s && this.shine(art, s.id), 380));
  }

  private shut(quiet = false): void {
    if (!this.opened) return;
    const { from } = this.opened;
    this.opened = null;
    this.close.hidden = true;
    this.close.replaceChildren();
    this.el.classList.remove('is-close');
    if (quiet) return;
    this.hooks.tap();
    from?.focus({ preventScroll: true });
  }
}
