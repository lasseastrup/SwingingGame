/**
 * The running chain (VISION §5) as kinetic type under the speedometer: what you just did, what it is
 * worth, how many times over, and a ring that says how long you have. It grows, heats up and shakes
 * as links are added; when it banks it winds up and throws itself into the fame bar; when it is lost
 * the letters come off.
 */
import type { ChainView } from '../../contracts/meta';
import { star } from '../art/ink';
import { h, text } from '../dom';
import { formatCount } from '../format';
import { kick, quirk, release, ring, sample } from '../motion';

/** 0…4: what the type looks like. Links make it grow, the multiplier makes it hot. */
export function chainHeat(links: number, multiplier: number): number {
  const v = links * 0.35 + multiplier;
  return v < 2.6 ? 0 : v < 5.5 ? 1 : v < 9 ? 2 : v < 14 ? 3 : 4;
}

/** How big it stands: 0.84 for one link, and never more than fits between the card and the cluster (1.22). */
export function chainScale(links: number): number {
  return 0.84 + 0.38 * (1 - Math.exp(-Math.max(0, links - 1) / 5));
}

const NOTCH = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${star(50, 50, 50, 39, 12)}" fill="currentColor" stroke="#0b1030" stroke-width="3" stroke-linejoin="round"/></svg>`;

const POP = [0, 1, 2, 3].map((k) =>
  sample((t, p) => {
    p.sx = p.sy = 1 + release(t, 0, 0.34, 4, 8.5);
    p.r = release(t, 0, k % 2 ? 7 : -6, 3.4, 7);
    p.x = ring(t, 0, 0.12 * quirk(k), 6, 8);
  }, 0.62),
);
const TICK = sample((t, p) => void (p.sx = p.sy = 1 + release(t, 0, 0.5, 4.6, 11)), 0.45);

export class ChainType {
  readonly el: HTMLElement;
  private readonly kickEl: HTMLElement;
  private readonly label = text('');
  private readonly labelEl: HTMLElement;
  private readonly points = text('0');
  private readonly mult = text('×1');
  private readonly badge: HTMLElement;
  private readonly halves: [HTMLElement, HTMLElement];
  private readonly ghosts: HTMLElement;
  private reduced = false;
  private on = false;
  private faint = false;
  private shown = { label: '', links: -1, mult: -1, points: 0, heat: -1, sweep: -1, hurry: false };
  /** The number on show runs after the real one. */
  private rolled = 0;
  private then = 0;

  constructor() {
    this.labelEl = h('div', { class: 'hc__label' }, this.label);
    this.halves = [h('i'), h('i')];
    const burst = h('div', { class: 'hc__burst' });
    burst.innerHTML = NOTCH;
    this.badge = h(
      'div',
      { class: 'hc__badge' },
      burst,
      h('div', { class: 'hc__disc' }),
      h('div', { class: 'hc__clip hc__clip--r' }, this.halves[0]),
      h('div', { class: 'hc__clip hc__clip--l' }, this.halves[1]),
      h('b', { class: 'hc__mult' }, this.mult),
    );
    this.kickEl = h('div', { class: 'hc__kick' }, h('div', { class: 'hc__shake' }, this.labelEl, h('div', { class: 'hc__row' }, h('b', { class: 'hc__points' }, this.points), this.badge)));
    this.ghosts = h('div', { class: 'hc__ghosts' });
    this.el = h('div', { class: 'hc', 'data-heat': '0', 'aria-hidden': 'true' }, this.kickEl);
  }

  /** Where flying things are drawn: outside the tilted block, so they fall straight. */
  get debris(): HTMLElement {
    return this.ghosts;
  }

  get visible(): boolean {
    return this.on;
  }

  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  /** A pin stands on it: where to go comes before what has been earned. */
  setFaint(on: boolean): void {
    if (on === this.faint) return;
    this.faint = on;
    this.el.classList.toggle('is-faint', on);
  }

  /** Every frame; `now` in ms. */
  update(v: ChainView | null, now: number): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.then) / 1000));
    this.then = now;
    const S = this.shown;
    if (!v) {
      if (this.on) this.hide();
      return;
    }
    if (!this.on) {
      this.on = true;
      this.rolled = 0;
      S.links = S.mult = S.points = S.heat = S.sweep = -1;
      S.label = '';
      this.el.classList.add('is-on');
    }
    if (v.links !== S.links || v.label !== S.label) {
      S.links = v.links;
      if (v.label !== S.label) {
        S.label = v.label;
        this.label.data = v.label;
        // Long names are set smaller, so the block never reaches the middle of the screen.
        this.labelEl.style.setProperty('--fit', Math.min(1, 13 / Math.max(1, v.label.length)).toFixed(3));
      }
      this.el.style.setProperty('--grow', (this.reduced ? 1 : chainScale(v.links)).toFixed(3));
      if (!this.reduced) kick(this.kickEl, POP[v.links & 3]);
    }
    if (v.multiplier !== S.mult) {
      const up = v.multiplier > S.mult && S.mult > 0;
      S.mult = v.multiplier;
      this.mult.data = `×${v.multiplier}`;
      this.badge.classList.toggle('is-wide', v.multiplier > 9);
      if (up && !this.reduced) kick(this.badge, TICK);
    }
    const heat = chainHeat(v.links, v.multiplier);
    if (heat !== S.heat) {
      S.heat = heat;
      this.el.dataset.heat = String(heat);
    }
    if (this.rolled !== v.points) {
      const step = Math.max(1, Math.abs(v.points - this.rolled) * Math.min(1, dt * 11));
      this.rolled = v.points > this.rolled ? Math.min(v.points, this.rolled + step) : v.points;
      const shown = Math.round(this.rolled);
      if (shown !== S.points) {
        S.points = shown;
        this.points.data = formatCount(shown);
      }
    }
    // The fuse, as two turning halves: a frame changes a transform and nothing else.
    const sweep = Math.round(Math.min(1, Math.max(0, v.time)) * 180);
    if (sweep !== S.sweep) {
      S.sweep = sweep;
      const deg = sweep * 2;
      this.halves[0].style.transform = `rotate(${Math.min(deg, 180)}deg)`;
      this.halves[1].style.transform = `rotate(${Math.max(0, deg - 180)}deg)`;
      const hurry = v.time < 0.3;
      if (hurry !== S.hurry) {
        S.hurry = hurry;
        this.el.classList.toggle('is-hurry', hurry);
      }
    }
  }

  /**
   * Paid: the total swallows the block, leans back, and goes into the bar. `dx`, `dy` lead there from
   * here (px). `arrived` when it lands.
   */
  bank(fans: number, dx: number, dy: number, arrived: () => void): void {
    const el = h('div', { class: 'hc__paid', 'data-heat': String(Math.max(1, this.shown.heat)) }, `+${formatCount(fans)}`, h('small', null, fans === 1 ? 'fan' : 'fans'));
    this.ghosts.append(el);
    const done = () => {
      el.remove();
      arrived();
    };
    if (typeof el.animate !== 'function') return done();
    const a = this.reduced
      ? el.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 1100 })
      : el.animate(
          [
            { transform: 'scale(.5) rotate(-14deg)', opacity: 0, easing: 'cubic-bezier(.2,1.4,.4,1)' },
            { transform: 'scale(1.18) rotate(-5deg)', opacity: 1, offset: 0.2, easing: 'ease-out' },
            { transform: 'scale(1) rotate(-5deg)', opacity: 1, offset: 0.52, easing: 'ease-in-out' },
            { transform: `translate(${(-dx * 0.12).toFixed(1)}px,${(-dy * 0.18).toFixed(1)}px) scale(1.1,.94) rotate(-9deg)`, opacity: 1, offset: 0.68, easing: 'cubic-bezier(.6,0,.9,.5)' },
            { transform: `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) scale(.3) rotate(4deg)`, opacity: 0.9 },
          ],
          { duration: 1150 },
        );
    a.onfinish = a.oncancel = done;
  }

  /** Wiped out: what was there comes off its hooks, letter by letter. */
  lose(): void {
    if (!this.on || this.reduced) return;
    const word = this.shown.label.slice(0, 16);
    const row = h('div', { class: 'hc__lost' });
    for (let i = 0; i < word.length; i++) row.append(h('span', null, word[i] === ' ' ? '\u00a0' : word[i]));
    this.ghosts.append(row);
    let last: Animation | null = null;
    [...row.children].forEach((c, i) => {
      const drop = sample((t, p) => {
        const s = Math.max(0, t - 0.05 - 0.028 * i - 0.05 * Math.abs(quirk(i, 3)));
        p.x = 0.9 * quirk(i) * s;
        p.y = -1.6 * s + 9 * s * s;
        p.r = 260 * quirk(i, 1) * s;
        p.o = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
      }, 1);
      last = c.animate?.(drop.frames, { duration: drop.duration, fill: 'forwards' }) ?? null;
    });
    if (last) (last as Animation).onfinish = () => row.remove();
    else row.remove();
  }

  private hide(): void {
    this.on = false;
    this.el.classList.remove('is-on', 'is-hurry');
    this.shown.hurry = false;
  }

  clear(): void {
    this.hide();
    this.ghosts.replaceChildren();
  }
}
