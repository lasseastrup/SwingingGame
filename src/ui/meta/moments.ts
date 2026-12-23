/**
 * The two things that happen to a career in the middle of a drive: a sticker for the album, and the city
 * finding a new name for the car. Neither is ever urgent, so both wait their turn, until nobody is
 * speaking and nothing else has the stage.
 *
 * A sticker comes down on its own outline below the counters and goes off to the album. A new name is
 * held up on a banner by two hands that come in from the sides; one of them lets go of it in the end.
 */
import type { CosmeticItem } from '../../contracts/cosmetics';
import type { CueId } from '../../contracts/game';
import type { FameView, StickerView } from '../../contracts/meta';
import { gloveSvg } from '../art/glove';
import { itemArt } from '../art/items';
import { art } from '../art/menuArt';
import { placeSvg, stickerSvg } from '../art/stickers';
import { FAME } from '../copy/fame';
import { h, svg } from '../dom';
import type { Box } from '../hud/waypoints';
import { PAINTS, wordArt } from '../lettering/word';
import { bake, clamp01, ease, release, ring, span, type Choreo } from '../motion';

/** Whether the stage is free: `talk` is somebody speaking along the bottom. */
export type Quiet = 'yes' | 'talk' | 'no';

export interface MomentHooks {
  cue(id: CueId, strength: number): void;
  reduced(): boolean;
  /** The banner needs the top of the screen. */
  banner(on: boolean): void;
  /** A sticker and its card take this much of the screen (px), or no longer do. */
  room(box: Box | null): void;
}

type Moment = { sticker: StickerView } | { fame: FameView; unlocked: readonly CosmeticItem[] };

/** How long it must have been quiet (s), and how long a conversation is waited for: some never end. */
const CALM = 0.6;
const PATIENCE = 9;
/** A breath between two (s). */
const GAP = 0.25;

/** The sticker: when it touches down, when it leaves, when it is gone (s). */
const DOWN = 0.4;
const STICKER = { leave: 2.75, end: 3.25, hurry: 0.9 };

/** The banner: hands meet, pull, the name, the line under it; and how long all of it stays. */
const B = { meet: 0.3, pull: 0.44, name: 0.7, line: 1.05, items: 1.2, hold: 3.6, perItem: 0.35, drop: 1.05 };
/** Half the cloth's width (em), and how far a hand holds it in. */
const HALF = 23;

const CLOTHS = [
  { cloth: '#ff6b57', shade: '#d9472f' },
  { cloth: '#19c6b5', shade: '#0c9486' },
  { cloth: '#8d7bff', shade: '#6552d6' },
] as const;

/** How far apart the hands are (0 … 1): together, then a tug, then holding it tight. */
const apart = (t: number): number => {
  if (t < B.pull) return 0.03;
  const k = span(t, B.pull, B.pull + 0.17);
  return 0.03 + 0.97 * ease.out3(k) + ring(t, B.pull + 0.13, 0.055, 4.4, 9);
};

export class Moments {
  readonly el = h('div', { class: 'mo', 'aria-live': 'polite' });
  private readonly queue: Moment[] = [];
  private left = 0;
  private calm = 0;
  private waited = 0;
  private timers: number[] = [];

  constructor(private readonly hooks: MomentHooks) {}

  sticker(s: StickerView): void {
    this.queue.push({ sticker: s });
  }

  fame(view: FameView, unlocked: readonly CosmeticItem[]): void {
    // Two levels at once are one piece of news.
    const i = this.queue.findIndex((m) => 'fame' in m);
    if (i >= 0) unlocked = [...(this.queue[i] as { unlocked: readonly CosmeticItem[] }).unlocked, ...unlocked];
    if (i >= 0) this.queue.splice(i, 1);
    this.queue.push({ fame: view, unlocked });
  }

  /** Something is on its way or on the screen. */
  get busy(): boolean {
    return this.left > 0 || this.queue.length > 0;
  }

  /** Every frame of play. */
  update(dt: number, quiet: Quiet): void {
    if (this.left > 0) {
      this.left -= dt;
      // Whoever takes the stage gets it, at once.
      if (quiet === 'no') this.clear();
      else if (this.left <= 0) this.strike();
      return;
    }
    if (this.queue.length === 0) return;
    if (quiet === 'no') {
      this.calm = this.waited = 0;
      return;
    }
    this.waited += dt;
    this.calm = quiet === 'yes' ? this.calm + dt : 0;
    if (this.calm < CALM && this.waited < PATIENCE) return;
    this.calm = CALM - GAP;
    this.waited = 0;
    const next = this.queue.shift()!;
    this.left = 'fame' in next ? this.showFame(next.fame, next.unlocked) : this.showSticker(next.sticker);
  }

  /** What is on the screen goes; what waits still waits. */
  clear(): void {
    this.left = 0;
    this.strike();
  }

  private strike(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.el.replaceChildren();
    this.hooks.banner(false);
    this.hooks.room(null);
  }

  private later(s: number, f: () => void): void {
    this.timers.push(window.setTimeout(f, s * 1000));
  }

  // ----------------------------------------------------------------------------------- A sticker

  private showSticker(s: StickerView): number {
    const hurry = this.queue.length > 0 ? STICKER.hurry : 0;
    const leave = STICKER.leave - hurry;
    const end = STICKER.end - hurry;
    const spot = h('div', { class: 'ms__spot' });
    spot.innerHTML = placeSvg(s, 'rgba(11,16,48,.55)', '#ffffff');
    const pic = h('div', { class: 'ms__art' });
    pic.innerHTML = stickerSvg(s, { shadow: '#0b1030' });
    const name = h('b', { class: s.name.length > 22 ? 'is-long' : '' }, s.name);
    const card = h('div', { class: 'ms__card' }, h('small', null, s.rare ? FAME.rare : FAME.sticker), name);
    this.el.replaceChildren(h('div', { class: 'ms' }, card, h('div', { class: 'ms__pic' }, spot, pic)));
    this.measure(card, name, pic);
    this.later(leave, () => this.hooks.room(null));
    if (this.hooks.reduced()) {
      this.fadeAll(end);
      return end;
    }
    bake(spot, (t, p) => {
      const k = span(t, 0, 0.2);
      p.sx = p.sy = 0.4 + 0.6 * ease.back(k);
      p.o = k * (1 - span(t, DOWN + 0.05, DOWN + 0.15));
    }, end);
    bake(pic, (t, p) => {
      // Held up over its place, pressed on, and in the end picked off again by the corner.
      const fall = ease.in2(span(t, 0.12, DOWN));
      const squash = release(t, DOWN, 0.24, 3.2, 8);
      p.o = span(t, 0.12, 0.18);
      p.sx = 1 + 0.75 * (1 - fall) + squash;
      p.sy = 1 + 0.75 * (1 - fall) - squash;
      p.x = 2.4 * (1 - fall);
      p.y = -4 * (1 - fall);
      p.r = -7 + 30 * (1 - fall) + ring(t, DOWN, 5, 2.6, 5);
      if (t > leave) {
        const u = clamp01((t - leave) / (end - leave));
        const go = ease.windup(u, 2.4);
        p.x += 21 * go;
        p.y -= 4.5 * go;
        p.r += 46 * go;
        p.sx += 0.16 * Math.sin(Math.min(1, u * 2.4) * Math.PI);
      }
    }, end);
    bake(card, (t, p) => {
      const k = ease.back(span(t, DOWN + 0.06, DOWN + 0.36), 1.4) * (1 - ease.in2(span(t, leave - 0.16, leave + 0.04)));
      // From behind the sticker and back there: small enough, and not so far that it comes out on the other side.
      p.x = 4.8 * (1 - k);
      p.sx = 0.3 + 0.7 * k;
      p.sy = 0.72 + 0.28 * k;
      p.o = span(t, DOWN + 0.06, DOWN + 0.12) * (1 - span(t, leave - 0.02, leave + 0.05));
      p.r = -2 + ring(t, DOWN + 0.2, 1.6, 2.6, 5);
    }, end);
    this.shine(pic, s, DOWN + 0.35);
    this.later(DOWN, () => this.hooks.cue('stamp', 0.4));
    return end;
  }

  /** The card is drawn in to the words on it, and then whoever stands there is told. */
  private measure(card: HTMLElement, name: HTMLElement, pic: HTMLElement): void {
    // Words on two even lines need less than they are allowed, but a box goes by what it is allowed.
    const words = document.createRange();
    words.selectNodeContents(name);
    name.style.width = `${Math.ceil(words.getBoundingClientRect().width + 0.5)}px`;
    const o = this.el.getBoundingClientRect();
    const p = pic.getBoundingClientRect();
    this.hooks.room({ x0: card.getBoundingClientRect().left - o.left, y0: p.top - o.top, x1: o.width, y1: p.bottom - o.top });
  }

  /** The band of light every sticker gets. */
  private shine(on: HTMLElement, s: StickerView, delay: number): void {
    const i = h('i', { class: 'as__shine' }, h('b'));
    const shape = `url("data:image/svg+xml,${encodeURIComponent(placeSvg(s, '#000', '#000'))}")`;
    i.style.setProperty('-webkit-mask-image', shape);
    i.style.setProperty('mask-image', shape);
    on.append(i);
    (i.firstElementChild as HTMLElement).animate?.([{ transform: 'translateX(-130%) skewX(-18deg)' }, { transform: 'translateX(330%) skewX(-18deg)' }], { duration: 700, delay: delay * 1000, easing: 'ease-in-out', fill: 'both' });
  }

  // ---------------------------------------------------------------------------------- A new name

  private showFame(f: FameView, unlocked: readonly CosmeticItem[]): number {
    const shown = unlocked.slice(0, 4);
    const drop = B.hold + shown.length * B.perItem;
    const end = drop + B.drop;
    const { cloth, shade } = CLOTHS[f.level % CLOTHS.length];
    const word = wordArt(f.name.toUpperCase(), { paint: f.level >= 7 ? PAINTS.orange : PAINTS.mustard, jitter: 3 });
    const size = Math.min(5.4, (37 * word.height) / word.width);
    const name = h('div', { class: 'mf__name', style: `height:${size.toFixed(2)}em;margin-left:${((-size * word.width) / word.height / 2).toFixed(2)}em` }, svg(word.svg));
    const kicker = h('div', { class: 'mf__kicker', 'data-text': FAME.kicker }, FAME.kicker);
    const sheet = h('div', { class: 'mf__sheet' });
    sheet.innerHTML = banner(cloth, shade);
    const flag = h('div', { class: 'mf__flag' }, sheet, kicker, name);
    const hand = (side: 'l' | 'r') => {
      const fist = h('div', { class: 'mf__fist' });
      fist.innerHTML = gloveSvg('fist', { ink: 5 });
      const open = h('div', { class: 'mf__open' });
      open.innerHTML = gloveSvg('open', { ink: 5 });
      return h('div', { class: `mf__hand mf__hand--${side}` }, h('div', { class: 'mf__arm' }, fist, open));
    };
    const [l, r] = [hand('l'), hand('r')];
    const line = h('div', { class: 'mf__line' }, FAME.lines[f.level] ?? FAME.lines[1]);
    const items = shown.map((i) => {
      const pic = h('span', { class: 'mf__item' });
      pic.innerHTML = art(itemArt(i.slot, i.id), { ink: 6, rim: 6, box: '-16 -16 132 132' });
      return pic;
    });
    const more = unlocked.length - shown.length;
    const shelf = items.length ? h('div', { class: 'mf__shelf' }, h('span', { class: 'mf__tag' }, FAME.items), ...items, more > 0 ? h('span', { class: 'mf__tag' }, `+${more}`) : null) : null;
    const el = h('div', { class: 'mf' }, h('div', { class: 'mf__below' }, line, shelf), flag, l, r);
    el.classList.toggle('is-long', size < 3.6);
    this.el.replaceChildren(el);
    this.hooks.banner(true);
    if (this.hooks.reduced()) {
      el.classList.add('is-still');
      this.fadeAll(end);
      return end;
    }

    // Down it falls, round the hand that still has it.
    const swing = (t: number) => (t < drop ? 0 : -84 * (1 - Math.exp(-2.6 * (t - drop)) * Math.cos(2 * Math.PI * 0.95 * (t - drop))));
    // And off with it, after a look at what is left.
    const off = (t: number) => ease.windup(span(t, drop + 0.45, end), 1.4);
    bake(flag, (t, p) => {
      const w = apart(t);
      p.sx = t < drop ? w : 1;
      p.sy = 1 - 0.35 * (1 - clamp01(w)) + ring(t, B.pull + 0.13, 0.06, 5, 8);
      p.o = span(t, 0.02, 0.06);
      p.y = -7 * (1 - ease.out3(span(t, 0, B.meet))) + (t < B.pull ? 0 : ring(t, B.pull + 0.13, 0.3, 3, 6));
      // The point it hangs from is its right end: the origin is set there in the style sheet.
      p.x = t < drop ? HALF * (w - 1) : 26 * off(t);
      p.y -= 5 * off(t);
      p.r = swing(t);
    }, end);
    const arm = (side: -1 | 1): Choreo => (t, p) => {
      const come = ease.out3(span(t, 0, B.meet));
      const bump = ring(t, B.meet, 0.9, 6, 14);
      p.x = side * (HALF * apart(t) + 0.6 + 30 * (1 - come) + bump);
      p.y = -7 * (1 - come);
      p.r = ring(t, B.pull + 0.13, 4 * side, 4.4, 8);
      if (t <= drop) return;
      if (side > 0) {
        // This one still has it, and feels the weight.
        p.y += ring(t, drop, 1.4, 1.9, 4);
        p.x += 26 * off(t);
        p.y -= 5 * off(t);
      } else {
        const u = span(t, drop + 0.18, drop + 0.95);
        p.x -= 32 * ease.windup(u, 1.2);
        p.r += 9 * Math.sin(Math.min(1, (t - drop) / 0.5) * Math.PI * 2) * (1 - u);
      }
    };
    bake(l, arm(-1), end);
    bake(r, arm(1), end);
    const lets = (el: Element, open: boolean) => bake(el, (t, p) => (p.o = t < drop === open ? 0 : 1), end);
    lets(l.querySelector('.mf__fist')!, false);
    lets(l.querySelector('.mf__open')!, true);
    this.later(B.pull, () => this.hooks.cue('gust', 0.35));
    bake(name, (t, p) => {
      const k = span(t, B.name - 0.12, B.name);
      const s = release(t, B.name, 0.16, 3.6, 9);
      p.o = span(t, B.name - 0.12, B.name - 0.07);
      p.sx = 1 + 0.9 * (1 - ease.in2(k)) + s;
      p.sy = 1 + 0.9 * (1 - ease.in2(k)) - s;
      p.r = ring(t, B.name, 2.4, 3, 6);
    }, end);
    bake(kicker, (t, p) => {
      const k = ease.back(span(t, B.name - 0.16, B.name + 0.1));
      p.o = span(t, B.name - 0.16, B.name - 0.08);
      p.y = 1.2 * (1 - k);
    }, end);
    const under = (el: HTMLElement, from: number): void => {
      bake(el, (t, p) => {
        const k = ease.back(span(t, from, from + 0.28), 2.2);
        const gone = ease.in2(span(t, drop - 0.12, drop + 0.06));
        p.o = span(t, from, from + 0.06) * (1 - gone);
        p.sx = p.sy = 0.5 + 0.5 * k - 0.3 * gone;
        p.y = -1.4 * (1 - k);
      }, end);
    };
    under(line, B.line);
    if (shelf) [...shelf.children].forEach((c, i) => under(c as HTMLElement, B.items + i * 0.11));
    return end;
  }

  private fadeAll(end: number): void {
    const el = this.el.firstElementChild as HTMLElement;
    el.animate?.([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], { duration: end * 1000, fill: 'both' });
  }
}

/** A cloth held up by its two ends: it sags a little between them, and is pinched where it is held. */
function banner(cloth: string, shade: string): string {
  const d = 'M8 16Q230 30 452 16Q460 48 452 80Q230 100 8 80Q0 48 8 16Z';
  const pleat = (x: number, s: number) => `M${x} 26L${x + 46 * s} 34L${x + 6 * s} 42ZM${x} 48L${x + 60 * s} 50L${x + 4 * s} 56ZM${x} 72L${x + 46 * s} 66L${x + 6 * s} 60Z`;
  return (
    `<svg viewBox="0 0 460 104" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" transform="translate(0 5)" fill="#0b1030" stroke="#0b1030" stroke-width="9" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="${cloth}" stroke="#0b1030" stroke-width="7" stroke-linejoin="round"/>` +
    `<path d="M14 72Q230 91 446 72" stroke="${shade}" stroke-width="5" fill="none"/><path d="M14 24Q230 38 446 24" stroke="#fff" stroke-opacity=".45" stroke-width="4" fill="none"/>` +
    `<path d="${pleat(10, 1)}${pleat(450, -1)}" fill="${shade}"/></svg>`
  );
}

