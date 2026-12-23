import { describe, expect, it } from 'vitest';
import { clashes } from '../../src/audio/score/clash';
import { midiOf, parseHits, parseNotes } from '../../src/audio/score/notation';
import { PIECES } from '../../src/audio/score/pieces';
import { up } from '../../src/audio/score/pieces/write';
import { gainFor, rateFor, releaseOf, takeFor, takeForNote } from '../../src/audio/score/sampler';
import { compile, isDrum, secondsAt, type BandSound } from '../../src/audio/score/types';
import { SPRITES } from '../../src/audio/sprites';

describe('the notation', () => {
  it('reads notes, lengths that stay, rests and bars', () => {
    const n = parseNotes('D5:2 B4 F#5:6 .:6 | A4:2 B4 D5:12', 2);
    expect(n.map((x) => [x.at, x.long, x.midi])).toEqual([
      [0, 2, 74],
      [2, 2, 71],
      [4, 6, 78],
      [16, 2, 69],
      [18, 2, 71],
      [20, 12, 74],
    ]);
    expect(midiOf('Bb3')).toBe(58);
    expect(midiOf('C-1')).toBe(0);
  });

  it('reads chords, marks, repeats, and goes round until the section is full', () => {
    const n = parseNotes("[D3 F#3 A3]!:4 D4?:4 D4??:4 D4:4' | %", 4);
    expect(n.length).toBe(6 * 4);
    expect(n.slice(0, 3).map((x) => [x.midi, x.nth, x.vel])).toEqual([
      [50, 0, 1],
      [54, 1, 1],
      [57, 2, 1],
    ]);
    expect(n[3].vel).toBeLessThan(n[0].vel);
    expect(n[4].vel).toBeLessThan(n[3].vel);
    expect(n[5].long).toBeLessThan(4);
  });

  it('joins slurred notes into one breath', () => {
    const [n, ...rest] = parseNotes('D5:4~ E5~ F#5 .:4', 1);
    expect(rest).toEqual([]);
    expect(n.long).toBe(12);
    expect(n.to).toEqual([
      [4, 76],
      [8, 78],
    ]);
  });

  it('reads drums', () => {
    const n = parseHits('X...x...o...r...', 1);
    expect(n.map((x) => x.at)).toEqual([0, 4, 8, 12, 12.5]);
    expect(n[0].vel).toBeGreaterThan(n[1].vel);
    expect(n[1].vel).toBeGreaterThan(n[2].vel);
  });

  it('says where a mistake is', () => {
    expect(() => parseNotes('D5:4 E5:4', 1, 'tune')).toThrow(/tune, bar 1 has 8/);
    expect(() => parseNotes('D5:16 | H5:16', 2, 'tune')).toThrow(/tune, bar 2: “H5:16”/);
    expect(() => parseNotes('D5:16 | D5 | D5', 2, 'tune')).toThrow(/3 bars do not go into 2/);
    expect(() => parseHits('x...x', 1, 'kick')).toThrow(/kick, bar 1 has 5/);
  });

  it('moves a part up without touching its lengths', () => {
    expect(up(2, "D5:4 [F#4 A4]?:2' .:10")).toBe("E5:4 [G#4 B4]?:2' .:10");
  });
});

describe('the pieces', () => {
  for (const [name, piece] of Object.entries(PIECES))
    describe(name, () => {
      const c = compile(piece, name);

      it('is played on instruments the band has, near where they were recorded', () => {
        for (const { player, notes, name: who } of c.tracks) {
          const sound = SPRITES.sounds[player.i];
          expect(sound, `${who} plays ${player.i}`).toBeTruthy();
          expect(sound[0], player.i).toMatch(/^band-/);
          expect(notes.length, `${who} has nothing to play`).toBeGreaterThan(0);
          if (isDrum(player.i)) continue;
          // Glass may be played as deep as it likes: that is what the Moon is made of.
          const lowest = player.i === 'glass' ? 0.3 : 0.6;
          for (const n of notes)
            for (const midi of [n.midi, ...(n.to ?? []).map(([, m]) => m)]) {
              const rate = rateFor(player.i, takeForNote(player.i, n), midi);
              expect(rate, `${who} at step ${n.at}: ${midi}`).toBeGreaterThan(lowest);
              expect(rate, `${who} at step ${n.at}: ${midi}`).toBeLessThan(1.7);
            }
        }
      });

      it('has nobody holding a semitone against anybody else', () => {
        if (!piece.askew) expect(clashes(c).filter((k) => k.long > 5)).toEqual([]);
      });

      it('goes round where it says, and never backwards', () => {
        expect(c.starts.length).toBe(piece.sections.length);
        expect(c.chords.length).toBe((c.steps / 16) * 2);
        if (piece.loop >= 0) expect(c.loopStep).toBe(c.starts[piece.loop]);
        let last = -1;
        for (let s = 0; s <= c.steps; s += 0.5) {
          const t = secondsAt(piece, s);
          expect(t).toBeGreaterThan(last);
          last = t;
        }
        // The breathing comes out even, so the second time round is in time as well.
        const lap = c.steps - Math.max(0, c.loopStep);
        const once = secondsAt(piece, c.steps + 5) - secondsAt(piece, c.steps);
        expect(once).toBeCloseTo(secondsAt(piece, c.steps - lap + 5) - secondsAt(piece, c.steps - lap), 6);
      });
    });
});

describe('the sampler', () => {
  it('takes the nearest recording and bends it to the note', () => {
    const roots = SPRITES.sounds.rhodes[3]!;
    for (const r of roots) {
      const k = takeFor('rhodes', r);
      expect(roots[k]).toBe(r);
      expect(rateFor('rhodes', k, r)).toBe(1);
      expect(rateFor('rhodes', k, r + 12)).toBeCloseTo(2, 9);
    }
  });

  it('takes the recording in the middle for a note that slides', () => {
    const [n] = parseNotes('A5:4~ C#6~ E6~ A6', 1);
    expect(takeFor('whistle', n.midi)).toBe(0);
    expect(SPRITES.sounds.whistle[3]![takeForNote('whistle', n)]).toBe(86);
  });

  it('makes every take as loud as the player is asked to be', () => {
    for (const i of ['rhodes', 'brass', 'kick'] as BandSound[])
      SPRITES.sounds[i][1].forEach(([, , loud], k) => {
        expect(20 * Math.log10(gainFor(i, k, -20, 1)) + loud).toBeCloseTo(-20, 6);
        expect(gainFor(i, k, -20, 0.5)).toBeLessThan(gainFor(i, k, -20, 1));
      });
  });

  it('lets go of whatever is held, and holds only what can go round', () => {
    for (const [id, [pack, , , roots, rounds]] of Object.entries(SPRITES.sounds)) {
      if (!pack.startsWith('band-') || !roots) continue;
      if (rounds) expect(releaseOf(id as BandSound), id).toBeGreaterThan(0);
      rounds?.forEach(([from, to], k) => {
        expect(from, id).toBeGreaterThan(0);
        expect(to, id).toBeGreaterThan(from);
        expect(to, id).toBeLessThanOrEqual(SPRITES.sounds[id][1][k][1]);
      });
    }
  });
});
