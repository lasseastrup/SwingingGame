/** Things several recipes are built from: a hand landing, air moving, metal, coins, rubber, a bouncing object. */
import { RATE, band, clicks, drive, fall, filter, gain, glide, high, level, low, make, mix, modes, noise, put, quiet, resonate, squash, tone } from './synth.mjs';

/**
 * A palm landing. A clap is a click of air and a few milliseconds of resonance in the hollow of the
 * hands: `cup` (Hz) says how hollow they are, `flat` how much bare skin there is. The fingers arrive
 * a moment after the palm.
 */
export function smack(r, { cup = 760, flat = 1900, length = 0.05, fingers = 0.45, edge = 0.7, air = 0.35 } = {}) {
  const one = (g, d) => {
    const n = noise(0.3, r);
    const open = (t60) => (t) => (1 - Math.exp(-t / 0.0004)) * 10 ** ((-3 * t) / t60);
    return [
      mix(
        [low(gain(high(n, 2600), fall(0.009)), 9500), 0, edge * 0.8],
        [gain(band(n, cup * r.about(0.05), 2.4), open(length * 1.5)), 0, 5.2],
        [gain(band(n, cup * 0.52 * r.about(0.08), 2), open(length * 1.3)), 0, 2.4],
        [gain(band(n, flat * r.about(0.06), 1.3), open(length)), 0, 2],
        [gain(band(n, 5200, 0.8), open(length * 0.7)), 0, air],
      ),
      d,
      g,
    ];
  };
  return level(mix(one(1, 0), one(fingers, r.range(0.006, 0.011)), one(fingers * 0.45, r.range(0.015, 0.021))));
}

/** The weight behind it: a drop from `from` to `to` Hz. */
export const thump = (from, to, t60, { drop = 0.05, soft = 0.0015 } = {}) =>
  gain(tone(t60 * 1.3, glide([0, from], [drop, to * 1.12], [drop * 3, to]), 'sine'), (t) => (1 - Math.exp(-t / soft)) * 10 ** ((-3 * t) / t60));

/** Air going past: a hill of noise whose colour follows `path` (Hz over time). */
export function whoosh(r, sec, path, { q = 1.1, top = 0.45, sharp = 2, breath = 0.5 } = {}) {
  const hill = (t) => {
    const u = t / sec;
    const v = u < top ? u / top : (1 - u) / (1 - top);
    return Math.max(0, v) ** sharp;
  };
  const a = filter(noise(sec, r), 'band', path, q);
  const b = filter(noise(sec, r, 'pink'), 'band', (t) => path(t) * 0.42, q * 0.8);
  const c = filter(noise(sec, r), 'band', (t) => Math.min(15000, path(t) * 2.7), q * 0.7);
  return level(gain(mix([a, 0, 1], [b, 0, 1.5], [c, 0, breath * 0.5]), hill));
}

/** Rubber stretched over something: stick and slip, `path` its pitch, `grain` how rough. */
export function squeak(r, sec, path, { grain = 0.35, bright = 1, shape = null } = {}) {
  let wob = 0;
  const drift = make(sec, () => (wob += (r.next() * 2 - 1 - wob) * 0.002));
  const f = (t) => path(t) * (1 + 0.25 * grain * drift[Math.min(drift.length - 1, Math.floor(t * RATE))]);
  const x = tone(sec, f, 0.22);
  const y = mix([band(x, 1500, 1.2), 0, 1.4], [band(x, 2900, 1.6), 0, bright], [band(x, 700, 1.2), 0, 0.8]);
  const u = shape ?? ((t) => Math.min(1, t / 0.012) * Math.min(1, (sec - t) / 0.03));
  return level(gain(y, (t) => Math.max(0, u(t))));
}

/** A cork: the air in the neck rings as it opens. */
export function cork(r, f = 480, { up = 2.1, t60 = 0.055, wet = 1 } = {}) {
  const pop = gain(tone(0.12, glide([0, f], [0.018, f * up], [0.05, f * up * 1.15])), (t) => (1 - Math.exp(-t / 0.0003)) * 10 ** ((-3 * t) / t60));
  const front = gain(noise(0.03, r), fall(0.006));
  return level(mix([pop, 0, 1], [band(front, f * 3.2, 1.2), 0, 0.9 * wet], [high(front, 3000), 0, 0.35]));
}

/** Boi-oi-oing: a steel strip let go. `f` its note, `wag` how fast it wags at first (Hz). */
export function boing(r, f = 118, { sec = 0.95, wag = 15, depth = 0.22, bright = 1 } = {}) {
  const swing = (t) => Math.sin(2 * Math.PI * (wag * t - (wag * 0.28 * t * t) / sec));
  const h = (t) => f * (1 + depth * Math.exp(-t * 3.2) * swing(t)) * (1 + 0.25 * Math.exp(-t * 30));
  const reed = tone(sec, h, 'saw');
  // The mouth of a jew's harp: a resonance that opens and shuts with the wag.
  const mouth = filter(reed, 'band', (t) => 900 * (1 + 0.75 * Math.exp(-t * 1.6) * swing(t)) + 300, 3.4);
  const strip = modes(sec, [[f * 6.27, 0.5, 0.3], [f * 17.5, 0.35, 0.16], [f * 34, 0.2, 0.08]], { touch: 0.0002, r });
  const y = mix([mouth, 0, 1.5 * bright], [low(reed, 420), 0, 0.5], [strip, 0, 0.45]);
  return level(gain(y, (t) => (1 - Math.exp(-t / 0.0015)) * 10 ** ((-3 * t) / (sec * 0.95))));
}

/** A coin: a small disc of hard metal. `f` its lowest ring. */
export function coin(r, f = 4200, t60 = 0.32) {
  const list = [[f, 1, t60, r.range(9, 25)], [f * 1.53, 0.7, t60 * 0.7], [f * 2.32, 0.45, t60 * 0.5], [f * 2.93, 0.3, t60 * 0.35]];
  return modes(t60 * 1.4, list, { touch: 0.00006, r });
}

/** Coins on a counter: `n` of them, most at first. */
export function coins(r, n, sec, { f = 3900, wide = 0.4 } = {}) {
  const y = quiet(sec + 0.5);
  for (let i = 0; i < n; i++) {
    const u = (i + r.next()) / n;
    put(y, coin(r, f * r.about(wide), r.range(0.08, 0.36)), sec * u ** 1.5, (1 - 0.65 * u) * r.range(0.4, 1));
  }
  return level(y);
}

/**
 * Something thrown down: hit after hit, each `keep` as fast as the one before, until it lies still.
 * `hit(i)` makes one contact.
 */
export function tumble(r, hit, { first = 0.22, keep = 0.68, n = 6, loss = 0.72 } = {}) {
  const parts = [];
  let t = 0;
  let step = first;
  let g = 1;
  for (let i = 0; i < n; i++) {
    parts.push([hit(i), t, g * r.range(0.75, 1)]);
    t += step * r.range(0.8, 1.2);
    step *= keep;
    g *= loss;
  }
  return mix(...parts);
}

/**
 * What makes struck metal sound like metal rather than like bells: dozens of modes nobody could
 * count, packed above the ones one hears as notes, gone in a moment.
 */
export const hash = (r, { from = 1800, to = 11000, n = 46, t60 = 0.09 } = {}) =>
  level(
    modes(
      t60 * 1.5,
      Array.from({ length: n }, () => {
        const f = from * (to / from) ** r.next();
        return [f, r.range(0.2, 1), t60 * (from / f) ** 0.4 * r.range(0.5, 1.2)];
      }),
      { touch: 0.00003, r },
    ),
  );

/** Metal: its notes, struck with something that touches for `touch` seconds, and its hash (`bright` 0–1). */
export const metal = (r, sec, list, { touch = 0.0005, bend = 0, bright = 0.3, t60 = 0.09, from = 1800 } = {}) =>
  mix([level(modes(sec, list, { touch, bend, r })), 0, 1], [hash(r, { t60, from }), 0, bright]);

/** Thin sheet metal: a crowd of modes from `f` up, beating against each other. */
export function sheet(r, f, n, t60, { spread = 1.23, wobble = 5, tilt = 0.6 } = {}) {
  return Array.from({ length: n }, (_, i) => {
    const h = f * spread ** i * r.about(0.05);
    return [h, 1 / (1 + i) ** tilt * r.range(0.6, 1), t60 / (1 + i * 0.12), r.range(0.3, 1) * wobble];
  });
}

/**
 * A disc rolling itself to rest on the road: it leans further and further over, so the rim comes
 * round faster and faster while there is less and less in it, and then it stops dead.
 */
export function spinDown(r, list, { sec = 2.2, from = 4.2, to = 52, touch = 0.0005 } = {}) {
  const y = quiet(sec + 0.35);
  const x = quiet(sec + 0.05);
  let t = 0;
  while (t < sec) {
    const u = t / sec;
    const rate = from / (1 - u * (1 - (from / to) ** 1.25)) ** 0.8;
    const g = (1 - u) ** 0.45 * r.range(0.72, 1);
    const o = Math.round(t * RATE);
    const w = Math.max(2, Math.round(touch * RATE * (1.3 - 0.5 * u)));
    for (let i = 0; i < w && o + i < x.length; i++) x[o + i] += g * Math.sin((Math.PI * i) / w) * (i & 1 ? 0.8 : 1);
    t += (1 / rate) * r.range(0.93, 1.07);
  }
  // Between the knocks the rim grinds.
  const grind = gain(band(noise(sec, r), 2400, 0.8), (s) => 0.012 + 0.05 * (s / sec) ** 2);
  put(y, resonate(mix(x, grind), list), 0, 1);
  put(y, modes(0.2, list.map(([f, a, d]) => [f, a, d * 0.25]), { touch: 0.0006, r }), sec + 0.012, 0.35);
  return level(y);
}

/** A sheet of steel, a hubcap: dished, so its rings are far apart. */
export const HUBCAP = [[418, 0.8, 0.5], [702, 1, 0.42], [1130, 0.85, 0.36], [1583, 0.6, 0.3], [2290, 0.5, 0.24], [3130, 0.4, 0.18], [4470, 0.25, 0.12]];

/** Paper: crackles in a rush of high noise. */
export function paper(r, sec, { rate = 420, f = 3200, flaps = 0, shape = null } = {}) {
  const x = mix([band(clicks(sec, r, rate, 0.15), f, 0.7), 0, 3], [band(noise(sec, r), f * 1.5, 0.8), 0, 0.16], [band(noise(sec, r, 'pink'), 700, 0.7), 0, 0.12]);
  const flap = flaps ? (t) => 0.25 + 0.75 * Math.max(0, Math.sin(2 * Math.PI * flaps * t * (1 - (0.2 * t) / sec))) ** 1.6 : () => 1;
  const s = shape ?? ((t) => Math.min(1, t / 0.01) * (1 - t / sec) ** 1.2);
  return level(gain(x, (t) => flap(t) * Math.max(0, s(t))));
}

/** Wet: a mass of bubbles and slaps with the top taken off. */
export function splat(r, { sec = 0.42, f = 420, wet = 1 } = {}) {
  const y = quiet(sec);
  put(y, gain(low(noise(sec, r), 1500, 0.9), (t) => (1 - Math.exp(-t / 0.0015)) * 10 ** ((-3 * t) / 0.12)), 0, 1.3);
  put(y, gain(band(noise(sec, r), 2600, 0.8), fall(0.05, 0.001)), 0, 0.8);
  for (let i = 0; i < 26 * wet; i++) {
    const t = 0.01 + 0.8 * sec * r.next() ** 1.8;
    const h = f * r.range(0.7, 4.2);
    put(y, gain(tone(0.05, glide([0, h], [0.04, h * r.range(1.3, 2.4)])), (s) => Math.sin(Math.PI * Math.min(1, s / 0.05)) ** 2 * Math.exp(-s * 40)), t, r.range(0.12, 0.5) * (1 - t / sec));
  }
  return level(y);
}

/** Wood: a knock with a dead ring. `f` its body. */
export const wood = (r, f = 320, { t60 = 0.09, hard = 0.0005, n = 6 } = {}) =>
  modes(t60 * 1.6, Array.from({ length: n }, (_, i) => [f * [1, 1.72, 2.57, 3.9, 5.4, 7.3][i] * r.about(0.06), [1, 0.8, 0.6, 0.45, 0.3, 0.2][i], t60 / (1 + 0.25 * i)]), { touch: hard, r });

/** Something giving way: a crack, and splinters after it. */
export function splinter(r, sec = 0.4, { f = 1500, n = 26 } = {}) {
  const y = quiet(sec);
  for (let i = 0; i < n; i++) {
    const t = i ? sec * 0.85 * r.next() ** 2.2 : 0;
    put(y, wood(r, f * r.range(0.35, 1.9), { t60: r.range(0.015, 0.05), hard: 0.0001, n: 5 }), t, (i ? r.range(0.1, 0.55) : 1) * (1 - t / sec));
  }
  return level(mix([y, 0, 1], [gain(high(noise(sec, r), 1800), fall(0.03)), 0, 0.5]));
}

/** Glass breaking or tinkling: `n` slivers. */
export function glass(r, sec, n, { f = 3400, ring = 0.25 } = {}) {
  const y = quiet(sec + ring);
  for (let i = 0; i < n; i++) {
    const t = sec * r.next() ** 1.9;
    const h = f * r.range(0.6, 2.6);
    put(y, modes(ring, [[h, 1, ring * r.range(0.3, 1)], [h * 1.58, 0.6, ring * 0.5], [h * 2.21, 0.4, ring * 0.3]], { touch: 0.00005, r }), t, r.range(0.1, 0.7) * (1 - 0.6 * (t / sec)));
  }
  return level(y);
}

/** Keep the front of a sound and squeeze the rest up under it: what makes a hit feel near. */
export const fat = (x, amount = 1.6) => level(squash(drive(level(x), amount), { over: -14, ratio: 3, attack: 0.006, release: 0.07, up: 4 }));

/** A bell-like tone in tune: `f` with near-harmonic partials. */
export const chimeTone = (r, f, t60 = 1, { hard = 0.00012, soft = false } = {}) =>
  modes(t60 * 1.25, [[f, 1, t60, 0], [f * 2.003, 0.36, t60 * 0.62], [f * 3.01, 0.2, t60 * 0.4], [f * 4.17, soft ? 0.04 : 0.13, t60 * 0.22], [f * 5.43, soft ? 0.02 : 0.09, t60 * 0.13], [f * 8.9, soft ? 0.01 : 0.05, 0.05]], { touch: hard, r });

