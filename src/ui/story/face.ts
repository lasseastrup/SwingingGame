/** A portrait that talks: the picture, and over it the parts that move (art/cast.ts). */
import type { SpeakerId } from '../../contracts/story';
import { portrait } from '../art/cast';
import { h } from '../dom';

/** Loudness in this many steps: enough for a mouth, and every style it can take is written once. */
const STEPS = 14;
const MOUTH = Array.from({ length: STEPS + 1 }, (_, i) => `scale(${(0.82 + (0.18 * i) / STEPS).toFixed(3)},${((i / STEPS) ** 0.8).toFixed(3)})`);
const BOB = Array.from({ length: STEPS + 1 }, (_, i) => `translateY(${((-2.6 * i) / STEPS).toFixed(2)}%) rotate(${((-1.4 * i) / STEPS).toFixed(2)}deg)`);
const LIGHT = Array.from({ length: STEPS + 1 }, (_, i) => (0.12 + (0.88 * i) / STEPS).toFixed(3));

export class Face {
  readonly el = h('div', { class: 'fa', 'aria-hidden': 'true' });
  private readonly body = h('div', { class: 'fa__body' });
  private mouth: HTMLElement | null = null;
  private light: HTMLElement | null = null;
  private step = -1;
  private who: SpeakerId | null = null;

  constructor() {
    this.el.append(this.body);
  }

  /** Whose face it is. Returns the colour of their name tag. */
  set(who: SpeakerId): string {
    const p = portrait(who);
    this.who = who;
    const layer = (cls: string, markup: string): HTMLElement | null => {
      if (!markup) return null;
      const el = h('div', { class: `fa__layer ${cls}` });
      el.innerHTML = markup;
      return el;
    };
    const face = layer('fa__face', p.face)!;
    this.mouth = layer('fa__mouth', p.mouth);
    this.light = layer('fa__light', p.light);
    const lids = layer('fa__lids', p.lids);
    if (this.mouth) this.mouth.style.transformOrigin = p.origin;
    // Everybody blinks in their own time.
    if (lids) lids.style.animationDuration = `${(3.1 + (who.length * 0.47) % 1.7).toFixed(2)}s`;
    this.body.replaceChildren(...[face, lids, this.mouth, this.light].filter((e): e is HTMLElement => e !== null));
    this.step = -1;
    this.level(0);
    return p.tag;
  }

  get speaker(): SpeakerId | null {
    return this.who;
  }

  /** How loud they are, 0…1. Every frame: writes only when it would look different. */
  level(v: number): void {
    const s = Math.round(Math.min(1, Math.max(0, v)) * STEPS);
    if (s === this.step) return;
    this.step = s;
    if (this.mouth) this.mouth.style.transform = MOUTH[s];
    if (this.light) this.light.style.opacity = LIGHT[s];
    this.body.style.transform = BOB[s];
  }
}
