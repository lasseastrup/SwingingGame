/**
 * Draws the tutorial (DESIGN §12.5): the prompt beside the thumb it is about, with its picture and
 * a few words, step dots and a Skip button at the top, and the praise between steps. The hand
 * indicator the prompt is about pulses (via `data-tut-side` on the UI root).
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
    this.iconBox = h('div', { class: 'ps-tut__icon' });
    this.hintEl = h('p', { class: 'ps-tut__hint' });
    this.prompt = h('div', { class: 'ps-tut__prompt', role: 'status', 'aria-live': 'polite' }, this.iconBox, h('div', null, h('p', { class: 'ps-tut__text' }, this.textEl), this.hintEl));
    this.praise = h('div', { class: 'ps-tut__praise', 'aria-live': 'polite' });
    this.dots = h('div', { class: 'ps-tut__dots', 'aria-hidden': 'true' });
    const skip = button('skip-tutorial', 'Skip tutorial', { icon: icon('next'), variant: 'quiet', className: 'ps-tut__skip' });
    skip.append(skip.querySelector('svg')!);
    this.el = h(
      'div',
      { class: 'ps-tut', 'data-side': 'center' },
      // The same three columns as the HUD's top row, so the bar sits where the mode info was.
      h('div', { class: 'ps-tut__top' }, h('span', { class: 'ps-tut__l' }), h('div', { class: 'ps-tut__bar' }, this.dots, skip), h('span', { class: 'ps-tut__r' })),
      this.prompt,
      this.praise,
    );
  }

  get active(): boolean {
    return this.machine?.active ?? false;
  }

  start(steps: TutorialStep[], onDone: (skipped: boolean) => void): void {
    this.machine?.reset();
    this.onDone = onDone;
    this.shownIndex = -1;
    this.dots.replaceChildren(...steps.map(() => h('span', { class: 'ps-tut__dot' })));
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
      this.dots.querySelectorAll('.ps-tut__dot').forEach((d, i) => {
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
