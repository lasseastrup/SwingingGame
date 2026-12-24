/**
 * Every one-shot effect (DESIGN §13.1) as a synthesis recipe: filtered noise, swept oscillators and
 * envelopes, with a few random variations each. Rendered once at start-up (see `bank.ts`) and
 * normalised, so levels live in the mix table, not here. Musical effects use the key: UI blips sit
 * on A and E, the drift's charge pings on A and E, the horn on A and C♯, the fanfares in D major.
 *
 * The hero is a cartoon car with rubber-hose arms (DESIGN §3.10), so the sounds are a cartoon's:
 * springs that boing, rubber that stretches and squeaks, panels that clank and bonk.
 */
import type { SfxId } from '../mix';
import { midiToFreq } from '../theory';
import { bellNote, brassNote } from './instruments';
import type { Kit, SoundRecipe } from './kit';

// ---------------------------------------------------------------------------------------------
// Shared pieces

/** A thud: a sine dropping in pitch, soft-clipped so it has harmonics a phone can play. */
function thud(k: Kit, t: number, from: number, to: number, sweep: number, level: number, decay: number, drive: number): void {
  const g = k.gain(0, k.shaper(drive, k.gain(1, k.out)));
  k.perc(g.gain, t, level, 0.002, decay);
  const o = k.osc('sine', from, t, decay * 8, g);
  k.sweep(o.frequency, t, from, to, sweep);
}

/** Water droplets or bubbles: quick upward sine chirps. */
function droplets(k: Kit, t0: number, t1: number, count: number, f0: number, f1: number, level: number): void {
  for (let i = 0; i < count; i++) {
    const t = k.r(t0, t1);
    const f = k.r(f0, f1);
    const g = k.gain(0, k.out);
    k.perc(g.gain, t, level * k.r(0.5, 1), 0.001, 0.014);
    const o = k.osc('sine', f, t, 0.06, g);
    k.sweep(o.frequency, t, f, f * 2, 0.025);
  }
}

/** A band of noise swept from `from` to `to`, swelling in and dying away. */
function swish(k: Kit, t: number, from: number, to: number, dur: number, q: number, level: number, rise: number, kind: 'white' | 'pink' = 'pink'): void {
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(t));
  g.gain.linearRampToValueAtTime(level, k.at(t + rise));
  g.gain.setTargetAtTime(0, k.at(t + rise + 0.02), dur / 4);
  const f = k.bp(from, q, g);
  k.sweep(f.frequency, t, from, to, dur);
  k.noise(kind, t, dur + rise + 0.3, f);
}

/**
 * Leaves brushing past: noise let through in quick little grains, `rate` of them a second and band, thick at
 * first and thinning out; in three bands, because leaves come in more than one size.
 */
function rustle(k: Kit, t0: number, dur: number, level: number, rate: number, tail: number): void {
  for (const [freq, q, share, decay] of LEAF_BANDS) {
    const g = k.gain(0, k.out);
    let t = t0 + k.r(0, 0.012);
    while (t < t0 + dur) {
      const x = (t - t0) / dur;
      k.perc(g.gain, t, level * share * Math.pow(1 - x, tail) * k.r(0.25, 1), 0.001, decay * k.r(0.6, 1.7));
      t += (k.r(0.35, 1.65) * (1 + 1.6 * x)) / rate;
    }
    k.noise('white', t0, dur + 0.08, k.bp(freq * k.r(0.9, 1.1), q, g));
  }
}
const LEAF_BANDS: readonly (readonly [freq: number, q: number, share: number, decay: number])[] = [
  [1800, 0.9, 0.75, 0.015],
  [3900, 0.8, 1, 0.009],
  [7600, 0.7, 0.6, 0.005],
];

// ---------------------------------------------------------------------------------------------
// UI: soft clicks and swishes on in-key pitches

function uiTap(k: Kit): void {
  const r = k.r(0.98, 1.02);
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 0.8, 0.001, 0.012);
  const o = k.osc('sine', midiToFreq(93) * r, 0, 0.07, g);
  k.sweep(o.frequency, 0, midiToFreq(93) * r, midiToFreq(88) * r, 0.025);
  const air = k.gain(0, k.out);
  k.perc(air.gain, 0, 0.18, 0.0005, 0.003);
  k.noise('white', 0, 0.02, k.hp(5000, 0.7, air));
}

function uiSwish(k: Kit, up: boolean): void {
  const lo = 600;
  const hi = 2600;
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.7, k.at(0.07));
  g.gain.setTargetAtTime(0, k.at(0.09), 0.045);
  const f = k.bp(up ? lo : hi, 1.3, g);
  k.sweep(f.frequency, 0, up ? lo : hi, up ? hi : lo, 0.16);
  k.noise('pink', 0, 0.28, f);
  const b = k.gain(0, k.out);
  k.perc(b.gain, 0.06, 0.22, 0.004, 0.05);
  const a5 = midiToFreq(81);
  const e6 = midiToFreq(88);
  const o = k.osc('sine', up ? a5 : e6, 0.06, 0.2, b);
  k.sweep(o.frequency, 0.06, up ? a5 : e6, up ? e6 : a5, 0.05);
}

function uiBack(k: Kit): void {
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 0.7, 0.001, 0.016);
  const o = k.osc('sine', midiToFreq(81), 0, 0.1, g);
  k.sweep(o.frequency, 0, midiToFreq(81), midiToFreq(74), 0.035);
  const air = k.gain(0, k.out);
  k.perc(air.gain, 0, 0.12, 0.0005, 0.003);
  k.noise('white', 0, 0.02, k.hp(4000, 0.7, air));
}

function uiToggle(k: Kit): void {
  const a = k.gain(0, k.out);
  k.perc(a.gain, 0, 0.5, 0.001, 0.008);
  k.osc('sine', midiToFreq(86), 0, 0.05, a);
  const b = k.gain(0, k.out);
  k.perc(b.gain, 0.045, 0.5, 0.001, 0.01);
  k.osc('sine', midiToFreq(93), 0.045, 0.07, b);
}

// ---------------------------------------------------------------------------------------------
// The car's cartoon pieces

/**
 * A cartoon spring, "boi-oi-oing": a buzzy note through a resonance that leaps up and rings back
 * down with the spring's wobble, and a pure tone an octave up wobbling with it.
 */
function boing(k: Kit, t: number, f0: number, level: number, dur: number, wobble: number): void {
  const g = k.gain(0, k.out);
  k.perc(g.gain, t, level, 0.004, dur / 4);
  const bp = k.bp(f0 * 2.5, 6, g);
  bp.frequency.setValueAtTime(f0 * 2.5, k.at(t));
  bp.frequency.exponentialRampToValueAtTime(f0 * 9, k.at(t + 0.04));
  bp.frequency.setTargetAtTime(f0 * 4.5, k.at(t + 0.04), dur / 3);
  const depth = k.gain(0, bp.frequency);
  depth.gain.setValueAtTime(f0 * 2.5, k.at(t));
  depth.gain.setTargetAtTime(0, k.at(t + 0.03), dur / 2);
  const spring = k.osc('sine', wobble, t, dur + 0.05, depth);
  const o = k.osc('sawtooth', f0, t, dur + 0.05, bp);
  k.sweep(o.frequency, t, f0 * 0.9, f0 * 1.06, 0.06);
  // The "toing": its pitch swings with the spring, wide at first ("boi-oi-oi-"), then settles.
  const tg = k.gain(0, k.out);
  k.perc(tg.gain, t, level * 0.7, 0.003, dur / 4);
  const s = k.osc('sine', f0 * 2, t, dur + 0.05, tg);
  const vib = k.gain(0, s.frequency);
  vib.gain.setValueAtTime(f0 * 0.5, k.at(t));
  vib.gain.setTargetAtTime(0, k.at(t + 0.02), dur / 2);
  spring.connect(vib);
}

/** A rubber squeak (a glove, a spring's bush): a high tone bending up with a fast stutter. */
function squeak(k: Kit, t: number, f: number, level: number, dur: number): void {
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(t));
  g.gain.linearRampToValueAtTime(level, k.at(t + 0.01));
  g.gain.setTargetAtTime(0, k.at(t + dur * 0.6), dur * 0.2);
  const o = k.osc('triangle', f, t, dur + 0.1, k.lp(f * 3, 0.7, g));
  k.sweep(o.frequency, t, f, f * 1.18, dur);
  k.osc('sine', 31, t, dur + 0.1, k.gain(f * 0.05, o.frequency));
}

/** A dull metal clank: a struck panel's inharmonic partials, the lower ones ringing longer. */
function clank(k: Kit, t: number, f: number, level: number, ring = 1): void {
  const parts = [
    [1, 1, 0.09],
    [2.32, 0.6, 0.06],
    [4.25, 0.35, 0.04],
  ] as const;
  for (const [ratio, a, d] of parts) {
    const g = k.gain(0, k.out);
    k.perc(g.gain, t, level * a, 0.001, d * ring);
    k.osc('sine', f * ratio * k.r(0.99, 1.01), t, d * ring * 8, g);
  }
  const c = k.gain(0, k.out);
  k.perc(c.gain, t, level * 0.3, 0.0005, 0.003);
  k.noise('white', t, 0.03, k.hp(2000, 0.7, c));
}

/** A tyre chirp: a short rubbery screech that bends up as the tyre bites, over a scrub of noise. */
function chirp(k: Kit, t: number, f: number, level: number, dur: number): void {
  const env = (g: GainNode, l: number): void => {
    g.gain.setValueAtTime(0, k.at(t));
    g.gain.linearRampToValueAtTime(l, k.at(t + 0.012));
    g.gain.setTargetAtTime(0, k.at(t + dur * 0.5), dur * 0.25);
  };
  const g = k.gain(0, k.out);
  env(g, level);
  const o = k.osc('triangle', f, t, dur + 0.1, k.lp(f * 4, 0.7, g));
  k.sweep(o.frequency, t, f * 0.92, f * 1.12, dur * 0.6);
  k.osc('sine', 37, t, dur + 0.1, k.gain(f * 0.025, o.frequency));
  const n = k.gain(0, k.out);
  env(n, level * 0.5);
  k.noise('white', t, dur + 0.1, k.bp(900, 0.9, n));
}

/** The rubbery note of a stretching arm: a saw through a resonant low-pass, both swept. */
function stretch(k: Kit, t: number, f0: number, f1: number, cut0: number, cut1: number, q: number, sweep: number, dest: AudioNode, len: number): OscillatorNode {
  const lp = k.lp(cut0, q, dest);
  k.sweep(lp.frequency, t, cut0, cut1, sweep);
  const o = k.osc('sawtooth', f0, t, len, lp);
  k.sweep(o.frequency, t, f0, f1, sweep);
  return o;
}

// ---------------------------------------------------------------------------------------------
// The arms (DESIGN §3.10: each line is a rubber-hose arm shooting out of a side window)

/** The arm shooting out, "byoing!": a rubbery note leaping up with a flutter, the air it pushes, a pop. */
function thwip(k: Kit): void {
  const r = k.r(0.9, 1.1);
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.8, k.at(0.012));
  g.gain.setTargetAtTime(0, k.at(0.09), 0.045);
  const o = stretch(k, 0, 150 * r, 520 * r, 500 * r, 2600 * r, 7, 0.12, g, 0.3);
  const fl = k.gain(0, o.frequency);
  fl.gain.setValueAtTime(30 * r, k.at(0));
  fl.gain.setTargetAtTime(0, k.at(0.03), 0.05);
  k.osc('sine', 24, 0, 0.3, fl);
  swish(k, 0, 700 * r, 3200 * r, 0.12, 1.4, 0.35, 0.02, 'white');
  thud(k, 0, 220 * r, 110 * r, 0.03, 0.35, 0.02, 1.3);
}

/** The glove slapping a wall: a crack of bright noise with a hollow body and a knock. */
function slap(k: Kit, r: number, level: number): void {
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, level, 0.0008, 0.012);
  k.noise('white', 0, 0.1, k.bp(1900 * r, 0.9, g));
  const b = k.gain(0, k.out);
  k.perc(b.gain, 0, level * 0.6, 0.001, 0.02);
  k.noise('white', 0, 0.1, k.bp(650 * r, 2.5, b));
  thud(k, 0, 190 * r, 85 * r, 0.04, 0.7 * level, 0.03, 1.6);
}

/** The rubbery twang: a low saw bending down onto its note, with a wobble that dies away. */
function twang(k: Kit, t: number, f0: number, level: number, decay: number): void {
  const wg = k.gain(0, k.out);
  k.perc(wg.gain, t, level, 0.01, decay);
  const wf = k.lp(2400, 2.5, wg);
  k.sweep(wf.frequency, t, 2400, 650, 0.25);
  const w = k.osc('sawtooth', f0 * 1.15, t, decay * 4, wf);
  k.sweep(w.frequency, t, f0 * 1.15, f0, 0.08);
  const depth = k.gain(0, w.frequency);
  depth.gain.setValueAtTime(f0 * 0.06, k.at(t));
  depth.gain.setTargetAtTime(0, k.at(t + 0.02), 0.1);
  k.osc('sine', 19 * k.r(0.9, 1.1), t, decay * 4, depth);
}

/** The glove grabbing a building: a slap, the glove's squeak as it grips, the arm going taut. */
function attach(k: Kit): void {
  const r = k.r(0.92, 1.08);
  slap(k, r, 1);
  squeak(k, 0.025, 1500 * r, 0.16, 0.09);
  twang(k, 0.01, 118 * r, 0.22, 0.09);
}

/** The glove grabbing a tree or a prop: a softer slap on a woody knock, the arm going taut. */
function attachWood(k: Kit): void {
  const r = k.r(0.92, 1.08);
  slap(k, r, 0.7);
  const kg = k.gain(0, k.out);
  k.perc(kg.gain, 0, 0.6, 0.001, 0.03);
  k.noise('white', 0, 0.12, k.bp(720 * r, 5, kg));
  const tg = k.gain(0, k.out);
  k.perc(tg.gain, 0, 0.3, 0.001, 0.025);
  k.osc('sine', 330 * r, 0, 0.15, tg);
  twang(k, 0.01, 125 * r, 0.14, 0.08);
}

/** The arm snapping back: a quick rubbery zip down, and a pop as the glove reaches the window. */
function release(k: Kit): void {
  const r = k.r(0.9, 1.1);
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.7, k.at(0.005));
  g.gain.setTargetAtTime(0, k.at(0.05), 0.02);
  stretch(k, 0, 700 * r, 180 * r, 2400 * r, 500 * r, 5, 0.07, g, 0.14);
  thud(k, 0.075, 260 * r, 140 * r, 0.02, 0.5, 0.012, 1.2);
}

/** A floppy miss: the arm flops out and droops, a rubbery note sagging with a wobble, a flump. */
function fizzle(k: Kit): void {
  const r = k.r(0.9, 1.1);
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.8, k.at(0.02));
  g.gain.setValueAtTime(0.8, k.at(0.2));
  g.gain.setTargetAtTime(0, k.at(0.22), 0.04);
  const o = stretch(k, 0, 170 * r, 80 * r, 1100 * r, 350 * r, 4, 0.3, g, 0.42);
  k.osc('sine', 9, 0, 0.42, k.gain(12 * r, o.frequency));
  thud(k, 0.24, 120 * r, 70 * r, 0.04, 0.35, 0.03, 1.3);
}

/** The arm hauling the car in: a rubber band stretching up in pitch, creaking, then a "pwip". */
function zip(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const env = (g: GainNode, level: number): void => {
    g.gain.setValueAtTime(0, k.at(0));
    g.gain.linearRampToValueAtTime(level, k.at(0.03));
    g.gain.setValueAtTime(level, k.at(0.24));
    g.gain.setTargetAtTime(0, k.at(0.25), 0.03);
  };
  const g = k.gain(0, k.out);
  env(g, 0.5);
  const bp = k.bp(500 * r, 5, g);
  k.sweep(bp.frequency, 0, 500 * r, 2200 * r, 0.26);
  const o = k.osc('sawtooth', 130 * r, 0, 0.4, bp);
  k.sweep(o.frequency, 0, 130 * r, 420 * r, 0.26);
  // The creak: grainy noise chopped by a fast square.
  const cg = k.gain(0, k.out);
  env(cg, 0.25);
  const chop = k.gain(0.5, cg);
  k.osc('square', 28 * r, 0, 0.4, k.gain(0.5, chop.gain));
  k.noise('white', 0, 0.4, k.bp(420 * r, 8, chop));
  const pg = k.gain(0, k.out);
  k.perc(pg.gain, 0.25, 0.3, 0.002, 0.02);
  const p = k.osc('sine', 600 * r, 0.25, 0.12, pg);
  k.sweep(p.frequency, 0.25, 600 * r, 1500 * r, 0.04);
}

/** The arm taking the car's weight at the bottom of a swing: a low rubber string leaning on its note, and a creak. */
function strain(k: Kit): void {
  const r = k.r(0.9, 1.12);
  const env = (g: GainNode, level: number): void => {
    g.gain.setValueAtTime(0, k.at(0));
    g.gain.linearRampToValueAtTime(level, k.at(0.17));
    g.gain.setTargetAtTime(0, k.at(0.24), 0.1);
  };
  const g = k.gain(0, k.out);
  env(g, 0.5);
  const lp = k.lp(380, 4, g);
  k.sweep(lp.frequency, 0, 380 * r, 760 * r, 0.24);
  const o = k.osc('sawtooth', 66 * r, 0, 0.65, lp);
  k.sweep(o.frequency, 0, 66 * r, 92 * r, 0.24);
  k.osc('sine', 7, 0, 0.65, k.gain(2.5, o.frequency));
  // The creak: grains of noise that come quicker as the load does.
  const cg = k.gain(0, k.out);
  env(cg, 0.5);
  const chop = k.gain(0.5, cg);
  const c = k.osc('square', 19 * r, 0, 0.65, k.gain(0.5, chop.gain));
  k.sweep(c.frequency, 0, 19 * r, 33 * r, 0.3);
  k.noise('white', 0, 0.65, k.bp(560 * r, 9, chop));
}

/** Through the bottom of the arc: a broad rush of air that swells for a sixth of a second and falls away behind. */
function swoop(k: Kit, v: number): void {
  const r = k.r(0.92, 1.08);
  const dir = v % 2 === 0 ? 1 : -1;
  // The body of it, in the middle, with some weight to it.
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(1, k.at(0.16));
  g.gain.setTargetAtTime(0, k.at(0.2), 0.2);
  const f = k.bp(260 * r, 0.8, g);
  f.frequency.setValueAtTime(260 * r, k.at(0));
  f.frequency.exponentialRampToValueAtTime(980 * r, k.at(0.18));
  f.frequency.exponentialRampToValueAtTime(240 * r, k.at(0.95));
  k.noise('pink', 0, 1.1, f);
  // And the street going by, one side after the other.
  for (const side of [-1, 1]) {
    const late = side === dir ? 0.05 : 0;
    const g2 = k.gain(0, k.pan(0.75 * side, k.out));
    g2.gain.setValueAtTime(0, k.at(late));
    g2.gain.linearRampToValueAtTime(0.4, k.at(late + 0.15));
    g2.gain.setTargetAtTime(0, k.at(late + 0.17), 0.13);
    const f2 = k.bp(2300 * r, 1.3, g2);
    k.sweep(f2.frequency, late, 2300 * r, 900 * r, 0.6);
    k.noise('pink', late, 0.95, f2);
  }
}

// ---------------------------------------------------------------------------------------------
// The car

/** The hop: the suspension squats with a thunk and springs, "boi-oing". */
function hop(k: Kit): void {
  const r = k.r(0.93, 1.07);
  thud(k, 0, 140 * r, 70 * r, 0.04, 0.45, 0.025, 1.4);
  boing(k, 0.01, 110 * r, 1, 0.42, 13 * k.r(0.95, 1.05));
  squeak(k, 0.02, 1650 * r, 0.06, 0.06);
}

/** A drift starts: the tyres let go with a chirp. */
function driftChirp(k: Kit): void {
  const r = k.r(0.92, 1.08);
  chirp(k, 0, 1050 * r, 0.8, 0.24);
}

/**
 * A drift's sparks change colour: a quick rising "fwip" into a bright ping on A6 and E7, with a
 * crackle. The event plays it higher per level (B, then D: always in the music's key).
 */
function driftCharge(k: Kit): void {
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 0.35, 0.002, 0.03);
  const o = k.osc('sine', 700, 0, 0.3, g);
  k.sweep(o.frequency, 0, 700, midiToFreq(93), 0.06);
  const notes = [
    [midiToFreq(93), 0.8, 0.12],
    [midiToFreq(100), 0.4, 0.09],
    [midiToFreq(105) * 1.003, 0.18, 0.05],
  ] as const;
  for (const [f, a, d] of notes) {
    const ng = k.gain(0, k.out);
    k.perc(ng.gain, 0.05, a, 0.002, d);
    k.osc('sine', f, 0.05, d * 8, ng);
  }
  const cg = k.gain(0, k.out);
  k.perc(cg.gain, 0.04, 0.22, 0.001, 0.04);
  k.noise('white', 0.04, 0.3, k.hp(4500, 0.7, cg));
  grains(k, 0.05, 0.15, 8, 3000, 8000, 0.25);
}

/** A drift ends: the tyres bite again with a soft thup, the scrub dies, the sparks fizz out. */
function driftRelease(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 150 * r, 90 * r, 0.03, 0.5, 0.02, 1.3);
  const sg = k.gain(0, k.out);
  sg.gain.setValueAtTime(0.4, k.at(0));
  sg.gain.setTargetAtTime(0, k.at(0), 0.05);
  k.noise('white', 0, 0.3, k.bp(900 * r, 1, sg));
  const fg = k.gain(0, k.out);
  k.perc(fg.gain, 0, 0.12, 0.002, 0.06);
  k.noise('white', 0, 0.3, k.bp(5000, 0.8, fg));
}

/** The mini-turbo: a backfire pop, then a flame's whoosh and the engine's roar bursting up. */
function boostFire(k: Kit): void {
  const r = k.r(0.94, 1.06);
  thud(k, 0, 170 * r, 60 * r, 0.06, 0.9, 0.05, 2.2);
  const crack = k.gain(0, k.out);
  k.perc(crack.gain, 0, 0.6, 0.0008, 0.015);
  k.noise('white', 0, 0.1, k.bp(1300 * r, 0.8, crack));
  const ng = k.gain(0, k.out);
  ng.gain.setValueAtTime(0, k.at(0));
  ng.gain.linearRampToValueAtTime(0.9, k.at(0.05));
  ng.gain.setTargetAtTime(0, k.at(0.12), 0.17);
  const nf = k.bp(300, 1.1, ng);
  nf.frequency.setValueAtTime(300, k.at(0));
  nf.frequency.exponentialRampToValueAtTime(2600 * r, k.at(0.1));
  nf.frequency.exponentialRampToValueAtTime(800 * r, k.at(0.8));
  k.noise('pink', 0, 1, nf);
  // The roar: a growling saw climbing, chopped by a fast flutter so it burbles.
  const rg = k.gain(0, k.shaper(1.6, k.gain(1, k.out)));
  rg.gain.setValueAtTime(0, k.at(0));
  rg.gain.linearRampToValueAtTime(0.5, k.at(0.04));
  rg.gain.setTargetAtTime(0, k.at(0.15), 0.14);
  const chop = k.gain(0.7, rg);
  k.osc('square', 30 * r, 0, 1, k.gain(0.3, chop.gain));
  stretch(k, 0, 85 * r, 150 * r, 900, 2200, 1.5, 0.25, chop, 1);
}

/**
 * A tiny horn, "meep": two reedy notes a major third apart (A4 and C♯5, in the music's key) through
 * a nasal resonance, dipping a little as it lets go. The second variation honks twice.
 */
function horn(k: Kit, v: number): void {
  const meep = (t: number, len: number, level: number): void => {
    const g = k.gain(0, k.lp(2600, 0.8, k.out));
    g.gain.setValueAtTime(0, k.at(t));
    g.gain.linearRampToValueAtTime(level, k.at(t + 0.008));
    g.gain.setValueAtTime(level, k.at(t + len));
    g.gain.setTargetAtTime(0, k.at(t + len), 0.02);
    const bp = k.bp(1500, 1.6, g);
    for (const f of [midiToFreq(69), midiToFreq(73)]) {
      const o = k.osc('square', f, t, len + 0.1, bp);
      o.frequency.setTargetAtTime(f * 0.97, k.at(t + len - 0.01), 0.02);
    }
  };
  if (v % 2 === 0) meep(0, 0.13, 0.8);
  else {
    meep(0, 0.08, 0.7);
    meep(0.13, 0.11, 0.8);
  }
}

/** Grit: tiny bursts of band-passed noise, each at its own pitch, from one source and one filter. */
function grains(k: Kit, t: number, spread: number, count: number, lo: number, hi: number, level: number): void {
  const times: number[] = [];
  for (let i = 0; i < count; i++) times.push(t + k.r(0, spread));
  times.sort((a, b) => a - b);
  const g = k.gain(0, k.out);
  const bp = k.bp(lo, 2, g);
  for (const at of times) {
    bp.frequency.setValueAtTime(k.r(lo, hi), k.at(at));
    k.perc(g.gain, at, level * k.r(0.35, 1), 0.0005, k.r(0.002, 0.005));
  }
  k.noise('white', t, spread + 0.05, bp);
}

// ---------------------------------------------------------------------------------------------
// The tyres on each surface (the simulation's footsteps: about four to six a second at speed, so
// each is a soft swell that blends with the next into a texture rather than a beat)

/** Asphalt: a soft roll of road noise; every other variation catches a seam. */
function stepGround(k: Kit, v: number): void {
  const r = k.r(0.9, 1.1);
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.6, k.at(0.04));
  g.gain.setTargetAtTime(0, k.at(0.06), 0.04);
  k.noise('pink', 0, 0.22, k.lp(900 * r, 0.7, k.hp(120, 0.7, g)));
  if (v % 2 === 0) {
    const s = k.gain(0, k.out);
    k.perc(s.gain, 0.02, 0.25, 0.001, 0.004);
    k.noise('white', 0.02, 0.05, k.bp(1200 * r, 1.2, s));
  }
}

/** Gravel on a roof: a crunch of grit under the tyre. */
function stepRoof(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const b = k.gain(0, k.out);
  b.gain.setValueAtTime(0, k.at(0));
  b.gain.linearRampToValueAtTime(0.3, k.at(0.02));
  b.gain.setTargetAtTime(0, k.at(0.03), 0.035);
  k.noise('white', 0, 0.2, k.bp(900 * r, 1, b));
  // The crunch as the tyre lands on the stones, then the grit settling.
  const c = k.gain(0, k.out);
  k.perc(c.gain, 0.012, 0.55, 0.0005, 0.006);
  k.noise('white', 0.012, 0.05, k.bp(3200 * r, 1.2, c));
  grains(k, 0, 0.12, 10 + Math.floor(k.r(0, 5)), 1800, 5500, 0.4);
}

/** Dirt and grass: a softer crunch with a brush of blades. */
function stepTerrain(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const c = k.gain(0, k.out);
  c.gain.setValueAtTime(0, k.at(0));
  c.gain.linearRampToValueAtTime(0.5, k.at(0.03));
  c.gain.setTargetAtTime(0, k.at(0.04), 0.035);
  k.noise('pink', 0, 0.2, k.lp(1600 * r, 0.7, k.hp(100, 0.7, c)));
  grains(k, 0.01, 0.1, 5, 1200, 3000, 0.25);
  const s = k.gain(0, k.out);
  s.gain.setValueAtTime(0, k.at(0));
  s.gain.linearRampToValueAtTime(0.06, k.at(0.04));
  s.gain.setTargetAtTime(0, k.at(0.05), 0.04);
  k.noise('white', 0, 0.2, k.bp(3500, 0.8, s));
}

/** Shallow water: spray off the tyre and a few drops. */
function stepWater(k: Kit): void {
  const r = k.r(0.9, 1.1);
  const s = k.gain(0, k.out);
  s.gain.setValueAtTime(0, k.at(0));
  s.gain.linearRampToValueAtTime(0.6, k.at(0.03));
  s.gain.setTargetAtTime(0, k.at(0.04), 0.06);
  k.noise('white', 0, 0.32, k.bp(2400 * r, 0.7, s));
  droplets(k, 0.03, 0.15, 3, 650 * r, 1100 * r, 0.15);
}

/** Driving up a wall: rubber scrubbing concrete, with a faint squeak. */
function stepWall(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.55, k.at(0.03));
  g.gain.setTargetAtTime(0, k.at(0.05), 0.035);
  k.noise('white', 0, 0.2, k.bp(800 * r, 1.2, g));
  squeak(k, 0.02, 1100 * r, 0.12, 0.06);
}

/** Planks (a deck, a bridge): a soft hollow "dunk" with a woody knock. */
function stepWood(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 170 * r, 120 * r, 0.03, 0.6, 0.025, 1.3);
  const kn = k.gain(0, k.out);
  k.perc(kn.gain, 0, 0.35, 0.002, 0.018);
  k.noise('white', 0, 0.1, k.bp(520 * r, 4, kn));
}

// ---------------------------------------------------------------------------------------------
// Trees, which are driven through

/** Into a crown, or out of it: a whump of air, and then nothing but leaves. */
function leafBurst(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 130 * r, 64 * r, 0.07, 0.4, 0.045, 1.3);
  swish(k, 0, 1200 * r, 3600 * r, 0.26, 0.8, 0.5, 0.025, 'white');
  rustle(k, 0, 0.5, 0.85, 120, 1.5);
}

/** A handful of leaves going by. */
function leafRustle(k: Kit): void {
  const r = k.r(0.9, 1.1);
  swish(k, 0, 2200 * r, 4600 * r, 0.12, 0.9, 0.3, 0.02, 'white');
  rustle(k, 0, 0.2, 0.9, 95, 1.1);
}

/** Against its trunk: a hollow "tonk", as if there were nothing in it, and all of the crown shaking. */
function treeKnock(k: Kit): void {
  const r = k.r(0.93, 1.07);
  thud(k, 0, 215 * r, 148 * r, 0.02, 0.9, 0.035, 1.6);
  for (const [f, level, decay] of [[610, 0.7, 0.022], [1180, 0.4, 0.014]] as const) {
    const g = k.gain(0, k.out);
    k.perc(g.gain, 0, level, 0.001, decay);
    k.noise('white', 0, 0.16, k.bp(f * r, 7, g));
  }
  const tonk = k.gain(0, k.out);
  k.perc(tonk.gain, 0, 0.4, 0.001, 0.05);
  k.osc('sine', 372 * r, 0, 0.3, tonk);
  rustle(k, 0.08, 0.85, 0.36, 70, 1.2);
}

// ---------------------------------------------------------------------------------------------
// Landings, walls, knocks

/** A light landing: a bump, a short wobble of the springs, a squeak. */
function landLight(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 120 * r, 55 * r, 0.08, 0.9, 0.045, 1.5);
  const b = k.gain(0, k.out);
  k.perc(b.gain, 0, 0.4, 0.002, 0.03);
  k.noise('brown', 0, 0.2, k.lp(600, 0.7, b));
  boing(k, 0.01, 150 * r, 0.3, 0.22, 16);
  squeak(k, 0.03, 1700 * r, 0.1, 0.07);
}

/** A heavy landing: a deep thud, the chassis clanking, the springs going "boyoyoing". */
function landHeavy(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 105 * r, 40 * r, 0.15, 1, 0.085, 2);
  const body = k.gain(0, k.out);
  k.perc(body.gain, 0, 0.5, 0.002, 0.12);
  k.osc('sine', 70 * r, 0, 0.6, body);
  clank(k, 0.005, 380 * r, 0.35);
  boing(k, 0.02, 95 * r, 0.55, 0.4, 11);
  squeak(k, 0.06, 1500 * r, 0.12, 0.1);
}

/** The grind of metal dragged along: noise chopped by a fast wobble. */
function scrape(k: Kit, t: number, dur: number, f: number, level: number, r: number): void {
  const sg = k.gain(0, k.out);
  sg.gain.setValueAtTime(0, k.at(t));
  sg.gain.linearRampToValueAtTime(level, k.at(t + 0.04));
  sg.gain.setTargetAtTime(0, k.at(t + dur * 0.6), dur * 0.15);
  const chop = k.gain(0.5, sg);
  k.osc('square', 23 * r, t, dur, k.gain(0.5, chop.gain));
  k.noise('white', t, dur, k.bp(f * r, 1.5, chop));
}

/** A hard landing turned into a tumble: the car bonks over three times and skids. */
function roll(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const levels = [0.8, 0.6, 0.42];
  const times = [0, 0.17, 0.35];
  for (let i = 0; i < 3; i++) {
    const t = times[i] * k.r(0.95, 1.05);
    thud(k, t, 115 * r, 55 * r, 0.06, levels[i], 0.04, 1.6);
    clank(k, t, 330 * r * k.r(0.95, 1.05), levels[i] * 0.4);
  }
  scrape(k, 0.1, 0.65, 1500, 0.22, r);
}

/** The car settles on a roof edge: a small bounce on its springs and a squeak. */
function perch(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 140 * r, 70 * r, 0.05, 0.7, 0.03, 1.3);
  boing(k, 0.01, 180 * r, 0.22, 0.18, 17);
  squeak(k, 0.02, 1800 * r, 0.08, 0.06);
}

/** The tyres catching on a wall: a thump, a chirp as they bite, a scrub. */
function wallrunStart(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 130 * r, 75 * r, 0.03, 0.6, 0.025, 1.3);
  chirp(k, 0.01, 980 * r, 0.6, 0.2);
  swish(k, 0.02, 700, 1100, 0.2, 1, 0.25, 0.1);
}

function wallrunEnd(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 120 * r, 70 * r, 0.04, 0.6, 0.03, 1.4);
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 0.3, 0.003, 0.04);
  const f = k.bp(1200 * r, 1.2, g);
  k.sweep(f.frequency, 0, 1200 * r, 600 * r, 0.1);
  k.noise('white', 0, 0.3, f);
  swish(k, 0.02, 900, 600, 0.18, 1, 0.18, 0.06);
}

/** Pushing off a wall: a spring's boing, a chirp, the air. */
function wallJump(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 145 * r, 60 * r, 0.05, 0.7, 0.035, 1.6);
  boing(k, 0.005, 125 * r, 0.6, 0.3, 14);
  chirp(k, 0, 1100 * r, 0.3, 0.12);
  swish(k, 0, 500 * r, 2200 * r, 0.28, 1.4, 0.45, 0.12);
}

/** A head-on knock, cartoon style: a hollow "BONK", bits of the car tinkling, a grind. */
function stumble(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 300 * r, 150 * r, 0.08, 0.9, 0.09, 1.8);
  clank(k, 0, 340 * r, 0.6, 1.6);
  const b = k.gain(0, k.out);
  k.perc(b.gain, 0, 0.45, 0.002, 0.05);
  k.noise('brown', 0, 0.3, k.lp(700, 0.7, b));
  for (let i = 0; i < 6; i++) {
    const t = k.r(0.06, 0.42);
    const g = k.gain(0, k.out);
    k.perc(g.gain, t, k.r(0.08, 0.2), 0.0005, k.r(0.01, 0.03));
    k.osc('sine', k.r(2500, 5000), t, 0.25, g);
  }
  scrape(k, 0.02, 0.5, 1300, 0.3, r);
}

function diveStart(k: Kit): void {
  const g = k.gain(0, k.lp(4000, 0.7, k.out));
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.65, k.at(0.35));
  g.gain.setTargetAtTime(0, k.at(0.4), 0.18);
  const f = k.bp(300, 0.9, g);
  k.sweep(f.frequency, 0, 300 * k.r(0.9, 1.1), 1400 * k.r(0.9, 1.1), 0.5);
  k.noise('pink', 0, 1, f);
}

/** A pass-by: a band of noise falling in pitch (the Doppler drop) and crossing the stereo field. */
function whoosh(k: Kit, v: number): void {
  const r = k.r(0.9, 1.1);
  const dir = v % 2 === 0 ? 1 : -1;
  const p = k.pan(-0.8 * dir, k.out);
  if ('pan' in p) p.pan.linearRampToValueAtTime(0.8 * dir, k.at(0.5));
  const env = (g: GainNode, level: number): void => {
    g.gain.setValueAtTime(0, k.at(0));
    g.gain.linearRampToValueAtTime(level, k.at(0.22));
    g.gain.setTargetAtTime(0, k.at(0.26), 0.12);
  };
  const g = k.gain(0, p);
  env(g, 1);
  const f = k.bp(2800 * r, 1.6, g);
  k.sweep(f.frequency, 0, 2800 * r, 550 * r, 0.55);
  k.noise('pink', 0, 0.85, f);
  const g2 = k.gain(0, p);
  env(g2, 0.35);
  const f2 = k.bp(1600 * r, 6, g2);
  k.sweep(f2.frequency, 0, 1600 * r, 420 * r, 0.55);
  k.noise('white', 0, 0.85, f2);
}

function slingFire(k: Kit): void {
  const r = k.r(0.95, 1.05);
  thud(k, 0, 100 * r, 60 * r, 0.05, 0.8, 0.05, 1.5);
  // The stretch: a low string rising as it loads.
  const sg = k.gain(0, k.shaper(1.5, k.gain(1, k.out)));
  sg.gain.setValueAtTime(0, k.at(0.02));
  sg.gain.linearRampToValueAtTime(0.5, k.at(0.09));
  sg.gain.setValueAtTime(0.5, k.at(0.5));
  sg.gain.setTargetAtTime(0, k.at(0.52), 0.06);
  const sf = k.lp(400, 3, sg);
  k.sweep(sf.frequency, 0.02, 400, 900, 0.5);
  const s = k.osc('sawtooth', 52 * r, 0.02, 0.73, sf);
  k.sweep(s.frequency, 0.02, 52 * r, 80 * r, 0.5);
  k.osc('sine', 9, 0.02, 0.73, k.gain(2, s.frequency));
  // The creak: grainy noise chopped by a fast square.
  const cg = k.gain(0, k.out);
  cg.gain.setValueAtTime(0, k.at(0.02));
  cg.gain.linearRampToValueAtTime(0.28, k.at(0.12));
  cg.gain.setTargetAtTime(0, k.at(0.5), 0.06);
  const chop = k.gain(0.5, cg);
  k.osc('square', 26 * r, 0.02, 0.7, k.gain(0.5, chop.gain));
  k.noise('white', 0.02, 0.7, k.bp(420 * r, 8, chop));
}

function slingLaunch(k: Kit, v: number): void {
  const r = k.r(0.95, 1.05);
  thud(k, 0, 95 * r, 38 * r, 0.35, 1, 0.12, 1.6);
  const tw = k.gain(0, k.shaper(1.4, k.gain(1, k.out)));
  k.perc(tw.gain, 0, 0.45, 0.004, 0.17);
  const w = k.osc('sawtooth', 73 * r, 0, 1, k.lp(900, 2, tw));
  const depth = k.gain(0, w.frequency);
  depth.gain.setValueAtTime(6, k.at(0));
  depth.gain.setTargetAtTime(0, k.at(0.02), 0.15);
  k.osc('sine', 16, 0, 1, depth);
  // The whoosh, crossing the stereo field.
  const dir = v % 2 === 0 ? 1 : -1;
  const p = k.pan(-0.6 * dir, k.out);
  if ('pan' in p) p.pan.linearRampToValueAtTime(0.6 * dir, k.at(0.6));
  const ng = k.gain(0, p);
  ng.gain.setValueAtTime(0, k.at(0));
  ng.gain.linearRampToValueAtTime(0.9, k.at(0.12));
  ng.gain.setTargetAtTime(0, k.at(0.16), 0.22);
  const nf = k.bp(350, 1.4, ng);
  nf.frequency.setValueAtTime(350, k.at(0));
  nf.frequency.exponentialRampToValueAtTime(2600, k.at(0.18));
  nf.frequency.exponentialRampToValueAtTime(700, k.at(0.9));
  k.noise('pink', 0, 1.1, nf);
}

function splashBig(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 90 * r, 48 * r, 0.12, 0.6, 0.06, 1.4);
  const s = k.gain(0, k.out);
  k.perc(s.gain, 0, 1, 0.008, 0.12);
  k.noise('white', 0, 0.9, k.bp(1800 * r, 0.7, s));
  const sp = k.gain(0, k.out);
  k.perc(sp.gain, 0, 0.12, 0.01, 0.2);
  k.noise('white', 0, 0.9, k.bp(6500, 0.6, sp));
  droplets(k, 0.08, 0.6, 6, 400, 700, 0.15);
}

function splashSmall(k: Kit): void {
  const r = k.r(0.9, 1.1);
  const s = k.gain(0, k.out);
  k.perc(s.gain, 0, 0.6, 0.004, 0.05);
  k.noise('white', 0, 0.4, k.bp(2200 * r, 0.9, s));
  droplets(k, 0.1, 0.5, 4, 900, 1200, 0.12);
}

// ---------------------------------------------------------------------------------------------
// Modes

function ringWhoosh(k: Kit): void {
  const r = k.r(0.95, 1.05);
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.8, k.at(0.08));
  g.gain.setTargetAtTime(0, k.at(0.1), 0.1);
  const f = k.bp(1200 * r, 1.2, g);
  f.frequency.setValueAtTime(1200 * r, k.at(0));
  f.frequency.exponentialRampToValueAtTime(4000 * r, k.at(0.08));
  f.frequency.exponentialRampToValueAtTime(1500 * r, k.at(0.45));
  k.noise('pink', 0, 0.55, f);
  const sh = k.gain(0, k.out);
  k.perc(sh.gain, 0, 0.07, 0.03, 0.08);
  k.noise('white', 0, 0.4, k.hp(6000, 0.7, sh));
}

/** "Go": a rising whoosh into a bright tonic stab. */
function challengeGo(k: Kit): void {
  swish(k, 0, 300, 3000, 0.35, 1.2, 0.5, 0.3);
  const chord = [62, 69, 74, 78];
  for (let i = 0; i < chord.length; i++) brassNote(k, 0.32, chord[i], 0.3, 0.32, k.out);
  thud(k, 0.32, 140, 60, 0.05, 0.7, 0.04, 1.5);
}

/** [time (s), MIDI, length (s), velocity] */
type Score = readonly (readonly [number, number, number, number])[];

function play(k: Kit, score: Score, dest: AudioNode): void {
  for (let i = 0; i < score.length; i++) {
    const [t, m, d, v] = score[i];
    brassNote(k, t, m, d, v, dest);
  }
}

/** A shimmer of bells up the tonic chord. */
function sparkle(k: Kit, t: number, notes: readonly number[], gap: number, vel: number, dest: AudioNode): void {
  for (let i = 0; i < notes.length; i++) bellNote(k, t + i * gap, notes[i], vel, dest, 1.4);
}

function timpani(k: Kit, t: number, level: number): void {
  thud(k, t, 82, 72, 0.1, level, 0.25, 1.3);
}

function fanfareGold(k: Kit): void {
  const lead = k.pan(0.1, k.out);
  const chord = k.pan(-0.15, k.out);
  play(k, [[0, 69, 0.08, 0.75], [0.1, 69, 0.08, 0.75], [0.2, 69, 0.08, 0.8], [0.3, 74, 0.42, 1], [0.8, 78, 0.12, 0.85], [0.95, 81, 0.12, 0.9], [1.1, 86, 1.3, 1]], lead);
  play(k, [[0.3, 62, 0.42, 0.45], [0.3, 66, 0.42, 0.45], [0.3, 69, 0.42, 0.45], [1.1, 62, 1.3, 0.5], [1.1, 66, 1.3, 0.5], [1.1, 69, 1.3, 0.5], [1.1, 74, 1.3, 0.5]], chord);
  timpani(k, 0.3, 0.7);
  timpani(k, 1.1, 0.9);
  sparkle(k, 1.1, [86, 90, 93, 98], 0.08, 0.35, k.out);
  const sh = k.gain(0, k.out);
  k.perc(sh.gain, 1.1, 0.12, 0.004, 0.6);
  k.noise('white', 1.1, 1.7, k.hp(6000, 0.7, sh));
}

function fanfareSilver(k: Kit): void {
  const lead = k.pan(0.1, k.out);
  const chord = k.pan(-0.15, k.out);
  play(k, [[0, 69, 0.08, 0.75], [0.1, 69, 0.08, 0.75], [0.2, 69, 0.08, 0.8], [0.3, 74, 0.42, 1], [0.8, 81, 1.0, 0.95]], lead);
  play(k, [[0.3, 62, 0.42, 0.45], [0.3, 66, 0.42, 0.45], [0.3, 69, 0.42, 0.45], [0.8, 62, 1.0, 0.5], [0.8, 66, 1.0, 0.5], [0.8, 69, 1.0, 0.5]], chord);
  timpani(k, 0.3, 0.6);
  timpani(k, 0.8, 0.75);
  sparkle(k, 0.8, [81, 86, 90], 0.08, 0.25, k.out);
}

function fanfareBronze(k: Kit): void {
  const lead = k.pan(0.1, k.out);
  const chord = k.pan(-0.15, k.out);
  play(k, [[0, 69, 0.14, 0.8], [0.18, 74, 0.8, 0.95]], lead);
  play(k, [[0.18, 62, 0.8, 0.42], [0.18, 66, 0.8, 0.42], [0.18, 69, 0.8, 0.42]], chord);
  timpani(k, 0.18, 0.6);
}

/** No medal: a gentle, finished-sounding fall to the tonic. */
function fanfareDone(k: Kit): void {
  const notes = [81, 78, 74];
  for (let i = 0; i < notes.length; i++) bellNote(k, i * 0.18, notes[i], 0.7, k.out, 1.2);
  play(k, [[0.36, 62, 0.9, 0.25], [0.36, 66, 0.9, 0.25], [0.36, 69, 0.9, 0.25], [0.36, 73, 0.9, 0.2]], k.out);
}

const R = (duration: number, variants: number, build: (k: Kit, v: number) => void, channels: 1 | 2 = 1): SoundRecipe => ({
  duration,
  channels,
  variants,
  build,
});

/** Every effect's recipe, keyed like the mix table. */
export const SFX_RECIPES: Readonly<Record<SfxId, SoundRecipe>> = {
  uiTap: R(0.08, 2, uiTap),
  uiOpen: R(0.3, 1, (k) => uiSwish(k, true)),
  uiClose: R(0.3, 1, (k) => uiSwish(k, false)),
  uiBack: R(0.1, 1, uiBack),
  uiToggle: R(0.14, 1, uiToggle),

  thwip: R(0.3, 4, thwip),
  attach: R(0.42, 3, attach),
  attachWood: R(0.4, 2, attachWood),
  release: R(0.16, 3, release),
  fizzle: R(0.36, 3, fizzle),
  zip: R(0.4, 3, zip),
  strain: R(0.6, 3, strain),
  swoop: R(1.05, 4, swoop, 2),

  hop: R(0.55, 2, hop),
  driftChirp: R(0.34, 2, driftChirp),
  driftCharge: R(0.45, 1, driftCharge),
  driftRelease: R(0.3, 2, driftRelease),
  boostFire: R(0.9, 2, boostFire),
  horn: R(0.34, 2, horn),

  stepGround: R(0.22, 4, stepGround),
  stepRoof: R(0.22, 4, stepRoof),
  stepTerrain: R(0.22, 4, stepTerrain),
  stepWater: R(0.32, 4, stepWater),
  stepWall: R(0.22, 4, stepWall),
  stepWood: R(0.2, 4, stepWood),
  landLight: R(0.42, 3, landLight),
  landHeavy: R(0.65, 3, landHeavy),
  roll: R(0.85, 2, roll),
  perch: R(0.32, 2, perch),

  leafBurst: R(0.62, 3, leafBurst),
  leafRustle: R(0.3, 5, leafRustle),
  treeKnock: R(1.02, 2, treeKnock),

  wallrunStart: R(0.45, 2, wallrunStart),
  wallrunEnd: R(0.34, 2, wallrunEnd),
  wallJump: R(0.6, 2, wallJump),
  stumble: R(0.7, 2, stumble),
  diveStart: R(0.92, 2, diveStart),
  whoosh: R(0.82, 4, whoosh, 2),
  slingFire: R(0.78, 2, slingFire),
  slingLaunch: R(1.05, 2, slingLaunch, 2),
  splashBig: R(0.9, 2, splashBig),
  splashSmall: R(0.62, 3, splashSmall),

  ringWhoosh: R(0.6, 2, ringWhoosh),
  challengeGo: R(1.0, 1, challengeGo, 2),
  fanfareGold: R(2.9, 1, fanfareGold, 2),
  fanfareSilver: R(2.3, 1, fanfareSilver, 2),
  fanfareBronze: R(1.5, 1, fanfareBronze, 2),
  fanfareDone: R(1.7, 1, fanfareDone, 2),
};
