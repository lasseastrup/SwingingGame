/**
 * What each word does once it has landed and been read: the A of PIZZA turns out to be a slice, HAT
 * loses one to the wind, LEGS gets up and leaves. One idea per word, over in a second, never in the way
 * of reading it. A word without an entry simply stands there being the title.
 */
import type { Letter } from './card';
import type { TitleTiming } from './timing';
import { glove, hose } from '../art/glove';
import { area, box, draw, marks, part, poly, svg, tube, type Part } from '../art/ink';
import { cow, moonFace, pizzaSlice, ticket, topHat, TOY, wheel } from '../art/props';
import { h } from '../dom';
import { bake, bounce, ease, quirk, release, ring, span, type Choreo, type Pose } from '../motion';

/** Replaces the hand that takes the card away: how the letters leave by themselves. */
export type Exit = (s: number, p: Pose, behind: number) => void;

export interface GagStage {
  t: TitleTiming;
  /** Pixels per em of the word. */
  size: number;
  /** The word's width (em), first centreline to last. */
  width: number;
  /** The word's row: children are placed in em, from the first letter's centreline and the capitals' top. */
  row: HTMLElement;
  letters: Letter[];
  lead: Letter[];
  /** The screen, in em. */
  screen: { w: number; h: number };
  /** How far the word is going to stand up (em): what is pinned above it makes room. */
  rise: number;
  /** The usual way out, for things lying on the word `behind` em from the hand that takes it. */
  leave(behind: number): Choreo;
}

type Gag = (g: GagStage) => Exit | void;

/** When it starts: long enough after the slam to have read the word. */
const START = 0.72;

/** Put a drawing on the row, in em: `x`, `y` its centre. */
function put(g: GagStage, markup: string, x: number, y: number, size: number, o: { behind?: boolean; into?: HTMLElement; origin?: string; cls?: string } = {}): HTMLElement {
  const el = h('div', { class: `tc-prop${o.cls ? ` ${o.cls}` : ''}` });
  el.style.cssText = `left:${x - size / 2}em;top:${y - size / 2}em;width:${size}em;height:${size}em;${o.origin ? `transform-origin:${o.origin}` : ''}`;
  el.innerHTML = markup;
  const into = o.into ?? g.row;
  if (o.behind) into.prepend(el);
  else into.append(el);
  return el;
}

/** The same inside a letter, so it goes where the letter goes; `x`, `y` from the letter's own centreline origin. */
function wear(l: Letter, g: GagStage, markup: string, x: number, y: number, size: number, o: { behind?: boolean; origin?: string } = {}): HTMLElement {
  return put(g, markup, x - l.sprite.x / 100, y - l.sprite.y / 100, size, { ...o, into: l.el });
}

/** Props are outlined as heavily as the letters they stand among. */
const pic = (parts: Part[], ink = 5.4): string => svg(draw(parts, { ink }), '-8 -8 116 116');
const letter = (g: GagStage, ch: string, nth = 0): Letter | undefined => g.letters.filter((l) => l.ch === ch)[nth];

/** A letter jumps, spins, and comes down as something else. */
function turnInto(g: GagStage, l: Letter, markup: string, size: number, y: number, at: number, turn = 0): HTMLElement {
  const face = l.el.firstElementChild!;
  const thing = wear(l, g, markup, l.sprite.w / 200 + l.sprite.x / 100, y, size);
  const swap = at + 0.24;
  bake(face, (s, p) => void (p.o = s < swap ? 1 : 0), g.t.end);
  bake(thing, (s, p) => {
    p.o = s < swap ? 0 : 1;
    p.r = turn;
  }, g.t.end);
  l.extra.push((s, p) => {
    const w = span(s, at - 0.14, at) * (1 - span(s, at, at + 0.05));
    p.sy *= 1 - 0.2 * w;
    p.sx *= 1 + 0.12 * w;
    const u = span(s, at, at + 0.46);
    p.y -= 0.42 * 4 * u * (1 - u);
    if (u > 0 && u < 1) p.sx *= Math.max(0.04, Math.abs(Math.cos(u * Math.PI)));
    const k = release(s, at + 0.46, 0.24, 3.2, 7.5);
    p.sy *= 1 - k;
    p.sx *= 1 + k * 0.7;
    p.r += ring(s, at + 0.46, 7, 2.2, 4);
  });
  // The neighbours notice.
  for (const other of g.letters) {
    if (other === l) continue;
    const d = other.i - l.i;
    if (Math.abs(d) > 2) continue;
    other.extra.push((s, p) => {
      p.r += ring(s, at + 0.46, (d > 0 ? 6 : -6) / Math.abs(d), 2.3, 5);
      p.y -= Math.max(0, ring(s, at + 0.46, 0.07 / Math.abs(d), 2.2, 6));
    });
  }
  return thing;
}

const pizza: Gag = (g) => {
  const a = letter(g, 'A');
  if (!a) return;
  const at = g.t.word + START;
  // A slice stood on its crust is an A. It always was.
  const slice = pic(pizzaSlice());
  turnInto(g, a, slice, 2.02, 0.47, at, 180);
  // Cheese lets go of the crust, slowly.
  const drip = (x: number, len: number, delay: number) => {
    const el = h('div', { class: 'tc-prop' });
    el.style.cssText = `left:${x - a.sprite.x / 100}em;top:${0.96 - a.sprite.y / 100}em;width:.3em;height:${len}em;transform-origin:50% 0`;
    const n = len * 100;
    const drop = `M-2 -20L-4 ${n - 16}A7.5 7.5 0 1 0 7 ${n - 16}L5 -20Z`;
    el.innerHTML = `<svg viewBox="-15 0 30 ${n}"><path d="${drop}" fill="#0b1030" stroke="#0b1030" stroke-width="12" stroke-linejoin="round"/><path d="${drop}" fill="#ffcf3f"/><path d="M-1 ${n - 12}V${n - 11}" stroke="#fff0ac" stroke-width="3.4" stroke-linecap="round"/></svg>`;
    a.el.prepend(el);
    bake(el, (s, p) => {
      const u = ease.out3(span(s, at + 0.55 + delay, at + 1.7 + delay));
      p.sy = Math.max(0.001, u * (1 + 0.06 * Math.sin(s * 5)));
      p.o = u > 0 ? 1 : 0;
    }, g.t.end);
  };
  drip(0.02, 0.42, 0);
  drip(0.33, 0.32, 0.22);
  drip(0.52, 0.5, 0.1);
};

const hat: Gag = (g) => {
  const a = letter(g, 'A') ?? g.letters[1];
  if (!a) return;
  const at = g.t.word + START;
  const gust = at + 0.85;
  const x = a.cx + g.width / 2;
  const el = put(g, pic(topHat()), x - 0.03, -0.52, 1.14, { origin: '50% 88%' });
  bake(el, (s, p) => {
    const u = span(s, at - 0.3, at);
    p.y = -3.4 * (1 - ease.in2(u));
    p.o = u > 0 ? 1 : 0;
    p.r = -8 + 10 * (1 - u) + ring(s, at, 9, 2, 4.5);
    p.sy *= 1 - release(s, at, 0.22, 3.4, 8);
    // It is a very aerodynamic hat.
    const w = span(s, gust, gust + 1.25);
    if (w > 0) {
      p.x += 5.8 * w * w + 0.28 * Math.sin(w * 9);
      p.y -= 1.9 * ease.out2(w) - 0.34 * Math.sin(w * 11);
      p.r += 40 * w + 22 * Math.sin(w * 10);
    }
  }, g.t.end);
  a.extra.push((s, p) => {
    const k = release(s, at, 0.26, 3.2, 7.5);
    p.sy *= 1 - k;
    p.sx *= 1 + k * 0.7;
  });
  for (const l of [...g.letters, ...g.lead]) {
    l.extra.push((s, p) => {
      const w = span(s, gust - 0.1, gust + 0.18) * (1 - span(s, gust + 0.55, gust + 1.0));
      p.r += 11 * w * (1 + 0.25 * Math.sin(s * 34 + l.i));
      p.x += 0.05 * w;
    });
  }
};

/** Two legs and good shoes for every letter; the question mark hops on one. */
const legs: Gag = (g) => {
  g.rise = 0.31;
  const at = g.t.word + START;
  const run = g.t.out + 0.12;
  const shoe = (flip: boolean) =>
    draw([part(tube('M20 0V46', 13, TOY.coral)), marks(tube('M17 4V34', 3, '#ff9c8b')), part(area('M10 44H29L43 54Q46 63 37 63H12Q8 63 8 57Z', TOY.navy))], { ink: 5 }).replace('<g ', flip ? '<g opacity="1" ' : '<g ');
  g.letters.forEach((l, k) => {
    const mark = l.ch === '?' || l.ch === '.';
    const w = l.sprite.w / 100;
    const spots = mark ? [0.5] : l.ch === 'I' ? [0.36, 0.64] : [0.26, 0.74];
    const phase = k * 0.9;
    spots.forEach((u, j) => {
      const el = h('div', { class: 'tc-prop' });
      // The hip is inside the letter; the leg hangs out below it.
      el.style.cssText = `left:${w * u - 0.2}em;top:${(l.sprite.h - 32) / 100}em;width:.5em;height:.7em;transform-origin:40% 5%`;
      el.innerHTML = `<svg viewBox="0 -4 50 70">${shoe(j > 0)}</svg>`;
      l.el.prepend(el);
      bake(el, (s, p) => {
        const out = ease.back(span(s, at + k * 0.05, at + k * 0.05 + 0.22), 2.4);
        p.sy = Math.max(0.001, out);
        p.o = out > 0 ? 1 : 0;
        const pace = s < run ? 11 : 26;
        const from = at + 0.42;
        const step = span(s, from, from + 0.15);
        const a = (s - (s < run ? 0 : run)) * pace + phase + j * Math.PI;
        p.r = mark ? 6 * Math.sin(a) * step : (s < run ? 17 : 38) * Math.sin(a) * step;
      }, g.t.end);
    });
    l.extra.push((s, p) => {
      const u = ease.back(span(s, at + k * 0.05, at + k * 0.05 + 0.22), 2.4);
      p.y -= 0.31 * u;
      const from = at + 0.42;
      if (s > from && s < run) p.y -= 0.045 * Math.abs(Math.sin((s * 11 + phase) * 1));
      if (mark && s > from) p.y -= 0.12 * Math.abs(Math.sin(s * 5.5));
    });
  });
  // Pushed up by what is standing up under them.
  for (const l of g.lead) l.extra.push((s, p) => void (p.y -= 0.34 * ease.back(span(s, at + 0.08, at + 0.34), 2)));
  return (s, p, behind) => {
    const u = span(s, run + 0.03 * Math.max(0, behind), g.t.end);
    p.x -= 0.12 * span(s, run - 0.1, run) * (1 - span(s, run, run + 0.1));
    p.x += g.screen.w * 1.35 * u * u;
    p.y -= u > 0 ? 0.14 * Math.abs(Math.sin(s * 17 + behind)) : 0;
    p.r += u > 0 ? 9 * Math.min(1, u * 6) : 0;
  };
};

const tickets: Gag = (g) => {
  const at = g.t.word + START;
  // One ticket is a joke, two is a coincidence, and then there is the third.
  const spots = [
    { x: 0.22, y: 0.62, r: -13, size: 1.12, t: at },
    { x: 0.62, y: 0.4, r: 9, size: 1.12, t: at + 0.42 },
    { x: 0.93, y: 0.6, r: -7, size: 1.2, t: at + 0.7 },
  ];
  spots.forEach((o, k) => {
    const el = put(g, pic(ticket(), 5), g.width * o.x, o.y, o.size);
    const leave = g.leave(g.width * (1 - o.x));
    bake(el, (s, p) => {
      const u = span(s, o.t - 0.13, o.t);
      const z = 2.6 - 1.6 * ease.in2(u);
      p.sx = p.sy = z * (1 - release(s, o.t, 0.1, 4, 9));
      p.o = Math.min(1, u * 3);
      p.r = o.r + 26 * (1 - u) + ring(s, o.t, 5, 3, 7);
      p.x = 0.7 * (1 - u);
      leave(s, p);
    }, g.t.end);
    for (const l of [...g.letters, ...g.lead]) {
      l.extra.push((s, p) => {
        const d = Math.exp(-Math.abs(l.cx + g.width / 2 - g.width * o.x) * 0.5);
        p.r += ring(s, o.t, (5 + 3 * k) * d * quirk(l.i, 31 + k), 3, 6);
        p.y += release(s, o.t, 0.05 * d * (1 + k * 0.4), 4, 9);
      });
    }
  });
};

const cows: Gag = (g) => {
  const o = letter(g, 'O');
  if (!o) return;
  const at = g.t.word + START;
  turnInto(g, o, pic(cow()), 2.12, 0.42, at);
  const up = at + 0.75;
  for (const l of [...g.letters, ...g.lead]) {
    l.extra.push((s, p) => {
      const w = ease.inOut(span(s, up + 0.05 * Math.abs(l.cx), up + 0.9));
      p.y -= w * (0.16 + 0.05 * Math.sin(s * 2.1 + l.i * 1.3));
      p.r += w * 6 * Math.sin(s * 1.5 + l.i * 2.1);
    });
  }
  // They do that.
  return (s, p, behind) => {
    const u = span(s, g.t.out + 0.05 * (behind % 1.7), g.t.end);
    p.y -= g.screen.h * 1.3 * u * u;
    p.r += 24 * u * (behind % 2 > 1 ? 1 : -1);
  };
};

const moons: Gag = (g) => {
  const o = letter(g, 'O') ?? null;
  if (!o) return;
  const at = g.t.word + START;
  const asleep = turnInto(g, o, pic(moonFace(false)), 1.72, 0.5, at);
  const awake = wear(o, g, pic(moonFace(true)), o.sprite.w / 200 + o.sprite.x / 100, 0.5, 1.72);
  const wake = at + 1.0;
  asleep.getAnimations?.().forEach((a) => a.cancel());
  bake(asleep, (s, p) => void (p.o = s < at + 0.24 || s >= wake ? 0 : 1), g.t.end);
  bake(awake, (s, p) => void (p.o = s >= wake ? 1 : 0), g.t.end);
  o.extra.push((s, p) => {
    p.y -= bounce(s, wake, 0.16, 0.3, 0.3);
    p.sy *= 1 + release(s, wake, 0.1, 3, 8);
  });
  // Everybody turns to look at it, and is lifted a little.
  for (const l of g.letters) {
    if (l === o) continue;
    l.extra.push((s, p) => {
      const w = ease.inOut(span(s, wake + 0.1, wake + 0.6));
      p.r += (l.i > o.i ? -5 : 5) * w;
      p.y -= 0.05 * w * (1 + Math.sin(s * 2 + l.i));
    });
  }
};

const disguise: Gag = (g) => {
  const at = g.t.word + 0.95;
  const marks_ = g.letters.filter((l) => l.ch === '?');
  const word = g.letters.filter((l) => l.ch !== '?');
  const mark = marks_[0];
  const left = -0.42;
  const right = word[word.length - 1].cx + g.width / 2 + word[word.length - 1].sprite.w / 200 + 0.05;
  const w = (right - left) * 100;
  const c = '#4a8fe0';
  const drawn = draw(
    [
      part(area(poly(0, 22, w, 22, w, 186, 0, 186), '#d9a566')),
      part(area(poly(0, 22, 26, 0, w * 0.52, 0, w * 0.48, 22), '#e8bd82'), area(poly(w * 0.48, 22, w * 0.52, 0, w - 26, 0, w, 22), '#c98f50')),
      marks(area(box(w * 0.45, 24, w * 0.1, 160, 0), '#e9c38c')),
      marks(
        tube(`M${w * 0.18} 142H${w * 0.82}V112Q${w * 0.82} 100 ${w * 0.7} 98L${w * 0.6} 62H${w * 0.36}L${w * 0.28} 98Q${w * 0.18} 100 ${w * 0.18} 114Z`, 6.5, c),
        tube(`M${w * 0.27} 144a17 17 0 1 0 34 0a17 17 0 1 0 -34 0`, 6.5, c),
        tube(`M${w * 0.65} 144a17 17 0 1 0 34 0a17 17 0 1 0 -34 0`, 6.5, c),
        tube(`M${w * 0.48} 64V98`, 5, c),
        tube(`M${w * 0.78} 118H${w * 0.8}`, 6, c),
      ),
    ],
    { ink: 9 },
  );
  const boxEl = h('div', { class: 'tc-prop' });
  boxEl.style.cssText = `left:${left}em;top:-0.54em;width:${w / 100}em;height:1.92em;transform-origin:50% 100%`;
  boxEl.innerHTML = `<svg viewBox="-9 -9 ${w + 18} 204">${drawn}</svg>`;
  g.row.append(boxEl);
  const peek = (s: number) => {
    // Looks out twice. Nobody is fooled either time.
    const a = Math.sin(Math.PI * span(s, at + 0.75, at + 1.15));
    const b = Math.sin(Math.PI * span(s, at + 1.35, at + 1.65));
    return 0.3 * Math.max(0, a) + 0.18 * Math.max(0, b);
  };
  const go = g.t.out;
  const shuffle = (s: number, p: Pose, lag: number) => {
    const u = span(s, go + lag, g.t.end);
    if (u <= 0) return;
    p.x += g.screen.w * 1.35 * (0.35 * u + 0.65 * u * u * u);
    p.y -= 0.06 * Math.abs(Math.sin(s * 26 + lag * 10));
    p.r += 1.6 * Math.sin(s * 26);
  };
  bake(boxEl, (s, p) => {
    const u = span(s, at - 0.26, at);
    p.y = -4 * (1 - ease.in2(u)) - peek(s);
    p.o = u > 0 ? 1 : 0;
    const k = release(s, at, 0.16, 3.2, 8);
    p.sy *= 1 - k;
    p.sx *= 1 + k * 0.4;
    p.r += -2.5 * peek(s) * 6;
    shuffle(s, p, 0);
  }, g.t.end);
  for (const l of word) l.extra.push((s, p) => void (p.o *= s > at - 0.02 && peek(s) < 0.01 ? 0 : 1));
  mark?.extra.push((s, p) => {
    p.y -= bounce(s, at, 0.34, 0.36, 0.3);
    p.r += ring(s, at, 16, 2, 4);
  });
  return (s, p, behind) => {
    // The question mark was not told about the plan.
    if (behind === 0) shuffle(s, p, 0.12);
    else shuffle(s, p, 0);
  };
};

/** Two gloves that have found each other. */
const CLASP = svg(
  hose('M-6 40Q4 60 22 54', 13, { ink: 6 }) +
    hose('M106 40Q96 60 78 54', 13, { ink: 6 }) +
    draw(
      [
        part(area(box(18, 38, 13, 32, 6), '#ffffff')),
        part(area(box(69, 38, 13, 32, 6), '#ffffff')),
        part(area(box(28, 36, 44, 36, 15), '#ffffff'), tube('M36 38L44 32', 12, '#ffffff')),
        marks(tube('M46 44H66', 3.6, TOY.ink), tube('M46 53H68', 3.6, TOY.ink), tube('M46 62H66', 3.6, TOY.ink)),
      ],
      { ink: 6 },
    ),
  '-14 0 128 100',
);

/** Everybody takes the next one's hand, and they sway. */
const friends: Gag = (g) => {
  const at = g.t.word + START;
  const word = g.letters.filter((l) => l.ch !== '?');
  const beat = (s: number) => span(s, at + 0.55, at + 0.9) * Math.sin((s - at) * 5.2);
  word.forEach((l, k) => {
    l.extra.push((s, p) => {
      const on = at + k * 0.055;
      p.y -= bounce(s, on, 0.1, 0.24, 0.25);
      p.r += 7 * beat(s);
      p.y -= 0.05 * Math.abs(beat(s));
      p.x += 0.035 * beat(s);
    });
    const next = word[k + 1];
    if (!next) return;
    const x = (l.cx + l.sprite.w / 200 + next.cx - next.sprite.w / 200) / 2 + g.width / 2;
    const leave = g.leave(g.width / 2 - l.cx);
    const el = put(g, CLASP, x, 0.66 + 0.05 * (k % 2), 0.8);
    bake(el, (s, p) => {
      const u = span(s, at + k * 0.055, at + k * 0.055 + 0.2);
      const z = u <= 0 ? 0 : ease.back(u, 3);
      p.sx = p.sy = Math.max(0.001, z);
      p.o = u > 0 ? 1 : 0;
      p.y = -0.05 * Math.abs(beat(s));
      p.x = 0.05 * beat(s);
      p.r = 9 * beat(s);
      leave(s, p);
    }, g.t.end);
  });
};

/** It is in the coat. Everyone else worked this out years ago. */
const wheels: Gag = (g) => {
  g.rise = 0.17;
  const at = g.t.word + START;
  const run = g.t.out + 0.1;
  const spoke = svg(draw([...wheel(50, 50, 42), marks(tube('M50 18V30', 7, TOY.cream), tube('M50 70V82', 7, TOY.cream), tube('M18 50H30', 7, TOY.cream), tube('M70 50H82', 7, TOY.cream))], { ink: 7 }), '-2 -2 104 104');
  const roll = (s: number) => 0.12 * Math.sin(Math.max(0, s - at - 0.45) * 7) * span(s, at + 0.45, at + 0.7) * (1 - span(s, run - 0.1, run));
  g.letters.forEach((l, k) => {
    const w = l.sprite.w / 100;
    const spots = l.ch === '?' || l.ch === '.' ? [0.5] : w < 0.8 ? [0.5] : [0.27, 0.73];
    for (const u of spots) {
      const el = put(g, spoke, w * u, (l.sprite.h - 14) / 100, 0.44, { into: l.el });
      bake(el, (s, p) => {
        const z = ease.back(span(s, at + k * 0.04, at + k * 0.04 + 0.18), 2.6);
        p.sx = p.sy = Math.max(0.001, z);
        p.o = z > 0 ? 1 : 0;
        const d = span(s, run, g.t.end);
        p.r = (roll(s) * 260 + g.screen.w * 1.4 * d * d * 260) % 360000;
      }, g.t.end);
    }
    l.extra.push((s, p) => {
      p.y -= 0.17 * ease.back(span(s, at + k * 0.04, at + k * 0.04 + 0.18), 2.6);
      p.x += roll(s);
      p.r += roll(s) * 34;
    });
  });
  for (const l of g.lead) l.extra.push((s, p) => void (p.y -= 0.22 * ease.back(span(s, at + 0.06, at + 0.28), 2)));
  return (s, p, behind) => {
    const u = span(s, run + 0.012 * Math.max(0, behind), g.t.end);
    p.x -= 0.16 * span(s, run - 0.14, run) * (1 - span(s, run, run + 0.08));
    p.x += g.screen.w * 1.4 * u * u;
    p.r -= 9 * Math.min(1, u * 8);
  };
};

/** The word finds that it has some, and is delighted. */
const arms: Gag = (g) => {
  const at = g.t.word + START;
  const first = g.letters[0];
  const last = g.letters[g.letters.length - 1];
  const arm = (side: -1 | 1, x: number, y: number) => {
    const el = h('div', { class: 'tc-prop' });
    // Drawn from the shoulder at (100, 100) outward and up.
    const reach = 78;
    el.style.cssText = `left:${x - 1.4}em;top:${y - 1.6}em;width:2.8em;height:2.2em;transform-origin:50% 72.7%`;
    const path = `M140 160C${140 + side * 34} 176 ${140 + side * reach} 168 ${140 + side * reach} 108`;
    el.innerHTML = `<svg viewBox="0 0 280 220">${hose(path, 15, { ink: 6 })}</svg>`;
    const hand = h('div', { class: 'tc-prop' });
    const hx = 1.4 + (side * reach) / 100;
    hand.style.cssText = `left:${hx - 0.42}em;top:.34em;width:.84em;height:.84em;transform-origin:50% 92%`;
    hand.innerHTML = svg(`<g transform="${side < 0 ? 'translate(100 0) scale(-1 1)' : ''}">${glove('open', { ink: 6.4 })}</g>`, '-6 -2 112 106');
    el.append(hand);
    g.row.prepend(el);
    const on = at + (side > 0 ? 0.12 : 0);
    const leave = g.leave(side > 0 ? 0.2 : g.width);
    bake(el, (s, p) => {
      const u = span(s, on, on + 0.3);
      const z = u <= 0 ? 0 : ease.back(u, 3.2);
      p.sx = p.sy = Math.max(0.001, z);
      p.o = u > 0 ? 1 : 0;
      p.r = side * (-34 * (1 - ease.out3(u)) + 4 * Math.sin((s - on) * 9) * span(s, on + 0.2, on + 0.5));
      p.sy *= 1 - 0.12 * release(s, on + 0.3, 1, 3, 6);
      leave(s, p);
    }, g.t.end);
    bake(hand, (s, p) => {
      // Hello! And then, on noticing the size of the audience: hello!!
      const wave = span(s, on + 0.24, on + 0.4);
      p.r = side * 4 + 19 * wave * Math.sin((s - on) * 15 + (side > 0 ? 0.8 : 0));
    }, g.t.end);
  };
  arm(-1, 0.06, 0.62);
  arm(1, last.cx + g.width / 2 + 0.16, 0.6);
  first.extra.push((s, p) => void (p.r += ring(s, at, -9, 2.4, 5)));
  last.extra.push((s, p) => void (p.r += ring(s, at + 0.12, 9, 2.4, 5)));
};

const GAGS: [RegExp, Gag][] = [
  [/PIZZA/, pizza],
  [/\bHAT\b/, hat],
  [/LEGS/, legs],
  [/TICKET|CLAMP|FINE/, tickets],
  [/COW/, cows],
  [/DISGUISE|BOX/, disguise],
  [/FRIENDS/, friends],
  [/WHEELS?/, wheels],
  [/MOON/, moons],
  [/\bARMS\b/, arms],
];

export function findGag(word: string): Gag | null {
  const w = word.toUpperCase();
  // A sentence with a full stop has nothing to prove.
  if (!w.includes('?') && !/LEGS/.test(w)) return null;
  return GAGS.find(([re]) => re.test(w))?.[1] ?? null;
}

/** The words that have one, for the workbench. */
export const GAG_WORDS = ['ARMS?', 'PIZZA?', 'HAT?', 'LEGS?', 'TICKET?', 'COW?', 'DISGUISE?', 'FRIENDS?', 'WHEELS?', 'MOON?'] as const;
