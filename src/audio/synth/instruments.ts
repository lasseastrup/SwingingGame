/**
 * The soundtrack's instruments (DESIGN §13.2): subtractive and FM voices and drum synthesis.
 *
 * Short, percussive notes (drums, bass, plucks, e-piano, bells, brass) are recipes: rendered once
 * at start-up into sample buffers and played as one-shots, cheap at runtime and identical on every
 * device. Long, expressive notes (the pads and the lead, with their slow attacks, glides and
 * vibrato) are real-time voices built from a few nodes per note.
 *
 * Every voice keeps its harmonics in the range a phone's speaker plays: low notes get a knock, a
 * click or soft clipping, since the fundamental alone would be inaudible there.
 */
import type { DrumId } from '../patterns';
import { midiToFreq } from '../theory';
import { kRate, type Kit, type SoundRecipe } from './kit';

// ---------------------------------------------------------------------------------------------
// Drums

function kick(k: Kit, v: number): void {
  const r = 1 + (v - 0.5) * 0.06;
  const bus = k.shaper(1.6, k.gain(1, k.out));
  const body = k.gain(0, bus);
  k.perc(body.gain, 0, 1, 0.0015, 0.11);
  const o = k.osc('sine', 165 * r, 0, 0.5, body);
  k.sweep(o.frequency, 0, 165 * r, 50 * r, 0.075);
  // A knock at a few hundred hertz and a beater click: the part of a kick a phone can play.
  const knock = k.gain(0, bus);
  k.perc(knock.gain, 0, 0.28, 0.001, 0.016);
  const ko = k.osc('sine', 280, 0, 0.1, knock);
  k.sweep(ko.frequency, 0, 280, 140, 0.03);
  const click = k.gain(0, k.out);
  k.perc(click.gain, 0, 0.35, 0.0005, 0.004);
  k.noise('white', 0, 0.02, k.hp(1800, 0.7, click));
}

function snare(k: Kit, v: number): void {
  const r = 1 + (v - 1) * 0.03;
  const bus = k.shaper(1.3, k.gain(1, k.out));
  const b1 = k.gain(0, bus);
  k.perc(b1.gain, 0, 0.75, 0.001, 0.045);
  const o1 = k.osc('triangle', 205 * r, 0, 0.3, b1);
  k.sweep(o1.frequency, 0, 205 * r, 178 * r, 0.05);
  const b2 = k.gain(0, bus);
  k.perc(b2.gain, 0, 0.22, 0.001, 0.028);
  k.osc('sine', 335 * r, 0, 0.2, b2);
  const n = k.gain(0, bus);
  k.perc(n.gain, 0, 0.85, 0.001, 0.07 * k.r(0.9, 1.1));
  const presence = k.filter('peaking', 3200, 0.9, k.lp(8000, 0.7, n), 2);
  k.noise('white', 0, 0.32, k.hp(900, 0.7, presence));
}

function clap(k: Kit): void {
  const g = k.gain(0, k.out);
  const bp = k.bp(1150 * k.r(0.95, 1.05), 1.2, g);
  // Three quick slaps, then the body of the clap.
  for (let i = 0; i < 3; i++) {
    const t = i * 0.011;
    g.gain.setValueAtTime(0, k.at(t));
    g.gain.linearRampToValueAtTime(0.8, k.at(t + 0.001));
    g.gain.setTargetAtTime(0, k.at(t + 0.001), 0.004);
  }
  g.gain.setValueAtTime(0, k.at(0.033));
  g.gain.linearRampToValueAtTime(1, k.at(0.035));
  g.gain.setTargetAtTime(0, k.at(0.035), 0.075);
  k.noise('white', 0, 0.35, k.hp(600, 0.7, bp));
}

/** The classic analogue hi-hat metal: six square waves at inharmonic ratios. */
function metal(k: Kit, dest: AudioNode, dur: number, scale: number): void {
  const m = k.gain(0.16, dest);
  const freqs = [205.3, 304.4, 369.6, 522.7, 540, 800];
  for (let i = 0; i < freqs.length; i++) k.osc('square', freqs[i] * scale, 0, dur, m);
}

function hat(k: Kit, v: number, decay: number, length: number): void {
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 1, 0.0005, decay * k.r(0.9, 1.1));
  const bp = k.bp(10000, 0.8, k.hp(7000, 0.7, g));
  metal(k, bp, length, 1 + (v - 1.5) * 0.02);
  k.noise('white', 0, length, k.gain(0.45, bp));
}

function shaker(k: Kit): void {
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.9, k.at(0.014));
  g.gain.setTargetAtTime(0, k.at(0.014), 0.022);
  k.noise('white', 0, 0.12, k.bp(6500 * k.r(0.95, 1.05), 1.4, k.hp(4000, 0.7, g)));
}

function rim(k: Kit, v: number): void {
  const r = 1 + (v - 0.5) * 0.04;
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 0.6, 0.0005, 0.007);
  k.osc('sine', 1700 * r, 0, 0.06, g);
  const n = k.gain(0, k.out);
  k.perc(n.gain, 0, 0.5, 0.0005, 0.008);
  k.noise('white', 0, 0.05, k.bp(2600, 5, n));
  const t = k.gain(0, k.out);
  k.perc(t.gain, 0, 0.3, 0.001, 0.012);
  k.osc('triangle', 520 * r, 0, 0.06, t);
}

function tom(k: Kit, f0: number, f1: number): void {
  const bus = k.shaper(1.4, k.gain(1, k.out));
  const g = k.gain(0, bus);
  k.perc(g.gain, 0, 1, 0.001, 0.13);
  const o = k.osc('sine', f0, 0, 0.45, g);
  k.sweep(o.frequency, 0, f0, f1, 0.12);
  const n = k.gain(0, bus);
  k.perc(n.gain, 0, 0.22, 0.001, 0.02);
  k.noise('white', 0, 0.06, k.lp(1500, 0.7, n));
}

function crash(k: Kit): void {
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 1, 0.002, 0.5);
  const hp = k.hp(3500, 0.7, g);
  const bp = k.bp(7500, 0.5, hp);
  const m = k.gain(0.1, bp);
  const freqs = [342, 487, 593, 741, 878, 1023, 1187, 1351];
  for (let i = 0; i < freqs.length; i++) k.osc('square', freqs[i] * 2.1, 0, 2.2, m);
  k.noise('white', 0, 2.2, k.gain(0.7, hp));
  const splash = k.gain(0, k.out);
  k.perc(splash.gain, 0, 0.5, 0.001, 0.05);
  k.noise('white', 0, 0.3, k.hp(7000, 0.7, splash));
}

export const DRUM_RECIPES: Readonly<Record<DrumId, SoundRecipe>> = {
  kick: { duration: 0.5, channels: 1, variants: 2, build: kick },
  snare: { duration: 0.34, channels: 1, variants: 3, build: snare },
  clap: { duration: 0.4, channels: 1, variants: 2, build: clap },
  hat: { duration: 0.1, channels: 1, variants: 4, build: (k, v) => hat(k, v, 0.016, 0.1) },
  openHat: { duration: 0.55, channels: 1, variants: 2, build: (k, v) => hat(k, v, 0.11, 0.55) },
  shaker: { duration: 0.14, channels: 1, variants: 3, build: shaker },
  rim: { duration: 0.08, channels: 1, variants: 2, build: rim },
  tomHigh: { duration: 0.5, channels: 1, variants: 1, build: (k) => tom(k, 215, 150) },
  tomLow: { duration: 0.55, channels: 1, variants: 1, build: (k) => tom(k, 145, 98) },
  crash: { duration: 2.3, channels: 1, variants: 1, build: crash },
};

// ---------------------------------------------------------------------------------------------
// Pitched one-shots, rendered per note

/** Note length of a rendered bass note: short (sixteenths) or long (held). */
export const BASS_GATE = { short: 0.15, long: 0.42 };

/** Funk synth bass: saw and square through a resonant 24 dB low-pass with a snappy envelope. */
export function bassNote(k: Kit, midi: number, long: boolean): void {
  const f = midiToFreq(midi);
  const gate = long ? BASS_GATE.long : BASS_GATE.short;
  const amp = k.gain(0, k.out);
  k.adsr(amp.gain, 0, 1, 0.004, 0.12, 0.7, gate, 0.025);
  const sh = k.shaper(1.5, amp);
  const lp2 = k.lp(2400, 0.7, sh);
  const lp1 = k.lp(2400, 5, lp2);
  const top = Math.max(2200, f * 22);
  const bottom = Math.max(320, f * 3.2);
  for (const lp of [lp1, lp2]) {
    lp.frequency.setValueAtTime(top, k.at(0));
    lp.frequency.setTargetAtTime(bottom, k.at(0.005), 0.065);
  }
  const len = gate + 0.15;
  k.osc('sawtooth', f, 0, len, k.gain(0.5, lp1));
  k.osc('square', f, 0, len, k.gain(0.32, lp1), 5);
  k.osc('sine', f, 0, len, k.gain(0.35, amp));
}

/** The arpeggio's pluck: square and saw with a fast filter decay. */
export function pluckNote(k: Kit, midi: number): void {
  const f = midiToFreq(midi);
  const amp = k.gain(0, k.out);
  k.perc(amp.gain, 0, 1, 0.002, 0.09);
  const lp = k.lp(6000, 2.2, amp);
  lp.frequency.setValueAtTime(Math.min(9000, f * 12), k.at(0));
  lp.frequency.setTargetAtTime(Math.max(800, f * 2.2), k.at(0.003), 0.06);
  k.osc('square', f, 0, 0.4, k.gain(0.4, lp));
  k.osc('sawtooth', f, 0, 0.4, k.gain(0.35, lp), -7);
}

/** Electric piano: a 1:1 FM pair for the warm bark, a quick tine ping on top. */
export function keysNote(k: Kit, midi: number, long: boolean): void {
  const f = midiToFreq(midi);
  const len = long ? 1.0 : 0.34;
  const amp = k.gain(0, k.out);
  if (long) k.perc(amp.gain, 0, 1, 0.003, 0.36);
  else k.adsr(amp.gain, 0, 1, 0.003, 0.25, 0.8, 0.17, 0.03);
  const lp = k.lp(5200, 0.7, amp);
  const car = k.osc('sine', f, 0, len, lp);
  const mod = k.gain(0, car.frequency);
  mod.gain.setValueAtTime(f * 1.9, k.at(0));
  mod.gain.setTargetAtTime(f * 0.35, k.at(0.002), 0.22);
  k.osc('sine', f, 0, len, mod);
  const ping = k.gain(0, lp);
  k.perc(ping.gain, 0, 0.14, 0.001, 0.018);
  k.osc('sine', f * 4, 0, 0.1, ping);
}

/**
 * A clear bell: a 1:2 FM pair (odd harmonics, so it agrees with the chord under it) with an
 * inharmonic strike that dies within a few tens of milliseconds, and a soft octave.
 */
export function bellNote(k: Kit, t: number, midi: number, vel: number, dest: AudioNode, len = 1.6): void {
  const f = midiToFreq(midi);
  const amp = k.gain(0, dest);
  k.perc(amp.gain, t, vel, 0.0015, 0.34);
  const car = k.osc('sine', f, t, len, amp);
  const m1 = k.gain(0, car.frequency);
  m1.gain.setValueAtTime(f * 2 * 1.1, k.at(t));
  m1.gain.setTargetAtTime(f * 2 * 0.12, k.at(t + 0.001), 0.3);
  k.osc('sine', f * 2, t, len, m1);
  // At the very top the strike would be higher than the recording goes; nobody misses it there.
  const strike = f * 7.11;
  if (strike < k.ctx.sampleRate / 2) {
    const m2 = k.gain(0, car.frequency);
    m2.gain.setValueAtTime(strike * 0.6, k.at(t));
    m2.gain.setTargetAtTime(0, k.at(t + 0.001), 0.025);
    k.osc('sine', strike, t, 0.3, m2);
  }
  const oct = k.gain(0, dest);
  k.perc(oct.gain, t, vel * 0.22, 0.0015, 0.25);
  k.osc('sine', f * 2.003, t, len, oct);
}

/** Synth brass for the fanfares: three detuned saws through a filter that blats open. */
export function brassNote(k: Kit, t: number, midi: number, dur: number, vel: number, dest: AudioNode): void {
  const f = midiToFreq(midi);
  const amp = k.gain(0, dest);
  k.adsr(amp.gain, t, vel, 0.025, 0.15, 0.75, dur, 0.08);
  const lp = k.lp(500, 1.2, amp);
  lp.frequency.setValueAtTime(500, k.at(t));
  lp.frequency.exponentialRampToValueAtTime(Math.min(8000, f * 9), k.at(t + 0.05));
  lp.frequency.setTargetAtTime(Math.min(5000, f * 5), k.at(t + 0.05), 0.12);
  lp.frequency.setTargetAtTime(600, k.at(t + dur), 0.08);
  const g = k.gain(0.3, lp);
  const len = dur + 0.5;
  k.osc('sawtooth', f, t, len, g);
  k.osc('sawtooth', f, t, len, g, 8);
  k.osc('sawtooth', f, t, len, g, -7);
}

// ---------------------------------------------------------------------------------------------
// Real-time voices

/**
 * A pad note: two detuned saws with a slow swell and release (the stem's filter and chorus do the
 * rest). About 0.5 s to full level; rings 1.5 s past `dur`.
 */
export function playPadNote(ctx: BaseAudioContext, dest: AudioNode, time: number, midi: number, dur: number, vel: number): GainNode {
  const f = midiToFreq(midi);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, time);
  g.gain.setTargetAtTime(vel, time, 0.16);
  g.gain.setTargetAtTime(0, time + dur, 0.28);
  g.connect(dest);
  const end = time + dur + 1.8;
  padOsc(ctx, g, f, -7, time, end);
  padOsc(ctx, g, f, 7, time, end);
  return g;
}

function padOsc(ctx: BaseAudioContext, dest: AudioNode, f: number, detune: number, start: number, end: number): void {
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = f;
  o.detune.value = detune;
  o.connect(dest);
  o.start(start);
  o.stop(end);
}

/**
 * A lead note: saw and square through a filter that opens on the attack, sliding in from `fromMidi`
 * when it is above zero, with vibrato that fades in on held notes.
 */
export function playLeadNote(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  midi: number,
  dur: number,
  vel: number,
  fromMidi: number,
): void {
  const f = midiToFreq(midi);
  const end = time + dur + 0.35;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, time);
  amp.gain.linearRampToValueAtTime(vel, time + 0.012);
  amp.gain.setTargetAtTime(vel * 0.8, time + 0.03, 0.15);
  amp.gain.setTargetAtTime(0, time + dur, 0.045);
  amp.connect(dest);
  const lp = kRate(ctx.createBiquadFilter());
  lp.type = 'lowpass';
  lp.Q.value = 1.4;
  lp.frequency.setValueAtTime(1100, time);
  lp.frequency.setTargetAtTime(4200, time, 0.018);
  lp.frequency.setTargetAtTime(2500, time + 0.08, 0.14);
  lp.connect(amp);
  const saw = ctx.createOscillator();
  saw.type = 'sawtooth';
  saw.connect(lp);
  const sq = ctx.createOscillator();
  sq.type = 'square';
  sq.detune.value = 6;
  const sqGain = ctx.createGain();
  sqGain.gain.value = 0.45;
  sq.connect(sqGain);
  sqGain.connect(lp);
  if (fromMidi > 0) {
    const from = midiToFreq(fromMidi);
    saw.frequency.setValueAtTime(from, time);
    saw.frequency.exponentialRampToValueAtTime(f, time + 0.07);
    sq.frequency.setValueAtTime(from, time);
    sq.frequency.exponentialRampToValueAtTime(f, time + 0.07);
  } else {
    saw.frequency.setValueAtTime(f, time);
    sq.frequency.setValueAtTime(f, time);
  }
  if (dur > 0.3) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.4;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, time);
    depth.gain.setValueAtTime(0, time + 0.22);
    depth.gain.linearRampToValueAtTime(16, time + 0.55);
    lfo.connect(depth);
    depth.connect(saw.detune);
    depth.connect(sq.detune);
    lfo.start(time);
    lfo.stop(end);
  }
  saw.start(time);
  sq.start(time);
  saw.stop(end);
  sq.stop(end);
}
