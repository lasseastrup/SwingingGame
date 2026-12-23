import { describe, expect, it } from 'vitest';
import { BarPlan, Composer, type MusicStyle, type NoteEvent } from '../../src/audio/composer';
import { GUESTS, GUEST_IDS, ROLL_CALL, type Guest } from '../../src/audio/guests';
import { STEMS } from '../../src/audio/mix';
import { MusicPlayer } from '../../src/audio/music';
import { parseNotes } from '../../src/audio/score/notation';
import { takesOf, type Rack } from '../../src/audio/score/rack';
import { takeFor } from '../../src/audio/score/sampler';
import { otherStroke } from '../../src/audio/score/strike';
import { THEME } from '../../src/audio/score/theme';
import { isDrum } from '../../src/audio/score/types';
import { SPRITES, SPRITE_RATE } from '../../src/audio/sprites';
import type { SoundBank } from '../../src/audio/synth/bank';
import { inKey, isChordTone } from '../../src/audio/theory';
import { FakeBaseContext, FakeNode } from './fakeaudio';
import { rackWith } from './fakesprites';

interface Bar {
  section: string;
  sb: number;
  plan: BarPlan;
  notes: NoteEvent[];
}
function bars(seed: number, style: MusicStyle, n: number, energy: number): Bar[] {
  const c = new Composer(seed, style);
  c.energy = energy;
  return Array.from({ length: n }, () => {
    const plan = c.planBar(new BarPlan());
    return { section: plan.section, sb: plan.barInSection, plan, notes: plan.notes.slice(0, plan.count).map((x) => ({ ...x })) };
  });
}
const STYLES: MusicStyle[] = ['menu', 'play', 'challenge', 'results'];
const runs = STYLES.flatMap((style) => [0, 1, 2, 3, 4].flatMap((energy) => [1, 2].map((seed) => ({ style, energy, seed, all: bars(seed, style, 64, energy) }))));
const section = (all: Bar[], kind: string): Bar[] => {
  const from = all.findIndex((b) => b.section === kind && b.sb === 0);
  return all.slice(from, from + 8);
};

describe('the band sitting in', () => {
  it('is only asked for what it has brought instruments for', () => {
    const brought = takesOf(ROLL_CALL);
    for (const { style, energy, all } of runs)
      for (const { notes, plan } of all)
        for (const n of notes) {
          if (!n.who) continue;
          const g: Guest = GUESTS[n.who];
          expect(n.stem, `${n.who}'s layer`).toBe(g.stem);
          expect(n.step).toBeGreaterThanOrEqual(0);
          expect(n.step).toBeLessThan(16);
          expect(n.vel).toBeGreaterThan(0);
          expect(n.vel, `${n.who} in ${plan.section}`).toBeLessThanOrEqual(1.1);
          if (isDrum(g.i)) {
            SPRITES.sounds[g.i][1].forEach((_, v) => expect(brought.has(`${g.i}/${v}`)).toBe(true));
            continue;
          }
          const [low, high] = g.range!;
          expect(n.midi >= low && n.midi <= high, `${n.who} ${n.midi} in ${style}, ${plan.section}, energy ${energy}`).toBe(true);
          expect(brought.has(`${g.i}/${takeFor(g.i, n.midi)}`)).toBe(true);
          expect(inKey(n.midi)).toBe(true);
        }
  });

  it('never bends a take far from the note it was played on', () => {
    for (const id of GUEST_IDS) {
      const { i, range }: Guest = GUESTS[id];
      const roots = SPRITES.sounds[i][3];
      if (!roots || !range) continue;
      for (let m = range[0]; m <= range[1]; m++) expect(Math.abs(roots[takeFor(i, m)] - m), `${id} at ${m}`).toBeLessThanOrEqual(5);
    }
  });

  it('fits into a phone: under 4 MB of takes kept out', () => {
    let bytes = 0;
    for (const k of takesOf(ROLL_CALL)) {
      const [i, v] = k.split('/');
      bytes += SPRITES.sounds[i][1][Number(v)][1] * 4;
    }
    expect(bytes).toBeLessThan(4e6);
    for (const { player } of ROLL_CALL.tracks) expect(ROLL_CALL.packs).toContain(SPRITES.sounds[player.i][0]);
    expect(SPRITE_RATE).toBe(32000);
  });

  it('voices its chords out of the chord', () => {
    for (const { all } of runs)
      for (const { notes, plan, section: s } of all)
        for (const n of notes) {
          if (n.who === 'clav' || (n.who === 'brass' && s !== 'hook')) expect(isChordTone(plan.chordAt(n.step), n.midi), `${n.who} ${n.midi} over ${plan.chordAt(n.step).name}`).toBe(true);
        }
  });

  it('plays the song when its time comes: whoever has it, it is the tune', () => {
    const tune = parseNotes(THEME, 8).map((n) => [n.at, n.midi]);
    const top = (all: Bar[], who: string): number[][] => {
      const at = new Map<number, number>();
      for (const { notes, sb } of section(all, 'hook')) for (const n of notes) if (n.who === who) at.set(sb * 16 + n.step, Math.max(at.get(sb * 16 + n.step) ?? 0, n.midi));
      return [...at].sort((a, b) => a[0] - b[0]);
    };
    for (const { style, energy, all } of runs) {
      if (style !== 'play' && style !== 'challenge') continue;
      if (energy < 2) expect(top(all, 'vibes')).toEqual(tune);
      else {
        // The brass adds three hits of its own at the very end.
        const brass = top(all, 'brass');
        expect(brass.slice(0, tune.length)).toEqual(tune);
      }
      const lead = section(all, 'hook').flatMap(({ notes, sb }) => notes.filter((n) => n.stem === 'lead').map((n) => [sb * 16 + n.step, n.midi]));
      expect(lead).toEqual(tune);
    }
  });

  it('answers the song with two hands, and sings it when everybody has come out', () => {
    for (const { style, energy, all } of runs) {
      if (style !== 'play' && style !== 'challenge') continue;
      const hook = section(all, 'hook');
      const claps = (sb: number): number => hook[sb].notes.filter((n) => n.who === 'hands').length;
      for (const sb of [0, 1, 4, 5]) expect(claps(sb), `bar ${sb + 1}`).toBeGreaterThanOrEqual(2);
      const sung = hook[0].notes.filter((n) => n.stem === 'crowd' && n.who !== 'hands').map((n) => n.who);
      expect(sung).toEqual(energy >= 3 ? ['car', 'with', 'arms'] : []);
    }
  });

  it('takes the floor away in the break and gives it back', () => {
    const all = runs.find((r) => r.style === 'play' && r.energy === 4)!.all;
    const kicks = section(all, 'break').map((b) => b.notes.filter((n) => n.drum === 'kick' && n.stem === 'drumsCore').length);
    expect(kicks.slice(0, 3).reduce((a, b) => a + b)).toBeLessThan(kicks.slice(4, 7).reduce((a, b) => a + b));
    expect(section(all, 'break').every((b) => b.notes.every((n) => n.stem !== 'lead'))).toBe(true);
  });

  it('keeps out of the way when little is going on', () => {
    const calm = runs.filter((r) => r.style === 'play' && r.energy === 1).flatMap((r) => r.all);
    for (const { notes } of calm) for (const n of notes) if (n.who) expect(['vibes', 'hands', 'snare', 'bongo', 'tamb']).toContain(n.who);
  });
});

describe('the guests on the desk', () => {
  const noBank = { note: () => false, drums: new Map() } as unknown as SoundBank;
  const play = (rack: Rack | null, seconds: number): FakeBaseContext => {
    const ctx = new FakeBaseContext();
    const real = ctx as unknown as BaseAudioContext;
    const out = new FakeNode(ctx) as unknown as AudioNode;
    const m = new MusicPlayer(real, out, out, noBank, 7, 'play', rack);
    m.energy = 4;
    m.setTargets(STEMS.map(() => 1), 0);
    m.start(0.05);
    for (let t = 0; t < seconds; t += 0.05) {
      ctx.currentTime = t;
      m.pump(t);
    }
    return ctx;
  };
  const sources = (ctx: FakeBaseContext) => ctx.nodes.filter((n) => 'playbackRate' in n) as unknown as { buffer: { length: number } | null; started: number; stopped: number; loop: boolean }[];

  it('plays them from the rack', async () => {
    const { rack } = rackWith();
    expect(await rack.prepare(ROLL_CALL, true)).toBe(true);
    const heard = sources(play(rack, 40));
    expect(heard.length).toBeGreaterThan(300);
    for (const s of heard) {
      expect(s.buffer).not.toBeNull();
      expect(s.started).toBeGreaterThan(0);
      // Whatever goes round for ever is told when to stop.
      if (s.loop) expect(s.stopped).toBeGreaterThan(s.started);
    }
  });

  it('waits for nobody: without instruments the synthesiser plays on alone', () => {
    expect(sources(play(rackWith().rack, 20))).toEqual([]);
    expect(sources(play(null, 20))).toEqual([]);
  });

  it('never strikes the same stroke twice', () => {
    let last = -1;
    for (let k = 0; k < 200; k++) {
      const v = otherStroke('claps', last, (k * 0.37) % 1);
      expect(v).not.toBe(last);
      expect(v).toBeLessThan(SPRITES.sounds.claps[1].length);
      last = v;
    }
  });
});
