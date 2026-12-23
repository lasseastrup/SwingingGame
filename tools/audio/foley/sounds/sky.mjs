/** The sky, when there is something to celebrate. */
import { band, clicks, eq, fall, filter, gain, level, limit, line, low, mix, noise, space } from '../synth.mjs';
import { fat, thump } from '../parts.mjs';

/**
 * A shell opening a street or two away: it arrives in the chest first, and then the sky is fried.
 * One goes off again a hundred times, very small; one is gold rain, and hisses all the way down; one
 * is over at once, for those who had hoped for a bang.
 */
function shell(r, v) {
  const deep = [128, 104, 150][v];
  const thud = mix(
    [thump(deep, deep * 0.3, 0.6, { drop: 0.09, soft: 0.002 }), 0, 1],
    [gain(low(noise(0.9, r), 820), fall(0.4, 0.002)), 0, 2.4],
    [gain(band(noise(0.25, r), 1900, 0.5), fall(0.075, 0.0005)), 0, 1.6],
  );
  const sec = [1.35, 1.6, 0.8][v];
  const fry =
    v === 1
      ? gain(filter(noise(sec, r), 'band', (t) => 6200 - 1900 * t, 0.8), line([0, 0], [0.1, 0], [0.3, 1], [0.7, 0.55], [sec, 0]))
      : gain(eq(clicks(sec, r, v ? 60 : 170, 0.25), ['band', v ? 2400 : 3600, 0.7]), line([0, 0], [0.1, 0], [0.2, 1], [0.7 * sec, 0.45], [sec, 0]));
  const near = mix([fat(thud, 1.9), 0, 1], [level(fry), 0, [0.5, 0.17, 0.3][v]]);
  return limit(level(space(near, { seconds: 1.7, delay: 0.05, dark: 2400, bottom: 70, wet: 0.5, seed: 151 + v }), 1.15), 0.95, 0.7);
}

export const sky = { firework: { n: 3, floor: -46, make: shell } };
