/**
 * What to do, on a cream card pinned beside the pause button: a line of text, a count, a clock, a
 * meter. A new one drops in and swings on its pin; every number that moves gives a small nod.
 */
import type { ObjectiveView } from '../../contracts/story';
import { h, text } from '../dom';
import { centiseconds, formatTime } from '../format';
import { kick, release, ring, sample } from '../motion';

const SWING = sample((t, p) => {
  const fall = Math.min(1, t / 0.2);
  p.y = t < 0.2 ? -7 * (1 - fall * fall) : 0;
  p.r = t < 0.2 ? -8 : release(t, 0.2, -8, 1.7, 3.4) + ring(t, 0.2, 2, 5, 9);
}, 1.5);
const NOD = sample((t, p) => {
  p.sx = p.sy = 1 + release(t, 0, 0.36, 4.4, 10);
  p.r = release(t, 0, -6, 3.6, 9);
}, 0.5);
const DONE = sample((t, p) => {
  p.sx = 1 + release(t, 0, 0.08, 4, 8);
  p.sy = 1 - release(t, 0, 0.12, 4, 8);
}, 0.6);

/** "0:42", or "42" when a minute is not in it. */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-6));
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
}

export class ObjectiveCard {
  readonly el: HTMLElement;
  private readonly card: HTMLElement;
  private readonly label = text('');
  private readonly count = text('');
  private readonly total = text('');
  private readonly countEl: HTMLElement;
  private readonly time = text('');
  private readonly timeEl: HTMLElement;
  private readonly meterEl: HTMLElement;
  private readonly meterLabel = text('');
  private readonly fill: HTMLElement;
  private reduced = false;
  private last = { on: false, text: '', value: -1, total: -1, time: '', cs: -1, warn: false, meter: -1, tone: '', meterLabel: '' };

  constructor() {
    this.countEl = h('b', { class: 'ho__count' }, this.count, h('small', null, this.total));
    this.timeEl = h('b', { class: 'ho__time' }, this.time);
    this.fill = h('i');
    this.meterEl = h('div', { class: 'ho__meter', hidden: true }, h('span', null, this.meterLabel), h('div', { class: 'ho__bar' }, this.fill));
    this.card = h(
      'div',
      { class: 'ho__card' },
      h('div', { class: 'ho__main' }, h('div', { class: 'ho__text' }, this.label), h('div', { class: 'ho__nums' }, this.countEl, this.timeEl)),
      this.meterEl,
    );
    this.el = h('div', { class: 'ho', role: 'status' }, this.card);
    this.countEl.hidden = this.timeEl.hidden = true;
  }

  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  /** The text on the card, for the pause screen. */
  get current(): string {
    return this.last.on ? this.last.text : '';
  }

  set(o: ObjectiveView | null): void {
    const L = this.last;
    if (!o) {
      if (!L.on) return;
      L.on = false;
      this.el.classList.remove('is-on');
      return;
    }
    const fresh = !L.on || o.text !== L.text;
    if (o.text !== L.text) {
      L.text = o.text;
      this.label.data = o.text;
      this.card.classList.toggle('is-long', o.text.length > 34);
    }
    this.setCount(o.count?.value ?? -1, o.count?.total ?? -1, fresh);
    this.setTime(o.timer ? (o.timer.up ? 'up' : 'down') : null, o.timer?.seconds ?? 0);
    this.setMeter(o.meter?.value ?? -1, o.meter?.label ?? '', o.meter?.tone ?? '');
    if (fresh) {
      L.on = true;
      this.el.classList.add('is-on');
      if (!this.reduced) kick(this.card, SWING);
    }
  }

  /** Seconds went on the clock that nobody drove: it says so itself. */
  late(): void {
    if (!this.reduced) kick(this.timeEl, NOD);
    this.timeEl.animate?.([{ color: '#c21f38' }, { color: '#c21f38', offset: 0.7 }, {}], { duration: 1100 });
  }

  private setCount(value: number, total: number, fresh: boolean): void {
    const L = this.last;
    if (value === L.value && total === L.total) return;
    const more = value > L.value && total === L.total && !fresh;
    if (total !== L.total) {
      this.total.data = total > 0 ? `/${total}` : '';
      this.countEl.hidden = total < 0;
    }
    L.value = value;
    L.total = total;
    if (value >= 0) this.count.data = String(Math.max(0, Math.floor(value)));
    if (more && !this.reduced) kick(value >= total ? this.card : this.countEl, value >= total ? DONE : NOD);
    this.countEl.classList.toggle('is-done', total > 0 && value >= total);
  }

  private setTime(kind: 'up' | 'down' | null, seconds: number): void {
    const L = this.last;
    if (!kind) {
      if (L.time !== '') {
        L.time = '';
        L.cs = -1;
        this.timeEl.hidden = true;
      }
      return;
    }
    // A clock that counts up is a race: hundredths. One that counts down is a kettle: seconds.
    let shown: string;
    if (kind === 'up') {
      const cs = centiseconds(seconds);
      if (cs === L.cs) return;
      L.cs = cs;
      shown = formatTime(seconds);
    } else shown = countdown(seconds);
    if (shown === L.time) return;
    if (L.time === '') {
      this.timeEl.hidden = false;
      this.timeEl.classList.toggle('is-race', kind === 'up');
    }
    L.time = shown;
    this.time.data = shown;
    const warn = kind === 'down' && seconds < 10;
    if (warn !== L.warn) {
      L.warn = warn;
      this.timeEl.classList.toggle('is-warn', warn);
    }
    if (warn && !this.reduced) kick(this.timeEl, NOD);
  }

  private setMeter(value: number, label: string, tone: string): void {
    const L = this.last;
    const v = value < 0 ? -1 : Math.round(Math.min(1, value) * 200) / 200;
    if (v !== L.meter) {
      if (v < 0 !== L.meter < 0 || L.meter === -1) this.meterEl.hidden = v < 0;
      L.meter = v;
      if (v >= 0) this.fill.style.transform = `translateX(${((v - 1) * 100).toFixed(1)}%)`;
    }
    if (label !== L.meterLabel) {
      L.meterLabel = label;
      this.meterLabel.data = label;
    }
    if (tone !== L.tone) {
      L.tone = tone;
      this.meterEl.dataset.tone = tone;
    }
  }
}
