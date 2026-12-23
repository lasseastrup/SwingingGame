/**
 * The camera is on: a bar above and one below, and a way out for whoever has seen it. While a scene can
 * be skipped the whole screen listens for a press that stays: a thumb anywhere, a key, a pad's button.
 */
import { h } from '../dom';
import { icon } from '../icons';
import { UI_ATTR } from '../target';

/** How long to hold (ms). */
const HOLD = 750;

export class Cinema {
  readonly el: HTMLElement;
  private readonly halves: [HTMLElement, HTMLElement];
  private readonly button: HTMLElement;
  private skip: (() => void) | null = null;
  private fill: Animation[] = [];
  private held = false;
  private quiet = 0;
  private on = false;
  /** The scene is asking for a button: the screen is the game's, and the way out only its own size. */
  private shared = false;

  constructor(private readonly changed: (on: boolean) => void) {
    this.halves = [h('i'), h('i')];
    this.button = h(
      'div',
      { class: 'cn__skip', 'aria-hidden': 'true' },
      h('span', null, 'Hold to skip'),
      h('div', { class: 'cn__ring' }, h('b', { class: 'cn__track' }), h('div', { class: 'cn__half cn__half--r' }, this.halves[0]), h('div', { class: 'cn__half cn__half--l' }, this.halves[1]), icon('skip')),
    );
    this.el = h('div', { class: 'cn' }, h('div', { class: 'cn__bar cn__bar--t' }), h('div', { class: 'cn__bar cn__bar--b' }), this.button);
    this.button.setAttribute(UI_ATTR, '');
    this.el.addEventListener('pointerdown', () => this.press());
    for (const t of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(t, this.up);
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
  }

  set(on: boolean, skip?: () => void): void {
    this.skip = on ? (skip ?? null) : null;
    this.let();
    this.claim();
    if (this.skip) this.show(3200);
    if (on === this.on) return;
    this.on = on;
    this.el.classList.toggle('is-on', on);
    this.changed(on);
  }

  /**
   * "Give a hand", says the scene, and waits for a touch: it must reach the game, so while something is
   * asked for only the button itself is a way out, and no key or pad button is.
   */
  share(on: boolean): void {
    if (on === this.shared) return;
    this.shared = on;
    this.let();
    this.claim();
    if (this.skip) this.show(3200);
  }

  private claim(): void {
    const all = this.skip !== null && !this.shared;
    this.el.toggleAttribute(UI_ATTR, all);
    this.el.classList.toggle('can-skip', this.skip !== null);
    this.el.classList.toggle('is-shared', this.shared);
  }

  /** Every frame: a pad has no events of its own. */
  update(): void {
    if (!this.skip || this.shared || typeof navigator === 'undefined' || !navigator.getGamepads) return;
    let any = false;
    for (const p of navigator.getGamepads()) if (p?.connected) for (const b of p.buttons) any ||= b.pressed;
    if (any && !this.held) {
      this.pad = true;
      this.press();
    } else if (!any && this.pad) {
      this.pad = false;
      this.let();
    }
  }
  private pad = false;

  dispose(): void {
    for (const t of ['pointerup', 'pointercancel', 'blur']) window.removeEventListener(t, this.up);
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    clearTimeout(this.quiet);
  }

  private down = (e: KeyboardEvent): void => {
    if (this.skip && !this.shared && !e.repeat && !e.metaKey && !e.ctrlKey) this.press();
  };
  private up = (): void => this.let();

  /** The words are there for a moment, and again whenever somebody touches the screen. */
  private show(ms: number): void {
    this.el.classList.add('is-asking');
    clearTimeout(this.quiet);
    this.quiet = window.setTimeout(() => {
      if (!this.held) this.el.classList.remove('is-asking');
    }, ms);
  }

  private press(): void {
    if (!this.skip || this.held) return;
    this.held = true;
    this.show(1e6);
    this.button.classList.add('is-held');
    const ends = [
      [{ transform: 'rotate(0deg)' }, { transform: 'rotate(180deg)', offset: 0.5 }, { transform: 'rotate(180deg)' }],
      [{ transform: 'rotate(0deg)' }, { transform: 'rotate(0deg)', offset: 0.5 }, { transform: 'rotate(180deg)' }],
    ];
    this.stop();
    this.fill = this.halves.map((el, i) => el.animate?.(ends[i], { duration: HOLD, fill: 'forwards' })).filter(Boolean);
    const last = this.fill[1];
    if (last) last.onfinish = () => this.done();
    else window.setTimeout(() => this.held && this.done(), HOLD);
  }

  private let(): void {
    if (!this.held) return;
    this.held = false;
    this.button.classList.remove('is-held');
    // It empties faster than it fills.
    for (const a of this.fill) {
      a.onfinish = null;
      a.playbackRate = -3;
      a.play();
    }
    this.show(1600);
  }

  private done(): void {
    const run = this.skip;
    this.skip = null;
    this.held = false;
    this.button.classList.remove('is-held');
    this.el.classList.remove('can-skip', 'is-asking');
    this.el.removeAttribute(UI_ATTR);
    run?.();
  }

  private stop(): void {
    for (const a of this.fill) a.cancel();
    this.fill = [];
  }
}
