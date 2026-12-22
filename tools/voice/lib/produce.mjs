/**
 * From a raw take to the file the game plays: cut the silence, run the character's chain, set the
 * loudness, encode, and describe the result for the mouths.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CACHE, sha } from './api.mjs';
import { convolve, envelope, ffmpeg, loudness, RATE, room, tidy, writeWav } from './dsp.mjs';
import { snap, words } from './align.mjs';
import { decode } from './measure.mjs';

/** Every line lands here, give or take how it was performed. */
const TARGET_LUFS = -16;
/** Values a second in an envelope. */
export const ENVELOPE_RATE = 30;
/** Bumped when this file changes what comes out. */
export const VERSION = 11;

/** Variable bit rate: about 50 kbit/s of speech, and nearly nothing for the pauses. */
const QUALITY = '5';
/** 24 kHz leaves nothing out that a voice on a phone needs; the Announcer gets the air above it. */
const FILE_RATE = 24000;

/** A take that should have been whispered: less voice, and its own breath laid over it. */
const WHISPER =
  "asplit=2[wa][wb];[wa]highpass=f=260:p=2,volume=0.5[wv];[wb]highpass=f=500,afftfilt=real='hypot(re,im)*cos((random(0)*2-1)*6.283)':imag='hypot(re,im)*sin((random(1)*2-1)*6.283)':win_size=1024:overlap=0.75,highpass=f=900,volume=1.3[ww];" +
  '[wv][ww]amix=inputs=2:normalize=0';

const impulses = new Map();

/** How loud a take was next to the character's usual: a whisper stays a little softer, a shout louder. */
function performance(raw, usual) {
  return Math.max(-2.2, Math.min(1.5, (raw - usual) * 0.22));
}

/**
 * Produce `out` (an MP3) from the take at `mp3`. `usual` is the character's median raw loudness.
 * Returns { seconds, total, envelope, words, lufs, bytes, hash }.
 */
export function produce(mp3, alignment, who, usual, out, options = {}) {
  const raw = decode(mp3, RATE);
  const cut = tidy(raw, { longest: options.longest ?? who.longest ?? 0.85, tail: 0.16 });
  const id = sha(out);
  const work = (name) => join(CACHE, 'work', `${id}.${name}`);
  writeWav(work('cut.wav'), cut.y);

  const tape = who.tape ?? 1;
  const speed = tape === 1 ? '' : `asetrate=${Math.round(RATE * tape)},aresample=${RATE}:resampler=soxr:precision=24`;
  const tempo = who.tempo ? `atempo=${who.tempo}` : '';
  const before = [speed, tempo].filter(Boolean).join(',') || 'anull';
  const graph = who.graph
    ? `[0:a]${before}[in];${who.graph.replace('[0:a]', '[in]')}`
    : `[0:a]${before},${who.chain}${options.whisper ? `,${WHISPER}` : ''}[out]`;
  const bytes = ffmpeg(['-i', work('cut.wav'), '-filter_complex', graph, '-map', '[out]', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-']);
  const played = tidy(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + (bytes.byteLength & ~3))), {
    longest: 99,
    tail: 0.12,
  });
  let y = played.y;
  // When each word starts, for whoever wants to be on it: a caption, a title card, a pointing finger.
  const stretch = tape * (who.tempo ?? 1);
  const onClock = (t) => played.map(cut.map(t) / stretch);
  const starts = snap(words(alignment).map((w) => ({ word: w.word, start: onClock(w.start), end: onClock(w.end), stop: w.stop })), y, RATE);

  // The mouth follows the voice, not its room; and the line is over when the voice is.
  const shape = envelope(y, ENVELOPE_RATE, 1);
  const seconds = y.length / RATE;
  const gain = 10 ** ((TARGET_LUFS + (who.level ?? 0) + performance(loudness(raw), usual) - loudness(y)) / 20);

  if (who.room) {
    const key = JSON.stringify(who.room);
    if (!impulses.has(key)) impulses.set(key, room(who.room));
    const wet = convolve(y, impulses.get(key));
    const all = new Float32Array(wet.length);
    // The room keeps quiet while she speaks and opens up in the gaps: vast, and every word legible.
    const open = Math.exp(-1 / (0.16 * RATE));
    let voice = 0;
    let top = 1e-6;
    for (let i = 0; i < y.length; i++) top = Math.max(top, Math.abs(y[i]));
    for (let i = 0; i < all.length; i++) {
      const dry = i < y.length ? y[i] : 0;
      voice = Math.max(Math.abs(dry) / top, voice * open);
      all[i] = dry + (wet[i] * who.room.wet) / (1 + 12 * voice);
    }
    y = all;
  }

  // Loudness by gain, then a limiter for the consonants that stick out: 2 dB under full scale.
  for (let i = 0; i < y.length; i++) y[i] *= gain;
  writeWav(work('final.wav'), y);
  ffmpeg([
    '-i', work('final.wav'), '-af', `alimiter=limit=0.8:attack=2:release=60:level=0,aresample=${who.rate ?? FILE_RATE}:resampler=soxr:precision=24`,
    '-ac', '1', '-codec:a', 'libmp3lame', '-q:a', QUALITY, '-compression_level', '0', '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0', out,
  ]);
  const file = readFileSync(out);
  return { seconds, total: y.length / RATE, envelope: shape, words: starts, lufs: loudness(y), bytes: file.length, hash: sha(file, 8) };
}

/** Word starts as text: hundredths of a second in base 36, separated by spaces. */
export const packWords = (w) => w.map((t) => Math.max(0, Math.round(t * 100)).toString(36)).join(' ');

/** An envelope as text: one base-36 digit a value. */
export const packEnvelope = (e) => [...e].map((v) => Math.round(v * 35).toString(36)).join('');

export function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value)}\n`);
}
