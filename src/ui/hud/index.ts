/**
 * The HUD (VISION §7): quiet until something happens. Pause and the objective card top left; the
 * cluster top right with the chain below it; high fives in a row from the left edge; the controls
 * under the thumbs; pins on the way; a shout now and then. The middle belongs to the car.
 *
 * `update()` and `meta()` run every frame. They create nothing, never read layout, and write only
 * what changed: transforms, classes and text. Everything but the pause button lets presses through.
 */
import type { ControlScheme, GameEvent, Hand, PlayerSnapshot } from '../../contracts/game';
import type { HudMetaView } from '../../contracts/meta';
import type { ObjectiveView, PromptView, WaypointView } from '../../contracts/story';
import { arrowZones, besideCard, besideFives, newArrowPlacement, placeArrow, type ArrowZones } from '../arrow';
import { blocking, h } from '../dom';
import { kmh } from '../format';
import { lerp } from '../motion';
import type { Insets } from '../safeArea';
import { newHudInfo, type HudInfo } from '../types';
import { ChainType } from './chain';
import { Cluster } from './cluster';
import { Controls, type HudStick, type InputDevice } from './controls';
import { Fives } from './fives';
import { chainBox, controlsLayout, unit, type ControlsLayout } from './layout';
import { ObjectiveCard } from './objective';
import { PromptBubble } from './prompt';
import { Shouts, type ShoutTone } from './shout';
import { Waypoints, type Box } from './waypoints';

export type { HudStick, InputDevice } from './controls';

const PAUSE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 6.2V17.8M15.8 6.2V17.8" stroke="currentColor" stroke-width="4.6" stroke-linecap="round"/></svg>`;

export class Hud {
  readonly el: HTMLElement;
  readonly pauseButton: HTMLButtonElement;
  readonly shouts = new Shouts();
  readonly prompt = new PromptBubble();
  readonly objective = new ObjectiveCard();
  readonly waypoints = new Waypoints();
  private readonly cluster = new Cluster();
  private readonly chain = new ChainType();
  private readonly fives = new Fives();
  private readonly controls = new Controls();
  private readonly edge = h('div', { class: 'hud__edge', 'aria-hidden': 'true' });
  /** The mode's own target (the next gate), beside whatever the story points at. */
  private readonly modePins = new Waypoints();
  private readonly modePin: WaypointView = { id: 'mode', kind: 'course', x: 0, y: 0, offScreen: true, angle: 0, distance: 0 };
  private readonly modeList: WaypointView[] = [this.modePin];
  private readonly placement = newArrowPlacement();
  private readonly info = newHudInfo();
  private readonly clock: ObjectiveView = { text: '', timer: { seconds: 0, up: true } };
  private readonly clockCount = { value: 0, total: 0 };
  /** The story's objective, which goes before the mode's. */
  private told: ObjectiveView | null = null;
  private fromMode = false;
  private zones: ArrowZones = arrowZones(844, 390, { left: 0, top: 0, right: 0, bottom: 0 });
  /** The left edge of the pins' track, with nobody counting there and beside the hand that does; and where between them it is (0 … 1). */
  private leftEdge = { free: 0, beside: 0, at: 0 };
  /** And its bottom edge: where it is with nothing said there, and how far up it has moved (px). */
  private bottomEdge = { free: 0, lift: 0 };
  /** How far in the corner of their track has to come that goes round a sticker's card (px). */
  private cardEdge = this.zones.right;
  /** Somebody is speaking along the bottom: pins and hints keep above them. */
  private talk = false;
  /** What the hint covers. */
  private hint: Box | null = null;
  private place: ControlsLayout = controlsLayout(844, 390, { left: 0, top: 0, right: 0, bottom: 0 });
  private size = { w: 844, h: 390, insets: { left: 0, top: 0, right: 0, bottom: 0 } as Insets };
  private visible = false;
  private reduced = false;
  private hasMeta = false;

  constructor() {
    this.pauseButton = blocking(h('button', { type: 'button', class: 'hud__pause ps-press', 'data-action': 'pause', 'aria-label': 'Pause' }));
    this.pauseButton.innerHTML = PAUSE;
    this.el = h(
      'div',
      { class: 'hud no-meta' },
      // Everything that leaves when the stage is somebody else's. What a scene asks for stays.
      h(
        'div',
        { class: 'hud__stage' },
        this.edge,
        this.waypoints.el,
        this.modePins.el,
        h('div', { class: 'hud__left' }, this.pauseButton, this.objective.el),
        this.cluster.el,
        this.chain.el,
        this.fives.el,
        h('div', { class: 'hud__debris' }, this.chain.debris),
      ),
      this.controls.el,
      this.prompt.el,
    );
    this.controls.set('stick');
    this.onDevice('touch');
  }

  // -------------------------------------------------------------------------------------------
  // Set-up

  /** Two hands' gloves, or the stick and the two buttons (DESIGN §2.4). */
  setControls(c: ControlScheme): void {
    this.controls.set(c);
    this.el.dataset.scheme = c;
  }

  /** What the player is holding: thumbs on glass, a keyboard, a gamepad. */
  setInput(d: InputDevice): void {
    if (d !== this.el.dataset.device) this.onDevice(d);
  }

  private onDevice(d: InputDevice): void {
    this.el.dataset.device = d;
    this.controls.setDevice(d);
    this.prompt.setDevice(d);
    this.cover();
  }

  get device(): InputDevice {
    return (this.el.dataset.device ?? 'touch') as InputDevice;
  }

  /** Where the buttons are drawn, for the input layer (`InputController.setButtons`). */
  get buttons(): Readonly<ControlsLayout> {
    return this.place;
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
    for (const p of [this.cluster, this.chain, this.fives, this.controls, this.objective, this.prompt, this.shouts]) p.setReducedMotion(on);
  }

  /** The viewport and safe-area insets in CSS px (on resize). */
  layout(width: number, height: number, insets: Insets): void {
    this.size = { w: width, h: height, insets };
    this.place = controlsLayout(width, height, insets);
    this.controls.place(this.place, width);
    this.rezone();
    this.setCard(null);
    this.waypoints.setPoints(this.grown(chainBox(width, height, insets)));
    this.shouts.layout(width, height);
    this.cover();
  }

  setTalk(on: boolean): void {
    if (on === this.talk) return;
    this.talk = on;
    this.el.classList.toggle('is-talk', on);
    this.settle();
  }

  /** Something along the bottom has come or gone: the hint over it has a new place, and goes there. */
  settle(): void {
    const was = this.hint;
    this.cover();
    if (was && this.hint) this.prompt.glide(was.y0 - this.hint.y0);
  }

  /** A sticker is shown in this box below the cluster (px), or no longer. */
  setCard(b: Box | null): void {
    this.cardEdge = b ? besideCard(this.zones, b.x0, b.y1) : this.zones.right;
    const box = b && this.grown(b);
    this.waypoints.setCard(box);
    this.modePins.setCard(box);
  }

  private rezone(): void {
    const { w, h: height, insets } = this.size;
    const z = arrowZones(w, height, insets);
    const e = this.leftEdge;
    e.free = z.left;
    e.beside = besideFives(z);
    z.left = lerp(e.free, e.beside, e.at);
    this.bottomEdge.free = z.bottom;
    z.bottom = Math.max(z.cy, z.bottom - this.bottomEdge.lift);
    this.zones = z;
    this.waypoints.setZones(z);
    this.modePins.setZones(z);
  }

  // -------------------------------------------------------------------------------------------
  // Every frame

  /** The latest HUD data given (the pause screen shows its tallies). */
  get lastInfo(): Readonly<HudInfo> {
    return this.info;
  }

  setStick(v: HudStick, actionHeld: boolean): void {
    if (this.visible) this.controls.setStick(v, actionHeld);
  }

  setSlap(down: boolean): void {
    if (this.visible) this.controls.setSlap(down);
  }

  update(s: PlayerSnapshot, info: HudInfo = this.info): void {
    if (info !== this.info) copyInfo(info, this.info);
    if (!this.visible) return;
    this.cluster.update(kmh(s.speed), s.flow, s.flowLevel);
    this.controls.update(s, info.slingshotCooldown);
    this.mode(info);
    if (!this.hasMeta) this.cluster.sparksOnly(info.mode === 'free' ? info.sparks : -1, info.sparksTotal, performance.now());

    this.makeRoom();
    const p = placeArrow(info.target, this.zones, this.placement);
    this.modePin.angle = p.angle;
    this.modePin.distance = info.target.distance;
    this.modePins.set(this.modeList, p.show ? 1 : 0);
  }

  /**
   * The pins at the left edge move over for the hand that counts high fives and those at the right for a
   * sticker's card, those at the bottom move up for whoever is speaking and for a hint in the middle; and
   * back again.
   */
  private makeRoom(): void {
    const e = this.leftEdge;
    const to = this.fives.counting ? 1 : 0;
    if (e.at !== to) {
      e.at = this.glide(e.at, to, 0.01);
      this.zones.left = lerp(e.free, e.beside, e.at);
    }
    const { card } = this.zones;
    if (card.x0 !== this.cardEdge) card.x0 = this.glide(card.x0, this.cardEdge, 0.5);
    const b = this.bottomEdge;
    const up = ((this.talk ? 8.4 : 0) + (this.prompt.inMiddle ? 6.8 : 0)) * unit(this.size.w, this.size.h);
    if (b.lift !== up) {
      b.lift = this.glide(b.lift, up, 0.5);
      this.zones.bottom = Math.max(this.zones.cy, b.free - b.lift);
    }
  }

  private glide(at: number, to: number, near: number): number {
    return this.reduced || Math.abs(to - at) < near ? to : at + (to - at) * 0.16;
  }

  /** Fame, bolts, the chain, the streak (`ui.meta.hud`). */
  meta(v: HudMetaView): void {
    if (!this.hasMeta) {
      this.hasMeta = true;
      this.el.classList.remove('no-meta');
    }
    if (!this.visible) return;
    const now = performance.now();
    this.cluster.meta(v, now);
    this.chain.update(v.chain, now);
    this.chain.setFaint(this.waypoints.onPoints);
    this.fives.update(v.fives);
  }

  /** A course's clock and count go on the card, when the story has nothing on it. */
  private mode(info: HudInfo): void {
    if (this.told) return;
    if (info.mode !== 'challenge') {
      if (this.fromMode) {
        this.fromMode = false;
        this.objective.set(null);
      }
      return;
    }
    this.fromMode = true;
    const c = this.clock;
    c.timer!.seconds = info.time;
    if (info.ringsTotal > 0) {
      c.text = 'Through every ring';
      this.clockCount.value = info.rings;
      this.clockCount.total = info.ringsTotal;
      c.count = this.clockCount;
    } else if (info.progressTotal > 0) {
      c.text = MODE_TEXT[info.progressLabel.toLowerCase()] ?? (info.progressLabel || 'Keep going');
      this.clockCount.value = info.progress;
      this.clockCount.total = info.progressTotal;
      c.count = this.clockCount;
    } else {
      c.text = 'Quick as you like';
      c.count = undefined;
    }
    this.objective.set(c);
  }

  setObjective(o: ObjectiveView | null): void {
    this.told = o;
    if (o || !this.fromMode) this.objective.set(o);
  }

  /** What the story wants done, for the pause screen. */
  get goalText(): string | null {
    return this.told?.text ?? null;
  }

  setPrompt(p: PromptView | null): void {
    if (!this.prompt.set(p)) return;
    this.controls.hint(p?.button ?? null);
    this.el.classList.toggle('has-prompt', p !== null);
    this.cover();
  }

  /** The pins hear where the hint is: measured when it changes, not every frame. */
  private cover(): void {
    let box: Box | null = null;
    if (this.prompt.current) {
      const r = this.prompt.el.getBoundingClientRect();
      const o = this.el.getBoundingClientRect();
      if (r.width > 0) box = this.grown({ x0: r.left - o.left, y0: r.top - o.top, x1: r.right - o.left, y1: r.bottom - o.top });
    }
    this.hint = box;
    this.waypoints.setCover(box);
    this.modePins.setCover(box);
  }

  /** By a pin's own size: whose middle is in there is under it. */
  private grown(b: Box): Box {
    const m = 2.4 * unit(this.size.w, this.size.h);
    return { x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m };
  }

  // -------------------------------------------------------------------------------------------
  // Moments

  onEvent(e: GameEvent): void {
    if (!this.visible) return;
    switch (e.type) {
      case 'lineFired':
        this.controls.press(e.hand);
        break;
      case 'lineFizzled':
        this.controls.press(e.hand);
        this.controls.fizzle(e.hand);
        break;
      case 'swingSweet':
        this.controls.now(e.hand, true);
        break;
      case 'lineReleased':
        this.controls.now(e.hand, false);
        if (!e.perfect) break;
        this.controls.perfect(e.hand);
        this.edge.animate?.([{ opacity: this.reduced ? 0.5 : 1 }, { opacity: 0 }], { duration: 650, easing: 'ease-out' });
        break;
      case 'ringMissed':
        this.objective.late();
        this.shouts.shout(`+${e.penalty} s`, 'bad');
        break;
      case 'chainBanked':
        this.bank(e.fans);
        break;
      case 'chainLost':
        this.chain.lose();
        break;
      default:
        break;
    }
  }

  /** Flash a hand straight from raw input, before the simulation has run (optional). */
  press(hand: Hand): void {
    if (this.visible) this.controls.press(hand);
  }

  /** The chain pays into the bar: from the middle of the top row to the plate at its end. */
  private bank(fans: number): void {
    const u = this.size.h > 0 ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 10 : 10;
    const from = this.size.w / 2 + 2.6 * u;
    const to = this.size.w - Math.max(this.size.insets.right, 0.4 * u) - 16 * u;
    this.chain.bank(fans, to - from, 0.4 * u, () => this.cluster.gulp());
  }

  /** Forget every cached value, so the next update rewrites everything. */
  invalidate(): void {
    this.cluster.invalidate();
  }

  /** Whatever the story put here goes away. */
  clearStory(): void {
    this.setObjective(null);
    this.setPrompt(null);
    this.waypoints.set([], 0);
    this.shouts.clear();
  }

  shout(text: string, tone?: ShoutTone): void {
    this.shouts.shout(text, tone);
  }
}

/** What a course's own counts are called on the card. */
const MODE_TEXT: Record<string, string> = {
  gates: 'Round the planet, gate by gate',
  perfect: 'Let go at just the right moment',
  streak: 'Let go at just the right moment',
  rings: 'Through every ring',
  flow: 'Keep the bulbs lit',
};

/** Copy the HUD data the app gave, so the HUD and the pause screen can read it later. */
function copyInfo(src: HudInfo, dst: HudInfo): void {
  const { stats, target } = dst;
  Object.assign(stats, src.stats);
  Object.assign(target, src.target);
  Object.assign(dst, src);
  dst.stats = stats;
  dst.target = target;
}
