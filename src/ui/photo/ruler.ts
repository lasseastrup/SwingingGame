/** A ring of the lens, turned with a finger: ticks and numbers run past a needle, with a click at home. */
import { h } from '../dom';
import { passed, settle, type Dial } from './dials';

export interface RulerHooks {
  /** `live` while it is still turning. */
  change(value: number, live: boolean): void;
  /** A number went past the needle. */
  tick(home: boolean): void;
}

/** One tick (rem). */
const TICK = 1.15;

export class Ruler {
  readonly el: HTMLElement;
  private readonly tape = h('div', { class: 'rl__tape' });
  private dial: Dial | null = null;
  /** Where the finger has it, and where it shows, which differ around home. */
  private raw = 0;
  private at = 0;
  private speed = 0;
  private pointer = -1;
  private x = 0;
  private when = 0;
  private rem = 10;

  constructor(private readonly hooks: RulerHooks) {
    this.el = h('div', { class: 'rl', role: 'slider', tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', { class: 'rl__glass' }, this.tape), h('i', { class: 'rl__needle' }));
    this.el.addEventListener('pointerdown', (e) => {
      if (this.pointer !== -1 || !this.dial) return;
      this.pointer = e.pointerId;
      this.rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
      this.x = e.clientX;
      this.when = e.timeStamp;
      this.speed = 0;
      this.raw = this.at;
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch {
        // A synthetic pointer: its moves still arrive while it is over the ring.
      }
      e.preventDefault();
    });
    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointer) return;
      const d = -(e.clientX - this.x) / (this.rem * TICK);
      const dt = Math.max(1, e.timeStamp - this.when) / 1000;
      this.x = e.clientX;
      this.when = e.timeStamp;
      this.speed = this.speed * 0.6 + (d / dt) * 0.4;
      this.turn(this.raw + d, true);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = -1;
      // It was held still before it was let go: it stays.
      if (e.timeStamp - this.when > 60 || Math.abs(this.speed) < 4) this.speed = 0;
      if (this.speed === 0) this.done();
    };
    this.el.addEventListener('pointerup', up);
    this.el.addEventListener('pointercancel', up);
    this.el.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!this.dial || (!d && e.key !== 'Home')) return;
      e.preventDefault();
      this.speed = 0;
      this.turn(d ? Math.round(this.at) + d : this.dial.home, true, 0.4);
      this.done();
    });
  }

  get busy(): boolean {
    return this.pointer !== -1 || this.speed !== 0;
  }

  /** Another ring under the finger. */
  use(dial: Dial, value: number): void {
    this.dial = dial;
    this.speed = 0;
    const y = (n: number) => (n * 10).toFixed(1);
    const wide = dial.length * 10;
    let short = '';
    let long = '';
    for (let i = 0; i <= dial.length + 0.01; i++) {
      if (dial.marks.some((m) => Math.abs(m.at - i) < 0.45)) continue;
      if (dial.long && i % dial.long === 0) long += `M${y(i)} 0V13`;
      else short += `M${y(i)} 0V8`;
    }
    const home = dial.marks.find((m) => Math.abs(m.at - dial.home) < 0.1);
    this.tape.style.width = `${(dial.length * TICK).toFixed(3)}rem`;
    this.tape.innerHTML = `<svg viewBox="0 0 ${wide.toFixed(1)} 40" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"><path d="${short}" opacity=".5"/><path d="${long}${dial.marks.map((m) => `M${y(m.at)} 0V14`).join('')}"/></g>${home ? '' : `<path d="M${y(dial.home)} 0V14" stroke="#ffcf3f" stroke-width="2.6" stroke-linecap="round"/>`}</svg>${dial.marks.map((m) => `<b style="left:${(m.at * TICK).toFixed(3)}rem"${m === home ? ' class="is-home"' : ''}>${m.text}</b>`).join('')}`;
    this.el.setAttribute('aria-label', dial.name);
    this.at = this.raw = Math.max(0, Math.min(dial.length, dial.at(value)));
    this.draw(value);
  }

  /** The value came from elsewhere. */
  value(v: number): void {
    if (!this.dial || this.busy) return;
    const at = Math.max(0, Math.min(this.dial.length, this.dial.at(v)));
    if (Math.abs(at - this.at) < 0.06) return;
    this.at = this.raw = at;
    this.draw(v);
  }

  /** Back in its notch. */
  home(): void {
    if (!this.dial) return;
    this.speed = 0;
    this.turn(this.dial.home, true);
    this.done();
  }

  /** It runs on for a little after it was let go. */
  step(dt: number): void {
    if (this.speed === 0 || this.pointer !== -1 || !this.dial) return;
    this.speed *= Math.exp(-4.2 * dt);
    const to = this.raw + this.speed * dt;
    // It stops when it is slow, at an end, and in the notch if it rolls into it slowly.
    const slow = Math.abs(this.speed) < 2.2;
    this.turn(to, true);
    if (slow || to < 0 || to > this.dial.length || (Math.abs(this.speed) < 9 && this.at === this.dial.home)) {
      this.speed = 0;
      this.done();
    }
  }

  private turn(to: number, live: boolean, notch?: number): void {
    const d = this.dial!;
    this.raw = Math.max(-0.5, Math.min(d.length + 0.5, to));
    const at = settle(d, this.raw, notch);
    if (at === this.at) return;
    const home = at === d.home && this.at !== d.home;
    if (home || passed(d, this.at, at)) this.hooks.tick(home);
    this.at = at;
    const v = d.value(at);
    this.draw(v);
    this.hooks.change(v, live);
  }

  private done(): void {
    if (this.dial) this.hooks.change(this.dial.value(this.at), false);
  }

  private draw(v: number): void {
    const d = this.dial!;
    this.tape.style.transform = `translateX(${(-this.at * TICK).toFixed(3)}rem)`;
    this.el.classList.toggle('is-home', this.at === d.home);
    this.el.setAttribute('aria-valuenow', String(Math.round((this.at / d.length) * 100)));
    this.el.setAttribute('aria-valuetext', d.read(v));
  }
}
