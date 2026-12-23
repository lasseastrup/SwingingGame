/**
 * Two or three people on a pavement. A whole street (`crowd.mjs`) cheers when there is something to
 * cheer about; most of the time it is only whoever happened to be standing there. The same recordings,
 * one time each, a little out of step, and dry: the game puts them where they stand.
 */
import { cut, ends, high, level, line, low, mix, speed } from '../synth.mjs';
import { CHORUS } from '../takes.mjs';
import { applause, onset } from './crowd.mjs';

/** Everybody gets a turn before anybody gets two: take `v` is said by these. */
function whoFor(v, n, step = 5) {
  // Every fifth of sixteen comes round to everyone, and high and low voices alternate.
  return Array.from({ length: n }, (_, i) => CHORUS[((v * n + i) * step) % CHORUS.length]);
}

/** One word of somebody's recording, with the breath before it and what is left of it after. */
async function word(kit, part, who, w, { before = 0.05, after = 0.14, most = Infinity } = {}) {
  const x = await kit.take(`${part}.${who}`);
  const words = await kit.words(`${part}.${who}`);
  const [a, b] = words[Math.min(w, words.length - 1)];
  const from = Math.max(0, a - before);
  return onset(cut(x, from, Math.min(b + after, from + most)), 0.05);
}

/** Somebody who is standing there: at arm's length from the next one, and not all at the same time. */
const stand = (r, x, i, late) => [high(low(speed(level(ends(x, 0.004, 0.09)), 1 + (r.next() * 2 - 1) * 0.07), r.range(6500, 11000)), 150), i ? r.range(0.25, 1) * late : 0, r.range(0.7, 1)];

export const pavement = {
  woo: {
    n: 4,
    make: async (r, v, kit) => {
      const people = [];
      // One says yeah and the others go up.
      for (const [i, who] of whoFor(v, 3).entries()) people.push(stand(r, await word(kit, 'cheer', who, i === v % 3 ? 0 : 1, { most: 1.05 }), i, 0.22));
      return ends(cut(mix(...people), 0, 1.35), 0.002, 0.25);
    },
  },
  ooh: {
    n: 3,
    make: async (r, v, kit) => {
      const people = [];
      for (const [i, who] of whoFor(v, 2, 7).entries()) people.push(stand(r, await word(kit, 'gasp', who, 0, { most: 0.75 }), i, 0.14));
      return ends(cut(mix(...people), 0, 0.9), 0.002, 0.2);
    },
  },
  haha: {
    n: 3,
    make: async (r, v, kit) => {
      const people = [];
      for (const [i, who] of whoFor(v, 2, 3).entries()) {
        // Not the breath they take for it.
        const x = onset(cut(onset(await kit.take(`laugh.${who}`)), 0.25, 1.6), 0.3);
        people.push(stand(r, cut(x, 0, 1.15), i, 0.3));
      }
      return ends(cut(mix(...people), 0, 1.4), 0.002, 0.4);
    },
  },
  oww: {
    n: 2,
    make: async (r, v, kit) => {
      const people = [];
      for (const [i, who] of whoFor(v, 3, 7).entries()) people.push(stand(r, await word(kit, 'aww', who, 0, { most: 1.05 }), i, 0.2));
      return ends(cut(mix(...people), 0, 1.25), 0.002, 0.3);
    },
  },
  patter: {
    n: 2,
    make: (r, v) => {
      const s = applause(r, 1.7, 5 + v, line([0, 0.6], [0.25, 1], [1, 0.8], [1.7, 0.05]));
      return ends(mix([s[0], 0, 0.7], [s[1], 0, 0.7]), 0.002, 0.3);
    },
  },
};
