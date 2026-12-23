/**
 * The band: every instrument of the score, one note at a time. `roots` are the MIDI notes sampled
 * (the game bends each a third or so to reach its neighbours); a drum has takes instead. Whatever can
 * be held gets a loop, found where the sound best agrees with itself.
 *
 * The choir is the same sixteen people who are the crowd, on one vowel out of the word "arms".
 */
import { readFileSync } from 'node:fs';
import {
  RATE, band as pass, clicks, cut, drive, ends, eq, fall, formants, gain, glide, harmonics, high, hz, level, line, low, make, mix, modes, noise, pitchOf, reverse, secondsOf,
  semis, sing, space, speed, squash, string, tone,
} from '../synth.mjs';
import { smack } from '../parts.mjs';
import { brass, celesta, clarinet, cymbal, flute, glock, harp, nylon, pizzicato, rhodes, strings, toyPiano, vibes } from '../players.mjs';
import { CHORUS } from '../takes.mjs';
import { chantWord, onset } from './crowd.mjs';

const TAU = Math.PI * 2;

/**
 * Make `x` go round between about `from` and `to` (s): the turn is moved until what comes before it
 * looks like what comes before the start, and the two are faded into each other over `fade`.
 */
function round(x, from, to, fade = 0.08, f = 0) {
  // On whole samples at 16 kHz, so at 32 kHz as well.
  const grid = RATE / 16000;
  const a = Math.round((from * RATE) / grid) * grid;
  const b0 = Math.round((to * RATE) / grid) * grid;
  const n = Math.round(fade * RATE);
  const span = f ? Math.ceil(RATE / f) : 400;
  let best = -Infinity;
  let b = b0;
  for (let c = b0 - span; c <= b0 + span; c += grid) {
    let s = 0;
    let e = 1e-9;
    for (let i = 0; i < n; i += 2) (s += x[a - n + i] * x[c - n + i]), (e += x[c - n + i] ** 2);
    const m = s / Math.sqrt(e);
    if (m > best) (best = m), (b = c);
  }
  const y = x.slice(0, b + Math.round(0.02 * RATE));
  for (let i = 0; i < n; i++) {
    const u = i / n;
    y[b - n + i] = x[b - n + i] * Math.cos((u * Math.PI) / 2) ** 2 + x[a - n + i] * Math.sin((u * Math.PI) / 2) ** 2;
  }
  // A little past the turn, for whatever reads between samples.
  for (let i = b; i < y.length; i++) y[i] = x[a + i - b];
  return { ch: [y], loop: [a / RATE, b / RATE] };
}

const held = (roots, play, { from, to, fade, solo = false }) => ({
  roots,
  make: (r, v, kit) => {
    const f = hz(roots[v]);
    const x = play(r, f, to + 0.12, kit, roots[v]);
    return x instanceof Promise ? x.then((y) => round(y, from, to, fade, solo ? f : 0)) : round(x, from, to, fade, solo ? f : 0);
  },
});
const struck = (roots, play, floor = -46) => ({ roots, floor, make: (r, v) => play(r, hz(roots[v]), v) });
const hit = (n, make, floor = -48) => ({ n, floor, make });

/** Out of a room of its own: a drum recorded with nothing round it sounds like a computer. */
const booth = (x, wet = 0.14, seconds = 0.32) => space(x, { seconds, delay: 0.006, dark: 6500, bottom: 260, wet, seed: 11 });

/**
 * A bass string, partial by partial: a round bottom, the upper ones gone quickly, and between them the
 * growl that lets a telephone play a bass line. `bite`: how hard it is plucked.
 */
function bassString(r, f, sec, { t60 = 1.8, bite = 0.4 } = {}) {
  const parts = [];
  for (let k = 1; k <= 24 && k * f < 6500; k++) {
    const spot = Math.abs(Math.sin(Math.PI * k * 0.17)) + 0.12;
    parts.push([k * f * (1 + 0.00009 * k * k), (spot * (k === 1 ? 1.5 : 1)) / k ** (1.75 - 0.75 * bite), (t60 * (55 / f) ** 0.25) / k ** (0.95 - 0.25 * bite)]);
  }
  return modes(sec, parts, { touch: 0.0032 - 0.0024 * bite, r });
}

// ------------------------------------------------------------------------------------- the lounge

export const lounge = {
  upright: struck([33, 38, 43, 49], (r, f) => {
    const s = bassString(r, f, 1.3, { t60: 2, bite: 0.3 });
    const box = modes(0.3, [[62, 0.7, 0.16], [104, 0.9, 0.14], [178, 0.6, 0.1], [295, 0.3, 0.06]], { touch: 0.003, r });
    const finger = gain(pass(noise(0.03, r), 1300, 0.8), fall(0.014));
    return level(gain(drive(mix([level(s), 0, 1], [box, 0, 0.22], [finger, 0, 0.1]), 1.25), line([0, 1], [0.95, 0.9], [1.3, 0])));
  }),
  rhodes: struck([50, 57, 64, 71, 78], (r, f) => gain(rhodes(r, f, { t60: 2.2, sec: 1.6, hard: 0.42 }), line([0, 1], [1.25, 1], [1.6, 0]))),
  vibes: struck([62, 69, 76, 83], (r, f) => gain(vibes(r, f, { t60: 2.4, sec: 1.8, motor: 4.6 }), line([0, 1], [1.3, 1], [1.8, 0]))),
  nylon: struck([45, 52, 59, 66, 73], (r, f) => nylon(r, f, { t60: 1.25, sec: 1.05 }), -36),
  brushTap: hit(3, (r) => booth(mix([gain(pass(noise(0.16, r), r.about(3100, 0.1), 0.6), fall(0.13, 0.002)), 0, 1], [modes(0.12, [[196, 0.5, 0.09], [342, 0.3, 0.06]], { touch: 0.0015, r }), 0, 0.5]))),
  // Round the drum head: louder where the wrist turns.
  brushSwirl: hit(2, (r) => gain(eq(noise(0.62, r), ['high', 1400, 0.7], ['peak', 4200, 0.7, 5], ['low', 9500, 0.7]), (t) => Math.sin(Math.min(1, t / 0.6) * Math.PI) ** 1.4 * (0.75 + 0.25 * Math.sin(TAU * 3.1 * t)))),
  ride: hit(2, (r) => gain(mix([cymbal(r, 0.95, { t60: 1.5, bright: 0.9 }), 0, 0.35], [modes(0.9, [[3150, 1, 0.5], [4730, 0.8, 0.4], [6340, 0.5, 0.3], [8200, 0.4, 0.22]].map(([f, a, t]) => [f * r.about(0.01), a, t]), { touch: 0.0002, r }), 0, 0.6]), line([0, 1], [0.7, 0.8], [0.95, 0]))),
  softKick: hit(1, (r) => level(low(mix([gain(tone(0.3, glide([0, 105], [0.05, 62], [0.3, 50])), fall(0.26, 0.004)), 0, 1], [gain(pass(noise(0.03, r), 900, 0.8), fall(0.02)), 0, 0.14]), 1800))),
  stick: hit(2, (r) => booth(modes(0.12, [[1010, 1, 0.05], [1640, 0.7, 0.035], [2480, 0.4, 0.02], [410, 0.4, 0.06]].map(([f, a, t]) => [f * r.about(0.012), a, t]), { touch: 0.0004, r }), 0.2)),
  shaker: hit(3, (r, v) => gain(high(noise(0.13, r), 5200), (t) => (t / (v === 1 ? 0.045 : 0.03)) ** 1.5 * Math.exp(1.5 * (1 - t / 0.032)) * 0.5)),
  snap: hit(3, (r) => booth(mix([modes(0.14, [[r.range(1550, 1850), 1, 0.06], [2700, 0.6, 0.035], [4100, 0.3, 0.02]], { touch: 0.0003, r }), 0, 1], [clicks(0.02, r, 900, 0.3), 0, 0.5]), 0.3, 0.5)),
  // Six pairs of hands. In this game that is a lead instrument.
  claps: hit(4, (r) => {
    const hands = Array.from({ length: 6 }, () => [smack(r, { cup: r.range(700, 1250), flat: r.range(1700, 2900), length: r.range(0.02, 0.04), fingers: r.range(0.2, 0.45) }), r.next() ** 1.3 * 0.021, r.range(0.55, 1)]);
    return squash(level(booth(mix(...hands), 0.34, 0.5)), { over: -14, ratio: 2.5, up: 2 });
  }),
};

// ------------------------------------------------------------------------------------ the strings

export const section = {
  strings: held([50, 57, 64, 71, 78, 84], (r, f, sec) => strings(r, f, sec, { n: 9, attack: 0.12, release: 0.001, bright: 0.9 }), { from: 0.95, to: 2.3, fade: 0.5 }),
  // Bows that barely touch: for what is far away.
  flautando: held([57, 66, 74, 81], (r, f, sec) => low(strings(r, f, sec, { n: 6, attack: 0.5, release: 0.001, bright: 0.2, vibrato: 0.6 }), 2600, 0.6), { from: 1.1, to: 2.4, fade: 0.55 }),
  harp: struck([50, 60, 70, 81], (r, f) => gain(harp(r, f, { t60: 2.1, sec: 1.45 }), line([0, 1], [1.1, 1], [1.45, 0])), -40),
  rise: hit(1, (r) => cymbal(r, 2.6, { swell: 2.35, t60: 0.5, bright: 0.9 })),
  // Backwards, and then not at all: what comes next lands in the hole.
  suck: hit(1, (r) => {
    const back = reverse(cut(cymbal(r, 1.2, { t60: 1.1, bright: 1 }), 0, 0.74));
    const air = gain(pass(noise(0.74, r), glide([0, 300], [0.74, 2600]), 0.8), (t) => (t / 0.74) ** 3);
    return ends(gain(mix([level(back), 0, 0.7], [air, 0, 0.9]), (t) => (t / 0.74) ** 1.2), 0.01, 0.006);
  }),
};

// ------------------------------------------------------------------------ small, wooden, nervous

/** A long tube with a double reed: mostly a vowel. */
function bassoon(r, f, sec) {
  const pitch = (t) => f * semis(-0.4 * Math.exp(-t * 40) + 0.05 * Math.sin(TAU * 5.1 * t) * Math.min(1, t * 3));
  const reed = harmonics(sec, pitch, Array.from({ length: 26 }, (_, k) => 1 / (k + 1) ** 0.75));
  const y = mix([low(reed, 360), 0, 0.5], [formants(reed, [470, 3.2, 1.6], [1150, 3.5, 0.7], [2300, 3, 0.25]), 0, 1]);
  return level(gain(y, (t) => Math.min(1, t / 0.018) * (0.8 + 0.2 * Math.exp(-t * 12))));
}

export const small = {
  pizz: struck([43, 50, 57, 64, 71, 78], (r, f) => pizzicato(r, f, { n: 5, t60: 0.46 }), -40),
  clarinet: held([55, 62, 69, 76], (r, f, sec) => clarinet(r, f, sec, { attack: 0.028, release: 0.001 }), { from: 0.5, to: 1.1, fade: 0.05, solo: true }),
  bassoon: held([38, 45, 52], (r, f, sec) => bassoon(r, f, sec), { from: 0.4, to: 0.8, fade: 0.05, solo: true }),
  whistle: held([79, 86, 92], (r, f, sec) => flute(r, f, sec, { breath: 0.2, attack: 0.045, release: 0.001, scoop: 0.7 }), { from: 0.6, to: 1.35, fade: 0.06, solo: true }),
  block: hit(2, (r, v) => modes(0.14, [[v ? 1180 : 860, 1, 0.07], [v ? 2060 : 1540, 0.6, 0.04], [3300, 0.25, 0.02]], { touch: 0.0005, r })),
  triangle: hit(1, (r) => gain(modes(1.1, [[2210, 0.5, 1.4], [4630, 1, 1.1], [6480, 0.7, 0.9], [8770, 0.5, 0.6], [11200, 0.3, 0.4]], { touch: 0.0001, r }), line([0, 1], [0.8, 0.7], [1.1, 0]))),
  // What a reed does when the player jumps.
  squeak: hit(2, (r, v) => level(ends(gain(mix([tone(0.34, glide([0, 720], [0.05, 1980 + 300 * v], [0.16, 2350 + 300 * v], [0.34, 1300]), 'square'), 0, 0.5], [tone(0.34, glide([0, 1440], [0.05, 3300], [0.16, 3900], [0.34, 2300])), 0, 0.4], [pass(noise(0.34, r), 3000, 1.2), 0, 0.25]), line([0, 0], [0.012, 1], [0.12, 0.8], [0.34, 0])), 0.002, 0.03))),
};

// ----------------------------------------------------------------------------------- the glassware

export const glassy = {
  toyPiano: struck([55, 62, 69, 76, 83], (r, f) => gain(toyPiano(r, f, { t60: 1.05 }), line([0, 1], [0.95, 1], [1.2, 0], [9, 0])), -44),
  celesta: struck([62, 69, 76, 83, 90], (r, f) => gain(celesta(r, f, { t60: 1.5 }), line([0, 1], [0.95, 1], [1.25, 0], [9, 0])), -44),
  // Wet fingers on wine glasses, several of each, not quite in agreement.
  glass: held([50, 59, 69, 78], (r, f, sec) => {
    const rims = Array.from({ length: 4 }, () => [r.range(-0.0022, 0.0022), r.next() * TAU, r.range(0.13, 0.4), r.next()]);
    const y = make(sec, (t) => rims.reduce((s, [d, p, w, q]) => {
      const a = TAU * f * (1 + d) * t + p;
      return s + (1 + 0.35 * Math.sin(TAU * w * t + q * 6)) * (Math.sin(a) + 0.16 * Math.sin(2.003 * a) + 0.09 * Math.sin(3.01 * a) + 0.05 * Math.sin(4.24 * a));
    }, 0));
    const wet = gain(pass(noise(sec, r), f * 2, 9), (t) => 0.5 * Math.min(1, t / 0.5));
    return level(gain(mix([y, 0, 0.3], [wet, 0, 0.35]), (t) => Math.min(1, t / 0.42) ** 1.6));
  }, { from: 1.05, to: 2.6, fade: 0.6 }),
  glock: struck([79, 86, 93], (r, f) => gain(glock(r, f, { t60: 1.5 }), line([0, 1], [0.8, 1], [1.05, 0], [9, 0])), -42),
};

// ------------------------------------------------------------------------------------------ brass

/** A kettledrum: the skin tuned to something like a chord. */
const kettle = (r, f) => level(mix([modes(1.7, [[f, 1, 1.5], [f * 1.5, 0.62, 1.1], [f * 1.99, 0.4, 0.8], [f * 2.44, 0.22, 0.5], [f * 0.85, 0.3, 0.12]], { touch: 0.0024, bend: 0.02, r }), 0, 1], [gain(pass(noise(0.05, r), 700, 0.7), fall(0.03)), 0, 0.35]));

export const brassy = {
  brass: held([55, 62, 69, 76], (r, f, sec) => brass(r, f, sec, { n: 4, attack: 0.022, release: 0.001, bright: 1.05 }), { from: 0.6, to: 1.35, fade: 0.3 }),
  lowBrass: held([31, 38, 45, 52], (r, f, sec) => brass(r, f, sec, { n: 3, attack: 0.03, release: 0.001, bright: 0.75, growl: 0.12 }), { from: 0.5, to: 1.15, fade: 0.28 }),
  timpani: struck([38, 45], (r, f) => gain(kettle(r, f), line([0, 1], [1.1, 1], [1.6, 0], [9, 0]))),
  typeKey: hit(4, (r) => booth(mix([modes(0.06, [[r.range(1700, 2300), 1, 0.018], [r.range(3000, 3900), 0.8, 0.012], [620, 0.5, 0.02]], { touch: 0.0002, r }), 0, 1], [gain(high(noise(0.02, r), 2800), fall(0.007)), 0, 0.5], [modes(0.05, [[1250, 0.5, 0.015]], { touch: 0.0004, r }), 0.032, 0.35]), 0.2)),
  typeBell: hit(1, (r) => gain(modes(0.95, [[1760, 1, 1.1], [3540, 0.4, 0.7], [5290, 0.35, 0.45], [7400, 0.2, 0.2]], { touch: 0.00015, r }), line([0, 1], [0.7, 0.8], [0.95, 0]))),
  // Approved. A big rubber stamp on a deep desk.
  stamp: hit(2, (r) => squash(level(booth(mix([modes(0.3, [[74, 1, 0.16], [131, 0.8, 0.12], [262, 0.5, 0.07], [540, 0.3, 0.04]], { touch: 0.002, bend: 0.1, r }), 0, 1], [gain(pass(noise(0.05, r), 1500, 0.6), fall(0.03)), 0, 0.7], [modes(0.12, [[880, 0.4, 0.05], [1900, 0.3, 0.03]], { touch: 0.0005, r }), 0.004, 0.4]), 0.25)), { over: -12, ratio: 3, up: 3 })),
};

// ---------------------------------------------------------------------------------- the rhythm

export const rhythm = {
  kick: hit(2, (r) => {
    const body = drive(gain(tone(0.32, glide([0, 210], [0.014, 104], [0.06, 62], [0.3, 48])), fall(0.3, 0.001)), 1.9);
    const beater = mix([gain(pass(noise(0.02, r), 3400, 0.9), fall(0.009)), 0, 0.5], [modes(0.05, [[1450, 0.5, 0.012], [2700, 0.4, 0.008]], { touch: 0.0002, r }), 0, 0.4]);
    return level(eq(mix([body, 0, 1], [beater, 0, 0.55]), ['peak', 62, 1, 2.5], ['peak', 330, 1, -4], ['peak', 3800, 0.9, 3]));
  }),
  snare: hit(3, (r) => {
    const shell = modes(0.24, [[r.range(184, 190), 1, 0.15], [333, 0.7, 0.1], [472, 0.35, 0.07], [790, 0.2, 0.04]], { touch: 0.0005, bend: 0.03, r });
    const wires = gain(eq(noise(0.26, r), ['high', 1500, 0.7], ['peak', 5200, 0.7, 5]), (t) => fall(0.2, 0.0008)(t) + 0.8 * Math.exp(-t * 160));
    return squash(level(booth(mix([shell, 0, 0.75], [wires, 0, 0.62]), 0.24, 0.4)), { over: -13, ratio: 3, up: 3 });
  }),
  hiHat: hit(3, (r) => {
    const metal = mix(...[2050, 3090, 3620, 4450, 5370, 6310].map((f) => [tone(0.07, f * r.about(0.01), 'square', r.next()), 0, 0.17]));
    return gain(high(mix([metal, 0, 0.6], [noise(0.07, r), 0, 0.5]), 7000), fall(0.05, 0.0005));
  }),
  openHat: hit(1, (r) => {
    const metal = mix(...[2050, 3090, 3620, 4450, 5370, 6310].map((f) => [tone(0.36, f, 'square', r.next()), 0, 0.17]));
    return gain(high(mix([metal, 0, 0.6], [noise(0.36, r), 0, 0.55]), 6400), (t) => fall(0.55, 0.001)(t) * (t > 0.3 ? Math.max(0, (0.36 - t) / 0.06) : 1));
  }),
  tomHigh: hit(1, (r) => booth(mix([modes(0.42, [[172, 1, 0.36], [270, 0.5, 0.2], [402, 0.3, 0.12]], { touch: 0.0012, bend: 0.14, r }), 0, 1], [gain(pass(noise(0.03, r), 2400, 0.7), fall(0.015)), 0, 0.3]))),
  tomLow: hit(1, (r) => booth(mix([modes(0.5, [[112, 1, 0.46], [178, 0.5, 0.26], [266, 0.3, 0.14]], { touch: 0.0014, bend: 0.14, r }), 0, 1], [gain(pass(noise(0.03, r), 2000, 0.7), fall(0.018)), 0, 0.3]))),
  crash: hit(1, (r) => gain(cymbal(r, 1.7, { t60: 2, bright: 1.05 }), line([0, 1], [1.1, 0.8], [1.7, 0]))),
  bongo: hit(2, (r, v) => booth(modes(0.2, [[v ? 392 : 294, 1, 0.13], [v ? 640 : 480, 0.5, 0.08], [v ? 910 : 700, 0.35, 0.05], [1600, 0.2, 0.02]], { touch: 0.0006, bend: 0.05, r }), 0.18)),
  tambourine: hit(2, (r) => gain(mix([clicks(0.16, r, 420, 0.3), 0, 0.6], [modes(0.16, Array.from({ length: 14 }, () => [r.range(4800, 11500), r.range(0.3, 1), r.range(0.05, 0.13)]), { touch: 0.0001, r }), 0, 0.5]), fall(0.14, 0.002))),
  slap: struck([31, 36, 41, 46, 51], (r, f) => {
    const s = level(bassString(r, f, 0.72, { t60: 1.5, bite: 0.85 }));
    const under = gain(tone(0.72, f), fall(1.1, 0.004));
    const thumb = mix([gain(pass(noise(0.03, r), 2500, 0.8), fall(0.011)), 0, 0.5], [modes(0.16, [[86, 0.8, 0.09], [172, 0.5, 0.06]], { touch: 0.0014, r }), 0, 0.5]);
    return level(gain(eq(drive(mix([s, 0, 1], [under, 0, 0.55], [thumb, 0, 0.42]), 1.6), ['peak', 480, 0.9, -2.5], ['peak', 2300, 1, 2.5], ['low', 6800, 0.7]), line([0, 1], [0.5, 0.9], [0.72, 0])));
  }),
  clav: struck([50, 57, 64, 71], (r, f) => level(eq(drive(string(0.42, f, { r, t60: 0.6, bright: 0.86, spot: 0.07, pick: 0.95 }), 1.6), ['high', 180, 0.7], ['peak', 1250, 0.9, 4], ['peak', 2900, 1, 3], ['low', 7200, 0.7])), -36),
  // A guitar nobody presses the strings of, and a foot that rocks. Wack-a, wack-a.
  wah: hit(2, (r, v) => {
    const strum = mix(...[50, 57, 62, 66, 69].map((m, i) => [string(0.2, hz(m), { r, t60: 0.09, bright: 0.8, spot: 0.12, pick: 0.9 }), i * 0.0024, 0.4]), [gain(pass(noise(0.12, r), 2600, 0.6), fall(0.05)), 0, 0.35]);
    const foot = v ? glide([0, 1900], [0.11, 520]) : glide([0, 480], [0.09, 2100], [0.2, 1500]);
    return level(gain(mix([pass(drive(strum, 2), foot, 3.4), 0, 1], [strum, 0, 0.08]), line([0, 1], [0.12, 0.7], [0.2, 0])));
  }),
};

// -------------------------------------------------------------------------------------- the choir

const WOMEN = new Set(['Matilda', 'Freya', 'Grace', 'Serena', 'Aria', 'Laura', 'Jessica']);

/** The vowel out of somebody's "arms", as long as one likes. */
async function vowel(kit, who, sec, path, r) {
  const x = await kit.take(`chant.${who}`);
  const words = await kit.words(`chant.${who}`);
  if (words.length !== 3) return null;
  const y = level(cut(x, words[2][0], Math.min(secondsOf(x), words[2][1])));
  // Its steadiest third of a second, by pitch: that is the vowel at its fullest.
  const p = pitchOf(y);
  const n = Math.round(0.26 / 0.005);
  let best = Infinity;
  let at = -1;
  // Pitch is not known for the first and last few hundredths: keep a margin, sing it too, cut it off.
  const edge = 6;
  for (let i = edge; i + n + edge < p.length; i++) {
    const w = p.slice(i, i + n);
    if (w.some((f) => !f)) continue;
    const m = w.reduce((a, b) => a + b, 0) / n;
    const v = w.reduce((a, b) => a + (b / m - 1) ** 2, 0) / n;
    if (v < best) (best = v), (at = i);
  }
  if (at < 0) return null;
  const margin = edge * 0.005;
  const longer = sec / 0.26 + 0.05;
  const sung = sing(cut(y, at * 0.005 - margin, at * 0.005 + 0.26 + margin), (t) => path(Math.max(0, t - margin * longer)), longer, r.about(0.03));
  return cut(sung, margin * longer, margin * longer + sec);
}

export const choir = {
  aah: held([50, 57, 64, 71, 76], async (r, f, sec, kit, midi) => {
    const seats = [];
    for (const who of CHORUS) {
      const woman = WOMEN.has(who);
      // Everybody where their voice is; both together in the middle.
      if (midi < 56 && woman) continue;
      if (midi > 66 && !woman) continue;
      for (let c = 0; c < (midi < 56 || midi > 66 ? 2 : 1); c++) {
        const rate = r.range(4.7, 6);
        const deep = r.range(0.12, 0.3);
        const off = r.range(-0.12, 0.12);
        const ph = r.next() * TAU;
        const x = await vowel(kit, who, sec, (t) => f * semis(off + deep * Math.sin(TAU * rate * t + ph) * Math.min(1, t * 1.6) - 0.5 * Math.exp(-t * 22)), r);
        if (!x) continue;
        const slow = r.range(0.09, 0.2);
        const y = new Float32Array(Math.round(sec * RATE));
        y.set(x.subarray(0, y.length));
        seats.push([gain(eq(level(y), ['high', 160, 0.7], ['low', 5200, 0.6]), (t) => Math.min(1, t / slow) ** 1.3), 0, r.range(0.6, 1)]);
      }
    }
    return level(squash(level(mix(...seats)), { over: -18, ratio: 2, up: 2 }));
  }, { from: 0.8, to: 1.75, fade: 0.42 }),
  // The hook's own words on the hook's own notes, sung by a street.
  car: sung(0, [62, 69, 74], 0.62),
  with: sung(1, [59, 66, 71], 0.5),
  arms: sung(2, [62, 66, 73, 78], 0.95),
};

function sung(word, roots, sec) {
  return {
    roots,
    make: async (r, v, kit) => {
      const s = await chantWord(r, kit, word, { midi: roots[v], copies: 1, near: 1, sag: 0, long: word === 2 ? 1.5 : 1.1 });
      const m = mix([s[0], 0, 0.6], [s[1], 0, 0.6]);
      const x = cut(m, 0, Math.min(secondsOf(m), sec));
      return level(ends(squash(level(eq(x, ['high', 170, 0.7], ['peak', 2600, 0.9, 2.5])), { over: -16, ratio: 3, up: 3 }), 0.002, 0.09));
    },
  };
}

// --------------------------------------------------------------------------------------- the song

const LINES = JSON.parse(readFileSync(new URL('../../../../src/audio/voiceManifest.json', import.meta.url), 'utf8')).lines;
/** The city's tempo, where the song is sung. */
const BEAT = 60 / 110;

/** Three words of the Announcer's on three beats: he has read this title before, but never in time. */
async function inTime(kit, id) {
  const x = await kit.line(id);
  const starts = LINES[id][3].split(' ').map((t) => parseInt(t, 36) / 100);
  const [a, b, c] = starts.slice(-3);
  const words = [cut(x, Math.max(0, a - 0.02), Math.min(b - 0.02, a + BEAT)), cut(x, b - 0.02, Math.min(c - 0.02, b + BEAT)), cut(x, c - 0.03, Math.min(secondsOf(x), c + 1))];
  return level(mix(...words.map((w, i) => [ends(level(w), 0.004, 0.03), i * BEAT + (i === 2 ? -0.01 : 0), i === 2 ? 1 : 0.8])));
}

const TITLES = ['pizza', 'hat', 'ticket', 'cow', 'disguise', 'friends', 'moon', 'final'];

export const song = {
  // One title a note: C4 is pizza, and so on up. Never bent, only chosen.
  gary: { roots: TITLES.map((_, i) => 60 + i), make: (r, v, kit) => inTime(kit, `title.${TITLES[v]}`) },
  hey: hit(2, async (r, v, kit) => {
    const seats = [];
    for (const who of CHORUS) seats.push([onset(level(await kit.take(`hey.${who}`)), 0.12), r.next() * 0.022, r.range(0.5, 1)]);
    const x = cut(mix(...seats), 0, 0.62);
    return level(ends(squash(level(eq(speed(x, v ? 1.03 : 1), ['high', 190, 0.7], ['peak', 2700, 0.9, 3])), { over: -15, ratio: 3, up: 3 }), 0.001, 0.22));
  }),
  // The key goes up a tone. In a car that has a sound.
  gear: hit(1, async (r, v, kit) => {
    const x = level(onset(await kit.take('brum2')));
    const y = speed(x, line([0, 0.95], [0.7, 1.5], [0.72, 1.15], [1.1, 1.35]), 1.09);
    return level(ends(squash(level(high(y, 110)), { over: -16, ratio: 3, up: 3 }), 0.004, 0.12));
  }),
};
