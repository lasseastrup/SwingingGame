/**
 * Whoever is speaking, along the bottom between the thumbs. One strip that dresses for the channel:
 * the car's own radio for a call, a light plate for somebody on the pavement, a loud one for the
 * Director, a dignified one for the Announcer. It knows nothing about voices: it is told the line, how
 * loud it is this frame, and when the phone rings.
 */
import type { SpeakerId, SubtitleView, VoiceChannel } from '../../contracts/story';
import { CALLING, STILL_THERE } from '../copy/calls';
import { h, text } from '../dom';
import { balance, measureType } from '../fit';
import { bake, clamp01, kick, release, ring, sample, span, ease, type Baked } from '../motion';
import { draw, svg } from '../art/ink';
import { phone } from '../art/props';
import { Face } from './face';

export interface DialogueHooks {
  /** What the cast says is to be written (a setting). */
  written(): boolean;
  reduced(): boolean;
  /** The strip has come up along the bottom, or gone: which is a moment after the last word, not with it. */
  talking(on: boolean): void;
}

const WORD = sample((t, p) => {
  const u = clamp01(t / 0.09);
  p.o = u;
  p.y = 0.5 * (1 - ease.out2(u)) - ring(t, 0.05, 0.12, 4, 14);
  p.sx = p.sy = 0.86 + 0.14 * ease.back(clamp01(t / 0.2), 2.4);
}, 0.3);
const NOD = sample((t, p) => {
  p.sy = 1 + release(t, 0, -0.1, 4.2, 9);
  p.sx = 1 - release(t, 0, -0.07, 4.2, 9);
}, 0.5);
/** Out and in again as somebody else. */
const TURN_OUT: Baked = sample((t, p) => void (p.sx = 1 - ease.in2(t / 0.09)), 0.09);
const TURN_IN: Baked = sample((t, p) => void (p.sx = Math.max(0.02, 1 - release(t, 0, 1, 2.6, 9))), 0.5);
/** Brr-brr. */
const RING: Baked = sample((t, p) => {
  const on = t < 0.36 || (t > 0.52 && t < 0.9);
  if (!on) return;
  p.r = 9 * Math.sin(t * 74);
  p.x = 0.1 * Math.sin(t * 61);
}, 1.9);
const RATTLE: Baked = sample((t, p) => {
  if (!(t < 0.36 || (t > 0.52 && t < 0.9))) return;
  p.x = 0.09 * Math.sin(t * 83);
  p.y = 0.05 * Math.sin(t * 67);
  p.r = 0.5 * Math.sin(t * 71);
}, 1.9);

/** Picking up: a crackle that jumps about and thins out, while the needle finds the voice. */
const CRACKLE: Baked = sample((t, p) => {
  const n = Math.floor(t * 30);
  p.o = clamp01(1 - t / 0.42) * (n % 3 === 1 ? 0.35 : 1);
  p.y = ((n * 7) % 5) * 0.31 - 0.62;
  p.x = n % 4 === 2 ? 0.3 : 0;
}, 0.42);
const TUNE: Baked = sample((t, p) => void (p.x = -9 * (1 - ease.out3(span(t, 0, 0.22))) + ring(t, 0.18, 1.5, 3.4, 7)), 0.8);

/** Lines a voice may take up, and from how many characters on it is set smaller. */
const MAX_LINES = 3;
const LONG = 52;

/** A line in words, with *these* leaning. */
export function words(line: string): { word: string; lean: boolean }[] {
  let lean = false;
  const out: { word: string; lean: boolean }[] = [];
  for (const raw of line.split(/\s+/)) {
    if (!raw) continue;
    if (raw.startsWith('*')) lean = true;
    out.push({ word: raw.replaceAll('*', ''), lean });
    if (raw.replace(/[.,!?…]+$/, '').endsWith('*')) lean = false;
  }
  return out;
}

export class Dialogue {
  readonly el: HTMLElement;
  private readonly mover: HTMLElement;
  private readonly shaker: HTMLElement;
  private readonly face = new Face();
  private readonly faceBox: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly name = text('');
  private readonly textEl: HTMLElement;
  private readonly lamp: HTMLElement;
  private readonly handset: HTMLElement;
  private readonly aerial: HTMLElement;
  private readonly crackle = h('i', { class: 'dl__static' });
  private readonly needle = h('i', { class: 'dl__needle' });

  private line: SubtitleView | null = null;
  /** Whose face it is, or is about to be: whoever skips a scene is quicker than the turn of a head. */
  private who: SpeakerId | null = null;
  private turning = 0;
  private caller: SpeakerId | null = null;
  private connected = false;
  private on = false;
  private mode: VoiceChannel | null = null;
  private written = '';
  private idle = 0;
  private ringer = 0;
  private waits = 0;
  private lampStep = -1;
  private loud = 0;
  /** Room for the plate (px), and the interface's rem. */
  private room = 400;
  private rem = 10;

  constructor(private readonly hooks: DialogueHooks) {
    this.faceBox = h('div', { class: 'dl__face' }, this.face.el);
    this.tag = h('div', { class: 'dl__name' }, h('span', null, this.name));
    this.textEl = h('p', { class: 'dl__text' });
    this.lamp = h('i', { class: 'dl__lamp' }, h('i'));
    this.handset = h('div', { class: 'dl__phone' });
    this.handset.innerHTML = svg(draw(phone(), { ink: 4.6 }), '-6 -6 112 112');
    this.aerial = h('i', { class: 'dl__aerial' });
    const scale = h('div', { class: 'dl__scale', 'aria-hidden': 'true' }, this.needle);
    this.shaker = h(
      'div',
      { class: 'dl__box' },
      this.aerial,
      h('div', { class: 'dl__plate' }),
      h('div', { class: 'dl__screen' }, this.textEl, this.crackle),
      scale,
      h('div', { class: 'dl__side' }, this.lamp, h('i', { class: 'dl__knob' }), this.handset),
      this.faceBox,
      this.tag,
    );
    this.mover = h('div', { class: 'dl__move' }, this.shaker);
    this.el = h('div', { class: 'dl', 'data-channel': 'world', role: 'status' }, this.mover);
  }

  /** `left` and `right` belong to the thumbs (px); `rem` in px. */
  layout(width: number, left: number, right: number, rem: number): void {
    this.el.style.left = `${left.toFixed(0)}px`;
    this.el.style.right = `${right.toFixed(0)}px`;
    this.room = Math.max(200, width - left - right);
    this.el.style.setProperty('--room', `${this.room.toFixed(0)}px`);
    this.rem = rem;
  }

  get speaking(): boolean {
    return this.on;
  }

  subtitle(line: SubtitleView | null): void {
    this.line = line;
    clearTimeout(this.idle);
    if (line?.channel === 'radio') this.connected = true;
    // Between two lines nothing leaves: the next one is usually on its way.
    if (line) this.render();
    else this.idle = window.setTimeout(() => this.render(), 260);
  }

  call(from: SpeakerId | null): void {
    if (from === this.caller) return;
    this.caller = from;
    this.connected = false;
    clearTimeout(this.idle);
    this.render();
  }

  /** Every frame. */
  voiceLevel(level: number): void {
    // Quick to open, slower to close, as mouths are.
    this.loud = level > this.loud ? level : Math.max(level, this.loud - 0.12);
    this.face.level(this.loud);
    const s = Math.round(clamp01(this.loud) * 8);
    if (s === this.lampStep || this.mode !== 'radio') return;
    this.lampStep = s;
    this.lamp.style.setProperty('--on', (0.25 + 0.75 * (s / 8)).toFixed(2));
  }

  clear(): void {
    this.line = null;
    this.caller = null;
    this.connected = false;
    clearTimeout(this.idle);
    this.render();
  }

  // -------------------------------------------------------------------------------------------

  private render(): void {
    const { line, caller } = this;
    const written = this.hooks.written();
    const mode: VoiceChannel | null = line ? (written || line.channel === 'radio' ? line.channel : null) : caller ? 'radio' : null;
    const ringing = !line && caller !== null && !this.connected;
    if (mode === null) {
      this.leave();
      return;
    }
    const who = line?.speaker ?? caller!;
    const fresh = !this.on || mode !== this.mode;
    const other = who !== this.who;
    this.who = who;
    this.mode = mode;
    this.el.dataset.channel = mode;
    this.el.classList.toggle('is-ringing', ringing);
    // On the phone and nobody talking: what was said last stays, dimmed.
    this.el.classList.toggle('is-quiet', !line && !ringing);
    if (fresh || other) {
      clearTimeout(this.turning);
      if (!fresh && !this.hooks.reduced()) {
        kick(this.faceBox, TURN_OUT);
        this.turning = window.setTimeout(() => {
          this.setFace(who);
          kick(this.faceBox, TURN_IN);
        }, 80);
      } else this.setFace(who);
    }
    if (ringing) {
      this.name.data = CALLING[who]?.name ?? who;
      this.write(CALLING[who]?.about ?? 'is calling', false);
    } else if (line) {
      this.name.data = line.name;
      this.write(written ? line.text : '…', !fresh || !this.on);
      if (!fresh && !other && !this.hooks.reduced()) kick(this.faceBox, NOD);
    } else if (fresh || other) {
      // Somebody else had the strip for a moment. Whoever is on the phone is still there.
      this.name.data = CALLING[who]?.name ?? who;
      this.write(STILL_THERE[this.waits++ % STILL_THERE.length], false);
    }
    if (fresh) this.enter(mode);
    if (line && mode === 'radio' && (fresh || this.ringer !== 0) && !this.hooks.reduced()) {
      kick(this.crackle, CRACKLE);
      kick(this.needle, TUNE);
    }
    this.ringing(ringing);
  }

  private setFace(who: SpeakerId): void {
    this.el.style.setProperty('--tag', this.face.set(who));
    this.lampStep = -1;
  }

  private write(line: string, pop: boolean): void {
    if (line === this.written && pop) return;
    this.written = line;
    const long = line.length > LONG;
    this.el.classList.toggle('is-long', long);
    // Broken by hand, evenly, so that the plate is as wide as its words and no wider.
    const size = (long ? 1.46 : 1.62) * this.rem;
    const wide = Math.min(this.room, 60 * this.rem) - (this.mode === 'radio' ? 16.6 : 9.4) * this.rem;
    const plain = line.replaceAll('*', '');
    const measure = measureType(900);
    let lines = [plain];
    for (let n = 1; n <= MAX_LINES; n++) {
      lines = balance(plain, n, measure);
      if (Math.max(...lines.map(measure)) * size <= wide) break;
    }
    const spans: HTMLElement[] = [];
    const all = words(line);
    let i = 0;
    this.textEl.replaceChildren(
      ...lines.map((l) => {
        const row = h('span', { class: 'dl__line' });
        for (const _ of l.split(' ')) {
          const w = all[i++];
          if (!w) break;
          const s = h('span', { class: 'dl__w' }, w.lean ? h('em', null, w.word) : w.word);
          spans.push(s);
          if (row.firstChild) row.append(' ');
          row.append(s);
        }
        return row;
      }),
    );
    if (this.hooks.reduced()) return;
    spans.forEach((s, i) => s.animate?.(WORD.frames, { duration: WORD.duration, delay: i * 26, fill: 'backwards', easing: 'linear' }));
  }

  private enter(mode: VoiceChannel): void {
    const was = this.on;
    this.on = true;
    this.el.classList.add('is-on');
    this.hooks.talking(true);
    if (this.hooks.reduced()) return;
    if (mode === 'radio') {
      // The dashboard swings it up: heavy, with an aerial that has not heard.
      bake(this.mover, (t, p) => {
        p.y = 11 * (1 - ease.out3(span(t, 0, 0.26))) - ring(t, 0.2, 0.5, 2.6, 7);
        p.r = release(t, 0, -5, 2.1, 7);
      }, 0.8);
      bake(this.aerial, (t, p) => void (p.r = release(t, 0, 34, 3.4, 3)), 1.6);
    } else if (mode === 'off') {
      bake(this.mover, (t, p) => {
        p.sx = p.sy = 1 + (1 - ease.out3(span(t, 0, 0.14))) * 0.7;
        p.o = span(t, 0, 0.06);
        p.r = release(t, 0.1, 3.2, 5, 9);
      }, 0.6);
    } else {
      bake(this.mover, (t, p) => {
        const u = span(t, 0, 0.16);
        p.y = (was ? 1.4 : 3.4) * (1 - ease.out3(u)) - ring(t, 0.12, 0.24, 3.2, 9);
        p.o = u;
        p.sy = 1 + release(t, 0.12, -0.06, 4, 10);
      }, 0.6);
    }
  }

  private leave(): void {
    if (!this.on) return;
    this.on = false;
    this.hooks.talking(false);
    this.ringing(false);
    const radio = this.mode === 'radio';
    this.mode = null;
    const done = () => {
      if (!this.on) this.el.classList.remove('is-on');
    };
    if (this.hooks.reduced()) return done();
    const a = radio
      ? bake(this.mover, (t, p) => void (p.y = -0.8 * Math.sin(Math.PI * span(t, 0, 0.12)) + 12 * ease.in3(span(t, 0.08, 0.34))), 0.36)
      : bake(this.mover, (t, p) => {
          p.y = 1.6 * ease.in2(span(t, 0, 0.14));
          p.o = 1 - span(t, 0.02, 0.14);
        }, 0.15);
    if (a) a.onfinish = done;
    else done();
  }

  private rings: (Animation | null)[] = [];

  private ringing(on: boolean): void {
    if (on === (this.ringer !== 0)) return;
    window.clearInterval(this.ringer);
    this.ringer = 0;
    // Picked up in the middle of a ring.
    for (const a of this.rings) a?.cancel();
    this.rings.length = 0;
    if (!on) return;
    const go = () => {
      if (this.hooks.reduced()) return;
      this.rings = [kick(this.handset, RING), kick(this.shaker, RATTLE)];
    };
    go();
    this.ringer = window.setInterval(go, 1900);
  }
}
