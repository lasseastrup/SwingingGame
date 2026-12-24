/**
 * What stands about in the street, and what it says when a car with arms gets to it. One material each:
 * the ear should know a bin from a barrel with the eyes shut.
 */
import { band, clicks, fall, filter, gain, glide, level, line, low, make, mix, modes, noise, resonate, space, tone } from '../synth.mjs';
import { HUBCAP, boing, coins, fat, glass, metal, paper, sheet, smack, spinDown, splat, splinter, squeak, thump, tumble, whoosh, wood } from '../parts.mjs';

const vary = (r, list, by = 0.04) => list.map(([f, a, t, w]) => [f * r.about(by), a * r.range(0.8, 1), t * r.range(0.85, 1.1), w]);
const puff = (r, sec, f, t60, attack = 0.003) => gain(low(noise(sec, r), f), fall(t60, attack));
/** China: rings high and not for long. */
const china = (r, f = 1900, t60 = 0.07) => modes(t60 * 1.5, vary(r, [[f, 1, t60], [f * 1.71, 0.7, t60 * 0.7], [f * 2.63, 0.5, t60 * 0.5], [f * 3.9, 0.3, t60 * 0.3]]), { touch: 0.00012, r });

const BIN = [[165, 0.8, 0.22], [243, 1, 0.26], [368, 0.9, 0.24], [522, 0.75, 0.22], [713, 0.6, 0.2], [985, 0.5, 0.17], [1352, 0.42, 0.14], [1906, 0.33, 0.12], [2630, 0.25, 0.09]];
const LID = [[612, 0.7, 0.2], [934, 1, 0.24], [1510, 0.8, 0.2], [2280, 0.6, 0.15], [3390, 0.45, 0.1], [4870, 0.3, 0.07]];

function water(r, sec) {
  // Mains pressure, all of it, straight up; then the first of it coming down again.
  const surge = line([0, 0], [0.05, 1], [0.16, 0.72], [sec * 0.55, 0.62], [sec, 0, 1.4]);
  const breath = make(sec, () => 0);
  let w = 0;
  for (let i = 0; i < breath.length; i++) breath[i] = w += (r.next() * 2 - 1 - w) * 0.0012;
  const n = noise(sec, r);
  const jet = mix([band(n, 1900, 0.5), 0, 1], [band(n, 5200, 0.6), 0, 0.5], [low(noise(sec, r, 'brown'), 300), 0, 0.8]);
  const rain = filter(clicks(sec, r, (t) => 1500 * Math.min(1, Math.max(0, t - 0.35) * 2.4), 0.1), 'band', 2600, 0.9);
  return mix([gain(jet, (t) => surge(t) * (1 + 14 * breath[Math.min(breath.length - 1, Math.floor(t * 48000))])), 0, 1], [gain(rain, line([0, 1], [sec * 0.7, 1], [sec, 0])), 0, 1.6]);
}

export const things = {
  bin: {
    n: 3,
    make: (r) => {
      const can = metal(r, 0.45, vary(r, BIN), { bend: 0.02, bright: 0.4, t60: 0.13 });
      const lid = tumble(r, () => metal(r, 0.3, vary(r, LID, 0.05), { touch: 0.0002, bright: 0.45, t60: 0.1, from: 2400 }), { first: 0.13, keep: 0.72, n: 6, loss: 0.74 });
      return fat(mix([smack(r, { cup: 600, flat: 1500 }), 0, 0.35], [can, 0, 1], [lid, 0.09, 0.42], [modes(0.2, vary(r, [[1420, 1, 0.08], [2510, 0.7, 0.05]]), { r }), 0.21, 0.2]), 1.3);
    },
  },
  cone: {
    n: 2,
    make: (r) => {
      const tonk = (g) => modes(0.14, vary(r, [[282, 1, 0.075], [455, 0.6, 0.05], [742, 0.45, 0.04], [1230, 0.25, 0.025]], 0.05).map(([f, a, t]) => [f, a * g, t]), { touch: 0.0009, r });
      return mix([tonk(1), 0, 1], [puff(r, 0.06, 2600, 0.03, 0.0005), 0, 0.5], [tonk(1), 0.15, 0.42], [tonk(1), 0.25, 0.25], [tonk(1), 0.31, 0.14]);
    },
  },
  hydrant: {
    n: 1,
    make: (r) =>
      mix([fat(mix([metal(r, 0.6, vary(r, [[236, 1, 0.3], [410, 0.9, 0.36], [688, 0.8, 0.32], [1130, 0.6, 0.24], [1840, 0.45, 0.16], [2900, 0.3, 0.1]]), { touch: 0.0004, bright: 0.3 }), 0, 1], [thump(130, 62, 0.14), 0, 0.8]), 1.4), 0, 0.8], [level(water(r, 2.1)), 0.05, 0.62]),
  },
  mailbox: {
    n: 2,
    make: (r) => {
      const box = metal(r, 0.5, vary(r, [[109, 0.9, 0.24], [174, 1, 0.28], [262, 0.8, 0.25], [391, 0.6, 0.2], [566, 0.45, 0.16], [823, 0.35, 0.12], [1410, 0.2, 0.08]]), { touch: 0.0009, bend: 0.03, bright: 0.22 });
      const flap = () => metal(r, 0.15, vary(r, [[715, 1, 0.09], [1180, 0.7, 0.07], [2050, 0.4, 0.05]]), { touch: 0.0003, bright: 0.4, t60: 0.05 });
      return mix([fat(mix([box, 0, 1], [smack(r), 0, 0.25]), 1.3), 0, 0.9], [flap(), 0.12, 0.4], [flap(), 0.21, 0.24], [flap(), 0.275, 0.13], [paper(r, 0.5, { flaps: 13 }), 0.1, 0.16]);
    },
  },
  newsbox: {
    n: 2,
    make: (r) =>
      mix([fat(mix([metal(r, 0.25, vary(r, [[236, 1, 0.1], [392, 0.8, 0.09], [688, 0.6, 0.07], [1210, 0.45, 0.05], [2180, 0.3, 0.03]]), { touch: 0.0004, bright: 0.25, t60: 0.05 }), 0, 1], [thump(150, 90, 0.06), 0, 0.5]), 1.3), 0, 0.8], [paper(r, 0.95, { flaps: 12, rate: 700 }), 0.05, 0.5], [paper(r, 0.6, { flaps: 17, f: 2400 }), 0.22, 0.28]),
  },
  bench: {
    n: 2,
    make: (r) => mix([fat(mix([wood(r, 172, { t60: 0.12 }), 0, 1], [wood(r, 296, { t60: 0.09 }), 0.004, 0.8], [thump(120, 66, 0.09), 0, 0.7]), 1.4), 0, 0.9], [splinter(r, 0.22, { f: 1300, n: 9 }), 0.01, 0.35], [modes(0.4, vary(r, [[512, 0.7, 0.24], [1360, 0.5, 0.16]]), { r }), 0.01, 0.18], [wood(r, 240, { t60: 0.08 }), 0.17, 0.35]),
  },
  cafeChair: { n: 2, make: (r) => tumble(r, () => metal(r, 0.25, vary(r, [[643, 1, 0.13], [982, 0.8, 0.12], [1544, 0.7, 0.1], [2410, 0.5, 0.08], [3650, 0.3, 0.05]], 0.09), { touch: 0.00025, bright: 0.4, t60: 0.07, from: 2500 }), { first: 0.12, keep: 0.8, n: 5, loss: 0.72 }) },
  cafeTable: {
    n: 2,
    make: (r) => {
      const y = [[metal(r, 0.7, vary(r, [[118, 0.7, 0.16], [305, 1, 0.4], [507, 0.8, 0.42], [861, 0.6, 0.34], [1408, 0.4, 0.24]]), { bright: 0.3 }), 0, 0.8], [smack(r), 0, 0.3]];
      for (let i = 0; i < 9; i++) y.push([china(r, r.range(1500, 3200), r.range(0.05, 0.14)), 0.05 + 0.5 * r.next() ** 1.4, r.range(0.15, 0.45)]);
      y.push([modes(0.6, [[3310, 1, 0.35, 14], [5170, 0.5, 0.22]], { touch: 0.0001, r }), 0.33, 0.22]);
      return mix(...y);
    },
  },
  parasol: {
    n: 2,
    make: (r) => {
      const flap = (sec, f) => gain(mix([low(noise(sec, r), f), 0, 1], [band(noise(sec, r), f * 2.4, 0.8), 0, 0.35]), (t) => Math.sin(Math.PI * Math.min(1, t / sec) ** 0.6) ** 1.6);
      return mix([modes(0.12, vary(r, [[905, 1, 0.05], [1490, 0.6, 0.04]]), { r }), 0, 0.35], [level(flap(0.19, 420)), 0.005, 1], [thump(105, 60, 0.12, { soft: 0.008 }), 0.03, 0.6], [level(flap(0.14, 600)), 0.17, 0.5], [level(flap(0.12, 700)), 0.29, 0.28]);
    },
  },
  planter: {
    n: 2,
    make: (r) => {
      const y = [[fat(mix([modes(0.12, vary(r, [[436, 1, 0.06], [972, 0.8, 0.05], [1690, 0.6, 0.035]]), { touch: 0.0002, r }), 0, 1], [thump(145, 78, 0.08), 0, 0.8], [splinter(r, 0.12, { f: 2300, n: 7 }), 0, 0.6]), 1.5), 0, 0.9]];
      for (let i = 0; i < 9; i++) y.push([china(r, r.range(1100, 2600), 0.035), 0.05 + 0.4 * r.next() ** 1.5, r.range(0.12, 0.4)]);
      y.push([gain(band(clicks(0.55, r, 1400, 0.1), 900, 0.6), line([0, 0], [0.05, 1], [0.55, 0, 1.3])), 0.03, 1.8]);
      return mix(...y);
    },
  },
  melon: {
    n: 3,
    make: (r) => mix([modes(0.12, vary(r, [[186, 1, 0.06], [318, 0.6, 0.045], [540, 0.3, 0.03]]), { touch: 0.0012, r }), 0, 0.8], [splinter(r, 0.09, { f: 900, n: 5 }), 0.004, 0.35], [splat(r, { sec: 0.5, f: 330, wet: 1.3 }), 0.012, 0.95], [thump(110, 52, 0.1), 0, 0.6]),
  },
  crate: {
    n: 2,
    make: (r) => mix([fat(mix([wood(r, 142, { t60: 0.1, hard: 0.0008 }), 0, 1], [thump(128, 58, 0.11), 0, 0.8], [splinter(r, 0.4, { f: 1500, n: 30 }), 0, 0.85]), 1.5), 0, 0.95], [tumble(r, () => wood(r, r.range(330, 640), { t60: 0.06 }), { first: 0.14, keep: 0.85, n: 6, loss: 0.82 }), 0.13, 0.42]),
  },
  cardboardBox: {
    n: 2,
    make: (r) => mix([modes(0.14, vary(r, [[94, 1, 0.08], [146, 0.9, 0.075], [222, 0.6, 0.05], [391, 0.35, 0.03]]), { touch: 0.003, r }), 0, 1], [puff(r, 0.09, 1100, 0.04, 0.001), 0, 0.7], [paper(r, 0.3, { rate: 1100, f: 1700 }), 0.004, 0.4], [modes(0.1, vary(r, [[130, 1, 0.06], [212, 0.6, 0.04]]), { touch: 0.004, r }), 0.19, 0.4]),
  },
  barrier: {
    n: 2,
    make: (r) => mix([tumble(r, (i) => metal(r, 0.3, vary(r, [[212 + i * 9, 0.8, 0.12], [421, 1, 0.16], [693, 0.8, 0.14], [1184, 0.55, 0.1], [1960, 0.4, 0.07]], 0.05), { touch: 0.0004, bright: 0.38 }), { first: 0.16, keep: 0.74, n: 6, loss: 0.7 }), 0, 1], [resonate(gain(noise(0.4, r), (t) => 0.004 * Math.sin((Math.PI * t) / 0.4)), vary(r, [[693, 1, 0.1], [1184, 1, 0.08]])), 0.1, 0.5]),
  },
  sign: {
    n: 2,
    make: (r) => {
      const plate = metal(r, 1.1, sheet(r, 262, 13, 0.75, { spread: 1.24, wobble: 11 }), { bend: 0.03, bright: 0.35, t60: 0.2 });
      return mix([level(gain(plate, (t) => 1 - 0.5 * Math.exp(-t * 2) * (0.5 + 0.5 * Math.cos(2 * Math.PI * (11 - 3 * t) * t)))), 0, 1], [smack(r), 0, 0.35]);
    },
  },
  parkingMeter: {
    n: 2,
    make: (r) => mix([metal(r, 1, vary(r, [[147, 0.7, 0.4], [402, 1, 0.65], [791, 0.7, 0.45], [1314, 0.5, 0.32], [2140, 0.3, 0.18]]), { touch: 0.0004, bright: 0.25 }), 0, 0.85], [smack(r), 0, 0.3], [coins(r, 17, 0.75, { f: 4300 }), 0.09, 0.5]),
  },
  barrel: {
    n: 2,
    make: (r) => {
      const drum = metal(r, 0.9, vary(r, [[73, 1, 0.42], [119, 0.95, 0.45], [186, 0.8, 0.38], [289, 0.6, 0.3], [452, 0.42, 0.22], [704, 0.3, 0.16], [1190, 0.2, 0.1]]), { touch: 0.0012, bend: 0.03, bright: 0.16 });
      const roll = resonate(gain(noise(0.9, r, 'brown'), (t) => 0.02 * Math.sin((Math.PI * t) / 0.9) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4.5 * t) ** 2)), [[119, 1, 0.2], [186, 0.8, 0.15], [452, 0.5, 0.1]]);
      return mix([fat(mix([drum, 0, 1], [smack(r, { cup: 480, flat: 1200 }), 0, 0.3]), 1.3), 0, 1], [level(roll), 0.15, 0.3]);
    },
  },
  binBag: {
    n: 2,
    make: (r) => mix([puff(r, 0.16, 420, 0.1, 0.006), 0, 1.6], [thump(100, 58, 0.09, { soft: 0.005 }), 0, 0.7], [paper(r, 0.32, { rate: 1500, f: 4300 }), 0, 0.45], [modes(0.2, vary(r, [[1890, 1, 0.13], [3120, 0.6, 0.09], [4830, 0.4, 0.05]]), { touch: 0.0001, r }), 0.05, 0.22], [modes(0.2, vary(r, [[2240, 1, 0.1], [3560, 0.6, 0.07]]), { touch: 0.0001, r }), 0.11, 0.14]),
  },
  gnome: {
    n: 2,
    make: (r, v) => {
      const tink = (f) => modes(0.35, [[f, 1, 0.22, 7], [f * 1.69, 0.7, 0.14], [f * 2.61, 0.45, 0.09], [f * 4.02, 0.25, 0.05], [f * 0.31, 0.35, 0.05]], { touch: 0.0001, r });
      return mix([tink(v ? 1830 : 1690), 0, 1], [tink(1760), 0.14, 0.4], [tink(1810), 0.225, 0.22], [tink(1780), 0.275, 0.12]);
    },
  },
  flamingo: { n: 2, make: (r, v) => mix([modes(0.1, vary(r, [[615, 1, 0.045], [1090, 0.6, 0.03]]), { touch: 0.0005, r }), 0, 0.7], [boing(r, v ? 262 : 232, { sec: 0.6, wag: 21, depth: 0.13 }), 0.002, 0.7], [squeak(r, 0.08, glide([0, 1150], [0.08, 1720]), { grain: 0.2 }), 0.02, 0.2]) },
  lamp: {
    n: 2,
    make: (r) => {
      const post = metal(r, 1.5, vary(r, [[86, 0.6, 0.6], [213, 1, 1.05], [436, 0.8, 0.85], [748, 0.55, 0.6], [1192, 0.4, 0.38], [1970, 0.25, 0.2]]), { touch: 0.0006, bright: 0.22 });
      const mains = tone(0.5, 100, 0.12);
      const gate = make(0.5, () => 0);
      let on = 0;
      for (let i = 0; i < gate.length; i++) {
        if (i % 480 === 0) on = r.next() < 0.5 - i / gate.length / 2 ? 1 : 0;
        gate[i] = on;
      }
      const fizz = band(mains, 3600, 0.8).map((x, i) => x * gate[i]);
      return mix([post, 0, 1], [smack(r), 0, 0.3], [fizz, 0.08, 0.5], [glass(r, 0.12, 5, { f: 3800, ring: 0.1 }), 0.02, 0.15]);
    },
  },
  pizzaBox: { n: 2, make: (r) => mix([modes(0.08, vary(r, [[178, 1, 0.045], [292, 0.8, 0.04], [505, 0.4, 0.025]]), { touch: 0.0016, r }), 0, 0.9], [smack(r, { cup: 700, flat: 1300, length: 0.02, edge: 0.3 }), 0, 0.45], [whoosh(r, 0.2, glide([0, 900], [0.2, 420]), { top: 0.2 }), 0.01, 0.3]) },
  hat: { n: 2, make: (r) => mix([puff(r, 0.1, 620, 0.06, 0.004), 0, 1.5], [whoosh(r, 0.26, glide([0, 500], [0.26, 1500]), { top: 0.3 }), 0.02, 0.4]) },
  mattress: {
    n: 2,
    make: (r) => {
      const y = [[thump(118, 47, 0.26, { drop: 0.09, soft: 0.012 }), 0, 1], [puff(r, 0.34, 260, 0.22, 0.012), 0, 2], [puff(r, 0.2, 1300, 0.09, 0.02), 0, 0.35]];
      for (const [f, w, g] of [[171, 0.03, 0.17], [228, 0.05, 0.13], [289, 0.08, 0.1], [205, 0.24, 0.07]]) y.push([boing(r, f * r.about(0.05), { sec: 0.55, wag: 12, depth: 0.08, bright: 0.7 }), w, g]);
      return mix(...y);
    },
  },
  football: { n: 2, make: (r) => mix([modes(0.3, vary(r, [[208, 1, 0.12], [417, 0.45, 0.07], [946, 0.55, 0.15], [1890, 0.2, 0.08]], 0.03), { touch: 0.0014, bend: 0.12, r }), 0, 1], [smack(r, { cup: 620, flat: 1500, length: 0.02, edge: 0.4 }), 0, 0.5]) },
  duck: {
    n: 3,
    make: (r) => {
      const a = r.range(0.95, 1.08);
      const reed = (sec, path) => mix([squeak(r, sec, path, { grain: 0.15, bright: 1.2, shape: (t) => Math.min(1, t / 0.012) * Math.min(1, (sec - t) / 0.05) }), 0, 1], [gain(band(noise(sec, r), 2600, 0.8), (t) => 0.25 * Math.sin((Math.PI * t) / sec)), 0, 1]);
      return mix([puff(r, 0.05, 900, 0.03, 0.001), 0, 0.5], [reed(0.17, glide([0, 760 * a], [0.05, 1420 * a], [0.17, 880 * a])), 0.004, 1], [reed(0.12, glide([0, 1050 * a], [0.12, 1560 * a])), 0.2, 0.45]);
    },
  },
  drum: {
    n: 2,
    make: (r, v) => {
      const skin = (f, g, t) => modes(1.3, [[f, 1, 0.95 * t], [f * 1.59, 0.75, 0.6 * t], [f * 2.14, 0.6, 0.45 * t], [f * 2.3, 0.4, 0.4 * t], [f * 2.65, 0.3, 0.3 * t], [f * 3.5, 0.2, 0.2 * t]].map(([a, b, c]) => [a, b * g, c]), { touch: 0.0022, bend: 0.09, r });
      const beat = (f, g, t) => mix([skin(f, g, t), 0, 1], [gain(band(noise(0.05, r), 1700, 0.8), fall(0.025)), 0, 0.35 * g]);
      return v ? mix([beat(131, 0.8, 0.5), 0, 0.9], [beat(98, 1, 0.8), 0.13, 1]) : mix([beat(73.4, 1, 1), 0, 1], [thump(88, 41, 0.3), 0, 0.5]);
    },
  },
  letter: {
    n: 2,
    make: (r) => mix([fat(mix([metal(r, 1, vary(r, [[64, 1, 0.42], [101, 0.9, 0.4], [157, 0.8, 0.34], [246, 0.6, 0.28], [388, 0.45, 0.2]]), { touch: 0.0011, bend: 0.03, bright: 0.25, t60: 0.14 }), 0, 1], [modes(0.9, sheet(r, 330, 9, 0.5, { wobble: 9 }), { touch: 0.0006, r }), 0, 0.5], [smack(r), 0, 0.3]), 1.3), 0, 1], [glass(r, 0.5, 8, { f: 2900 }), 0.06, 0.2]),
  },
  clamp: {
    n: 2,
    make: (r) => {
      const clank = (g) => gain(metal(r, 0.6, vary(r, [[371, 0.7, 0.2], [655, 1, 0.34], [1093, 0.95, 0.4], [1781, 0.7, 0.32], [2738, 0.55, 0.22], [4030, 0.35, 0.14]]), { touch: 0.0003, bright: 0.45, t60: 0.12, from: 2600 }), g);
      return mix([fat(mix([clank(1), 0, 1], [thump(140, 70, 0.1), 0, 0.7]), 1.3), 0, 1], [clank(1), 0.13, 0.35], [clank(1), 0.22, 0.2]);
    },
  },
  glove: { n: 2, make: (r) => mix([smack(r, { cup: 540, flat: 1300, length: 0.04, edge: 0.35 }), 0, 0.8], [squeak(r, 0.13, glide([0, 700], [0.06, 1180], [0.13, 860]), { grain: 0.35 }), 0.02, 0.4], [thump(170, 90, 0.07), 0, 0.5]) },
  balloon: {
    n: 2,
    make: (r) => {
      const bang = gain(noise(0.09, r), fall(0.02));
      const snap = mix([band(bang, 850, 0.8), 0, 1.4], [band(bang, 2400, 0.8), 0, 1], [thump(260, 120, 0.03), 0, 0.9]);
      return mix([squeak(r, 0.06, glide([0, 760], [0.06, 1300]), { grain: 0.4 }), 0, 0.3], [space(level(snap), { seconds: 0.35, delay: 0.004, dark: 5200, wet: 0.35, seed: 3 }), 0.055, 1], [gain(band(clicks(0.16, r, 260, 0.3), 1500, 0.8), fall(0.12)), 0.08, 0.7]);
    },
  },
  teddy: { n: 2, make: (r) => mix([puff(r, 0.14, 480, 0.08, 0.008), 0, 1.5], [squeak(r, 0.09, glide([0, 1180], [0.045, 1620], [0.09, 1340]), { grain: 0.1, bright: 0.6 }), 0.03, 0.22]) },
};

// ----------------------------------------------------------------------------------- vehicles

const PANEL = [[88, 0.9, 0.2], [139, 1, 0.24], [211, 0.85, 0.2], [327, 0.6, 0.15], [498, 0.5, 0.12], [844, 0.3, 0.08], [1370, 0.2, 0.06]];
const suspension = (r, f = 1) => mix([squeak(r, 0.1, glide([0, 640 * f], [0.1, 430 * f]), { grain: 0.7 }), 0, 0.5], [squeak(r, 0.12, glide([0, 390 * f], [0.12, 590 * f]), { grain: 0.7 }), 0.15, 0.36], [squeak(r, 0.09, glide([0, 560 * f], [0.09, 460 * f]), { grain: 0.7 }), 0.31, 0.2]);

/** The note a horn's metal throat makes of a buzzing plate. `f` in tune: the game plays chords with it. */
export function reed(f, sec, { throat = [[820, 3, 1], [1850, 4, 0.9], [3050, 4, 0.55]], width = 0.17, attack = 0.012, release = 0.045, growl = 0 } = {}) {
  const x = tone(sec, (t) => f * (1 - 0.02 * Math.exp(-t * 55)) * (t > sec - release ? 1 - 0.03 * ((t - sec + release) / release) : 1), width);
  const y = mix([low(x, f * 2.2), 0, 0.35], ...throat.map(([h, q, g]) => [band(x, h, q), 0, g]));
  return level(gain(y, (t) => Math.min(1, t / attack) * Math.min(1, (sec - t) / release) * (growl ? 1 - growl * (0.5 + 0.5 * Math.sin(2 * Math.PI * 27 * t)) : 1)));
}

export const vehicles = {
  carBump: {
    n: 3,
    make: (r) => mix([fat(mix([thump(138, 54, 0.16), 0, 1], [metal(r, 0.4, vary(r, PANEL), { touch: 0.0012, bend: 0.05, bright: 0.28 }), 0, 0.9], [splinter(r, 0.16, { f: 2100, n: 9 }), 0.002, 0.45], [smack(r, { cup: 520, flat: 1300 }), 0, 0.35]), 1.7), 0, 1], [suspension(r), 0.07, 0.3], [modes(0.3, vary(r, [[1260, 1, 0.12], [2480, 0.6, 0.08]]), { r }), 0.1, 0.12]),
  },
  bigBump: {
    n: 2,
    make: (r) => mix([fat(mix([thump(104, 41, 0.26), 0, 1], [metal(r, 0.7, vary(r, [[51, 1, 0.3], [82, 1, 0.34], [129, 0.9, 0.3], [206, 0.7, 0.24], [331, 0.5, 0.18], [560, 0.35, 0.12], [1010, 0.2, 0.08]]), { touch: 0.0018, bend: 0.04, bright: 0.24, from: 1200 }), 0, 1], [splinter(r, 0.2, { f: 1500, n: 9 }), 0.002, 0.4]), 1.7), 0, 1], [suspension(r, 0.7), 0.1, 0.32]),
  },
  smallBump: { n: 2, make: (r) => mix([fat(mix([thump(180, 92, 0.08), 0, 0.9], [metal(r, 0.3, vary(r, [[331, 1, 0.12], [562, 0.8, 0.12], [1010, 0.6, 0.09], [1880, 0.4, 0.06]]), { touch: 0.0004, bright: 0.35 }), 0, 1]), 1.4), 0, 1], [modes(0.6, [[2637, 1, 0.45, 9], [5400, 0.4, 0.25]], { touch: 0.0001, r }), 0.05, 0.25], [tumble(r, () => modes(0.12, vary(r, [[1200, 1, 0.05], [2300, 0.6, 0.04]]), { r }), { n: 4, first: 0.08 }), 0.07, 0.2]) },
  softBump: {
    n: 2,
    make: (r) => mix([gain(tone(0.55, (t) => 96 * (1 + 0.5 * Math.exp(-t * 16)) * (1 + 0.07 * Math.exp(-t * 4) * Math.sin(2 * Math.PI * 9 * t)), 'tri'), fall(0.42, 0.006)), 0, 1], [puff(r, 0.16, 520, 0.1, 0.004), 0, 0.9], [squeak(r, 0.26, glide([0, 420], [0.13, 640], [0.26, 390]), { grain: 0.55 }), 0.03, 0.34]),
  },
  // Driven right through: it all gives at once, and what comes off takes its time about it, another thing in every take.
  carCrash: {
    n: 4,
    make: (r, v) => {
      const front = mix([thump(132, 45, 0.24), 0, 1.1], [metal(r, 0.5, vary(r, PANEL, 0.08), { touch: 0.0014, bend: 0.1, bright: 0.36, t60: 0.14 }), 0, 1], [metal(r, 0.35, vary(r, PANEL.map(([f, a, t]) => [f * 1.37, a, t * 0.8]), 0.08), { touch: 0.001, bend: 0.14, bright: 0.3 }), 0.05, 0.6], [splinter(r, 0.3, { f: 1700, n: 24 }), 0.002, 0.6], [smack(r, { cup: 470, flat: 1150 }), 0, 0.4]);
      const off = [
        () => [spinDown(r, vary(r, HUBCAP), { sec: 0.95, from: 8, to: 46 }), 0.17, 0.2],
        () => [boing(r, 138 * r.about(0.06), { sec: 0.62, wag: 13, depth: 0.2 }), 0.11, 0.34],
        () => [glass(r, 0.55, 30, { f: 2900 }), 0.06, 0.34],
        () => [tumble(r, () => modes(0.16, vary(r, HUBCAP), { r }), { n: 5, first: 0.16 }), 0.15, 0.24],
      ][v % 4]();
      return mix([fat(front, 1.9), 0, 1], [glass(r, 0.3, 14), 0.02, 0.22], [suspension(r, 1.1), 0.12, 0.22], off);
    },
  },
  bigCrash: {
    n: 3,
    make: (r, v) => {
      const side = [[47, 1, 0.34], [76, 1, 0.38], [121, 0.95, 0.34], [193, 0.8, 0.28], [309, 0.6, 0.22], [525, 0.45, 0.15], [940, 0.28, 0.1], [1620, 0.18, 0.08]];
      const front = mix([thump(98, 36, 0.36), 0, 1.1], [metal(r, 0.8, vary(r, side, 0.06), { touch: 0.002, bend: 0.07, bright: 0.3, t60: 0.17, from: 1300 }), 0, 1], [metal(r, 0.6, vary(r, side.map(([f, a, t]) => [f * 1.6, a, t * 0.7]), 0.08), { touch: 0.0015, bend: 0.12, bright: 0.28 }), 0.07, 0.6], [splinter(r, 0.42, { f: 1300, n: 26 }), 0.002, 0.5]);
      const off = [
        () => [tumble(r, () => modes(0.24, vary(r, HUBCAP.map(([f, a, t]) => [f * 0.62, a, t])), { r }), { n: 5, first: 0.2 }), 0.2, 0.26],
        () => [spinDown(r, vary(r, HUBCAP.map(([f, a, t]) => [f * 0.7, a, t])), { sec: 1.2, from: 6, to: 40 }), 0.2, 0.2],
        () => [boing(r, 92 * r.about(0.06), { sec: 0.8, wag: 11, depth: 0.22 }), 0.14, 0.36],
      ][v % 3]();
      return mix([fat(front, 1.9), 0, 1], [glass(r, 0.5, 26, { f: 3000 }), 0.03, 0.26], [suspension(r, 0.7), 0.16, 0.26], off);
    },
  },
  carLand: {
    n: 2,
    make: (r) => mix([fat(mix([thump(120, 47, 0.22), 0, 1], [metal(r, 0.5, vary(r, [[57, 1, 0.2], [91, 1, 0.24], [149, 0.85, 0.2], [238, 0.6, 0.15], [402, 0.4, 0.1], [690, 0.25, 0.07]]), { touch: 0.002, bend: 0.07, bright: 0.2, from: 1200 }), 0, 1]), 1.6), 0, 1], [suspension(r, 0.9), 0.05, 0.5]),
  },
  carGrab: { n: 2, make: (r) => mix([modes(0.16, vary(r, [[186, 1, 0.08], [322, 0.8, 0.07], [705, 0.5, 0.045], [1290, 0.3, 0.03]]), { touch: 0.0008, r }), 0, 1], [smack(r, { cup: 580, flat: 1300, length: 0.025, edge: 0.4 }), 0, 0.5], [squeak(r, 0.11, glide([0, 540], [0.11, 780]), { grain: 0.4 }), 0.015, 0.35]) },

  // Horns that get slapped: single notes, so that the game can stack the chord the music is on.
  hornCar: { n: 1, keep: true, make: () => reed(440, 0.42) },
  hornTiny: { n: 1, keep: true, make: () => reed(587.33, 0.26, { throat: [[1250, 3, 1], [2700, 4, 0.8], [4200, 3, 0.35]], width: 0.12 }) },
  hornBig: { n: 1, keep: true, make: () => reed(146.83, 0.75, { throat: [[420, 2, 1], [1050, 3, 0.9], [2100, 3, 0.55]], width: 0.24, attack: 0.03, release: 0.09 }) },
  hornBoat: { n: 1, keep: true, make: () => reed(73.42, 1.25, { throat: [[190, 1.6, 1], [520, 2.4, 0.8], [1150, 3, 0.35]], width: 0.3, attack: 0.09, release: 0.25, growl: 0.12 }) },
};
