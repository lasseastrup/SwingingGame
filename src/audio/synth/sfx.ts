/**
 * Every one-shot effect (DESIGN §13.1) as a synthesis recipe: filtered noise, swept oscillators and
 * envelopes, with a few random variations each. Rendered once at start-up (see `bank.ts`) and
 * normalised, so levels live in the mix table, not here. Musical effects use the key: UI blips sit
 * on A and E, the fanfares are in D major.
 */
import type { SfxId } from '../mix';
import { midiToFreq } from '../theory';
import { bellNote, brassNote } from './instruments';
import type { Kit, SoundRecipe } from './kit';

// ---------------------------------------------------------------------------------------------
// Shared pieces

/** A short burst of cloth: a few quick puffs of bright noise. */
function rustle(k: Kit, t: number, count: number, spread: number, level: number): void {
  const g = k.gain(0, k.out);
  for (let i = 0; i < count; i++) {
    const at = t + (i / count) * spread + k.r(0, spread / count / 2);
    k.perc(g.gain, at, level * k.r(0.6, 1), 0.002, k.r(0.008, 0.016));
  }
  k.noise('white', t, spread + 0.1, k.bp(3200 * k.r(0.85, 1.15), 0.7, g));
}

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
// Lines

/** "Thwip": a burst of air through a falling band-pass, a quick falling tone, a little body. */
function thwip(k: Kit): void {
  const r = k.r(0.88, 1.12);
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 1, 0.004, 0.035 * k.r(0.9, 1.15));
  const bp = k.bp(5200 * r, 1.6, k.hp(500, 0.7, g));
  k.sweep(bp.frequency, 0, 5200 * r, 1300 * r, 0.1);
  k.noise('white', 0, 0.24, bp);
  const tg = k.gain(0, k.out);
  k.perc(tg.gain, 0.002, 0.3, 0.003, 0.025);
  const o = k.osc('triangle', 2400 * r, 0.002, 0.15, tg);
  k.sweep(o.frequency, 0.002, 2400 * r, 520 * r, 0.075);
  const lg = k.gain(0, k.out);
  k.perc(lg.gain, 0, 0.18, 0.003, 0.02);
  const lo = k.osc('sine', 260, 0, 0.12, lg);
  k.sweep(lo.frequency, 0, 260, 120, 0.06);
}

/** A tight thunk, a click and a knock: the line biting. */
function attachHit(k: Kit, r: number, wood: boolean): void {
  thud(k, 0, 170 * r, 62 * r, 0.07, 1, 0.045, 1.8);
  const cg = k.gain(0, k.out);
  k.perc(cg.gain, 0, 0.35, 0.0005, 0.004);
  k.noise('white', 0, 0.03, k.lp(3500, 0.7, cg));
  const kg = k.gain(0, k.out);
  k.perc(kg.gain, 0, wood ? 0.6 : 0.3, 0.001, wood ? 0.03 : 0.02);
  k.noise('white', 0, 0.12, k.bp((wood ? 720 : 900) * r, wood ? 5 : 3, kg));
  if (wood) {
    const tg = k.gain(0, k.out);
    k.perc(tg.gain, 0, 0.3, 0.001, 0.025);
    k.osc('sine', 330 * r, 0, 0.15, tg);
  }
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

function attach(k: Kit): void {
  const r = k.r(0.92, 1.08);
  attachHit(k, r, false);
  twang(k, 0.008, 118 * r, 0.32, 0.11);
}

function attachWood(k: Kit): void {
  const r = k.r(0.92, 1.08);
  attachHit(k, r, true);
  twang(k, 0.01, 125 * r, 0.16, 0.08);
}

/** A soft snap. */
function release(k: Kit): void {
  const r = k.r(0.9, 1.1);
  const g = k.gain(0, k.out);
  k.perc(g.gain, 0, 0.8, 0.001, 0.009);
  k.noise('white', 0, 0.06, k.bp(2800 * r, 1.2, g));
  const tg = k.gain(0, k.out);
  k.perc(tg.gain, 0, 0.18, 0.001, 0.01);
  const o = k.osc('sine', 1400 * r, 0, 0.05, tg);
  k.sweep(o.frequency, 0, 1400 * r, 900 * r, 0.02);
  const lg = k.gain(0, k.out);
  k.perc(lg.gain, 0, 0.2, 0.002, 0.012);
  k.osc('sine', 190, 0, 0.06, lg);
}

/** A dry puff: nothing to hold on to. */
function fizzle(k: Kit): void {
  const r = k.r(0.9, 1.1);
  // A high-pass under it: low-passed noise this short would carry a little DC.
  const g = k.gain(0, k.hp(90, 0.7, k.out));
  k.perc(g.gain, 0, 0.85, 0.006, 0.04);
  const f = k.lp(1400 * r, 0.8, g);
  k.sweep(f.frequency, 0, 1400 * r, 320, 0.13);
  k.noise('pink', 0, 0.22, f);
  const pg = k.gain(0, k.out);
  k.perc(pg.gain, 0, 0.12, 0.002, 0.015);
  k.noise('white', 0, 0.06, k.bp(3200, 0.8, pg));
}

/** A rising zing: a resonant saw and a band of noise sweeping up together. */
function zip(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const env = (g: GainNode, level: number): void => {
    g.gain.setValueAtTime(0, k.at(0));
    g.gain.linearRampToValueAtTime(level, k.at(0.015));
    g.gain.setValueAtTime(level, k.at(0.19));
    g.gain.setTargetAtTime(0, k.at(0.2), 0.04);
  };
  const g = k.gain(0, k.out);
  env(g, 0.45);
  const f = k.bp(560 * r, 4, g);
  k.sweep(f.frequency, 0, 560 * r, 3200 * r, 0.2);
  const o = k.osc('sawtooth', 280 * r, 0, 0.38, f);
  k.sweep(o.frequency, 0, 280 * r, 1600 * r, 0.2);
  const ng = k.gain(0, k.out);
  env(ng, 0.35);
  const nf = k.bp(900, 2, ng);
  k.sweep(nf.frequency, 0, 900, 5200, 0.22);
  k.noise('white', 0, 0.38, nf);
  const sg = k.gain(0, k.out);
  env(sg, 0.25);
  const so = k.osc('sine', 140 * r, 0, 0.38, sg);
  k.sweep(so.frequency, 0, 140 * r, 500 * r, 0.2);
}

// ---------------------------------------------------------------------------------------------
// Feet, landings, walls

function stepGround(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const out = k.lp(6500, 0.7, k.out);
  const heel = k.gain(0, k.shaper(1.3, out));
  k.perc(heel.gain, 0, 0.6, 0.001, 0.018);
  const o = k.osc('sine', 95 * r, 0, 0.1, heel);
  k.sweep(o.frequency, 0, 95 * r, 60 * r, 0.03);
  const tr = k.gain(0, out);
  k.perc(tr.gain, 0, 0.75, 0.001, 0.011);
  k.noise('white', 0, 0.06, k.bp(1700 * r, 1.1, tr));
  const sc = k.gain(0, out);
  sc.gain.setValueAtTime(0, k.at(0.01));
  sc.gain.linearRampToValueAtTime(0.14 * k.r(0.6, 1.2), k.at(0.02));
  sc.gain.setTargetAtTime(0, k.at(0.02), 0.03);
  k.noise('white', 0.01, 0.17, k.lp(2600, 0.7, sc));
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

function stepRoof(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const th = k.gain(0, k.out);
  k.perc(th.gain, 0, 0.45, 0.001, 0.02);
  const o = k.osc('sine', 110 * r, 0, 0.1, th);
  k.sweep(o.frequency, 0, 110 * r, 70 * r, 0.03);
  grains(k, 0, 0.06, 6 + Math.floor(k.r(0, 4)), 2500, 6000, 0.55);
}

function stepTerrain(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const c = k.gain(0, k.out);
  k.perc(c.gain, 0, 0.55, 0.004, 0.028);
  k.noise('white', 0, 0.2, k.lp(2400 * r, 0.7, c));
  grains(k, 0.002, 0.05, 4, 1500, 3500, 0.3);
  const th = k.gain(0, k.out);
  k.perc(th.gain, 0, 0.35, 0.002, 0.02);
  k.osc('sine', 85 * r, 0, 0.1, th);
}

function stepWater(k: Kit): void {
  const r = k.r(0.9, 1.1);
  const s = k.gain(0, k.out);
  k.perc(s.gain, 0, 0.75, 0.005, 0.05);
  k.noise('white', 0, 0.3, k.bp(1400 * r, 0.9, s));
  const sp = k.gain(0, k.out);
  k.perc(sp.gain, 0, 0.08, 0.003, 0.07);
  k.noise('white', 0, 0.3, k.bp(6000, 0.7, sp));
  droplets(k, 0.015, 0.05, 2, 650 * r, 900 * r, 0.16);
  const pl = k.gain(0, k.out);
  k.perc(pl.gain, 0, 0.25, 0.002, 0.025);
  const o = k.osc('sine', 240 * r, 0, 0.12, pl);
  k.sweep(o.frequency, 0, 240 * r, 120 * r, 0.04);
}

function stepWall(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 135 * r, 80 * r, 0.025, 0.6, 0.02, 1.3);
  const c = k.gain(0, k.out);
  k.perc(c.gain, 0, 0.45, 0.0005, 0.006);
  k.noise('white', 0, 0.04, k.bp(2400 * r, 1.5, c));
}

function stepWood(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const kn = k.gain(0, k.out);
  k.perc(kn.gain, 0, 0.85, 0.0005, 0.016);
  k.noise('white', 0, 0.08, k.bp(650 * r, 5, kn));
  const t1 = k.gain(0, k.out);
  k.perc(t1.gain, 0, 0.45, 0.001, 0.022);
  k.osc('sine', 235 * r, 0, 0.15, t1);
  const t2 = k.gain(0, k.out);
  k.perc(t2.gain, 0, 0.15, 0.001, 0.012);
  k.osc('sine', 470 * r, 0, 0.1, t2);
}

function landLight(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 125 * r, 55 * r, 0.08, 0.85, 0.045, 1.4);
  const b = k.gain(0, k.out);
  k.perc(b.gain, 0, 0.45, 0.002, 0.03);
  k.noise('brown', 0, 0.2, k.lp(600, 0.7, b));
  rustle(k, 0, 3, 0.09, 0.12);
}

function landHeavy(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 105 * r, 40 * r, 0.15, 1, 0.085, 2);
  const body = k.gain(0, k.out);
  k.perc(body.gain, 0, 0.5, 0.002, 0.12);
  k.osc('sine', 70 * r, 0, 0.6, body);
  const n = k.gain(0, k.out);
  k.perc(n.gain, 0, 0.6, 0.002, 0.06);
  k.noise('white', 0, 0.4, k.lp(900, 0.7, n));
  const d = k.gain(0, k.out);
  k.perc(d.gain, 0.01, 0.22, 0.003, 0.1);
  k.noise('white', 0.01, 0.5, k.bp(1800, 1, d));
  rustle(k, 0.02, 4, 0.25, 0.1);
}

function roll(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const levels = [0.75, 0.55, 0.38];
  const times = [0, 0.17, 0.35];
  for (let i = 0; i < 3; i++) thud(k, times[i] * k.r(0.95, 1.05), 115 * r, 55 * r, 0.06, levels[i], 0.04, 1.5);
  // Cloth: a sustained rustle with a wobble.
  const rg = k.gain(0, k.out);
  rg.gain.setValueAtTime(0, k.at(0));
  rg.gain.linearRampToValueAtTime(0.18, k.at(0.06));
  rg.gain.setValueAtTime(0.18, k.at(0.45));
  rg.gain.setTargetAtTime(0, k.at(0.5), 0.1);
  const wob = k.gain(0.1, rg.gain);
  k.osc('sine', 11, 0, 0.85, wob);
  k.noise('white', 0, 0.85, k.bp(2500, 0.6, rg));
  const sc = k.gain(0, k.out);
  sc.gain.setValueAtTime(0, k.at(0.1));
  sc.gain.linearRampToValueAtTime(0.2, k.at(0.15));
  sc.gain.setTargetAtTime(0, k.at(0.45), 0.06);
  const f = k.lp(2200, 0.7, sc);
  k.sweep(f.frequency, 0.1, 2200, 600, 0.35);
  k.noise('white', 0.1, 0.75, f);
}

function perch(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 140 * r, 70 * r, 0.05, 0.7, 0.03, 1.3);
  rustle(k, 0.005, 2, 0.06, 0.1);
  const sc = k.gain(0, k.out);
  k.perc(sc.gain, 0.01, 0.12, 0.004, 0.03);
  k.noise('white', 0.01, 0.2, k.bp(1600, 1, sc));
}

function wallrunStart(k: Kit): void {
  const r = k.r(0.92, 1.08);
  const g = k.gain(0, k.out);
  g.gain.setValueAtTime(0, k.at(0));
  g.gain.linearRampToValueAtTime(0.55, k.at(0.03));
  g.gain.setTargetAtTime(0, k.at(0.05), 0.07);
  const f = k.bp(700 * r, 1.2, g);
  k.sweep(f.frequency, 0, 700 * r, 2600 * r, 0.18);
  k.noise('white', 0, 0.42, f);
  thud(k, 0, 130 * r, 75 * r, 0.03, 0.6, 0.025, 1.3);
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

function wallJump(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 145 * r, 60 * r, 0.05, 0.85, 0.035, 1.6);
  const sc = k.gain(0, k.out);
  k.perc(sc.gain, 0, 0.3, 0.001, 0.02);
  k.noise('white', 0, 0.1, k.bp(1500 * r, 1.5, sc));
  swish(k, 0, 500 * r, 2200 * r, 0.28, 1.4, 0.55, 0.12);
}

function stumble(k: Kit): void {
  const r = k.r(0.92, 1.08);
  thud(k, 0, 88 * r, 42 * r, 0.1, 1, 0.07, 1.8);
  const b = k.gain(0, k.out);
  k.perc(b.gain, 0, 0.5, 0.002, 0.05);
  k.noise('brown', 0, 0.3, k.lp(700, 0.7, b));
  // A scrape, chopped by a fast wobble so it grinds.
  const sg = k.gain(0, k.out);
  sg.gain.setValueAtTime(0, k.at(0.02));
  sg.gain.linearRampToValueAtTime(0.35, k.at(0.06));
  sg.gain.setTargetAtTime(0, k.at(0.3), 0.08);
  const chop = k.gain(0.5, sg);
  k.osc('square', 23 * r, 0.02, 0.58, k.gain(0.5, chop.gain));
  k.noise('white', 0.02, 0.58, k.bp(1300 * r, 1.5, chop));
  rustle(k, 0.01, 3, 0.2, 0.12);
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

  thwip: R(0.24, 4, thwip),
  attach: R(0.48, 3, attach),
  attachWood: R(0.42, 2, attachWood),
  release: R(0.12, 3, release),
  fizzle: R(0.24, 3, fizzle),
  zip: R(0.4, 3, zip),

  stepGround: R(0.2, 4, stepGround),
  stepRoof: R(0.2, 4, stepRoof),
  stepTerrain: R(0.2, 4, stepTerrain),
  stepWater: R(0.32, 4, stepWater),
  stepWall: R(0.16, 4, stepWall),
  stepWood: R(0.18, 4, stepWood),
  landLight: R(0.4, 3, landLight),
  landHeavy: R(0.62, 3, landHeavy),
  roll: R(0.8, 2, roll),
  perch: R(0.32, 2, perch),

  wallrunStart: R(0.45, 2, wallrunStart),
  wallrunEnd: R(0.34, 2, wallrunEnd),
  wallJump: R(0.65, 2, wallJump),
  stumble: R(0.65, 2, stumble),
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
