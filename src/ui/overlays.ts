/**
 * Overlays above the screens: the loader shown while a world generates, the rotate-your-phone card,
 * the confirmation dialog and the toast (used for the "new version" prompt).
 */
import { gloveSvg } from './art/glove';
import { area, box, disc, draw, fine, marks, part, svg as drawing, tube } from './art/ink';
import { TOY as T, eyes } from './art/props';
import { TIPS } from './copy/tips';
import { blocking, button, h, svg, text } from './dom';
import { formatPercent } from './format';
import { icon } from './icons';
import { logoSvg } from './logo';

/** How long a tip stays (ms): time to read it twice. */
const TIP_MS = 5200;

/**
 * Progress is an arm reaching across the studio for the button at the other end. Everything that moves
 * is a transform with a transition, which the compositor goes on drawing while the page is busy
 * building a city.
 */
export class Loader {
  readonly el: HTMLElement;
  private readonly arm = h('i', { class: 'ld__hose' });
  private readonly hand = h('span', { class: 'ld__hand' });
  private readonly label = text('Getting ready');
  private readonly pct = text('0%');
  private readonly tipEl = h('p', { class: 'ld__tip' });
  private readonly logoBox = h('div', { class: 'ld__logo' });
  private readonly sweep = h('div', { class: 'ld__sweep' });
  private tipTimer: ReturnType<typeof setInterval> | null = null;
  private tipIndex = Math.floor(Math.random() * TIPS.length);
  private open = false;

  constructor() {
    this.hand.innerHTML = gloveSvg('point', { ink: 4.6 });
    this.logoBox.append(svg(logoSvg()));
    this.el = blocking(
      h(
        'div',
        { class: 'ld', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': 'Loading' },
        this.sweep,
        this.logoBox,
        h('div', { class: 'ld__reach', 'aria-hidden': 'true' }, h('span', { class: 'ld__button' }), this.arm, this.hand),
        h('p', { class: 'ld__label' }, h('b', null, this.pct), ' ', h('span', null, this.label)),
        this.tipEl,
      ),
    );
  }

  get visible(): boolean {
    return this.open;
  }

  setFinished(on: boolean): void {
    this.logoBox.replaceChildren(svg(logoSvg({ finished: on })));
  }

  show(label = 'Getting ready', tip?: string): void {
    this.open = true;
    this.el.classList.remove('is-done');
    this.el.classList.add('is-open');
    this.takeOver();
    this.progress(0, label);
    this.setTip(tip ?? TIPS[this.tipIndex % TIPS.length]);
    if (this.tipTimer === null && tip === undefined) this.tipTimer = setInterval(() => this.nextTip(), TIP_MS);
  }

  /** 0–1, and optionally what is happening ("Raising the city"). */
  progress(fraction: number, label?: string): void {
    const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
    this.el.style.setProperty('--f', f.toFixed(3));
    this.pct.data = formatPercent(f);
    this.el.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    this.el.classList.toggle('is-done', f >= 1);
    if (label !== undefined) this.label.data = label;
  }

  setTip(tip: string): void {
    this.tipEl.textContent = `*${tip}`;
  }

  hide(): void {
    this.open = false;
    this.el.classList.remove('is-open');
    if (this.tipTimer !== null) {
      clearInterval(this.tipTimer);
      this.tipTimer = null;
    }
  }

  /**
   * The page's own first picture (index.html) is still up: a light going past a car in the dark. The
   * same light goes on here from where it is, and only what was in front of it fades.
   */
  private takeOver(): void {
    const boot = document.getElementById('boot');
    this.el.classList.toggle('is-first', boot !== null);
    if (!boot) return;
    const light = boot.querySelector('i')?.getAnimations?.()[0];
    const ours = this.sweep.getAnimations?.()[0];
    if (light && ours) ours.currentTime = Number(light.currentTime ?? 0) - Number(light.effect?.getTiming().delay ?? 0);
    boot.style.pointerEvents = 'none';
    const leave = boot.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 480, easing: 'ease-in-out', fill: 'forwards' });
    if (leave) leave.onfinish = () => boot.remove();
    else boot.remove();
  }

  private nextTip(): void {
    this.tipEl.classList.add('is-fading');
    setTimeout(() => {
      // Coprime with the list's length: every tip comes up once before one comes back.
      this.tipIndex += 23;
      this.setTip(TIPS[this.tipIndex % TIPS.length]);
      this.tipEl.classList.remove('is-fading');
    }, 320);
  }
}

/** A phone, upright, that would like to be lying down. */
const ROTATE_PHONE = drawing(
  draw([
    part(area(box(26, 4, 48, 92, 10), T.navy)),
    fine(area(box(31, 10, 38, 80, 5), T.sky)),
    marks(area(box(31, 66, 38, 24, 5), T.green), area(box(35, 46, 9, 28, 1), T.cream), area(box(47, 54, 8, 20, 1), T.pink), area(box(58, 40, 8, 34, 1), T.paper), area(disc(60, 22, 6), T.mustard)),
    ...eyes(50, 32, 17, 7.5, 0, 0.6),
    marks(tube('M43 46Q50 42 57 46', 3, T.ink)),
  ]),
  '16 -6 68 112',
);

export class RotateCard {
  readonly el: HTMLElement;
  constructor() {
    const phone = h('span', { class: 'rt__phone' });
    phone.innerHTML = ROTATE_PHONE;
    const hand = (cls: string, pose: 'pinch' | 'open') => {
      const el = h('span', { class: `rt__hand ${cls}` });
      el.innerHTML = gloveSvg(pose, { ink: 5 });
      return el;
    };
    this.el = blocking(
      h(
        'div',
        { class: 'rt', role: 'alertdialog', 'aria-label': 'Turn your phone sideways' },
        h('div', { class: 'rt__stage', 'aria-hidden': 'true' }, h('span', { class: 'rt__turn' }, phone, hand('rt__hand--a', 'pinch'), hand('rt__hand--b', 'pinch'))),
        h('p', { class: 'rt__title' }, 'Turn your phone sideways'),
        h('p', { class: 'rt__body' }, 'It would do it by itself, but it has no arms.'),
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
  private readonly ok = button('dialog-ok', 'OK', { variant: 'teal' });
  private readonly cancel = button('dialog-cancel', 'Cancel', { variant: 'white', extra: { 'data-default': true } });
  private resolve: ((ok: boolean) => void) | null = null;

  constructor() {
    const hand = (cls: string, flip: boolean) => {
      const el = h('span', { class: `dg__hand ${cls}`, 'aria-hidden': 'true' });
      el.innerHTML = gloveSvg('fist', { ink: 4.6 });
      if (flip) el.style.scale = '-1 1';
      return el;
    };
    this.el = blocking(
      h(
        'div',
        { class: 'dg', role: 'alertdialog', 'aria-modal': 'true' },
        h(
          'div',
          { class: 'dg__box' },
          h('div', { class: 'dg__paper paper' }, h('h2', null, this.title), h('p', null, this.body), h('div', { class: 'dg__actions' }, this.cancel, this.ok)),
          hand('dg__hand--l', false),
          hand('dg__hand--r', true),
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
    this.ok.classList.toggle('ps-btn--coral', !!o.danger);
    this.ok.classList.toggle('ps-btn--teal', !o.danger);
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
  private readonly action = button('toast-action', 'OK', { variant: 'teal small' });
  private onAction: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.el = blocking(
      h(
        'div',
        { class: 'ts', role: 'status', 'aria-live': 'polite' },
        h('span', { class: 'ts__text' }, this.msg),
        this.action,
        blocking(h('button', { type: 'button', class: 'ts__close ps-press', 'data-action': 'toast-close', 'aria-label': 'Dismiss' }, icon('close'))),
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
