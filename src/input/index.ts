/**
 * Touch zones, mouse, keyboard and gamepad → one `InputFrame` (DESIGN §2, VISION §5).
 *
 * **Two hands.** A touch that *starts* in the left half of the element belongs
 * to the left hand until it ends, wherever the finger slides; the same for the right. One touch per
 * hand: a second finger on a hand that is already held is ignored. The mouse is one more finger.
 * ← / A is the left hand, → / D the right.
 *
 * **The stick** (`setScheme('stick')`, DESIGN §2.4; what the game starts with, and what the story is played with). A touch that starts in the left half is the
 * stick: its base appears where the thumb lands and stays there, the deflection is the thumb's offset
 * from it over `STICK_RADIUS` (beyond that only the direction counts), with a small dead zone. A touch in the
 * right half is one of the two round buttons, HAND or SLAP: whichever centre is nearer, so a thumb
 * that misses the drawing still hits the button (`setButtons` says where the HUD drew them). Two
 * fingers hold both. WASD or the arrows are the stick, Space (or Enter, or J) HAND, Shift (or K, or
 * E) SLAP.
 *
 * **A gamepad** works both schemes at once with whatever else is plugged in: left stick or d-pad;
 * A or a trigger for HAND, X, B or a shoulder for SLAP; Start pauses. With two hands, the triggers
 * are the hands and A slaps.
 *
 * **Looking round** (`look`) is for those with a finger to spare: the pad's right stick, the mouse with its
 * right button held, or C for what is behind. Let go of any of them and the view comes back by itself.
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

/** The round buttons' centres before the HUD says better: CSS px from the right and bottom edges. */
export const DEFAULT_BUTTONS = Object.freeze({ hand: { right: 92, bottom: 92 }, slap: { right: 206, bottom: 70 } });

/** What the player last used, for the glyphs the HUD shows. */
export type InputDeviceKind = 'touch' | 'keys' | 'pad';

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
const SLAP_KEYS = new Set(['ShiftLeft', 'ShiftRight', 'KeyK', 'KeyE']);
/** The two-hands scheme has no buttons to spare on the keyboard's left: Space slaps too. */
const SLAP_KEYS_HANDS = new Set(['Space', 'ShiftLeft', 'ShiftRight', 'KeyK', 'KeyE']);

/** The standard gamepad's buttons. */
const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;
const PAD_DEAD = 0.18;
/** The right stick, pressed: what is behind. */
const PAD_BEHIND = 11;
const LOOK_DEAD = 0.14;
/** How far the mouse goes to look as far round as one can (CSS px). */
const LOOK_DRAG = 240;
const BEHIND_KEY = 'KeyC';

/** Where the player would like to look instead of ahead. */
export interface LookView {
  /** −1 to 1: to the right, and up. */
  x: number;
  y: number;
  /** Straight behind, whatever the other two say. */
  behind: boolean;
}

export class InputController {
  private readonly frame: InputFrame = newInputFrame();
  private pending: InputEvent[] = [];
  private pendingActions: ActionEvent[] = [];
  private pendingSlaps: ActionEvent[] = [];
  private pauseRequested = false;
  private scheme: ControlScheme = 'hands';
  /** Pointer id → the hand it holds. */
  private readonly pointers = new Map<number, Hand>();
  /** Keys currently holding a hand. */
  private readonly keys = new Map<string, Hand>();
  /** The stick scheme: the pointers on the stick and on the two buttons (−1: none), and the keys held. */
  private stickPointer = -1;
  private actionPointer = -1;
  private slapPointer = -1;
  private readonly stickKeys = new Set<string>();
  private readonly actionKeys = new Set<string>();
  private readonly slapKeys = new Set<string>();
  /** Where the HUD drew the buttons (CSS px from the element's top left); null: the default corner. */
  private buttons: { handX: number; handY: number; slapX: number; slapY: number } | null = null;
  /** The gamepad in use (its index, −1: none), what it holds now, and its stick. */
  private padIndex = -1;
  private readonly padHeld = { action: false, slap: false, left: false, right: false, start: false };
  private padX = 0;
  private padY = 0;
  /** That is its d-pad's. */
  private padKeys = false;
  private device: InputDeviceKind = 'touch';
  /** Where the player looks round to, as of the last `poll` (read it, do not change it). */
  readonly look: LookView = { x: 0, y: 0, behind: false };
  /** The mouse that is dragging the view (−1: none), and where it took hold; the pad's right stick; C. */
  private lookPointer = -1;
  private lookFromX = 0;
  private lookFromY = 0;
  private dragX = 0;
  private dragY = 0;
  private padLookX = 0;
  private padLookY = 0;
  private padBehind = false;
  private behindKey = false;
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
    this.on(window, 'gamepadconnected', (e) => (this.padIndex = (e as GamepadEvent).gamepad.index));
    this.on(window, 'gamepaddisconnected', (e) => {
      if ((e as GamepadEvent).gamepad.index !== this.padIndex) return;
      this.padIndex = -1;
      this.releaseAll(performance.now());
    });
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
    if (this.padIndex >= 0) this.readPad();
    const used = f.events;
    used.length = 0;
    f.events = this.pending;
    this.pending = used;
    const usedActions = f.actions;
    usedActions.length = 0;
    f.actions = this.pendingActions;
    this.pendingActions = usedActions;
    const usedSlaps = f.slaps;
    usedSlaps.length = 0;
    f.slaps = this.pendingSlaps;
    this.pendingSlaps = usedSlaps;
    f.pause = this.pauseRequested;
    this.pauseRequested = false;
    this.readStick(f);
    this.readLook();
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

  /** What the player last touched the game with. */
  get lastDevice(): InputDeviceKind {
    return this.device;
  }

  /** Where the HUD drew the two round buttons: their centres, CSS px from the element's top left. */
  setButtons(handX: number, handY: number, slapX: number, slapY: number): void {
    const b = (this.buttons ??= { handX: 0, handY: 0, slapX: 0, slapY: 0 });
    b.handX = handX;
    b.handY = handY;
    b.slapX = slapX;
    b.slapY = slapY;
  }

  /** A knock in the player's hands, where the device has a motor: `strength` 0..1 for `ms`. */
  rumble(strength: number, ms: number): void {
    if (this.device === 'pad' && this.padIndex >= 0) {
      const pad = navigator.getGamepads?.()[this.padIndex];
      const motor = pad?.vibrationActuator;
      motor?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: Math.min(1, strength * 1.4) }).catch(() => undefined);
    } else if (this.device === 'touch' && strength > 0.3) navigator.vibrate?.(Math.round(ms * strength * 0.5));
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

  /** Synthetic input, for the browser harness and the story: the SLAP button. */
  pressSlap(time = performance.now()): void {
    if (!this.frame.slap.down) this.setSlap(true, time);
  }

  releaseSlap(time = performance.now()): void {
    if (this.frame.slap.down) this.setSlap(false, time);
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
    if (e.pointerType === 'mouse' && e.button === 2 && !this.opts.ignore?.(e.target)) {
      e.preventDefault();
      this.lookPointer = e.pointerId;
      this.lookFromX = e.clientX;
      this.lookFromY = e.clientY;
      this.dragX = this.dragY = 0;
      this.capture(e.pointerId);
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.opts.ignore?.(e.target)) return;
    e.preventDefault();
    this.device = e.pointerType === 'mouse' ? 'keys' : 'touch';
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
      } else if (this.nearerSlap(e.clientX - rect.left, e.clientY - rect.top, rect) && !this.frame.slap.down) {
        this.slapPointer = e.pointerId;
        this.setSlap(true, e.timeStamp);
      } else {
        // A second finger that lands nearer a button already held takes the other one.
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

  /** Whether a touch in the right half is meant for SLAP: nearer its centre than HAND's, or HAND is taken. */
  private nearerSlap(x: number, y: number, rect: DOMRect): boolean {
    if (this.frame.action.down) return true;
    const b = this.buttons;
    const hx = b ? b.handX : rect.width - DEFAULT_BUTTONS.hand.right;
    const hy = b ? b.handY : rect.height - DEFAULT_BUTTONS.hand.bottom;
    const sx = b ? b.slapX : rect.width - DEFAULT_BUTTONS.slap.right;
    const sy = b ? b.slapY : rect.height - DEFAULT_BUTTONS.slap.bottom;
    return (x - sx) ** 2 + (y - sy) ** 2 < (x - hx) ** 2 + (y - hy) ** 2;
  }

  private capture(id: number): void {
    try {
      this.el.setPointerCapture(id);
    } catch {
      // Synthetic pointers (tests) cannot be captured; the release still arrives here.
    }
  }

  /** The stick's thumb moves: the deflection follows it. The base stays, and past the stick's edge only the direction counts. */
  private pointerMove(e: PointerEvent): void {
    if (e.pointerId === this.lookPointer) {
      this.dragX = (e.clientX - this.lookFromX) / LOOK_DRAG;
      this.dragY = (this.lookFromY - e.clientY) / LOOK_DRAG;
      return;
    }
    if (e.pointerId !== this.stickPointer) return;
    const rect = this.el.getBoundingClientRect();
    const v = this.stickView;
    const dx = e.clientX - rect.left - v.baseX;
    const dy = e.clientY - rect.top - v.baseY;
    const k = Math.min(1, STICK_RADIUS / Math.max(Math.hypot(dx, dy), 1e-6));
    v.dx = dx * k;
    v.dy = dy * k;
  }

  private pointerUp(e: PointerEvent): void {
    if (e.pointerId === this.lookPointer) {
      this.lookPointer = -1;
      this.dragX = this.dragY = 0;
      return;
    }
    if (e.pointerId === this.stickPointer) {
      this.stickPointer = -1;
      this.stickView.active = false;
      this.stickView.dx = this.stickView.dy = 0;
      return;
    }
    if (e.pointerId === this.actionPointer) {
      this.actionPointer = -1;
      if (this.actionKeys.size === 0 && !this.padHeld.action && this.frame.action.down) this.setAction(false, e.timeStamp);
      return;
    }
    if (e.pointerId === this.slapPointer) {
      this.slapPointer = -1;
      if (this.slapKeys.size === 0 && !this.padHeld.slap && this.frame.slap.down) this.setSlap(false, e.timeStamp);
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
    let keys = false;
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
        keys = true;
        if (x === 0 && y === 0) {
          x = this.padX;
          y = this.padY;
          keys = this.padKeys;
        }
      }
    }
    const r = Math.hypot(x, y);
    if (r <= STICK_DEAD) {
      f.stick.x = f.stick.y = 0;
      f.stick.keys = false;
      return;
    }
    // Past the dead zone the stick's travel runs from 0 to 1.
    const k = Math.min(1, (r - STICK_DEAD) / (1 - STICK_DEAD)) / r;
    f.stick.x = x * k;
    f.stick.y = y * k;
    f.stick.keys = keys;
  }

  /** Looking round: the mouse if it is dragging, else the pad's right stick. */
  private readLook(): void {
    const l = this.look;
    const x = this.lookPointer !== -1 ? this.dragX : this.padLookX;
    const y = this.lookPointer !== -1 ? this.dragY : this.padLookY;
    l.x = Math.max(-1, Math.min(1, x));
    l.y = Math.max(-1, Math.min(1, y));
    l.behind = this.behindKey || this.padBehind;
  }

  private keyDown(e: KeyboardEvent): void {
    if (PAUSE_KEYS.has(e.code)) {
      this.pauseRequested = true;
      return;
    }
    if (e.code === BEHIND_KEY) {
      this.behindKey = true;
      this.device = 'keys';
      return;
    }
    if ((this.scheme === 'stick' ? SLAP_KEYS : SLAP_KEYS_HANDS).has(e.code)) {
      e.preventDefault();
      this.device = 'keys';
      if (e.repeat || this.slapKeys.has(e.code)) return;
      this.slapKeys.add(e.code);
      if (!this.frame.slap.down) this.setSlap(true, e.timeStamp);
      return;
    }
    if (this.scheme === 'stick') {
      if (e.code in STICK_KEYS) {
        e.preventDefault();
        this.device = 'keys';
        this.stickKeys.add(e.code);
      } else if (ACTION_KEYS.has(e.code)) {
        e.preventDefault();
        this.device = 'keys';
        if (e.repeat || this.actionKeys.has(e.code)) return;
        this.actionKeys.add(e.code);
        if (!this.frame.action.down) this.setAction(true, e.timeStamp);
      }
      return;
    }
    const hand: Hand | null = LEFT_KEYS.has(e.code) ? 'left' : RIGHT_KEYS.has(e.code) ? 'right' : null;
    if (!hand) return;
    e.preventDefault();
    this.device = 'keys';
    if (e.repeat || this.keys.has(e.code) || this.frame[hand].down) return;
    this.keys.set(e.code, hand);
    this.set(hand, true, e.timeStamp);
  }

  private keyUp(e: KeyboardEvent): void {
    if (e.code === BEHIND_KEY) this.behindKey = false;
    if (this.stickKeys.delete(e.code)) return;
    if (this.actionKeys.delete(e.code)) {
      if (this.actionKeys.size === 0 && this.actionPointer === -1 && !this.padHeld.action && this.frame.action.down) this.setAction(false, e.timeStamp);
      return;
    }
    if (this.slapKeys.delete(e.code)) {
      if (this.slapKeys.size === 0 && this.slapPointer === -1 && !this.padHeld.slap && this.frame.slap.down) this.setSlap(false, e.timeStamp);
      return;
    }
    const hand = this.keys.get(e.code);
    if (!hand) return;
    this.keys.delete(e.code);
    this.set(hand, false, e.timeStamp);
  }

  /**
   * The gamepad has no events of its own: its state is read once a frame, and what changed becomes
   * presses and releases stamped with the time the browser last heard from the pad.
   */
  private readPad(): void {
    const pad = navigator.getGamepads?.()[this.padIndex];
    if (!pad || !pad.connected) return;
    const b = pad.buttons;
    const on = (i: number): boolean => (b[i]?.pressed ?? false) || (b[i]?.value ?? 0) > 0.4;
    let x = pad.axes[0] ?? 0;
    let y = -(pad.axes[1] ?? 0);
    this.padKeys = Math.hypot(x, y) < PAD_DEAD;
    if (this.padKeys) {
      x = (on(PAD.right) ? 1 : 0) - (on(PAD.left) ? 1 : 0);
      y = (on(PAD.up) ? 1 : 0) - (on(PAD.down) ? 1 : 0);
    }
    this.padX = x;
    this.padY = y;
    const lookX = pad.axes[2] ?? 0;
    const lookY = -(pad.axes[3] ?? 0);
    const far = Math.hypot(lookX, lookY);
    // Nothing until past the dead zone, and from there on from nothing: the view must not jump.
    const past = far > LOOK_DEAD ? Math.min(1, (far - LOOK_DEAD) / (0.95 - LOOK_DEAD)) / far : 0;
    this.padLookX = lookX * past;
    this.padLookY = lookY * past;
    this.padBehind = on(PAD_BEHIND);
    const t = Math.min(performance.now(), pad.timestamp > 0 ? Math.max(pad.timestamp, performance.now() - 50) : performance.now());
    const held = this.padHeld;
    const start = on(PAD.start);
    if (start && !held.start) this.pauseRequested = true;
    held.start = start;
    const stick = this.scheme === 'stick';
    const action = stick && (on(PAD.a) || on(PAD.rt) || on(PAD.lt));
    const slap = stick ? on(PAD.x) || on(PAD.b) || on(PAD.rb) || on(PAD.lb) : on(PAD.a) || on(PAD.x);
    const left = !stick && (on(PAD.lt) || on(PAD.lb));
    const right = !stick && (on(PAD.rt) || on(PAD.rb));
    if (action || slap || left || right || start || x !== 0 || y !== 0) this.device = 'pad';
    if (action !== held.action) {
      held.action = action;
      if (action && !this.frame.action.down) this.setAction(true, t);
      else if (!action && this.actionPointer === -1 && this.actionKeys.size === 0 && this.frame.action.down) this.setAction(false, t);
    }
    if (slap !== held.slap) {
      held.slap = slap;
      if (slap && !this.frame.slap.down) this.setSlap(true, t);
      else if (!slap && this.slapPointer === -1 && this.slapKeys.size === 0 && this.frame.slap.down) this.setSlap(false, t);
    }
    if (left !== held.left) {
      held.left = left;
      if (left !== this.frame.left.down) this.set('left', left, t);
    }
    if (right !== held.right) {
      held.right = right;
      if (right !== this.frame.right.down) this.set('right', right, t);
    }
  }

  private releaseAll(time: number): void {
    this.pointers.clear();
    this.keys.clear();
    if (this.frame.left.down) this.set('left', false, time);
    if (this.frame.right.down) this.set('right', false, time);
    this.stickPointer = -1;
    this.actionPointer = -1;
    this.slapPointer = -1;
    this.stickKeys.clear();
    this.actionKeys.clear();
    this.slapKeys.clear();
    this.padX = this.padY = 0;
    this.lookPointer = -1;
    this.dragX = this.dragY = this.padLookX = this.padLookY = 0;
    this.behindKey = this.padBehind = false;
    this.stickView.active = false;
    this.stickView.dx = this.stickView.dy = 0;
    if (this.frame.action.down) this.setAction(false, time);
    if (this.frame.slap.down) this.setSlap(false, time);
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

  private setSlap(down: boolean, time: number): void {
    const s = this.frame.slap;
    s.down = down;
    s.since = time;
    this.pendingSlaps.push({ kind: down ? 'press' : 'release', time });
  }

  private on(t: EventTarget, type: string, fn: EventListener, o?: AddEventListenerOptions): void {
    t.addEventListener(type, fn, o);
    this.listeners.push([t, type, fn, o]);
  }
}
