/**
 * Touch zones, mouse and keyboard → one `InputFrame` (DESIGN §2).
 *
 * **Two hands** (the default scheme). A touch that *starts* in the left half of the element belongs
 * to the left hand until it ends, wherever the finger slides; the same for the right. One touch per
 * hand: a second finger on a hand that is already held is ignored. The mouse is one more finger.
 * ← / A is the left hand, → / D the right.
 *
 * **The stick** (`setScheme('stick')`, DESIGN §2.4). A touch that starts in the left half is the
 * stick: its base appears where the thumb lands, the deflection is the thumb's offset from it over
 * `STICK_RADIUS` (beyond that the base follows the thumb), with a small dead zone. A touch in the
 * right half is the action button. WASD or the arrows are the stick, Space (or Enter, or J) the
 * button.
 *
 * P or Esc asks for a pause. Every press and release carries the time the finger touched or left
 * the glass (the event's `timeStamp`, on the `performance.now()` clock), so the simulation can apply
 * it in the sub-step it happened in rather than on the frame it was handled (DESIGN §2.2).
 */
import type { ActionEvent, ControlScheme, Hand, InputEvent, InputFrame } from '../contracts/game';
import { newInputFrame } from '../contracts/game';

/** How far the thumb moves the stick to its edge (CSS px), and the dead zone (a share of that). */
export const STICK_RADIUS = 52;
const STICK_DEAD = 0.12;

/** The stick as the HUD draws it. */
export interface StickView {
  /** A finger (or the mouse) is on the stick. */
  active: boolean;
  /** Where its base is (CSS px from the element's top left): where the thumb landed. */
  baseX: number;
  baseY: number;
  /** The thumb's offset from the base (CSS px, y down), at most `STICK_RADIUS`. */
  dx: number;
  dy: number;
}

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
/** The stick scheme's keys: the stick's four ways, and the action button. */
const STICK_KEYS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, 1],
  KeyW: [0, 1],
  ArrowDown: [0, -1],
  KeyS: [0, -1],
};
const ACTION_KEYS = new Set(['Space', 'Enter', 'KeyJ']);

export class InputController {
  private readonly frame: InputFrame = newInputFrame();
  private pending: InputEvent[] = [];
  private pendingActions: ActionEvent[] = [];
  private pauseRequested = false;
  private scheme: ControlScheme = 'hands';
  /** Pointer id → the hand it holds. */
  private readonly pointers = new Map<number, Hand>();
  /** Keys currently holding a hand. */
  private readonly keys = new Map<string, Hand>();
  /** The stick scheme: the pointer on the stick and the one on the action button (−1: none), and the keys held. */
  private stickPointer = -1;
  private actionPointer = -1;
  private readonly stickKeys = new Set<string>();
  private readonly actionKeys = new Set<string>();
  /** The stick as the HUD draws it (read it, do not change it). */
  readonly stickView: StickView = { active: false, baseX: 0, baseY: 0, dx: 0, dy: 0 };
  private readonly listeners: Array<[EventTarget, string, EventListener, AddEventListenerOptions?]> = [];

  constructor(
    private readonly el: HTMLElement,
    private readonly opts: InputOptions = {},
  ) {
    el.style.touchAction = 'none';
    this.on(el, 'pointerdown', (e) => this.pointerDown(e as PointerEvent), { passive: false });
    this.on(el, 'pointermove', (e) => this.pointerMove(e as PointerEvent));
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
    const usedActions = f.actions;
    usedActions.length = 0;
    f.actions = this.pendingActions;
    this.pendingActions = usedActions;
    f.pause = this.pauseRequested;
    this.pauseRequested = false;
    this.readStick(f);
    return f;
  }

  /** Is a hand held right now? */
  isDown(hand: Hand): boolean {
    return this.frame[hand].down;
  }

  /** Which controls the fingers and keys work: two hands, or the stick and the action button. */
  get controls(): ControlScheme {
    return this.scheme;
  }

  /** Switch the controls; whatever was held is let go first. */
  setScheme(scheme: ControlScheme): void {
    if (scheme === this.scheme) return;
    this.releaseAll(performance.now());
    this.scheme = scheme;
  }

  /** Synthetic input, for the browser harness: the action button. */
  pressAction(time = performance.now()): void {
    if (!this.frame.action.down) this.setAction(true, time);
  }

  releaseAction(time = performance.now()): void {
    if (this.frame.action.down) this.setAction(false, time);
  }

  /** Synthetic input, for the browser harness: hold the stick at (x right, y up), length 0..1; (0, 0) lets go. */
  holdStick(x: number, y: number): void {
    const v = this.stickView;
    v.active = x !== 0 || y !== 0;
    // Where a left thumb would have put it, so screenshots show the stick as a player sees it.
    v.baseX = this.el.clientWidth * 0.18;
    v.baseY = this.el.clientHeight * 0.68;
    v.dx = x * STICK_RADIUS;
    v.dy = -y * STICK_RADIUS;
    this.stickPointer = v.active ? -2 : -1;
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
    const leftHalf = e.clientX < rect.left + rect.width / 2;
    if (this.scheme === 'stick') {
      if (leftHalf) {
        if (this.stickPointer !== -1) return;
        this.stickPointer = e.pointerId;
        const v = this.stickView;
        v.active = true;
        v.baseX = e.clientX - rect.left;
        v.baseY = e.clientY - rect.top;
        v.dx = 0;
        v.dy = 0;
      } else {
        if (this.frame.action.down) return;
        this.actionPointer = e.pointerId;
        this.setAction(true, e.timeStamp);
      }
      this.capture(e.pointerId);
      return;
    }
    const hand: Hand = leftHalf ? 'left' : 'right';
    if (this.frame[hand].down) return; // that hand is already held by another finger or a key
    this.pointers.set(e.pointerId, hand);
    this.capture(e.pointerId);
    this.set(hand, true, e.timeStamp);
  }

  private capture(id: number): void {
    try {
      this.el.setPointerCapture(id);
    } catch {
      // Synthetic pointers (tests) cannot be captured; the release still arrives here.
    }
  }

  /** The stick's thumb moves: the deflection follows it, and past the edge the base is dragged along. */
  private pointerMove(e: PointerEvent): void {
    if (e.pointerId !== this.stickPointer) return;
    const rect = this.el.getBoundingClientRect();
    const v = this.stickView;
    let dx = e.clientX - rect.left - v.baseX;
    let dy = e.clientY - rect.top - v.baseY;
    const d = Math.hypot(dx, dy);
    if (d > STICK_RADIUS) {
      const k = (d - STICK_RADIUS) / d;
      v.baseX += dx * k;
      v.baseY += dy * k;
      dx -= dx * k;
      dy -= dy * k;
    }
    v.dx = dx;
    v.dy = dy;
  }

  private pointerUp(e: PointerEvent): void {
    if (e.pointerId === this.stickPointer) {
      this.stickPointer = -1;
      this.stickView.active = false;
      this.stickView.dx = this.stickView.dy = 0;
      return;
    }
    if (e.pointerId === this.actionPointer) {
      this.actionPointer = -1;
      if (this.actionKeys.size === 0) this.setAction(false, e.timeStamp);
      return;
    }
    const hand = this.pointers.get(e.pointerId);
    if (!hand) return;
    this.pointers.delete(e.pointerId);
    this.set(hand, false, e.timeStamp);
  }

  /** The stick into the frame: the thumb's if one is on it, else the keys'; the dead zone taken out. */
  private readStick(f: InputFrame): void {
    let x = 0;
    let y = 0;
    if (this.scheme === 'stick') {
      if (this.stickView.active) {
        x = this.stickView.dx / STICK_RADIUS;
        y = -this.stickView.dy / STICK_RADIUS;
      } else {
        for (const code of this.stickKeys) {
          x += STICK_KEYS[code][0];
          y += STICK_KEYS[code][1];
        }
        x = Math.sign(x);
        y = Math.sign(y);
      }
    }
    const r = Math.hypot(x, y);
    if (r <= STICK_DEAD) {
      f.stick.x = f.stick.y = 0;
      return;
    }
    // Past the dead zone the stick's travel runs from 0 to 1.
    const k = Math.min(1, (r - STICK_DEAD) / (1 - STICK_DEAD)) / r;
    f.stick.x = x * k;
    f.stick.y = y * k;
  }

  private keyDown(e: KeyboardEvent): void {
    if (PAUSE_KEYS.has(e.code)) {
      this.pauseRequested = true;
      return;
    }
    if (this.scheme === 'stick') {
      if (e.code in STICK_KEYS) {
        e.preventDefault();
        this.stickKeys.add(e.code);
      } else if (ACTION_KEYS.has(e.code)) {
        e.preventDefault();
        if (e.repeat || this.actionKeys.has(e.code)) return;
        this.actionKeys.add(e.code);
        if (!this.frame.action.down) this.setAction(true, e.timeStamp);
      }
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
    if (this.stickKeys.delete(e.code)) return;
    if (this.actionKeys.delete(e.code)) {
      if (this.actionKeys.size === 0 && this.actionPointer === -1) this.setAction(false, e.timeStamp);
      return;
    }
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
    this.stickPointer = -1;
    this.actionPointer = -1;
    this.stickKeys.clear();
    this.actionKeys.clear();
    this.stickView.active = false;
    this.stickView.dx = this.stickView.dy = 0;
    if (this.frame.action.down) this.setAction(false, time);
  }

  private set(hand: Hand, down: boolean, time: number): void {
    const s = this.frame[hand];
    s.down = down;
    s.since = time;
    this.pending.push({ hand, kind: down ? 'press' : 'release', time });
  }

  private setAction(down: boolean, time: number): void {
    const s = this.frame.action;
    s.down = down;
    s.since = time;
    this.pendingActions.push({ kind: down ? 'press' : 'release', time });
  }

  private on(t: EventTarget, type: string, fn: EventListener, o?: AddEventListenerOptions): void {
    t.addEventListener(type, fn, o);
    this.listeners.push([t, type, fn, o]);
  }
}
