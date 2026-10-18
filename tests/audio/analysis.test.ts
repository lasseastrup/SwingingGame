import { describe, expect, it } from 'vitest';
import { analyse, encodeWav, fundamental, kWeighting, loudness, peak, spectralCentroid, truePeak } from '../../src/audio/analysis';
import { ENGINE_LOW, engineLoop } from '../../src/audio/synth/motor';

const sine = (f: number, amp: number, seconds: number, sr: number): Float32Array => {
  const a = new Float32Array(Math.round(seconds * sr));
  for (let i = 0; i < a.length; i++) a[i] = amp * Math.sin((2 * Math.PI * f * i) / sr);
  return a;
};

describe('loudness (BS.1770-4)', () => {
  it('matches the standard K-weighting coefficients at 48 kHz', () => {
    const [shelf, hp] = kWeighting(48000);
    expect(shelf.b0).toBeCloseTo(1.53512485958697, 9);
    expect(shelf.b1).toBeCloseTo(-2.69169618940638, 9);
    expect(shelf.b2).toBeCloseTo(1.19839281085285, 9);
    expect(shelf.a1).toBeCloseTo(-1.69065929318241, 9);
    expect(shelf.a2).toBeCloseTo(0.73248077421585, 9);
    expect(hp.a1).toBeCloseTo(-1.99004745483398, 9);
    expect(hp.a2).toBeCloseTo(0.99007225036621, 9);
  });

  it('reads a full-scale 997 Hz sine in one channel as −3.01 LUFS', () => {
    for (const sr of [44100, 48000]) {
      const { integrated } = loudness([sine(997, 1, 5, sr)], sr);
      expect(integrated).toBeCloseTo(-3.01, 1);
    }
  });

  it('scales with level and gates out silence', () => {
    const sr = 48000;
    const quiet = loudness([sine(997, 0.1, 5, sr)], sr).integrated;
    expect(quiet).toBeCloseTo(-23.01, 1);
    const withSilence = new Float32Array(sr * 10);
    withSilence.set(sine(997, 0.1, 5, sr));
    // Silence is gated out; the few blocks straddling the end of the tone pull it down a little.
    expect(loudness([withSilence], sr).integrated).toBeGreaterThan(-23.3);
    expect(loudness([withSilence], sr).integrated).toBeLessThan(-22.9);
  });
});

describe('peaks and spectrum', () => {
  it('finds inter-sample peaks the samples miss', () => {
    // A sine at a quarter of the rate, phase-shifted so the samples straddle its peaks.
    const sr = 48000;
    const a = new Float32Array(4800);
    for (let i = 0; i < a.length; i++) a[i] = Math.sin((2 * Math.PI * (sr / 4) * i) / sr + Math.PI / 4);
    expect(peak([a])).toBeCloseTo(Math.SQRT1_2, 3);
    expect(truePeak([a])).toBeGreaterThan(0.95);
  });

  it('puts the centroid of a pure tone at its frequency', () => {
    const sr = 48000;
    expect(spectralCentroid([sine(1000, 0.5, 1, sr)], sr)).toBeGreaterThan(900);
    expect(spectralCentroid([sine(1000, 0.5, 1, sr)], sr)).toBeLessThan(1150);
    expect(spectralCentroid([sine(4000, 0.5, 1, sr)], sr)).toBeGreaterThan(3700);
  });
});

describe('analyse', () => {
  it('measures a decaying burst', () => {
    const sr = 48000;
    const a = new Float32Array(sr);
    for (let i = 0; i < 0.5 * sr; i++) a[i + 0.1 * sr] = 0.5 * Math.exp(-i / (0.05 * sr)) * Math.sin((2 * Math.PI * 440 * i) / sr);
    const s = analyse([a], sr);
    expect(s.activeStart).toBeCloseTo(0.1, 2);
    expect(s.peakDb).toBeCloseTo(-6.02, 0);
    expect(s.clipped).toBe(0);
    expect(s.attack).toBeLessThan(0.02);
    expect(s.decay20).toBeGreaterThan(0.08);
    expect(s.decay20).toBeLessThan(0.16);
    expect(s.tailDb).toBeLessThan(-60);
    expect(s.duration).toBeGreaterThan(0.3);
  });

  it('counts clipping', () => {
    const a = new Float32Array(100).fill(1);
    expect(analyse([a], 48000).clipped).toBe(100);
  });
});

describe('WAV', () => {
  it('writes a valid 16-bit header and interleaved samples', () => {
    const l = new Float32Array([0, 0.5, -1]);
    const r = new Float32Array([1, -0.5, 0]);
    const w = encodeWav([l, r], 44100);
    const v = new DataView(w.buffer);
    expect(String.fromCharCode(...w.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...w.subarray(8, 12))).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint32(40, true)).toBe(12);
    expect(w.length).toBe(56);
    expect(v.getInt16(44, true)).toBe(0);
    expect(v.getInt16(46, true)).toBe(32767);
    expect(v.getInt16(48, true)).toBe(16384);
    expect(v.getInt16(52, true)).toBe(-32767);
  });
});

describe('fundamental', () => {
  it('finds a tone’s pitch between samples', () => {
    const sr = 44100;
    for (const f of [37.3, 80, 146.8, 220]) expect(fundamental(sine(f, 0.5, 1, sr), sr, 25, 400)).toBeCloseTo(f, 0);
  });

  it('reads an engine at its firing rate, not an octave below its lumpy alternation', () => {
    const sr = 24000;
    const loop = engineLoop(ENGINE_LOW, sr, 3);
    const f = fundamental(loop.data, sr, 20, 300, 0, sr / 2);
    expect(Math.abs(f - loop.baseHz) / loop.baseHz).toBeLessThan(0.02);
  });

  it('gives 0 for noise and silence', () => {
    const sr = 24000;
    const noise = new Float32Array(sr);
    let x = 1;
    for (let i = 0; i < noise.length; i++) noise[i] = ((x = (x * 16807) % 2147483647) / 2147483647) * 2 - 1;
    expect(fundamental(noise, sr, 25, 400)).toBe(0);
    expect(fundamental(new Float32Array(sr), sr, 25, 400)).toBe(0);
  });
});
