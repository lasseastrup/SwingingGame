/**
 * Overlays above the screens: the loader shown while a world generates, the rotate-your-phone card,
 * the confirmation dialog and the toast (used for the "new version" prompt).
 */
import { blocking, button, h, svg, text } from './dom';
import { formatPercent } from './format';
import { icon } from './icons';
import { logoSvg } from './logo';

/** One line each, from DESIGN §2–§9: what a player can learn while the world generates. */
export const LOADER_TIPS: readonly string[] = [
  'Push the stick hard to one side at speed to drift.',
  'Drift longer for hotter sparks: blue, orange, purple.',
  'Straighten out of a drift for a mini-turbo.',
  'Hold the button and an arm grabs the nearest building.',
  'Let go on the upswing for a speed boost.',
  'Tap the button in the air to zip toward a building.',
  'Tap the button on the ground to hop.',
  'Dive off a rooftop, then grab a building at the bottom.',
  'Perfect releases in a row fill the flow meter fast.',
  'The planet is small: keep going and you come back round.',
  'Day and night are places: drive round the planet to find the sunset.',
];

export class Loader {
  readonly el: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly label = text('Getting ready');
  private readonly pct = text('0%');
  private readonly tipEl: HTMLElement;
  private readonly tipText = text('');
  private tipTimer: ReturnType<typeof setInterval> | null = null;
  private tipIndex = 0;
  private open = false;

  constructor() {
    this.fill = h('div', { class: 'ps-loader__fill' });
    this.tipEl = h('p', { class: 'ps-loader__tip' }, h('b', null, 'TIP'), h('span', null, this.tipText));
    this.el = blocking(
      h(
        'div',
        { class: 'ps-loader', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': 'Loading' },
        h(
          'div',
          { class: 'ps-loader__box' },
          h('div', { class: 'ps-loader__logo' }, svg(logoSvg())),
          h(
            'div',
            { class: 'ps-loader__status' },
            h('div', { class: 'ps-loader__orb', 'aria-hidden': 'true' }),
            h(
              'div',
              { class: 'ps-loader__meter' },
              h('div', { class: 'ps-loader__label' }, h('span', null, this.label), h('span', { class: 'ps-num' }, this.pct)),
              h('div', { class: 'ps-loader__bar' }, this.fill),
            ),
          ),
          this.tipEl,
        ),
      ),
    );
    this.tipIndex = Math.floor(Math.random() * LOADER_TIPS.length);
  }

  get visible(): boolean {
    return this.open;
  }

  show(label = 'Getting ready', tip?: string): void {
    this.open = true;
    this.el.classList.add('is-open');
    this.progress(0, label);
    this.setTip(tip ?? LOADER_TIPS[this.tipIndex % LOADER_TIPS.length]);
    if (this.tipTimer === null && tip === undefined) {
      this.tipTimer = setInterval(() => this.nextTip(), 5200);
    }
  }

  /** 0–1, and optionally what is happening ("Raising the city"). */
  progress(fraction: number, label?: string): void {
    const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
    this.fill.style.transform = `scaleX(${f})`;
    this.pct.data = formatPercent(f);
    this.el.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    if (label !== undefined) this.label.data = label;
  }

  setTip(tip: string): void {
    this.tipText.data = tip;
  }

  hide(): void {
    this.open = false;
    this.el.classList.remove('is-open');
    if (this.tipTimer !== null) {
      clearInterval(this.tipTimer);
      this.tipTimer = null;
    }
  }

  private nextTip(): void {
    this.tipEl.classList.add('is-fading');
    setTimeout(() => {
      this.tipIndex++;
      this.setTip(LOADER_TIPS[this.tipIndex % LOADER_TIPS.length]);
      this.tipEl.classList.remove('is-fading');
    }, 320);
  }
}

/**
 * A phone turning from portrait to landscape. Its screen shows the game as it looks in landscape
 * (planet, cyan left circle, magenta right diamond), drawn turned a quarter so it comes upright as
 * the phone does; with the arrow, even a still frame says "turn me".
 */
const ROTATE_ART =
  `<svg class="ps-rotate__art" viewBox="0 -12 200 172" aria-hidden="true">` +
  `<g class="ps-rotate__arrow" fill="none" stroke="#5ff2df" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="M164 43A74 74 0 0 0 75 10"/><path d="M88.5 13.6L75 10l8-11.5"/></g>` +
  `<g class="ps-rotate__device">` +
  `<rect x="70" y="22" width="60" height="116" rx="13" fill="#0d1430" stroke="#ffffff" stroke-width="5"/>` +
  `<rect x="94" y="29" width="12" height="4" rx="2" fill="#ffffff"/>` +
  `<g transform="translate(100 82) rotate(90)">` +
  `<clipPath id="ps-rotate-screen"><rect x="-46" y="-21" width="92" height="42" rx="6"/></clipPath>` +
  `<rect x="-46" y="-21" width="92" height="42" rx="6" fill="#1b2a66"/>` +
  `<g clip-path="url(#ps-rotate-screen)">` +
  `<circle cx="0" cy="22" r="17" fill="#3a8be6"/>` +
  `<path d="M-8 8v-6h5v6M2 8V-4h5V8" fill="#f3dfbd"/>` +
  `<path d="M-20 -12L-6 2" stroke="#fff" stroke-width="1.6"/><circle cx="-6" cy="3" r="3" fill="#ff6b57"/>` +
  `<circle cx="-34" cy="10" r="6" fill="none" stroke="#3fe2ff" stroke-width="2.6"/>` +
  `<rect x="28.5" y="4.5" width="9" height="9" rx="1.5" transform="rotate(45 33 9)" fill="none" stroke="#ff55da" stroke-width="2.6"/>` +
  `</g></g></g></svg>`;

export class RotateCard {
  readonly el: HTMLElement;
  constructor() {
    this.el = blocking(
      h(
        'div',
        { class: 'ps-rotate', role: 'alertdialog', 'aria-label': 'Turn your phone sideways' },
        h(
          'div',
          { class: 'ps-rotate__box' },
          h('div', { class: 'ps-rotate__logo' }, svg(logoSvg())),
          svg(ROTATE_ART),
          h('p', { class: 'ps-rotate__title' }, 'Turn your phone sideways'),
          h('p', { class: 'ps-rotate__body' }, 'Car With Arms? is played in landscape, one thumb on each side.'),
        ),
      ),
    );
  }

  set(open: boolean): void {
    this.el.classList.toggle('is-open', open);
  }
}

export interface ConfirmOptions {
  title: string;
  body: string;
  confirm: string;
  cancel?: string;
  danger?: boolean;
}

export class Dialog {
  readonly el: HTMLElement;
  private readonly title = text('');
  private readonly body = text('');
  private readonly ok: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private resolve: ((ok: boolean) => void) | null = null;

  constructor() {
    this.ok = button('dialog-ok', 'OK', { variant: 'primary' });
    this.cancel = button('dialog-cancel', 'Cancel', { variant: 'quiet' });
    this.el = blocking(
      h(
        'div',
        { class: 'ps-dialog', role: 'alertdialog', 'aria-modal': 'true' },
        h(
          'div',
          { class: 'ps-dialog__box' },
          h('h2', { class: 'ps-dialog__title' }, this.title),
          h('p', { class: 'ps-dialog__body' }, this.body),
          h('div', { class: 'ps-dialog__actions' }, this.cancel, this.ok),
        ),
      ),
    );
  }

  get open(): boolean {
    return this.resolve !== null;
  }

  confirm(o: ConfirmOptions): Promise<boolean> {
    this.close(false);
    this.title.data = o.title;
    this.body.data = o.body;
    this.ok.querySelector('.ps-btn__label')!.textContent = o.confirm;
    this.cancel.querySelector('.ps-btn__label')!.textContent = o.cancel ?? 'Cancel';
    this.ok.classList.toggle('ps-btn--danger', !!o.danger);
    this.ok.classList.toggle('ps-btn--primary', !o.danger);
    this.el.classList.add('is-open');
    return new Promise((resolve) => (this.resolve = resolve));
  }

  close(ok: boolean): void {
    const r = this.resolve;
    this.resolve = null;
    this.el.classList.remove('is-open');
    r?.(ok);
  }
}

export class Toast {
  readonly el: HTMLElement;
  private readonly msg = text('');
  private readonly action: HTMLButtonElement;
  private onAction: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.action = button('toast-action', 'OK', { variant: 'teal' });
    this.el = blocking(
      h(
        'div',
        { class: 'ps-toast', role: 'status', 'aria-live': 'polite' },
        icon('sparkle'),
        h('span', { class: 'ps-toast__text' }, this.msg),
        this.action,
        blocking(h('button', { type: 'button', class: 'ps-iconbtn ps-press', 'data-action': 'toast-close', 'aria-label': 'Dismiss' }, icon('close'))),
      ),
    );
  }

  /** Show a message, optionally with one action button, for `ms` (0 keeps it up). */
  show(message: string, action?: { label: string; run: () => void }, ms = 3500): void {
    this.msg.data = message;
    this.onAction = action?.run ?? null;
    this.action.style.display = action ? '' : 'none';
    if (action) this.action.querySelector('.ps-btn__label')!.textContent = action.label;
    this.el.classList.add('is-open');
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = ms > 0 ? setTimeout(() => this.hide(), ms) : null;
  }

  hide(): void {
    this.el.classList.remove('is-open');
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  runAction(): void {
    const run = this.onAction;
    this.hide();
    run?.();
  }
}
