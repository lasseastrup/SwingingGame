/**
 * The game's title in its own lettering (`lettering/word.ts`): as one picture for the loader, the
 * credits and the rotate card, and as a thing with moving parts for the menu, whose question mark is
 * loose from the start and falls off for good when the story is over (VISION §4).
 */
import { h } from './dom';
import { QUESTION } from './lettering/glyphs';
import { bleed, layoutWord, letterSprite, PAINTS, questionParts, TITLE_SHAPE, wordArt, type LetterSprite } from './lettering/word';
import { bake, bounce, ease, lerp, quirk, release, ring, span, type Choreo } from './motion';

const LEAD = 'CAR WITH';
/** "CAR WITH" beside the size of "ARMS?", and how far the rows overlap (parts of the row's size). */
const RATIO = 0.52;
const TUCK = 0.24;

export interface LogoOptions {
  /** Accessible name. */
  title?: string;
  /** The question has been answered. */
  finished?: boolean;
  /** Another word in place of "ARMS?". */
  word?: string;
}

/** The title as an SVG string that scales to its box. */
export function logoSvg(o: LogoOptions = {}): string {
  const word = o.word ?? (o.finished ? 'ARMS.' : 'ARMS?');
  const a = wordArt(LEAD, { paint: PAINTS.teal });
  const b = wordArt(word, { paint: PAINTS.orange });
  const y = (a.height - TUCK * 100) * RATIO;
  const w = Math.max(b.width, a.width * RATIO + 5);
  const n = (v: number) => v.toFixed(1);
  const at = (s: string, x: number, top: number, width: number, height: number) =>
    s.replace('<svg ', `<svg x="${n(x)}" y="${n(top)}" width="${n(width)}" height="${n(height)}" `).replace(/ role="img" aria-label="[^"]*"/, '');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(w)} ${n(y + b.height)}" role="img" aria-label="${o.title ?? `Car With ${word[0]}${word.slice(1).toLowerCase()}`}">` +
    `${at(a.svg, 5, 0, a.width * RATIO, a.height * RATIO)}${at(b.svg, 0, y, b.width, b.height)}</svg>`
  );
}

/** Where the question mark's dot has to go to be a full stop (em of the word). */
const STOP_DX = (() => {
  const q = layoutWord('ARMS?').letters[4];
  const s = layoutWord('ARMS.').letters[4];
  return (s.x + s.glyph.w / 2 - (q.x + QUESTION.dotX)) / 100;
})();

export class Logo {
  /** Sized by its font size: 1 em is the height of the capitals in "ARMS". */
  readonly el = h('h1', { class: 'lg', 'aria-label': 'Car With Arms?' });
  /** What is left of the question, where the menu wants it to lie. */
  readonly fallen = h('div', { class: 'lg__fallen', 'aria-hidden': 'true' });
  private readonly lead: HTMLElement[] = [];
  private readonly word: HTMLElement[] = [];
  private readonly mark: HTMLElement;
  private readonly hook: HTMLElement;
  private readonly dot: HTMLElement;
  private finished: boolean | null = null;

  constructor(cat: string) {
    const { side, bottom } = bleed(TITLE_SHAPE);
    const tall = (100 + side + bottom) / 100;
    const row = (cls: string) => h('span', { class: cls, 'aria-hidden': 'true' });
    const top = row('lg__lead');
    top.style.fontSize = `${RATIO}em`;
    for (const l of layoutWord(LEAD).letters) this.lead.push(place(top, letterSprite(l.glyph, TITLE_SHAPE, PAINTS.teal), l.x));
    const main = row('lg__word');
    main.style.top = `${((tall - TUCK) * RATIO).toFixed(3)}em`;
    const letters = layoutWord('ARMS?').letters;
    for (const l of letters.slice(0, 4)) this.word.push(place(main, letterSprite(l.glyph, TITLE_SHAPE, PAINTS.orange), l.x));
    const { hook, dot } = questionParts(TITLE_SHAPE, PAINTS.orange);
    this.mark = h('span', { class: 'lg__q' });
    this.mark.style.left = `${letters[4].x / 100}em`;
    this.dot = place(this.mark, dot, 0);
    this.hook = place(this.mark, hook, 0);
    main.append(this.mark);
    this.el.append(top, main);
    this.el.style.width = `${((layoutWord('ARMS?').width + 2 * side) / 100).toFixed(3)}em`;
    this.el.style.height = `${((tall - TUCK) * RATIO + tall).toFixed(3)}em`;
    // The same hook lying down, and who has made himself comfortable on it.
    const lying = h('span', { class: 'lg__hook' });
    lying.innerHTML = hook.svg;
    const him = h('span', { class: 'lg__cat' });
    him.innerHTML = cat;
    this.fallen.append(lying, him);
  }

  /**
   * The story is over, or not (yet). Told so while the player has seen the question mark in place, it
   * falls in front of them; told so first thing, it fell long ago.
   */
  setFinished(on: boolean, calm: boolean): void {
    const before = this.finished;
    if (before === on) return;
    this.finished = on;
    this.el.classList.toggle('is-finished', on);
    this.fallen.classList.toggle('is-here', on);
    this.el.setAttribute('aria-label', on ? 'Car With Arms.' : 'Car With Arms?');
    this.dot.style.transform = on ? `translateX(${STOP_DX.toFixed(3)}em)` : '';
    if (on && before === false && !calm) this.fall();
  }

  /** The letters arrive. Seconds until they all stand. */
  enter(): number {
    const land = (at: number, i: number, amp: number): Choreo => (t, p) => {
      const u = span(t, at - 0.17, at);
      p.o = u > 0 ? 1 : 0;
      p.y = -1.5 * (1 - ease.in2(u));
      p.r = 14 * quirk(i, 3) * (1 - u) + ring(t, at, 5 * quirk(i, 1), 2.7, 5.5);
      const s = release(t, at, amp, 3.1, 8);
      p.sx = u < 1 ? 0.94 : 1 + s;
      p.sy = u < 1 ? 1.08 : 1 - s;
    };
    const end = 1.5;
    this.lead.forEach((l, i) => clean(bake(l, land(0.2 + i * 0.03, i, 0.16), end)));
    this.word.forEach((l, i) => clean(bake(l, land(0.5 + i * 0.065, i + 9, 0.22), end)));
    if (!this.finished) clean(bake(this.mark, land(0.86, 20, 0.2), end));
    return 1.1;
  }

  /** It hangs by a corner, thinks about it, and lets go. */
  private fall(): void {
    const loose = 1.3;
    const slip = 3.1;
    const land = 3.75;
    bake(this.hook, (t, p) => {
      // Swinging from its upper right shoulder, which stays where it is, until its weight is below it.
      const a = t < loose ? 0 : -47 * (1 - Math.exp(-2.1 * (t - loose)) * Math.cos(7.4 * (t - loose)));
      const rad = (a * Math.PI) / 180;
      const [px, py] = [0.26, -0.3];
      p.r = a;
      p.x = px - (px * Math.cos(rad) - py * Math.sin(rad));
      p.y = py - (px * Math.sin(rad) + py * Math.cos(rad));
      const s = t - slip;
      if (s > 0) {
        p.y += 0.3 * s + 9 * s * s;
        p.r -= 120 * s;
        p.o = s > 0.6 ? 0 : 1;
      }
    }, land + 0.4);
    // The dot looks after it, then hops up beside the word.
    const from = land + 0.55;
    const stop = from + 0.32;
    bake(this.dot, (t, p) => {
      const u = span(t, from, stop);
      p.x = lerp(0, STOP_DX, u);
      p.y = -0.42 * 4 * u * (1 - u) + (t > loose && t < from ? 0.012 * Math.sin(t * 40) * span(t, slip, slip + 0.1) : 0);
      const s = release(t, stop, 0.22, 3.4, 8);
      p.sx = u >= 1 ? 1 + s : 1;
      p.sy = u >= 1 ? 1 - s : 1;
    }, stop + 0.8);
    const [hook, cat] = this.fallen.children;
    bake(hook, (t, p) => {
      const u = span(t, land - 0.3, land);
      p.o = u > 0 ? 1 : 0;
      p.y = -5 * (1 - ease.in2(u)) - bounce(t, land, 0.45, 0.34, 0.35);
      p.r = 40 * (1 - u) + ring(t, land, -14, 2.4, 5);
    }, land + 1.4);
    const sits = land + 1.25;
    bake(cat, (t, p) => {
      const u = span(t, sits - 0.26, sits);
      p.o = u > 0 ? 1 : 0;
      p.y = -4 * (1 - ease.in2(u));
      const s = release(t, sits, 0.24, 2.6, 6);
      p.sx = u < 1 ? 0.9 : 1 + s;
      p.sy = u < 1 ? 1.12 : 1 - s;
    }, sits + 1);
  }
}

/** Keep nothing of an entrance once it is over: the resting styles take over again. */
function clean(a: Animation | null): void {
  if (a) a.onfinish = () => a.cancel();
}

function place(row: HTMLElement, s: LetterSprite, x: number): HTMLElement {
  const el = h('span', { class: 'lg__l' });
  const { side } = bleed(TITLE_SHAPE);
  el.style.cssText = `left:${((x + s.x + side) / 100).toFixed(3)}em;top:${((s.y + side) / 100).toFixed(3)}em;width:${(s.w / 100).toFixed(3)}em;height:${(s.h / 100).toFixed(3)}em`;
  el.innerHTML = s.svg;
  row.append(el);
  return el;
}
