/**
 * The map of Handover (VISION §5): a paper one, held up by its two sides, unfolded in front of the player
 * and then leaned into. One finger slides it, two fingers lean in, a pin says what is there and Go goes.
 *
 * The sheet is painted once for each visit, a fold at a time, as big as the whole of it is ever seen; what
 * the eye comes to rest on is painted again on top, as sharp as the screen. Sliding moves two layers and
 * paints nothing.
 */
import type { MapPin, MapPinKind, MapView } from '../../contracts/meta';
import type { CueId } from '../../contracts/game';
import type { CityLayout } from '../../contracts/city';
import { gloveSvg } from '../art/glove';
import { carFront } from '../art/props';
import { art } from '../art/menuArt';
import { FINE } from '../copy/fine';
import { HERO, KINDS } from '../copy/map';
import { blocking, h } from '../dom';
import { formatDistance } from '../format';
import { icon } from '../icons';
import { clamp01, ease, play, ring, span } from '../motion';
import { backButton } from '../screens/parts';
import { drawMap } from './mapArt';
import { SHEET_RECT as S, planMap, type MapPlan } from './mapPlan';
import { PIN_ORDER, pinSvg } from './mapPins';
import { between, bounded, framing, leaned, limits, route, spread, type Limits, type Look, type Room, type Size } from './mapView';

export interface MapHooks {
  cue(id: CueId, strength: number): void;
  tap(): void;
  reduced(): boolean;
  /** The player is using keys or a pad. */
  keys(): boolean;
  /** Point at what has the focus again: it has moved. */
  point(): void;
  go(pin: MapPin): void;
}

const FOLDS = 6;
const FOLD = S.w / FOLDS;
/** The folds overlap a little, or the table shows through between them. */
const LAP = 1.5;
/** A finger that moves less than this has pressed something (px). */
const SLOP = 7;
/** Pins stand at least this far apart (m). */
const APART = 26;
/** How long the hand has to be still before the paper is painted sharp (ms). */
const STILL = 150;
/** Unfolding: up it comes, the hands go apart, and it is flat (s). */
const T = { up: 0.3, pull: 0.34, flat: 0.62, done: 0.95 };

interface Pinned {
  pin: MapPin;
  /** Where it stands on the sheet, moved aside for its neighbours. */
  x: number;
  z: number;
  el: HTMLElement;
}
interface Flight {
  from: Look;
  to: Look;
  t: number;
  seconds: number;
  /** Falls into it, or starts and stops gently. */
  dive: boolean;
}

export class MapScreen {
  readonly el: HTMLElement;
  private readonly desk = h('div', { class: 'mp__desk', 'data-still': true });
  private readonly lift = h('div', { class: 'mp__lift' });
  private readonly sheet = h('div', { class: 'mp__sheet' });
  private readonly folds: { el: HTMLElement; canvas: HTMLCanvasElement; shade: HTMLElement }[] = [];
  private readonly fine = h('canvas', { class: 'mp__fine' });
  private readonly hands: [HTMLElement, HTMLElement];
  private readonly pins = h('div', { class: 'mp__pins' });
  private readonly path = h('div', { class: 'mp__route' });
  private readonly me: HTMLElement;
  private readonly key = h('div', { class: 'mp__key' });
  private readonly card = h('div', { class: 'mp__card' });

  private view: MapView | null = null;
  private plan: MapPlan | null = null;
  private planned: CityLayout | null = null;
  private pinned: Pinned[] = [];
  private chosen: Pinned | null = null;
  private readonly look: Look = { x: 0, y: 0, z: 1 };
  private readonly shown: Look = { x: 0, y: 0, z: 0 };
  private size: Size = { w: 1, h: 1 };
  private lim: Limits = { least: 0.3, most: 3 };
  private rem = 10;
  private left = 0;
  private flight: Flight | null = null;
  /** What a flung sheet still has (px/s). */
  private readonly fling = { x: 0, y: 0 };
  private readonly fingers = new Map<number, { x: number; y: number; at: number }>();
  private press: { x: number; y: number } | null = null;
  private dragging = false;
  private frame = 0;
  private last = 0;
  private timers: number[] = [];
  private sharpAt = 0;
  private opening = false;
  private visits = 0;
  private readonly refit = () => this.fit();

  constructor(private readonly hooks: MapHooks) {
    for (let i = 0; i < FOLDS; i++) {
      // (Without a size there is nothing on it: `paintRest`.)
      const canvas = h('canvas', { width: 0, height: 0 });
      const shade = h('i', null);
      const el = h('div', { class: 'mp__fold', style: `left:${(i * FOLD).toFixed(2)}px;width:${(FOLD + LAP).toFixed(2)}px;height:${S.h}px` }, canvas, shade);
      this.folds.push({ el, canvas, shade });
      // (The graphics card went, and the paint with it: render/canvases.ts.)
      canvas.addEventListener('contextrestored', () => this.view && this.paintFold(i));
    }
    this.fine.addEventListener('contextrestored', () => this.sharpen(this.look));
    const hand = (side: 'l' | 'r') => {
      const el = h('div', { class: `mp__hand mp__hand--${side}` });
      // Turned inside, so that the hand itself travels along the sheet.
      el.innerHTML = `<div><i></i>${gloveSvg('grab', { ink: 4.6 })}</div>`;
      return el;
    };
    this.hands = [hand('l'), hand('r')];
    this.sheet.append(h('div', { class: 'mp__under' }), h('div', { class: 'mp__folds' }, ...this.folds.map((f) => f.el)), this.fine, ...this.hands);
    this.me = h('div', { class: 'mp__me' }, h('i', { class: 'mp__ping' }), h('div', { class: 'mp__way' }), h('div', { class: 'mp__face' }), h('span', null, HERO));
    this.me.querySelector('.mp__way')!.innerHTML = '<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M58 22L78 40L58 58Z" fill="#fff" stroke="#0b1030" stroke-width="4" stroke-linejoin="round"/></svg>';
    this.me.querySelector('.mp__face')!.innerHTML = art(carFront(), { ink: 4, rim: 5, box: '-10 -10 120 120' });
    this.lift.append(this.sheet, this.pins);
    this.desk.append(this.lift);
    const step = (way: 'prev' | 'next') => h('button', { type: 'button', hidden: true, tabindex: '-1', 'data-action': 'map-step', 'data-page': way });
    const zoom = (action: string, name: 'plus' | 'minus', label: string) => blocking(h('button', { type: 'button', class: 'ps-btn ps-btn--icon ps-btn--white ps-press', 'data-action': action, 'aria-label': label }, icon(name)));
    this.el = blocking(
      h('section', { class: 'ps-screen mp', 'data-screen': 'map', role: 'dialog', 'aria-label': 'Map of Handover' }, this.desk, backButton(), this.key, h('div', { class: 'mp__zoom' }, zoom('map-in', 'plus', 'Closer'), zoom('map-out', 'minus', 'Further away')), this.card, h('p', { class: 'mp__small' }, FINE.map), step('prev'), step('next')),
    );
    this.listen();
  }

  show(view: MapView): void {
    this.view = view;
    if (this.planned !== view.layout) {
      this.plan = planMap(view.layout);
      this.planned = view.layout;
    }
    this.stop();
    this.measure();
    this.setPins(view);
    this.choose(null);
    window.addEventListener('resize', this.refit);
    this.open();
  }

  /** Off the screen: the paper is put away, and what it was painted on given back. */
  leave(): void {
    if (!this.view) return;
    this.view = null;
    this.stop();
    window.removeEventListener('resize', this.refit);
    this.hooks.cue('paperShuffle', 0.5);
    // Not while it is still being pulled down.
    this.timers.push(window.setTimeout(() => {
      for (const { canvas } of this.folds) canvas.width = canvas.height = 0;
      this.fine.width = this.fine.height = 0;
      this.el.classList.remove('is-going');
    }, 500));
  }

  handle(action: string, el: HTMLElement): boolean {
    if (!action.startsWith('map-') || !this.view) return false;
    switch (action) {
      case 'map-pin': {
        const p = this.pinned.find((q) => q.el === el);
        if (!p) return true;
        this.hooks.tap();
        this.choose(p);
        this.fly(this.seen(p));
        // With keys, the next press goes there.
        if (this.hooks.keys()) this.card.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true });
        return true;
      }
      case 'map-next':
        this.hooks.tap();
        this.next(el.dataset.kind as MapPinKind);
        return true;
      case 'map-step':
        this.step(el.dataset.page === 'prev' ? -1 : 1);
        return true;
      case 'map-in':
      case 'map-out': {
        this.hooks.tap();
        // Over what is chosen, when that is on the screen; over the middle otherwise.
        const { w, h: tall } = this.size;
        let [px, py] = this.chosen ? this.screenOf(this.chosen.x, this.chosen.z) : [w / 2, tall / 2];
        if (px < 0 || py < 0 || px > w || py > tall) [px, py] = [w / 2, tall / 2];
        const to = leaned(this.look, this.size, this.lim, px, py, action === 'map-in' ? 1.7 : 1 / 1.7, { x: 0, y: 0, z: 1 });
        this.fly(bounded(to, this.size, this.lim, to), 0.3);
        return true;
      }
      case 'map-go': {
        const p = this.chosen;
        if (!p || p.pin.locked) return true;
        // Into the paper, at that place.
        this.stop();
        const [x, y] = this.screenOf(p.x, p.z);
        this.lift.style.transformOrigin = `${x.toFixed(0)}px ${y.toFixed(0)}px`;
        this.el.classList.add('is-going');
        this.hooks.go(p.pin);
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------------------------ The pins

  private setPins(view: MapView): void {
    const order = (k: MapPinKind) => PIN_ORDER.indexOf(k);
    const list = view.pins.filter((p) => p.kind !== 'hero').sort((a, b) => order(a.kind) - order(b.kind) || a.z - b.z);
    const at = spread(list, APART);
    this.pinned = list.map((pin, i) => {
      const el = blocking(h('button', { type: 'button', class: 'mp__pin ps-press', 'data-kind': pin.kind, 'data-action': 'map-pin', 'aria-label': [pin.label, pin.sub].filter(Boolean).join('. ') }, h('span', null)));
      el.firstElementChild!.innerHTML = pinSvg(pin);
      // What stands further south stands in front.
      el.style.zIndex = String(Math.round(at[i].z + 1000) + (pin.kind === 'mission' ? 3000 : 0));
      return { pin, x: at[i].x, z: at[i].z, el };
    });
    (this.me.querySelector('.mp__way') as HTMLElement).style.transform = `rotate(${view.hero.heading.toFixed(3)}rad)`;
    this.pins.replaceChildren(this.path, ...this.pinned.map((p) => p.el), this.me);
    const count = new Map<MapPinKind, number>();
    for (const p of list) count.set(p.kind, (count.get(p.kind) ?? 0) + 1);
    const chip = (kind: MapPinKind, picture: string, n: number) => {
      const b = blocking(h('button', { type: 'button', class: 'mp__chip ps-press', 'data-action': 'map-next', 'data-kind': kind, 'aria-label': `${KINDS[kind].name}${n ? `, ${n}` : ''}` }, h('span', null), n > 1 ? h('b', null, String(n)) : null));
      b.firstElementChild!.innerHTML = picture;
      return b;
    };
    this.key.replaceChildren(
      chip('hero', art(carFront(), { ink: 4, rim: 0, box: '-6 -6 112 112' }), 0),
      ...PIN_ORDER.flatMap((k) => (count.has(k) ? [chip(k, pinSvg({ id: k, kind: k }), count.get(k)!)] : [])),
    );
    // The keys begin with what one most likely came for: questions, while there are any.
    (this.key.children[1] ?? this.key.children[0]).setAttribute('data-default', '');
  }

  private choose(p: Pinned | null): void {
    if (p === this.chosen && p) return;
    this.chosen?.el.classList.remove('is-chosen');
    this.chosen = p;
    this.path.replaceChildren();
    this.key.querySelectorAll('.is-on').forEach((e) => e.classList.remove('is-on'));
    if (!p) {
      this.card.replaceChildren();
      this.card.classList.remove('is-open');
      return;
    }
    p.el.classList.add('is-chosen');
    this.key.querySelector(`[data-kind="${p.pin.kind}"]`)?.classList.add('is-on');
    const { pin } = p;
    const d = Math.hypot(pin.x - this.view!.hero.x, pin.z - this.view!.hero.z);
    const pic = h('div', { class: 'mp__pic' });
    pic.innerHTML = pinSvg(pin);
    const go = blocking(h('button', { type: 'button', class: 'ps-btn ps-btn--coral ps-press mp__go', 'data-action': 'map-go', 'data-default': true, disabled: pin.locked === true }, h('span', { class: 'ps-btn__label' }, pin.locked ? 'Not yet' : KINDS[pin.kind].go)));
    this.card.replaceChildren(pic, h('h3', { class: pin.label.length > 19 ? 'is-long' : '' }, pin.label), ...(pin.sub ? [h('p', null, pin.sub)] : []), h('small', null, d < 25 ? 'You are standing on it.' : `${formatDistance(d)}, as the pigeon flies`), go);
    this.card.classList.add('is-open');
    play(this.card, [{ transform: 'translateX(8rem) rotate(7deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], 300);
    play(pic, [{ transform: 'scale(.3) rotate(-30deg)' }, { transform: 'scale(.3) rotate(-30deg)', offset: 0.3 }, { transform: 'none' }], 480);
    this.shown.z = 0;
    this.place();
  }

  /** The next one of a kind, starting with the one nearest to the car; the car itself for its own button. */
  private next(kind: MapPinKind): void {
    if (kind === 'hero') {
      this.choose(null);
      this.key.querySelector('[data-kind="hero"]')?.classList.add('is-on');
      const { hero } = this.view!;
      this.fly(framing([hero], this.size, this.room(false), this.lim, Math.max(this.look.z, this.near), { x: 0, y: 0, z: 1 }));
      return;
    }
    const { hero } = this.view!;
    const all = this.pinned.filter((p) => p.pin.kind === kind).sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z));
    if (all.length === 0) return;
    const p = all[(all.indexOf(this.chosen!) + 1) % all.length];
    this.choose(p);
    this.fly(this.seen(p));
  }

  private step(by: number): void {
    const n = this.pinned.length;
    if (n === 0) return;
    const i = this.chosen ? this.pinned.indexOf(this.chosen) : by > 0 ? -1 : 0;
    const p = this.pinned[(i + by + n) % n];
    this.hooks.tap();
    this.choose(p);
    this.fly(this.seen(p));
  }

  // ------------------------------------------------------------------------------ Where one looks

  /** As near as one gets without asking for more. */
  private get near(): number {
    return Math.min(this.lim.most, this.rem * 0.11);
  }

  /** What is free of the screen for places, with the card up or not (px): a pin stands up from its place, a big one a good way. */
  private room(card: boolean, tall = 0): Room {
    return { l: this.left + 2.5 * this.rem, r: (card ? 28 : 5) * this.rem, t: (7 + tall) * this.rem, b: 4 * this.rem };
  }

  /** A pin, comfortably: where it is now if it can be seen already, or with some of its neighbourhood. */
  private seen(p: Pinned): Look {
    return framing([p], this.size, this.room(true, p.pin.kind === 'mission' ? 9 : 6), this.lim, Math.max(this.look.z, this.near * 0.8), { x: 0, y: 0, z: 1 });
  }

  private screenOf(x: number, y: number): [number, number] {
    const { look, size } = this;
    return [size.w / 2 + (x - look.x) * look.z, size.h / 2 + (y - look.y) * look.z];
  }

  private measure(): void {
    const r = this.el.parentElement?.getBoundingClientRect();
    this.size = { w: r?.width || window.innerWidth, h: r?.height || window.innerHeight };
    this.rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
    this.left = parseFloat(getComputedStyle(this.el).paddingLeft) || this.rem * 1.2;
    this.lim = limits(this.size, this.rem);
  }

  private fit(): void {
    if (!this.view) return;
    this.measure();
    bounded(this.look, this.size, this.lim, this.look);
    this.shown.z = 0;
    this.place();
    this.settle();
  }

  private place(): void {
    const { look, shown, size } = this;
    if (look.x === shown.x && look.y === shown.y && look.z === shown.z) return;
    const tx = size.w / 2 - (look.x - S.x) * look.z;
    const ty = size.h / 2 - (look.y - S.y) * look.z;
    this.sheet.style.transform = `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) scale(${look.z.toFixed(5)})`;
    this.pins.style.transform = `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0)`;
    if (look.z !== shown.z) {
      // Pins keep their size, more or less: from far away they are smaller, so as not to be a hedge.
      const k = 0.62 + 0.38 * clamp01((look.z - this.lim.least) / (this.near - this.lim.least));
      const put = (el: HTMLElement, x: number, y: number) => (el.style.transform = `translate(${((x - S.x) * look.z).toFixed(1)}px,${((y - S.y) * look.z).toFixed(1)}px) scale(${k.toFixed(3)})`);
      for (const p of this.pinned) put(p.el, p.x, p.z);
      const { hero } = this.view!;
      put(this.me, hero.x, hero.z);
      if (this.chosen) {
        const d = route((hero.x - S.x) * look.z, (hero.z - S.y) * look.z, (this.chosen.x - S.x) * look.z, (this.chosen.z - S.y) * look.z);
        this.path.innerHTML = `<svg width="1" height="1" aria-hidden="true"><path d="${d}"/><path d="${d}"/><path d="${d}"/></svg>`;
      }
    }
    shown.x = look.x;
    shown.y = look.y;
    shown.z = look.z;
  }

  /** Paint what is in view as sharp as the screen, once nothing has moved for a moment. */
  private settle(delay = STILL): void {
    window.clearTimeout(this.sharpAt);
    this.sharpAt = window.setTimeout(() => this.sharpen(this.look), delay);
  }

  private sharpen(at: Look): void {
    if (!this.plan || !this.view) return;
    const { size, fine } = this;
    let dpr = Math.min(window.devicePixelRatio || 1, 3);
    // Three million pixels are enough paper for anybody.
    dpr *= Math.min(1, Math.sqrt(3.2e6 / (size.w * size.h * dpr * dpr)));
    const scale = at.z * dpr;
    if (scale < this.base * 1.12) {
      fine.style.visibility = 'hidden';
      return;
    }
    const x0 = Math.max(S.x, at.x - size.w / 2 / at.z);
    const y0 = Math.max(S.y, at.y - size.h / 2 / at.z);
    const x1 = Math.min(S.x + S.w, at.x + size.w / 2 / at.z);
    const y1 = Math.min(S.y + S.h, at.y + size.h / 2 / at.z);
    if (x1 <= x0 || y1 <= y0) return;
    const [w, h_] = [Math.ceil((x1 - x0) * scale), Math.ceil((y1 - y0) * scale)];
    if (fine.width !== w || fine.height !== h_) {
      fine.width = w;
      fine.height = h_;
    }
    const ctx = fine.getContext('2d', { alpha: false });
    if (!ctx) return;
    drawMap(ctx, this.plan, scale, { x: x0, y: y0, w: w / scale, h: h_ / scale });
    Object.assign(fine.style, { left: `${(x0 - S.x).toFixed(3)}px`, top: `${(y0 - S.y).toFixed(3)}px`, width: `${(w / scale).toFixed(3)}px`, height: `${(h_ / scale).toFixed(3)}px`, visibility: 'visible' });
  }

  /** Pixels to the metre of the sheet's own painting. */
  private get base(): number {
    return Math.max(0.8, Math.min(1.25, this.lim.least * Math.min(window.devicePixelRatio || 1, 3)));
  }

  private paintFold(i: number): void {
    if (!this.plan) return;
    const { canvas } = this.folds[i];
    const scale = this.base;
    canvas.width = Math.ceil((FOLD + LAP) * scale);
    canvas.height = Math.ceil(S.h * scale);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (ctx) drawMap(ctx, this.plan, scale, { x: S.x + i * FOLD, y: S.y, w: FOLD + LAP, h: S.h });
  }

  /** The folds whose turn has not come yet. */
  private paintRest(): void {
    for (let i = 0; i < FOLDS; i++) if (this.folds[i].canvas.width === 0) this.paintFold(i);
  }

  // ---------------------------------------------------------------------------------- Opening it

  /** Where the first look comes to rest: the car, and what it should see to next. */
  private first(): { look: Look; pin: Pinned | null } {
    const pin = this.pinned.find((p) => p.pin.kind === 'mission' && !p.pin.locked) ?? null;
    const { hero } = this.view!;
    const look = framing(pin ? [hero, pin] : [hero], this.size, this.room(pin !== null, pin && pin.z < hero.z ? 9 : 3), this.lim, this.near, { x: 0, y: 0, z: 1 });
    return { look, pin };
  }

  private open(): void {
    const { least } = this.lim;
    Object.assign(this.look, { x: S.x + S.w / 2, y: S.y + S.h / 2, z: least });
    this.shown.z = 0;
    this.fine.style.visibility = 'hidden';
    this.el.classList.remove('is-going', 'is-ready');
    this.lift.style.transformOrigin = '';
    this.place();
    const { look, pin } = this.first();
    const first = this.visits++ === 0;
    if (this.hooks.reduced()) {
      for (let i = 0; i < FOLDS; i++) this.paintFold(i);
      Object.assign(this.look, look);
      this.place();
      this.sharpen(look);
      this.ready(pin);
      return;
    }
    this.opening = true;
    this.unfold();
    // Painted a fold to a frame, while the folded paper is on its way up: nothing has to wait for it.
    let i = 0;
    const paint = () => {
      if (i >= FOLDS || !this.view) return;
      this.paintFold(i++);
      this.frame = requestAnimationFrame(paint);
    };
    this.frame = requestAnimationFrame(paint);
    this.timers.push(
      window.setTimeout(() => this.hooks.cue('paperShuffle', 0.8), T.pull * 1000),
      // Seen whole for a moment, longer the first time; and then in.
      window.setTimeout(() => {
        this.opening = false;
        // (A slow device may still be painting, and the flight takes its frames over.)
        this.paintRest();
        this.ready(pin);
        this.fly(look, 0.85, true);
      }, (T.done + (first ? 0.75 : 0.1)) * 1000),
    );
  }

  private ready(pin: Pinned | null): void {
    this.opening = false;
    this.el.classList.add('is-ready');
    if (pin) this.choose(pin);
    // The nearest ones come down first.
    const { hero } = this.view!;
    const far = [...this.pinned].sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z));
    far.forEach((p, i) => p.el.style.setProperty('--i', String(Math.min(i, 24))));
  }

  /** The folded sheet comes up in two hands, and they pull it open. */
  private unfold(): void {
    const n = 60;
    const flat = (t: number): number => {
      // The angle each fold stands at: nearly shut, open, and taut with a snap.
      const k = ease.inOut(span(t, T.pull, T.flat));
      return (1 - k) * 1.5 + ring(t, T.flat, 0.22, 3.4, 8);
    };
    const times = Array.from({ length: n + 1 }, (_, i) => (i / n) * T.done);
    const animate = (el: Element, f: (t: number) => Keyframe) => {
      el.animate?.(times.map((t) => ({ offset: t / T.done, ...f(t) })), { duration: T.done * 1000, fill: 'backwards', easing: 'linear' });
    };
    const half = (t: number) => (S.w * Math.cos(flat(t))) / 2;
    this.folds.forEach(({ el, shade }, i) => {
      animate(el, (t) => {
        const a = flat(t);
        // From its own place to where the accordion has it.
        const x = S.w / 2 - half(t) + i * FOLD * Math.cos(a) - i * FOLD;
        const z = i % 2 ? -FOLD * Math.sin(a) : 0;
        return { transform: `translate3d(${x.toFixed(2)}px,0,${z.toFixed(2)}px) rotateY(${(i % 2 ? -a : a).toFixed(4)}rad)` };
      });
      animate(shade, (t) => ({ opacity: (Math.abs(Math.sin(flat(t))) * (i % 2 ? 0.5 : 0.12)).toFixed(3) }));
    });
    this.hands.forEach((el, i) => animate(el, (t) => ({ transform: `translateX(${((i ? -1 : 1) * (S.w / 2 - half(t))).toFixed(2)}px)` })));
    animate(this.lift, (t) => {
      const up = ease.out3(span(t, 0, T.up));
      return { transform: `translateY(${((1 - up) * 115).toFixed(2)}%) rotate(${((1 - up) * -7 + ring(t, T.up, 1.6, 2.4, 6)).toFixed(2)}deg)` };
    });
  }

  /** A finger does not wait for the show. */
  private hurry(): void {
    if (!this.opening) return;
    const { pin, look } = this.first();
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    cancelAnimationFrame(this.frame);
    this.paintRest();
    for (const a of this.lift.getAnimations?.({ subtree: true }) ?? []) a.finish();
    this.ready(pin);
    this.fly(look, 0.5, true);
  }

  // --------------------------------------------------------------------------------- Moving about

  private fly(to: Look, seconds = 0.45, dive = false): void {
    this.fling.x = this.fling.y = 0;
    if (this.hooks.reduced()) {
      Object.assign(this.look, to);
      this.place();
      this.settle(0);
      this.hooks.point();
      return;
    }
    this.flight = { from: { ...this.look }, to: { ...to }, t: 0, seconds, dive };
    this.run();
  }

  private stop(): void {
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    window.clearTimeout(this.sharpAt);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.flight = null;
    this.opening = false;
    this.fling.x = this.fling.y = 0;
    this.fingers.clear();
    this.press = null;
    this.dragging = false;
    this.lift.getAnimations?.({ subtree: true }).forEach((a) => !(a instanceof CSSAnimation) && a.cancel());
  }

  private run(): void {
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.sharpAt);
    this.last = 0;
    const tick = (now: number) => {
      const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
      this.last = now;
      this.frame = this.move(dt) ? requestAnimationFrame(tick) : 0;
      this.place();
      if (!this.frame) {
        this.settle();
        this.hooks.point();
      }
    };
    this.frame = requestAnimationFrame(tick);
  }

  /** One frame of whatever is under way. False when it has come to rest. */
  private move(dt: number): boolean {
    const { flight: f, look, fling, size } = this;
    if (f) {
      f.t = Math.min(f.seconds, f.t + dt);
      const k = f.t / f.seconds;
      between(f.from, f.to, f.dive ? ease.inOut(k) ** 0.9 : ease.out3(k), look);
      if (k >= 1) this.flight = null;
      return k < 1;
    }
    const drag = Math.exp(-4.2 * dt);
    fling.x *= drag;
    fling.y *= drag;
    look.x -= (fling.x * dt) / look.z;
    look.y -= (fling.y * dt) / look.z;
    // Over the edge it comes back, however it got there.
    const home = bounded(look, size, this.lim, { x: 0, y: 0, z: 1 });
    const pull = 1 - Math.exp(-13 * dt);
    const [ox, oy, oz] = [home.x - look.x, home.y - look.y, home.z - look.z];
    look.x += ox * pull;
    look.y += oy * pull;
    look.z += oz * pull;
    if (ox * fling.x > 0) fling.x *= 0.8;
    if (oy * fling.y > 0) fling.y *= 0.8;
    const quiet = Math.hypot(fling.x, fling.y) < 12 && Math.hypot(ox, oy) * look.z < 0.4 && Math.abs(oz) / look.z < 0.002;
    if (quiet) Object.assign(look, home);
    return !quiet;
  }

  private listen(): void {
    const { desk } = this;
    desk.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || this.fingers.size >= 2) return;
      this.hurry();
      this.flight = null;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.fling.x = this.fling.y = 0;
      window.clearTimeout(this.sharpAt);
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, at: e.timeStamp });
      if (this.fingers.size === 1) {
        this.press = { x: e.clientX, y: e.clientY };
        this.dragging = false;
      } else this.dragging = true;
    });
    desk.addEventListener('pointermove', (e) => this.drag(e));
    const up = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId)) return;
      if (this.fingers.size > 0) return;
      this.el.classList.remove('is-held');
      // A finger that stopped before it let go did not throw anything.
      if (e.timeStamp - this.last > 70) this.fling.x = this.fling.y = 0;
      this.run();
    };
    desk.addEventListener('pointerup', up);
    desk.addEventListener('pointercancel', up);
    // What was dragged was not pressed; what was pressed beside the pins puts the card away.
    desk.addEventListener(
      'click',
      (e) => {
        if (this.dragging) {
          e.stopPropagation();
          e.preventDefault();
          this.dragging = false;
        } else if (!(e.target as Element).closest('[data-action]')) this.choose(null);
      },
      true,
    );
    desk.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (!this.view || this.opening) return;
        this.flight = null;
        const r = this.desk.getBoundingClientRect();
        // A pinch on a trackpad comes as a wheel with ctrl held, in much smaller steps.
        const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : e.ctrlKey ? 0.011 : 0.0016));
        leaned(this.look, this.size, this.lim, e.clientX - r.left, e.clientY - r.top, f, this.look);
        this.run();
      },
      { passive: false },
    );
    // A focused pin that is off the screen must not scroll the desk under the paper.
    desk.addEventListener('scroll', () => desk.scrollTo(0, 0));
    this.pins.addEventListener('focusin', (e) => {
      if (!this.hooks.keys()) return;
      const p = this.pinned.find((q) => q.el === e.target);
      if (!p) return;
      this.choose(p);
      this.fly(this.seen(p));
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== '+' && e.key !== '-' && e.key !== '=') return;
      this.handle(e.key === '-' ? 'map-out' : 'map-in', this.el);
    });
  }

  private drag(e: PointerEvent): void {
    const f = this.fingers.get(e.pointerId);
    if (!f || !this.view) return;
    const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
    if (!this.dragging) {
      if (!this.press || Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) < SLOP) return;
      this.dragging = true;
      this.el.classList.add('is-held');
      this.desk.setPointerCapture?.(e.pointerId);
    }
    const { look, size } = this;
    const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1];
    const dt = Math.max(1, e.timeStamp - f.at) / 1000;
    if (other) {
      // Two fingers: what was between them stays between them.
      const r = this.desk.getBoundingClientRect();
      const before = Math.hypot(f.x - other.x, f.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      leaned(look, size, this.lim, (e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top, before > 1 ? after / before : 1, look);
      look.x -= dx / 2 / look.z;
      look.y -= dy / 2 / look.z;
      this.fling.x = this.fling.y = 0;
    } else {
      // Beyond the edge the paper is heavier.
      const home = bounded(look, size, this.lim, { x: 0, y: 0, z: 1 });
      const soft = (d: number, over: number) => (d * over > 0 ? d * 0.35 : d);
      look.x -= soft(dx, home.x - look.x) / look.z;
      look.y -= soft(dy, home.y - look.y) / look.z;
      const k = 1 - Math.exp(-dt / 0.04);
      this.fling.x += (dx / dt - this.fling.x) * k;
      this.fling.y += (dy / dt - this.fling.y) * k;
    }
    f.x = e.clientX;
    f.y = e.clientY;
    f.at = e.timeStamp;
    this.last = e.timeStamp;
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.place();
      });
    }
  }
}
