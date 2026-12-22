/**
 * Draws the two-hands tutorial (DESIGN §12.5): a card beside the thumb it is about, with its picture, a
 * few words, how far along it is and a way out; and the praise between steps. The story teaches the
 * stick by its own prompts (`hud/prompt.ts`).
 */
import type { GameEvent } from '../contracts/game';
import { button, h, text } from './dom';
import { icon } from './icons';
import { TutorialMachine, type TutorialStep } from './tutorial';

export class TutorialView {
  readonly el: HTMLElement;
  machine: TutorialMachine | null = null;
  private readonly prompt: HTMLElement;
  private readonly iconBox: HTMLElement;
  private readonly textEl = text('');
  private readonly hintEl: HTMLElement;
  private readonly praise: HTMLElement;
  private readonly dots: HTMLElement;
  private shownIndex = -1;
  private onDone: ((skipped: boolean) => void) | null = null;

  constructor(private readonly root: HTMLElement) {
    this.iconBox = h('div', { class: 'tt__icon' });
    this.hintEl = h('p', { class: 'tt__hint' });
    this.dots = h('div', { class: 'tt__dots', 'aria-hidden': 'true' });
    this.prompt = h('div', { class: 'tt__card paper', role: 'status', 'aria-live': 'polite' }, this.iconBox, h('div', null, h('p', { class: 'tt__text' }, this.textEl), this.hintEl, this.dots));
    this.praise = h('div', { class: 'tt__praise', 'aria-live': 'polite' });
    const skip = button('skip-tutorial', 'Skip', { icon: icon('next'), variant: 'plain', className: 'tt__skip' });
    skip.append(skip.querySelector('svg')!);
    this.el = h('div', { class: 'tt', 'data-side': 'center' }, this.prompt, this.praise, skip);
  }

  get active(): boolean {
    return this.machine?.active ?? false;
  }

  start(steps: TutorialStep[], onDone: (skipped: boolean) => void): void {
    this.machine?.reset();
    this.onDone = onDone;
    this.shownIndex = -1;
    this.dots.replaceChildren(...steps.map(() => h('span', { class: 'tt__dot' })));
    this.machine = new TutorialMachine(steps, {
      onChange: (m) => this.render(m),
      onFinish: (skipped) => {
        // Let the last praise fade before reporting, unless skipped.
        this.onDone?.(skipped);
      },
    });
    this.machine.start();
  }

  update(dt: number): void {
    this.machine?.update(dt);
  }

  onEvent(e: GameEvent): void {
    this.machine?.event(e);
  }

  skip(): void {
    this.machine?.skip();
  }

  /** Stop without finishing (quit to menu mid-tutorial). */
  stop(): void {
    this.machine?.reset();
    this.machine = null;
    this.hideAll();
  }

  private render(m: TutorialMachine): void {
    const step = m.step;
    if (m.phase === 'prompt' && step) {
      this.el.classList.add('is-active');
      this.root.classList.add('is-tutorial');
      this.praise.classList.remove('is-shown');
      if (this.shownIndex !== m.index) {
        this.shownIndex = m.index;
        this.el.dataset.side = step.side;
        this.iconBox.dataset.icon = step.icon;
        this.iconBox.replaceChildren(icon(step.icon));
        this.textEl.data = step.text;
        this.hintEl.textContent = step.hint ?? '';
        this.hintEl.style.display = step.hint ? '' : 'none';
      }
      this.root.dataset.tutSide = step.side;
      this.prompt.classList.add('is-shown');
      this.dots.querySelectorAll('.tt__dot').forEach((d, i) => {
        d.classList.toggle('is-done', i < m.index);
        d.classList.toggle('is-now', i === m.index);
      });
    } else if (m.phase === 'praise') {
      this.prompt.classList.remove('is-shown');
      delete this.root.dataset.tutSide;
      this.praise.textContent = m.praiseText;
      this.praise.classList.toggle('is-big', m.celebrating);
      this.praise.classList.add('is-shown');
    } else {
      this.hideAll();
    }
  }

  private hideAll(): void {
    this.prompt.classList.remove('is-shown');
    this.praise.classList.remove('is-shown');
    this.el.classList.remove('is-active');
    this.root.classList.remove('is-tutorial');
    delete this.root.dataset.tutSide;
    this.shownIndex = -1;
  }
}
