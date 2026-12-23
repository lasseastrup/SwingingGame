/**
 * A control hint in the world's own words: "Hold HAND to grab". A cream bubble beside the control it is
 * about, whose beak points at it; a small finger shows how it is done. The words HAND and SLAP
 * become whatever that is under the player's fingers: the button's colour, a key, a pad's button.
 */
import type { PromptView } from '../../contracts/story';
import { glove } from '../art/glove';
import { placed, svg as picture } from '../art/ink';
import { h } from '../dom';
import { twoLines } from '../format';
import { kick, release, sample } from '../motion';
import { KEY_NAMES, type InputDevice } from './controls';

const IN = sample((t, p) => {
  const k = release(t, 0, 0.5, 2.6, 7.5);
  p.sx = 1 - k;
  p.sy = 1 - k * 0.8;
  p.r = release(t, 0, -6, 2.2, 6);
  p.o = Math.min(1, t / 0.07);
}, 0.8);

/** Splits "Hold HAND to grab" into words and controls. */
export function promptParts(text: string): { text: string; control?: 'hand' | 'slap' | 'stick' }[] {
  const out: { text: string; control?: 'hand' | 'slap' | 'stick' }[] = [];
  for (const piece of text.split(/\b(HAND|SLAP|STICK)\b/)) {
    if (piece === '') continue;
    if (piece === 'HAND' || piece === 'SLAP' || piece === 'STICK') out.push({ text: piece, control: piece.toLowerCase() as 'hand' | 'slap' | 'stick' });
    else out.push({ text: piece });
  }
  return out;
}

/**
 * Away from the glass a hint that does not name its control has to say which key it is about, before its
 * words. To tap, either of two will do; to hold, it takes both of them.
 */
export function keysBefore(p: PromptView): ('hand' | 'slap' | 'stick' | 'or' | '+')[] {
  if (!p.button || /\b(HAND|SLAP|STICK)\b/.test(p.text)) return [];
  return p.button === 'both' ? ['hand', p.action === 'hold' ? '+' : 'or', 'slap'] : [p.button];
}

export class PromptBubble {
  readonly el: HTMLElement;
  private readonly bubble: HTMLElement;
  private readonly words = h('div', { class: 'hq__text' });
  private readonly demo = h('div', { class: 'hq__demo' });
  private view: PromptView | null = null;
  private key = '';
  private at = 'middle';
  private device: InputDevice = 'touch';
  private reduced = false;

  constructor() {
    this.demo.innerHTML = `<div class="hq__button"></div><div class="hq__ring"></div><div class="hq__finger">${picture(placed(glove('point', { ink: 7 }), { turn: -28 }), '-8 -8 116 116')}</div>`;
    this.bubble = h('div', { class: 'hq__bubble' }, this.demo, this.words, h('i', { class: 'hq__beak' }));
    this.el = h('div', { class: 'hq', role: 'status' }, this.bubble);
  }

  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  setDevice(d: InputDevice): void {
    if (d === this.device) return;
    this.device = d;
    if (this.view) this.draw();
  }

  get current(): PromptView | null {
    return this.view;
  }

  /** At the bottom in the middle, under the car: where it stands when it is not about a button on the glass. */
  get inMiddle(): boolean {
    return this.view !== null && this.at === 'middle';
  }

  /** True when this is another hint than before: the same one may be given on every frame. */
  set(p: PromptView | null): boolean {
    const key = p ? `${p.button ?? ''}|${p.action ?? ''}|${p.text}` : '';
    if (key === this.key) return false;
    this.key = key;
    this.view = p;
    this.el.classList.toggle('is-on', p !== null);
    if (!p) return true;
    this.draw();
    if (!this.reduced) kick(this.bubble, IN);
    return true;
  }

  /** It has been moved, out of somebody's way or back, and was this much higher (−) or lower (px): it walks. */
  glide(from: number): void {
    if (this.reduced || !this.view || Math.abs(from) < 1) return;
    // `translate`, because the bubble may still be busy arriving, which is done with `transform`.
    this.bubble.animate?.([{ translate: `0 ${from.toFixed(1)}px` }, { translate: '0 0' }], { duration: 320, easing: 'cubic-bezier(.3, 1.25, .5, 1)' });
  }

  private draw(): void {
    const p = this.view!;
    this.at = this.device !== 'touch' || !p.button ? 'middle' : p.button;
    this.el.dataset.at = this.at;
    this.demo.dataset.action = p.action ?? 'none';
    this.demo.dataset.button = p.button ?? 'none';
    this.demo.hidden = !p.action || !p.button || p.button === 'stick';
    const names = this.device === 'touch' ? null : KEY_NAMES[this.device];
    // Beside SLAP it has to stay clear of HAND, which is as likely to be what the thumb is on.
    const text = this.at === 'slap' ? twoLines(p.text, 18) : p.text;
    const key = (name: string) => h('span', { class: 'key key--in' }, name);
    this.words.replaceChildren(
      ...(names ? keysBefore(p).map((k) => (k === 'or' || k === '+' ? k : key(names[k]))) : []),
      ...promptParts(text).map((w) => (!w.control ? w.text : names ? key(names[w.control]) : h('span', { class: `hq__word hq__word--${w.control}` }, w.text))),
    );
    // Room on both sides of a key, but none before the first word (which `:first-child` knows nothing about: words are text).
    const first = this.words.firstChild;
    if (first instanceof HTMLElement) first.classList.add('is-first');
  }
}
