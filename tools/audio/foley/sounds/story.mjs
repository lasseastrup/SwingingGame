/**
 * The advert and the story: moments that happen once and are remembered. An arm comes out of a car, a
 * set falls down, a title lands, the Moon opens an eye.
 */
import { RATE, band, clicks, cut, drive, eq, fall, filter, gain, glide, hall, high, hz, level, limit, line, low, make, mix, modes, noise, over, put, quiet, read, resonate, reverse, secondsOf, space, speed, squash, stage, tone } from '../synth.mjs';
import { HUBCAP, boing, chimeTone, cork, fat, glass, metal, paper, smack, spinDown, splat, splinter, squeak, thump, tumble, whoosh, wood } from '../parts.mjs';
import { brass, chord, cymbal, glock, harp, strings, taiko, trombone } from '../players.mjs';

const TAU = Math.PI * 2;

/** The rubber arm swinging about once it is out. */
const wobble = (r, f = 150, sec = 1.1, wag = 9) => {
  const swing = (t) => Math.exp(-t * 2.6) * Math.sin(TAU * (wag * t - (wag * 0.2 * t * t) / sec));
  const x = tone(sec, (t) => f * (1 + 0.34 * swing(t)), 0.24);
  const y = mix([low(x, 520), 0, 0.8], [filter(x, 'band', (t) => 620 * (1 + 0.6 * swing(t)), 2.4), 0, 1.2]);
  return level(gain(y, (t) => Math.min(1, t / 0.01) * 10 ** ((-3 * t) / (sec * 0.9))));
};

/** Rock against rock, a long way down. */
const grind = (r, sec, shape, f = 210) =>
  level(gain(resonate(mix([clicks(sec, r, 210, 0.1), 0, 1], [noise(sec, r, 'brown'), 0, 0.06]), [[f * 0.5, 1, 0.12], [f, 1, 0.09], [f * 1.7, 0.7, 0.07], [f * 2.9, 0.5, 0.05], [f * 5.2, 0.3, 0.03]].map(([h, a, t]) => [h * r.about(0.08), a, t])), shape));

/** Wine glasses, wet fingers. */
const glasses = (r, notes, sec, shape) =>
  level(gain(mix(...notes.map((m, i) => [make(sec, (t) => Math.sin(TAU * hz(m) * t + i) * (0.75 + 0.25 * Math.sin(TAU * (0.31 + i * 0.13) * t + i * 2)) + 0.12 * Math.sin(TAU * hz(m) * 2.32 * t)), 0, 1 / notes.length]), [band(noise(sec, r), hz(notes[0]) * 2, 12), 0, 0.5]), shape));

/** The breath of something enormous: low voices with no words in them. */
const groan = (r, sec, path, shape) => {
  const x = tone(sec, (t) => path(t) * (1 + 0.012 * Math.sin(TAU * 3.1 * t)), 0.3);
  return level(gain(mix([low(x, 180), 0, 1], [filter(x, 'band', (t) => 260 + 180 * Math.sin((Math.PI * t) / sec), 3), 0, 1.3], [band(x, 860, 4), 0, 0.4]), shape));
};

function scratch(r) {
  // A bar of the band on a record, and a hand on the record.
  const sec = 2.4;
  const band_ = mix(
    [chord([62, 66, 69, 73], (f) => low(tone(sec, f, 'saw'), 2600)), 0, 0.5],
    [tone(sec, hz(38), 'tri'), 0, 0.5],
    ...Array.from({ length: 8 }, (_, i) => [gain(high(noise(0.05, r), 5000), fall(0.04)), i * 0.3, 0.6]),
  );
  const push = line([0, 1], [0.03, 1], [0.07, -4.6], [0.16, -3.2], [0.2, 5.6], [0.3, 3], [0.34, -6.4], [0.45, -2.2], [0.5, 2.2], [0.74, 0.12], [0.86, 0]);
  const out = quiet(0.9);
  const drag = quiet(0.9);
  let p = 1.1 * RATE;
  let n = 0;
  const grain = noise(2, r);
  for (let i = 0; i < out.length; i++) {
    const v = push(i / RATE);
    out[i] = read(band_, Math.max(0, p)) * Math.min(1, Math.abs(v) * 1.4);
    drag[i] = read(grain, (n = (n + Math.abs(v) * 0.42) % (grain.length - 8))) * Math.min(1, Math.abs(v) / 5) ** 0.7;
    p += v;
  }
  return mix([level(drive(out, 1.5)), 0, 0.75], [band(drag, 2300, 0.7), 0, 1], [thump(150, 70, 0.08), 0.04, 0.35], [thump(120, 60, 0.09), 0.74, 0.3]);
}

function crash(r) {
  const parts = [];
  const add = (x, pan, when, g) => parts.push([x, pan, when, g]);
  // It leans.
  add(squeak(r, 0.62, glide([0, 82], [0.4, 118], [0.62, 176]), { grain: 1 }), -0.2, 0, 0.26);
  add(splinter(r, 0.35, { f: 700, n: 7 }), -0.1, 0.3, 0.4);
  // It goes.
  const flat = mix([thump(92, 38, 0.5), 0, 1], [gain(low(noise(0.7, r), 520), fall(0.35, 0.004)), 0, 2.4], [wood(r, 92, { t60: 0.22, hard: 0.002 }), 0, 0.9], [splinter(r, 0.5, { f: 900, n: 34 }), 0, 0.8], [smack(r, { cup: 380, flat: 900, length: 0.09 }), 0, 0.6]);
  add(fat(flat, 2.2), 0, 0.62, 1);
  // And everything that was holding it up, or was held up by it.
  const bits = [
    () => tumble(r, () => wood(r, r.range(180, 520), { t60: 0.09 }), { n: 5, first: 0.12, keep: 0.8 }),
    () => tumble(r, () => metal(r, 0.4, [[r.range(300, 520), 1, 0.2], [r.range(700, 990), 0.8, 0.2], [r.range(1300, 1900), 0.6, 0.15], [r.range(2300, 3100), 0.4, 0.1]], { bright: 0.45 }), { n: 6, first: 0.1, keep: 0.8 }),
    () => glass(r, 0.35, 16),
    () => fat(mix([thump(130, 60, 0.12), 0, 1], [splinter(r, 0.2, { f: 1200, n: 12 }), 0, 0.8])),
    () => metal(r, 0.8, HUBCAP, { bright: 0.4 }),
  ];
  let t = 0.72;
  for (let i = 0; i < 25; i++) {
    add(bits[i % 5](), r.range(-0.9, 0.9), t, (1 - i / 31) * r.range(0.32, 0.8));
    t += 0.035 + 0.011 * i * r.range(0.4, 1.4);
  }
  // A lamp, just when that seemed to be all.
  add(mix([cork(r, 900, { t60: 0.03 }), 0, 0.8], [glass(r, 0.3, 14, { f: 4200 }), 0.01, 0.8]), 0.55, 2.95, 0.5);
  // And one hubcap, from somewhere, in its own time.
  const cap = spinDown(r, HUBCAP, { sec: 2.1, from: 3.6, to: 60 });
  add(cut(cap, 0, 0.7), 0.7, 3.62, 0.4);
  add(cut(cap, 0.7, 1.4), 0.45, 4.32, 0.42);
  add(cut(cap, 1.4), 0.2, 5.02, 0.44);
  return stage(...parts).map((x, c) => mix([x, 0, 1], [space(cut(x, 0, 3.4), { seconds: 1.1, delay: 0.016, dark: 3600, wet: 0.3, seed: 31 + c }), 0, 0.3]));
}

/** A word of the title, landing. `big`: the second one. */
function slam(r, big) {
  const len = big ? 3 : 1.7;
  const hit = mix(
    [thump(big ? 124 : 136, big ? 38 : 52, big ? 0.8 : 0.4, { drop: 0.07 }), 0, 0.62],
    [taiko(r, big ? 73 : 98, { t60: big ? 0.9 : 0.5 }), 0, 0.6],
    [taiko(r, big ? 147 : 196, { t60: 0.35 }), 0.004, 0.6],
    [smack(r, { cup: 420, flat: 1100, length: 0.11, air: 0.6 }), 0, 1.5],
    [smack(r, { cup: 760, flat: 2100, length: 0.06 }), 0.009, 0.9],
    [splinter(r, 0.18, { f: 1000, n: 12 }), 0, 0.7],
    // A gate the size of a cinema, in D.
    [metal(r, 1.6, [[146.8, 0.6, 0.7], [220, 0.8, 0.9], [293.7, 1, 1], [440, 0.7, 0.8], [589, 0.6, 0.6], [885, 0.4, 0.45], [1330, 0.3, 0.3]], { touch: 0.0008, bend: 0.02, bright: 0.6, t60: 0.4 }), 0, big ? 1.1 : 0.7],
    [gain(low(noise(0.5, r), 1400), fall(big ? 0.4 : 0.22, 0.002)), 0, 1.3],
  );
  const body = fat(hit, big ? 2.6 : 2.1);
  return hall(body, { seconds: big ? 2.6 : 1.4, delay: 0.014, dark: 5200, bottom: 110, wet: big ? 0.55 : 0.36, seed: big ? 71 : 61 }).map((x) => limit(level(cut(x, 0, Math.min(len, secondsOf(x))), 1.15), 0.95, 0.7));
}

/** The whole planet joins in: one clap, cut off as if the world had to catch its breath. */
function giantFive(r) {
  const near = mix(...Array.from({ length: 5 }, (_, i) => [smack(r, { cup: 210 + 60 * i, flat: 640 + 170 * i, length: 0.2, fingers: 0.6, air: 0.7 }), i * 0.0025, 0.7]));
  const body = mix(
    [near, 0, 1.9],
    [speed(smack(r, { cup: 620, flat: 1700, length: 0.06 }), 0.5), 0, 1.5],
    [smack(r, { cup: 700, flat: 1900, length: 0.07 }), 0.001, 1.2],
    [thump(170, 36, 1, { drop: 0.1 }), 0, 0.8],
    [thump(300, 98, 0.3, { drop: 0.05 }), 0, 0.9],
    [gain(low(noise(0.8, r), 2600), fall(0.42, 0.001)), 0, 2.4],
    [splinter(r, 0.25, { f: 900, n: 20 }), 0.003, 0.8],
  );
  const wide = hall(fat(body, 3.2), { seconds: 1.6, delay: 0.011, dark: 6500, bottom: 60, wet: 0.5, seed: 91 });
  // Cut: what follows is silence, and that is the loudest part.
  return wide.map((x) => gain(limit(level(cut(x, 0, 0.62), 1.25), 0.96, 0.7), line([0, 1], [0.34, 1], [0.6, 0, 0.7])));
}

/** And then it arrives: the shock wave, going over and on round the world. Somebody's car alarm goes off. */
function giantWave(r) {
  const sec = 4.6;
  const swell = line([0, 0], [0.55, 1, 2.2], [0.8, 0.85], [1.9, 0.3, 0.7], [4.2, 0, 1.2]);
  const roar = (seed) => {
    void seed;
    const n = mix([noise(sec, r, 'brown'), 0, 1.6], [noise(sec, r, 'pink'), 0, 0.9]);
    return gain(filter(n, 'low', (t) => 180 + 6200 * swell(t) ** 1.8, 0.8), swell);
  };
  const front = whoosh(r, 1.5, glide([0, 240], [0.55, 2600], [1.5, 380]), { q: 0.8, top: 0.4, sharp: 1.8 });
  const boom = [thump(96, 27, 1.5, { drop: 0.2, soft: 0.03 }), 0.5, 1.3];
  const siren = (t) => (Math.floor(t * 3.2) % 2 ? 930 : 690);
  const alarm = gain(eq(tone(1.9, siren, 0.3), ['band', 1500, 1.2]), line([0, 0], [0.04, 1], [1.7, 0.8], [1.9, 0]));
  const l = mix([roar(1), 0, 1], [front, 0.02, 0.85], boom, [glass(r, 0.9, 26, { f: 2600 }), 0.75, 0.16], [tumble(r, () => wood(r, r.range(200, 500)), { n: 6, first: 0.16 }), 0.95, 0.14]);
  const rr = mix([roar(2), 0, 1], [front, 0.1, 0.85], boom, [glass(r, 0.9, 20, { f: 3000 }), 0.9, 0.18], [space(alarm, { seconds: 1, delay: 0.05, dark: 2200, wet: 0.7, seed: 8 }), 2.05, 0.055], [spinDown(r, HUBCAP, { sec: 1.6 }), 1.6, 0.08]);
  return [l, rr].map((x) => limit(level(x, 1.2), 0.95, 0.7));
}

const phoneBell = (r, sec) => {
  // Two bells and a clapper that cannot choose.
  const y = quiet(sec + 0.8);
  let t = 0;
  let side = 0;
  while (t < sec) {
    const f = side ? 1318 : 1046;
    put(y, modes(0.7, [[f, 1, 0.5], [f * 2.41, 0.6, 0.3], [f * 3.86, 0.4, 0.18], [f * 5.7, 0.2, 0.08]], { touch: 0.00012, r }), t, r.range(0.8, 1));
    side = 1 - side;
    t += (1 / 46) * r.range(0.96, 1.04);
  }
  return y;
};

function printer(r) {
  const y = quiet(1.5);
  // Four lines of small print, in triplicate.
  let t = 0;
  for (let k = 0; k < 4; k++) {
    const sec = [0.17, 0.13, 0.19, 0.1][k];
    const pins = tone(sec, (s) => 300 * (1 + 0.04 * Math.sin(40 * s)) + 25 * (k % 2), 0.12);
    const dots = make(sec, (s) => (Math.sin(s * 211 * (k + 3)) > -0.4 ? 1 : 0.15));
    put(y, gain(mix([band(pins, 2300, 1.6), 0, 1], [band(pins, 4700, 1.4), 0, 0.9], [band(noise(sec, r), 5200, 1), 0, 0.25]).map((v, i) => v * dots[Math.min(dots.length - 1, i)]), (s) => Math.min(1, s / 0.004) * Math.min(1, (sec - s) / 0.006)), t, 1);
    t += sec + 0.012;
    put(y, mix([wood(r, 620, { t60: 0.03 }), 0, 0.8], [gain(band(noise(0.04, r), 1700, 1), fall(0.02)), 0, 0.8]), t, 0.7);
    t += 0.045;
  }
  // Torn off with feeling.
  const rip = 0.2;
  put(y, gain(mix([band(noise(rip, r), 3300, 0.8), 0, 1], [band(clicks(rip, r, 2600, 0.2), 2200, 0.8), 0, 2]), line([0, 0.4], [rip * 0.8, 1], [rip, 0])), t + 0.09, 0.9);
  return y;
}

const ratchet = (r, n, from, to) => {
  const parts = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    parts.push([metal(r, 0.1, [[1180 * r.about(0.04), 1, 0.03], [2350, 0.7, 0.025], [540, 0.7, 0.03]], { touch: 0.0002, bright: 0.5, t60: 0.03 }), t, 0.7 + (0.3 * i) / n]);
    t += from * (to / from) ** (i / Math.max(1, n - 1));
  }
  return mix(...parts);
};

const clang = (r, g = 1) => fat(mix([metal(r, 1, [[286, 0.8, 0.4], [431, 1, 0.6], [718, 0.9, 0.55], [1190, 0.7, 0.45], [1960, 0.5, 0.3], [3110, 0.3, 0.16]], { touch: 0.0005, bright: 0.4, t60: 0.16 }), 0, g], [thump(120, 52, 0.18), 0, 0.9 * g]), 1.6);

/** A cow, which is a very large kazoo with opinions. */
export function moo(r, sec = 1.35, f = 128) {
  const pitch = glide([0, f * 0.86], [0.16, f * 1.16], [sec * 0.62, f * 1.22], [sec, f * 0.72]);
  const x = tone(sec, (t) => pitch(t) * (1 + 0.012 * Math.sin(TAU * 5 * t)), 0.2);
  const rough = gain(x, (t) => 1 - 0.28 * (0.5 + 0.5 * Math.sin(TAU * pitch(t) * 0.5 * t)));
  // M, oo, and a jaw that drops towards the end.
  const jaw = line([0, 0], [0.14, 0.05], [0.4, 0.75], [sec * 0.75, 1], [sec, 0.35]);
  const y = mix(
    [low(rough, 300), 0, 0.6],
    [filter(rough, 'band', (t) => 260 + 270 * jaw(t), 4), 0, 1.3],
    [filter(rough, 'band', (t) => 640 + 420 * jaw(t), 5), 0, 0.9],
    [gain(band(rough, 2300, 3), jaw), 0, 0.45],
    [gain(band(noise(sec, r), 1500, 0.7), (t) => 0.05 * jaw(t)), 0, 1],
  );
  return level(gain(y, (t) => Math.min(1, t / 0.07) * Math.min(1, (sec - t) / 0.22) * (0.6 + 0.4 * jaw(t))));
}

export const story = {
  armPop: {
    n: 1,
    make: (r) =>
      mix(
        [fat(mix([cork(r, 300, { up: 2.5, t60: 0.1 }), 0, 1], [thump(210, 72, 0.17), 0, 0.9], [smack(r, { cup: 480, flat: 1500, length: 0.03, edge: 0.4 }), 0, 0.5]), 1.6), 0, 1],
        [squeak(r, 0.3, glide([0, 330], [0.22, 1080], [0.3, 1380]), { grain: 0.35 }), 0.035, 0.42],
        [wobble(r, 148, 1.15), 0.27, 0.62],
        [mix([smack(r, { cup: 700, flat: 1500, length: 0.025, edge: 0.4 }), 0, 1], [squeak(r, 0.07, glide([0, 900], [0.07, 1400]), { grain: 0.2 }), 0.015, 0.6]), 0.345, 0.42],
        [squeak(r, 0.11, glide([0, 760], [0.05, 980], [0.11, 700]), { grain: 0.3 }), 0.92, 0.12],
      ),
  },
  recordScratch: { n: 1, make: scratch },
  paperShuffle: {
    n: 2,
    make: (r) => mix([paper(r, 0.26, { rate: 900, shape: (t) => Math.sin((Math.PI * t) / 0.26) }), 0, 0.8], [paper(r, 0.2, { rate: 700, f: 2600, shape: (t) => Math.sin((Math.PI * t) / 0.2) }), 0.24, 1], [paper(r, 0.24, { rate: 800, shape: (t) => Math.sin((Math.PI * t) / 0.24) }), 0.45, 0.7], [wood(r, 210, { t60: 0.05 }), 0.74, 0.55], [wood(r, 225, { t60: 0.05 }), 0.88, 0.4]),
  },
  lightsOn: {
    n: 1,
    make: (r) => {
      const relay = fat(mix([metal(r, 0.4, [[118, 1, 0.16], [204, 0.9, 0.14], [391, 0.7, 0.11], [905, 0.4, 0.06]], { touch: 0.001, bright: 0.45, t60: 0.05 }), 0, 1], [thump(110, 52, 0.16), 0, 1]), 1.8);
      const hum = gain(harmonicHum(1.6), line([0, 0], [0.12, 1], [0.5, 0.5], [1.6, 0]));
      return space(mix([relay, 0, 0.7], [relay, 0.075, 1], [hum, 0.08, 0.16], [glass(r, 0.5, 5, { f: 5200, ring: 0.2 }), 0.15, 0.05]), { seconds: 1.3, delay: 0.025, dark: 3200, wet: 0.45, seed: 17 });
    },
  },
  curtainFall: {
    n: 1,
    make: (r) => {
      const rope = gain(band(tone(0.55, glide([0, 210], [0.55, 760]), 0.1), 2600, 0.9), (t) => Math.min(1, t / 0.05) * (0.4 + t));
      const cloth = whoosh(r, 0.75, glide([0, 480], [0.75, 190]), { q: 0.6, top: 0.8, sharp: 1.2, breath: 0.3 });
      const land = mix([thump(84, 40, 0.34, { soft: 0.012 }), 0, 1], [gain(low(noise(0.5, r), 420), fall(0.3, 0.01)), 0, 2.6], [tumble(r, () => modes(0.1, [[1700 * r.about(0.1), 1, 0.05], [2900, 0.6, 0.04]], { r }), { n: 9, first: 0.05, keep: 0.95, loss: 0.86 }), 0.02, 0.22]);
      return mix([rope, 0, 0.22], [cloth, 0.05, 0.6], [land, 0.68, 1]);
    },
  },
  questionAppear: { n: 1, make: (r) => mix([gain(tone(0.42, (t) => glide([0, 294], [0.12, 330], [0.3, 740], [0.42, 784])(t) * (1 + 0.035 * Math.sin(TAU * 13 * t)), 'tri'), line([0, 0], [0.012, 1], [0.3, 0.8], [0.42, 0])), 0, 1], [cork(r, 620, { t60: 0.04 }), 0.33, 0.6]) },
  questionFall: {
    n: 1,
    make: (r) => {
      // A slide whistle, all the way down.
      const path = glide([0, 1180], [0.1, 1480], [1.15, 262]);
      const x = tone(1.2, (t) => path(t) * (1 + 0.013 * Math.sin(TAU * 7.5 * t)));
      const y = mix([x, 0, 1], [gain(tone(1.2, (t) => path(t) * 2), 0.12), 0, 1], [filter(noise(1.2, r), 'band', (t) => path(t) * 1.01, 9), 0, 0.5]);
      return gain(y, line([0, 0], [0.03, 1], [1.1, 0.7], [1.2, 0]));
    },
  },
  questionBounce: {
    n: 3,
    make: (r, v) => {
      const f = [262, 294, 220][v];
      return mix([gain(tone(0.3, (t) => f * (1 + 1.1 * Math.exp(-t * 34)) * (1 + 0.09 * Math.exp(-t * 8) * Math.sin(TAU * 17 * t)), 'tri'), fall(0.24, 0.002)), 0, 1], [boing(r, f * 0.5, { sec: 0.42, wag: 19 }), 0, 0.45], [thump(160, 90, 0.05), 0, 0.5]);
    },
  },
  moonStir: {
    n: 1,
    make: (r) => {
      const sec = 3.4;
      const s = line([0, 0], [0.9, 1, 1.4], [2.1, 0.75], [3.4, 0, 1.2]);
      return mix(
        [gain(tone(sec, glide([0, 46], [1.4, 58], [3.4, 41])), s), 0, 0.45],
        [groan(r, sec, glide([0, 73], [1.5, 98], [3.4, 65]), s), 0, 1],
        [grind(r, sec, (t) => s(t) * (0.5 + 0.5 * Math.sin(TAU * 1.1 * t) ** 2), 290), 0, 0.9],
        [glasses(r, [74, 81], sec, line([0, 0], [1.6, 1], [3.4, 0])), 0, 0.16],
      );
    },
  },
  moonBlink: {
    n: 2,
    make: (r) => {
      const lid = (sec, a, b) => whoosh(r, sec, glide([0, a], [sec, b]), { q: 0.8, top: 0.55, sharp: 1.5, breath: 0.2 });
      const wet = gain(tone(0.09, glide([0, 190], [0.09, 480])), (t) => Math.sin((Math.PI * t) / 0.09) ** 2);
      return mix([lid(0.24, 260, 120), 0, 0.8], [thump(74, 41, 0.3, { soft: 0.01 }), 0.17, 0.9], [wet, 0.22, 0.3], [lid(0.3, 110, 330), 0.42, 0.7], [glasses(r, [86, 93], 1.6, line([0, 0], [0.02, 1], [1.6, 0, 0.6])), 0.6, 0.2], [chimeTone(r, hz(86), 1.4, { soft: true }), 0.6, 0.22]);
    },
  },
  moonWake: {
    n: 1,
    keep: true,
    make: (r) => {
      const sec = 5.4;
      const rise = line([0, 0], [3.1, 1, 1.8], [4, 0.7], [5.4, 0, 1.2]);
      return hall(
        mix(
          [gain(tone(sec, glide([0, 36.7], [3, 73.4], [5.4, 73.4])), rise), 0, 0.4],
          [groan(r, sec, glide([0, 55], [3, 110], [5.4, 98]), rise), 0, 0.6],
          [grind(r, sec, (t) => rise(t) * (t < 3.2 ? 1 : 0.4), 260), 0, 0.7],
          [strings(r, hz(50), sec, { attack: 2.6, release: 2 }), 0, 0.34],
          [strings(r, hz(57), sec, { attack: 2.8, release: 2 }), 0, 0.34],
          [strings(r, hz(66), sec, { attack: 3, release: 2 }), 0, 0.3],
          [glasses(r, [74, 78, 81, 88], 3.6, line([0, 0], [1.6, 1], [3.6, 0])), 1.8, 0.3],
          [chimeTone(r, hz(86), 2.2, { soft: true }), 3.05, 0.3],
          [chimeTone(r, hz(93), 2, { soft: true }), 3.12, 0.2],
        ),
        { seconds: 2.4, delay: 0.03, dark: 3600, wet: 0.45, seed: 101 },
      ).map((x) => cut(x, 0, 6.2));
    },
  },
  hug: {
    n: 1,
    make: (r) => mix([squeak(r, 0.42, glide([0, 360], [0.25, 560], [0.42, 510]), { grain: 0.45, shape: (t) => Math.sin((Math.PI * t) / 0.42) ** 0.7 }), 0, 0.42], [gain(low(noise(0.55, r), 650), (t) => Math.sin((Math.PI * Math.min(1, t / 0.55)) ) ** 1.4), 0, 1.8], [thump(78, 48, 0.12, { soft: 0.01 }), 0.5, 0.8], [thump(70, 44, 0.14, { soft: 0.01 }), 0.68, 0.6], [thump(78, 48, 0.12, { soft: 0.01 }), 1.24, 0.6], [thump(70, 44, 0.14, { soft: 0.01 }), 1.42, 0.45], [chimeTone(r, hz(78), 1.2, { soft: true }), 0.5, 0.2], [chimeTone(r, hz(81), 1.2, { soft: true }), 0.68, 0.2], [squeak(r, 0.14, glide([0, 620], [0.14, 820]), { grain: 0.3 }), 0.92, 0.14]),
  },
  floatUp: {
    n: 1,
    make: (r) => {
      const run = [62, 66, 69, 74, 78, 81, 86, 90, 93, 98].map((m, i) => [harp(r, hz(m), { sec: 1.2, t60: 1.4 }), 0.05 + 0.075 * i ** 0.93, 0.28 + 0.02 * i]);
      return space(mix([gain(tone(1.3, glide([0, 98], [1.3, 440])), line([0, 0], [0.4, 1], [1.3, 0])), 0, 0.35], [reverse(cymbal(r, 1.2, { t60: 1.1 })), 0, 0.14], ...run, [glasses(r, [81, 86, 90], 2, line([0, 0], [0.7, 1], [2, 0])), 0.5, 0.25]), { seconds: 1.6, delay: 0.02, dark: 6500, bottom: 300, wet: 0.3, seed: 23 });
    },
  },

  phoneRing: { n: 1, make: (r) => mix([phoneBell(r, 0.85), 0, 1], [gain(band(noise(0.85, r), 2600, 0.8), (t) => 0.06 * (0.5 + 0.5 * Math.sin(TAU * 46 * t))), 0, 1]) },
  phonePickUp: { n: 1, make: (r) => mix([wood(r, 520, { t60: 0.04 }), 0, 0.8], [wood(r, 760, { t60: 0.03 }), 0.07, 0.6], [modes(0.4, [[1046, 1, 0.26], [1318, 0.7, 0.24]], { touch: 0.0004, r }), 0.004, 0.16], [gain(band(noise(0.3, r), 1800, 0.6), line([0, 0], [0.01, 1], [0.3, 0])), 0.13, 0.2], [cork(r, 1100, { t60: 0.01 }), 0.13, 0.4]) },
  phoneHangUp: { n: 1, make: (r) => mix([fat(mix([wood(r, 360, { t60: 0.06 }), 0, 1], [thump(150, 90, 0.05), 0, 0.6])), 0, 0.9], [wood(r, 610, { t60: 0.04 }), 0.05, 0.4], [modes(0.6, [[1046, 1, 0.42], [1318, 0.8, 0.4], [2520, 0.4, 0.2]], { touch: 0.0002, r }), 0.003, 0.3]) },
  camera: {
    n: 2,
    make: (r) => {
      const blade = (f) => mix([metal(r, 0.08, [[f, 1, 0.025], [f * 1.8, 0.7, 0.02], [f * 0.4, 0.8, 0.03]], { touch: 0.0002, bright: 0.7, t60: 0.02 }), 0, 1], [thump(180, 110, 0.03), 0, 0.5]);
      return mix([blade(1500), 0, 0.9], [blade(1900), 0.058, 1], [gain(band(noise(0.05, r), 3400, 0.8), fall(0.03)), 0.02, 0.4], [gain(tone(0.7, glide([0, 1900], [0.7, 8600])), (t) => 0.05 * Math.min(1, t / 0.05) * (1 - t / 0.7)), 0.12, 1]);
    },
  },
  ticketPrint: { n: 1, make: printer },
  clampFly: { n: 2, make: (r) => mix([gain(whoosh(r, 0.75, glide([0, 700], [0.35, 1250], [0.75, 460]), { q: 1, top: 0.5, sharp: 1.2 }), (t) => 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(TAU * (12 + 6 * t) * t)) ** 1.5), 0, 1], [gain(modes(0.75, [[655, 1, 0.9, 13], [1093, 0.8, 0.8, 13], [1781, 0.5, 0.6, 13]], { r }), (t) => Math.sin((Math.PI * t) / 0.75)), 0, 0.3]) },
  clampLock: { n: 1, make: (r) => space(mix([ratchet(r, 6, 0.075, 0.035), 0, 0.6], [clang(r), 0.33, 1], [metal(r, 0.2, [[905, 1, 0.08], [1640, 0.7, 0.06]], { bright: 0.4 }), 0.46, 0.35]), { seconds: 0.7, delay: 0.02, dark: 4200, wet: 0.2, seed: 41 }) },
  clampBreak: {
    n: 1,
    make: (r) => mix([squeak(r, 0.34, glide([0, 170], [0.34, 340]), { grain: 1 }), 0, 0.35], [fat(mix([clang(r), 0, 1], [splinter(r, 0.1, { f: 3000, n: 6 }), 0, 0.6]), 1.8), 0.33, 1], [boing(r, 138, { sec: 0.9, wag: 17 }), 0.36, 0.5], [tumble(r, () => metal(r, 0.3, [[r.range(700, 1300), 1, 0.14], [r.range(1700, 2600), 0.8, 0.1], [r.range(3200, 4700), 0.5, 0.07]], { touch: 0.0002, bright: 0.4 }), { n: 9, first: 0.17, keep: 0.82, loss: 0.84 }), 0.5, 0.45]),
  },

  moo: { n: 2, make: (r, v) => moo(r, v ? 1.05 : 1.4, v ? 146 : 124) },
  purr: {
    n: 1,
    make: (r) => {
      const breath = (sec, rate, f) => gain(resonate(clicks(sec, r, 0).map((_, i) => (Math.floor((i * rate) / RATE) !== Math.floor(((i - 1) * rate) / RATE) ? r.range(0.7, 1.1) : 0) + (r.next() * 2 - 1) * 0.006), [[f, 1, 0.03], [f * 2.2, 0.8, 0.022], [f * 4.1, 0.45, 0.014], [f * 7.5, 0.25, 0.008]]), (t) => Math.sin((Math.PI * t) / sec) ** 0.6);
      return mix([level(breath(0.85, 25, 165)), 0, 1], [level(breath(0.75, 27, 205)), 0.86, 0.8], [level(breath(0.85, 25, 165)), 1.63, 0.85]);
    },
  },
  splatBig: { n: 2, make: (r) => mix([splat(r, { sec: 0.7, f: 260, wet: 2 }), 0, 1], [thump(120, 46, 0.16), 0, 0.8], [splat(r, { sec: 0.3, f: 520 }), 0.31, 0.25]) },
  boingBig: { n: 2, make: (r, v) => mix([boing(r, v ? 98 : 110, { sec: 1.25, wag: v ? 11 : 13 }), 0, 1], [thump(150, 80, 0.08), 0, 0.4]) },
  bellDing: { n: 1, keep: true, make: (r) => mix([modes(1.9, [[2349, 1, 1.5, 3.3], [2349 * 2.76, 0.4, 0.6], [2349 * 5.1, 0.15, 0.2], [1175, 0.12, 0.5]], { touch: 0.00012, r }), 0, 1], [wood(r, 900, { t60: 0.02 }), 0, 0.25]) },
  dingDong: { n: 1, keep: true, make: (r) => mix([chimeTone(r, hz(78), 1.3, { hard: 0.0008, soft: true }), 0, 1], [chimeTone(r, hz(74), 1.6, { hard: 0.0008, soft: true }), 0.5, 1], [wood(r, 300, { t60: 0.03 }), 0, 0.2], [wood(r, 260, { t60: 0.03 }), 0.5, 0.2]) },
  timerTick: { n: 2, make: (r, v) => mix([wood(r, v ? 1180 : 1480, { t60: 0.045, hard: 0.0002 }), 0, 1], [metal(r, 0.05, [[3100, 1, 0.02]], { bright: 0.4, t60: 0.015 }), 0, 0.2]) },
  timerWarn: { n: 1, keep: true, make: (r) => mix([wood(r, 1760, { t60: 0.05, hard: 0.0002 }), 0, 0.9], [wood(r, 880, { t60: 0.07 }), 0, 0.8], [chimeTone(r, hz(81), 0.16), 0, 0.5]) },
  countBeep: { n: 1, keep: true, make: (r) => mix([gain(tone(0.2, hz(74), 'square'), fall(0.24, 0.002)), 0, 0.25], [chimeTone(r, hz(74), 0.3), 0, 0.8], [smack(r), 0, 0.5]) },
  goBeep: { n: 1, keep: true, make: (r) => mix([chord([74, 78, 81, 86], (f) => brass(r, f, 0.55, { n: 2, attack: 0.012 })), 0, 0.8], [smack(r, { cup: 640, flat: 1800, length: 0.06 }), 0, 0.8], [whoosh(r, 0.5, glide([0, 500], [0.5, 3200]), { top: 0.3 }), 0, 0.4], [chimeTone(r, hz(98), 0.6), 0, 0.2]) },
  equip: { n: 2, keep: true, make: (r) => mix([ratchet(r, 7, 0.028, 0.022), 0, 0.5], [fat(mix([wood(r, 230, { t60: 0.06 }), 0, 1], [metal(r, 0.3, [[612, 1, 0.12], [1490, 0.6, 0.09]], { bright: 0.35 }), 0, 0.7], [thump(130, 70, 0.09), 0, 0.8])), 0.19, 0.9], [chimeTone(r, hz(90), 0.5), 0.23, 0.22], [chimeTone(r, hz(93), 0.6), 0.3, 0.22]) },
  stampDown: { n: 2, make: (r) => mix([wood(r, 190, { t60: 0.04 }), 0, 0.3], [fat(mix([thump(135, 62, 0.13), 0, 1], [wood(r, 118, { t60: 0.1, hard: 0.0012 }), 0, 0.9], [gain(low(noise(0.08, r), 1200), fall(0.05, 0.001)), 0, 0.9], [smack(r, { cup: 480, flat: 1100, length: 0.03 }), 0, 0.4]), 1.8), 0.075, 1], [squeak(r, 0.05, glide([0, 520], [0.05, 700]), { grain: 0.4 }), 0.2, 0.1]) },
  /** A film clapperboard: the only hand clap made of wood. */
  clapper: { n: 1, make: (r) => space(mix([fat(mix([wood(r, 470, { t60: 0.07, hard: 0.0002, n: 6 }), 0, 1], [smack(r, { cup: 1100, flat: 2400, length: 0.03 }), 0, 0.7]), 1.6), 0, 1], [wood(r, 300, { t60: 0.03 }), 0.09, 0.12]), { seconds: 0.5, delay: 0.012, dark: 5200, wet: 0.2, seed: 53 }) },
  objective: { n: 1, keep: true, make: (r) => mix([gain(band(noise(0.09, r), 3200, 1), (t) => Math.sin((Math.PI * t) / 0.09)), 0, 0.18], [modes(0.4, [[hz(81), 1, 0.25], [hz(81) * 3.93, 0.4, 0.08]], { touch: 0.0003, r }), 0.09, 0.8], [modes(0.5, [[hz(86), 1, 0.3], [hz(86) * 3.93, 0.4, 0.08]], { touch: 0.0003, r }), 0.19, 1]) },
};

function harmonicHum(sec) {
  return mix([tone(sec, 100, 0.2), 0, 0.4], [tone(sec, 100), 0, 0.8], [tone(sec, 200), 0, 0.5], [tone(sec, 300), 0, 0.3]);
}

/** Wide ones. */
export const big = {
  setCrash: { n: 1, floor: -58, make: crash },
  titleOne: { n: 1, keep: true, make: (r) => slam(r, false) },
  titleTwo: { n: 1, keep: true, make: (r) => slam(r, true) },
  titleOut: {
    n: 1,
    keep: true,
    make: (r) => {
      const suck = reverse(cut(cymbal(r, 0.6, { t60: 0.5 }), 0, 0.42));
      const go = whoosh(r, 0.75, glide([0, 420], [0.34, 2400], [0.75, 900]), { q: 0.9, top: 0.5, sharp: 1.6 });
      return stage([suck, -0.4, 0, 0.35], [go, -0.7, 0.03, 0.8], [go, 0.8, 0.14, 0.9], [squeak(r, 0.2, glide([0, 480], [0.2, 1500]), { grain: 0.2 }), 0.2, 0.12, 0.2], [thump(140, 60, 0.14), 0, 0.3, 0.4]);
    },
  },
  giantFive: { n: 1, make: giantFive },
  giantWave: { n: 1, floor: -58, make: giantWave },
  success: {
    n: 1,
    keep: true,
    make: (r) => {
      const ta = (notes, sec, w, g, o) => [chord(notes, (f) => brass(r, f, sec, { n: 3, ...o })), w, g];
      const dry = mix(ta([62, 66, 69, 74], 0.11, 0, 0.8), ta([62, 67, 71, 74], 0.11, 0.136, 0.8), ta([64, 69, 73, 76], 0.11, 0.272, 0.8), ta([62, 66, 69, 74, 78], 0.95, 0.409, 1, { drop: 0 }), [taiko(r, 98), 0, 0.4], [taiko(r, 98), 0.409, 0.6], [cymbal(r, 1.3, { t60: 1.2 }), 0.409, 0.25], [smack(r), 0.409, 0.5], [smack(r), 0.682, 0.4], [smack(r), 0.818, 0.55], ...[86, 90, 93, 98].map((m, i) => [glock(r, hz(m), { t60: 0.9 }), 0.409 + i * 0.045, 0.16]));
      return hall(squash(dry, { over: -12, ratio: 2.5 }), { seconds: 1.2, delay: 0.015, dark: 6000, bottom: 200, wet: 0.3, seed: 121 }).map((x) => cut(x, 0, 2.1));
    },
  },
  fail: {
    n: 1,
    keep: true,
    make: (r) => {
      // Four notes that everybody knows how to feel about.
      const wah = (m, sec, slide = 0) => trombone(r, (t) => hz(m) * 2 ** ((-0.5 * Math.exp(-t * 30) + (slide ? -slide * Math.max(0, t / sec - 0.35) + 0.18 * Math.sin(TAU * 5.4 * t) : 0)) / 12), sec, line([0, 0.05], [0.09, 0.95], [sec * 0.7, 0.6], [sec, 0.05]));
      return hall(mix([wah(57, 0.25), 0, 0.9], [wah(56, 0.25), 0.272, 0.9], [wah(55, 0.25), 0.545, 0.9], [wah(54, 1.05, 1.6), 0.818, 1], [thump(100, 50, 0.2), 0.818, 0.5]), { seconds: 0.9, delay: 0.015, dark: 3600, wet: 0.24, seed: 131 }).map((x) => cut(x, 0, 2.2));
    },
  },
  unlocked: {
    n: 1,
    keep: true,
    make: (r) => {
      const run = [62, 66, 69, 73, 74, 78, 81, 85, 86, 90, 93].map((m, i) => [harp(r, hz(m), { sec: 1.3 }), 0.036 * i, 0.34 + 0.02 * i]);
      return hall(mix(...run, [chord([62, 69, 74, 78, 85], (f) => strings(r, f, 1.3, { attack: 0.06, release: 0.7 })), 0.4, 0.5], [chord([86, 90, 93, 97], (f) => glock(r, f), 0.03), 0.42, 0.45], [cymbal(r, 1.4, { swell: 0.4, t60: 1 }), 0, 0.12], [smack(r), 0.41, 0.35]), { seconds: 1.6, delay: 0.02, dark: 7000, bottom: 220, wet: 0.4, seed: 141 }).map((x) => cut(x, 0, 2.3));
    },
  },
};

/** Fame going up a level, three sizes: a flourish, a fanfare, a stadium. */
function fame(r, size) {
  const beat = 60 / 110;
  const parts = [];
  const hit = (t, notes, sec, g = 1, o = {}) => parts.push([chord(notes, (f) => brass(r, f, sec, { n: size > 1 ? 4 : 3, bright: 1.1, ...o })), t, g]);
  const drum = (t, g = 1) => parts.push([taiko(r, 73), t, 0.8 * g], [smack(r, { cup: 620 }), t, 0.55 * g]);
  hit(0, [57, 62, 66, 69], 0.16);
  drum(0);
  hit(beat * 0.75, [59, 62, 67, 71], 0.16);
  if (size === 0) {
    hit(beat * 1.5, [62, 66, 69, 74, 78], 0.8, 1.1);
    drum(beat * 1.5, 1.2);
  } else {
    hit(beat * 1.5, [61, 64, 69, 73], 0.16);
    drum(beat * 1.5);
    hit(beat * 2, [62, 66, 69, 74], 0.14, 0.9);
    hit(beat * 2.5, [64, 67, 71, 76], 0.14, 0.95);
    hit(beat * 3, [66, 69, 74, 78], size > 1 ? 1.7 : 1.1, 1.15, { swell: 0.35 });
    drum(beat * 3, 1.3);
    if (size > 1) for (let i = 0; i < 4; i++) drum(beat * (4 + i * 0.5), 0.5 + 0.1 * i);
  }
  const top = beat * (size ? 3 : 1.5);
  parts.push([cymbal(r, 1.8, { t60: 1.5 }), top, 0.28], ...[86, 90, 93, 98].map((m, i) => [glock(r, hz(m)), top + i * 0.05, 0.17]));
  return hall(squash(mix(...parts), { over: -11, ratio: 2.5 }), { seconds: 1.5, delay: 0.018, dark: 6000, bottom: 180, wet: 0.32, seed: 151 + size }).map((x) => cut(x, 0, [2, 3.2, 4.2][size]));
}
big.fameOne = { n: 1, keep: true, make: (r) => fame(r, 0) };
big.fameTwo = { n: 1, keep: true, make: (r) => fame(r, 1) };
big.fameThree = { n: 1, keep: true, make: (r) => fame(r, 2) };
