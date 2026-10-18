/**
 * The HUD (DESIGN §12.2, §12.3): pause top-left, mode info top-centre, speed and flow top-right,
 * the two hand indicators where the thumbs rest, the off-screen objective arrow, and the
 * screen-edge flash for a perfect release.
 *
 * `update()` runs every frame. It never creates elements and never reads layout; it writes only
 * transforms, opacity (through classes that change on state changes) and text, and each only when
 * its value changed. Flashes use the Web Animations API, so retriggering one forces no reflow.
 * Everything but the pause button lets presses through to the hands.
 */
import type { ControlScheme, GameEvent, Hand, PlayerSnapshot, RopeSnapshot, TargetSnapshot } from '../contracts/game';
import { arrowZones, newArrowPlacement, placeArrow, type ArrowZones } from './arrow';
import { blocking, h, text } from './dom';
import { centiseconds, formatCount, formatDistance, formatTime, kmh } from './format';
import { icon, type IconName } from './icons';
import type { Insets } from './safeArea';
import { newHudInfo, type HudInfo } from './types';

type Flags = { [k: string]: boolean };

class HandView {
  readonly el: HTMLElement;
  private readonly state: Flags = {};
  private readonly flash: HTMLElement;
  private readonly burst: HTMLElement;
  private readonly body: HTMLElement;
  private readonly halfR: HTMLElement;
  private readonly halfL: HTMLElement;
  /** Last cooldown sweep drawn, in 1/240ths of a turn; −1 when none. */
  private sweep = -1;
  /** The cooldown's full length (a longer one seen since it last ran out wins). */
  private cooldownMax = 0;
  private flashAnim: Animation | null = null;
  private bodyAnim: Animation | null = null;

  constructor(readonly hand: Hand) {
    this.flash = h('div', { class: 'ps-hand__flash' });
    this.halfR = h('div', { class: 'ps-hand__half' });
    this.halfL = h('div', { class: 'ps-hand__half' });
    const shape = h('div', { class: 'ps-hand__shape' }, h('div', { class: 'ps-hand__fill' }), this.flash);
    this.burst = h('div', { class: 'ps-hand__burst' });
    this.body = h('div', { class: 'ps-hand__body' }, shape, h('div', { class: 'ps-hand__glyph' }, hand === 'left' ? 'L' : 'R'));
    // The slingshot cooldown: a ring round the indicator that fills clockwise from the top as it
    // recharges, drawn as two rotating halves so a frame only changes transforms.
    const cooldown = h(
      'div',
      { class: 'ps-hand__cd' },
      h('div', { class: 'ps-hand__clip ps-hand__clip--r' }, this.halfR),
      h('div', { class: 'ps-hand__clip ps-hand__clip--l' }, this.halfL),
    );
    this.el = h(
      'div',
      { class: `ps-hand ps-hand--${hand}`, 'data-hand': hand, 'aria-hidden': 'true' },
      h('div', { class: 'ps-hand__glow' }),
      h('div', { class: 'ps-hand__hint' }),
      cooldown,
      this.body,
      this.burst,
    );
  }

  update(rope: RopeSnapshot, target: TargetSnapshot, cooldown: number, full: number): void {
    this.set('is-anchor', target.valid);
    this.set('is-line', rope.active && rope.phase === 'attached');
    this.set('is-flying', rope.active && rope.phase === 'flying');
    const cooling = cooldown > 0.001;
    this.set('is-cooldown', cooling);
    if (!cooling) {
      this.cooldownMax = 0;
      return;
    }
    this.cooldownMax = Math.max(this.cooldownMax, cooldown, full);
    // The filled part is what has recharged.
    const steps = Math.round((1 - cooldown / this.cooldownMax) * 240);
    if (steps === this.sweep) return;
    this.sweep = steps;
    const deg = steps * 1.5;
    this.halfR.style.transform = `rotate(${Math.min(deg, 180)}deg)`;
    this.halfL.style.transform = `rotate(${Math.max(0, deg - 180)}deg)`;
  }

  /** Every press is answered: a white flash and a little bump. */
  press(): void {
    this.flashAnim?.cancel();
    this.flashAnim = animate(this.flash, [{ opacity: 0.85 }, { opacity: 0 }], { duration: 260, easing: 'ease-out' });
    this.bodyAnim?.cancel();
    this.bodyAnim = animate(this.body, [{ transform: 'scale(1.14)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  /** A press with no anchor: a shake. */
  fizzle(): void {
    this.bodyAnim?.cancel();
    this.bodyAnim = animate(
      this.body,
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }],
      { duration: 280, easing: 'ease-out' },
    );
  }

  /** A perfect release: a gold ring bursts out of the indicator. */
  perfect(reduced: boolean): void {
    const base = this.hand === 'right' ? 'rotate(45deg) ' : '';
    animate(this.burst, [{ opacity: 1, transform: `${base}scale(1)` }, { opacity: 0, transform: `${base}scale(${reduced ? 1.2 : 1.9})` }], {
      duration: 520,
      easing: 'cubic-bezier(.2,.8,.2,1)',
    });
  }

  invalidate(): void {
    this.sweep = -1;
  }

  private set(name: string, on: boolean): void {
    if (this.state[name] === on) return;
    this.state[name] = on;
    this.el.classList.toggle(name, on);
  }
}

/** The stick as the input layer reports it (`InputController.stickView`): CSS px from the screen's top left. */
export interface HudStick {
  active: boolean;
  baseX: number;
  baseY: number;
  dx: number;
  dy: number;
}

/**
 * The stick scheme's controls on screen (DESIGN §2.4): the stick, resting bottom left and under the
 * thumb while it is held, its knob where the thumb is; and the action button bottom right, lit while
 * an anchor is in reach, filled while a line is on, pressed while held.
 */
class StickControls {
  readonly stick: HTMLElement;
  readonly action: HTMLElement;
  private readonly knob: HTMLElement;
  private last = { active: false, bx: NaN, by: NaN, dx: NaN, dy: NaN, held: false, anchor: false, line: false };

  constructor() {
    this.knob = h('div', { class: 'ps-stick__knob' });
    this.stick = h('div', { class: 'ps-stick', 'aria-hidden': 'true' }, h('div', { class: 'ps-stick__base' }), this.knob);
    this.action = h(
      'div',
      { class: 'ps-action', 'aria-hidden': 'true' },
      h('div', { class: 'ps-action__glow' }),
      h('div', { class: 'ps-action__shape' }, h('div', { class: 'ps-action__fill' })),
      h('div', { class: 'ps-action__glyph' }, icon('swing')),
    );
  }

  setStick(v: HudStick, held: boolean): void {
    const L = this.last;
    if (v.active !== L.active) {
      L.active = v.active;
      this.stick.classList.toggle('is-active', v.active);
      if (!v.active) {
        L.bx = L.by = NaN;
        this.stick.style.transform = '';
      }
    }
    if (v.active && (v.baseX !== L.bx || v.baseY !== L.by)) {
      L.bx = v.baseX;
      L.by = v.baseY;
      this.stick.style.transform = `translate(${v.baseX.toFixed(1)}px, ${v.baseY.toFixed(1)}px)`;
    }
    const dx = Math.round(v.dx);
    const dy = Math.round(v.dy);
    if (dx !== L.dx || dy !== L.dy) {
      L.dx = dx;
      L.dy = dy;
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    }
    if (held !== L.held) {
      L.held = held;
      this.action.classList.toggle('is-held', held);
    }
  }

  update(s: PlayerSnapshot): void {
    const L = this.last;
    const anchor = s.targetLeft.valid || s.targetRight.valid;
    const line = (s.left.active && s.left.phase === 'attached') || (s.right.active && s.right.phase === 'attached');
    if (anchor !== L.anchor) {
      L.anchor = anchor;
      this.action.classList.toggle('is-anchor', anchor);
    }
    if (line !== L.line) {
      L.line = line;
      this.action.classList.toggle('is-line', line);
    }
  }

  invalidate(): void {
    const L = this.last;
    L.dx = L.dy = NaN;
    L.anchor = !L.anchor;
    L.line = !L.line;
  }
}

function animate(el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation | null {
  return typeof el.animate === 'function' ? el.animate(frames, opts) : null;
}

/** The progress chip's picture, from what it counts (ModeStatus.progress.label). */
function progressIcon(label: string): IconName {
  const l = label.toLowerCase();
  if (l.includes('gate') || l.includes('lap')) return 'lap';
  if (l.includes('perfect') || l.includes('streak')) return 'sparkle';
  if (l.includes('flow')) return 'flow';
  if (l.includes('ring')) return 'ring';
  return 'flag';
}

export class Hud {
  readonly el: HTMLElement;
  readonly pauseButton: HTMLButtonElement;
  private visible = false;
  private reduced = false;

  private readonly speed = text('0');
  private readonly sparks = text('0');
  private readonly sparksTotal = text('');
  private readonly style = text('0');
  private readonly time = text('00:00.00');
  private readonly rings = text('0');
  private readonly ringsTotal = text('');
  private readonly progress = text('0');
  private readonly progressTotal = text('');
  private readonly progressLabel = text('');
  private readonly progressIcon: HTMLElement;
  private readonly flowEl: HTMLElement;
  private readonly flowFill: HTMLElement;
  private readonly flowLevel = text('0');
  private readonly flowLevelEl: HTMLElement;
  private readonly chips: Record<'sparks' | 'style' | 'time' | 'rings' | 'progress', HTMLElement>;
  /** "Missed" under the ring count: a ring flown past (ringMissed). */
  private readonly missed: HTMLElement;
  private readonly hands: Record<Hand, HandView>;
  private readonly stick = new StickControls();
  private controls: ControlScheme = 'hands';
  private readonly arrow: HTMLElement;
  private readonly arrowDir: HTMLElement;
  private readonly arrowHead: HTMLElement;
  private readonly arrowLabelEl: HTMLElement;
  private readonly arrowLabel = text('');
  private readonly edge: HTMLElement;
  private readonly info = newHudInfo();

  // Last values written, so unchanged ones cost nothing.
  private last = {
    speed: -1,
    flow: -1,
    level: -1,
    sparks: -1,
    sparksTotal: -1,
    style: -1,
    cs: -1,
    rings: -1,
    ringsTotal: -1,
    progress: -1,
    progressTotal: -1,
    progressLabel: '\u0000',
    mode: '',
    ringsOn: '',
    progressOn: '',
    styleOn: '',
  };
  private arrowState = { shown: false, x: NaN, y: NaN, a: NaN, dist: -1 };
  private readonly placement = newArrowPlacement();

  // Viewport and safe area, refreshed by layout() on resize (never read per frame).
  private zones: ArrowZones = arrowZones(844, 390, { left: 0, top: 0, right: 0, bottom: 0 });

  constructor() {
    this.pauseButton = blocking(
      h('button', { type: 'button', class: 'ps-iconbtn ps-hud__pause ps-press', 'data-action': 'pause', 'aria-label': 'Pause' }, icon('pause')),
    );
    this.progressIcon = h('span', { class: 'ps-chip__icon' }, icon('flag'));
    this.missed = h('div', { class: 'ps-chip__missed', 'aria-hidden': 'true' }, 'Missed');
    this.chips = {
      sparks: h('div', { class: 'ps-chip ps-chip--sparks' }, icon('spark'), h('span', null, h('b', null, this.sparks), h('small', null, this.sparksTotal))),
      style: h('div', { class: 'ps-chip ps-chip--style' }, h('b', null, this.style), h('small', null, 'style')),
      time: h('div', { class: 'ps-chip ps-chip--time' }, icon('stopwatch'), h('b', null, this.time)),
      rings: h('div', { class: 'ps-chip ps-chip--rings' }, icon('ring'), h('span', null, h('b', null, this.rings), h('small', null, this.ringsTotal))),
      progress: h(
        'div',
        { class: 'ps-chip ps-chip--progress' },
        this.progressIcon,
        h('span', null, h('b', null, this.progress), h('small', null, this.progressTotal)),
        h('small', { class: 'ps-chip__label' }, this.progressLabel),
      ),
    };
    this.flowFill = h('div', { class: 'ps-flow__fill' });
    this.flowLevelEl = h('span', { class: 'ps-flow__lvl' }, this.flowLevel);
    this.flowEl = h(
      'div',
      { class: 'ps-flow', 'data-level': '0' },
      h('span', { class: 'ps-flow__label' }, 'FLOW'),
      h(
        'div',
        { class: 'ps-flow__track' },
        this.flowFill,
        // Level thresholds at 30, 60 and 90 (DESIGN §3.8).
        h('i', { class: 'ps-flow__tick', style: 'left:30%' }),
        h('i', { class: 'ps-flow__tick', style: 'left:60%' }),
        h('i', { class: 'ps-flow__tick', style: 'left:90%' }),
      ),
      this.flowLevelEl,
    );
    this.hands = { left: new HandView('left'), right: new HandView('right') };
    this.arrowDir = h('div', { class: 'ps-arrow__dir' }, h('div', { class: 'ps-arrow__tip' }));
    this.arrowHead = h('div', { class: 'ps-arrow__head' }, icon('ring'));
    this.arrowLabelEl = h('div', { class: 'ps-arrow__label ps-num' }, this.arrowLabel);
    this.arrow = h('div', { class: 'ps-arrow', 'aria-hidden': 'true' }, this.arrowDir, this.arrowHead, this.arrowLabelEl);
    this.edge = h('div', { class: 'ps-edge', 'aria-hidden': 'true' });

    this.el = h(
      'div',
      { class: 'ps-hud', 'data-mode': 'free', 'data-rings': '0', 'data-progress': '0', 'data-style': '0' },
      this.edge,
      // Pause | mode | meter: the middle stays centred on screen unless the sides need its room.
      h(
        'div',
        { class: 'ps-hud__top' },
        this.pauseButton,
        h(
          'div',
          { class: 'ps-hud__mode ps-num' },
          this.chips.sparks,
          this.chips.style,
          this.chips.time,
          // The ring count carries the "Missed" note below it (outside the chip: chips clip their paint).
          h('div', { class: 'ps-chipwrap' }, this.chips.rings, this.missed),
          this.chips.progress,
        ),
        h(
          'div',
          { class: 'ps-hud__meter' },
          h('div', { class: 'ps-speed' }, h('b', null, this.speed), h('small', null, 'km/h')),
          this.flowEl,
        ),
      ),
      this.hands.left.el,
      this.hands.right.el,
      this.stick.stick,
      this.stick.action,
      this.arrow,
    );
    this.el.dataset.controls = this.controls;
  }

  /** Two hands' indicators, or the stick and the action button (DESIGN §2.4). */
  setControls(c: ControlScheme): void {
    if (c === this.controls) return;
    this.controls = c;
    this.el.dataset.controls = c;
    this.stick.invalidate();
  }

  /** The stick scheme, every frame: where the stick is and whether the action button is held. */
  setStick(v: HudStick, actionHeld: boolean): void {
    if (this.visible && this.controls === 'stick') this.stick.setStick(v, actionHeld);
  }

  get isVisible(): boolean {
    return this.visible;
  }

  setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    this.el.classList.toggle('is-visible', on);
    if (on) this.invalidate();
  }

  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  /** The viewport and safe-area insets in CSS px (on resize). */
  layout(width: number, height: number, insets: Insets): void {
    this.zones = arrowZones(width, height, insets);
    this.arrowState.x = NaN;
  }

  /** The latest HUD data given (the pause screen shows its tallies). */
  get lastInfo(): Readonly<HudInfo> {
    return this.info;
  }

  /** Call every frame with the latest snapshot. `info` defaults to the last one given. */
  update(s: PlayerSnapshot, info: HudInfo = this.info): void {
    if (info !== this.info) copyInfo(info, this.info);
    if (!this.visible) return;
    const L = this.last;

    const speed = kmh(s.speed);
    if (speed !== L.speed) {
      L.speed = speed;
      this.speed.data = String(speed);
    }

    // The fill slides in rather than stretching, so its gradient keeps its shape.
    const flow = Math.round(Math.min(100, Math.max(0, s.flow)) * 4) / 4;
    if (flow !== L.flow) {
      L.flow = flow;
      this.flowFill.style.transform = `translateX(${flow - 100}%)`;
    }
    if (s.flowLevel !== L.level) {
      L.level = s.flowLevel;
      this.flowEl.dataset.level = String(s.flowLevel);
      this.flowLevel.data = String(s.flowLevel);
    }

    if (this.controls === 'stick') this.stick.update(s);
    else {
      this.hands.left.update(s.left, s.targetLeft, s.slingshotCooldown, info.slingshotCooldown);
      this.hands.right.update(s.right, s.targetRight, s.slingshotCooldown, info.slingshotCooldown);
    }

    if (info.mode !== L.mode) {
      L.mode = info.mode;
      this.el.dataset.mode = info.mode;
    }
    if (info.mode === 'free') {
      if (info.sparks !== L.sparks) {
        L.sparks = info.sparks;
        this.sparks.data = String(info.sparks);
      }
      if (info.sparksTotal !== L.sparksTotal) {
        L.sparksTotal = info.sparksTotal;
        this.sparksTotal.data = info.sparksTotal > 0 ? `/${info.sparksTotal}` : '';
      }
      // Style points beside the sparks, once there are some to show.
      const style = info.stats.show ? Math.floor(info.stats.style) : 0;
      const styleOn = style > 0 ? '1' : '0';
      if (styleOn !== L.styleOn) {
        L.styleOn = styleOn;
        this.el.dataset.style = styleOn;
      }
      if (style !== L.style) {
        L.style = style;
        this.style.data = formatCount(style);
      }
    } else if (info.mode === 'challenge') {
      const cs = centiseconds(info.time);
      if (cs !== L.cs) {
        L.cs = cs;
        this.time.data = formatTime(info.time);
      }
      const ringsOn = info.ringsTotal > 0 ? '1' : '0';
      if (ringsOn !== L.ringsOn) {
        L.ringsOn = ringsOn;
        this.el.dataset.rings = ringsOn;
      }
      if (info.rings !== L.rings) {
        L.rings = info.rings;
        this.rings.data = String(info.rings);
      }
      if (info.ringsTotal !== L.ringsTotal) {
        L.ringsTotal = info.ringsTotal;
        this.ringsTotal.data = `/${info.ringsTotal}`;
      }
      const progressOn = info.progressTotal > 0 ? '1' : '0';
      if (progressOn !== L.progressOn) {
        L.progressOn = progressOn;
        this.el.dataset.progress = progressOn;
      }
      if (info.progress !== L.progress) {
        L.progress = info.progress;
        this.progress.data = String(Math.max(0, Math.floor(info.progress)));
      }
      if (info.progressTotal !== L.progressTotal) {
        L.progressTotal = info.progressTotal;
        this.progressTotal.data = `/${info.progressTotal}`;
      }
      if (info.progressLabel !== L.progressLabel) {
        // A new label is a new kind of count: its picture changes with it (rare, so a new icon is fine).
        L.progressLabel = info.progressLabel;
        this.progressLabel.data = info.progressLabel;
        this.progressIcon.replaceChildren(icon(progressIcon(info.progressLabel)));
      }
    }

    this.updateArrow(info.target);
  }

  /** Game events: press flashes, fizzles, perfect releases, level-ups, pickups and rings. */
  onEvent(e: GameEvent): void {
    if (!this.visible) return;
    switch (e.type) {
      case 'lineFired':
        this.hands[e.hand].press();
        break;
      case 'lineFizzled':
        this.hands[e.hand].press();
        this.hands[e.hand].fizzle();
        break;
      case 'slingshotFired':
        this.hands.left.press();
        this.hands.right.press();
        break;
      case 'lineReleased':
        if (e.perfect) {
          this.hands[e.hand].perfect(this.reduced);
          animate(this.edge, [{ opacity: this.reduced ? 0.6 : 1 }, { opacity: 0 }], { duration: 650, easing: 'ease-out' });
        }
        break;
      case 'flowLevel':
        if (e.level > e.previous) this.pop(this.flowLevelEl, 1.5);
        break;
      case 'collect':
        this.pop(this.chips.sparks, 1.12);
        break;
      case 'ringPassed':
        this.pop(this.chips.rings, 1.12);
        break;
      case 'ringMissed':
        this.ringMissed();
        break;
      default:
        break;
    }
  }

  /** Flash a hand straight from raw input, before the simulation has run (optional). */
  press(hand: Hand): void {
    if (this.visible) this.hands[hand].press();
  }

  /** Forget every cached value, so the next update rewrites everything. */
  invalidate(): void {
    const L = this.last;
    L.speed = L.flow = L.level = L.sparks = L.sparksTotal = L.style = L.cs = L.rings = L.ringsTotal = L.progress = L.progressTotal = -1;
    L.mode = L.ringsOn = L.progressOn = L.styleOn = '';
    L.progressLabel = '\u0000';
    this.arrowState.x = NaN;
    this.arrowState.a = NaN;
    this.arrowState.dist = -1;
    this.hands.left.invalidate();
    this.hands.right.invalidate();
    this.stick.invalidate();
  }

  private pop(el: Element, scale: number): void {
    if (this.reduced) return;
    animate(el, [{ transform: `scale(${scale})` }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  /**
   * A ring flown past (it stays the next one, and the arrow points back to it): a calm note, not a
   * failure. The ring count gives a small sideways nod and "Missed" fades in under it and out again;
   * the arrow's badge swells once, so the eye finds where to go. No colour flash, no sound (the audio
   * keeps a miss silent on purpose).
   */
  private ringMissed(): void {
    animate(
      this.missed,
      [
        { opacity: 0, transform: 'translate(-50%, -4px)' },
        { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.12 },
        { opacity: 1, transform: 'translate(-50%, 0)', offset: 0.7 },
        { opacity: 0, transform: 'translate(-50%, 0)' },
      ],
      { duration: 1500, easing: 'ease-out' },
    );
    if (this.reduced) return;
    animate(
      this.chips.rings,
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-1.5px)' }, { transform: 'translateX(0)' }],
      { duration: 420, easing: 'ease-out' },
    );
    animate(this.arrowHead, [{ transform: 'scale(1)' }, { transform: 'scale(1.22)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' });
  }

  private updateArrow(t: HudInfo['target']): void {
    const st = this.arrowState;
    const p = placeArrow(t, this.zones, this.placement);
    if (p.show !== st.shown) {
      st.shown = p.show;
      this.arrow.classList.toggle('is-visible', p.show);
    }
    if (!p.show) return;
    const x = Math.round(p.x * 2) / 2;
    const y = Math.round(p.y * 2) / 2;
    const ang = Math.round(p.angle * 100) / 100;
    if (x !== st.x || y !== st.y) {
      st.x = x;
      st.y = y;
      this.arrow.style.transform = `translate(${x}px,${y}px)`;
    }
    if (ang !== st.a) {
      st.a = ang;
      this.arrowDir.style.transform = `rotate(${ang}rad)`;
      // The distance sits on the badge's inner side, opposite the pointer, so the two never meet:
      // beside it when the pointer points sideways (aligned to the badge, however long the text),
      // above or below it when the pointer points up or down.
      const c = Math.cos(ang);
      this.arrowLabelEl.style.transform =
        c > 0.5 ? 'translate(-29px,0) translate(-100%,-50%)' : c < -0.5 ? 'translate(29px,0) translate(0,-50%)' : `translate(0,${Math.sin(ang) > 0 ? -34 : 34}px) translate(-50%,-50%)`;
    }
    // Rounded to 5 m so the label does not churn every frame.
    const dist = t.distance > 0 ? Math.max(5, Math.round(t.distance / 5) * 5) : 0;
    if (dist !== st.dist) {
      st.dist = dist;
      this.arrowLabel.data = dist > 0 ? formatDistance(dist) : '';
    }
  }
}

/** Copy the HUD data the app gave, so the HUD and the pause screen can read it later. */
function copyInfo(src: HudInfo, dst: HudInfo): void {
  dst.mode = src.mode;
  dst.sparks = src.sparks;
  dst.sparksTotal = src.sparksTotal;
  dst.time = src.time;
  dst.rings = src.rings;
  dst.ringsTotal = src.ringsTotal;
  dst.progress = src.progress;
  dst.progressTotal = src.progressTotal;
  dst.progressLabel = src.progressLabel;
  dst.stats.show = src.stats.show;
  dst.stats.style = src.stats.style;
  dst.stats.topSpeed = src.stats.topSpeed;
  dst.stats.longestChain = src.stats.longestChain;
  dst.stats.laps = src.stats.laps;
  dst.target.show = src.target.show;
  dst.target.x = src.target.x;
  dst.target.y = src.target.y;
  dst.target.behind = src.target.behind;
  dst.target.distance = src.target.distance;
  dst.slingshotCooldown = src.slingshotCooldown;
}
