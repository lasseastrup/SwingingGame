/**
 * The HUD (DESIGN §12.2, §12.3): pause top-left, mode info top-centre, speed and flow top-right,
 * the two hand indicators where the thumbs rest, the off-screen ring arrow, and the screen-edge
 * flash for a perfect release.
 *
 * `update()` runs every frame. It never creates elements and never reads layout; it writes only
 * transforms, opacity (through classes that change on state changes) and text, and each only when
 * its value changed. Flashes use the Web Animations API, so retriggering one forces no reflow.
 * Everything but the pause button lets presses through to the hands.
 */
import type { GameEvent, Hand, PlayerSnapshot, RopeSnapshot, TargetSnapshot } from '../contracts/game';
import { blocking, h, text } from './dom';
import { centiseconds, formatDistance, formatTime, kmh } from './format';
import { icon } from './icons';
import type { Insets } from './safeArea';
import { newHudInfo, type HudInfo } from './types';

/** Arrow placement: margins (CSS px) of its ellipse from the safe area's edges. */
const ARROW_MARGIN_X = 90;
const ARROW_MARGIN_Y = 80;
/** A target inside the safe area by more than this is on screen: no arrow. */
const ON_SCREEN_MARGIN = 28;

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

function animate(el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation | null {
  return typeof el.animate === 'function' ? el.animate(frames, opts) : null;
}

export class Hud {
  readonly el: HTMLElement;
  readonly pauseButton: HTMLButtonElement;
  private visible = false;
  private reduced = false;

  private readonly speed = text('0');
  private readonly sparks = text('0');
  private readonly sparksTotal = text('');
  private readonly time = text('00:00.00');
  private readonly rings = text('0');
  private readonly ringsTotal = text('');
  private readonly flowEl: HTMLElement;
  private readonly flowFill: HTMLElement;
  private readonly flowLevel = text('0');
  private readonly flowLevelEl: HTMLElement;
  private readonly chips: Record<'sparks' | 'time' | 'rings', HTMLElement>;
  private readonly hands: Record<Hand, HandView>;
  private readonly arrow: HTMLElement;
  private readonly arrowDir: HTMLElement;
  private readonly arrowLabel = text('');
  private readonly edge: HTMLElement;
  private readonly info = newHudInfo();

  // Last values written, so unchanged ones cost nothing.
  private last = { speed: -1, flow: -1, level: -1, sparks: -1, sparksTotal: -1, cs: -1, rings: -1, ringsTotal: -1, mode: '', ringsOn: '' };
  private arrowState = { shown: false, x: NaN, y: NaN, a: NaN, dist: -1 };

  // Viewport and safe area, refreshed by layout() on resize (never read per frame).
  private vw = 844;
  private vh = 390;
  private insets: Insets = { left: 0, top: 0, right: 0, bottom: 0 };

  constructor() {
    this.pauseButton = blocking(
      h('button', { type: 'button', class: 'ps-iconbtn ps-hud__pause ps-press', 'data-action': 'pause', 'aria-label': 'Pause' }, icon('pause')),
    );
    this.chips = {
      sparks: h('div', { class: 'ps-chip ps-chip--sparks' }, icon('spark'), h('span', null, h('b', null, this.sparks), h('small', null, this.sparksTotal))),
      time: h('div', { class: 'ps-chip ps-chip--time' }, icon('stopwatch'), h('b', null, this.time)),
      rings: h('div', { class: 'ps-chip ps-chip--rings' }, icon('ring'), h('span', null, h('b', null, this.rings), h('small', null, this.ringsTotal))),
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
    this.arrow = h(
      'div',
      { class: 'ps-arrow', 'aria-hidden': 'true' },
      this.arrowDir,
      h('div', { class: 'ps-arrow__head' }, icon('ring')),
      h('div', { class: 'ps-arrow__label ps-num' }, this.arrowLabel),
    );
    this.edge = h('div', { class: 'ps-edge', 'aria-hidden': 'true' });

    this.el = h(
      'div',
      { class: 'ps-hud', 'data-mode': 'free', 'data-rings': '0' },
      this.edge,
      // Pause | mode | meter: the middle stays centred on screen unless the sides need its room.
      h(
        'div',
        { class: 'ps-hud__top' },
        this.pauseButton,
        h('div', { class: 'ps-hud__mode ps-num' }, this.chips.sparks, this.chips.time, this.chips.rings),
        h(
          'div',
          { class: 'ps-hud__meter' },
          h('div', { class: 'ps-speed' }, h('b', null, this.speed), h('small', null, 'km/h')),
          this.flowEl,
        ),
      ),
      this.hands.left.el,
      this.hands.right.el,
      this.arrow,
    );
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
    this.vw = width;
    this.vh = height;
    this.insets = insets;
    this.arrowState.x = NaN;
  }

  /** Call every frame with the latest snapshot. `info` defaults to the last one given. */
  update(s: PlayerSnapshot, info: HudInfo = this.info): void {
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

    this.hands.left.update(s.left, s.targetLeft, s.slingshotCooldown, info.slingshotCooldown);
    this.hands.right.update(s.right, s.targetRight, s.slingshotCooldown, info.slingshotCooldown);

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
    }

    this.updateArrow(info.target);
  }

  /** Game events: press flashes, fizzles, perfect releases, level-ups and pickups. */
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
    L.speed = L.flow = L.level = L.sparks = L.sparksTotal = L.cs = L.rings = L.ringsTotal = -1;
    L.mode = L.ringsOn = '';
    this.arrowState.x = NaN;
    this.arrowState.dist = -1;
    this.hands.left.invalidate();
    this.hands.right.invalidate();
  }

  private pop(el: Element, scale: number): void {
    if (this.reduced) return;
    animate(el, [{ transform: `scale(${scale})` }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  private updateArrow(t: HudInfo['target']): void {
    const st = this.arrowState;
    const ins = this.insets;
    const left = ins.left;
    const right = this.vw - ins.right;
    const top = ins.top;
    const bottom = this.vh - ins.bottom;
    let show = t.show && Number.isFinite(t.x) && Number.isFinite(t.y);
    if (show && !t.behind) {
      const m = ON_SCREEN_MARGIN;
      if (t.x > left + m && t.x < right - m && t.y > top + m && t.y < bottom - m) show = false;
    }
    if (show !== st.shown) {
      st.shown = show;
      this.arrow.classList.toggle('is-visible', show);
    }
    if (!show) return;

    // Point from the safe area's centre toward the target, and sit on an ellipse inside the
    // edges, which keeps clear of the corners where the pause button, meters and hands are.
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;
    let dx = t.x - cx;
    let dy = t.y - cy;
    if (t.behind) {
      // A point behind the camera projects mirrored through the centre.
      dx = -dx;
      dy = -dy;
      if (dx * dx + dy * dy < 1) dy = 1;
    }
    const a = Math.max(40, (right - left) / 2 - ARROW_MARGIN_X);
    const b = Math.max(40, (bottom - top) / 2 - ARROW_MARGIN_Y);
    const k = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b) || 1);
    const x = Math.round((cx + dx * k) * 2) / 2;
    const y = Math.round((cy + dy * k) * 2) / 2;
    const ang = Math.round(Math.atan2(dy, dx) * 100) / 100;
    if (x !== st.x || y !== st.y) {
      st.x = x;
      st.y = y;
      this.arrow.style.transform = `translate(${x}px,${y}px)`;
    }
    if (ang !== st.a) {
      st.a = ang;
      this.arrowDir.style.transform = `rotate(${ang}rad)`;
    }
    // Rounded to 5 m so the label does not churn every frame.
    const dist = t.distance > 0 ? Math.max(5, Math.round(t.distance / 5) * 5) : 0;
    if (dist !== st.dist) {
      st.dist = dist;
      this.arrowLabel.data = dist > 0 ? formatDistance(dist) : '';
    }
  }
}
