/**
 * Where to go: little enamel pins over the thing itself, or at the edge of the screen with a beak
 * that points to it. A mission is a big question mark, because nobody here is sure about you.
 */
import type { WaypointView } from '../../contracts/story';
import { ARROW_GEOMETRY, newArrowPlacement, placeAngle, type ArrowZones } from '../arrow';
import { glove } from '../art/glove';
import { INK, placed, star } from '../art/ink';
import { h, text } from '../dom';
import { formatDistance } from '../format';
import { layoutWord, letterSprite, PAINTS, STICKER_SHAPE } from '../lettering/word';
import { giveWay } from './layout';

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

const within = (b: Box | null, x: number, y: number): boolean => b !== null && x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1;

class Pin {
  readonly el: HTMLElement;
  private readonly face: HTMLElement;
  private readonly beak: HTMLElement;
  private readonly dist = text('');
  private readonly name = text('');
  private readonly nameEl: HTMLElement;
  id = '';
  private kind = '';
  private s = { on: false, x: NaN, y: NaN, edge: false, under: false, behind: false, a: NaN, d: -1, label: '' };

  constructor() {
    this.face = h('div', { class: 'hw__face' });
    this.beak = h('div', { class: 'hw__beak' });
    this.beak.innerHTML = `<svg viewBox="0 0 72 72" aria-hidden="true"><path d="M44 19L70.5 36L44 53Z" fill="#fff" stroke="${INK}" stroke-width="3.6" stroke-linejoin="round"/></svg>`;
    this.nameEl = h('div', { class: 'hw__name' }, this.name);
    this.el = h('div', { class: 'hw', 'aria-hidden': 'true' }, h('div', { class: 'hw__bob' }, this.beak, this.face), h('div', { class: 'hw__dist' }, this.dist), this.nameEl);
  }

  /** `under` a hint it goes out; `behind` another pin it says nothing. */
  show(w: WaypointView, x: number, y: number, edge: boolean, under: boolean, behind: boolean): void {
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
    if (behind !== s.behind) {
      s.behind = behind;
      this.el.classList.toggle('is-behind', behind);
    }
    x = Math.round(x * 2) / 2;
    y = Math.round(y * 2) / 2;
    if (x !== s.x || y !== s.y) {
      s.x = x;
      s.y = y;
      this.el.style.transform = `translate(${x}px,${y}px)`;
    }
    if (edge) {
      const a = Math.round(w.angle * 50) / 50;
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
  private rem = 10;
  /** What a hint covers, and the card that brings a sticker, each grown by a pin's own size. */
  private cover: Box | null = null;
  private card: Box | null = null;
  /** And where the points of a chain stand. */
  private points: Box | null = null;
  private overPoints = false;
  /** This frame's pins, where they stand, how far they have to point, and which give way to another. */
  private readonly row: Pin[] = [];
  private readonly x = new Float32Array(MAX);
  private readonly y = new Float32Array(MAX);
  private readonly away = new Float32Array(MAX);
  private readonly under = new Uint8Array(MAX);
  private readonly gives = new Uint8Array(MAX);

  setZones(z: ArrowZones): void {
    this.zones = z;
    this.rem = (z.reach / ARROW_GEOMETRY.reach) * 10;
  }

  /** Pins go out under a hint: half of one looking out from behind it is worse than none. */
  setCover(b: Box | null): void {
    this.cover = b;
  }

  /** And under a sticker's card, if they stand over their own places: those at the edge go round it. */
  setCard(b: Box | null): void {
    this.card = b;
  }

  /** But over the points of a chain they stay: those stand where a roof is that is to be got on to, and make way (`onPoints`). */
  setPoints(b: Box | null): void {
    this.points = b;
  }

  /** Does a pin stand on them? */
  get onPoints(): boolean {
    return this.overPoints;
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
    this.overPoints = false;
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
      this.row[i] = pin;
      const edge = w.offScreen && this.zones !== null;
      if (edge) placeAngle(w.angle, this.zones!, this.place);
      const x = (this.x[i] = edge ? this.place.x : w.x);
      const y = (this.y[i] = edge ? this.place.y : w.y);
      const under = within(this.cover, x, edge ? y : y - RAISED) || (!edge && within(this.card, x, y - RAISED));
      this.under[i] = under ? 1 : 0;
      if (!edge && !under && within(this.points, x, y - RAISED)) this.overPoints = true;
      // One that has gone out has nothing to say to its neighbours.
      this.away[i] = under ? 1e9 : w.distance;
    }
    giveWay(n, this.x, this.y, this.away, this.rem, this.gives);
    for (let i = 0; i < n; i++) {
      this.row[i].show(list[i], this.x[i], this.y[i], list[i].offScreen && this.zones !== null, this.under[i] === 1, this.gives[i] === 1);
    }
  }
}
