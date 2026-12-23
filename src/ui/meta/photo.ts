/**
 * Photo mode (VISION §5): the screen is the finder of a camera. What is inside the dark edges is the
 * picture, everything on it can be sent away with a tap, a finger walks round the car, five tools say
 * what the picture should look like, and the big button takes it: a flash, and a hand passes you the print.
 *
 * The app owns the camera and the state: every change goes there and comes back through `show`.
 */
import type { CueId } from '../../contracts/game';
import type { PhotoState } from '../../contracts/meta';
import { gloveSvg } from '../art/glove';
import { art } from '../art/menuArt';
import { CAMERA, FILTER_NAMES, FRAME_NAMES, HOURS, POSES, PRINTS } from '../copy/photo';
import { FINE } from '../copy/fine';
import { blocking, button, h } from '../dom';
import { icon } from '../icons';
import { bake, ease, play, ring, span } from '../motion';
import { drawPhotoFrame, PHOTO_INFO, type PhotoInfo } from '../photo/frames';
import { DIAL_KEYS, DIALS, finder, type DialKey, type Patch } from '../photo/dials';
import { goneSvg, poseSvg } from '../photo/poses';
import { Ruler } from '../photo/ruler';
import { drawSample, TOOL_ART, type Tool } from '../photo/scene';
import { backButton } from '../screens/parts';

export interface PhotoHooks {
  change(patch: Patch): void;
  move(dx: number, dy: number, pan: boolean, zoom: number): void;
  take(): Promise<Blob | null>;
  cue(id: CueId, strength: number): void;
  tap(): void;
  reduced(): boolean;
  /** The player is using keys or a pad. */
  keys(): boolean;
  point(): void;
  /** Something was put over the finder, or taken off it: the keys go with it. */
  sync(): void;
  toast(text: string): void;
}

const TOOLS = Object.keys(TOOL_ART) as Tool[];
/** A finger that moves less than this has only touched (px). */
const SLOP = 8;
/** Samples are drawn this big (px): twice what they are shown at. */
const SAMPLE = { w: 208, h: 117 };
/** When things happen after the button (s): the print comes out, and it has developed. */
const T = { print: 0.3, land: 0.62, develop: 1.15 };

interface Option {
  key: 'filter' | 'frame' | 'gesture' | 'timeOfDay';
  id: string;
  el: HTMLElement;
  paint?: (ctx: CanvasRenderingContext2D) => void;
}

export class PhotoScreen {
  readonly el: HTMLElement;
  private readonly pad = h('div', { class: 'ph__pad' });
  private readonly mattes = [h('i', { class: 'ph__matte' }), h('i', { class: 'ph__matte' })];
  private readonly overlay = h('canvas', { class: 'ph__frame' });
  private readonly marks = h('div', { class: 'ph__finder' }, h('i', null), h('i', null), h('i', null), h('i', null));
  private readonly level = h('div', { class: 'ph__level' }, h('i', null));
  private readonly tools = h('div', { class: 'ph__tools', role: 'tablist' });
  private readonly tray = h('div', { class: 'ph__tray' });
  private readonly hint = h('p', { class: 'ph__hint' });
  private readonly flash = h('i', { class: 'ph__flash' });
  private readonly result: HTMLElement;

  private state: PhotoState | null = null;
  private info: PhotoInfo = PHOTO_INFO;
  private tool: Tool | null = null;
  private readonly trays = new Map<Tool, HTMLElement>();
  private options: Option[] = [];
  private readonly chips = new Map<DialKey, HTMLElement>();
  private ruler: Ruler | null = null;
  private dial: DialKey = 'fov';
  /** What the samples were last drawn for. */
  private sampled = '';
  private framed = '';

  private readonly fingers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private when = 0;
  private readonly fling = { x: 0, y: 0 };
  private readonly down = new Set<string>();
  private frame = 0;
  private last = 0;
  private timers: number[] = [];
  private busy = false;
  /** Which picture is being waited for: one that was put away before it was ready is not shown after all. */
  private shot = 0;
  private print: { url: string; blob: Blob } | null = null;
  private count = 0;
  private readonly refit = () => this.fit();
  private readonly onKey = (e: KeyboardEvent) => this.key(e);
  private readonly onKeyUp = (e: KeyboardEvent) => void this.down.delete(e.code);

  constructor(private readonly hooks: PhotoHooks) {
    for (const t of TOOLS) {
      const pic = h('span', { class: 'ph__pic' });
      pic.innerHTML = art(TOOL_ART[t](), { ink: 5 });
      this.tools.append(blocking(h('button', { type: 'button', class: 'ph__tool ps-press', role: 'tab', 'aria-selected': 'false', 'data-action': 'photo-tool', 'data-id': t }, pic, h('span', null, CAMERA.tools[t]))));
    }
    const step = (way: 'prev' | 'next') => blocking(h('button', { type: 'button', class: 'sr', tabindex: '-1', 'aria-hidden': 'true', 'data-action': 'photo-step', 'data-page': way }));
    const shutter = blocking(h('button', { type: 'button', class: 'ph__shutter ps-press', 'data-action': 'photo-take', 'data-default': true, 'aria-label': CAMERA.take }, h('i', null)));
    this.result = blocking(h('div', { class: 'ph__result', role: 'dialog', 'aria-label': 'The picture' }));
    this.el = blocking(
      h(
        'section',
        { class: 'ps-screen ph', 'data-screen': 'photo', role: 'dialog', 'aria-label': 'Photo mode' },
        this.pad,
        ...this.mattes,
        this.overlay,
        this.marks,
        this.level,
        h('div', { class: 'ph__chrome' }, backButton(), this.tools, this.tray, shutter, h('p', { class: 'ph__small' }, FINE.photo), step('prev'), step('next')),
        this.hint,
        this.flash,
        this.result,
      ),
    );
    this.gestures();
  }

  get open(): boolean {
    return this.state !== null;
  }

  /** What has the keys. */
  get layer(): HTMLElement {
    return this.result.classList.contains('is-on') ? this.result : this.el;
  }

  /** Every change comes back through here: only what is different is touched. */
  show(state: PhotoState, info?: PhotoInfo): void {
    const first = this.state === null;
    this.state = { ...state };
    if (info) this.info = info;
    if (first) this.enter();
    this.paint();
  }

  leave(): void {
    if (!this.state) return;
    this.state = null;
    this.stop();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    window.removeEventListener('resize', this.refit);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    this.fingers.clear();
    this.down.clear();
    this.busy = false;
    this.bin();
    // Kept until it is off the screen, then the memory is given back.
    this.timers.push(
      window.setTimeout(() => {
        this.overlay.width = this.overlay.height = 0;
        this.framed = '';
      }, 400),
    );
  }

  /** Back: the print first, then whatever was sent away, and only then the camera. */
  escape(): boolean {
    if (this.result.classList.contains('is-on')) {
      this.hooks.tap();
      this.again();
      return true;
    }
    if (this.el.classList.contains('is-bare')) {
      this.bare(false);
      return true;
    }
    return false;
  }

  handle(action: string, el: HTMLElement): boolean {
    if (!this.state || !action.startsWith('photo-')) return false;
    const id = el.dataset.id ?? '';
    if (action === 'photo-tool') {
      this.hooks.tap();
      this.reach(this.tool === id ? null : (id as Tool));
    } else if (action === 'photo-step') {
      this.hooks.tap();
      const i = this.tool ? TOOLS.indexOf(this.tool) : el.dataset.page === 'next' ? -1 : TOOLS.length;
      this.reach(TOOLS[(i + (el.dataset.page === 'next' ? 1 : TOOLS.length - 1)) % TOOLS.length]);
      if (this.hooks.keys()) this.tools.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
      this.hooks.point();
    } else if (action === 'photo-dial') {
      this.hooks.tap();
      if (this.dial === id) this.ruler?.home();
      else this.ring(id as DialKey);
    } else if (action === 'photo-pick') this.pick(el, true);
    else if (action === 'photo-take') void this.take();
    else if (action === 'photo-save') this.save(el);
    else if (action === 'photo-share') void this.share();
    else if (action === 'photo-again') {
      this.hooks.tap();
      this.again();
    } else return false;
    return true;
  }

  // ------------------------------------------------------------------------------------ Coming in

  private enter(): void {
    this.stop();
    this.fit();
    window.addEventListener('resize', this.refit);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    this.bare(false);
    this.reach(null);
    this.result.classList.remove('is-on');
    this.fling.x = this.fling.y = 0;
    this.hint.textContent = this.hooks.keys() ? (pads().length ? CAMERA.pad : CAMERA.keys) : matchMedia('(pointer: coarse)').matches ? CAMERA.touch : CAMERA.mouse;
    this.hint.classList.add('is-on');
    this.timers.push(window.setTimeout(() => this.hint.classList.remove('is-on'), 6500));
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.run);
  }

  /** Where the picture is on the screen. */
  private fit(): void {
    const W = this.el.clientWidth || window.innerWidth;
    const H = this.el.clientHeight || window.innerHeight;
    const f = finder(W, H);
    const put = (el: HTMLElement, x: number, y: number, w: number, hh: number) => {
      el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${hh}px`;
    };
    if (f.x > 0.5) {
      put(this.mattes[0], 0, 0, f.x, H);
      put(this.mattes[1], W - f.x, 0, f.x, H);
    } else {
      put(this.mattes[0], 0, 0, W, f.y);
      put(this.mattes[1], 0, H - f.y, W, f.y);
    }
    for (const el of [this.overlay, this.marks]) put(el, f.x, f.y, f.w, f.h);
    this.el.dataset.matte = f.x > 0.5 ? 'sides' : f.y > 0.5 ? 'ends' : 'none';
    this.framed = '';
    if (this.state) this.paintFrame(this.state);
  }

  // ------------------------------------------------------------------------------- What is shown

  private paint(): void {
    const s = this.state;
    if (!s) return;
    this.paintFrame(s);
    for (const o of this.options) {
      const on = o.key === 'gesture' ? (s.hideHero ? o.id === 'gone' : o.id === (s.gesture ?? 'none')) : s[o.key] === o.id;
      if (o.el.getAttribute('aria-pressed') !== String(on)) o.el.setAttribute('aria-pressed', String(on));
    }
    for (const [key, el] of this.chips) {
      const text = DIALS[key].read(s[key]);
      const value = el.lastElementChild!;
      if (value.textContent !== text) value.textContent = text;
    }
    this.ruler?.value(s[this.dial]);
    this.level.style.transform = `rotate(${(-s.roll).toFixed(2)}deg)`;
    this.level.classList.toggle('is-level', Math.abs(s.roll) < 0.3);
    this.samples();
  }

  private paintFrame(s: PhotoState): void {
    const want = `${s.frame} ${this.info.title} ${this.info.line} ${this.info.date}`;
    if (want === this.framed) return;
    this.framed = want;
    const c = this.overlay;
    const k = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * k);
    const hh = Math.round(c.clientHeight * k);
    if (s.frame === 'none' || w === 0) {
      c.width = c.height = 0;
      return;
    }
    c.width = w;
    c.height = hh;
    const ctx = c.getContext('2d');
    if (ctx) drawPhotoFrame(ctx, w, hh, s.frame, this.info);
    if (!this.hooks.reduced()) play(c, [{ transform: 'scale(1.05)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], 260, 'cubic-bezier(.2,.85,.25,1)');
  }

  /** The samples show what they would do to the picture as it is now: other hour, other samples. */
  private samples(): void {
    const s = this.state;
    if (!s || !this.tool) return;
    const want = `${this.tool} ${s.timeOfDay} ${this.tool === 'filter' ? '' : s.filter}`;
    if (want === this.sampled) return;
    const list = this.options.filter((o) => o.paint && this.trays.get(this.tool!)?.contains(o.el));
    if (!list.length) return;
    this.sampled = want;
    for (const o of list) {
      const c = o.el.querySelector('canvas')!;
      c.width = SAMPLE.w;
      c.height = SAMPLE.h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) o.paint!(ctx);
    }
  }

  // ------------------------------------------------------------------------------------- Tools

  private reach(tool: Tool | null): void {
    this.tool = tool;
    this.el.dataset.tool = tool ?? '';
    for (const b of this.tools.children) b.setAttribute('aria-selected', String((b as HTMLElement).dataset.id === tool));
    if (tool && !this.trays.has(tool)) {
      const el = this.build(tool);
      this.trays.set(tool, el);
      this.tray.append(el);
    }
    for (const [t, el] of this.trays) el.hidden = t !== tool;
    if (!tool) return;
    this.sampled = '';
    this.paint();
    const el = this.trays.get(tool)!;
    const on = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (on && tool !== 'lens') el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
    if (this.hooks.reduced()) return;
    // Dealt out like cards, from where the thumb is.
    const items = tool === 'lens' ? [...el.children] : [...el.children].filter((c) => (c as HTMLElement).offsetLeft + (c as HTMLElement).offsetWidth > el.scrollLeft && (c as HTMLElement).offsetLeft < el.scrollLeft + el.clientWidth);
    items.forEach((c, i) => play(c, [{ transform: 'translateY(9rem) rotate(7deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], 300, 'cubic-bezier(.3,1.45,.5,1)', 'backwards', i * 26));
  }

  private build(tool: Tool): HTMLElement {
    if (tool === 'lens') return this.buildLens();
    const el = h('div', { class: `ph__strip ph__strip--${tool}` });
    const add = (key: Option['key'], id: string, name: string, pic: HTMLElement, paint?: Option['paint']) => {
      const b = blocking(h('button', { type: 'button', class: `ph__card ps-press`, 'aria-pressed': 'false', 'data-action': 'photo-pick', 'data-key': key, 'data-id': id }, pic, h('span', null, name)));
      this.options.push({ key, id, el: b, paint });
      el.append(b);
    };
    const sample = () => h('canvas', { 'aria-hidden': 'true' });
    const drawn = (markup: string) => {
      const p = h('i', { class: 'ph__pose' });
      p.innerHTML = markup;
      return p;
    };
    const hour = () => this.state?.timeOfDay ?? 'day';
    const filter = () => this.state?.filter ?? 'none';
    const { w, h: hh } = SAMPLE;
    if (tool === 'filter') for (const [id, name] of Object.entries(FILTER_NAMES)) add('filter', id, name, sample(), (ctx) => drawSample(ctx, w, hh, hour(), id as PhotoState['filter']));
    else if (tool === 'time') for (const o of HOURS) add('timeOfDay', o.id, o.name, sample(), (ctx) => drawSample(ctx, w, hh, o.id, filter()));
    else if (tool === 'frame') {
      for (const [id, name] of Object.entries(FRAME_NAMES)) {
        add('frame', id, name, sample(), (ctx) => {
          drawSample(ctx, w, hh, hour(), filter());
          drawPhotoFrame(ctx, w, hh, id as PhotoState['frame'], this.info);
        });
      }
    } else {
      for (const p of POSES) add('gesture', p.id ?? 'none', p.name, drawn(poseSvg(p.id)));
      add('gesture', 'gone', CAMERA.gone, drawn(goneSvg()));
    }
    // With keys the choice follows the focus, and coming back to the row comes back to the choice.
    el.addEventListener('focusin', (e) => {
      const to = (e.target as Element).closest<HTMLElement>('.ph__card');
      if (!to || !this.hooks.keys()) return;
      const from = e.relatedTarget as Node | null;
      const on = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (on && on !== to && !(from && el.contains(from))) {
        on.focus({ preventScroll: true });
        on.scrollIntoView({ block: 'nearest', inline: 'center' });
      } else if (on !== to) this.pick(to, false);
    });
    return el;
  }

  private buildLens(): HTMLElement {
    const row = h('div', { class: 'ph__dials' });
    for (const key of DIAL_KEYS) {
      const chip = blocking(h('button', { type: 'button', class: 'ph__dial ps-press', 'aria-pressed': 'false', 'data-action': 'photo-dial', 'data-id': key }, h('span', null, DIALS[key].name), h('b', null, '')));
      this.chips.set(key, chip);
      row.append(chip);
    }
    this.ruler = new Ruler({
      change: (v, live) => {
        const { state } = this;
        if (!state || (live && state[this.dial] === v)) return;
        state[this.dial] = v;
        this.hooks.change({ [this.dial]: v });
      },
      tick: (home) => this.hooks.cue('timerTick', home ? 0.5 : 0.22),
    });
    blocking(this.ruler.el);
    const el = h('div', { class: 'ph__lens' }, row, this.ruler.el);
    this.ring(this.dial);
    return el;
  }

  /** Another ring of the lens under the finger. */
  private ring(key: DialKey): void {
    this.dial = key;
    this.el.dataset.dial = key;
    for (const [k, el] of this.chips) el.setAttribute('aria-pressed', String(k === key));
    if (this.state) this.ruler?.use(DIALS[key], this.state[key]);
  }

  private pick(el: HTMLElement, tapped: boolean): void {
    const s = this.state;
    const { key, id } = el.dataset;
    if (!s || !key || !id) return;
    if (tapped) this.hooks.tap();
    if (tapped && !this.hooks.reduced()) play(el, [{ transform: 'scale(.9) rotate(-3deg)' }, { transform: 'scale(1.08) rotate(3deg)' }, { transform: 'none' }], 280, 'ease-out');
    let patch: Patch;
    if (key !== 'gesture') patch = { [key]: id };
    else if (id === 'gone') patch = { hideHero: true };
    else patch = { gesture: id === 'none' ? null : (id as PhotoState['gesture']), hideHero: false };
    Object.assign(s, patch);
    this.paint();
    this.hooks.change(patch);
    const row = el.parentElement!;
    const by = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2 - row.scrollLeft;
    if (Math.abs(by) > row.clientWidth * 0.28) row.scrollBy({ left: by, behavior: this.hooks.reduced() ? 'auto' : 'smooth' });
  }

  private bare(on: boolean): void {
    this.el.classList.toggle('is-bare', on);
    if (on) this.hint.classList.remove('is-on');
  }

  // ---------------------------------------------------------------------------- Walking round it

  private gestures(): void {
    const { pad } = this;
    pad.addEventListener('pointerdown', (e) => {
      if (this.fingers.size === 0) {
        this.moved = 0;
        this.when = e.timeStamp;
      }
      this.fling.x = this.fling.y = 0;
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        pad.setPointerCapture(e.pointerId);
      } catch {
        // A synthetic pointer.
      }
    });
    pad.addEventListener('pointermove', (e) => {
      const f = this.fingers.get(e.pointerId);
      if (!f) return;
      const dx = e.clientX - f.x;
      const dy = e.clientY - f.y;
      const others = [...this.fingers.entries()].filter(([id]) => id !== e.pointerId);
      const before = this.moved;
      this.moved += Math.hypot(dx, dy);
      if (others.length) {
        const o = others[0][1];
        const was = Math.hypot(f.x - o.x, f.y - o.y);
        f.x = e.clientX;
        f.y = e.clientY;
        const now = Math.hypot(f.x - o.x, f.y - o.y);
        // Each finger moves the middle by half of what it does.
        this.hooks.move(dx / 2, dy / 2, true, was > 8 ? now / was : 1);
        return;
      }
      if (this.moved < SLOP) return;
      f.x = e.clientX;
      f.y = e.clientY;
      if (before < SLOP) this.hint.classList.remove('is-on');
      const pan = e.shiftKey || (e.buttons & 6) !== 0;
      this.hooks.move(dx, dy, pan, 1);
      const dt = Math.max(1, e.timeStamp - this.when) / 1000;
      this.when = e.timeStamp;
      this.fling.x = pan ? 0 : this.fling.x * 0.6 + (dx / Math.max(dt, 0.008)) * 0.4;
      this.fling.y = pan ? 0 : this.fling.y * 0.6 + (dy / Math.max(dt, 0.008)) * 0.4;
    });
    const up = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId)) return;
      if (e.timeStamp - this.when > 70 || this.fingers.size) this.fling.x = this.fling.y = 0;
      if (this.fingers.size === 0 && this.moved < SLOP && e.type === 'pointerup' && !this.busy) {
        this.hooks.tap();
        this.bare(!this.el.classList.contains('is-bare'));
      }
    };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
    pad.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        this.hooks.move(0, 0, false, Math.exp(-px * (e.ctrlKey ? 0.012 : 0.0016)));
      },
      { passive: false },
    );
  }

  private key(e: KeyboardEvent): void {
    if (this.result.classList.contains('is-on') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(Key[WASDQE]|Equal|Minus|NumpadAdd|NumpadSubtract)$/.test(e.code)) {
      this.down.add(e.code);
      e.preventDefault();
    }
  }

  /** Every frame while it is open: what is still turning, held keys, the sticks of a pad. */
  private readonly run = (now: number): void => {
    this.frame = requestAnimationFrame(this.run);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.ruler?.step(dt);
    if (this.fingers.size === 0 && (this.fling.x || this.fling.y)) {
      this.hooks.move(this.fling.x * dt, this.fling.y * dt, false, 1);
      const k = Math.exp(-5 * dt);
      this.fling.x *= k;
      this.fling.y *= k;
      if (Math.hypot(this.fling.x, this.fling.y) < 12) this.fling.x = this.fling.y = 0;
    }
    let x = 0;
    let y = 0;
    let z = 0;
    const held = (...codes: string[]) => (codes.some((c) => this.down.has(c)) ? 1 : 0);
    if (this.down.size) {
      x = held('KeyA') - held('KeyD');
      y = held('KeyW') - held('KeyS');
      z = held('Equal', 'NumpadAdd', 'KeyE') - held('Minus', 'NumpadSubtract', 'KeyQ');
    }
    for (const p of pads()) {
      const dead = (v = 0) => (Math.abs(v) > 0.16 ? v : 0);
      x -= dead(p.axes[2]);
      y -= dead(p.axes[3]);
      z += (p.buttons[7]?.value ?? 0) - (p.buttons[6]?.value ?? 0);
    }
    if ((x || y || z) && !this.result.classList.contains('is-on')) {
      this.hint.classList.remove('is-on');
      this.hooks.move(x * 420 * dt, y * 320 * dt, false, Math.exp(z * 1.5 * dt));
    }
  };

  // ---------------------------------------------------------------------------------- The picture

  private async take(): Promise<void> {
    if (this.busy || !this.state) return;
    this.busy = true;
    this.hint.classList.remove('is-on');
    this.hooks.cue('camera', 1);
    const calm = this.hooks.reduced();
    this.el.classList.add('is-taking');
    play(this.flash, calm ? [{ opacity: 0.35 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 0.85, offset: 0.12 }, { opacity: 0 }], calm ? 260 : 620, 'ease-out');
    const picture = this.lay(calm);
    const shot = ++this.shot;
    let blob: Blob | null = null;
    try {
      blob = await this.hooks.take();
    } catch {
      // As good as no picture: said below.
    }
    if (!this.state || shot !== this.shot) return;
    if (!blob) {
      this.again();
      this.hooks.toast(CAMERA.blank);
      return;
    }
    this.bin();
    this.print = { blob, url: URL.createObjectURL(blob) };
    picture.src = this.print.url;
    await picture.decode?.().catch(() => undefined);
    if (!this.state || shot !== this.shot) return;
    this.develop(calm);
  }

  /** The print, still dark, and the hand that brings it. */
  private lay(calm: boolean): HTMLImageElement {
    const img = h('img', { alt: 'The picture you took', draggable: 'false' });
    const hand = h('div', { class: 'ph__hand' });
    hand.innerHTML = `<div><i></i>${gloveSvg('grab', { ink: 4.6 })}</div>`;
    const sheet = h('div', { class: 'ph__print' }, h('div', { class: 'ph__film' }, img, h('i', { class: 'ph__milk' }), h('i', { class: 'ph__fog' })), h('p', null, PRINTS[this.count++ % PRINTS.length]), hand);
    const acts = h('div', { class: 'ph__acts' });
    this.result.replaceChildren(h('i', { class: 'ph__dark' }), sheet, acts);
    this.result.classList.remove('is-ready');
    this.result.classList.add('is-on');
    const at = Math.max(0, T.print * 1000 - 40);
    this.timers.push(window.setTimeout(() => this.hooks.cue('paperShuffle', 0.8), at));
    if (calm) play(sheet, [{ opacity: 0 }, { opacity: 1 }], 220, 'linear', 'backwards', at);
    else {
      bake(sheet, (t, p) => {
        const u = span(t, T.print, T.land);
        p.x = -78 * (1 - ease.out3(u)) + ring(t, T.land - 0.06, 1.6, 3.2, 6);
        p.y = 9 * (1 - ease.out2(u));
        p.r = -26 * (1 - ease.out2(u)) - 2.2 * u + ring(t, T.land - 0.05, 4.2, 2.3, 4.2);
      }, 2, { unit: 'rem' });
    }
    return img;
  }

  /** Light does its work, and then there is something to do with it. */
  private develop(calm: boolean): void {
    const { result } = this;
    const fade = (sel: string, from: number, ms: number, wait: number) => {
      const el = result.querySelector<HTMLElement>(sel);
      if (el) play(el, [{ opacity: from }, { opacity: 0 }], ms, 'ease-in-out', 'both', wait);
    };
    const wait = calm ? 200 : 420;
    fade('.ph__fog', 1, calm ? 200 : 700, wait);
    fade('.ph__milk', 0.92, calm ? 200 : 1200, wait + (calm ? 0 : 260));
    const file = this.file();
    const can = file !== null && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) === true;
    const acts = result.querySelector('.ph__acts')!;
    acts.replaceChildren(
      ...(can ? [button('photo-share', CAMERA.share, { variant: 'coral big' })] : []),
      button('photo-save', CAMERA.save, { variant: can ? 'white' : 'coral big' }),
      button('photo-again', CAMERA.again, { variant: 'teal' }),
    );
    acts.firstElementChild?.setAttribute('data-default', '');
    this.timers.push(
      window.setTimeout(() => {
        result.classList.add('is-ready');
        this.hooks.sync();
      }, calm ? 200 : Math.max(0, T.develop * 1000 - 300)),
    );
  }

  private file(): File | null {
    const { print } = this;
    if (!print || typeof File !== 'function') return null;
    return new File([print.blob], `${CAMERA.file}.${print.blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: print.blob.type || 'image/jpeg' });
  }

  private save(el: HTMLElement): void {
    const { print } = this;
    if (!print) return;
    const a = h('a', { href: print.url, download: `${CAMERA.file}.${print.blob.type === 'image/png' ? 'png' : 'jpg'}` });
    a.click();
    this.hooks.cue('stamp', 0.7);
    el.replaceChildren(icon('check'), h('span', { class: 'ps-btn__label' }, CAMERA.saved));
    if (!this.hooks.reduced()) play(el, [{ transform: 'scale(1.18) rotate(-4deg)' }, { transform: 'none' }], 320, 'cubic-bezier(.3,1.7,.5,1)');
  }

  private async share(): Promise<void> {
    const file = this.file();
    if (!file) return;
    this.hooks.tap();
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      // Changing one's mind is not an error.
      if ((e as Error)?.name !== 'AbortError') this.hooks.toast(CAMERA.alone);
    }
  }

  /** Back to the finder: the print goes on the pile. */
  private again(): void {
    const { result } = this;
    this.busy = false;
    this.shot++;
    this.el.classList.remove('is-taking');
    if (!result.classList.contains('is-on')) return;
    const sheet = result.querySelector<HTMLElement>('.ph__print');
    result.classList.remove('is-on', 'is-ready');
    if (sheet && !this.hooks.reduced()) {
      const now = getComputedStyle(sheet).transform;
      for (const a of sheet.getAnimations?.() ?? []) a.cancel();
      play(sheet, [{ transform: now }, { transform: 'translate(-30rem,-46rem) rotate(-38deg)' }], 300, 'cubic-bezier(.5,0,.9,.5)', 'forwards');
    }
    this.hooks.sync();
    this.timers.push(
      window.setTimeout(() => {
        if (result.classList.contains('is-on')) return;
        result.replaceChildren();
        this.bin();
      }, 320),
    );
  }

  private bin(): void {
    if (this.print) URL.revokeObjectURL(this.print.url);
    this.print = null;
  }

  private stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.length = 0;
  }
}

function pads(): Gamepad[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  return navigator.getGamepads().filter((p): p is Gamepad => p?.connected === true);
}
