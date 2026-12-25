/**
 * The card for when there is no picture and none to be had (DESIGN §15.8): the browser keeps the graphics
 * card from this page. It says what brings it back, soonest first, and how long it will be. It is all there
 * is to see then, so it covers everything but the rotate card.
 */
import { gloveSvg } from './art/glove';
import { area, box, disc, draw, fine, inside, marks, part, svg as drawing, tube } from './art/ink';
import { TOY as T, eyes } from './art/props';
import { STAND_BY } from './copy/standBy';
import { blocking, button, h, svg, text } from './dom';
import { icon, type IconName } from './icons';
import { logoSvg } from './logo';

export interface StandByOptions {
  /** `blocked`: kept from this page for a while; `off`: there is none to be had. */
  why: 'blocked' | 'off';
  /** Seconds until it ought to come back. */
  left: number;
  /** A page loaded now would have it: the card gets a button for that (`onReload`). */
  ready: boolean;
  /** The key that loads a page afresh; null where there are no keys. */
  key: string | null;
  /** The small print: what happened, for somebody to read out. */
  small: string | null;
}

/** So much longer than it ought to have taken (s), and it is not coming. */
const TOO_LATE = -40;

const GLASS = box(12, 22, 60, 54, 9);
/** A television with its test card on, and the car's eyes in the middle of that. */
const TELEVISION = drawing(
  draw([
    part(tube('M44 16L30 -1', 3, T.grey), tube('M44 16L60 -4', 3, T.grey)),
    part(area(box(20, 80, 11, 11, 3), T.navy), area(box(69, 80, 11, 11, 3), T.navy)),
    part(area(box(3, 13, 94, 72, 12), T.coral)),
    fine(area(GLASS, T.navy)),
    inside(
      GLASS,
      ...[T.white, T.mustard, T.sky, T.green, T.pink, T.cherry, T.purple].map((c, i) => area(box(12 + i * 8.6, 22, 8.7, 38), c)),
      ...[T.ink, T.grey, T.navyL, T.white, T.ink].map((c, i) => area(box(12 + i * 12, 60, 12.1, 16), c)),
    ),
    fine(area(disc(42, 47, 18.5), T.orange)),
    ...eyes(42, 44, 17, 7.6, 0.7, 0.75),
    marks(tube('M36 57.5Q42 53 48 57.5', 2.8, T.ink)),
    fine(area(disc(84.5, 32, 6), T.cream), area(disc(84.5, 48, 6), T.cream)),
    marks(tube('M84.5 32V28', 2.2, T.ink), tube('M84.5 48L88 46', 2.2, T.ink), tube('M80 61H89M80 66H89M80 71H89', 2.2, T.coralD)),
  ]),
  '-8 -14 116 114',
);
/** The two ends of its cable: one goes off to the wall, the other up behind the set. */
const PLUG = drawing(draw([part(tube('M-150 50H22', 7, T.navy)), fine(area(box(66, 35, 24, 7, 2), T.mustard), area(box(66, 58, 24, 7, 2), T.mustard)), part(area(box(20, 28, 50, 44, 11), T.cream))]), '-40 15 140 70');
const SOCKET = drawing(draw([part(tube('M78 50H90C114 50 116 25 95 12C74 0 52 -8 52 -60', 7, T.navy)), part(area(box(28, 24, 52, 52, 11), T.cream)), marks(area(box(28, 35, 15, 7, 2), T.ink), area(box(28, 58, 15, 7, 2), T.ink))]), '0 15 140 70');

export class StandByCard {
  readonly el: HTMLElement;
  open = false;
  private readonly why = text('');
  /** What helps at once, and what helps after that. */
  private readonly first = new Way();
  private readonly then = new Way();
  private readonly ways = h('div', { class: 'sb__ways' }, this.first.el, this.then.el);
  private readonly go = button('reload', STAND_BY.ready.button, { variant: 'coral', extra: { 'data-default': true } });
  private readonly small = h('p', { class: 'sb__small' });

  constructor() {
    const end = (cls: string, thing: string) => {
      const el = h('span', { class: `sb__end ${cls}` });
      el.innerHTML = thing + gloveSvg('grab', { ink: 5 });
      return el;
    };
    const set = h('span', { class: 'sb__set' });
    set.innerHTML = TELEVISION;
    this.el = blocking(
      h(
        'div',
        { class: 'sb', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': 'The picture is gone' },
        h('div', { class: 'sb__stage', 'aria-hidden': 'true' }, end('sb__end--b', SOCKET), set, end('sb__end--a', PLUG)),
        h('div', { class: 'sb__words' }, h('div', { class: 'sb__title' }, svg(logoSvg({ word: 'PICTURE?' }))), h('p', { class: 'sb__why' }, this.why), this.ways, this.go, h('p', { class: 'sb__saved' }, STAND_BY.saved), this.small),
      ),
    );
  }

  show(o: StandByOptions): void {
    const off = o.why === 'off' || o.left < TOO_LATE;
    const { blocked, off: none, ready } = STAND_BY;
    this.why.data = o.ready ? ready.why : off ? none.why : blocked.why;
    this.ways.hidden = o.ready;
    this.go.hidden = !o.ready;
    if (off) {
      this.first.say('restart', none.again);
      this.then.say(o.key ? 'sliders' : 'moon', o.key ? none.setting : none.phone);
    } else {
      this.first.say(o.key ? { key: o.key } : 'restart', o.key ? blocked.key : blocked.phone);
      const left = Math.max(0, Math.ceil(o.left));
      this.then.say({ time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` }, left > 0 ? blocked.wait : blocked.late);
    }
    this.small.hidden = !o.small;
    this.small.textContent = o.small && `*${o.small}`;
    this.open = true;
    this.el.classList.add('is-open');
  }

  hide(): void {
    this.open = false;
    this.el.classList.remove('is-open');
  }
}

/** One thing that helps: what to press or to watch, and what it does. */
class Way {
  private readonly sign = h('span', { class: 'sb__sign' });
  private readonly line = text('');
  readonly el = h('p', { class: 'sb__way' }, this.sign, h('span', null, this.line));
  private shown = '';

  say(sign: { key: string } | { time: string } | IconName, line: string): void {
    this.line.data = line;
    const now = JSON.stringify(sign);
    if (now === this.shown) return;
    this.shown = now;
    if (typeof sign === 'string') this.sign.replaceChildren(icon(sign));
    else if ('key' in sign) this.sign.replaceChildren(h('span', { class: 'key' }, sign.key));
    else this.sign.replaceChildren(h('b', { role: 'timer' }, sign.time));
  }
}
