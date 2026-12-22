/**
 * Hear a few stock voices read the same line, and measure them.
 *
 *   node tools/voice/audition.mjs <speaker>            the candidates listed in cast.mjs
 *   node tools/voice/audition.mjs <speaker> <voice>…   others, by name or id
 *
 * Prints one row per take. What to look for: a pitch and a brightness no other character has, a range
 * that suits the part (an official drones, a chef does not), and a pace that leaves room for the joke.
 */
import { closeTs, loadTs } from './lib/ts.mjs';
import { spent, take } from './lib/api.mjs';
import { decode, describe, spoken } from './lib/measure.mjs';
import { AUDITIONS, VOICES } from './cast.mjs';

const { findLine } = await loadTs('src/story/script.ts');
const [who, ...others] = process.argv.slice(2);
const speakers = !who || who === 'all' ? Object.keys(AUDITIONS) : who.split(',');
const jobs = [];
for (const s of speakers) {
  const a = AUDITIONS[s];
  const line = findLine(a.line);
  const text = `${a.prefix ? `${a.prefix} ` : ''}${line.read ?? line.text}`;
  for (const v of others.length ? others : a.voices) {
    const voice = VOICES[v] ?? v;
    const spec = { voice, text, stability: a.stability ?? 0.5, similarity: 0.8, style: 0, seed: a.seed ?? 7 };
    jobs.push(take(spec, `audition ${s} ${v}`).then((t) => ({ s, v, t, text }), (e) => ({ s, v, text, error: e.message })));
  }
}
const f = (n, d = 0) => n.toFixed(d);
for (const j of await Promise.all(jobs)) {
  if (j.error) {
    console.log(`${j.s.padEnd(9)} ${j.v.padEnd(10)} ${j.error.slice(0, 160)}`);
    continue;
  }
  const m = describe(decode(j.t.mp3), spoken(j.text));
  console.log(
    `${j.s.padEnd(9)} ${j.v.padEnd(10)} f0 ${f(m.f0).padStart(3)} (${f(m.p10)}–${f(m.p90)}, ${f(m.range, 1)} st)  ${f(m.rate, 1)} syl/s  ${f(m.dur, 2)} s` +
      `  centroid ${f(m.centroid).padStart(4)}  bright ${f(m.bright, 1)}  chest ${f(m.chest, 1)}  voiced ${f(m.voiced * 100)}%  clarity ${f(m.clarity, 2)}  pauses ${m.pauses.map((p) => f(p, 2)).join(' ') || '–'}  ${j.t.key}`,
  );
}
const s = spent();
console.log(`${s.requests} requests, ${s.sent} characters sent, ${s.billed} billed so far`);
await closeTs();
