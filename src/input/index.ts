/**
 * Touch zones, mouse and keyboard → one `InputFrame` (DESIGN §2).
 *
 * A touch that *starts* in the left half of the element belongs to the left hand until it ends,
 * wherever the finger slides; the same for the right. One touch per hand: a second finger on a hand
 * that is already held is ignored. The mouse is one more finger. ← / A is the left hand, → / D the
 * right, P or Esc asks for a pause.
 *
 * Every press and release carries the time the finger touched or left the glass (the event's
 * `timeStamp`, on the `performance.now()` clock), so the simulation can apply it in the sub-step it
 * happened in rather than on the frame it was handled (DESIGN §2.2).
 */
import type { Hand, InputEvent, InputFrame } from '../contracts/game';
import { newInputFrame } from '../contracts/game';

export interface InputOptions {
  /**
   * Return true for a press that must not reach the hands, e.g. one that starts on a HUD button
   * or a menu. Checked once, when the press starts.
   */
  ignore?: (target: EventTarget | null) => boolean;
}

const LEFT_KEYS = new Set(['ArrowLeft', 'KeyA']);
const RIGHT_KEYS = new Set(['ArrowRight', 'KeyD']);
const PAUSE_KEYS = new Set(['KeyP', 'Escape']);

export class InputController {
  private readonly frame: InputFrame = newInputFrame();
  private pending: InputEvent[] = [];
  private pauseRequested = false;
  /** Pointer id → the hand it holds. */
  private readonly pointers = new Map<number, Hand>();
  /** Keys currently holding a hand. */
  private readonly keys = new Map<string, Hand>();
  private readonly listeners: Array<[EventTarget, string, EventListener, AddEventListenerOptions?]> = [];

  constructor(
    private readonly el: HTMLElement,
    private readonly opts: InputOptions = {},
  ) {
    el.style.touchAction = 'none';
    this.on(el, 'pointerdown', (e) => this.pointerDown(e as PointerEvent), { passive: false });
    this.on(el, 'pointerup', (e) => this.pointerUp(e as PointerEvent));
    this.on(el, 'pointercancel', (e) => this.pointerUp(e as PointerEvent));
    this.on(el, 'lostpointercapture', (e) => this.pointerUp(e as PointerEvent));
    this.on(el, 'contextmenu', (e) => e.preventDefault());
    this.on(window, 'keydown', (e) => this.keyDown(e as KeyboardEvent));
    this.on(window, 'keyup', (e) => this.keyUp(e as KeyboardEvent));
    this.on(window, 'blur', () => this.releaseAll(performance.now()));
    this.on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.releaseAll(performance.now());
        this.pauseRequested = true;
      }
    });
  }

  /**
   * This frame's input: the held state plus every press and release since the previous call,
   * oldest first. The returned object is reused: read it before the next call.
   */
  poll(): InputFrame {
    const f = this.frame;
    const used = f.events;
    used.length = 0;
    f.events = this.pending;
    this.pending = used;
    f.pause = this.pauseRequested;
    this.pauseRequested = false;
    return f;
  }

  /** Is a hand held right now? */
  isDown(hand: Hand): boolean {
    return this.frame[hand].down;
  }

  /** Synthetic input, for bots and the browser harness. */
  press(hand: Hand, time = performance.now()): void {
    if (this.frame[hand].down) return;
    this.set(hand, true, time);
  }

  release(hand: Hand, time = performance.now()): void {
    if (!this.frame[hand].down) return;
    this.set(hand, false, time);
  }

  dispose(): void {
    this.releaseAll(performance.now());
    for (const [t, type, fn, o] of this.listeners) t.removeEventListener(type, fn, o);
    this.listeners.length = 0;
  }

  private pointerDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.opts.ignore?.(e.target)) return;
    e.preventDefault();
    const rect = this.el.getBoundingClientRect();
    const hand: Hand = e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
    if (this.frame[hand].down) return; // that hand is already held by another finger or a key
    this.pointers.set(e.pointerId, hand);
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers (tests) cannot be captured; the release still arrives here.
    }
    this.set(hand, true, e.timeStamp);
  }

  private pointerUp(e: PointerEvent): void {
    const hand = this.pointers.get(e.pointerId);
    if (!hand) return;
    this.pointers.delete(e.pointerId);
    this.set(hand, false, e.timeStamp);
  }

  private keyDown(e: KeyboardEvent): void {
    if (PAUSE_KEYS.has(e.code)) {
      this.pauseRequested = true;
      return;
    }
    const hand: Hand | null = LEFT_KEYS.has(e.code) ? 'left' : RIGHT_KEYS.has(e.code) ? 'right' : null;
    if (!hand) return;
    e.preventDefault();
    if (e.repeat || this.keys.has(e.code) || this.frame[hand].down) return;
    this.keys.set(e.code, hand);
    this.set(hand, true, e.timeStamp);
  }

  private keyUp(e: KeyboardEvent): void {
    const hand = this.keys.get(e.code);
    if (!hand) return;
    this.keys.delete(e.code);
    this.set(hand, false, e.timeStamp);
  }

  private releaseAll(time: number): void {
    this.pointers.clear();
    this.keys.clear();
    if (this.frame.left.down) this.set('left', false, time);
    if (this.frame.right.down) this.set('right', false, time);
  }

  private set(hand: Hand, down: boolean, time: number): void {
    const s = this.frame[hand];
    s.down = down;
    s.since = time;
    this.pending.push({ hand, kind: down ? 'press' : 'release', time });
  }

  private on(t: EventTarget, type: string, fn: EventListener, o?: AddEventListenerOptions): void {
    t.addEventListener(type, fn, o);
    this.listeners.push([t, type, fn, o]);
  }
}
