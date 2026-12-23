/** One big word over the action, in the upper third: "PERFECT", "CAUGHT IT", "3". */
import { h } from '../dom';
import { twoLines } from '../format';
import { PAINTS, STICKER_SHAPE, wordArt, type LetterPaint } from '../lettering/word';
import { ease, release, ring, sample, span, type Baked } from '../motion';

export type ShoutTone = 'good' | 'great' | 'bad' | 'count';

const PAINT: Record<ShoutTone, LetterPaint> = { good: PAINTS.teal, great: PAINTS.mustard, bad: PAINTS.coral, count: PAINTS.cream };

const PLAY: Record<ShoutTone, Baked> = {
  good: sample((t, p) => {
    p.sx = p.sy = (t < 0.09 ? 0.4 + 0.75 * ease.out2(t / 0.09) : 1 + release(t, 0.09, 0.16, 3.6, 9)) * (1 + 0.12 * ease.in2(span(t, 0.82, 1)));
    p.r = release(t, 0.09, -5, 3, 7);
    p.y = -0.5 * ease.in2(span(t, 0.78, 1));
    p.o = Math.min(1, t / 0.05) * (1 - span(t, 0.84, 1));
  }, 1),
  great: sample((t, p) => {
    const land = 0.13;
    const s = t < land ? 2.7 - 1.7 * ease.in2(t / land) : 1;
    const k = release(t, land, 0.2, 3.4, 6.5);
    p.sx = s * (1 + k) * (1 + 0.2 * ease.in2(span(t, 1.12, 1.35)));
    p.sy = s * (1 - k) * (1 + 0.2 * ease.in2(span(t, 1.12, 1.35)));
    p.r = -3 + release(t, land, 6, 2.6, 5) + ring(t, land, 2.5, 7, 7);
    p.o = Math.min(1, t / 0.06) * (1 - span(t, 1.18, 1.35));
  }, 1.35),
  // It droops from its left end, thinks about it, and falls off.
  bad: sample((t, p) => {
    p.sx = p.sy = t < 0.09 ? 0.5 + 0.55 * ease.out2(t / 0.09) : 1 + release(t, 0.09, 0.05, 4, 9);
    p.r = 5 * ease.back(span(t, 0.28, 0.62)) + ring(t, 0.62, 1.5, 3, 6) + 26 * ease.in2(span(t, 0.9, 1.25));
    p.y = 0.12 * span(t, 0.28, 0.6) + 3.4 * ease.in2(span(t, 0.9, 1.25));
    p.o = Math.min(1, t / 0.05) * (1 - span(t, 1.1, 1.25));
  }, 1.25),
  count: sample((t, p) => {
    const s = t < 0.14 ? 2.1 - 1.1 * ease.in2(t / 0.14) : 1 + release(t, 0.14, -0.14, 3.2, 8);
    p.sx = p.sy = s * (1 - 0.35 * ease.in3(span(t, 0.62, 0.92)));
    p.o = Math.min(1, t / 0.07) * (1 - span(t, 0.66, 0.92));
  }, 0.92),
};

/** Letters: what is longer goes on two lines, or nobody could read it in a second. */
export const ONE_LINE = 14;

/** Reduced motion: it is there, and then it is not. */
const STILL = sample((t, p) => void (p.o = Math.min(1, t / 0.08) * (1 - span(t, 0.9, 1.1))), 1.1);

export class Shouts {
  readonly el = h('div', { class: 'hud__shout', 'aria-live': 'assertive' });
  private readonly drawn = new Map<string, { svg: string; width: number; height: number }>();
  private reduced = false;
  private width = 844;
  private height = 390;

  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  layout(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  /** Draw a word ahead of its moment. */
  prepare(text: string, tone: ShoutTone): { svg: string; width: number; height: number } {
    const key = `${tone}|${text}`;
    let art = this.drawn.get(key);
    if (!art) {
      if (this.drawn.size > 40) this.drawn.clear();
      art = wordArt(text, { shape: STICKER_SHAPE, paint: PAINT[tone], jitter: tone === 'count' ? 0 : 1 });
      this.drawn.set(key, art);
    }
    return art;
  }

  shout(text: string, tone: ShoutTone = 'good'): void {
    const word = text.trim().toUpperCase();
    if (!word) return;
    const lines = (tone === 'count' ? word : twoLines(word, ONE_LINE)).split('\n').map((l) => this.prepare(l, tone));
    // The one before makes room at once.
    for (const c of [...this.el.children]) {
      if (c.classList.contains('is-old')) c.remove();
      else {
        c.classList.add('is-old');
        c.animate?.([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-3rem) scale(.8)' }], { duration: 130, fill: 'forwards' });
        window.setTimeout(() => c.remove(), 130);
      }
    }
    const most = tone === 'count' ? 0.3 : (tone === 'great' ? 0.2 : 0.165) * (lines.length > 1 ? 0.82 : 1);
    // All of it in letters of one size: the longest line says which.
    const tall = Math.min(...lines.map((a) => Math.min(this.height * most, ((this.width * 0.46) / a.width) * a.height)));
    const inner = h('div', { class: `hs-word${lines.length > 1 ? ' is-two' : ''}`, style: `font-size:${tall.toFixed(1)}px` });
    inner.innerHTML = lines.map((a) => a.svg).join('');
    lines.forEach((a, i) => ((inner.children[i] as SVGElement).style.cssText = `width:${((tall * a.width) / a.height).toFixed(1)}px;height:${tall.toFixed(1)}px`));
    this.el.append(inner);
    // It ends invisible and stays so: a finished word must not be back until the browser says that it is over.
    const play = this.reduced ? STILL : PLAY[tone];
    inner.animate?.(play.frames, { duration: play.duration, easing: 'linear', fill: 'both' });
    window.setTimeout(() => inner.remove(), play.duration);
  }

  /** One is being read. */
  get busy(): boolean {
    return this.el.childElementCount > 0;
  }

  clear(): void {
    this.el.replaceChildren();
  }
}
