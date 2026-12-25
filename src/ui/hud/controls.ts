/**
 * The controls under the thumbs: a stick that is a rubber arm with a fist on it, and two round buttons
 * with a glove on each that does what the button does. HAND reaches up when there is something to
 * grab and closes when it is pressed; SLAP slaps. With keys or a gamepad they shrink into the corner
 * and carry the key's name; with two hands (`hands` scheme) there is one glove for each.
 *
 * `setStick` and `update` run every frame and write only what changed, transforms and classes.
 */
import type { ControlScheme, Hand, PlayerSnapshot, RopeSnapshot, TargetSnapshot } from '../../contracts/game';
import { glove, hose, type GlovePose } from '../art/glove';
import { placed, svg as picture } from '../art/ink';
import { h } from '../dom';
import { kick, release, ring, sample } from '../motion';
import type { ControlsLayout } from './layout';

/** The stick as the input layer reports it (`InputController.stickView`): CSS px from the screen's top left. */
export interface HudStick {
  active: boolean;
  baseX: number;
  baseY: number;
  dx: number;
  dy: number;
}

/** What the player last used: thumbs, a keyboard, or a gamepad. */
export type InputDevice = 'touch' | 'keys' | 'pad';

/** What to press, by device and scheme: written on the buttons and in the prompts. */
export const KEY_NAMES: Readonly<Record<'keys' | 'pad', Readonly<Record<'hand' | 'slap' | 'left' | 'right' | 'stick', string>>>> = Object.freeze({
  keys: Object.freeze({ hand: 'Space', slap: 'Shift', left: 'A', right: 'D', stick: 'WASD' }),
  pad: Object.freeze({ hand: 'A', slap: 'X', left: 'LT', right: 'RT', stick: 'L' }),
});

/** Little lines around a hand that has just hit something. */
const BURST = (() => {
  let d = '';
  for (let i = 0; i < 9; i++) {
    const a = ((i * 40 - 90) * Math.PI) / 180;
    const far = i % 2 ? 60 : 68;
    d += `M${(50 + 47 * Math.cos(a)).toFixed(1)} ${(50 + 47 * Math.sin(a)).toFixed(1)}L${(50 + far * Math.cos(a)).toFixed(1)} ${(50 + far * Math.sin(a)).toFixed(1)}`;
  }
  return `<svg viewBox="-20 -20 140 140" aria-hidden="true"><path d="${d}" fill="none" stroke="#0b1030" stroke-width="13" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round"/></svg>`;
})();

/** A squeeze: wide and flat, then itself again. */
const GRIP = sample((t, p) => {
  const k = release(t, 0, 0.2, 5.4, 13);
  p.sx = 1 + k;
  p.sy = 1 - k;
}, 0.42);

/** Back, and across: the whole arm of it is in the first tenth of a second. */
const SWAT = sample((t, p) => {
  p.r = release(t, 0, -42, 4.2, 10.5);
  p.x = release(t, 0, -9, 4.2, 10.5);
  p.sx = p.sy = 1 + ring(t, 0.02, 0.22, 3, 9);
}, 0.5, { unit: '%' });

/** It opens a little by itself: it is about to be let go. */
const NOW = sample((t, p) => {
  p.sx = p.sy = 1 + release(t, 0, 0.16, 4.6, 9);
}, 0.4);

/** The way it is going to go. */
const SWISH = (() => {
  const d = 'M12 20C1 34 -1 52 5 68M-1 30C-7 40 -8 50 -5 60';
  return `<path d="${d}" transform="translate(8 -2)" fill="none" stroke="#0b1030" stroke-width="13" stroke-linecap="round"/><path d="${d}" transform="translate(8 -2)" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/>`;
})();

/** Up, and up again: over HAND while a press of it is the way up a house. */
const UPWARDS = (() => {
  const d = 'M10 30L36 10L62 30';
  const one = (y: number, cls: string) =>
    `<g class="${cls}"><path d="${d}" transform="translate(0 ${y})" fill="none" stroke="#0b1030" stroke-width="19" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" transform="translate(0 ${y})" fill="none" stroke="#ffe27a" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  return picture(one(26, 'hb__chev') + one(0, 'hb__chev hb__chev--2'), '-4 -4 80 74', 'aria-hidden="true"');
})();

type ButtonKind = 'hand' | 'slap' | 'left' | 'right';

/** Glove, turn and mirror of each button's two states. */
const LOOKS: Record<ButtonKind, { up: [GlovePose, number]; down: [GlovePose, number]; flip: boolean }> = {
  hand: { up: ['open', 8], down: ['grab', 4], flip: true },
  slap: { up: ['open', -24], down: ['open', 14], flip: false },
  left: { up: ['open', -10], down: ['grab', -4], flip: false },
  right: { up: ['open', 10], down: ['grab', 4], flip: true },
};

class RoundButton {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly burst: HTMLElement;
  private readonly key: HTMLElement;
  private readonly halves: [HTMLElement, HTMLElement];
  private down = false;
  private reach = false;
  private line = false;
  private now = false;
  private up = false;
  /** Last cooldown sweep drawn, in 1/240ths of a turn; −1 when none. */
  private sweep = -1;
  private cooldownMax = 0;

  constructor(readonly kind: ButtonKind) {
    const look = LOOKS[kind];
    const draw = ([pose, turn]: [GlovePose, number], cls: string) => {
      const g = h('div', { class: `hb__glove ${cls}` });
      const lines = kind === 'slap' && cls.endsWith('up') ? SWISH : '';
      // A closed hand is a smaller drawing: it is given its size back.
      const scale = lines ? 0.94 : pose === 'open' ? 1 : 1.22;
      g.innerHTML = picture(lines + placed(glove(pose, { ink: 5 / scale }), { turn, flip: look.flip, x: lines ? 7 : 0, y: lines ? 3 : pose === 'open' ? 0 : -8, scale }), '-8 -8 116 116');
      return g;
    };
    this.body = h('div', { class: 'hb__body' }, draw(look.up, 'hb__glove--up'), draw(look.down, 'hb__glove--down'));
    this.burst = h('div', { class: 'hb__burst' });
    this.burst.innerHTML = BURST;
    this.key = h('div', { class: 'hb__key key' });
    this.halves = [h('i'), h('i')];
    const upwards = kind === 'hand' ? h('div', { class: 'hb__up' }) : null;
    if (upwards) upwards.innerHTML = UPWARDS;
    this.el = h(
      'div',
      { class: `hb hb--${kind}`, 'data-hand': kind, 'aria-hidden': 'true' },
      h('div', { class: 'hb__glow' }),
      h('div', { class: 'hb__base' }, h('div', { class: 'hb__fill' })),
      h('div', { class: 'hb__cool' }, h('div', { class: 'hb__clip hb__clip--r' }, this.halves[0]), h('div', { class: 'hb__clip hb__clip--l' }, this.halves[1])),
      this.burst,
      this.body,
      upwards,
      h('div', { class: 'hb__name' }, kind === 'slap' ? 'SLAP' : kind === 'hand' ? 'HAND' : kind === 'left' ? 'LEFT' : 'RIGHT'),
      this.key,
    );
  }

  setKey(name: string): void {
    this.key.textContent = name;
  }

  setDown(on: boolean, reduced: boolean): void {
    if (on === this.down) return;
    this.down = on;
    this.el.classList.toggle('is-down', on);
    if (on && !reduced) this.kind === 'slap' ? this.swat() : this.grip();
  }

  /** A press the button does not hold: a blink and a squeeze. */
  tap(reduced: boolean): void {
    if (!reduced && !this.down) this.kind === 'slap' ? this.swat() : this.grip();
  }

  /** Closing on nothing: a shake of the head, if it had one. */
  fizzle(): void {
    this.body.animate?.(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-.6rem) rotate(-7deg)' }, { transform: 'translateX(.45rem) rotate(5deg)' }, { transform: 'translateX(-.2rem)' }, { transform: 'translateX(0)' }],
      { duration: 300, easing: 'ease-out' },
    );
  }

  pop(reduced: boolean): void {
    this.burst.animate?.([{ opacity: 1, transform: 'scale(.72)' }, { opacity: 1, transform: `scale(${reduced ? 0.8 : 1.02})`, offset: 0.35 }, { opacity: 0, transform: `scale(${reduced ? 0.8 : 1.12})` }], {
      duration: 420,
      easing: 'cubic-bezier(.2,.8,.2,1)',
    });
  }

  private grip(): void {
    kick(this.body, GRIP);
  }

  private swat(): void {
    kick(this.body, SWAT);
    this.pop(false);
  }

  setReach(on: boolean): void {
    if (on === this.reach) return;
    this.reach = on;
    this.el.classList.toggle('is-near', on);
  }

  /** The best moment to let go is here, or gone. */
  setNow(on: boolean, reduced: boolean): void {
    if (on === this.now) return;
    this.now = on;
    this.el.classList.toggle('is-now', on);
    if (on && !reduced) kick(this.body, NOW);
  }

  /** A press now is the way up the house the thumb is at. */
  setUp(on: boolean): void {
    if (on === this.up) return;
    this.up = on;
    this.el.classList.toggle('is-up', on);
  }

  setLine(on: boolean): void {
    if (on === this.line) return;
    this.line = on;
    this.el.classList.toggle('is-line', on);
  }

  /** The slingshot's cooldown: a ring that fills clockwise, as two turning halves. */
  setCooldown(left: number, full: number): void {
    if (left <= 0.001) {
      if (this.sweep >= 0) this.el.classList.remove('is-cooling');
      this.sweep = -1;
      this.cooldownMax = 0;
      return;
    }
    this.cooldownMax = Math.max(this.cooldownMax, left, full);
    const steps = Math.round((1 - left / this.cooldownMax) * 240);
    if (steps === this.sweep) return;
    if (this.sweep < 0) this.el.classList.add('is-cooling');
    this.sweep = steps;
    const deg = steps * 1.5;
    this.halves[0].style.transform = `rotate(${Math.min(deg, 180)}deg)`;
    this.halves[1].style.transform = `rotate(${Math.max(0, deg - 180)}deg)`;
  }
}

const attached = (r: RopeSnapshot): boolean => r.active && r.phase === 'attached';

/** What HAND would haul the car to is above it (and not a marked place it would come down on). */
const rises = ({ haul: { point: to }, position: p, up }: PlayerSnapshot): boolean => (to.x - p.x) * up.x + (to.y - p.y) * up.y + (to.z - p.z) * up.z > 2;

export class Controls {
  readonly el: HTMLElement;
  private readonly stick: HTMLElement;
  private readonly arm: HTMLElement;
  private readonly fist: HTMLElement;
  private readonly buttons: Record<ButtonKind, RoundButton>;
  private scheme: ControlScheme = 'stick';
  private device: InputDevice = 'touch';
  private reduced = false;
  private readonly last = { active: false, bx: NaN, by: NaN, dx: NaN, dy: NaN };

  constructor() {
    this.arm = h('div', { class: 'hs__arm' });
    this.arm.innerHTML = picture(hose('M6 12H94', 11, { ink: 3.6 }), '0 0 100 24', 'aria-hidden="true" preserveAspectRatio="none"');
    this.fist = h('div', { class: 'hs__fist' });
    this.fist.innerHTML = picture(glove('fist', { ink: 5 }), '12 28 76 74');
    this.stick = h(
      'div',
      { class: 'hs', 'aria-hidden': 'true' },
      h('div', { class: 'hs__base' }, h('i'), h('i'), h('i'), h('i')),
      this.arm,
      h('div', { class: 'hs__hub' }),
      this.fist,
      h('div', { class: 'hs__key key' }, KEY_NAMES.keys.stick),
    );
    this.buttons = { hand: new RoundButton('hand'), slap: new RoundButton('slap'), left: new RoundButton('left'), right: new RoundButton('right') };
    this.el = h('div', { class: 'hud__controls' }, this.stick, this.buttons.slap.el, this.buttons.hand.el, this.buttons.left.el, this.buttons.right.el);
    this.label();
  }

  set(scheme: ControlScheme): void {
    this.scheme = scheme;
    this.label();
  }

  setDevice(d: InputDevice): void {
    if (d === this.device) return;
    this.device = d;
    this.label();
  }

  setReducedMotion(on: boolean): void {
    this.reduced = on;
  }

  private label(): void {
    this.el.dataset.scheme = this.scheme;
    this.el.dataset.device = this.device;
    if (this.device === 'touch') return;
    const names = KEY_NAMES[this.device];
    for (const b of Object.values(this.buttons)) b.setKey(names[b.kind]);
    this.stick.lastElementChild!.textContent = names.stick;
  }

  place(l: ControlsLayout, width: number): void {
    const at = (el: HTMLElement, x: number, y: number, r: number) => {
      el.style.left = `${(x - r).toFixed(1)}px`;
      el.style.top = `${(y - r).toFixed(1)}px`;
      el.style.width = el.style.height = `${(2 * r).toFixed(1)}px`;
    };
    at(this.stick, l.stick.x, l.stick.y, l.stick.r);
    at(this.buttons.hand.el, l.hand.x, l.hand.y, l.hand.r);
    at(this.buttons.slap.el, l.slap.x, l.slap.y, l.slap.r);
    // Two hands: one where HAND is, one where it would be for the other thumb.
    at(this.buttons.right.el, l.hand.x, l.hand.y, l.hand.r);
    at(this.buttons.left.el, width - l.hand.x, l.hand.y, l.hand.r);
    this.rest = { x: l.stick.x, y: l.stick.y };
    this.last.bx = this.last.by = NaN;
  }
  private rest = { x: 0, y: 0 };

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
    // Under the thumb where a thumb has landed; keys and pads work it where it rests.
    if (v.active && this.device === 'touch' && (v.baseX !== L.bx || v.baseY !== L.by)) {
      L.bx = v.baseX;
      L.by = v.baseY;
      this.stick.style.transform = `translate(${(v.baseX - this.rest.x).toFixed(1)}px,${(v.baseY - this.rest.y).toFixed(1)}px)`;
    }
    const dx = Math.round(v.dx);
    const dy = Math.round(v.dy);
    if (dx !== L.dx || dy !== L.dy) {
      L.dx = dx;
      L.dy = dy;
      const r = Math.hypot(dx, dy);
      const a = r > 1 ? Math.atan2(dy, dx) : -Math.PI / 2;
      this.arm.style.transform = `rotate(${a.toFixed(3)}rad) scaleX(${(r / 100).toFixed(3)})`;
      // The fist leads with its knuckles, once it has somewhere to go.
      const turn = r > 6 ? a + Math.PI / 2 : 0;
      this.fist.style.transform = `translate(${dx}px,${dy}px) rotate(${turn.toFixed(3)}rad)`;
    }
    this.buttons.hand.setDown(held, this.reduced);
  }

  setSlap(down: boolean): void {
    this.buttons.slap.setDown(down, this.reduced);
  }

  press(hand: Hand): void {
    if (this.scheme === 'hands') this.buttons[hand].tap(this.reduced);
  }

  fizzle(hand: Hand): void {
    (this.scheme === 'hands' ? this.buttons[hand] : this.buttons.hand).fizzle();
  }

  perfect(hand: Hand): void {
    (this.scheme === 'hands' ? this.buttons[hand] : this.buttons.hand).pop(this.reduced);
  }

  /** The hand that holds could let go now, or no longer. */
  now(hand: Hand, on: boolean): void {
    (this.scheme === 'hands' ? this.buttons[hand] : this.buttons.hand).setNow(on, this.reduced);
  }

  update(s: PlayerSnapshot, cooldown: number): void {
    const b = this.buttons;
    if (this.scheme === 'stick') {
      b.hand.setReach(s.targetLeft.valid || s.targetRight.valid);
      const line = attached(s.left) || attached(s.right);
      b.hand.setLine(line);
      b.hand.setUp(s.haul.offered && rises(s));
      if (!line) b.hand.setNow(false, this.reduced);
      return;
    }
    this.hand(b.left, s.left, s.targetLeft, s.slingshotCooldown, cooldown);
    this.hand(b.right, s.right, s.targetRight, s.slingshotCooldown, cooldown);
  }

  private hand(b: RoundButton, rope: RopeSnapshot, target: TargetSnapshot, cooldown: number, full: number): void {
    b.setReach(target.valid);
    b.setLine(attached(rope));
    if (!attached(rope)) b.setNow(false, this.reduced);
    b.setDown(rope.active, this.reduced);
    b.setCooldown(cooldown, full);
  }

  /** The button a prompt is about, to light it up; none for null. */
  hint(which: 'hand' | 'slap' | 'stick' | 'both' | null): void {
    this.buttons.hand.el.classList.toggle('is-hint', which === 'hand' || which === 'both');
    this.buttons.slap.el.classList.toggle('is-hint', which === 'slap' || which === 'both');
    this.stick.classList.toggle('is-hint', which === 'stick');
  }
}
