/**
 * Menus without a finger: arrow keys or the d-pad move the focus to the nearest thing that way, Enter
 * or A presses it, Esc or B goes back, the shoulder buttons turn pages. What has the focus is pointed
 * at by a white glove on a long arm, which comes in from the nearest edge of the screen.
 */
import { gloveSvg } from './art/glove';
import { h } from './dom';

export type Way = 'left' | 'right' | 'up' | 'down';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The nearest box that way, or −1. Straight ahead counts for more than near: two boxes that overlap
 * across the way are in the same row, whatever lies diagonally between them.
 */
export function nearest(from: Box, list: readonly Box[], way: Way): number {
  const across = way === 'left' || way === 'right';
  const sign = way === 'left' || way === 'up' ? -1 : 1;
  let best = -1;
  let score = Infinity;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const [fa0, fa1, fb0, fb1] = across ? [from.x0, from.x1, from.y0, from.y1] : [from.y0, from.y1, from.x0, from.x1];
    const [ba0, ba1, bb0, bb1] = across ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
    // Its middle must lie beyond ours, and it must not merely surround us.
    const ahead = sign * ((ba0 + ba1) / 2 - (fa0 + fa1) / 2);
    if (ahead <= 1) continue;
    const gap = Math.max(0, sign > 0 ? ba0 - fa1 : fa0 - ba1);
    const side = Math.max(0, Math.max(fb0, bb0) - Math.min(fb1, bb1));
    const off = Math.abs((bb0 + bb1) / 2 - (fb0 + fb1) / 2);
    const s = gap + side * 3 + off * 0.35 + ahead * 0.05;
    if (s < score) {
      score = s;
      best = i;
    }
  }
  return best;
}

export interface NavHooks {
  /** What has the stage and wants the keys, or null while the game has them. */
  layer(): HTMLElement | null;
  /** Esc or B. True when there was something to go back from. */
  back(): boolean;
}

const WAYS: Record<string, Way> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex="0"]';
/** Gamepad (standard mapping). */
const PAD: Record<number, Way> = { 14: 'left', 15: 'right', 12: 'up', 13: 'down' };

export class Nav {
  readonly el = h('div', { class: 'nav', 'aria-hidden': 'true' });
  private readonly hand = h('div', { class: 'nav__hand' });
  /** Where the focus was when a layer was left. */
  private readonly memory = new WeakMap<HTMLElement, HTMLElement>();
  private on = false;
  private frame = 0;
  private readonly held = new Map<string, number>();
  private armed = false;
  private side = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: NavHooks,
  ) {
    this.hand.innerHTML = `<i></i>${gloveSvg('point', { ink: 4.6 })}`;
    this.el.append(this.hand);
  }

  /** The player is using keys or a pad in the menus. */
  get active(): boolean {
    return this.on;
  }

  /** A key in a menu. True when it was used, so that the game must not see it. */
  key(e: KeyboardEvent): boolean {
    const layer = this.hooks.layer();
    if (!layer) return false;
    if (e.key === 'Escape') return this.hooks.back();
    if (e.key === 'Tab') {
      this.turnOn(true);
      requestAnimationFrame(() => this.point());
      return false;
    }
    const at = document.activeElement as HTMLElement | null;
    const typing = at instanceof HTMLInputElement;
    if (e.key === 'Enter' || (e.key === ' ' && !typing)) {
      // Nothing has the focus yet: the first press only shows where it is.
      if (!at || !layer.contains(at)) {
        this.focus(this.home(layer));
        return true;
      }
      // The browser clicks a focused button by itself; the game must still not hear of it.
      return !typing;
    }
    const way = WAYS[e.key];
    if (!way || (typing && (way === 'left' || way === 'right'))) return false;
    // A slider has used it already.
    if (!e.defaultPrevented) this.move(way);
    else this.turnOn(true);
    return true;
  }

  /** The screen changed: the focus goes where it was last time there, or to the main thing on it. */
  sync(): void {
    const layer = this.hooks.layer();
    if (layer && this.on) this.focus(this.home(layer));
    else if (!layer) this.point();
    if (layer) this.poll();
  }

  /** The same screen has other things on it: point at what has the focus, or give it to something if that is gone. */
  renew(): void {
    const layer = this.hooks.layer();
    if (layer && this.on && !layer.contains(document.activeElement)) this.focus(this.home(layer));
    else this.point();
  }

  /** A finger or a mouse: the hand goes away. */
  pointer(): void {
    this.turnOn(false);
  }

  /** Point again: something moved. */
  point(): void {
    const layer = this.hooks.layer();
    const el = document.activeElement as HTMLElement | null;
    const show = this.on && !!layer && !!el && layer.contains(el);
    this.el.classList.toggle('is-on', show);
    if (!show || !el) return;
    this.memory.set(layer, el);
    const b = el.getBoundingClientRect();
    const v = this.root.getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
    // In from the nearest edge; from below when both sides are a long way off.
    const left = b.left - v.left;
    const right = v.right - b.right;
    const below = (v.bottom - b.bottom) * 1.4 + 3 * rem;
    const least = Math.min(left, right, below);
    let x: number;
    let y: number;
    let turn: number;
    let side: string;
    if (least === below) {
      [x, y, turn, side] = [b.left + Math.min(b.width * 0.5, 6 * rem), b.bottom - 0.5 * rem, -8, 'below'];
    } else if (left <= right) {
      [x, y, turn, side] = [b.left + 0.4 * rem, b.top + b.height * 0.56, 80, 'left'];
    } else {
      [x, y, turn, side] = [b.right - 0.4 * rem, b.top + b.height * 0.56, -80, 'right'];
    }
    // From another edge it does not swing across the screen: that hand leaves and this one arrives.
    const jump = side !== this.side;
    this.side = side;
    this.hand.classList.toggle('is-jump', jump);
    const pose = (back: number) => `translate(${(x - v.left).toFixed(1)}px,${(y - v.top).toFixed(1)}px) rotate(${turn}deg) translateY(${back}rem)`;
    if (jump) {
      this.hand.style.transform = pose(14);
      void this.hand.offsetWidth;
      this.hand.classList.remove('is-jump');
    }
    this.hand.style.transform = pose(0);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  // -------------------------------------------------------------------------------------------

  move(way: Way): void {
    const layer = this.hooks.layer();
    if (!layer) return;
    const at = document.activeElement as HTMLElement | null;
    if (!this.on || !at || !layer.contains(at)) {
      this.focus(at && layer.contains(at) ? at : this.home(layer));
      return;
    }
    const all = targets(layer).filter((e) => e !== at);
    const i = nearest(rect(at), all.map(rect), way);
    if (i >= 0) this.focus(all[i]);
    else this.nudge(way);
  }

  /** Nothing that way: the hand says so. */
  private nudge(way: Way): void {
    const d = { left: '-6px,0', right: '6px,0', up: '0,-6px', down: '0,6px' }[way];
    this.hand.firstElementChild?.parentElement?.animate?.([{ translate: '0 0' }, { translate: d.replace(',', ' ') }, { translate: '0 0' }], { duration: 160 });
  }

  private focus(el: HTMLElement | null): void {
    this.turnOn(true);
    if (!el) return;
    el.focus({ preventScroll: true });
    // Where a thing is moved into view by its own screen, scrolling would only get in the way.
    if (!el.closest('[data-still]')) el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    this.point();
    // Screens and buttons spring into place: point again once they have.
    window.setTimeout(() => this.point(), 420);
  }

  private home(layer: HTMLElement): HTMLElement | null {
    const last = this.memory.get(layer);
    if (last?.isConnected && layer.contains(last) && last.getClientRects().length > 0) return last;
    const all = targets(layer);
    return all.find((e) => e.hasAttribute('data-default')) ?? all[0] ?? null;
  }

  private turnOn(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.root.classList.toggle('is-keys', on);
    if (!on) this.el.classList.remove('is-on');
  }

  // ------------------------------------------------------------------ The gamepad

  /** Watch the pads while a menu is up; there is nothing to watch without one. */
  poll(): void {
    if (this.frame || !anyPad()) return;
    // What is held when a menu opens was meant for the game.
    this.armed = false;
    const step = (now: number) => {
      this.frame = 0;
      if (!this.hooks.layer() || !anyPad()) {
        this.held.clear();
        return;
      }
      this.read(now);
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private read(now: number): void {
    const down = new Set<string>();
    for (const p of navigator.getGamepads()) {
      if (!p?.connected) continue;
      p.buttons.forEach((b, i) => b.pressed && down.add(PAD[i] ?? `b${i}`));
      const [x = 0, y = 0] = p.axes;
      if (Math.max(Math.abs(x), Math.abs(y)) > 0.6) down.add(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up');
    }
    if (!this.armed) {
      this.armed = down.size === 0;
      return;
    }
    for (const k of this.held.keys()) if (!down.has(k)) this.held.delete(k);
    for (const k of down) {
      const next = this.held.get(k);
      const way = k === 'left' || k === 'right' || k === 'up' || k === 'down' ? k : null;
      if (next !== undefined && (!way || now < next)) continue;
      this.held.set(k, now + (next === undefined ? 380 : 110));
      if (way) this.pad(way);
      else if (next === undefined) this.press(k);
    }
  }

  private pad(way: Way): void {
    // Sliders and the like answer to arrow keys: ask them first.
    const at = document.activeElement;
    const key = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' }[way];
    if (this.on && at && this.hooks.layer()?.contains(at)) {
      const e = new KeyboardEvent('keydown', { key, bubbles: false, cancelable: true });
      at.dispatchEvent(e);
      if (e.defaultPrevented) return;
    }
    this.move(way);
  }

  private press(k: string): void {
    const layer = this.hooks.layer();
    if (!layer) return;
    if (k === 'b0') {
      const at = document.activeElement as HTMLElement | null;
      if (this.on && at && layer.contains(at)) at.click();
      else this.focus(this.home(layer));
    } else if (k === 'b1') this.hooks.back();
    // The shoulders turn pages and change tabs, where there are any.
    else if (k === 'b4' || k === 'b5') layer.querySelector<HTMLElement>(k === 'b4' ? '[data-page="prev"]' : '[data-page="next"]')?.click();
  }
}

function anyPad(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return false;
  for (const p of navigator.getGamepads()) if (p?.connected) return true;
  return false;
}

function targets(layer: HTMLElement): HTMLElement[] {
  return [...layer.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.tabIndex >= 0 && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');
}

function rect(e: HTMLElement): Box {
  const r = e.getBoundingClientRect();
  return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
}
