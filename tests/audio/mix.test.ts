import { describe, expect, it } from 'vitest';
import {
  MUSIC_CUE_IDS,
  SFX_IDS,
  SFX_MIX,
  STEMS,
  STEM_MIX,
  dbToGain,
  gainToDb,
  mapClamp,
  volumeToDb,
  volumeToGain,
} from '../../src/audio/mix';

describe('settings → gain', () => {
  it('is silent at 0 and unity at 1', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(-0.5)).toBe(0);
    expect(volumeToGain(1)).toBe(1);
    expect(volumeToGain(2)).toBe(1);
  });

  it('follows a 40·log10 dB curve', () => {
    expect(volumeToDb(0.5)).toBeCloseTo(-12.04, 2);
    expect(volumeToDb(0.1)).toBeCloseTo(-40, 6);
    expect(volumeToDb(0.8)).toBeCloseTo(-3.88, 2);
    for (let v = 0.01; v <= 1; v += 0.01) expect(volumeToDb(v)).toBeCloseTo(40 * Math.log10(v), 9);
  });

  it('rises monotonically', () => {
    let prev = -1;
    for (let v = 0; v <= 1.0001; v += 0.005) {
      const g = volumeToGain(v);
      expect(g).toBeGreaterThan(prev);
      prev = g;
    }
  });

  it('converts dB both ways', () => {
    for (const db of [-60, -12, -6, 0, 6]) expect(gainToDb(dbToGain(db))).toBeCloseTo(db, 9);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
    expect(gainToDb(0)).toBe(-Infinity);
  });

  it('clamps mapped values to their range', () => {
    expect(mapClamp(-5, 0, 10, 1, 2)).toBe(1);
    expect(mapClamp(5, 0, 10, 1, 2)).toBe(1.5);
    expect(mapClamp(50, 0, 10, 1, 2)).toBe(2);
    expect(mapClamp(0.9, 1.5, 0.3, 0, 2)).toBeCloseTo(1, 9);
    expect(mapClamp(NaN, 0, 1, 3, 4)).toBe(3);
  });
});

describe('mix table', () => {
  it('has an entry for every effect and musical cue', () => {
    for (const id of [...SFX_IDS, ...MUSIC_CUE_IDS]) expect(SFX_MIX[id], id).toBeDefined();
    expect(Object.keys(SFX_MIX).length).toBe(SFX_IDS.length + MUSIC_CUE_IDS.length);
  });

  it('never asks for gain above the normalised render', () => {
    for (const [id, mix] of Object.entries(SFX_MIX)) {
      expect(mix.gainDb, id).toBeLessThanOrEqual(-1);
      expect(mix.maxVoices, id).toBeGreaterThanOrEqual(1);
      expect(mix.verb, id).toBeGreaterThanOrEqual(0);
      expect(mix.verb, id).toBeLessThanOrEqual(1);
      expect(mix.jitter, id).toBeLessThan(0.1);
    }
    for (const s of STEMS) expect(STEM_MIX[s].gainDb).toBeLessThan(0);
  });

  it('keeps feet and UI under the lines, and the fanfares on top', () => {
    const g = (id: keyof typeof SFX_MIX) => SFX_MIX[id].gainDb;
    expect(g('stepGround')).toBeLessThan(g('thwip'));
    expect(g('uiTap')).toBeLessThan(g('thwip'));
    expect(g('release')).toBeLessThan(g('thwip'));
    expect(g('landLight')).toBeLessThan(g('landHeavy'));
    expect(g('fanfareGold')).toBeGreaterThan(g('thwip'));
  });
});
