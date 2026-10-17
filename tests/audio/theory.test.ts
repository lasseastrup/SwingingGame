import { describe, expect, it } from 'vitest';
import {
  CHIME_HIGH,
  CHIME_LOW,
  CHORDS,
  PROGRESSIONS,
  SCALE_PCS,
  SLOTS_PER_PHRASE,
  chimeHarmony,
  degreeToMidi,
  diatonicChord,
  inKey,
  isAvoid,
  isChordTone,
  midiOfIndex,
  midiToFreq,
  nextChimeMidi,
  noteName,
  pc,
  scaleIndex,
  scaleStep,
  voiceChord,
} from '../../src/audio/theory';

const ALL_CHORDS = Object.values(CHORDS);

describe('scale', () => {
  it('is D major', () => {
    expect(SCALE_PCS.map((p) => noteName(60 + p).replace(/\d+$/, ''))).toEqual(['D', 'E', 'F#', 'G', 'A', 'B', 'C#']);
  });

  it('tunes A4 to 440 Hz and octaves to doubling', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 9);
    expect(midiToFreq(81) / midiToFreq(69)).toBeCloseTo(2, 9);
  });

  it('round-trips scale indices and steps through octaves', () => {
    for (let m = 24; m < 110; m++) {
      if (!inKey(m)) continue;
      expect(midiOfIndex(scaleIndex(m))).toBe(m);
      expect(scaleStep(m, 7)).toBe(m + 12);
      expect(scaleStep(m, -7)).toBe(m - 12);
      expect(scaleStep(scaleStep(m, 3), -3)).toBe(m);
      expect(inKey(scaleStep(m, 1))).toBe(true);
      expect(scaleStep(m, 1) - m).toBeGreaterThanOrEqual(1);
      expect(scaleStep(m, 1) - m).toBeLessThanOrEqual(2);
    }
  });

  it('counts degrees from the tonic D4', () => {
    expect(degreeToMidi(0)).toBe(62);
    expect(degreeToMidi(2)).toBe(66);
    expect(degreeToMidi(7)).toBe(74);
    expect(degreeToMidi(-1)).toBe(61);
  });
});

describe('chords', () => {
  it('names the diatonic chords', () => {
    expect(ALL_CHORDS.map((c) => c.name)).toEqual(['Dmaj9', 'Em9', 'F#m7', 'Gmaj9', 'A9', 'A7sus4', 'Bm9', 'D6']);
  });

  it('builds every chord from scale notes only', () => {
    for (const c of ALL_CHORDS) {
      for (const t of c.tones) expect(SCALE_PCS).toContain(t);
      for (const a of c.available) expect(SCALE_PCS).toContain(a);
      for (const t of c.tones) expect(c.available).toContain(t);
    }
  });

  it('removes notes a semitone above a chord tone (minor ninths)', () => {
    // Over A9 (A C# E G B) the D sits a semitone above C#.
    expect(isAvoid(CHORDS.V, 62)).toBe(true);
    // Over Gmaj9 every scale note is usable (C# is the Lydian #11).
    expect(CHORDS.IV.available.length).toBe(7);
    // Over F#m7, G (above F#) and D (above C#) clash.
    expect(isAvoid(CHORDS.iii, 67)).toBe(true);
    expect(isAvoid(CHORDS.iii, 62)).toBe(true);
    // The third clashes with a suspended fourth.
    expect(isAvoid(CHORDS.Vsus, 61)).toBe(true);
    for (const c of ALL_CHORDS) {
      for (const a of c.available) {
        if (c.tones.includes(a)) continue;
        expect(c.core).not.toContain((a + 11) % 12);
      }
    }
  });

  it('refuses a minor ninth as a chord tone', () => {
    expect(() => diatonicChord(2, { ninth: true })).toThrow();
  });
});

describe('progression bank', () => {
  it('has four-bar progressions of diatonic chords', () => {
    for (const [kind, list] of Object.entries(PROGRESSIONS)) {
      expect(list.length, kind).toBeGreaterThan(0);
      for (const p of list) {
        expect(p.length).toBe(SLOTS_PER_PHRASE);
        for (const c of p) expect(ALL_CHORDS).toContain(c);
      }
    }
  });

  it('ends the heroic and resolve progressions on the tonic', () => {
    for (const p of [...PROGRESSIONS.heroic, ...PROGRESSIONS.resolve]) expect(p[p.length - 1]).toBe(CHORDS.I);
  });
});

describe('perfect-release chime', () => {
  it('keeps every ladder in key, in range, available and ascending', () => {
    for (const c of ALL_CHORDS) {
      expect(c.ladder.length).toBeGreaterThanOrEqual(10);
      expect(isChordTone(c, c.ladder[0])).toBe(true);
      for (let i = 0; i < c.ladder.length; i++) {
        const m = c.ladder[i];
        expect(inKey(m)).toBe(true);
        expect(isAvoid(c, m)).toBe(false);
        expect(m).toBeGreaterThanOrEqual(CHIME_LOW);
        expect(m).toBeLessThanOrEqual(CHIME_HIGH);
        if (i > 0) {
          expect(m).toBeGreaterThan(c.ladder[i - 1]);
          // One step of the chord's scale: never more than a minor third between neighbours.
          expect(m - c.ladder[i - 1]).toBeLessThanOrEqual(3);
        }
      }
    }
  });

  it('climbs one step per perfect in a row over a fixed chord', () => {
    const c = CHORDS.ii;
    let last = -1;
    for (let streak = 1; streak <= c.ladder.length; streak++) {
      const m = nextChimeMidi(c, streak, last);
      expect(m).toBe(c.ladder[streak - 1]);
      last = m;
    }
    // Past the top it stays at the top.
    expect(nextChimeMidi(c, 99, last)).toBe(c.ladder[c.ladder.length - 1]);
  });

  it('keeps rising when the chord changes under a streak', () => {
    const prog = PROGRESSIONS.lift[0];
    let last = -1;
    for (let streak = 1; streak <= 9; streak++) {
      const chord = prog[streak % prog.length];
      const m = nextChimeMidi(chord, streak, last);
      expect(isAvoid(chord, m)).toBe(false);
      if (last >= 0) {
        expect(m).toBeGreaterThan(last);
        expect(m - last).toBeLessThanOrEqual(4);
      }
      last = m;
    }
  });

  it('restarts low when the streak resets', () => {
    expect(nextChimeMidi(CHORDS.I, 1, 95)).toBe(CHORDS.I.ladder[0]);
  });

  it('harmonises a chime with a chord tone below it', () => {
    for (const c of ALL_CHORDS) {
      for (const m of c.ladder) {
        const h = chimeHarmony(c, m);
        expect(m - h).toBeGreaterThanOrEqual(3);
        expect(m - h).toBeLessThanOrEqual(12);
        expect(c.core).toContain(pc(h));
      }
    }
  });
});

describe('voicing', () => {
  it('voices chords in range, without semitone clusters, moving little', () => {
    const out: number[] = [];
    let prev: number[] | null = null;
    for (const p of [...PROGRESSIONS.lift, ...PROGRESSIONS.groove, ...PROGRESSIONS.menu]) {
      for (const c of p) {
        voiceChord(c, 4, 55, 76, prev, out);
        expect(out.length).toBe(4);
        for (let i = 0; i < out.length; i++) {
          expect(out[i]).toBeGreaterThanOrEqual(55);
          expect(out[i]).toBeLessThanOrEqual(76);
          expect(isChordTone(c, out[i])).toBe(true);
          if (i > 0) expect(out[i] - out[i - 1]).toBeGreaterThanOrEqual(2);
        }
        if (prev) {
          // Four semitones per voice on average at most, even between unrelated chords.
          let moved = 0;
          for (let i = 0; i < 4; i++) moved += Math.abs(out[i] - prev[i]);
          expect(moved).toBeLessThanOrEqual(16);
        }
        prev = out.slice();
      }
    }
  });
});
