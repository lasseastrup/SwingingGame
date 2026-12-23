/**
 * Title cards: "CAR WITH" slams, a beat, "PIZZA?" slams harder. The whole performance is written as
 * poses over time (`motion.ts`) before the first frame and played by the compositor, so nothing here
 * runs while the game does, and any moment of it can be looked at by stopping the clock.
 *
 * Every letter is a body of its own: it falls, squashes, rings, and jumps when its neighbour lands.
 * The second line falls as one word seen from very near. A white glove takes the card away.
 */
import type { TitleCard } from '../../contracts/story';
import { h } from '../dom';
import { glove, hose } from '../art/glove';
import { placed, star } from '../art/ink';
import { letterSprite, PAINTS, questionParts, TITLE_SHAPE, type LetterPaint, type LetterSprite } from '../lettering/word';
import { bake, bounce, clamp01, ease, lerp, quirk, release, ring, span, type Choreo, type Pose } from '../motion';
import { findGag, type Exit, type GagStage } from './gags';
import { LEAN, titleLockup, type Line } from './layout';
import { titleTiming, type TitleTiming } from './timing';

export type TitleColour = NonNullable<TitleCard['colour']>;

interface Scheme {
  field: string;
  ray: string;
  /** Halftone dots, and the burst behind the word. */
  deep: string;
  burst: string;
  lead: LetterPaint;
  word: LetterPaint;
  /** Small type on the field. */
  text: string;
}

const S = (field: string, ray: string, deep: string, burst: string, lead: LetterPaint, word: LetterPaint, text = '#0b1030'): Scheme => ({ field, ray, deep, burst, lead, word, text });
const SCHEMES: Record<TitleColour, Scheme> = {
  coral: S('#ff6b57', '#ff7d68', '#f0523d', '#ff9a83', PAINTS.cream, PAINTS.mustard),
  teal: S('#17b5a5', '#25c4b4', '#0d9c8e', '#5cdccf', PAINTS.cream, PAINTS.orange),
  mustard: S('#ffc52e', '#ffd253', '#f7ae0b', '#ffe48d', PAINTS.white, PAINTS.coral),
  sky: S('#48b0fb', '#61bdff', '#2f98e8', '#9fd9ff', PAINTS.white, PAINTS.mustard),
  pink: S('#ff8ab8', '#ff9cc4', '#f5709f', '#ffc4dc', PAINTS.white, PAINTS.teal),
  night: S('#141b46', '#1b2459', '#0e1436', '#2b3780', PAINTS.teal, PAINTS.orange, '#c6cff2'),
};

/** One letter on stage. */
export interface Letter {
  ch: string;
  el: HTMLElement;
  /** Centre of the letter, in em from the line's centre. */
  cx: number;
  i: number;
  sprite: LetterSprite;
  /** What it does on top of the common choreography. */
  extra: Choreo[];
}

export interface TitleHooks {
  /** Something with a sound happens now (for the audio, through the interface's events). */
  cue(id: 'titleSlam' | 'titleOut' | 'questionFall' | 'questionBounce' | 'boing' | 'paperShuffle' | 'stamp', strength: number): void;
  /** A card is up, or down again: the HUD gives it the stage. */
  active(on: boolean): void;
  reduced(): boolean;
  /** Free screen: size and safe-area insets in px. */
  view(): { w: number; h: number; left: number; right: number; bottom: number };
}

export class TitleCards {
  readonly el = h('div', { class: 'tc', 'aria-live': 'assertive' });
  private timers: number[] = [];
  private current: HTMLElement | null = null;

  constructor(private readonly hooks: TitleHooks) {}

  get active(): boolean {
    return this.current !== null;
  }

  show(card: TitleCard): TitleTiming {
    this.drop();
    const t = titleTiming(card);
    const stage = this.hooks.reduced() ? this.still(card, t) : this.perform(card, t);
    this.current = stage;
    this.el.append(stage);
    this.hooks.active(true);
    // The hand has nearly taken it away: the HUD may come back underneath.
    this.at(t.end - 0.25, () => this.hooks.active(false));
    this.at(t.end + 0.05, () => this.drop());
    return t;
  }

  /** Take it off now, with a short fade when one is showing. */
  clear(): void {
    const el = this.current;
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
    this.current = null;
    if (!el) return;
    this.hooks.active(false);
    const a = el.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
    if (a) a.onfinish = () => el.remove();
    else el.remove();
  }

  private drop(): void {
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
    this.current?.remove();
    this.current = null;
  }

  private at(seconds: number, run: () => void): void {
    this.timers.push(window.setTimeout(run, seconds * 1000));
  }

  // -------------------------------------------------------------------------------------------
  // The performance

  private perform(card: TitleCard, t: TitleTiming): HTMLElement {
    const v = this.hooks.view();
    const calm = !card.word.includes('?') && t.drop === null && !(card.lead && card.word);
    const scheme = SCHEMES[card.colour ?? (calm ? 'night' : 'coral')];
    const lock = titleLockup(card.lead, card.word, v.w - v.left - v.right, v.h);
    const root = h('div', { class: `tc-card${calm ? ' is-calm' : ''}`, 'aria-label': `${card.lead} ${card.word}`.trim() });
    root.style.color = scheme.text;

    const cx = v.left + (v.w - v.left - v.right) / 2;
    const cy = v.h * (card.finePrint ? 0.485 : 0.5);
    root.append(this.field(scheme, v, cx, cy + lock.height * 0.12, t, calm));

    const kick = h('div', { class: 'tc-kick' });
    const lockup = h('div', { class: 'tc-lock' });
    lockup.style.cssText = `left:${cx - lock.width / 2}px;top:${cy - lock.height / 2}px;width:${lock.width}px;height:${lock.height}px`;
    kick.append(lockup);
    root.append(kick);
    if (calm) {
      this.quiet(card, t, lock.lead ?? lock.word!, scheme, lockup);
      this.small(root, card, t, v);
      return root;
    }

    // Behind the word: a burst, and the shadow of what is about to fall.
    const word = lock.word ?? lock.lead!;
    const wordMid = { x: word.x + (word.layout.width * word.size) / 200, y: word.y + word.size * 0.5 };
    lockup.append(this.burst(scheme, lock.width, word.size, wordMid, t));

    const leadLetters = lock.lead && lock.word ? this.line(lock.lead, scheme.lead, 'tc-lead', lockup) : [];
    const shadow = this.shadow(word, lockup);
    const wordLetters = this.line(word, scheme.word, 'tc-word', lockup, t.drop !== null);
    this.sparks(lockup, scheme, word, wordMid, t);

    if (t.drop) this.screw(wordLetters[wordLetters.length - 1], t.drop, t.end);

    const stage: GagStage = {
      t,
      size: word.size,
      width: word.layout.width / 100,
      row: wordLetters[0].el.parentElement!,
      letters: wordLetters,
      lead: leadLetters,
      screen: { w: v.w / word.size, h: v.h / word.size },
      rise: 0,
      leave: (behind) => exitPose(t, undefined, v.w / word.size, behind),
    };
    const exit = t.drop ? undefined : (findGag(card.word)?.(stage) ?? undefined);

    for (const l of leadLetters) bake(l.el, this.leadPose(l, leadLetters.length, t, word.size, exit, v.w), t.end);
    for (const l of wordLetters) bake(l.el, this.wordPose(l, wordLetters, t, word.size, exit, v.w), t.end);
    bake(shadow, shadowPose(t), t.end);
    if (!exit) this.hand(lockup, lock.width, word, t, v);
    bake(kick, kickPose(t), t.end, { unit: 'px' });
    bake(lockup, leanPose(t, word), t.end, { unit: 'px' });

    if (card.kicker) lockup.append(this.kicker(card.kicker, lock.lead, word, lock.width, t, stage.rise));
    this.small(root, card, t, v);

    const flash = h('div', { class: 'tc-flash' });
    bake(flash, (s, p) => void (p.o = s < t.word ? 0 : 0.8 * Math.exp(-(s - t.word) * 19)), t.end);
    root.append(flash);

    if (t.lead !== null) {
      this.at(t.lead, () => this.hooks.cue('titleSlam', 0.55));
      // On the beat "WITH" is an entrance of its own.
      if (card.beat) this.at(t.lead + t.step, () => this.hooks.cue('titleSlam', 0.55));
    }
    this.at(t.word, () => this.hooks.cue('titleSlam', 1));
    if (t.drop) {
      this.at(t.drop.loose, () => this.hooks.cue('boing', 0.3));
      this.at(t.drop.slip, () => this.hooks.cue('questionFall', 1));
      this.at(t.drop.thud, () => this.hooks.cue('questionBounce', 1));
    } else this.at(t.out + 0.3, () => this.hooks.cue('titleOut', 1));
    return root;
  }

  private line(line: Line, paint: LetterPaint, cls: string, into: HTMLElement, splitQuestion = false): Letter[] {
    const row = h('div', { class: cls });
    row.style.cssText = `left:${line.x}px;top:${line.y}px;font-size:${line.size}px`;
    const out: Letter[] = [];
    const mid = line.layout.width / 2;
    line.layout.letters.forEach((l, i) => {
      const add = (sprite: LetterSprite, ch: string) => {
        const el = h('div', { class: 'tc-l' });
        el.style.cssText = `left:${(l.x + sprite.x) / 100}em;top:${sprite.y / 100}em;width:${sprite.w / 100}em;height:${sprite.h / 100}em`;
        el.innerHTML = sprite.svg;
        row.append(el);
        out.push({ ch, el, cx: (l.x + l.glyph.w / 2 - mid) / 100, i, sprite, extra: [] });
      };
      if (splitQuestion && l.ch === '?') {
        const { hook, dot } = questionParts(TITLE_SHAPE, paint);
        add(dot, 'dot');
        add(hook, '?');
      } else add(letterSprite(l.glyph, TITLE_SHAPE, paint), l.ch);
    });
    into.append(row);
    return out;
  }

  // -------------------------------------------------------------------------------------------
  // Poses

  private leadPose(l: Letter, n: number, t: TitleTiming, wordSize: number, exit: Exit | undefined, vw: number): Choreo {
    const word = l.cx < 0 && l.i < n / 2 ? 0 : 1;
    const land = (t.lead ?? 0) + word * t.step + Math.abs(quirk(l.i, 3)) * 0.03;
    const fall = 0.15;
    const up = 0.13 + 0.09 * Math.abs(quirk(l.i, 1));
    const leave = exitPose(t, exit, vw / wordSize, 1.6 - l.cx * 0.12);
    return (s, p) => {
      const u = span(s, land - fall, land);
      if (u < 1) {
        const k = lerp(2.7, 1, ease.in2(u));
        p.sx = p.sy = k;
        p.x = l.cx * (k - 1) * 0.5;
        p.y = -0.9 * (1 - ease.in2(u));
        p.r = quirk(l.i) * 16 * (1 - u);
        p.o = s < land - fall ? 0 : clamp01(u * 3);
        return;
      }
      squash(p, s, land, 0.26);
      p.r += ring(s, land, 5.5 * quirk(l.i), 2.7, 5.5);
      // Looking up at what is coming, then thrown into the air by it.
      const dread = span(s, t.word - 0.3, t.word - 0.04) * (s < t.word ? 1 : Math.exp(-(s - t.word) * 18));
      p.sy *= 1 - 0.12 * dread;
      p.sx *= 1 + 0.06 * dread;
      p.y -= bounce(s, t.word, up * 1.9, 0.42, 0.2);
      p.r += ring(s, t.word, 13 * quirk(l.i, 2), 2.1, 4.6);
      squash(p, s, t.word + 0.42, 0.14);
      idle(p, s, t.word + 1, l.i);
      if (t.drop) thud(p, s, t.drop, l.i);
      for (const e of l.extra) e(s, p);
      leave(s, p);
    };
  }

  private wordPose(l: Letter, all: Letter[], t: TitleTiming, size: number, exit: Exit | undefined, vw: number): Choreo {
    const last = all[all.length - 1];
    const isMark = l.ch === '?' || l.ch === 'dot' || (l === last && /[.!]/.test(l.ch));
    const asks = l.ch === '?' || l.ch === 'dot';
    const land = isMark && t.mark !== null ? t.mark : t.word + Math.abs(l.cx) * 0.004;
    const fall = 0.17;
    const near = isMark ? 5.4 : 4.4;
    // The question mark never stands quite straight. A full stop does.
    const lean = asks && !t.drop ? 7 : isMark ? 0 : quirk(l.i, 7) * 1.6;
    const jolt = t.mark ?? 0;
    const knock = t.mark !== null && !isMark ? Math.max(0, 1 - (last.cx - l.cx) / 2.6) * (last.ch === '.' ? 0.4 : 1) : 0;
    const leave = exitPose(t, exit, vw / size, last.cx - l.cx);
    const dropping = t.drop && isMark ? (l.ch === '?' ? hookPose(t.drop, l) : dotPose(t.drop, l)) : null;
    return (s, p) => {
      const u = span(s, land - fall, land);
      if (u < 1) {
        const k = lerp(near, 1, ease.in2(u));
        p.sx = p.sy = k;
        p.x = l.cx * (k - 1);
        p.y = -0.32 * (k - 1);
        p.r = (asks ? 38 : 4 * quirk(l.i, 4)) * (1 - u) + lean;
        p.o = s < land - fall ? 0 : clamp01(u * 4);
        return;
      }
      squash(p, s, land, asks ? 0.4 : 0.34);
      p.r += lean + (asks ? release(s, land, -24, 1.8, 3.4) : ring(s, land, 8 * quirk(l.i, 5), 2.4, 4.8));
      // The question mark's landing jostles its neighbours, the nearest most.
      p.y -= ring(s, land, 0.05 + 0.03 * quirk(l.i, 6), 3.2, 6);
      p.x -= ring(s, jolt, 0.06 * knock, 3, 7);
      p.r -= ring(s, jolt, 6 * knock, 2.6, 6);
      idle(p, s, t.word + 1, l.i + 5);
      if (t.drop) thud(p, s, t.drop, l.i + 3);
      for (const e of l.extra) e(s, p);
      if (dropping) dropping(s, p);
      leave(s, p);
    };
  }

  // -------------------------------------------------------------------------------------------
  // Scenery

  private field(c: Scheme, v: { w: number; h: number }, cx: number, cy: number, t: TitleTiming, calm: boolean): HTMLElement {
    const field = h('div', { class: 'tc-field' });
    if (calm) {
      field.classList.add('is-calm');
      bake(field, (s, p) => void (p.o = Math.min(ease.inOut(span(s, 0, 0.5)), 1 - ease.inOut(span(s, t.out + 0.1, t.end)))), t.end);
      const sweep = h('div', { class: 'tc-sweep' });
      bake(sweep, (s, p) => {
        p.x = lerp(-60, 160, ease.inOut(span(s, t.word * 0.4, t.word + 1.5)));
        p.r = 14;
      }, t.end, { unit: '%' });
      field.append(sweep);
      return field;
    }
    const plate = h('div', { class: 'tc-plate' });
    plate.style.background = c.field;
    const rays = h('div', { class: 'tc-rays' });
    rays.innerHTML = raysSvg(c, v.w * 1.5, v.h * 1.7, cx + v.w * 0.25, cy + v.h * 0.35);
    plate.append(rays);
    field.append(plate);
    bake(rays, (s, p) => {
      p.r = -5 + 1.1 * s + 5.5 * (s < t.word ? 0 : ease.out5(span(s, t.word, t.word + 0.7)));
    }, t.end);
    // In like something thrown, out like something dragged. The last card of all just fades with the story.
    bake(field, (s, p) => {
      p.x = -128 * (1 - ease.out3(span(s, 0, 0.22)));
      if (t.drop) p.o = 1 - ease.inOut(span(s, t.end - 0.5, t.end));
      else p.x += 132 * ease.in2(span(s, t.out + 0.36, t.end));
    }, t.end, { unit: '%' });
    return field;
  }

  private burst(c: Scheme, width: number, size: number, mid: { x: number; y: number }, t: TitleTiming): HTMLElement {
    const w = width * 1.16 + size * 0.5;
    const hh = size * 2.5;
    const el = h('div', { class: 'tc-burst' });
    el.style.cssText = `left:${mid.x - w / 2}px;top:${mid.y - hh / 2}px;width:${w}px;height:${hh}px`;
    el.innerHTML = `<svg viewBox="-110 -110 220 220" preserveAspectRatio="none"><path d="${star(0, 0, 106, 84, 22, 4)}" fill="${c.burst}" stroke="${c.burst}" stroke-width="5" stroke-linejoin="round"/></svg>`;
    bake(el, (s, p) => {
      const u = span(s, t.word - 0.015, t.word + 0.26);
      const k = u <= 0 ? 0 : ease.back(u, 2.6);
      p.sx = p.sy = Math.max(0, k) * (1 + 0.012 * Math.sin((s - t.word) * 3));
      p.o = u <= 0 ? 0 : 1;
      if (t.drop) p.o *= 1 - ease.inOut(span(s, t.drop.proud, t.drop.proud + 0.7));
      else p.sx = p.sy = p.sx * (1 - ease.windup(span(s, t.out + 0.18, t.out + 0.42), 1.2));
    }, t.end);
    return el;
  }

  private shadow(word: Line, into: HTMLElement): HTMLElement {
    const el = h('div', { class: 'tc-shadow' });
    el.style.cssText = `left:${word.x}px;top:${word.y}px;font-size:${word.size}px`;
    const w = word.layout.width;
    const d = word.layout.letters.map((l) => `<path d="${l.glyph.d}" transform="translate(${l.x} 0)"/>`).join('');
    el.innerHTML = `<svg viewBox="-30 -30 ${w + 60} 160" style="position:absolute;left:-.3em;top:-.3em;width:${(w + 60) / 100}em;height:1.6em"><g fill="none" stroke="#0b1030" stroke-width="54" stroke-linecap="round" stroke-linejoin="round">${d}</g></svg>`;
    el.style.width = `${w / 100}em`;
    el.style.height = '1em';
    into.append(el);
    return el;
  }

  /** What flies when it lands: a ring, a few lines of force, scraps of the poster. */
  private sparks(into: HTMLElement, c: Scheme, word: Line, mid: { x: number; y: number }, t: TitleTiming): void {
    const ringEl = h('div', { class: 'tc-ring' });
    const w = word.layout.width * word.size * 0.01 + word.size;
    ringEl.style.cssText = `left:${mid.x - w / 2}px;top:${mid.y - w * 0.29}px;width:${w}px;height:${w * 0.58}px`;
    ringEl.innerHTML = `<svg viewBox="0 0 200 116"><ellipse cx="100" cy="58" rx="92" ry="50" fill="none" stroke="#fff" stroke-width="7"/></svg>`;
    bake(ringEl, (s, p) => {
      const u = span(s, t.word, t.word + 0.42);
      p.sx = p.sy = lerp(0.5, 1.75, ease.out3(u));
      p.o = u <= 0 || u >= 1 ? 0 : 0.95 * (1 - u) ** 1.4;
    }, t.word + 0.6);
    into.append(ringEl);

    const COLOURS = [c.word.hi, '#ffffff', c.lead.lo, c.burst];
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5 * quirk(i, 11)) / n) * Math.PI * 2;
      const bit = h('i', { class: `tc-bit tc-bit--${i % 4}` });
      bit.style.cssText = `left:${mid.x}px;top:${mid.y}px;background:${COLOURS[i % COLOURS.length]}`;
      const reachX = (w * 0.42 + word.size * 0.9) * (0.8 + 0.3 * quirk(i, 12));
      const reachY = word.size * 1.5 * (0.85 + 0.3 * quirk(i, 13));
      const life = 0.85 + 0.3 * Math.abs(quirk(i, 14));
      const spin = 500 * quirk(i, 15);
      bake(bit, (s, p) => {
        const u = span(s, t.word, t.word + life);
        const k = ease.out5(u);
        p.x = Math.cos(a) * reachX * k;
        p.y = Math.sin(a) * reachY * k + 150 * u * u;
        p.r = spin * k;
        p.o = u <= 0 ? 0 : 1 - span(u, 0.55, 1);
        p.sx = p.sy = 1.2 - 0.5 * u;
      }, t.word + life + 0.05, { unit: 'px' });
      into.append(bit);
    }
  }

  /** The screw that starts it: out of the question mark's left shoulder, up, and gone. */
  private screw(mark: Letter, d: NonNullable<TitleTiming['drop']>, end: number): void {
    const el = h('div', { class: 'tc-prop' });
    el.style.cssText = 'top:.02em;width:.2em;height:.2em';
    el.innerHTML = `<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="14" fill="#c9d2ee" stroke="#0b1030" stroke-width="7"/><path d="M13 25L27 15" stroke="#0b1030" stroke-width="5" stroke-linecap="round"/></svg>`;
    const row = mark.el.parentElement!;
    el.style.left = `${parseFloat(mark.el.style.left) + 0.26}em`;
    row.append(el);
    bake(el, (s, p) => {
      const q = s - d.loose + 0.06;
      p.o = q < 0 || q > 1.2 ? 0 : 1;
      if (q < 0) return;
      p.x = -0.5 * q;
      p.y = -2.9 * q + 5.2 * q * q;
      p.r = -700 * q;
    }, end);
  }

  /** The hand that takes the card away: reaches in, closes on the last letter, and pulls. */
  private hand(into: HTMLElement, width: number, word: Line, t: TitleTiming, v: { w: number }): void {
    if (t.drop) return;
    const size = word.size * 1.45;
    const right = word.x + (word.layout.width * word.size) / 100;
    const arm = h('div', { class: 'tc-arm' });
    const L = 100 + Math.ceil((v.w / size) * 130);
    const g = (pose: 'open' | 'grab') => placed(glove(pose, { ink: 4.6 }), { turn: -90, flip: true });
    arm.style.cssText = `left:${right - size * 0.34}px;top:${word.y + word.size * 0.5 - size * 0.56}px;width:${(size * L) / 100}px;height:${size * 1.12}px`;
    const tube = `<g>${hose(`M96 56H${L + 20}`, 17, { ink: 4.6 })}</g>`;
    arm.innerHTML = `<svg viewBox="0 0 ${L} 112"><g class="tc-arm__open">${tube}<g transform="translate(0 6)">${g('open')}</g></g></svg><svg viewBox="0 0 ${L} 112"><g>${tube}<g transform="translate(0 6)">${g('grab')}</g></g></svg>`;
    const [open, grab] = [...arm.children];
    const shut = t.out + 0.2;
    bake(open, (s, p) => void (p.o = s < shut ? 1 : 0), t.end);
    bake(grab, (s, p) => void (p.o = s < shut ? 0 : 1), t.end);
    const leave = exitPose(t, undefined, v.w / word.size, 0);
    const far = (v.w * 0.5 + width * 0.5) / word.size;
    arm.style.fontSize = `${word.size}px`;
    bake(arm, (s, p) => {
      p.x = far * (1 - ease.back(span(s, t.out, shut - 0.02), 1.1));
      p.o = s < t.out ? 0 : 1;
      p.y = 0.03 * Math.sin(s * 9);
      squash(p, s, shut, 0.12);
      leave(s, p);
    }, t.end);
    into.append(arm);
  }

  private kicker(text: string, lead: Line | null, word: Line, width: number, t: TitleTiming, rise = 0): HTMLElement {
    const el = h('div', { class: 'tc-kicker' }, h('span', null, text));
    const size = Math.max(13, Math.min(34, word.size * 0.15));
    el.style.fontSize = `${size}px`;
    // Pinned to the word's upper right, where the lead leaves room; under the lead's end if it does not.
    const leadEnd = lead ? lead.x + (lead.layout.width * lead.size) / 100 + lead.size * 0.35 : 0;
    const right = Math.max(leadEnd + size * 3, width - size * 1.2);
    el.style.cssText += `;left:${right}px;top:${Math.max(size, word.y - word.size * 0.38)}px`;
    bake(el, (s, p) => {
      const u = span(s, t.word + 0.62, t.word + 0.86);
      const k = u <= 0 ? 0 : ease.back(u, 2.4);
      p.sx = p.sy = Math.max(0.001, k);
      p.o = u <= 0 ? 0 : 1;
      p.r = 5 + release(s, t.word + 0.7, 16, 1.7, 4) * (u > 0 ? 1 : 0);
      p.y = (-rise * word.size * ease.back(span(s, t.word + 0.8, t.word + 1.1), 2)) / size;
      if (t.drop) p.o *= 1 - span(s, t.end - 0.5, t.end);
      else {
        const out = span(s, t.out + 0.16, t.out + 0.34);
        p.sx = p.sy = p.sx * (1 - ease.windup(out, 1.4));
      }
    }, t.end);
    return el;
  }

  /** Fine print, along the bottom, in the smallest type that is still fair. */
  private small(root: HTMLElement, card: TitleCard, t: TitleTiming, v: { bottom: number }): void {
    if (!card.finePrint) return;
    const el = h('div', { class: 'tc-fine' }, card.finePrint);
    el.style.bottom = `${Math.max(12, v.bottom + 4)}px`;
    const from = t.word + 0.95;
    bake(el, (s, p) => {
      p.o = Math.min(ease.out2(span(s, from, from + 0.35)), 1 - span(s, t.out + 0.1, t.out + 0.34));
    }, t.end);
    root.append(el);
  }

  /** "CAR.": no slam, no colour, no hand. A light passes over a word, and a full stop is put after it. */
  private quiet(card: TitleCard, t: TitleTiming, line: Line, c: Scheme, into: HTMLElement): void {
    const letters = this.line(line, c.lead === PAINTS.teal ? PAINTS.cream : c.lead, 'tc-word', into);
    const n = letters.length;
    for (const l of letters) {
      const stop = l.ch === '.';
      const land = stop ? t.word : t.word - 0.75 + l.i * 0.07;
      bake(l.el, (s, p) => {
        if (stop) {
          const u = span(s, land - 0.22, land);
          p.y = -1.1 * (1 - ease.in2(u)) - bounce(s, land, 0.12, 0.24, 0.3);
          p.o = u <= 0 ? 0 : 1;
          squash(p, s, land, 0.2);
        } else {
          const u = ease.out5(span(s, land, land + 0.7));
          p.y = 0.22 * (1 - u);
          p.o = clamp01(u * 1.2);
          p.y -= ring(s, t.word, l.i === n - 2 ? 0.02 : 0.008, 3, 7);
        }
        p.o *= 1 - ease.inOut(span(s, t.out, t.out + 0.4));
      }, t.end);
    }
    this.at(t.word, () => this.hooks.cue('titleSlam', 0.2));
    void card;
  }

  /** Reduced motion: the same words at the same moments, faded in and out. */
  private still(card: TitleCard, t: TitleTiming): HTMLElement {
    const v = this.hooks.view();
    const scheme = SCHEMES[card.colour ?? 'coral'];
    const lock = titleLockup(card.lead, card.word, v.w - v.left - v.right, v.h);
    const root = h('div', { class: 'tc-card', 'aria-label': `${card.lead} ${card.word}`.trim() });
    root.style.color = scheme.text;
    root.style.background = scheme.field;
    const lockup = h('div', { class: 'tc-lock' });
    lockup.style.cssText = `left:${v.left + (v.w - v.left - v.right - lock.width) / 2}px;top:${(v.h - lock.height) / 2}px;width:${lock.width}px;height:${lock.height}px;transform:rotate(${LEAN}deg)`;
    root.append(lockup);
    const fadeAt = (el: Element, at: number, until = t.end) => bake(el, (s, p) => void (p.o = Math.min(span(s, at - 0.1, at + 0.1), 1 - span(s, until - 0.25, until))), t.end, { fps: 20 });
    if (lock.lead) for (const l of this.line(lock.lead, scheme.lead, 'tc-lead', lockup)) fadeAt(l.el, t.lead ?? t.word);
    if (lock.word) {
      for (const l of this.line(lock.word, scheme.word, 'tc-word', lockup, t.drop !== null)) fadeAt(l.el, t.word, l.ch === '?' && t.drop ? t.drop.gone : t.end);
    }
    if (card.kicker) lockup.append(this.kicker(card.kicker, lock.lead, lock.word ?? lock.lead!, lock.width, t));
    this.small(root, card, t, v);
    bake(root, (s, p) => void (p.o = Math.min(span(s, 0, 0.2), 1 - span(s, t.end - 0.25, t.end))), t.end, { fps: 20 });
    this.at(t.word, () => this.hooks.cue('titleSlam', 0.6));
    return root;
  }
}

// ---------------------------------------------------------------------------------------------
// The movements

/** Landing: flat and wide, then too tall, then itself. */
function squash(p: Pose, s: number, at: number, amount: number): void {
  const k = release(s, at, amount, 3.4, 8.5);
  p.sy *= 1 - k;
  p.sx *= 1 + k * 0.72;
}

/** Nothing stands quite still. */
function idle(p: Pose, s: number, from: number, i: number): void {
  const k = span(s, from, from + 0.8);
  p.r += k * 0.9 * Math.sin(s * 2.3 + i * 1.7);
  p.y += k * 0.007 * Math.sin(s * 3.1 + i * 2.2);
}

/** Far below, something lands; up here the letters feel it. */
function thud(p: Pose, s: number, d: { thud: number; proud: number }, i: number): void {
  p.y -= Math.max(0, ring(s, d.thud, 0.045, 2.6, 7));
  p.r += ring(s, d.thud, 2.2 * quirk(i, 21), 3, 6);
  // At the end they stand up straight, one after another, a little taller.
  const w = span(s, d.proud + i * 0.045, d.proud + i * 0.045 + 0.36);
  if (w > 0 && w < 1) {
    p.y -= 0.06 * Math.sin(Math.PI * w);
    p.sy *= 1 + 0.07 * Math.sin(Math.PI * w);
  }
}

function shadowPose(t: TitleTiming): Choreo {
  return (s, p) => {
    const u = ease.in2(span(s, t.word - 0.42, t.word));
    p.sx = lerp(0.62, 1, u);
    p.sy = lerp(0.62, 1, u);
    p.y = 0.07;
    p.o = s >= t.word + 0.05 ? 0 : 0.34 * u;
  };
}

function kickPose(t: TitleTiming): Choreo {
  const lead = t.lead;
  return (s, p) => {
    if (lead !== null) {
      p.y += release(s, lead, 7, 7, 13) + release(s, lead + 0.16, 7, 7, 13);
    }
    p.y += release(s, t.word, 19, 6.5, 8.5);
    p.x += ring(s, t.word, 9, 8, 9);
    p.r += ring(s, t.word, 1.5, 5.5, 7.5);
    const z = release(s, t.word, 0.055, 4.5, 8);
    p.sx += z;
    p.sy += z;
    if (t.mark !== null) {
      p.y += release(s, t.mark, 7, 8, 11);
      p.r += ring(s, t.mark, -0.9, 7, 10);
    }
    if (t.drop) p.y += Math.max(0, release(s, t.drop.thud, 3, 7, 10));
  };
}

/** The lockup leans, unsure of itself, until the question is gone. */
function leanPose(t: TitleTiming, word: Line): Choreo {
  return (s, p) => {
    p.r = LEAN;
    if (!t.drop) return;
    const u = ease.inOut(span(s, t.drop.proud, t.drop.proud + 1.1));
    p.r = LEAN * (1 - u);
    // Without its question mark the line is shorter: back to the middle.
    p.x = u * word.size * 0.21;
    p.sx = p.sy = 1 + 0.05 * u;
  };
}

/**
 * How things leave. By default a hand has them by the end: a push back first, then away to the right,
 * each letter a moment after the one it is pulled by. `behind` is how far (em) the thing is from the hand.
 */
function exitPose(t: TitleTiming, exit: Exit | undefined, screen: number, behind: number): Choreo {
  const pull = t.out + 0.3;
  const lag = Math.min(0.12, Math.max(0, behind) * 0.02);
  return (s, p) => {
    if (t.drop) {
      p.o *= 1 - ease.inOut(span(s, t.end - 0.5, t.end));
      return;
    }
    if (exit) {
      exit(s, p, behind);
      return;
    }
    if (s < t.out + 0.18) return;
    // Taken hold of: everything leans into the hand, then toward it as it goes.
    const brace = span(s, t.out + 0.18, pull) * (1 - span(s, pull, pull + 0.05));
    p.x -= 0.07 * brace;
    p.sx *= 1 - 0.05 * brace;
    const u = span(s, pull + lag, t.end - 0.04);
    p.x += screen * 1.5 * u * u * u;
    p.sx *= 1 + 0.35 * Math.sin(Math.PI * Math.min(1, u * 1.4));
    p.r += 5 * u;
  };
}

/** Turn a pose about a point (em, from the element's transform origin) by `deg`. */
function about(p: Pose, px: number, py: number, deg: number): void {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  p.x += px - (c * px - s * py);
  p.y += py - (s * px + c * py);
  p.r += deg;
}

/** The transform origin of a letter in its own units: see `.tc-l` (50% 84%). */
function pivotOf(l: Letter, x: number, y: number): { x: number; y: number } {
  return { x: (x - (l.sprite.x + l.sprite.w * 0.5)) / 100, y: (y - (l.sprite.y + l.sprite.h * 0.84)) / 100 };
}

/**
 * The last joke. A screw pops out and the question mark hangs from the other one, like the sign of a
 * shop that has closed, swinging, longer than is comfortable. Then the corner gives, by a hair, and it
 * thinks about it. Then it goes.
 */
function hookPose(d: NonNullable<TitleTiming['drop']>, l: Letter): Choreo {
  // By its right shoulder: it swings out into the open, away from the S.
  const pivot = pivotOf(l, 48, 8);
  const HANG = -40;
  const tick = d.slip - (d.gone - d.slip) * 0.42;
  return (s, p) => {
    if (s < d.loose) return;
    p.r *= 1 - span(s, d.loose, d.loose + 0.1);
    const swing = (q: number) => HANG * (1 - Math.exp(-1.55 * q) * Math.cos(2 * Math.PI * 1.08 * q)) + ring(q, 0, -15, 1.08, 1.55);
    const q = Math.min(s, d.slip) - d.loose;
    let a = swing(q);
    // The rivet lets go a notch: a jerk, and one last stillness.
    const notch = s < tick ? 0 : 1;
    a += notch * ring(s, tick, -7, 3, 7);
    const f = Math.max(0, s - d.slip);
    a -= f * 210;
    about(p, pivot.x, pivot.y, a);
    p.y += 0.045 * notch * ease.out3(span(s, tick, tick + 0.05));
    p.y += 13.5 * f * f + 0.15 * f;
    p.x += 0.12 * f;
    if (s > d.gone + 0.1) p.o = 0;
  };
}

/** Its dot stays. It looks around, hops up next to the word, and becomes a full stop. */
function dotPose(d: NonNullable<TitleTiming['drop']>, l: Letter): Choreo {
  const hop = 0.4 * Math.min(1, (d.stop - d.thud) / 0.55);
  const from = d.stop - hop;
  void l;
  return (s, p) => {
    if (s < d.loose) return;
    p.r *= 1 - span(s, d.loose, d.loose + 0.1);
    p.x += ring(s, d.loose, 0.035, 3.4, 4);
    p.x += ring(s, d.slip, 0.02, 4, 6);
    p.y -= bounce(s, d.thud, 0.075, 0.2, 0.25);
    // Crouch, hop, sit.
    const crouch = span(s, from - 0.16, from) * (1 - span(s, from, from + 0.04));
    p.sy *= 1 - 0.1 * crouch;
    const u = span(s, from, d.stop);
    p.x -= 0.2 * ease.inOut(u);
    p.y -= 0.24 * 4 * u * (1 - u);
    if (s >= d.stop) {
      const k = release(s, d.stop, 0.09, 3.6, 8);
      p.sy *= 1 - k;
      p.y -= bounce(s, d.stop, 0.035, 0.16, 0.2);
    }
  };
}

function raysSvg(c: Scheme, w: number, hh: number, cx: number, cy: number): string {
  const n = 18;
  const R = Math.hypot(w, hh);
  let d = '';
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = a0 + Math.PI / n;
    d += `M${cx.toFixed(1)} ${cy.toFixed(1)}L${(cx + R * Math.cos(a0)).toFixed(0)} ${(cy + R * Math.sin(a0)).toFixed(0)}L${(cx + R * Math.cos(a1)).toFixed(0)} ${(cy + R * Math.sin(a1)).toFixed(0)}Z`;
  }
  // Halftone: rows of round dashes that shrink away from the edges.
  let dots = '';
  const step = 15;
  const visibleTop = hh * 0.206;
  const visibleBottom = hh * 0.794;
  for (let i = 0; i < 9; i++) {
    const r = 11.5 * (1 - i / 9.5);
    const off = i % 2 ? step / 2 : 0;
    for (const y of [visibleBottom - 2 - i * 8.5, visibleTop + 2 + i * 8.5]) {
      dots += `<path d="M${off} ${y.toFixed(1)}H${w.toFixed(0)}" stroke-width="${r.toFixed(1)}"/>`;
    }
  }
  return (
    `<svg viewBox="0 0 ${w.toFixed(0)} ${hh.toFixed(0)}" preserveAspectRatio="none"><path d="${d}" fill="${c.ray}"/>` +
    `<g stroke="${c.deep}" stroke-linecap="round" stroke-dasharray="0 ${step}" fill="none">${dots}</g></svg>`
  );
}
