/**
 * The corner that keeps count, top right: a small cream speedometer whose last number is a question
 * mark, with the flow as a string of bulbs round its rim; beside it who the city thinks you are, how
 * far to the next name, and the bolts in your pocket.
 */
import type { HudMetaView } from '../../contracts/meta';
import { TOY } from '../art/props';
import { INK } from '../art/ink';
import { h, text } from '../dom';
import { formatCount } from '../format';
import { kick, release, sample } from '../motion';

/** The needle's sweep (degrees either side of straight up), and the speed at its last number. */
const SWEEP = 126;
const LAST = 200;
const BULBS = 12;

/** Where the needle points for a speed: even up to 200 km/h, then ever slower towards the "?". */
export function needleAngle(kmh: number): number {
  const even = SWEEP - 26;
  if (kmh <= LAST) return -SWEEP + (Math.max(0, kmh) / LAST) * (SWEEP + even);
  return even + 26 * (1 - Math.exp(-(kmh - LAST) / 60));
}

function dialSvg(): string {
  const at = (deg: number, r: number): [number, number] => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [50 + r * Math.cos(a), 50 + r * Math.sin(a)];
  };
  const f = (v: number) => v.toFixed(1);
  let marks = '';
  let minor = '';
  for (let v = 0; v <= LAST; v += 10) {
    const a = needleAngle(v);
    const [x0, y0] = at(a, 36.5);
    const [x1, y1] = at(a, v % 50 ? 33.4 : 30.6);
    const line = `M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`;
    if (v % 50) minor += line;
    else marks += line;
  }
  const label = (s: string, deg: number, size: number, fill: string) => {
    const [x, y] = at(deg, 22.6);
    return `<text x="${f(x)}" y="${f(y + size * 0.36)}" font-size="${size}" fill="${fill}">${s}</text>`;
  };
  // The red end of the dial: nobody at Normal Motors wrote down what is there.
  const [ax, ay] = at(needleAngle(LAST), 35);
  const [bx, by] = at(SWEEP + 4, 35);
  let sockets = '';
  for (let i = 0; i < BULBS; i++) {
    const [x, y] = at(bulbAngle(i), 44.2);
    sockets += `<circle cx="${f(x)}" cy="${f(y)}" r="2.5" fill="#39447f"/>`;
  }
  return (
    `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="${INK}"/><circle cx="50" cy="50" r="39.6" fill="#ffe3b0"/><circle cx="50" cy="49.2" r="38.8" fill="#fff6e2"/>` +
    `<path d="M${f(ax)} ${f(ay)}A35 35 0 0 1 ${f(bx)} ${f(by)}" stroke="${TOY.cherry}" stroke-width="4.4" fill="none"/>` +
    `<path d="${minor}" stroke="#8d86a0" stroke-width="1.3" stroke-linecap="round"/><path d="${marks}" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>` +
    `<g text-anchor="middle" font-family="Handover, sans-serif" font-weight="900">${label('0', -SWEEP + 10, 11, INK)}${label('50', needleAngle(50) + 3, 11, INK)}${label('100', needleAngle(100) + 2, 11, INK)}${label('150', needleAngle(150) + 4, 11, INK)}${label('?', SWEEP - 9, 19, TOY.cherry)}<text x="50" y="80" font-size="6.6" fill="#6d6680">km/h</text></g>${sockets}</svg>`
  );
}
const bulbAngle = (i: number): number => -SWEEP + (i * 2 * SWEEP) / (BULBS - 1);

const NEEDLE = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M46.4 55L48.6 17.5Q50 14 51.4 17.5L53.6 55Q50 60 46.4 55Z" fill="#ff5a45" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="50" cy="50" r="6.4" fill="#ffcf3f" stroke="${INK}" stroke-width="2.6"/><circle cx="48.6" cy="48.6" r="1.8" fill="#fff" opacity=".8"/></svg>`;

const BOLT = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8L20.8 6.9V17.1L12 22.2L3.2 17.1V6.9Z" fill="#ffcf3f" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="4" fill="#b8740a" stroke="${INK}" stroke-width="2.2"/><path d="M6.6 8.4L11.6 5.5" stroke="#fff" stroke-width="1.7" stroke-linecap="round" opacity=".9"/></svg>`;
export const boltSvg = (): string => BOLT;
const SPARK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6C13.2 8 16 10.8 22.4 12C16 13.2 13.2 16 12 22.4C10.8 16 8 13.2 1.6 12C8 10.8 10.8 8 12 1.6Z" fill="#6ff0e2" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
export const sparkSvg = (): string => SPARK;

const GULP = sample((t, p) => {
  const k = release(t, 0, 0.16, 4.2, 9);
  p.sx = 1 + k * 0.6;
  p.sy = 1 + k;
}, 0.6);
const HOP = sample((t, p) => {
  p.sx = p.sy = 1 + release(t, 0, 0.42, 4.6, 11);
}, 0.5);

export class Cluster {
  readonly el: HTMLElement;
  private readonly needle: HTMLElement;
  private readonly bulbs: HTMLElement[] = [];
  private readonly dial: HTMLElement;
  private readonly plate: HTMLElement;
  private readonly name = text('');
  private readonly fill: HTMLElement;
  private readonly bolts = text('0');
  private readonly boltsEl: HTMLElement;
  private readonly sparks = text('');
  private readonly sparksEl: HTMLElement;
  private reduced = false;
  private readonly last = { angle: NaN, speed: -1, lit: -1, level: -1, name: '', fans: -1, to: -1, bolts: -1, sparks: -1, sparkTotal: -1 };
  /** When the sparks go away again (performance clock, ms). */
  private sparksUntil = 0;
  private sparksOn = false;
  private known = false;

  constructor() {
    this.needle = h('div', { class: 'hd__needle' });
    this.needle.innerHTML = NEEDLE;
    const face = h('div', { class: 'hd__face' });
    face.innerHTML = dialSvg();
    this.dial = h('div', { class: 'hd', 'data-level': '0' }, face);
    for (let i = 0; i < BULBS; i++) {
      const a = ((bulbAngle(i) - 90) * Math.PI) / 180;
      const b = h('i', { class: 'hd__bulb', style: `left:${(50 + 44.2 * Math.cos(a)).toFixed(2)}%;top:${(50 + 44.2 * Math.sin(a)).toFixed(2)}%` });
      this.bulbs.push(b);
      this.dial.append(b);
    }
    this.dial.append(this.needle);

    this.fill = h('i');
    const pic = (markup: string) => {
      const s = h('span', { class: 'hp__icon' });
      s.innerHTML = markup;
      return s;
    };
    this.boltsEl = h('span', { class: 'hp__bolts' }, pic(BOLT), h('b', null, this.bolts));
    this.sparksEl = h('span', { class: 'hp__sparks' }, pic(SPARK), h('b', null, this.sparks));
    this.plate = h(
      'div',
      { class: 'hp' },
      h('div', { class: 'hp__name' }, this.name),
      h('div', { class: 'hp__bar' }, this.fill),
      h('div', { class: 'hp__row' }, this.boltsEl, this.sparksEl),
    );
    this.el = h('div', { class: 'hud__cluster' }, this.plate, this.dial);
  }

  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  /** Every frame. */
  update(kmh: number, flow: number, level: number): void {
    const L = this.last;
    if (kmh !== L.speed) {
      L.speed = kmh;
      const angle = Math.round(needleAngle(kmh) * 2) / 2;
      if (angle !== L.angle) {
        L.angle = angle;
        this.needle.style.transform = `rotate(${angle}deg)`;
      }
    }
    const lit = flow <= 0 ? 0 : Math.min(BULBS, Math.ceil((flow / 100) * BULBS - 0.25));
    if (lit !== L.lit) {
      for (let i = 0; i < BULBS; i++) if (i < lit !== i < L.lit) this.bulbs[i].classList.toggle('is-lit', i < lit);
      L.lit = lit;
    }
    if (level !== L.level) {
      if (level > L.level && L.level >= 0 && !this.reduced) kick(this.dial, GULP);
      L.level = level;
      this.dial.dataset.level = String(level);
    }
  }

  meta(v: HudMetaView, now: number): void {
    const L = this.last;
    const f = v.fame;
    if (f.name !== L.name) {
      L.name = f.name;
      this.name.data = f.name;
      this.plate.classList.toggle('is-long', f.name.length > 13);
    }
    const to = Math.round(Math.min(1, Math.max(0, f.toNext)) * 400) / 400;
    if (to !== L.to) {
      // A new name starts its bar from the beginning, not backwards from the end of the last one.
      if (to < L.to) {
        this.fill.style.transition = 'none';
        this.fill.style.transform = 'translateX(-100%)';
        void this.fill.offsetWidth;
        this.fill.style.transition = '';
      }
      L.to = to;
      this.fill.style.transform = `translateX(${(to - 1) * 100}%)`;
    }
    if (v.bolts !== L.bolts) {
      const more = v.bolts > L.bolts && this.known;
      L.bolts = v.bolts;
      this.bolts.data = formatCount(v.bolts);
      if (more && !this.reduced) kick(this.boltsEl, HOP);
    }
    if (v.sparks && (v.sparks.count !== L.sparks || v.sparks.total !== L.sparkTotal)) {
      const more = v.sparks.count > L.sparks && this.known;
      L.sparks = v.sparks.count;
      L.sparkTotal = v.sparks.total;
      this.sparks.data = `${v.sparks.count}/${v.sparks.total}`;
      if (more) {
        this.sparksUntil = now + 2600;
        if (!this.reduced) kick(this.sparksEl, HOP);
      }
    }
    const on = v.sparks !== null && now < this.sparksUntil;
    if (on !== this.sparksOn) {
      this.sparksOn = on;
      this.sparksEl.classList.toggle('is-on', on);
    }
    this.known = true;
  }

  /** Without fame to show (`no-meta`): only the sparks, for a moment after each. */
  sparksOnly(count: number, total: number, now: number): void {
    const L = this.last;
    if (count >= 0 && (count !== L.sparks || total !== L.sparkTotal)) {
      if (L.sparks >= 0 && count > L.sparks) this.sparksUntil = now + 2600;
      L.sparks = count;
      L.sparkTotal = total;
      this.sparks.data = `${count}/${total}`;
    }
    const on = count >= 0 && now < this.sparksUntil;
    if (on !== this.sparksOn) {
      this.sparksOn = on;
      this.sparksEl.classList.toggle('is-on', on);
    }
  }

  /** Something was paid into the bar. */
  gulp(): void {
    if (!this.reduced) kick(this.plate, GULP);
  }

  invalidate(): void {
    const L = this.last;
    L.angle = NaN;
    L.speed = L.lit = L.bolts = L.sparks = L.sparkTotal = L.to = -1;
    L.level = -1;
    L.name = '';
    this.known = false;
    for (const b of this.bulbs) b.classList.remove('is-lit');
  }
}
