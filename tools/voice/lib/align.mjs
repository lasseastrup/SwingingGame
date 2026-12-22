/**
 * Reading the service's alignment: when each word of a take is said, and whatever is in the take that
 * no word accounts for. The model sometimes sighs, hums or adds a word; those show up as sound before
 * the first word, after the last one, or as a word that takes far longer than its letters.
 */
import { levels, syllables } from './measure.mjs';

/**
 * The words with their times: [{ word, start, end, stop }]. `stop`: whether something between this
 * word and the next asks for a pause. Directions in brackets are skipped.
 */
export function words(alignment) {
  const out = [];
  let depth = 0;
  let word = null;
  for (const [c, start, end] of alignment) {
    if (c === '[') depth++;
    if (depth === 0 && /[\p{L}\p{N}’'-]/u.test(c)) {
      if (!word) word = { word: '', start, end, stop: false };
      word.word += c;
      word.end = end;
    } else if (word) {
      out.push(word);
      word = null;
    }
    if (out.length && /[[….,!?:“”]/.test(c)) out.at(-1).stop = true;
    if (c === ']') depth--;
  }
  if (word) out.push(word);
  return out;
}

/**
 * The service is vague about words next to a pause: it hands them some of the silence. `list` is
 * [{ word, start, end, stop }] on the clock of `x` (samples at `rate`); returns their starts, those
 * after a silence moved to where the sound really begins again. Now and then it loses a short line
 * altogether: the voice has long begun when its first word does, and some words take no time. Then the
 * words are dealt out over the sound by their syllables.
 */
export function snap(list, x, rate) {
  const lv = levels(x, rate);
  let loud = -120;
  for (const v of lv) loud = Math.max(loud, v);
  const starts = list.map((w) => w.start);
  const gaps = [];
  let quiet = 0;
  let first = -1;
  let last = 0;
  for (let i = 0; i < lv.length; i++) {
    if (lv[i] < loud - 30) {
      quiet++;
      continue;
    }
    last = i / 100;
    if (first < 0) first = i / 100;
    else if (quiet >= 12) gaps.push([(i - quiet) / 100, i / 100]);
    quiet = 0;
  }
  if (!starts.length) return starts;
  first = Math.max(0, first);
  const weights = list.map((w) => Math.max(1, syllables(w.word)));
  const total = weights.reduce((a, b) => a + b, 0);
  const lost = list.filter((w) => w.end - w.start < 0.015).length;
  if (lost >= list.length / 4 && first < list[0].start - 0.3) {
    let done = 0;
    return weights.map((w) => {
      const at = first + ((last - first) * done) / total;
      done += w;
      return at;
    });
  }
  starts[0] = first;
  for (const [from, to] of gaps) {
    let best = -1;
    let cost = 0.55;
    for (let i = 0; i + 1 < list.length; i++) {
      const middle = (list[i].end + list[i + 1].start) / 2;
      const c = Math.abs(middle - (from + to) / 2) + (list[i].stop ? 0 : 0.3);
      if (c < cost) (cost = c), (best = i + 1);
    }
    if (best > 0) starts[best] = to;
  }
  for (let i = 1; i < starts.length; i++) starts[i] = Math.max(starts[i], starts[i - 1] + 0.04);
  return starts;
}

/** Everything suspicious about a take, in words. `x` is the take at 16 kHz. */
export function suspicions(x, alignment, text) {
  const notes = [];
  const ws = words(alignment);
  if (!ws.length) return ['no words aligned'];
  const lv = levels(x);
  let loud = -120;
  for (const v of lv) loud = Math.max(loud, v);
  if (loud < -34) notes.push(`very quiet (${loud.toFixed(0)} dB)`);
  const sound = (a, b, under) => {
    let n = 0;
    for (let i = Math.max(0, Math.round(a * 100)); i < Math.min(lv.length, Math.round(b * 100)); i++) if (lv[i] > loud - under) n++;
    return n / 100;
  };
  const before = sound(0, ws[0].start - 0.06, 26);
  if (before > 0.25) notes.push(`${before.toFixed(2)} s of sound before the first word`);
  const after = sound(ws.at(-1).end + 0.12, lv.length / 100, 26);
  if (after > 0.25) notes.push(`${after.toFixed(2)} s of sound after the last word`);
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    const long = w.end - w.start;
    const n = syllables(w.word) || 1;
    if (long > 0.62 * n + 0.5) notes.push(`“${w.word}” takes ${long.toFixed(2)} s`);
    if (i > 0) {
      const gap = w.start - ws[i - 1].end;
      const filled = sound(ws[i - 1].end + 0.1, w.start - 0.1, 22);
      if (gap > 1.6) notes.push(`${gap.toFixed(2)} s before “${w.word}”`);
      if (filled > 0.3) notes.push(`${filled.toFixed(2)} s of sound before “${w.word}”`);
    }
  }
  const talk = sound(ws[0].start, ws.at(-1).end, 30);
  const rate = syllables(text) / Math.max(0.05, talk);
  if (rate < 1.5) notes.push(`slow: ${rate.toFixed(1)} syllables a second`);
  if (rate > 8.5) notes.push(`rushed: ${rate.toFixed(1)} syllables a second`);
  return notes;
}
