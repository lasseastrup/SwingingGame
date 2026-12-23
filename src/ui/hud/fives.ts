/** High fives in a row: a hand put up from the edge of the screen with the number on its palm. */
import { armSvg } from '../art/glove';
import { h, text } from '../dom';
import { kick, release, ring, sample } from '../motion';

const CLAP = sample((t, p) => {
  p.r = release(t, 0, 24, 3.4, 7) * 0.8;
  p.sx = p.sy = 1 + ring(t, 0, 0.3, 3.2, 8);
}, 0.7);

export class Fives {
  readonly el: HTMLElement;
  private readonly hand: HTMLElement;
  private readonly count = text('');
  private shown = 0;
  private reduced = false;

  constructor() {
    const arm = h('div', { class: 'hf__arm' });
    arm.innerHTML = armSvg('open', 46, { ink: 5, plain: true });
    this.hand = h('div', { class: 'hf__hand' }, arm, h('b', { class: 'hf__count' }, this.count));
    this.el = h('div', { class: 'hf', 'aria-hidden': 'true' }, this.hand, h('div', { class: 'hf__tag' }, 'in a row'));
  }

  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  /** The hand is up. */
  get counting(): boolean {
    return this.shown > 0;
  }

  update(n: number): void {
    const v = n >= 3 ? n : 0;
    if (v === this.shown) return;
    const up = v > this.shown;
    this.shown = v;
    this.el.classList.toggle('is-on', v > 0);
    this.el.classList.toggle('is-gold', v >= 10);
    if (v === 0) return;
    this.count.data = String(v);
    if (up && !this.reduced) kick(this.hand, CLAP);
  }
}
