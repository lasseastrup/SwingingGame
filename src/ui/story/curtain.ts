/** The whole screen to a colour and back, a flash, and the small print at the bottom of the advert. */
import { h } from '../dom';

export class Curtain {
  /** Under the titles and the voices. */
  readonly fadeEl = h('div', { class: 'cu cu--fade' });
  /** Over everything the story has. */
  readonly flashEl = h('div', { class: 'cu cu--flash' });
  private readonly line = h('span');
  readonly fineEl = h('p', { class: 'cu-fine' }, this.line);
  private at = 0;
  private running: Animation | null = null;

  constructor(private readonly reduced: () => boolean) {}

  fade(to: number, seconds: number, colour = '#000'): void {
    const el = this.fadeEl;
    // From where it is now, even half way through another one.
    const from = this.running ? Number(getComputedStyle(el).opacity) : this.at;
    this.running?.cancel();
    this.running = null;
    this.at = Math.min(1, Math.max(0, to));
    // A change of colour while it is closed must not show what is behind it.
    if (from < 0.02 || to > 0) el.style.background = colour;
    el.style.opacity = String(this.at);
    el.classList.toggle('is-on', this.at > 0);
    if (seconds <= 0 || typeof el.animate !== 'function') return;
    el.classList.add('is-on');
    const a = el.animate([{ opacity: from }, { opacity: this.at }], { duration: seconds * 1000, easing: 'ease-in-out' });
    this.running = a;
    a.onfinish = () => {
      if (this.running !== a) return;
      this.running = null;
      el.classList.toggle('is-on', this.at > 0);
    };
  }

  flash(colour: string, seconds: number): void {
    const el = this.flashEl;
    el.style.background = colour;
    // A bright screen in one frame is not for everybody.
    const top = this.reduced() ? 0.3 : 0.92;
    el.animate?.([{ opacity: top }, { opacity: top * 0.8, offset: 0.12 }, { opacity: 0 }], { duration: Math.max(0.12, seconds) * 1000, easing: 'ease-out' });
  }

  /** The line, and how high it stands (px): 0 without one. */
  finePrint(line: string | null): number {
    if (line) this.line.textContent = line;
    this.fineEl.classList.toggle('is-on', !!line);
    return line ? this.fineEl.offsetHeight : 0;
  }

  clear(): void {
    this.fade(0, 0);
    this.finePrint(null);
  }
}
