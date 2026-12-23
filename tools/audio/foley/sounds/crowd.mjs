/**
 * The street's voice: sixteen people recorded one at a time, each heard three or four times over at
 * other speeds and from other places, so that they become a crowd. And the chant of the song.
 */
import { RATE, band, cut, ends, fall, gain, glide, hall, high, hz, level, line, low, make, mix, noise, peak, pitchOf, put, quiet, secondsOf, sing, speed, squash, stage, stretch, tone } from '../synth.mjs';
import { readFileSync } from 'node:fs';
import { smack } from '../parts.mjs';
import { CHORUS } from '../takes.mjs';

const LINES = JSON.parse(readFileSync(new URL('../../../../src/audio/voiceManifest.json', import.meta.url), 'utf8')).lines;

/** From the first sound of a recording on. */
export function onset(x, floor = 0.06) {
  const top = peak(x);
  let i = 0;
  while (i < x.length && Math.abs(x[i]) < top * floor) i++;
  return x.slice(Math.max(0, i - Math.round(0.006 * RATE)));
}

/** Everybody at once. `copies` of each, up to `late` seconds behind, `spread` in speed. */
async function gather(r, kit, part, { copies = 3, late = 0.25, spread = 0.1, sec = 3, trim = null } = {}) {
  const seats = [];
  for (const who of CHORUS) {
    let x = level(onset(await kit.take(`${part}.${who}`)));
    if (trim) x = trim(x);
    for (let c = 0; c < copies; c++) {
      const far = c ? r.range(0.35, 1) : r.range(0, 0.3);
      const y = low(speed(x, 1 + (r.next() * 2 - 1) * spread), 9500 * (1 - 0.68 * far));
      seats.push([y, r.range(-1, 1), r.next() ** 1.4 * late, (1 - 0.6 * far) * r.range(0.6, 1)]);
    }
  }
  return stage(...seats).map((x) => {
    const y = quiet(sec);
    put(y, x);
    return y;
  });
}

const street = (s, wet = 0.3, seed = 3) => {
  // Between house fronts.
  const m = mix([s[0], 0, 0.5], [s[1], 0, 0.5]);
  const h = hall(high(m, 220), { seconds: 1, delay: 0.022, dark: 4200, bottom: 240, wet, seed });
  return s.map((x, c) => mix([x, 0, 1], [mix([h[c], 0, 1], [high(m, 220), 0, -1]), 0, 1]));
};
const finish = (s, sec, out = 0.4) => s.map((x) => ends(squash(cut(x, 0, sec), { over: -16, ratio: 2.4, up: 2 }), 0.002, out));

/** Hands: `n` people clapping, each at a pace and with a pair of palms of their own. */
export function applause(r, sec, n, shape) {
  const seats = [];
  for (let i = 0; i < n; i++) {
    const own = [0, 1, 2].map(() => smack(r, { cup: r.range(620, 1300), flat: r.range(1500, 3100), length: r.range(0.02, 0.045), fingers: r.range(0.2, 0.5) }));
    const y = quiet(sec);
    const rate = r.range(3.4, 5.6);
    let t = r.next() * 0.5;
    while (t < sec - 0.1) {
      put(y, own[r.int(0, 2)], t, shape(t) * r.range(0.6, 1));
      t += (1 / rate) * r.range(0.9, 1.1);
    }
    seats.push([low(y, r.range(4200, 9500)), r.range(-1, 1), 0, r.range(0.4, 1)]);
  }
  return stage(...seats);
}

/** Two fingers in the mouth. */
const whistle = (r, path, sec) => gain(mix([tone(sec, path), 0, 1], [band(noise(sec, r), path(sec / 2), 6), 0, 0.3]), line([0, 0], [0.03, 1], [sec - 0.08, 0.9], [sec, 0]));

/**
 * CAR! WITH! ARMS! on the beat, in the key: everybody's three words cut apart, pulled towards the
 * notes of the hook (a crowd is only ever near a note, and sags; a choir does neither), and laid on
 * the grid.
 */
export async function chantWord(r, kit, w, { midi, copies = 2, near = 0.55, long = 1, sag = 1.4 } = {}) {
  const seats = [];
  for (const who of CHORUS) {
    const x = await kit.take(`chant.${who}`);
    const words = await kit.words(`chant.${who}`);
    if (words.length !== 3) continue;
    const [a, b] = words[w];
    const next = words[w + 1]?.[0] ?? secondsOf(x);
    let y = onset(level(cut(x, Math.max(0, a - 0.05), Math.min(next - 0.04, b + 0.16))), 0.1);
    const f0 = [...pitchOf(y)].filter((f) => f > 0).sort((p, q) => p - q);
    const own = f0[f0.length >> 1] || 220;
    // To the nearest octave of the note, most of the way.
    const want = hz(midi) * 2 ** Math.round(Math.log2(own / hz(midi)));
    const to = own * (want / own) ** near;
    y = ends(sing(y, (t) => to * 2 ** ((-sag * Math.max(0, t - 0.12)) / 12), long), 0.002, 0.06);
    for (let c = 0; c < copies; c++) seats.push([low(speed(y, 1 + (r.next() * 2 - 1) * 0.025 * c), c ? 5200 : 10000), r.range(-0.95, 0.95), Math.abs(r.next() - 0.5) * (c ? 0.05 : 0.024), c ? 0.55 : 1]);
  }
  return stage(...seats);
}

const BEAT = 60 / 110;

const MURMUR = 9;
/** What people say to each other when nobody is listening: the pavement's own lines, all at once. */
const TALK = (id) => /^bark\./.test(id);

/**
 * The street talking: thirty conversations at the end of the road, none of them to be understood.
 * One loop, end laid over beginning.
 */
export const outside = {
  murmur: {
    n: 1,
    loop: () => [0.2, 0.2 + MURMUR],
    make: async (r, v, kit) => {
      const n = Math.round(MURMUR * RATE);
      const y = new Float32Array(n);
      const lines = Object.keys(LINES).filter(TALK);
      for (let round = 0; round < 2; round++)
        for (const id of lines) {
          const far = r.range(0.25, 1);
          // Never quite their own voice: slower or quicker, dull with distance.
          const x = low(low(high(level(speed(kit.line(id), r.range(0.8, 1.12))), 170), 5200 * (1 - 0.72 * far), 0.6), 6500);
          const o = r.int(0, n - 1);
          const g = r.range(0.4, 1) * (1 - 0.6 * far);
          for (let i = 0; i < x.length; i++) y[(o + i) % n] += x[i] * g;
        }
      // Rung round the houses, and the ring too comes back to where it began.
      const twice = mix([y, 0, 1], [y, MURMUR, 1]);
      const wet = hall(twice, { seconds: 1.3, delay: 0.03, dark: 2600, bottom: 200, wet: 0.5, seed: 31 })[0];
      const lead = Math.round(0.2 * RATE);
      return level(wet.slice(n - lead, 2 * n + lead));
    },
  },
};

export const crowd = {
  cheer: {
    n: 2,
    make: async (r, v, kit) => {
      const sec = v ? 2.6 : 3.4;
      const s = await gather(r, kit, 'cheer', { sec, late: v ? 0.16 : 0.45 });
      const claps = applause(r, sec, 26, line([0, 0.15], [0.7, 1], [sec, 0.7]));
      const w = whistle(r, glide([0, 1750], [0.16, 2650], [0.3, 2350], [0.62, 2850]), 0.62);
      const all = stage([w, 0.6, v ? 0.5 : 0.9, 0.12]).map((x, c) => mix([s[c], 0, 0.5], [claps[c], 0, 0.4], [x, 0, 1]));
      return finish(street(all, 0.3), sec, 0.9);
    },
  },
  gasp: { n: 2, make: async (r, v, kit) => finish(street(await gather(r, kit, 'gasp', { sec: 1.5, late: 0.07, copies: 3, trim: (x) => cut(x, 0, 1.2) }), 0.25), 1.4, 0.4) },
  aww: { n: 2, make: async (r, v, kit) => finish(street(await gather(r, kit, 'aww', { sec: 2, late: 0.2, copies: 3, trim: (x) => stretch(x, 1.25) }), 0.28), 1.8, 0.5) },
  laugh: { n: 2, make: async (r, v, kit) => finish(street(await gather(r, kit, 'laugh', { sec: 2.6, late: 0.42 }), 0.22), 2.4, 0.8) },
  clap: { n: 1, make: (r) => finish(street(applause(r, 3.4, 44, line([0, 0.05], [0.35, 1], [2.2, 0.9], [3.4, 0.1])), 0.22), 3.4, 0.8) },
  shout: { n: 2, make: async (r, v, kit) => finish(street(await gather(r, kit, 'hey', { sec: 0.9, late: 0.03, copies: 3, spread: 0.06 }), 0.25), 0.85, 0.3) },
  chant: {
    n: 1,
    keep: true,
    make: async (r, v, kit) => {
      // Twice, with a stamp on every word and a clap where the fourth word would be.
      const words = [await chantWord(r, kit, 0, { midi: 62 }), await chantWord(r, kit, 1, { midi: 62 }), await chantWord(r, kit, 2, { midi: 57, long: 1.15 })];
      const sec = BEAT * 8 + 0.3;
      const out = [quiet(sec), quiet(sec)];
      const stamp = mix([gain(tone(0.25, glide([0, 120], [0.06, 62], [0.25, 55])), fall(0.2, 0.002)), 0, 1], [gain(low(noise(0.12, r), 700), fall(0.08, 0.001)), 0, 1.4]);
      const pat = mix(...Array.from({ length: 16 }, () => [smack(r, { cup: r.range(620, 1100), flat: r.range(1500, 2600) }), Math.abs(r.next() - 0.5) * 0.05, 0.3]));
      for (let k = 0; k < 8; k++) {
        const w = k % 4;
        for (const c of [0, 1]) {
          if (w < 3) put(out[c], words[w][c], k * BEAT, 0.5);
          put(out[c], w < 3 ? stamp : pat, k * BEAT, w < 3 ? 0.7 : 1.1);
        }
      }
      return finish(street(out, 0.3), sec, 0.25);
    },
  },
};
