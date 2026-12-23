/** What can be fitted where the horn was, and where the engine was. Each is a file of its own: nobody needs ten horns at once. */
import { RATE, band, cut, drive, eq, filter, gain, glide, hall, high, hz, level, line, low, make, mix, noise, pitchOf, quiet, resonate, secondsOf, sing, space, squash, tone } from '../synth.mjs';
import { chimeTone, metal, squeak, wood } from '../parts.mjs';
import { trombone } from '../players.mjs';
import { onset } from './crowd.mjs';
import { moo } from './story.mjs';
import { reed } from './things.mjs';

const TAU = Math.PI * 2;

/** A rubber bulb on a brass horn: out, and in again. */
const bulb = (r, f, sec) => {
  const x = tone(sec, (t) => f * (1 + 0.06 * Math.sin((Math.PI * t) / sec)), 0.3);
  const y = mix([band(x, 640, 3), 0, 1], [band(x, 1350, 4), 0, 0.9], [band(x, 2500, 3), 0, 0.4], [band(noise(sec, r), 1500, 0.9), 0, 0.12]);
  return level(gain(drive(level(y), 1.8), (t) => Math.min(1, t / 0.012) * Math.min(1, (sec - t) / 0.03)));
};

/** Quack: a split reed, mostly nose. */
const quack = (r, f, sec) => {
  const x = tone(sec, (t) => f * (1.12 - (0.3 * t) / sec) * (1 + 0.03 * Math.sin(TAU * 41 * t)), 0.12);
  const wide = (t) => Math.sin(Math.PI * Math.min(1, t / sec) ** 0.7);
  const y = mix([filter(x, 'band', (t) => 880 + 520 * wide(t), 4), 0, 1.3], [filter(x, 'band', (t) => 2100 + 500 * wide(t), 5), 0, 1], [band(x, 3700, 4), 0, 0.3]);
  return level(gain(drive(level(y), 2), (t) => Math.min(1, t / 0.012) * Math.min(1, (sec - t) / 0.05)));
};

export const horns = {
  beep: { n: 1, make: () => mix([reed(hz(78), 0.13), 0, 0.7], [reed(hz(81), 0.13), 0, 0.7], [reed(hz(78), 0.24), 0.19, 0.7], [reed(hz(81), 0.24), 0.19, 0.7]) },
  clown: { n: 1, make: (r) => mix([bulb(r, 233, 0.17), 0, 1], [bulb(r, 196, 0.12), 0.21, 0.75], [bulb(r, 238, 0.17), 0.42, 0.95], [bulb(r, 199, 0.12), 0.63, 0.7], [squeak(r, 0.06, glide([0, 900], [0.06, 600]), { grain: 0.5 }), 0.17, 0.1]) },
  moo: { n: 1, make: (r) => space(moo(r, 1.15, 138), { seconds: 0.6, delay: 0.02, dark: 2600, wet: 0.14, seed: 9 }) },
  gary: {
    n: 2,
    make: async (r, v, kit) => {
      const x = onset(await kit.take(v ? 'beep' : 'beep2'));
      return squash(eq(level(x), ['high', 80, 0.7], ['lowshelf', 170, 0.7, 3], ['highshelf', 6000, 0.7, 3]), { over: -18, ratio: 3, up: 4 });
    },
  },
  opera: {
    n: 1,
    make: async (r, v, kit) => {
      // A soprano, a note she is proud of, and the theatre it was meant for.
      const x = onset(await kit.take('opera2'));
      const f0 = pitchOf(x);
      let from = 0;
      while (from < f0.length && !(f0[from] > 0)) from++;
      const vowel = cut(x, from / 200, Math.min(secondsOf(x), from / 200 + 1.5));
      const note = (t) => hz(81) * 2 ** ((-2.2 * Math.exp(-t * 13) + 0.62 * Math.sin(TAU * 5.7 * t) * Math.min(1, t * 3)) / 12);
      const y = sing(vowel, note, 1, 1.06);
      return hall(eq(level(gain(y, line([0, 0], [0.09, 1], [secondsOf(y) - 0.25, 1], [secondsOf(y), 0]))), ['peak', 3000, 1.2, 5], ['high', 300, 0.7]), { seconds: 1.5, delay: 0.03, dark: 5200, bottom: 300, wet: 0.35, seed: 19 })[0];
    },
  },
  duck: { n: 1, make: (r) => mix([quack(r, 172, 0.17), 0, 1], [quack(r, 164, 0.24), 0.24, 0.95]) },
  doorbell: { n: 1, make: (r) => mix([chimeTone(r, hz(78), 1.3, { hard: 0.0008, soft: true }), 0, 1], [chimeTone(r, hz(74), 1.5, { hard: 0.0008, soft: true }), 0.42, 1], [wood(r, 300, { t60: 0.03 }), 0, 0.2]) },
  trombone: { n: 1, make: (r) => trombone(r, glide([0, hz(57)], [0.12, hz(57)], [0.24, hz(62)], [0.62, hz(62)], [1.05, hz(50)]), 1.1, line([0, 0.05], [0.1, 0.9], [0.2, 0.25], [0.36, 1], [0.8, 0.7], [1.1, 0.05])) },
  crowd: { n: 1, make: async (r, v, kit) => mix(...(await Promise.all(['Aria', 'Bill', 'Charlie', 'Freya', 'Grace', 'Jeremy', 'Jessica', 'Laura', 'Matilda', 'Roger', 'Serena'].map(async (w) => [level(onset(await kit.take(`hey.${w}`))), Math.abs(r.next() - 0.5) * 0.03, 0.2])))) },
  meow: { n: 2, make: async (r, v, kit) => squash(high(level(onset(await kit.take(v ? 'meow' : 'meow2'))), 220), { over: -18, ratio: 2.5, up: 3 }) },
};

/** Lay a loop out with its own neighbours either side, so that the codec never sees an edge. */
const LEAD = 0.15;
function around(x) {
  const lead = Math.round(LEAD * RATE);
  const y = new Float32Array(x.length + 2 * lead);
  for (let i = 0; i < y.length; i++) y[i] = x[(((i - lead) % x.length) + x.length) % x.length];
  return y;
}
/** End to beginning without a seam: `over` seconds of cross-fade. */
function seamless(x, over) {
  const n = Math.round(over * RATE);
  const y = x.slice(0, x.length - n);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    y[i] = x[i] * Math.sin((u * Math.PI) / 2) + x[x.length - n + i] * Math.cos((u * Math.PI) / 2);
  }
  return y;
}
/** The `sec` seconds of `x` whose colour and level change least. */
function steadiest(x, sec) {
  const step = Math.round(0.02 * RATE);
  const parts = [low(x, 350), band(x, 700, 1), band(x, 1500, 1), high(x, 2500)];
  const rows = [];
  for (let o = 0; o + step <= x.length; o += step)
    rows.push(parts.map((y) => {
      let e = 1e-9;
      for (let i = o; i < o + step; i++) e += y[i] * y[i];
      return 10 * Math.log10(e);
    }));
  const n = Math.min(rows.length - 1, Math.round(sec / 0.02));
  let best = Infinity;
  let at = 0;
  for (let i = 0; i + n <= rows.length; i++) {
    let v = 0;
    for (let k = 0; k < parts.length; k++) {
      const col = rows.slice(i, i + n).map((r) => r[k]);
      const m = col.reduce((a, b) => a + b, 0) / n;
      v += col.reduce((a, b) => a + (b - m) ** 2, 0) / n;
    }
    if (v < best) (best = v), (at = i);
  }
  return x.slice(at * step, (at + n) * step);
}
const LOOPS = { mouth: 0.9, kazoo: 1, purr: 1.8, sewing: 0.8, spaceship: 2 };
const loop = (id) => () => [LEAD, LEAD + LOOPS[id]];

export const engines = {
  mouth: {
    n: 1,
    loop: loop('mouth'),
    make: async (r, v, kit) => {
      // The long brum at the end, held on one note: lips at 100 Hz, breath and all.
      const x = await kit.take('brum2');
      const f0 = pitchOf(x, 60, 300);
      let best = 0;
      let run = 0;
      let end = 0;
      f0.forEach((f, i) => {
        run = f > 0 ? run + 1 : 0;
        if (run > best) (best = run), (end = i);
      });
      const long = steadiest(cut(x, (end - best + 8) / 200, (end - 6) / 200), 0.4);
      const sec = LOOPS.mouth + 0.2;
      const flutter = make(sec, (t) => 1 - 0.42 * (0.5 + 0.5 * Math.cos(TAU * 24.444 * t)));
      const held = sing(long, 100, sec / secondsOf(long) + 0.02).slice(0, Math.round(sec * RATE));
      return around(level(seamless(squash(level(held.map((s, i) => s * flutter[i])), { over: -20, ratio: 4, up: 4 }), 0.2)));
    },
  },
  kazoo: {
    n: 1,
    loop: loop('kazoo'),
    make: (r) => {
      // Humming, and a bit of paper that minds.
      const hum = tone(LOOPS.kazoo + 0.2, (t) => 150 * (1 + 0.008 * Math.sin(TAU * 5 * t)), 'saw');
      const paper = drive(mix([low(hum, 900), 0, 1.4], [noise(LOOPS.kazoo + 0.2, r), 0, 0.05]), 5, 0.6);
      const nose = mix([band(paper, 1150, 2.4), 0, 1.1], [band(paper, 2600, 3), 0, 1], [band(paper, 460, 2), 0, 0.7], [high(paper, 4200), 0, 0.18]);
      return around(level(seamless(nose, 0.2)));
    },
  },
  purr: {
    n: 1,
    loop: loop('purr'),
    make: (r) => {
      // In and out, 25 beats a second: a very contented cylinder.
      const sec = LOOPS.purr;
      const x = quiet(sec + 0.2);
      for (let k = 0; k / 25 < sec + 0.2; k++) {
        const t = k / 25;
        const u = (t % sec) / sec;
        const breath = u < 0.55 ? Math.sin((Math.PI * u) / 0.55) ** 0.6 : 0.75 * Math.sin((Math.PI * (u - 0.55)) / 0.45) ** 0.6;
        const o = Math.round(t * RATE);
        for (let i = 0; i < 90 && o + i < x.length; i++) x[o + i] += Math.sin((Math.PI * i) / 90) * (0.35 + 0.65 * breath) * r.range(0.85, 1.1);
      }
      const y = mix([resonate(mix([x, 0, 1], [noise(sec + 0.2, r), 0, 0.012]), [[118, 0.6, 0.04], [196, 1, 0.035], [390, 1.1, 0.025], [720, 0.9, 0.018], [1350, 0.55, 0.012], [2300, 0.25, 0.008]]), 0, 1]);
      return around(level(seamless(y, 0.2)));
    },
  },
  sewing: {
    n: 1,
    loop: loop('sewing'),
    make: (r) => {
      // Eight stitches: needle down, bobbin, needle up, and a belt that ticks.
      const sec = LOOPS.sewing;
      const step = sec / 8;
      const y = quiet(sec);
      const put_ = (x, t, g) => {
        // What rings past the end of the loop rings into its beginning.
        const o = Math.round(t * RATE);
        for (let i = 0; i < x.length; i++) y[(o + i) % y.length] += x[i] * g;
      };
      for (let k = 0; k < 8; k++) {
        put_(metal(r, 0.06, [[1340 * r.about(0.02), 1, 0.025], [2650, 0.6, 0.02], [620, 0.8, 0.03]], { touch: 0.0002, bright: 0.45, t60: 0.02 }), k * step, k % 2 ? 0.75 : 0.9);
        put_(wood(r, 330 * r.about(0.03), { t60: 0.03 }), (k + 0.33) * step, 0.7);
        put_(metal(r, 0.05, [[1890, 1, 0.02], [3300, 0.5, 0.015]], { touch: 0.0002, bright: 0.4, t60: 0.015 }), (k + 0.62) * step, 0.45);
      }
      const motor = make(sec, (t) => 0.1 * Math.sin(TAU * 120 * t) + 0.06 * Math.sin(TAU * 240 * t + 1) + 0.05 * Math.sin(TAU * 480 * t + 2) * (0.6 + 0.4 * Math.cos(TAU * 10 * t)));
      return around(level(mix([y, 0, 1], [motor, 0, 1.4])));
    },
  },
  spaceship: {
    n: 1,
    loop: loop('spaceship'),
    make: () => {
      // Every part of it goes round a whole number of times in two seconds.
      const sec = LOOPS.spaceship;
      const p = (f) => TAU * Math.round(f * sec) / sec;
      const y = make(sec, (t) => {
        const wob = 0.35 * Math.sin(p(6) * t);
        const a = Math.sin(p(110) * t + 2.4 * Math.sin(p(1.5) * t) + wob);
        const b = Math.sin(p(220.5) * t + 1.6 * Math.sin(p(2) * t) + 2 * wob);
        const c = Math.sin(p(165) * t) * Math.sin(p(330.5) * t + 1.2 * Math.sin(p(0.5) * t));
        const d = Math.sin(p(880) * t + 3 * Math.sin(p(5) * t)) * (0.5 + 0.5 * Math.sin(p(8) * t)) ** 2;
        return 0.6 * a + 0.4 * b + 0.45 * c + 0.13 * d;
      });
      return around(level(drive(y, 1.4)));
    },
  },
};
