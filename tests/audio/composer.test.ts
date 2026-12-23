import { describe, expect, it } from 'vitest';
import { BarPlan, Composer, MAX_NOTES_PER_BAR, RANGES, bassRoot, type MusicStyle, type NoteEvent } from '../../src/audio/composer';
import { CALLS, MOTIF_STEPS, RESPONSES } from '../../src/audio/patterns';
import { TONIC, inKey, isAvoid, isChordTone, pc } from '../../src/audio/theory';

interface Bar {
  index: number;
  style: MusicStyle;
  section: string;
  barInSection: number;
  chordA: string;
  chordB: string;
  plan: BarPlan;
  notes: NoteEvent[];
}

function render(seed: number, style: MusicStyle, bars: number, energy = 4): Bar[] {
  const c = new Composer(seed, style);
  c.energy = energy;
  const out: Bar[] = [];
  for (let i = 0; i < bars; i++) {
    const plan = c.planBar(new BarPlan());
    out.push({
      index: plan.index,
      style: plan.style,
      section: plan.section,
      barInSection: plan.barInSection,
      chordA: plan.chordA.name,
      chordB: plan.chordB.name,
      plan,
      notes: plan.notes.slice(0, plan.count).map((n) => ({ ...n })),
    });
  }
  return out;
}

const PITCHED = new Set(['pads', 'keys', 'bass', 'arp', 'lead']);

describe('motifs', () => {
  it('fit in two bars without overlapping notes', () => {
    for (const m of [...CALLS, ...RESPONSES]) {
      let end = 0;
      for (const n of m.notes) {
        expect(n.on, m.name).toBeGreaterThanOrEqual(end);
        expect(n.dur, m.name).toBeGreaterThan(0);
        end = n.on + n.dur;
      }
      expect(end, m.name).toBeLessThanOrEqual(MOTIF_STEPS);
    }
  });

  it('end responses on a long note', () => {
    for (const m of RESPONSES) expect(m.notes[m.notes.length - 1].dur, m.name).toBeGreaterThanOrEqual(8);
  });
});

describe('composer', () => {
  const styles: MusicStyle[] = ['play', 'challenge', 'menu', 'results'];
  const runs = styles.flatMap((style) => [1, 2, 3].map((seed) => ({ style, seed, bars: render(seed, style, 48) })));

  it('keeps every pitched note in the key and in its stem range', () => {
    for (const { bars } of runs) {
      for (const b of bars) {
        for (const n of b.notes) {
          if (!PITCHED.has(n.stem)) continue;
          expect(inKey(n.midi), `${n.stem} ${n.midi}`).toBe(true);
          const range = n.stem === 'arp' ? [57, 88] : RANGES[n.stem as 'pads' | 'keys' | 'bass' | 'lead'];
          expect(n.midi, n.stem).toBeGreaterThanOrEqual(range[0] - 4);
          expect(n.midi, n.stem).toBeLessThanOrEqual(range[1] + 4);
        }
      }
    }
  });

  it('builds pads, stabs and arpeggios from chord tones', () => {
    for (const { bars } of runs) {
      for (const b of bars) {
        for (const n of b.notes) {
          if (n.stem === 'pads' || n.stem === 'keys' || n.stem === 'arp') {
            expect(isChordTone(b.plan.chordAt(n.step), n.midi), `${n.stem} ${n.midi} over ${b.plan.chordAt(n.step).name}`).toBe(true);
          }
        }
      }
    }
  });

  it('starts every bass bar on the chord root', () => {
    for (const { bars } of runs) {
      for (const b of bars) {
        const first = b.notes.find((n) => n.stem === 'bass' && n.step === 0);
        if (first) expect(first.midi).toBe(bassRoot(b.plan.chordA));
      }
    }
  });

  it('puts the lead on chord tones on strong beats and never holds an avoid note', () => {
    for (const { bars } of runs) {
      for (const b of bars) {
        for (const n of b.notes) {
          if (n.stem !== 'lead') continue;
          const chord = b.plan.chordAt(n.step);
          // The song is written, and may lean on a sixth.
          if (n.step % 8 === 0 && b.section !== 'hook') expect(isChordTone(chord, n.midi), `lead ${n.midi} on beat over ${chord.name}`).toBe(true);
          if (n.dur >= 3) expect(isAvoid(chord, n.midi), `long lead ${n.midi} over ${chord.name}`).toBe(false);
        }
      }
    }
  });

  it('writes singable lead lines: small leaps, sensible density', () => {
    for (const { style, bars } of runs) {
      const lead = bars.flatMap((b) => b.notes.filter((n) => n.stem === 'lead'));
      if (style === 'menu' || style === 'results') {
        expect(lead.length).toBe(0);
        continue;
      }
      expect(lead.length).toBeGreaterThan(48);
      // Within a period no leap is wider than an octave (a new period may start afresh).
      for (let s = 0; s + 8 <= bars.length; s += 8) {
        const period = bars.slice(s, s + 8).flatMap((b) => b.notes.filter((n) => n.stem === 'lead'));
        for (let i = 1; i < period.length; i++) expect(Math.abs(period[i].midi - period[i - 1].midi)).toBeLessThanOrEqual(12);
      }
      for (const b of bars) expect(b.notes.filter((n) => n.stem === 'lead').length).toBeLessThanOrEqual(10);
      // Glides are the exception, not the rule.
      expect(lead.filter((n) => n.glide).length).toBeLessThan(lead.length * 0.35);
    }
  });

  it('phrases the lead in eight-bar periods: call, response, call again, cadence home', () => {
    for (const { style, bars } of runs) {
      if (style !== 'play' && style !== 'challenge') continue;
      for (let s = 0; s + 8 <= bars.length; s += 8) {
        const section = bars.slice(s, s + 8);
        expect(section.map((b) => b.barInSection)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        if (section[0].section === 'break') {
          expect(section.flatMap((b) => b.notes.filter((n) => n.stem === 'lead'))).toEqual([]);
          continue;
        }
        const onsets = (from: number, to: number) =>
          section.slice(from, to).flatMap((b, i) => b.notes.filter((n) => n.stem === 'lead').map((n) => (i * 16 + n.step) % 32));
        // The call (bars 1–2) comes back in bars 5–6 with the same rhythm.
        expect(onsets(4, 6)).toEqual(onsets(0, 2));
        // The cadence ends long, on the root of its chord.
        const last = section[7].notes.filter((n) => n.stem === 'lead').at(-1) ?? section[6].notes.filter((n) => n.stem === 'lead').at(-1)!;
        const lastBar = section[7].notes.includes(last) ? section[7] : section[6];
        expect(last.dur).toBeGreaterThanOrEqual(8);
        expect(pc(last.midi)).toBe(lastBar.plan.chordAt(last.step).root);
      }
    }
  });

  it('is deterministic per seed and varies between seeds', () => {
    const a = JSON.stringify(render(9, 'play', 32).map((b) => b.notes));
    const b = JSON.stringify(render(9, 'play', 32).map((b) => b.notes));
    const c = JSON.stringify(render(10, 'play', 32).map((b) => b.notes));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('plays only pads and the soft arpeggio in the menu, and lets somebody whistle', () => {
    for (const b of render(4, 'menu', 16))
      for (const n of b.notes) {
        if (n.who) expect(['whistle', 'hands']).toContain(n.who);
        else expect(['pads', 'arp']).toContain(n.stem);
      }
  });

  it('calms the bass when nothing is happening', () => {
    const calm = render(5, 'play', 16, 0).flatMap((b) => b.notes.filter((n) => n.stem === 'bass'));
    const busy = render(5, 'play', 16, 4).flatMap((b) => b.notes.filter((n) => n.stem === 'bass'));
    expect(calm.length).toBeLessThan(busy.length / 2);
  });

  it('crashes into each new section and fills before it', () => {
    const bars = render(6, 'play', 33);
    for (const b of bars) {
      const crash = b.notes.some((n) => n.drum === 'crash' && n.stem === 'drumsCore' && n.step === 0);
      if (b.index > 0 && b.barInSection === 0) expect(crash).toBe(true);
      if (b.barInSection === 7) expect(b.notes.some((n) => n.drum === 'tomHigh' || (n.drum === 'snare' && n.step >= 14))).toBe(true);
    }
  });

  it('changes style at the next bar, starting a new section', () => {
    const c = new Composer(3, 'menu');
    c.energy = 3;
    const p = new BarPlan();
    c.planBar(p);
    c.planBar(p);
    c.setStyle('challenge');
    c.planBar(p);
    expect(p.style).toBe('challenge');
    expect(p.section).toBe('drive');
    expect(p.barInSection).toBe(0);
    expect(p.pump).toBe(true);
  });

  it('resolves to the tonic mid-bar and lets it ring', () => {
    const c = new Composer(8, 'challenge');
    c.energy = 4;
    const p = new BarPlan();
    for (let i = 0; i < 5; i++) c.planBar(p);
    c.resolve(p, 8);
    expect(p.resolveStep).toBe(8);
    const after = p.notes.slice(0, p.count).filter((n) => n.step >= 8);
    expect(after.length).toBeGreaterThan(0);
    for (const n of after) {
      expect(n.step).toBe(8);
      if (PITCHED.has(n.stem)) expect(isChordTone(TONIC, n.midi)).toBe(true);
    }
    expect(after.some((n) => n.drum === 'crash')).toBe(true);
    c.planBar(p);
    expect(p.count).toBe(0);
    c.setStyle('results');
    c.planBar(p);
    expect(p.style).toBe('results');
    expect(p.barInSection).toBe(0);
    expect(p.chordA).toBe(TONIC);
  });

  it('resolves on the next downbeat when asked at the end of a bar', () => {
    const c = new Composer(8, 'challenge');
    const p = new BarPlan();
    c.planBar(p);
    c.resolve(p, 16);
    c.planBar(p);
    expect(p.resolveStep).toBe(0);
    expect(p.notes.slice(0, p.count).every((n) => n.step === 0)).toBe(true);
  });

  it('never overflows the note pool', () => {
    for (const { bars } of runs) for (const b of bars) expect(b.plan.count).toBeLessThan(MAX_NOTES_PER_BAR);
  });
});
