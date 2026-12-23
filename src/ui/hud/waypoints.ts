/**
 * Where to go: little enamel pins over the thing itself, or at the edge of the screen with a beak
 * that points to it. A mission is a big question mark, because nobody here is sure about you.
 */
import type { WaypointView } from '../../contracts/story';
import { newArrowPlacement, placeAngle, type ArrowZones } from '../arrow';
import { glove } from '../art/glove';
import { INK, placed, star } from '../art/ink';
import { h, text } from '../dom';
import { formatDistance } from '../format';
import { layoutWord, letterSprite, PAINTS, STICKER_SHAPE } from '../lettering/word';

const MAX = 10;
/** The middle of a pin stands this far above its place (px, on a phone). */
const RAISED = 26;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const pin = (fill: string, inside: string) =>
  `<svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="27" fill="#fff"/><circle cx="30" cy="30" r="24.5" fill="${INK}"/><circle cx="30" cy="30" r="20.5" fill="${fill}"/><path d="M15.5 24A16 16 0 0 1 27 14.4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".55"/>${inside}</svg>`;

const FACES: Record<WaypointView['kind'], () => string> = {
  mission: () => {
    const { letters } = layoutWord('?', STICKER_SHAPE);
    return letterSprite(letters[0].glyph, STICKER_SHAPE, PAINTS.mustard).svg;
  },
  objective: () => pin('#ff6b57', `<path d="${star(30, 31, 13.5, 6)}" fill="#fff" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round" paint-order="stroke"/>`),
  course: () =>
    pin(
      '#19c6b5',
      `<path d="M22 45V16" stroke="${INK}" stroke-width="4.4" stroke-linecap="round"/><path d="M22 17H43L38 24L43 31H22Z" fill="#fff" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/><path d="M22 17H29V24H22ZM29 24H36V31H29Z" fill="${INK}"/>`,
    ),
  person: () => pin('#ffcf3f', `<g transform="translate(8 6.5) scale(.44)">${glove('open', { ink: 6 })}</g>`),
  glove: () => pin('#ff9ec4', `<g transform="translate(8 7) scale(.44)">${placed(glove('point', { ink: 6 }), { turn: 28 })}</g>`),
};

class Pin {
  readonly el: HTMLElement;
  private readonly face: HTMLElement;
  private readonly beak: HTMLElement;
  private readonly dist = text('');
  private readonly name = text('');
  private readonly nameEl: HTMLElement;
  id = '';
  private kind = '';
  private s = { on: false, x: NaN, y: NaN, edge: false, under: false, a: NaN, d: -1, label: '' };

  constructor() {
    this.face = h('div', { class: 'hw__face' });
    this.beak = h('div', { class: 'hw__beak' });
    this.beak.innerHTML = `<svg viewBox="0 0 72 72" aria-hidden="true"><path d="M44 19L70.5 36L44 53Z" fill="#fff" stroke="${INK}" stroke-width="3.6" stroke-linejoin="round"/></svg>`;
    this.nameEl = h('div', { class: 'hw__name' }, this.name);
    this.el = h('div', { class: 'hw', 'aria-hidden': 'true' }, h('div', { class: 'hw__bob' }, this.beak, this.face), h('div', { class: 'hw__dist' }, this.dist), this.nameEl);
  }

  show(w: WaypointView, x: number, y: number, angle: number, edge: boolean, under: boolean): void {
    const s = this.s;
    if (w.kind !== this.kind) {
      this.kind = w.kind;
      this.el.dataset.kind = w.kind;
      this.face.innerHTML = FACES[w.kind]();
    }
    if (!s.on) {
      s.on = true;
      this.el.classList.add('is-on');
    }
    if (edge !== s.edge) {
      s.edge = edge;
      this.el.classList.toggle('is-edge', edge);
    }
    if (under !== s.under) {
      s.under = under;
      this.el.classList.toggle('is-under', under);
    }
    x = Math.round(x * 2) / 2;
    y = Math.round(y * 2) / 2;
    if (x !== s.x || y !== s.y) {
      s.x = x;
      s.y = y;
      this.el.style.transform = `translate(${x}px,${y}px)`;
    }
    if (edge) {
      const a = Math.round(angle * 50) / 50;
      if (a !== s.a) {
        s.a = a;
        this.beak.style.transform = `rotate(${a}rad)`;
        // The distance stands on the badge's inner side, away from the beak.
        this.el.dataset.side = Math.cos(a) > 0.5 ? 'right' : Math.cos(a) < -0.5 ? 'left' : Math.sin(a) > 0 ? 'bottom' : 'top';
      }
    }
    // To the nearest 5 m far away and to the metre close by, so the label does not flicker.
    const d = w.distance <= 0 ? 0 : w.distance < 30 ? Math.round(w.distance) : Math.round(w.distance / 5) * 5;
    if (d !== s.d) {
      s.d = d;
      this.dist.data = d > 0 ? formatDistance(d) : '';
    }
    const label = w.label ?? '';
    if (label !== s.label) {
      s.label = label;
      this.name.data = label;
      this.nameEl.hidden = label === '';
    }
  }

  hide(): void {
    this.id = '';
    if (!this.s.on) return;
    this.s.on = false;
    this.el.classList.remove('is-on');
  }
}

export class Waypoints {
  readonly el = h('div', { class: 'hud__points' });
  private readonly pins: Pin[] = [];
  private readonly place = newArrowPlacement();
  private zones: ArrowZones | null = null;
  /** What a hint covers, grown by a pin's own size. */
  private cover: Box | null = null;

  setZones(z: ArrowZones): void {
    this.zones = z;
  }

  /** Pins go out under a hint: half of one looking out from behind it is worse than none. */
  setCover(b: Box | null): void {
    this.cover = b;
  }

  private under(x: number, y: number): boolean {
    const c = this.cover;
    return c !== null && x > c.x0 && x < c.x1 && y > c.y0 && y < c.y1;
  }

  /** Every frame: a pin keeps its waypoint for as long as the waypoint is there. */
  set(list: readonly WaypointView[], count: number): void {
    const n = Math.min(count, list.length, MAX);
    for (const p of this.pins) {
      if (p.id === '') continue;
      let there = false;
      for (let i = 0; i < n && !there; i++) there = list[i].id === p.id;
      if (!there) p.hide();
    }
    for (let i = 0; i < n; i++) {
      const w = list[i];
      let pin: Pin | undefined;
      let free: Pin | undefined;
      for (const p of this.pins) {
        if (p.id === w.id) pin = p;
        else if (p.id === '') free ??= p;
      }
      if (!pin) {
        pin = free;
        if (!pin) {
          pin = new Pin();
          this.pins.push(pin);
          this.el.append(pin.el);
        }
        pin.id = w.id;
      }
      if (w.offScreen && this.zones) {
        placeAngle(w.angle, this.zones, this.place);
        pin.show(w, this.place.x, this.place.y, w.angle, true, this.under(this.place.x, this.place.y));
      } else pin.show(w, w.x, w.y, 0, false, this.under(w.x, w.y - RAISED));
    }
  }
}
