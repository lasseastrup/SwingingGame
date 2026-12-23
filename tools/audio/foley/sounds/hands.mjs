/**
 * Hands: the high five above all, slaps, tricks, what is picked up, thrown and caught, the chain and
 * the money it makes.
 */
import { RATE, band, cut, ends, fall, gain, glide, high, hz, level, line, low, mix, modes, noise, quiet, space, tone } from '../synth.mjs';
import { HUBCAP, boing, chimeTone, coin, coins, cork, fat, metal, paper, sheet, smack, spinDown, splat, squeak, thump, whoosh, wood } from '../parts.mjs';

/** 0 a brush of fingertips, 1 a good one, 2 the one you will tell people about. */
function five(r, tier) {
  const skin = smack(r, { cup: [980, 730, 640][tier], flat: [2500, 1950, 1750][tier], length: [0.03, 0.052, 0.06][tier], fingers: 0.5, edge: 0.9 });
  const second = smack(r, { cup: 1150, flat: 2700, length: 0.03, edge: 0.6 });
  const meat = thump([190, 230, 260][tier], [120, 98, 88][tier], [0.05, 0.12, 0.17][tier], { drop: 0.035 });
  const glove = gain(tone(0.09, glide([0, 610], [0.03, 330], [0.09, 250]), 'tri'), fall(0.06, 0.003));
  let x = mix([skin, 0, 1], [second, r.range(0.0008, 0.0025), 0.5], [meat, 0.0006, [0.25, 0.75, 1][tier]], [glove, 0.004, 0.16]);
  x = fat(x, [1.2, 1.9, 2.3][tier]);
  // The street answers at once, and says it was a good one.
  const echo = (d, g) => [low(x, 3600), d, g];
  x = mix([x, 0, 1], echo(0.017, 0.16), echo(0.029, 0.12), echo(0.047, 0.07));
  if (tier === 0) return ends(cut(space(x, { seconds: 0.25, delay: 0.004, dark: 6000, wet: 0.1, seed: 11 }), 0, 0.3), 0, 0.1);
  const plate = space(high(x, 380), { seconds: tier === 2 ? 1.05 : 0.5, delay: 0.009, dark: 9000, bottom: 400, wet: tier === 2 ? 0.34 : 0.24, seed: 5 + tier });
  const sum = mix([x, 0, 0.55], [plate, 0, 0.5], tier === 2 && [thump(104, 52, 0.3, { drop: 0.06 }), 0.001, 0.26]);
  return ends(cut(sum, 0, tier === 2 ? 0.95 : 0.52), 0, tier === 2 ? 0.45 : 0.2);
}

/** The ring that stays in the air after a five: glass, wood and a breath of whistle, in tune. */
function ring(r, midi) {
  const f = hz(midi);
  const t60 = 1.25 * (600 / f) ** 0.35;
  const glassy = chimeTone(r, f, t60);
  const bar = modes(0.5, [[f, 1, 0.34], [f * 3.93, 0.5, 0.12], [f * 9.2, 0.2, 0.04]], { touch: 0.0002, r });
  const air = gain(tone(t60, (t) => f * 2 * (1 + 0.0022 * Math.sin(2 * Math.PI * 5.5 * t))), (t) => Math.min(1, t / 0.05) * 10 ** ((-3 * t) / (t60 * 0.8)));
  return ends(mix([glassy, 0, 1], [bar, 0, 0.7], [air, 0, 0.13]), 0, 0.12);
}

function whirr(r) {
  // Two arms going round: two passes of air a turn, and the faint note of a bull-roarer.
  const sec = 0.36;
  const pass = (o, g) => [whoosh(r, 0.2, glide([0, 620], [0.09, 1500], [0.2, 520]), { q: 1.4, top: 0.42, sharp: 1.6 }), o, g];
  const roar = gain(tone(sec, glide([0, 210], [0.14, 330], [0.36, 240]), 'tri'), (t) => Math.sin(Math.PI * Math.min(1, t / sec)) ** 1.5 * (0.55 + 0.45 * Math.cos(2 * Math.PI * 11 * t)));
  return mix(pass(0, 1), pass(0.155, 0.8), [roar, 0, 0.22]);
}

/** Suspension: two short complaints. */
const springs = (r, g = 1) => mix([squeak(r, 0.07, glide([0, 900], [0.07, 640]), { grain: 0.6 }), 0, 0.5 * g], [squeak(r, 0.09, glide([0, 560], [0.09, 760]), { grain: 0.6 }), 0.1, 0.35 * g]);

const till = (r, big) => {
  // Ka: a lever and a drawer. Ching: two bells that are nearly a fifth.
  const lever = mix([wood(r, 240, { t60: 0.05 }), 0, 0.8], [gain(band(noise(0.06, r), 1800, 1), fall(0.03)), 0, 0.7], [modes(0.08, [[1240, 0.7, 0.05], [2310, 0.5, 0.04]], { r }), 0.012, 0.5]);
  const bell = (f, t60) => modes(t60, [[f, 1, t60, 3.1], [f * 1.504, 0.55, t60 * 0.8, 4.3], [f * 2.41, 0.4, t60 * 0.5], [f * 3.2, 0.25, t60 * 0.3]], { touch: 0.00008, r });
  const drawer = gain(band(noise(0.2, r), 900, 0.8), (t) => Math.sin(Math.PI * Math.min(1, t / 0.2)) ** 2);
  const stop = mix([wood(r, 170, { t60: 0.08 }), 0, 1], [coins(r, 7, 0.09, { f: 4200 }), 0, 0.5]);
  return mix([lever, 0, 0.75], [bell(hz(98), 1.1), 0.085, 0.7], [bell(hz(105), 0.8), 0.088, 0.4], [drawer, 0.1, 0.2], [stop, 0.27, 0.55], big && [coins(r, 34, 1.15), 0.32, 0.7]);
};

/** Air leaving a balloon that somebody let go of. */
const deflate = (r) => {
  const sec = 0.85;
  const path = glide([0, 980], [0.12, 1250], [0.5, 640], [0.85, 210]);
  const flutter = (t) => 0.6 + 0.4 * Math.sin(2 * Math.PI * (34 - 14 * t) * t);
  const raspberry = gain(tone(sec, (t) => path(t) * (1 + 0.03 * Math.sin(2 * Math.PI * 27 * t)), 0.3), (t) => flutter(t) * Math.min(1, t / 0.015) * (1 - t / sec) ** 0.7);
  return mix([band(raspberry, 1600, 0.8), 0, 1.2], [low(raspberry, 1200), 0, 0.4], [gain(high(noise(sec, r), 2500), (t) => 0.2 * (1 - t / sec)), 0, 1]);
};

export const hands = {
  fiveSoft: { n: 3, make: (r) => five(r, 0) },
  five: { n: 4, make: (r) => five(r, 1) },
  fivePerfect: { n: 3, make: (r) => five(r, 2) },
  // The ring at D5, A5 and D6: played at the speed that makes the note.
  fiveRing: { n: 3, keep: true, make: (r, v) => ring(r, [74, 81, 86][v]) },

  slapAir: { n: 3, make: (r) => whoosh(r, 0.17, glide([0, 520], [0.07, 2100], [0.17, 700]), { q: 1.3, top: 0.4 }) },
  slapPerson: {
    n: 3,
    make: (r) => fat(mix([smack(r, { cup: 1050, flat: 2200, length: 0.032 }), 0, 0.8], [thump(170, 105, 0.07), 0, 0.5], [gain(low(noise(0.09, r), 700), fall(0.05, 0.002)), 0, 0.8]), 1.3),
  },
  slapWall: {
    n: 2,
    make: (r) => fat(mix([smack(r, { cup: 860, flat: 1700, length: 0.026, air: 0.2 }), 0, 1], [thump(140, 88, 0.06), 0, 0.7], [band(noise(0.12, r).map((v, i) => (r.next() < 0.004 * (1 - i / 5760) ? v : 0)), 3800, 0.8), 0.012, 1.2]), 1.4),
  },
  slapSign: {
    n: 2,
    make: (r) => {
      // Sheet steel on a pole: it says "dwongongong".
      const plate = metal(r, 1.5, [[96, 0.7, 0.5], ...sheet(r, 178, 17, 1.05, { spread: 1.215, wobble: 7 })], { touch: 0.0007, bend: 0.035, bright: 0.35, t60: 0.28 });
      const wag = gain(plate, (t) => 1 - 0.55 * Math.exp(-t * 1.5) * (0.5 + 0.5 * Math.cos(2 * Math.PI * (8.5 - 2 * t) * t)));
      return ends(mix([smack(r, { cup: 900, flat: 2400 }), 0, 0.7], [level(wag), 0.0005, 1]), 0, 0.5);
    },
  },
  slapCar: {
    n: 3,
    make: (r) => {
      const panel = metal(r, 0.5, [[88, 0.9, 0.2], [139, 1, 0.24], [211, 0.85, 0.2], [327, 0.6, 0.15], [498, 0.5, 0.12], [844, 0.3, 0.08], [1370, 0.2, 0.06]].map(([f, a, t]) => [f * r.about(0.06), a, t]), { touch: 0.0011, bend: 0.05, bright: 0.2 });
      return fat(mix([smack(r, { cup: 700, flat: 1800, length: 0.04 }), 0, 0.75], [level(panel), 0, 1]), 1.5);
    },
  },
  slapClamp: {
    n: 2,
    make: (r) => mix([smack(r), 0, 0.6], [metal(r, 0.7, [[312, 0.6, 0.2], [655, 0.9, 0.42], [1090, 1, 0.5], [1785, 0.7, 0.4], [2740, 0.6, 0.3], [4020, 0.35, 0.2]].map(([f, a, t]) => [f * r.about(0.03), a, t]), { touch: 0.0003, bright: 0.4 }), 0, 0.8]),
  },
  slapProp: { n: 3, make: (r) => fat(mix([smack(r, { cup: 880, flat: 2100, length: 0.035 }), 0, 1], [thump(180, 110, 0.05), 0, 0.4]), 1.4) },

  trickStart: { n: 2, make: (r) => mix([whoosh(r, 0.34, glide([0, 330], [0.2, 1500], [0.34, 2600]), { q: 1.2, top: 0.6 }), 0, 1], [squeak(r, 0.14, glide([0, 420], [0.14, 880]), { grain: 0.2 }), 0.02, 0.18]) },
  trickTurn: { n: 3, make: whirr },
  trickEnd: {
    n: 2,
    make: (r) =>
      mix([fat(mix([thump(128, 50, 0.24), 0, 1], [gain(low(noise(0.1, r), 900), fall(0.06, 0.001)), 0, 0.7]), 1.4), 0, 0.85], [springs(r), 0.05, 0.35], [chimeTone(r, hz(93), 0.22), 0.06, 0.3], [chimeTone(r, hz(98), 0.7), 0.125, 0.5], [coin(r, 4700, 0.2), 0.125, 0.12]),
  },
  trickBail: {
    n: 2,
    make: (r, v) =>
      mix(
        [fat(mix([thump(150, 56, 0.2), 0, 1], [smack(r, { cup: 520, flat: 1200 }), 0, 0.5]), 1.6), 0, 0.8],
        [boing(r, v ? 104 : 124, { sec: 1 }), 0.03, 0.8],
        [modes(0.4, HUBCAP.map(([f, a, t]) => [f, a, t * 0.7]), { touch: 0.0003, r }), 0.16, 0.35],
        [spinDown(r, HUBCAP, { sec: v ? 1.9 : 2.3, from: v ? 5 : 4 }), 0.5, 0.62],
      ),
  },

  pickup: { n: 3, make: (r) => mix([cork(r, 330 * r.about(0.1), { t60: 0.045 }), 0, 0.8], [squeak(r, 0.09, glide([0, 480], [0.09, 940]), { grain: 0.3 }), 0.01, 0.4], [gain(low(noise(0.07, r), 900), fall(0.05, 0.002)), 0, 0.5]) },
  throwIt: {
    n: 2,
    make: (r) => mix([whoosh(r, 0.32, glide([0, 420], [0.12, 1250], [0.32, 480]), { q: 1.1, top: 0.35 }), 0, 1], [gain(tone(0.22, (t) => 150 * (1 + 0.35 * Math.sin(2 * Math.PI * 21 * t) * Math.exp(-t * 9)), 'tri'), fall(0.16, 0.004)), 0.01, 0.5]),
  },
  caught: { n: 2, keep: true, make: (r) => mix([fat(mix([smack(r, { cup: 620, flat: 1400, length: 0.04 }), 0, 0.8], [thump(160, 90, 0.09), 0, 0.8]), 1.3), 0, 0.8], [chimeTone(r, hz(81), 0.35), 0.03, 0.28], [chimeTone(r, hz(86), 0.7), 0.1, 0.4]) },
  dropped: { n: 2, make: (r) => mix([splat(r, { sec: 0.36, f: 360 }), 0, 0.9], [thump(120, 70, 0.1), 0, 0.6], [gain(tone(0.42, glide([0, 330], [0.42, 175]), 'tri'), (t) => 0.5 * Math.min(1, t / 0.02) * (1 - t / 0.42)), 0.12, 0.35]) },

  // One link more: a wooden bar at D5, played higher as the chain grows.
  // On the same three notes as the ring.
  chainLink: { n: 3, keep: true, make: (r, v) => mix([modes(0.45, [[1, 1, 0.3], [3.93, 0.55, 0.11], [9.4, 0.25, 0.04]].map(([k, a, t]) => [hz([74, 81, 86][v]) * k, a, t * (1 - 0.15 * v)]), { touch: 0.0002, r }), 0, 1], [gain(high(noise(0.012, r), 4000), fall(0.006)), 0, 0.25]) },
  bank: { n: 2, keep: true, make: (r) => till(r, false) },
  bankBig: { n: 1, keep: true, make: (r) => till(r, true) },
  chainLost: { n: 2, make: deflate },

  gloveGet: { n: 2, keep: true, make: (r) => mix([squeak(r, 0.13, glide([0, 520], [0.13, 1350]), { grain: 0.25 }), 0, 0.5], [cork(r, 520, { t60: 0.06 }), 0.12, 0.9], [chimeTone(r, hz(86), 0.8), 0.13, 0.4], [chimeTone(r, hz(90), 0.8), 0.2, 0.36], [chimeTone(r, hz(93), 1), 0.27, 0.4]) },
  boltGet: {
    n: 2,
    keep: true,
    make: (r) => {
      // A golden bolt: it rings like money but heavier, and it was not going to stay up there.
      const bolt = (g) => modes(0.7, [[1480, 0.8, 0.5, 6], [2349, 1, 0.65, 4], [3520, 0.7, 0.5], [5230, 0.45, 0.3], [7400, 0.3, 0.18]].map(([f, a, t, w]) => [f * r.about(0.004), a * g, t, w]), { touch: 0.0001, r });
      return mix([bolt(1), 0, 0.8], [bolt(1), 0.11, 0.4], [bolt(1), 0.185, 0.25], ...[86, 90, 93, 98].map((m, i) => [chimeTone(r, hz(m), 0.9, { soft: true }), 0.08 + i * 0.07, 0.3]), [gain(high(noise(0.9, r), 6500), (t) => 0.1 * Math.sin((Math.PI * t) / 0.9) ** 2), 0, 0.5]);
    },
  },
  billboardGet: {
    n: 2,
    keep: true,
    make: (r) => {
      // A palm the size of a door on a board the size of a house, and the poster comes with it.
      const board = modes(0.9, [[61, 1, 0.35], [97, 0.9, 0.3], [148, 0.8, 0.24], [233, 0.6, 0.18], [371, 0.4, 0.12], [610, 0.3, 0.08]], { touch: 0.0016, r });
      return mix([fat(mix([smack(r, { cup: 560, flat: 1500, length: 0.07 }), 0, 1], [level(board), 0, 1.1]), 1.8), 0, 1], [paper(r, 0.7, { flaps: 9 }), 0.08, 0.28]);
    },
  },

  stickerPeel: {
    n: 2,
    make: (r) => {
      // Glue lets go in steps, quicker and quicker; then a thumb.
      const sec = 0.3;
      const x = quiet(sec);
      let t = 0.004;
      while (t < sec) {
        const w = Math.round(0.0006 * RATE);
        const o = Math.round(t * RATE);
        for (let i = 0; i < w && o + i < x.length; i++) x[o + i] += (r.next() * 2 - 1) * (0.5 + 0.5 * r.next());
        t += (1 / glide([0, 95], [sec, 330])(t)) * r.range(0.7, 1.3);
      }
      const peel = gain(mix([band(x, 2100, 1.1), 0, 1], [band(x, 4300, 1), 0, 1.1]), line([0, 0.3], [0.22, 1], [0.3, 0.3]));
      const press = fat(mix([thump(150, 78, 0.1), 0, 1], [gain(low(noise(0.08, r), 1300), fall(0.05, 0.001)), 0, 0.8], [smack(r, { cup: 700, flat: 1500, length: 0.025 }), 0, 0.4]), 1.5);
      return mix([level(peel), 0, 0.55], [press, 0.37, 1]);
    },
  },
};
