/**
 * Ambience material (DESIGN §13.1): seamless loops for the wind, the city's hum and its distant
 * traffic, crickets at night, and a handful of bird phrases. Wind, crickets and birds are computed
 * directly in JavaScript (precise sweeps, exact loop periods); the hum and the traffic are recipes
 * rendered offline like the effects, then looped.
 */
import { Rng, mulberry32 } from '../../core/rng';
import type { Kit, SoundRecipe } from './kit';
import { fillNoise, makeLoop } from './noise';

/** One channel of wind: pink noise looped seamlessly (decorrelated channels by seed). */
export function windLoop(sampleRate: number, seconds: number, seed: number): Float32Array {
  const fade = Math.round(0.25 * sampleRate);
  const raw = fillNoise(new Float32Array(Math.round(seconds * sampleRate) + fade), 'pink', seed);
  return makeLoop(raw, fade);
}

/**
 * Crickets: three of them at slightly different pitches and rates, each period dividing the loop
 * exactly, written modulo the loop length so it is seamless by construction.
 */
export function cricketsLoop(sampleRate: number, seconds = 4): [Float32Array, Float32Array] {
  const n = Math.round(seconds * sampleRate);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const crickets = [
    { f: 4400, period: 0.5, pulses: 3, pan: -0.6, phase: 0.05 },
    { f: 4750, period: 0.4, pulses: 4, pan: 0.5, phase: 0.21 },
    { f: 5100, period: 0.8, pulses: 3, pan: 0.1, phase: 0.43 },
  ];
  const pulseLen = 0.012;
  const pulseGap = 0.03;
  for (const c of crickets) {
    const gl = Math.sqrt((1 - c.pan) / 2) * 0.32;
    const gr = Math.sqrt((1 + c.pan) / 2) * 0.32;
    const chirps = Math.round(seconds / c.period);
    for (let k = 0; k < chirps; k++) {
      for (let p = 0; p < c.pulses; p++) {
        const start = c.phase + k * c.period + p * pulseGap;
        const s0 = Math.round(start * sampleRate);
        const len = Math.round(pulseLen * sampleRate);
        for (let i = 0; i < len; i++) {
          const w = Math.sin((Math.PI * i) / len);
          const v = Math.sin((2 * Math.PI * c.f * i) / sampleRate) * w * w;
          const at = (s0 + i) % n;
          left[at] += v * gl;
          right[at] += v * gr;
        }
      }
    }
  }
  return [left, right];
}

/** Number of distinct bird phrases. */
export const BIRD_PHRASES = 6;

/**
 * A bird phrase: chirps synthesised by phase accumulation, so sweeps and trills are exact. Kinds:
 * a two-note whistle, a trill, a rising call, a falling cascade, a quick "chip-chip", a warble.
 */
export function birdPhrase(kind: number, sampleRate: number, seed: number): Float32Array {
  const rng = new Rng(seed);
  const r = rng.range(0.92, 1.08);
  const out = new Float32Array(Math.round(1.1 * sampleRate));
  const chirp = (t0: number, dur: number, f0: number, f1: number, amp: number, vibRate = 0, vibDepth = 0): void => {
    const s0 = Math.round(t0 * sampleRate);
    const len = Math.round(dur * sampleRate);
    let phase = 0;
    for (let i = 0; i < len && s0 + i < out.length; i++) {
      const u = i / len;
      let f = f0 * Math.pow(f1 / f0, u);
      if (vibRate) f += vibDepth * Math.sin((2 * Math.PI * vibRate * i) / sampleRate);
      phase += (2 * Math.PI * f) / sampleRate;
      const w = Math.sin(Math.PI * u);
      out[s0 + i] += (Math.sin(phase) + 0.12 * Math.sin(2 * phase)) * w * w * amp;
    }
  };
  switch (kind % BIRD_PHRASES) {
    case 0:
      chirp(0, 0.16, 2800 * r, 2400 * r, 0.8);
      chirp(0.24, 0.18, 2800 * r, 2350 * r, 0.7);
      break;
    case 1:
      for (let i = 0; i < 10; i++) chirp(i * 0.05, 0.035, 3900 * r, 4600 * r, 0.6 + 0.3 * Math.sin(i * 0.5));
      break;
    case 2:
      chirp(0, 0.07, 3000 * r, 3400 * r, 0.6);
      chirp(0.12, 0.07, 3500 * r, 3900 * r, 0.7);
      chirp(0.24, 0.1, 4200 * r, 4800 * r, 0.8);
      break;
    case 3:
      for (let i = 0; i < 6; i++) {
        const f = 5200 * r * Math.pow(3000 / 5200, i / 5);
        chirp(i * 0.07, 0.05, f, f * 0.9, 0.75 - i * 0.06);
      }
      break;
    case 4:
      chirp(0, 0.03, 4600 * r, 4000 * r, 0.8);
      chirp(0.09, 0.03, 4600 * r, 4000 * r, 0.7);
      break;
    default:
      chirp(0, 0.35, 3200 * r, 3300 * r, 0.7, 26, 300);
      break;
  }
  return out;
}

/** The city's hum: a low wash of brown noise, the distant roar of a city, a trace of mains hum. */
export const CITY_HUM: SoundRecipe = {
  duration: 4.5,
  channels: 1,
  variants: 1,
  build(k: Kit): void {
    k.noise('brown', 0, 4.5, k.lp(380, 0.5, k.gain(0.9, k.out)));
    k.noise('pink', 0, 4.5, k.bp(800, 0.4, k.gain(0.15, k.out)));
    const hum = [120, 240, 360];
    const lv = [0.02, 0.012, 0.006];
    for (let i = 0; i < hum.length; i++) k.osc('sine', hum[i], 0, 4.5, k.gain(lv[i], k.out));
  },
};

/** Distant traffic: a rumble with cars passing, each falling in pitch as it goes by. */
export const TRAFFIC: SoundRecipe = {
  duration: 9,
  channels: 2,
  variants: 1,
  build(k: Kit): void {
    k.noise('brown', 0, 9, k.bp(250, 0.6, k.gain(0.4, k.out)));
    const rand = mulberry32(0x7aff1c);
    for (let i = 0; i < 4; i++) {
      const dur = 2.2 + rand() * 1.2;
      const t = (i / 4) * 7.6 + rand() * 0.6;
      const r = 0.85 + rand() * 0.3;
      const dir = rand() < 0.5 ? 1 : -1;
      const p = k.pan(-0.9 * dir, k.out);
      if ('pan' in p) {
        p.pan.setValueAtTime(-0.9 * dir, k.at(t));
        p.pan.linearRampToValueAtTime(0.9 * dir, k.at(t + dur));
      }
      const env = k.gain(0, p);
      env.gain.setValueAtTime(0, k.at(t));
      env.gain.setTargetAtTime(0.5 + rand() * 0.4, k.at(t), dur / 5);
      env.gain.setTargetAtTime(0, k.at(t + dur / 2), dur / 6);
      const bp = k.bp(700 * r, 1.5, env);
      bp.frequency.setValueAtTime(700 * r, k.at(t));
      bp.frequency.setTargetAtTime(450 * r, k.at(t + dur / 2), 0.15);
      k.noise('pink', t, dur + 0.5, bp);
      const eng = k.osc('sawtooth', 70 * r, t, dur + 0.5, k.lp(300, 0.7, k.gain(0.12, env)));
      eng.frequency.setTargetAtTime(66 * r, k.at(t + dur / 2), 0.15);
      k.noise('white', t, dur + 0.5, k.hp(2500, 0.7, k.gain(0.08, env)));
    }
  },
};
