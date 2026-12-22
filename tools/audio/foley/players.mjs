/**
 * The orchestra: one note at a time from each of its players, for the stingers here and for the
 * samples the game's score is played with. `f` in Hz, `sec` how long the note is held.
 */
import {
  band, clicks, drive, ends, eq, fall, filter, gain, glide, harmonics, high, hz, level, line, low, make, mix, modes, noise, secondsOf, semis, string, tone,
} from './synth.mjs';

const TAU = Math.PI * 2;

/** An envelope with a front, a held level and an end. */
const held = (sec, a, r, sag = 0) => (t) => Math.min(1, t / a) * (1 - sag * Math.min(1, t / sec)) * (t > sec - r ? Math.max(0, (sec - t) / r) : 1);

/** A slow, small wandering, different every time it is asked for. */
function drift(r, sec, amount) {
  const knots = Array.from({ length: Math.ceil(sec * 6) + 3 }, () => (r.next() * 2 - 1) * amount);
  return (t) => {
    const x = t * 6;
    const i = Math.floor(x);
    const u = x - i;
    const s = u * u * (3 - 2 * u);
    return (knots[i] ?? 0) * (1 - s) + (knots[i + 1] ?? 0) * s;
  };
}

/** Trumpets and trombones, `n` of them: brighter the harder they blow, and never quite together. `drop`: a fall at the end (semitones). */
export function brass(r, f, sec, { n = 3, bright = 1, attack = 0.03, release = 0.07, scoop = 0.6, drop = 0, swell = 0, growl = 0 } = {}) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const wander = drift(r, sec, 0.0022);
    const tune = 1 + (n > 1 ? r.range(-0.0035, 0.0035) : 0);
    const late = n > 1 ? r.range(0, 0.012) : 0;
    const vib = r.range(4.8, 5.6);
    const pitch = (t) =>
      f * tune * (1 + wander(t)) * semis(-scoop * Math.exp(-t * 38) + (t > 0.25 ? 0.09 * Math.sin(TAU * vib * t) * Math.min(1, (t - 0.25) * 3) : 0) - (drop && t > sec - 0.32 ? drop * ((t - sec + 0.32) / 0.32) ** 1.5 : 0));
    const blow = (t) => held(sec, attack, release)(t) * (0.72 + 0.28 * Math.exp(-t * 9)) * (swell ? 1 - swell + swell * Math.min(1, t / sec) ** 1.5 : 1) * (growl ? 1 - growl * (0.5 + 0.5 * Math.sin(TAU * 31 * t)) : 1);
    const raw = tone(sec, pitch, 'saw', r.next());
    const lip = filter(raw, 'low', (t) => Math.min(11000, f * 1.1 + 5200 * bright * blow(t) ** 1.5), 0.8);
    parts.push([gain(lip, blow), late, 1 / n]);
  }
  const y = mix(...parts, [gain(band(noise(sec, r), Math.min(6000, f * 5), 0.8), (t) => 0.05 * Math.exp(-t * 30)), 0, 1]);
  return level(eq(y, ['high', Math.max(80, f * 0.6), 0.7], ['peak', 1150, 0.9, 4], ['peak', 2500, 1, 2]));
}

/** A string section of `n`: every player with a vibrato of their own. */
export function strings(r, f, sec, { n = 7, attack = 0.14, release = 0.25, bright = 1, vibrato = 1, swell = 0 } = {}) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const rate = r.range(4.7, 6.3);
    const depth = r.range(0.0028, 0.0052) * vibrato;
    const wander = drift(r, sec, 0.0018);
    const tune = 1 + r.range(-0.0045, 0.0045);
    const at = r.next() * TAU;
    const x = tone(sec, (t) => f * tune * (1 + wander(t) + depth * Math.sin(TAU * rate * t + at) * Math.min(1, t * 2.5)), 'saw', r.next());
    parts.push([gain(x, held(sec, attack * r.range(0.8, 1.3), release)), 0, 1 / Math.sqrt(n)]);
  }
  const bow = gain(band(noise(sec, r), 3800, 0.7), (t) => 0.05 * held(sec, attack, release)(t) * (1 + 2 * Math.exp(-t * 14)));
  const y = low(mix(...parts, [bow, 0, 1]), 3400 + 2600 * bright, 0.6);
  return level(eq(gain(y, (t) => (swell ? 1 - swell + swell * Math.min(1, t / sec) : 1)), ['high', Math.max(60, f * 0.55), 0.7], ['peak', 420, 1, 2.5], ['peak', 1100, 0.9, -2.5], ['peak', 2900, 1, 2]));
}

/** Plucked by a section: short, woody. */
export function pizzicato(r, f, { n = 4, t60 = 0.42 } = {}) {
  const parts = Array.from({ length: n }, () => [string(t60 * 1.3, f * r.about(0.002), { r, t60: t60 * r.about(0.15), bright: 0.32, spot: 0.24, pick: 0.35 }), r.range(0, 0.011), 1 / n]);
  const body = modes(0.16, [[196, 0.5, 0.09], [292, 0.6, 0.08], [455, 0.4, 0.05]], { touch: 0.0012, r });
  return level(eq(mix(...parts, [body, 0, 0.28]), ['high', 90, 0.7], ['peak', 480, 1, 3], ['low', 6500, 0.7]));
}

/** An upright bass: a long soft string, a big box, and a finger. */
export function upright(r, f, { t60 = 1.5, sec = 1.5, thud = 1 } = {}) {
  const s = string(sec, f, { r, t60, bright: 0.3, spot: 0.16, pick: 0.28 });
  const box = modes(0.4, [[61, 0.8, 0.28], [98, 1, 0.2], [174, 0.6, 0.12], [290, 0.3, 0.07]], { touch: 0.003, r });
  const finger = gain(band(noise(0.03, r), 1500, 0.9), fall(0.012));
  const y = eq(mix([s, 0, 1], [box, 0, 0.3 * thud], [finger, 0, 0.16 * thud]), ['high', 34, 0.7], ['peak', 110, 0.8, 3], ['peak', 720, 0.9, 2.5], ['low', 4800, 0.7]);
  return level(gain(y, (t) => Math.min(1, t / 0.004)));
}

/** A nylon-strung guitar. */
export function nylon(r, f, { t60 = 1.3, sec = 1.2 } = {}) {
  const s = string(sec, f, { r, t60, bright: 0.5, spot: 0.22, pick: 0.42 });
  const box = modes(0.3, [[102, 0.8, 0.14], [204, 0.9, 0.12], [373, 0.5, 0.07]], { touch: 0.0016, r });
  return level(eq(mix([s, 0, 1], [box, 0, 0.22]), ['high', 70, 0.7], ['peak', 220, 1, 2], ['peak', 2600, 1, 2]));
}

export const harp = (r, f, { t60 = 2.2, sec = 2 } = {}) => level(eq(string(sec, f, { r, t60: t60 * (500 / f) ** 0.3, bright: 0.62, spot: 0.36, pick: 0.4 }), ['high', 60, 0.7], ['peak', 900, 0.8, 2]));

/** One player on a clarinet: odd harmonics, reedy when loud, breath, and nerves (`shake`, Hz of a tremble). */
export function clarinet(r, f, sec, { attack = 0.035, release = 0.06, shake = 0, bright = 1, bend = 0 } = {}) {
  const wander = drift(r, sec, 0.0025);
  const pitch = (t) => f * (1 + wander(t)) * semis(-0.35 * Math.exp(-t * 45) + bend * Math.min(1, t / sec) ** 2 + (shake ? 0.22 * Math.sin(TAU * shake * t) : 0.05 * Math.sin(TAU * 5.2 * t) * Math.min(1, t * 2)));
  const amps = Array.from({ length: 18 }, (_, k) => (k % 2 === 0 ? 1 / (k + 1) ** (1.15 - 0.25 * bright) : (k < 4 ? 0.035 : 0.22 / (k + 1) ** 0.9)));
  const pipe = harmonics(sec, pitch, amps);
  const dark = filter(pipe, 'low', (t) => f * 2 + 3600 * bright * held(sec, attack * 1.6, release)(t), 0.7);
  const air = gain(band(noise(sec, r), 2600, 0.6), (t) => 0.03 * held(sec, attack, release)(t) + 0.05 * Math.exp(-t * 40));
  return level(mix([gain(dark, held(sec, attack, release)), 0, 1], [air, 0, 1]));
}

/** A flute, or somebody whistling (`breath` 0.2) while they work. */
export function flute(r, f, sec, { breath = 1, attack = 0.05, release = 0.08, vibrato = 1, scoop = 0.5 } = {}) {
  const wander = drift(r, sec, 0.0028);
  const pitch = (t) => f * (1 + wander(t)) * semis(-scoop * Math.exp(-t * 28) + 0.17 * vibrato * Math.sin(TAU * 5.3 * t) * Math.min(1, Math.max(0, t - 0.12) * 4));
  const y = harmonics(sec, pitch, [1, 0.3 * breath, 0.13 * breath, 0.05 * breath]);
  const air = band(noise(sec, r), f * 2.02, 5);
  const chiff = gain(band(noise(sec, r), f * 3, 1.2), (t) => Math.exp(-t * 45));
  const env = held(sec, attack, release);
  return level(gain(mix([y, 0, 1], [air, 0, 0.5 * breath], [chiff, 0, 0.12 * breath]), (t) => env(t) * (1 + 0.1 * vibrato * Math.sin(TAU * 5.3 * t))));
}

/** Aluminium bars over motor-driven fans. */
export const vibes = (r, f, { t60 = 2.6, sec = 2.4, motor = 5.2 } = {}) =>
  level(gain(modes(sec, [[f, 1, t60 * (400 / f) ** 0.4], [f * 4, 0.22, t60 * 0.3], [f * 10.1, 0.09, 0.09]], { touch: 0.0011, r }), (t) => 1 - 0.24 * (0.5 + 0.5 * Math.sin(TAU * motor * t))));

export const celesta = (r, f, { t60 = 1.3 } = {}) => level(modes(t60 * 1.2, [[f, 1, t60 * (900 / f) ** 0.35], [f * 2.0, 0.12, t60 * 0.5], [f * 3.98, 0.3, t60 * 0.25], [f * 9.1, 0.1, 0.05]], { touch: 0.0004, r }));

export const glock = (r, f, { t60 = 1.5 } = {}) => level(modes(t60 * 1.1, [[f, 1, t60], [f * 2.756, 0.45, t60 * 0.5], [f * 5.404, 0.22, t60 * 0.25], [f * 8.93, 0.1, 0.1]], { touch: 0.00012, r }));

/** Steel rods in a toy: a plink that is mostly wrong partials, and a plastic key. */
export function toyPiano(r, f, { t60 = 0.95 } = {}) {
  const d = t60 * (700 / f) ** 0.45;
  const rod = modes(d * 1.3, [[f, 1, d], [f * 2.02, 0.35, d * 0.7], [f * 2.94, 0.5, d * 0.45], [f * 4.35, 0.28, d * 0.3], [f * 6.27, 0.3, d * 0.2], [f * 8.4, 0.12, 0.08]], { touch: 0.00025, r });
  const key = mix([modes(0.05, [[640, 1, 0.02], [1430, 0.6, 0.015]], { touch: 0.0003, r }), 0, 1], [gain(high(noise(0.02, r), 2500), fall(0.008)), 0, 0.4]);
  return level(mix([rod, 0.002, 1], [key, 0, 0.18]));
}

/** An electric piano, bark and all. `hard` 0–1. */
export function rhodes(r, f, { t60 = 1.9, sec = 1.8, hard = 0.5 } = {}) {
  const d = t60 * (300 / f) ** 0.35;
  const tine = make(sec, (t) => Math.sin(TAU * f * t + (0.35 + 1.5 * hard) * Math.exp(-t * (5 + 7 * hard)) * Math.sin(TAU * f * t)) * 10 ** ((-3 * t) / d));
  const bell = modes(0.5, [[f * 7.1, 0.1 + 0.16 * hard, 0.22], [f * 13.4, 0.05 * hard, 0.08]], { touch: 0.0002, r });
  return level(gain(mix([tine, 0, 1], [bell, 0, 1]), (t) => Math.min(1, t / 0.0025)));
}

/** Lips on a brass tube with a plunger over the bell: “wah”. `open`: how far over time (0–1). */
export function trombone(r, path, sec, open, { growl = 0.12 } = {}) {
  const wander = drift(r, sec, 0.002);
  const x = tone(sec, (t) => path(t) * (1 + wander(t)), 'saw');
  const y = filter(x, 'low', (t) => 260 + 3300 * open(t) ** 1.6, (t) => 1.4 + 1.6 * open(t));
  const nose = band(y, 1050, 1.4);
  return level(gain(mix([y, 0, 1], [nose, 0, 0.7]), (t) => Math.min(1, t / 0.03) * Math.min(1, (sec - t) / 0.06) * (0.55 + 0.45 * open(t)) * (1 - growl * (0.5 + 0.5 * Math.sin(TAU * 27 * t)))));
}

/** A struck skin. */
export const taiko = (r, f, { t60 = 0.8, hard = 1 } = {}) =>
  mix([modes(t60 * 1.3, [[f, 1, t60], [f * 1.59, 0.7, t60 * 0.6], [f * 2.14, 0.5, t60 * 0.42], [f * 2.65, 0.35, t60 * 0.3], [f * 3.6, 0.2, t60 * 0.2]], { touch: 0.0018, bend: 0.12, r }), 0, 1], [gain(band(noise(0.08, r), 900, 0.6), fall(0.035)), 0, 0.5 * hard]);

/** Several notes at once, each a hair late on the last. */
export const chord = (notes, play, strum = 0.004) => mix(...notes.map((m, i) => [play(hz(m), i), i * strum, 1 / Math.sqrt(notes.length)]));

/** A room full of cymbal: washes of high noise with a metal grain. */
export function cymbal(r, sec, { from = 0.004, t60 = 2, bright = 1, swell = 0 } = {}) {
  const env = swell ? (t) => Math.min(1, t / swell) ** 2.4 * (t > swell ? 10 ** ((-3 * (t - swell)) / t60) : 1) : fall(t60, from);
  const metal = modes(sec, Array.from({ length: 40 }, () => [2300 * (13000 / 2300) ** r.next(), r.range(0.3, 1), t60 * r.range(0.3, 0.9)]), { touch: 0.00003, r });
  const wash = high(noise(sec, r), 4200 / bright);
  return level(gain(mix([wash, 0, 0.7], [band(noise(sec, r), 7600, 0.8), 0, 0.6], !swell && [level(metal), 0, 0.5]), env));
}
void clicks; void drive; void ends; void glide; void line; void secondsOf;
