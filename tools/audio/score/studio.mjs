/**
 * Players who are only ever hired for films. The game's band plays from samples, because a phone has to
 * carry them; a film has all the time in the world, so here every note is made for its place: as long as
 * it is written, slurred where it is slurred, brighter where it is louder, and by a section of people who
 * sit side by side and are never quite together. Nothing of this is ever downloaded by anybody.
 *
 * `play.mjs` asks for them by name like for any instrument of the band (`i: 'trumpets'` in a cue's
 * players). A player gets
 *
 *   { r, midi, sec, vel, to, nth, count }   chance; the note, how long, how loud (0–1); [when, midi] of
 *                                           what is slurred to it; which stroke this is (drums)
 *
 * and returns [left, right] at 48 kHz, tail included. Loudness is set afterwards, by measurement, so
 * nobody here has to care about it.
 */
import {
  RATE, band, clicks, drive, ends, eq, fall, filter, gain, glide, hall, high, hz, level, limit, line, low, make, mix, modes, noise, put, quiet, reverse, secondsOf, semis,
  space, squash, stage, string, tone,
} from '../foley/synth.mjs';
import { chimeTone, smack, thump, whoosh } from '../foley/parts.mjs';
import { cymbal, taiko } from '../foley/players.mjs';
import { hands as HANDS } from '../foley/sounds/hands.mjs';

const TAU = Math.PI * 2;

/** A slow, small wandering between −1 and 1, `rate` turns a second. */
function wander(r, sec, rate = 5) {
  const knots = Array.from({ length: Math.ceil(sec * rate) + 3 }, () => r.next() * 2 - 1);
  return (t) => {
    const x = Math.max(0, t) * rate;
    const i = Math.floor(x);
    const u = x - i;
    const s = u * u * (3 - 2 * u);
    return (knots[i] ?? 0) * (1 - s) + (knots[i + 1] ?? 0) * s;
  };
}

/**
 * The pitch of a note over time (as a MIDI number): where it starts, and on to whatever is slurred to it.
 * `slip`: how long a finger or a slide takes, `late`: this player's own idea of when.
 */
function path(midi, to, slip, late = 0) {
  if (!to?.length) return () => midi;
  return (t) => {
    let m = midi;
    for (const [at, next] of to) {
      const u = (t - at - late) / slip + 0.5;
      if (u <= 0) break;
      m += (next - m) * (u >= 1 ? 1 : u * u * (3 - 2 * u));
    }
    return m;
  };
}

/** `n` people side by side: `one(i)` is what each plays (mono), `wide` how much of the room they fill, `centre` where. */
function seats(r, n, wide, one, { centre = 0, late = 0.014 } = {}) {
  const list = Array.from({ length: n }, (_, i) => [one(i), Math.max(-1, Math.min(1, centre + wide * (n > 1 ? (2 * i) / (n - 1) - 1 : 0) * r.range(0.8, 1.1))), late * r.next() ** 1.4, 1 / Math.sqrt(n)]);
  return stage(...list);
}

const each = (pair, f) => pair.map((x) => f(x));

// -------------------------------------------------------------------------------------- the piano

/**
 * A grand with felt between hammer and string, the kind that sells insurance. Every note is two or three
 * strings a hair apart, so it first falls quickly and then sings on; the partials of a stiff string are
 * stretched; the hammer leaves out the eighth of them; and under it all a big wooden board is hit.
 */
function piano({ r, midi, sec, vel }) {
  const f = hz(midi);
  const stiff = 1e-4 * 2 ** ((midi - 45) / 9);
  const ring = 5.2 * (262 / f) ** 0.42;
  const open = 620 + 2900 * vel ** 1.7 + f * 0.9;
  const long = Math.min(sec + 0.6, ring * 1.6);
  const n = Math.round(long * RATE);
  const out = [new Float32Array(n), new Float32Array(n)];
  const strings = midi < 40 ? 2 : 3;
  const apart = Array.from({ length: strings }, (_, j) => (j - (strings - 1) / 2) * r.range(0.00012, 0.00026));
  for (let k = 1; k < 48; k++) {
    const h = k * f * Math.sqrt(1 + stiff * k * k);
    if (h > 9000) break;
    const a = (Math.abs(Math.sin(Math.PI * k * 0.121)) + 0.05) * Math.exp(-((h / open) ** 1.15)) * k ** -0.35;
    if (a < 2e-5) continue;
    const quick = (ring * 0.36) / (1 + (h / 2100) ** 1.15);
    const slow = (ring * 1.25) / (1 + (h / 1500) ** 1.25);
    // Where the microphones are, no two partials arrive alike.
    const lean = r.range(-0.28, 0.28) + Math.max(-0.35, Math.min(0.35, (midi - 62) / 70));
    const turn = r.range(-0.5, 0.5);
    const [l, q] = [Math.cos((lean + 1) * (Math.PI / 4)), Math.sin((lean + 1) * (Math.PI / 4))];
    for (let j = 0; j < strings; j++) {
      const w = (TAU * h * (1 + apart[j])) / RATE;
      const [ka, kb] = [10 ** (-3 / (quick * RATE)), 10 ** (-3 / (slow * RATE))];
      // The strings start as one and part: what is left when they have cancelled is the after-sound.
      let ea = (a * 0.8) / strings;
      let eb = (a * (j === 1 || strings === 2 ? 0.26 : 0.17)) / strings;
      const p0 = r.range(-0.1, 0.1);
      // A pointer turned by the same angle each time: a sine without asking for one.
      let [s, c] = [Math.sin(p0), Math.cos(p0)];
      const [sw, cw, st, ct] = [Math.sin(w), Math.cos(w), Math.sin(turn), Math.cos(turn)];
      for (let i = 0; i < n; i++) {
        const e = ea + eb;
        if (e < 1e-6) break;
        out[0][i] += l * e * s;
        out[1][i] += q * e * (s * ct + c * st);
        const z = s * cw + c * sw;
        c = c * cw - s * sw;
        s = z;
        ea *= ka;
        eb *= kb;
      }
    }
  }
  const touch = 0.0014 + 0.0028 * (1 - vel);
  const board = modes(0.5, [[68, 0.6, 0.2], [96, 1, 0.22], [143, 0.8, 0.17], [205, 0.55, 0.14], [318, 0.4, 0.1], [492, 0.22, 0.06]], { touch: 0.003, r });
  const felt = gain(band(noise(0.05, r), 620 + 900 * vel, 0.6), fall(0.03, 0.002));
  const top = Math.max(...out.map((x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
  return out.map((x, c) => {
    const y = mix([gain(x, (t) => Math.min(1, t / touch) * (t > sec ? 10 ** ((-3 * (t - sec)) / 0.45) : 1)), 0, 1], [board, c * 0.0004, top * (0.13 + 0.16 * vel)], [felt, c * 0.0003, top * (0.1 + 0.18 * vel)]);
    return eq(y, ['high', 34, 0.7], ['peak', 260, 0.8, 1.5], ['peak', 1900, 0.8, -1.5]);
  });
}

// ------------------------------------------------------------------------------------ the strings

/** What the wood says to every bow: roughly a violin's, a cello's an octave and a half lower. */
const violin = [['peak', 290, 1.4, 2.5], ['peak', 470, 1.2, 1.5], ['peak', 1150, 0.9, -1.5], ['peak', 2700, 0.9, 4], ['highshelf', 7200, 0.7, -3]];
const cello = [['peak', 108, 1.2, 2.5], ['peak', 225, 1.2, 2.5], ['peak', 620, 0.9, -2], ['peak', 1500, 0.9, 2], ['highshelf', 5200, 0.7, -5]];

/**
 * A section of `n` on one line. Slurs are slid into by every hand at its own moment, vibrato starts when
 * the note is safe, and a loud note has more bow in it than a soft one.
 */
const bowed = ({ n, wide, centre, body, bright = 1, floor }) => ({ r, midi, sec, vel, to }) => {
  const long = sec + 0.55;
  const slow = 0.05 + 0.13 * (1 - vel) + (sec > 0.7 ? 0.05 : 0);
  const inn = Math.min(slow, sec * 0.45);
  const lowest = Math.min(midi, ...(to ?? []).map(([, m]) => m));
  const pair = seats(r, n, wide, () => {
    const rate = r.range(4.8, 6.2);
    const deep = r.range(0.1, 0.24) * (0.55 + 0.6 * vel);
    const [off, ph, a] = [r.range(-0.075, 0.075), r.next() * TAU, inn * r.range(0.8, 1.35)];
    const way = path(midi, to, r.range(0.05, 0.085), r.range(-0.008, 0.026));
    const walk = wander(r, long, 6);
    const last = to?.length ? to.at(-1)[0] : 0;
    const shake = (t) => Math.min(1, Math.max(0, t - 0.16) * 3.2) * (t > last ? Math.min(1, 0.35 + (t - last) * 2.6) : 1);
    const x = tone(long, (t) => hz(way(t) + off + 0.03 * walk(t) + deep * Math.sin(TAU * rate * t + ph) * shake(t)), 'saw', r.next());
    const press = wander(r, long, 7);
    return gain(x, (t) => Math.min(1, t / a) ** 1.3 * (1 + 0.1 * press(t)) * (t > sec ? Math.exp(-(t - sec) / (0.07 + 0.05 * (1 - vel))) : 1));
  }, { centre, late: 0.022 });
  return pair.map((x) => {
    const rosin = gain(band(noise(long, r), 3400, 0.6), (t) => 0.035 * Math.min(1, t / inn) * (t > sec ? Math.exp(-(t - sec) / 0.06) : 1) * (1 + 1.8 * Math.exp(-t * 16)));
    const y = low(low(mix([x, 0, 1], [rosin, 0, 1]), (2900 + 5200 * vel) * bright, 0.6), 10500, 0.7);
    return ends(eq(y, ['high', Math.max(floor, hz(lowest) * 0.6), 0.7], ...body), 0.001, 0.05);
  });
};

/** Off the string: too short to have a pitch problem. */
const bounced = ({ n, wide, centre, body }) => ({ r, midi, vel }) =>
  seats(r, n, wide, () => {
    const f = hz(midi + r.range(-0.06, 0.06));
    const x = gain(tone(0.24, (t) => f * semis(0.25 * Math.exp(-t * 60)), 'saw', r.next()), (t) => Math.min(1, t / 0.007) * 10 ** ((-3 * t) / r.range(0.2, 0.27)));
    const hair = gain(band(noise(0.05, r), 2900, 0.7), fall(0.03, 0.002));
    return ends(eq(filter(mix([x, 0, 1], [hair, 0, 0.35]), 'low', (t) => (1500 + 4600 * vel) * (0.35 + 0.65 * Math.exp(-t * 18)), 0.6), ['high', Math.max(60, f * 0.6), 0.7], ...body), 0.001, 0.03);
  }, { centre, late: 0.013 });

// -------------------------------------------------------------------------------------- the brass

/**
 * `n` people with metal in front of their faces. How hard they blow is how bright it is; every note is
 * reached from a little below, and what happens at its end is the difference between a brass section and
 * a brass section that has been out all night:
 *
 *   fall    down and away (semitones)        rip     from far below into the note (semitones)
 *   shake   the lips cannot make up their    swell   0–1: held back at first, and then not
 *           mind (semitones)                 growl   0–1: with the voice in it
 */
const blown = ({ n, wide = 0.35, centre = 0, bright = 1, bore = 1, peaks, fall: down = 0, rip = 0, shake = 0, swell = 0, growl = 0, attack = 0.018, mute = null }) => ({ r, midi, sec, vel, to }) => {
  const drop = down ? Math.min(0.5, Math.max(0.24, sec * 0.7)) : 0;
  const hold = Math.max(0.05, sec);
  const long = hold + drop + 0.16;
  const pair = seats(r, n, wide, () => {
    const off = r.range(-0.05, 0.05);
    const walk = wander(r, long, 6);
    const [rate, ph] = [r.range(5, 5.8), r.next() * TAU];
    const way = path(midi, to, r.range(0.028, 0.045), r.range(-0.004, 0.012));
    const [quick, reach] = [r.range(0.85, 1.2), down * r.range(0.75, 1.15)];
    const turn = r.range(6.2, 7);
    const m = (t) =>
      way(t) + off + 0.035 * walk(t)
      - (rip ? rip * Math.max(0, 1 - t / (0.11 * quick)) ** 1.4 : (0.5 + 0.5 * vel) * Math.exp(-t * 42 * quick))
      + (shake && t > 0.13 ? (shake * (0.5 - 0.5 * Math.cos(TAU * turn * (t - 0.13)))) ** 1 : t > 0.3 ? 0.13 * Math.sin(TAU * rate * t + ph) * Math.min(1, (t - 0.3) * 3) : 0)
      - (down && t > hold ? reach * ((t - hold) / drop) ** 1.35 : 0);
    const blow = (t) => {
      const on = Math.min(1, t / (attack * quick)) * (0.76 + 0.24 * Math.exp(-t * 10)) * (swell ? 1 - swell + swell * Math.min(1, t / hold) ** 2.2 : 1);
      const off_ = t > hold ? (down ? Math.max(0, 1 - (t - hold) / drop) ** 1.1 : Math.exp(-(t - hold) / 0.022)) : 1;
      return on * off_ * (growl ? 1 - growl * vel * (0.5 + 0.5 * Math.sin(TAU * 29 * t + ph)) : 1);
    };
    const raw = tone(long, (t) => hz(m(t)), 'saw', r.next());
    const lip = filter(raw, 'low', (t) => Math.min(15000, hz(midi) * 1.05 * bore + (1500 + 7600 * vel ** 1.5) * bright * Math.max(0, blow(t)) ** 1.6), 0.85);
    const spit = gain(band(noise(0.09, r), Math.min(5200, hz(midi) * 6), 0.7), (t) => 0.22 * vel * Math.exp(-t * 60));
    return gain(mix([lip, 0, 1], [spit, 0, 1]), (t) => blow(t) * Math.min(1, (long - t) / 0.02));
  }, { centre, late: 0.011 });
  return pair.map((x) => {
    const y = eq(x, ['high', Math.max(60, hz(midi) * 0.55), 0.7], ...peaks);
    // Driving it leans the wave to one side; what is below the note is that, and not the brass.
    return ends(eq(drive(mute ? eq(y, ...mute) : y, 0.55 + 0.5 * vel), ['high', Math.max(60, hz(midi) * 0.6), 0.7]), 0.0005, 0.01);
  });
};
const TRUMPET = [['peak', 1250, 0.9, 4.5], ['peak', 2600, 1, 4], ['peak', 420, 0.8, -2.5]];
const TROMBONE = [['peak', 560, 0.9, 3], ['peak', 1450, 1, 3], ['highshelf', 5200, 0.7, -3]];
const trumpets = { n: 4, wide: 0.42, centre: 0.18, bright: 1.25, peaks: TRUMPET };
const trombones = { n: 4, wide: 0.4, centre: -0.2, bright: 0.72, bore: 1.4, growl: 0.16, attack: 0.024, peaks: TROMBONE };

/** One baritone saxophone, which is never invited alone twice: a reed, a long cone, and a voice in it. */
function bari({ r, midi, sec, vel, to }) {
  const f = hz(midi);
  const long = Math.max(0.05, sec) + 0.09;
  const walk = wander(r, long, 6);
  const way = path(midi, to, 0.03);
  const m = (t) => way(t) - 0.9 * Math.exp(-t * 34) + 0.05 * walk(t) + (t > 0.3 ? 0.12 * Math.sin(TAU * 5.4 * t) * Math.min(1, (t - 0.3) * 3) : 0);
  const blow = (t) => Math.min(1, t / 0.014) * (0.74 + 0.26 * Math.exp(-t * 9)) * (t > sec ? Math.exp(-(t - sec) / 0.02) : 1);
  const reed = mix([tone(long, (t) => hz(m(t)), 'saw'), 0, 0.8], [tone(long, (t) => hz(m(t)), 0.28, 0.3), 0, 0.55]);
  const voice = gain(reed, (t) => blow(t) * (1 - 0.42 * vel * (0.5 + 0.5 * Math.sin(TAU * 34 * t))));
  const y = filter(drive(voice, 1.3 + 1.6 * vel), 'low', (t) => 520 + f * 3.5 + 5200 * vel * blow(t), 0.8);
  const x = eq(mix([y, 0, 1], [gain(band(noise(long, r), 1900, 0.7), (t) => 0.05 * blow(t) + 0.12 * Math.exp(-t * 50)), 0, 1]), ['high', 48, 0.7], ['peak', 420, 1, 3], ['peak', 980, 1.2, 5], ['peak', 2300, 1, 4]);
  return stage([ends(x, 0.0005, 0.02), -0.12]);
}

// ------------------------------------------------------------------------- strings one plucks, reeds

/** An electric bass played with a pick by somebody who has been told not to. */
function bass({ r, midi, sec, vel }) {
  const f = hz(midi);
  const long = Math.min(2.6, sec + 0.09);
  const parts = [];
  for (let k = 1; k <= 26 && k * f < 5200; k++) parts.push([k * f * (1 + 0.00007 * k * k), (Math.abs(Math.sin(Math.PI * k * 0.13)) + 0.1) / k ** (0.72 - 0.4 * vel), (2.6 * (55 / f) ** 0.25) / k ** 0.6]);
  const s = level(modes(long, parts, { touch: 0.0011, r }));
  const under = gain(tone(long, f), (t) => Math.min(1, t / 0.006) * 10 ** ((-3 * t) / 3.4));
  const pick = gain(band(noise(0.02, r), 2700, 0.9), fall(0.009));
  const y = eq(drive(mix([s, 0, 1], [under, 0, 0.3], [pick, 0, 0.2 + 0.25 * vel]), 1.9), ['peak', 90, 0.9, 1.5], ['peak', 420, 0.9, -2], ['peak', 1100, 1, 3], ['low', 5200, 0.7]);
  const x = ends(gain(y, (t) => (t > sec ? Math.exp(-(t - sec) / 0.018) : 1)), 0.0005, 0.02);
  return [x, x];
}

/** A big hollow guitar with a spring in its amplifier, for riding into town. */
function twang({ r, midi, sec, vel }) {
  const f = hz(midi);
  const long = Math.min(2.2, sec + 0.12);
  const s = string(long, f, { r, t60: 2.4, bright: 0.66, spot: 0.11, pick: 0.32 + 0.3 * vel });
  const y = eq(drive(gain(s, (t) => (t > sec ? Math.exp(-(t - sec) / 0.03) : 1) * (1 - 0.16 * (0.5 + 0.5 * Math.sin(TAU * 6.4 * t)))), 1.7), ['high', 70, 0.7], ['peak', 2300, 1, 3], ['peak', 700, 0.8, -2], ['low', 5600, 0.7]);
  return hall(ends(y, 0.0005, 0.03), { seconds: 0.9, delay: 0.031, dark: 3000, bottom: 260, wet: 0.3, seed: 41, pan: -0.35 });
}

/** Four nylon strings on a small box. Written string by string: [A4 D4 F#4 A4]. */
function uke({ r, midi, sec, vel }) {
  const f = hz(midi);
  const long = Math.min(1.5, sec + 0.2);
  const s = string(long, f, { r, t60: 0.72 * (440 / f) ** 0.4, bright: 0.52, spot: 0.27, pick: 0.42 + 0.3 * vel });
  const box = modes(0.2, [[268, 0.9, 0.09], [452, 0.8, 0.07], [735, 0.45, 0.045], [1180, 0.25, 0.03]], { touch: 0.0011, r });
  const nail = gain(high(noise(0.012, r), 2600), fall(0.005));
  const y = eq(mix([s, 0.0004, 1], [box, 0, 0.3], [nail, 0, 0.1 + 0.12 * vel]), ['high', 190, 0.7], ['peak', 480, 1, 3], ['peak', 3100, 1, 2]);
  return stage([ends(gain(y, (t) => (t > sec ? Math.exp(-(t - sec) / 0.05) : 1)), 0.0003, 0.05), -0.3]);
}

/** Somebody humming into a piece of paper, with dignity. The last note of a line runs out of breath. */
function kazoo({ r, midi, sec, vel, to, sad = false }) {
  const long = sec + 0.12;
  const walk = wander(r, long, 5);
  const way = path(midi, to, 0.09);
  const tired = (t) => (sad ? Math.min(1, Math.max(0, (t - sec * 0.42) / (sec * 0.58))) : 0);
  const m = (t) => way(t) - 2.4 * Math.exp(-t * 26) + 0.09 * walk(t) + (t > 0.22 ? (0.22 + 0.5 * tired(t)) * Math.sin(TAU * (5.6 - 1.6 * tired(t)) * t) * Math.min(1, (t - 0.22) * 2.4) : 0) - 2.6 * tired(t) ** 2.2;
  const breath = (t) => Math.min(1, t / 0.045) * (t > sec ? Math.max(0, 1 - (t - sec) / 0.09) : 1) * (1 - 0.72 * tired(t) ** 1.5) * (0.92 + 0.08 * walk(t + 0.4));
  // A closed mouth first, and then the paper: it only joins in when it is blown at, and then it overdoes it.
  const hum = gain(low(tone(long, (t) => hz(m(t)), 'saw'), 950, 0.8), breath);
  const paper = drive(mix([level(hum), 0, 1.5], [gain(noise(long, r), (t) => 0.1 * breath(t)), 0, 1]), 7, 0.6);
  const buzz = gain(paper, (t) => breath(t) ** 0.8);
  const y = mix([band(buzz, 480, 1.4), 0, 0.3], [band(buzz, 1180, 1.8), 0, 1.6], [band(buzz, 2650, 2), 0, 1.7], [high(buzz, 4300), 0, 0.35]);
  return stage([ends(high(y, 230), 0.002, 0.02), 0.12]);
}

// -------------------------------------------------------------------------------------- the drums

/** The room the drums stand in: small, bright, and pressed flat afterwards so that it answers back. */
const live = (pair, wet, { seconds = 0.5, seed = 5 } = {}) =>
  pair.map((x, c) => {
    const back = squash(level(mix(space(x, { seconds, delay: 0.009 + 0.003 * c, dark: 7500, bottom: 140, wet: 1, seed: seed + 31 * c }), [x, 0, -1])), { over: -22, ratio: 6, attack: 0.002, release: 0.09, up: 9 });
    return mix([x, 0, 1], [back, 0, wet]);
  });

function stompKick({ r, vel }) {
  const body = drive(gain(tone(0.42, glide([0, 260], [0.012, 118], [0.05, 66], [0.34, 49])), fall(0.36, 0.0008)), 2.1);
  const felt = mix([gain(band(noise(0.025, r), 3300, 0.8), fall(0.01)), 0, 0.6], [modes(0.05, [[1250, 0.6, 0.014], [2600, 0.45, 0.009], [4100, 0.2, 0.006]], { touch: 0.0002, r }), 0, 0.5]);
  const x = level(eq(mix([body, 0, 1], [felt, 0, 0.6 + 0.5 * vel]), ['peak', 58, 1, 2], ['peak', 300, 0.9, -5], ['peak', 3600, 0.9, 4]));
  return live([x, x], 0.09, { seconds: 0.3, seed: 71 });
}

function crackSnare({ r, vel }) {
  const shell = modes(0.3, [[r.range(188, 194), 1, 0.17], [338, 0.75, 0.12], [486, 0.4, 0.08], [812, 0.25, 0.05]], { touch: 0.0004, bend: 0.045, r });
  const wires = (s) => gain(eq(noise(0.32, s), ['high', 1300, 0.7], ['peak', 4700, 0.7, 5]), (t) => fall(0.23, 0.0006)(t) + 0.9 * Math.exp(-t * 170));
  const x = [wires(r), wires(r)].map((w) => squash(level(mix([shell, 0, 0.85], [w, 0, 0.42 + 0.22 * vel])), { over: -13, ratio: 3.5, up: 4 }));
  return live(x, 0.34 * vel, { seconds: 0.55, seed: 83 });
}

/** The whole street, thirty pairs of hands wide. */
const people = (r, n, spread, make_) => stage(...Array.from({ length: n }, () => [make_(), r.range(-1, 1), Math.abs((r.next() + r.next() + r.next()) / 1.5 - 1) * spread, r.range(0.45, 1)]));
function hands({ r, vel }) {
  const x = people(r, 30, 0.026, () => smack(r, { cup: r.range(620, 1350), flat: r.range(1600, 3300), length: r.range(0.02, 0.05), fingers: r.range(0.15, 0.5) }));
  return live(each(x, (y) => eq(level(y), ['high', 260, 0.7])), 0.3 + 0.12 * vel, { seconds: 0.7, seed: 97 });
}
/** The game's own best high five, whose ring can be had on any note: tunes can be played on it. */
function five({ r, midi, vel, count = 0 }) {
  const f = hz(midi);
  const t60 = 1.15 * (600 / f) ** 0.35;
  const ring = mix([chimeTone(r, f, t60), 0, 1], [modes(0.5, [[f, 1, 0.34], [f * 3.93, 0.5, 0.12], [f * 9.2, 0.2, 0.04]], { touch: 0.0002, r }), 0, 0.7]);
  // Left hand, right hand.
  const side = count % 2 ? 0.16 : -0.16;
  return stage([level(HANDS.fivePerfect.make(r)), side, 0, 1], [ends(level(ring), 0, 0.12), -2 * side, 0.0015, 0.42 * vel]);
}
/** And their feet, on something wooden. */
function feet({ r }) {
  const x = people(r, 22, 0.03, () => mix([modes(0.3, [[r.range(62, 88), 1, 0.14], [r.range(118, 160), 0.7, 0.1], [r.range(230, 330), 0.35, 0.06]], { touch: 0.003, r }), 0, 1], [gain(band(noise(0.04, r), r.range(500, 1100), 0.7), fall(0.028)), 0, 0.5]));
  return live(each(x, (y) => level(y)), 0.18, { seconds: 0.5, seed: 101 });
}

/** A drum as large as a room, and the room. */
function bigDrum({ r, vel }) {
  const x = mix([taiko(r, 58, { t60: 1.1, hard: 0.5 + 0.6 * vel }), 0, 1], [thump(130, 41, 0.6, { drop: 0.06 }), 0, 0.55], [taiko(r, 83, { t60: 0.6, hard: vel }), 0.004, 0.4]);
  return hall(level(drive(level(x), 1.5)), { seconds: 1.6, delay: 0.018, dark: 3000, bottom: 45, wet: 0.3, seed: 113 });
}

/** Two pairs of cymbals, one on either side, never the same twice. */
const crashes = ({ r, vel }) => stage([cymbal(r, 2.6, { t60: 2.4, bright: 0.85 + 0.25 * vel }), -0.7, 0, 1], [cymbal(r, 2.4, { t60: 2.1, bright: 1 + 0.15 * vel }), 0.75, 0.004, 0.9]).map((x) => gain(x, line([0, 1], [1.6, 0.8], [2.6, 0])));

/** A sheet of bronze as tall as a person. It takes a moment to realise what has been done to it. */
const gong = ({ r }) => {
  const one = () => {
    const low_ = Array.from({ length: 46 }, (_, i) => [52 * (1 + i * 0.61 + i * i * 0.021) * r.about(0.03), 0.9 / (1 + i * 0.13), 5.5 / (1 + i * 0.05), r.range(0.2, 1.6)]);
    const shimmer = gain(high(noise(5, r), 2600), (t) => 0.17 * Math.min(1, t / 0.28) ** 1.6 * 10 ** ((-3 * t) / 3.8));
    return level(mix([gain(modes(5, low_, { touch: 0.0016, r }), (t) => 1 - 0.35 * Math.exp(-t * 9)), 0, 0.5], [level(shimmer), 0, 0.3]));
  };
  return stage([one(), -0.6, 0], [one(), 0.6, 0.002]).map((x) => ends(x, 0.001, 0.8));
};

// ---------------------------------------------------------------------------------- the directory

/** `lowest`, `highest`: beyond that nobody has rehearsed. Drums have neither. `same`: so many different strokes, then again from the first. */
export const STUDIO = {
  piano: { lowest: 28, highest: 98, play: piano },
  violins: { lowest: 55, highest: 100, play: bowed({ n: 12, wide: 0.62, centre: -0.22, body: violin, floor: 150 }) },
  violas: { lowest: 48, highest: 81, play: bowed({ n: 8, wide: 0.5, centre: 0.2, body: violin, bright: 0.8, floor: 110 }) },
  celli: { lowest: 36, highest: 72, play: bowed({ n: 7, wide: 0.42, centre: 0.42, body: cello, bright: 0.72, floor: 48 }) },
  basses: { lowest: 24, highest: 55, play: bowed({ n: 5, wide: 0.3, centre: 0.3, body: cello, bright: 0.5, floor: 30 }) },
  spiccato: { lowest: 48, highest: 96, play: bounced({ n: 9, wide: 0.6, centre: -0.1, body: violin }) },
  trumpets: { lowest: 52, highest: 90, play: blown(trumpets) },
  trumpetsFall: { lowest: 52, highest: 90, play: blown({ ...trumpets, fall: 9 }) },
  trumpetsShake: { lowest: 52, highest: 90, play: blown({ ...trumpets, shake: 1.7, fall: 5 }) },
  trumpetsRip: { lowest: 52, highest: 90, play: blown({ ...trumpets, rip: 7 }) },
  trumpetsSwell: { lowest: 52, highest: 90, play: blown({ ...trumpets, swell: 0.78, attack: 0.04 }) },
  trombones: { lowest: 31, highest: 74, play: blown(trombones) },
  trombonesFall: { lowest: 31, highest: 74, play: blown({ ...trombones, fall: 8 }) },
  trombonesSwell: { lowest: 31, highest: 74, play: blown({ ...trombones, swell: 0.8, attack: 0.05 }) },
  bari: { lowest: 33, highest: 62, play: bari },
  bass: { lowest: 26, highest: 60, play: bass },
  twang: { lowest: 33, highest: 72, play: twang },
  uke: { lowest: 60, highest: 84, play: uke },
  kazoo: { lowest: 48, highest: 79, play: kazoo },
  kazooSad: { lowest: 48, highest: 79, play: (n) => kazoo({ ...n, sad: true }) },
  stompKick: { same: 3, play: stompKick },
  crackSnare: { same: 6, play: crackSnare },
  hands: { same: 6, play: hands },
  fives: { lowest: 60, highest: 96, play: five },
  feet: { same: 4, play: feet },
  bigDrum: { same: 4, play: bigDrum },
  crashes: { same: 3, play: crashes },
  gong: { same: 1, play: gong },
};

// ------------------------------------------------------------------- things that are not instruments

/** A big quiet room with nobody saying anything: air, a transformer somewhere, a chair. */
export function roomTone(seconds, r) {
  const side = () => {
    const air = eq(noise(seconds, r, 'pink'), ['low', 640, 0.6], ['high', 45, 0.7]);
    const hiss = band(noise(seconds, r), 5200, 0.5);
    const hum = make(seconds, (t) => 0.5 * Math.sin(TAU * 50 * t) + 0.35 * Math.sin(TAU * 100 * t + 1) + 0.12 * Math.sin(TAU * 150 * t + 2));
    return mix([air, 0, 1], [hiss, 0, 0.035], [hum, 0, 0.045]);
  };
  return [side(), side()].map((x) => ends(x, 0.03, 0.02));
}

/**
 * Something is coming, for `seconds`, and then it is there. Air and a tone that both go up, slowly at
 * first; a tremble that gets faster. It ends at its loudest: whatever comes next has to be good.
 */
export function riser(seconds, r, { from = 57, to = 81, top = 9000 } = {}) {
  const u = (t) => Math.min(1, t / seconds);
  const shape = (t) => 0.05 + 0.95 * u(t) ** 2.6;
  let turn = 0;
  let last = 0;
  const tremble = (t) => {
    turn += Math.max(0, t - last) * (3 + 13 * u(t) ** 2);
    last = t;
    return 1 - 0.45 * u(t) * (0.5 + 0.5 * Math.cos(TAU * turn));
  };
  const flutter = make(seconds, (t) => tremble(t));
  const side = (off) => {
    const air = filter(noise(seconds, r), 'band', (t) => 280 * (top / 280) ** (u(t) ** 1.35), 1.1);
    const notes = [0, 7.02, 12, 19.02].map((k, i) => [tone(seconds, (t) => hz(from + k + off * (i % 2 ? 0.07 : -0.07) + (to - from) * u(t) ** 1.8), 'saw', r.next()), 0, [1, 0.6, 0.6, 0.35][i]]);
    const y = mix([level(air), 0, 0.75], [filter(level(mix(...notes)), 'low', (t) => 300 + 6200 * u(t) ** 2.2, 0.9), 0, 0.42]);
    return y.map((v, i) => v * flutter[i] * shape(i / RATE));
  };
  return [side(1), side(-1)].map((x) => high(x, 160));
}

/**
 * The biggest hit there is. It is made of what everybody knows is large: a floor that drops, a hand on a
 * hand, bronze, a door the size of a street; and then of things that come down again. It is in D, or
 * `key` semitones above.
 */
export function biggest(r, { key = 0 } = {}) {
  const k = semis(key);
  const sub = gain(tone(4.2, glide([0, 150], [0.05, 62 * k], [0.35, 36.7 * k], [4, 33 * k])), (t) => Math.min(1, t / 0.002) * 10 ** ((-3 * t) / 4.4));
  const floor = drive(mix([sub, 0, 1], [thump(210, 44, 0.9, { drop: 0.07 }), 0, 0.9]), 2.6);
  const slab = (s) => drive(mix([gain(low(noise(2.4, s, 'brown'), 900), fall(0.9, 0.001)), 0, 2.4], [modes(2, [[73.4 * k, 1, 1.1], [110 * k, 0.7, 0.8], [146.8 * k, 0.6, 0.7], [220 * k, 0.35, 0.4], [311, 0.3, 0.3]], { touch: 0.002, bend: 0.08, r: s }), 0, 0.7]), 2.2);
  const palm = (s) => mix(...Array.from({ length: 7 }, (_, i) => [smack(s, { cup: 190 + 70 * i, flat: 560 + 210 * i, length: 0.16, fingers: 0.6, air: 0.7 }), i * 0.0018, 0.8]), [gain(high(noise(0.06, s), 1200), fall(0.045, 0.0003)), 0, 1.3]);
  const dust = (s) => mix([gain(filter(noise(4.4, s, 'pink'), 'low', (t) => 260 + 5200 * Math.exp(-t * 1.5), 0.7), line([0, 0], [0.05, 0.9], [0.5, 0.75], [4.3, 0, 0.7])), 0, 1], [gain(clicks(3.4, s, (t) => 90 * Math.exp(-t * 1.1), 0.05), fall(3, 0.25)), 0.25, 0.35]);
  const side = (lean) => {
    const x = mix([floor, 0, 1.15], [slab(r), 0, 0.6], [level(palm(r)), 0.001 * lean, 1.15], [cymbal(r, 4, { t60: 3.6, bright: 0.9 }), 0, 0.42], [level(dust(r)), 0.02, 0.34]);
    return x;
  };
  const bell = gong({ r });
  return [side(0), side(1)].map((x, c) => ends(limit(level(space(mix([x, 0, 1], [bell[c], 0, 0.75]), { seconds: 3.2, delay: 0.028 + 0.005 * c, dark: 3800, bottom: 60, wet: 0.35, seed: 211 + c }), 1.5), 0.97, 0.6), 0.0003, 0.6));
}

/** Air drawn in, so that whatever lands at the end of `seconds` lands harder. */
export function inhale(seconds, r) {
  const side = () => {
    const back = reverse(cymbal(r, seconds, { t60: seconds * 1.1, bright: 1 }));
    const air = gain(band(noise(seconds, r), 900, 0.5), (t) => (t / seconds) ** 3);
    return ends(gain(mix([level(back), 0, 0.8], [air, 0, 0.7]), (t) => (t / seconds) ** 1.3), 0.01, 0.004);
  };
  return [side(), side()];
}

/** The telephone of the game's studio (its bells are a C and an E), ringing for `seconds` and then dying away. */
export function phone(seconds, r) {
  const y = quiet(seconds + 0.5);
  for (let t = 0, i = 0; t < seconds; t += r.range(0.96, 1.04) / 46, i++) {
    const f = i % 2 ? 1318 : 1046;
    put(y, modes(0.5, [[f, 1, 0.42], [f * 2.41, 0.6, 0.26], [f * 3.86, 0.4, 0.15], [f * 5.7, 0.2, 0.07]], { touch: 0.00012, r }), t, r.range(0.8, 1));
  }
  return stage([ends(high(y, 500), 0, 0.1), 0.35]);
}

/** Past the camera. */
export const swish = (seconds, r) => {
  const x = whoosh(r, seconds, glide([0, 380], [seconds * 0.55, 3400], [seconds, 700]), { q: 0.8, top: 0.55, sharp: 2.2 });
  const n = x.length;
  return [x.map((v, i) => v * Math.cos((i / n) * (Math.PI / 2)) * Math.SQRT2), x.map((v, i) => v * Math.sin((i / n) * (Math.PI / 2)) * Math.SQRT2)];
};

// ------------------------------------------------------------------------------------------ desks

/** What a console does to a whole group of players: `part.desk` of a cue. Left and right are squeezed alike. */
export const DESKS = {
  /** Drums: a second copy pressed flat and laid under the first, so that they are large without being louder. */
  drums: ([l, r]) => {
    const g = squeeze(l, r, { over: -26, ratio: 8, attack: 0.012, release: 0.11, up: 12 });
    return [l, r].map((x) => eq(x.map((v, i) => 0.8 * v + 0.34 * Math.tanh(1.4 * v * g[i])), ['peak', 72, 1, 1.5], ['highshelf', 7000, 0.7, 2]));
  },
  /** Everybody else: held together a little, warmed a little. */
  band: ([l, r]) => {
    const g = squeeze(l, r, { over: -20, ratio: 2, attack: 0.025, release: 0.18, up: 1.5 });
    return [l, r].map((x) => eq(x.map((v, i) => Math.tanh(1.15 * v * g[i]) / 1.12), ['peak', 330, 0.7, -1.5], ['highshelf', 6500, 0.7, 1.5]));
  },
};

/** The gain that a compressor listening to both sides would ride, sample by sample. */
function squeeze(l, r, { over, ratio, attack, release, up }) {
  const g = new Float32Array(l.length);
  const [a, b] = [Math.exp(-1 / (attack * RATE)), Math.exp(-1 / (release * RATE))];
  let e = 0;
  for (let i = 0; i < l.length; i++) {
    const v = Math.max(Math.abs(l[i]), Math.abs(r[i]));
    e = v > e ? a * e + (1 - a) * v : b * e + (1 - b) * v;
    const d = 20 * Math.log10(e + 1e-9) - over;
    g[i] = 10 ** (((d > 0 ? -d * (1 - 1 / ratio) : 0) + up) / 20);
  }
  return g;
}

export { quiet, secondsOf };
