/**
 * A control hint in the world's own words: "Hold HAND to grab". A cream bubble beside the control it is
 * about, whose beak points at it; a small finger shows how it is done. The words HAND and SLAP
 * become whatever that is under the player's fingers: the button's colour, a key, a pad's button.
 */
import type { PromptView } from '../../contracts/story';
import { glove } from '../art/glove';
import { placed, svg as picture } from '../art/ink';
import { h } from '../dom';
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

/** A long hint in two lines of about the same length, for where it is narrow. */
export function twoLines(text: string, most = 18): string {
  if (text.length <= most) return text;
  let best = -1;
  for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) if (best < 0 || Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2)) best = i;
  return best < 0 ? text : `${text.slice(0, best)}\n${text.slice(best + 1)}`;
}

export class PromptBubble {
  readonly el: HTMLElement;
  private readonly bubble: HTMLElement;
  private readonly words = h('div', { class: 'hq__text' });
  private readonly demo = h('div', { class: 'hq__demo' });
  private view: PromptView | null = null;
  private key = '';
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

  set(p: PromptView | null): void {
    const key = p ? `${p.button ?? ''}|${p.action ?? ''}|${p.text}` : '';
    if (key === this.key) return;
    this.key = key;
    this.view = p;
    this.el.classList.toggle('is-on', p !== null);
    if (!p) return;
    this.draw();
    if (!this.reduced) kick(this.bubble, IN);
  }

  private draw(): void {
    const p = this.view!;
    this.el.dataset.at = this.device !== 'touch' || !p.button ? 'middle' : p.button === 'stick' ? 'stick' : p.button;
    this.demo.dataset.action = p.action ?? 'none';
    this.demo.dataset.button = p.button ?? 'none';
    this.demo.hidden = !p.action || !p.button || p.button === 'stick';
    const names = this.device === 'touch' ? null : KEY_NAMES[this.device];
    // Beside SLAP it has to stay clear of HAND, which is as likely to be what the thumb is on.
    const text = this.el.dataset.at === 'slap' ? twoLines(p.text) : p.text;
    this.words.replaceChildren(
      ...promptParts(text).map((w) =>
        w.control ? h('span', { class: names ? 'key key--in' : `hq__word hq__word--${w.control}` }, names ? names[w.control] : w.text) : document.createTextNode(w.text),
      ),
    );
    // A hint that does not name its control still has to say which one, away from the glass.
    if (names && p.button && !/\b(HAND|SLAP|STICK)\b/.test(p.text)) {
      const list = p.button === 'both' ? [names.hand, names.slap] : [names[p.button]];
      this.words.prepend(...list.map((n) => h('span', { class: 'key key--in' }, n)));
    }
  }
}
