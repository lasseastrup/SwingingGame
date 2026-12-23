/**
 * The soundtrack's composer (DESIGN §13.2): a generative, adaptive arrangement in one key. It plans
 * one bar at a time for every stem: chords from the progression bank, drums, bass, chord stabs,
 * arpeggio, pads and a lead melody, as notes on a sixteenth grid. The music player turns the notes
 * into sound against the audio clock and decides which stems are heard.
 *
 * Form: a style (menu, play, challenge, results) is a loop of eight-bar sections (groove, lift,
 * heroic, drive …), each two four-bar phrases with a progression from the bank. The lead plays
 * eight-bar periods built from two-bar motifs: a call, a response, the call again (or a step
 * higher), and a cadence that comes home to the chord's root, so melodies have motifs, call and
 * response and four- and eight-bar phrases rather than random notes. Strong beats and long notes
 * land on chord tones; everything else stays in the key.
 *
 * Two of the sections are written rather than generated. The hook is the song, the tune the whole
 * score is about (car, with, arms), and it is always answered by two hands. The break takes the
 * floor away and builds it up again. Somebody has the tune even when hardly anything is going on.
 *
 * Deterministic from its seed, and allocation-free per bar (notes come from a pool), so it is
 * tested in Node and safe to run on the game's frame loop.
 */
import { Rng } from '../core/rng';
import { GUESTS, type GuestId } from './guests';
import type { Stem } from './mix';
import { parseNotes, type Note } from './score/notation';
import { THEME, THEME_BRASS } from './score/theme';
import {
  ARP,
  BASS,
  BREAK,
  BREAK_BASS,
  CALLS,
  CLAP_CLAP,
  CLAV,
  FILLS,
  GROOVES,
  HAND_DRUMS,
  HITS,
  KEYS,
  RESPONSES,
  WAH,
  gridVelocity,
  type DrumFill,
  type DrumGroove,
  type DrumId,
  type Motif,
} from './patterns';
import { STEPS_PER_BAR } from './scheduler';
import {
  CHORDS,
  PROGRESSIONS,
  TONIC,
  WRITTEN,
  chordNotesIn,
  isAvoid,
  isChordTone,
  pc,
  pickVoicing,
  scaleStep,
  voicingCandidates,
  type Chord,
  type SectionKind,
} from './theory';

export type MusicStyle = 'menu' | 'play' | 'challenge' | 'results';

/** One note on the grid. Pitched stems use `midi`; drums use `drum`. */
export interface NoteEvent {
  stem: Stem;
  /** Sixteenth within the bar, 0–15. */
  step: number;
  /** Length in sixteenths. */
  dur: number;
  midi: number;
  drum: DrumId;
  /** 0–1. */
  vel: number;
  /** Lead: slide in from the previous note. */
  glide: boolean;
  /** Bass and keys: the long (sustained) sample rather than the short one. */
  long: boolean;
  /** Humanising offset (s). */
  nudge: number;
  /** Played by one of the band rather than by the synthesiser. */
  who: GuestId | null;
}

function newNote(): NoteEvent {
  return { stem: 'pads', step: 0, dur: 1, midi: 60, drum: 'kick', vel: 1, glide: false, long: false, nudge: 0, who: null };
}

export const MAX_NOTES_PER_BAR = 256;

/** The pitch ranges each stem is written in. */
export const RANGES = {
  pads: [55, 76],
  keys: [62, 79],
  bass: [37, 61],
  arp: [62, 88],
  arpSoft: [57, 81],
  lead: [64, 83],
  guitars: [57, 69],
  horns: [62, 81],
} as const;

const LEAD_CENTRE = 71;

/** One bar of music: its chords and every note of every stem, from a reused pool. */
export class BarPlan {
  /** Absolute bar number since the music started. */
  index = -1;
  style: MusicStyle = 'menu';
  section: SectionKind = 'menu';
  barInSection = 0;
  sectionLength = 8;
  /** The chord over the first and the second half of the bar. */
  chordA: Chord = TONIC;
  chordB: Chord = TONIC;
  /** Whatever holds a chord makes room for the kick drum. */
  pump = false;
  /** This bar ends in the final resolution: nothing after `resolveStep` but the tonic ringing. */
  resolveStep = -1;
  readonly notes: NoteEvent[] = Array.from({ length: MAX_NOTES_PER_BAR }, newNote);
  count = 0;

  chordAt(step: number): Chord {
    return step < STEPS_PER_BAR / 2 ? this.chordA : this.chordB;
  }

  clear(): void {
    this.count = 0;
    this.pump = false;
    this.resolveStep = -1;
  }

  /** Add a note; when the pool is full the extra note is written to a scratch slot and dropped. */
  add(stem: Stem, step: number, dur: number, midi: number, vel: number): NoteEvent {
    const n = this.notes[this.count < MAX_NOTES_PER_BAR ? this.count++ : MAX_NOTES_PER_BAR - 1];
    n.stem = stem;
    n.step = step;
    n.dur = dur;
    n.midi = midi;
    n.vel = vel;
    n.glide = false;
    n.long = false;
    n.nudge = 0;
    n.who = null;
    return n;
  }

  /** A note for one of the band; `midi` 0 for what has no pitch. */
  addGuest(stem: Stem, who: GuestId, step: number, dur: number, midi: number, vel: number): NoteEvent {
    const n = this.add(stem, step, dur, midi, vel);
    n.who = who;
    return n;
  }

  addDrum(stem: Stem, step: number, drum: DrumId, vel: number): NoteEvent {
    const n = this.add(stem, step, 1, 0, vel);
    n.drum = drum;
    return n;
  }

  /** Drop every note of `stem` (or of every stem, with null) at or after `step`. */
  truncate(step: number, stem: Stem | null = null): void {
    let w = 0;
    for (let r = 0; r < this.count; r++) {
      const n = this.notes[r];
      if (n.step >= step && (stem === null || n.stem === stem)) continue;
      if (w !== r) {
        // Swap rather than copy, so the pool keeps every object exactly once.
        const t = this.notes[w];
        this.notes[w] = n;
        this.notes[r] = t;
      }
      w++;
    }
    this.count = w;
  }
}

interface LeadNote {
  /** Sixteenth within the section. */
  on: number;
  dur: number;
  midi: number;
  vel: number;
  glide: boolean;
}

const FORMS: Readonly<Record<MusicStyle, readonly SectionKind[]>> = {
  menu: ['menu'],
  play: ['groove', 'lift', 'hook', 'groove', 'heroic', 'break', 'lift', 'hook'],
  challenge: ['drive', 'lift', 'hook', 'drive', 'heroic', 'hook'],
  results: ['results'],
};

/** The tune, as the lead and as the brass have it; and what the voices take of it: car, with, arms. */
const TUNE: readonly Note[] = parseNotes(THEME, 8, 'the tune');
const TUNE_BRASS: readonly Note[] = parseNotes(THEME_BRASS, 8, 'the tune in brass');
const SUNG: Readonly<Record<number, GuestId>> = { 0: 'car', 4: 'with', 8: 'arms' };
/** In the break it comes in threes instead. */
const CHOPS: readonly (readonly [step: number, long: number, midi: number, who: GuestId])[][] = [
  [[0, 3, 74, 'car'], [3, 3, 71, 'with'], [6, 8, 78, 'arms']],
  [[0, 3, 69, 'car'], [3, 3, 71, 'with'], [6, 6, 74, 'arms']],
];
/** Where nobody sings, somebody whistles: the first two bars of the tune, and how it goes on over a chord it would grate on. */
const WHISTLED: readonly (readonly [bar: number, step: number, long: number, midi: number])[] = [
  [0, 0, 4, 74], [0, 4, 4, 71], [0, 8, 7, 78],
  [1, 0, 4, 69], [1, 4, 4, 71], [1, 8, 8, 74],
];

const SECTION_BARS = 8;
const MAX_LEAD = 96;
/** The reversed cymbal is 0.74 s long and stops dead: from step 10 on, this much later (s), it stops on the bar line. */
const SUCK_LATE = 0.077;

export class Composer {
  /**
   * How much is going on (0 idle … 4 at flow level 3), read at every bar: below 2 the bass and the
   * stabs play their calm patterns, from 2 the funk ones, and the drum fills join in.
   */
  energy = 0;

  private style: MusicStyle;
  private pendingStyle: MusicStyle | null = null;
  private readonly rng: Rng;
  private bar = 0;
  private formIndex = -1;
  private section: SectionKind = 'menu';
  private sectionBar = SECTION_BARS;
  private readonly slots: Chord[] = new Array<Chord>(SECTION_BARS * 2).fill(TONIC);
  private nextFirst: Chord = TONIC;
  private nextSection: SectionKind = 'menu';
  private nextSlots: readonly Chord[] = PROGRESSIONS.menu[0];

  // Per-section choices.
  private bassIdx = 0;
  private keysIdx = 0;
  private arpIdx = 0;
  private coreIdx = 0;
  private fullIdx = 0;
  private clavIdx = 0;
  private hitsIdx = 0;
  private bigFill: DrumFill = FILLS.big[0];
  private smallFill: DrumFill = FILLS.small[0];

  private readonly padVoicing: number[] = [];
  private readonly keysVoicing: number[] = [];
  private readonly clavVoicing: number[] = [];
  private readonly hornVoicing: number[] = [];
  private readonly voicingCache = new Map<Chord, { pads: number[][]; keys: number[][]; clav: number[][]; horns: number[][] }>();
  private readonly arpNotes = new Map<Chord, { full: number[]; soft: number[] }>();

  private readonly lead: LeadNote[] = Array.from({ length: MAX_LEAD }, () => ({ on: 0, dur: 1, midi: 72, vel: 1, glide: false }));
  private leadCount = 0;

  private accentPending = false;
  private resolvePending = false;
  private holdBars = 0;

  constructor(seed: number, style: MusicStyle = 'menu') {
    this.rng = new Rng(seed);
    this.style = style;
    for (const c of Object.values(CHORDS)) {
      this.voicingCache.set(c, {
        pads: voicingCandidates(c, 4, RANGES.pads[0], RANGES.pads[1]),
        keys: voicingCandidates(c, 4, RANGES.keys[0], RANGES.keys[1]),
        // The two notes that say which chord it is. The bass has the others.
        clav: voicingCandidates({ ...c, tones: [c.core[1], c.core[3]] }, 2, RANGES.guitars[0], RANGES.guitars[1]),
        horns: voicingCandidates({ ...c, tones: [c.core[1], c.core[2], c.core[3]] }, 3, RANGES.horns[0], RANGES.horns[1]),
      });
      this.arpNotes.set(c, {
        full: chordNotesIn(c, RANGES.arp[0], RANGES.arp[1]),
        soft: chordNotesIn(c, RANGES.arpSoft[0], RANGES.arpSoft[1]),
      });
    }
    this.pickNextSection();
  }

  get currentStyle(): MusicStyle {
    return this.pendingStyle ?? this.style;
  }

  /** Switch style; the change lands at the start of the next bar, with a new section. */
  setStyle(style: MusicStyle): void {
    if (style === this.currentStyle) return;
    this.pendingStyle = style;
  }

  /** A crash on the next downbeat (a flow level gained). */
  accent(): void {
    this.accentPending = true;
  }

  /**
   * The last ring: land on the tonic at `step` of the bar in `plan` (already planned, partly
   * played), or at the start of the next bar when `step` is 16 or more, and let it ring for a bar.
   */
  resolve(plan: BarPlan, step: number): void {
    if (step >= STEPS_PER_BAR) {
      this.resolvePending = true;
      return;
    }
    plan.truncate(step);
    this.resolutionHit(plan, step);
    this.holdBars = 1;
    // After the hold, start afresh rather than finish the interrupted section.
    this.sectionBar = SECTION_BARS;
  }

  /** Plan the next bar into `out`. */
  planBar(out: BarPlan): BarPlan {
    out.clear();
    out.index = this.bar++;
    if (this.resolvePending) {
      this.resolvePending = false;
      this.fillContext(out, TONIC, TONIC);
      this.resolutionHit(out, 0);
      this.holdBars = 1;
      this.sectionBar = SECTION_BARS;
      return out;
    }
    if (this.holdBars > 0) {
      // The tonic rings on from the hit: nothing new this bar.
      this.fillContext(out, TONIC, TONIC);
      this.holdBars--;
      return out;
    }
    if (this.pendingStyle !== null || this.sectionBar >= SECTION_BARS) this.startSection();

    const sb = this.sectionBar;
    const a = this.slots[sb * 2];
    const b = this.slots[sb * 2 + 1];
    this.fillContext(out, a, b);
    const next = sb === SECTION_BARS - 1 ? this.nextFirst : this.slots[sb * 2 + 2];

    this.planPads(out, a, b);
    this.planKeys(out);
    this.planBass(out, next);
    this.planDrums(out, sb);
    this.planArp(out);
    this.planLeadBar(out, sb);
    this.planGuitars(out, sb);
    this.planHorns(out, sb);
    this.planCrowd(out, sb);

    this.accentPending = false;
    this.sectionBar++;
    return out;
  }

  // -------------------------------------------------------------------------------------------

  private fillContext(out: BarPlan, a: Chord, b: Chord): void {
    out.style = this.style;
    out.section = this.holdBars > 0 || this.resolvePending ? 'resolve' : this.section;
    out.barInSection = this.sectionBar;
    out.sectionLength = SECTION_BARS;
    out.chordA = a;
    out.chordB = b;
    out.pump = this.style === 'challenge' || (this.style === 'play' && this.energy >= 3);
  }

  private pickNextSection(): void {
    const form = FORMS[this.pendingStyle ?? this.style];
    const kind = form[(this.formIndex + 1) % form.length];
    this.nextSection = kind;
    this.nextSlots = WRITTEN.has(kind) ? PROGRESSIONS[kind][0] : this.rng.pick(PROGRESSIONS[kind]);
    this.nextFirst = this.nextSlots[0];
  }

  private startSection(): void {
    if (this.pendingStyle !== null) {
      this.style = this.pendingStyle;
      this.pendingStyle = null;
      this.formIndex = -1;
      this.pickNextSection();
    }
    const form = FORMS[this.style];
    this.formIndex = (this.formIndex + 1) % form.length;
    this.section = this.nextSection;
    this.sectionBar = 0;
    // Two phrases: the second repeats the first more often than not (AA), else contrasts (AB).
    const first = this.nextSlots;
    const second = WRITTEN.has(this.section) ? PROGRESSIONS[this.section][1] : this.rng.chance(0.6) ? first : this.rng.pick(PROGRESSIONS[this.section]);
    for (let i = 0; i < 8; i++) {
      this.slots[i] = first[i];
      this.slots[8 + i] = second[i];
    }
    const r = this.rng;
    this.bassIdx = r.int(0, 7);
    this.keysIdx = r.int(0, 7);
    this.arpIdx = r.int(0, 7);
    this.coreIdx = r.int(0, 7);
    this.fullIdx = r.int(0, 7);
    this.clavIdx = r.int(0, 59);
    this.hitsIdx = r.int(0, 59);
    this.bigFill = r.pick(FILLS.big);
    this.smallFill = r.pick(FILLS.small);
    this.pickNextSection();
    this.planLead();
  }

  private planPads(out: BarPlan, a: Chord, b: Chord): void {
    if (a === b) this.padChord(out, a, 0, 16);
    else {
      this.padChord(out, a, 0, 8);
      this.padChord(out, b, 8, 8);
    }
  }

  private padChord(out: BarPlan, chord: Chord, step: number, dur: number): void {
    const cache = this.voicingCache.get(chord)!;
    pickVoicing(cache.pads, this.padVoicing.length ? this.padVoicing : null, 65, this.padVoicing);
    // The pads carry the menu on their own, so they speak up there.
    const vel = this.style === 'menu' ? 1 : 0.8;
    for (let i = 0; i < this.padVoicing.length; i++) out.add('pads', step, dur, this.padVoicing[i], vel).long = true;
  }

  private keysStyle(): 'calm' | 'funk' | 'drive' | 'results' | null {
    switch (this.style) {
      case 'menu':
        return null;
      case 'results':
        return 'results';
      case 'challenge':
        return 'drive';
      default:
        return this.energy >= 2 ? 'funk' : 'calm';
    }
  }

  private planKeys(out: BarPlan): void {
    const style = this.keysStyle();
    if (!style) return;
    const list = KEYS[style];
    const grid = list[this.keysIdx % list.length];
    for (let s = 0; s < STEPS_PER_BAR; s++) {
      const ch = grid.charCodeAt(s);
      if (ch === 46 /* . */) continue;
      const long = ch === 76; /* L */
      const vel = long ? 0.7 : ch === 120 /* x */ ? 0.85 : 0.62;
      const chord = out.chordAt(s);
      pickVoicing(this.voicingCache.get(chord)!.keys, this.keysVoicing.length ? this.keysVoicing : null, 70, this.keysVoicing);
      const dur = long ? (out.chordA === out.chordB || s >= 8 ? 16 - s : 8 - s) : 1;
      for (let i = 0; i < this.keysVoicing.length; i++) {
        const n = out.add('keys', s, dur, this.keysVoicing[i], vel * (0.92 + 0.08 * this.rng.next()));
        n.long = long;
      }
    }
  }

  private bassStyle(): 'calm' | 'funk' | 'drive' | 'results' | null {
    switch (this.style) {
      case 'menu':
        return null;
      case 'results':
        return 'results';
      case 'challenge':
        return 'drive';
      default:
        return this.energy >= 2 ? 'funk' : 'calm';
    }
  }

  private planBass(out: BarPlan, next: Chord): void {
    const style = this.bassStyle();
    if (!style) return;
    const list = BASS[style];
    // A different line in the last bar of each phrase, for a little movement into the next.
    const variation = this.sectionBar % 4 === 3 ? 1 : 0;
    const grid = this.section === 'break' && this.energy >= 2 ? BREAK_BASS[this.sectionBar] : list[(this.bassIdx + variation) % list.length];
    for (let s = 0; s < STEPS_PER_BAR; s++) {
      const ch = grid[s];
      if (ch === '.') continue;
      const chord = out.chordAt(s);
      const root = bassRoot(chord);
      let midi = root;
      let vel = 0.75;
      switch (ch) {
        case 'R':
        case 'r':
          vel = ch === 'R' ? 0.9 : 0.75;
          break;
        case 'O':
        case 'o':
          midi = root + 12;
          vel = ch === 'O' ? 0.9 : 0.78;
          break;
        case '5':
          midi = root + ((chord.tones[2] - chord.root + 12) % 12);
          vel = 0.72;
          break;
        case '7':
          midi = root + ((chord.tones[3] - chord.root + 12) % 12);
          vel = 0.7;
          break;
        case 'a': {
          // A scale step into the next chord's root, from the side the line is coming from.
          const target = bassRoot(s >= 8 ? next : out.chordB);
          midi = target === root ? root + 12 : target > root ? scaleStep(target, -1) : scaleStep(target, 1);
          vel = 0.66;
          break;
        }
        case 'g':
          vel = 0.35;
          break;
      }
      // Hold to the next note (at most half a bar) for long notes; staccato for short ones.
      let gap = 1;
      while (s + gap < STEPS_PER_BAR && grid[s + gap] === '.') gap++;
      const long = ch === 'R' || ch === 'O';
      const n = out.add('bass', s, long ? Math.min(gap, 8) : Math.min(gap, 2), midi, s === 0 ? Math.min(1, vel + 0.08) : vel);
      n.long = long;
      // Somebody's fingers on it: the thumb on the root, a snap on the octave, a slap on what is hardly there.
      // Where the neck ends they play it an octave lower: what one hears of them is the fingers.
      if (style === 'funk' || style === 'drive') out.addGuest('bass', 'slap', s, Math.min(gap, long ? 4 : 1), midi > GUESTS.slap.range[1] ? midi - 12 : midi, ch === 'O' || ch === 'o' ? 1 : ch === 'g' ? 0.45 : 0.8);
    }
  }

  private groove(): DrumGroove | null {
    switch (this.style) {
      case 'play':
        return GROOVES.funk;
      case 'challenge':
        return GROOVES.drive;
      case 'results':
        return GROOVES.soft;
      default:
        return null;
    }
  }

  private planDrums(out: BarPlan, sb: number): void {
    const groove = this.groove();
    if (!groove) return;
    if (this.section === 'break') {
      this.breakDrums(out, sb);
      return;
    }
    const fill = this.energy >= 2 && this.style !== 'results' ? (sb === SECTION_BARS - 1 ? this.bigFill : sb === 3 ? this.smallFill : null) : null;
    const stop = fill ? fill.from : STEPS_PER_BAR;
    this.gridDrums(out, groove.core, 'drumsCore', stop, sb);
    this.gridDrums(out, groove.full, 'drumsFull', stop, sb);
    if (this.style !== 'results') this.handDrums(out, stop);
    // A cymbal the wrong way round pulls into the song.
    if (sb === SECTION_BARS - 1 && this.nextSection === 'hook' && this.energy >= 2) out.addGuest('drumsCore', 'suck', 10, 6, 0, 0.8).nudge = SUCK_LATE;
    if (fill) {
      for (let i = 0; i < fill.hits.length; i++) {
        const h = fill.hits[i];
        out.addDrum('drumsCore', h[0], h[1], h[2]);
      }
    }
    const sectionStart = sb === 0 && out.index > 0 && this.style !== 'results';
    if (sectionStart || this.accentPending) out.addDrum('drumsCore', 0, 'crash', 0.8);
  }

  /** Nothing, then a pulse, then a roll. Written out: `BREAK`. */
  private breakDrums(out: BarPlan, sb: number): void {
    for (const key in BREAK) {
      const drum = key as DrumId;
      const grid = BREAK[drum]![sb];
      for (let s = 0; s < STEPS_PER_BAR; s++) {
        const v = gridVelocity(grid[s]);
        if (v > 0) out.addDrum('drumsCore', s, drum, drum === 'snare' && sb === 7 ? 0.35 + 0.045 * s : v);
      }
    }
    if (sb === 0 || this.accentPending) out.addDrum('drumsCore', 0, 'crash', 0.8);
    // The wind gets up a little before the last bar, and is there when it ends.
    if (sb === 6 && this.energy >= 2) out.addGuest('drumsCore', 'rise', 13, 3, 0, 0.9);
  }

  /** A second snare on the backbeat, bongos, and in the big sections a tambourine. */
  private handDrums(out: BarPlan, stop: number): void {
    const bongo = HAND_DRUMS.bongo[this.fullIdx % HAND_DRUMS.bongo.length];
    const tamb = this.section === 'lift' || this.section === 'hook' ? HAND_DRUMS.tamb[this.style === 'challenge' ? 1 : 0] : null;
    for (let s = 0; s < stop; s++) {
      if (s === 4 || s === 12) out.addGuest('drumsFull', 'snare', s, 1, 0, 0.85);
      const b = gridVelocity(bongo[s]);
      if (b > 0) out.addGuest('drumsFull', 'bongo', s, 1, 0, b * (0.9 + 0.2 * this.rng.next()));
      if (tamb && tamb[s] === 'x') out.addGuest('drumsFull', 'tamb', s, 1, 0, s % 4 === 0 ? 0.6 : 0.8);
    }
  }

  private gridDrums(out: BarPlan, kit: DrumGroove['core'], stem: Stem, stop: number, sb: number): void {
    for (const key in kit) {
      const drum = key as DrumId;
      const list = kit[drum]!;
      // Kicks vary bar to bar (the first bar of each phrase keeps the plainest); the rest per section.
      const idx = drum === 'kick' ? (sb % 4 === 0 ? 0 : this.rng.int(0, list.length - 1)) : stem === 'drumsCore' ? this.coreIdx : this.fullIdx;
      const grid = list[idx % list.length];
      for (let s = 0; s < stop; s++) {
        const v = gridVelocity(grid[s]);
        if (v <= 0) continue;
        const n = out.addDrum(stem, s, drum, v * (0.94 + 0.12 * this.rng.next()));
        if (drum === 'hat' || drum === 'shaker') n.nudge = (this.rng.next() - 0.5) * 0.006;
      }
    }
  }

  private planArp(out: BarPlan): void {
    if (this.style === 'menu' || this.style === 'results') {
      const shape = ARP.soft[this.arpIdx % ARP.soft.length];
      for (let s = 0; s < STEPS_PER_BAR; s += 2) {
        const notes = this.arpNotes.get(out.chordAt(s))!.soft;
        const midi = notes[shape[s / 2] % notes.length];
        out.add('arp', s, 2, midi, s % 8 === 0 ? 0.7 : 0.55);
      }
      return;
    }
    const shape = ARP.full[this.arpIdx % ARP.full.length];
    for (let s = 0; s < STEPS_PER_BAR; s++) {
      const notes = this.arpNotes.get(out.chordAt(s))!.full;
      const midi = notes[shape[s] % notes.length];
      out.add('arp', s, 1, midi, s % 4 === 0 ? 0.85 : s % 2 === 0 ? 0.68 : 0.55);
    }
  }

  private planLeadBar(out: BarPlan, sb: number): void {
    const from = sb * STEPS_PER_BAR;
    const to = from + STEPS_PER_BAR;
    for (let i = 0; i < this.leadCount; i++) {
      const l = this.lead[i];
      if (l.on < from || l.on >= to) continue;
      const n = out.add('lead', l.on - from, l.dur, l.midi, l.vel);
      n.glide = l.glide;
    }
  }

  /** Clavinet and wah: once something is going on. */
  private planGuitars(out: BarPlan, sb: number): void {
    if ((this.style !== 'play' && this.style !== 'challenge') || this.energy < 2) return;
    const drive = this.style === 'challenge';
    const broken = this.section === 'break';
    const feel = this.section === 'lift' ? 'lift' : drive ? 'drive' : 'funk';
    const wah = WAH[broken ? 'break' : feel];
    const scratch = wah[this.clavIdx % wah.length];
    // Out of nothing, in the break; and for a breath, nothing again.
    const swell = broken ? 0.35 + 0.09 * sb : 1;
    const stop = sb === 7 && this.section !== 'hook' ? (broken ? 14 : 8) : STEPS_PER_BAR;
    for (let s = 0; s < stop; s++) if (scratch[s] !== '.') out.addGuest('guitars', 'wah', s, 1, 0, (scratch[s] === 'x' ? 0.85 : 0.5) * swell);
    if (broken) return;
    const grid = CLAV[feel][this.clavIdx % CLAV[feel].length];
    for (let s = 0; s < stop; s++) {
      if (grid[s] === '.') continue;
      pickVoicing(this.voicingCache.get(out.chordAt(s))!.clav, this.clavVoicing.length ? this.clavVoicing : null, 63, this.clavVoicing);
      for (const midi of this.clavVoicing) out.addGuest('guitars', 'clav', s, 1, midi, grid[s] === 'x' ? 0.85 : 0.5);
    }
  }

  /** Whoever has the tune when the synthesiser has not; and otherwise the brass, which has opinions. */
  private planHorns(out: BarPlan, sb: number): void {
    const busy = this.energy >= 2;
    switch (this.section) {
      case 'menu':
      case 'results':
        this.whistle(out, sb);
        return;
      case 'hook': {
        const from = sb * STEPS_PER_BAR;
        for (const n of busy ? TUNE_BRASS : TUNE)
          if (n.at >= from && n.at < from + STEPS_PER_BAR) out.addGuest('horns', busy ? 'brass' : 'vibes', n.at - from, n.long, n.midi, busy ? n.vel : 0.6);
        return;
      }
      case 'break':
        // The voices have it, when there are any (`planCrowd`).
        if (this.energy < 3 && sb < 4) for (const [s, long, midi] of CHOPS[sb & 1]) out.addGuest('horns', 'vibes', s, long, midi, 0.7);
        return;
      case 'lift':
        if (busy && this.energy >= 3) {
          // A chord a bar, a little more of it each time.
          pickVoicing(this.voicingCache.get(out.chordA)!.horns, this.hornVoicing.length ? this.hornVoicing : null, 70, this.hornVoicing);
          for (const midi of this.hornVoicing) out.addGuest('horns', 'brass', 0, sb === 7 ? 6 : out.chordA === out.chordB ? 15 : 8, midi, 0.42 + 0.05 * sb);
        }
        return;
      default:
        if (busy && sb % 4 === 3) this.hits(out);
    }
  }

  /** What the brass has to say at the end of a phrase. */
  private hits(out: BarPlan): void {
    const grid = HITS[(this.hitsIdx + (this.sectionBar >> 2)) % HITS.length];
    for (let s = 0; s < STEPS_PER_BAR; s++) {
      if (grid[s] === '.') continue;
      let long = 1;
      if (grid[s] === 'L') while (s + long < STEPS_PER_BAR && grid[s + long] === '.') long++;
      pickVoicing(this.voicingCache.get(out.chordAt(s))!.horns, this.hornVoicing.length ? this.hornVoicing : null, 72, this.hornVoicing);
      for (const midi of this.hornVoicing) out.addGuest('horns', 'brass', s, long === 1 ? 1.2 : long, midi, long === 1 ? 0.85 : 0.75);
    }
  }

  /** Two bars of the tune at the head of a section, to nobody in particular. */
  private whistle(out: BarPlan, sb: number): void {
    const who = this.style === 'menu' ? 'whistle' : 'vibes';
    for (const [bar, s, long, midi] of WHISTLED) {
      if (bar !== sb) continue;
      const chord = out.chordAt(s);
      // Its last note goes with nearly everything; under the third degree it comes to rest a step lower.
      const m = long > 4 && isAvoid(chord, midi) ? scaleStep(midi, -1) : midi;
      out.addGuest('horns', who, s, long, this.style === 'menu' ? m + 12 : m, 0.6);
    }
  }

  /** Hands, which answer the tune and end every phrase; and when everybody has come out, their voices. */
  private planCrowd(out: BarPlan, sb: number): void {
    const full = this.energy >= 3;
    const clap = (vel: number): void => {
      for (const s of CLAP_CLAP) out.addGuest('crowd', 'hands', s, 1, 0, vel);
    };
    switch (this.section) {
      case 'menu':
        // Far away.
        if (sb < 2) clap(0.35);
        return;
      case 'hook':
        if (sb === 7) for (const s of [8, 10, 12]) out.addGuest('crowd', 'hands', s, 1, 0, 0.9);
        else if ((sb & 3) < 2) clap(this.energy >= 2 ? 0.9 : 0.5);
        if (!full) return;
        if ((sb & 3) < 2) {
          for (const n of TUNE) {
            const s = n.at - sb * STEPS_PER_BAR;
            if (s >= 0 && s < STEPS_PER_BAR) out.addGuest('crowd', SUNG[s] ?? 'arms', s, n.long, n.midi, this.energy >= 4 ? 0.9 : 0.65);
          }
        } else if (this.energy >= 4 && (sb === 3 || sb === 7)) out.addGuest('crowd', 'hey', sb === 3 ? 12 : 14, 2, 0, 0.85);
        return;
      case 'break':
        if (this.energy < 2) return;
        if (sb < 4) {
          if (sb & 1) clap(0.85);
          if (full) for (const [s, long, midi, who] of CHOPS[sb & 1]) out.addGuest('crowd', who, s, long, midi, 0.85);
        } else if (sb < 7) {
          // Everybody claps along, and then twice as fast.
          for (let s = sb === 6 ? 2 : 4; s < STEPS_PER_BAR; s += sb === 6 ? 4 : 8) out.addGuest('crowd', 'hands', s, 1, 0, 0.6 + 0.08 * (sb - 4));
        } else if (full) out.addGuest('crowd', 'hey', 14, 2, 0, 1);
        return;
      case 'results':
        return;
      default:
        if (this.energy >= 2 && sb % 4 === 1) clap(0.75);
    }
  }

  // -------------------------------------------------------------------------------------------
  // The lead: an eight-bar period of call, response, call again, cadence.

  private planLead(): void {
    this.leadCount = 0;
    if (this.style !== 'play' && this.style !== 'challenge') return;
    if (this.section === 'break') return;
    if (this.section === 'hook') {
      let before = -1;
      for (const n of TUNE) {
        const l = this.lead[this.leadCount++];
        l.on = n.at;
        l.dur = n.long;
        l.midi = n.midi;
        // When the brass has it too, the synthesiser only lends it an edge.
        l.vel = (n.at % 16 === 0 ? 0.92 : 0.85) * (this.energy >= 2 ? 0.8 : 1);
        // Up into "arms", as anybody would sing it.
        l.glide = n.long >= 8 && n.midi - before >= 3 && n.midi - before <= 8;
        before = n.midi;
      }
      return;
    }
    const r = this.rng;
    const call = r.pick(CALLS);
    const response = r.pick(RESPONSES);
    let cadence = r.pick(RESPONSES);
    if (cadence === response) cadence = RESPONSES[(RESPONSES.indexOf(response) + 1) % RESPONSES.length];
    const anchor = nearestChordTone(this.slots[0], LEAD_CENTRE);
    let prev = this.realise(call, 0, anchor, anchor, false);
    prev = this.realise(response, 32, -1, prev, false);
    // The call again: the same, or sequenced a chord tone higher for the lift.
    const again = r.chance(0.5) ? anchor : nextChordToneAbove(this.slots[8], anchor);
    prev = this.realise(call, 64, again, prev, false);
    this.realise(cadence, 96, -1, prev, true);
  }

  /**
   * Realise a motif against the section's chords from sixteenth `offset`. The first note starts at
   * `start` (or a step from `prev` when −1). Returns the last note.
   */
  private realise(motif: Motif, offset: number, start: number, prev: number, cadence: boolean): number {
    const [lo, hi] = RANGES.lead;
    let lastEnd = -1;
    for (let i = 0; i < motif.notes.length; i++) {
      const mn = motif.notes[i];
      const on = offset + mn.on;
      const chord = this.slots[Math.min(this.slots.length - 1, Math.floor(on / 8))];
      const first = i === 0 && start >= 0;
      let step = mn.step;
      let target = first ? start : this.place(chord, prev, step, mn, on);
      // Fold a step that leaves the range back the other way, keeping its size.
      if (!first && (target > hi || target < lo)) {
        step = target > hi ? -Math.max(1, Math.abs(step)) : Math.max(1, Math.abs(step));
        target = this.place(chord, prev, step, mn, on);
      }
      if (first && mn.chord) target = snapToChordTone(chord, target, 0, -1);
      if (cadence && i === motif.notes.length - 1) target = nearestRoot(chord, target);
      // Last resort for the edges: an octave.
      if (target > hi + 2) target -= 12;
      if (target < lo - 2) target += 12;
      const l = this.lead[this.leadCount < MAX_LEAD ? this.leadCount++ : MAX_LEAD - 1];
      l.on = on;
      l.dur = mn.dur;
      l.midi = target;
      l.vel = on % 16 === 0 ? 0.92 : mn.dur >= 4 ? 0.85 : mn.dur === 1 ? 0.7 : 0.78;
      // Slide up into held notes only, from a tone to a fourth below: a lead that glides
      // everywhere sounds sloppy.
      l.glide = i > 0 && lastEnd === on && mn.dur >= 4 && target - prev >= 2 && target - prev <= 5;
      lastEnd = on + mn.dur;
      prev = target;
    }
    return prev;
  }

  /**
   * A note `step` scale steps from `prev`, on a chord tone when the motif asks for one or the note
   * falls on a strong beat (1 or 3), and never a held avoid note.
   */
  private place(chord: Chord, prev: number, step: number, mn: Motif['notes'][number], on: number): number {
    let target = scaleStep(prev, step);
    const dir = Math.sign(step);
    if (mn.chord || on % 8 === 0) return snapToChordTone(chord, target, dir, prev);
    if (mn.dur >= 3) for (let k = 0; k < 3 && isAvoid(chord, target); k++) target = scaleStep(target, dir >= 0 ? 1 : -1);
    return target;
  }

  // -------------------------------------------------------------------------------------------

  /** The tonic, hit hard at `step`, ringing over the next bar. */
  private resolutionHit(out: BarPlan, step: number): void {
    out.resolveStep = step;
    const ring = STEPS_PER_BAR - step + STEPS_PER_BAR;
    const pads = this.voicingCache.get(TONIC)!.pads;
    pickVoicing(pads, this.padVoicing.length ? this.padVoicing : null, 65, this.padVoicing);
    for (let i = 0; i < this.padVoicing.length; i++) out.add('pads', step, ring, this.padVoicing[i], 0.9).long = true;
    pickVoicing(this.voicingCache.get(TONIC)!.keys, null, 70, this.keysVoicing);
    for (let i = 0; i < this.keysVoicing.length; i++) out.add('keys', step, ring, this.keysVoicing[i], 0.85).long = true;
    out.add('bass', step, 8, bassRoot(TONIC), 1).long = true;
    out.addDrum('drumsCore', step, 'kick', 1);
    out.addDrum('drumsCore', step, 'crash', 1);
  }
}

/** The chord's root in the bass's home octave (D2–C#3). */
export function bassRoot(chord: Chord): number {
  let m = 38;
  while (pc(m) !== chord.root) m++;
  return m;
}

function nearestChordTone(chord: Chord, near: number): number {
  for (let d = 0; d < 12; d++) {
    if (isChordTone(chord, near + d)) return near + d;
    if (isChordTone(chord, near - d)) return near - d;
  }
  return near;
}

function nextChordToneAbove(chord: Chord, from: number): number {
  for (let m = from + 1; m < from + 12; m++) if (isChordTone(chord, m)) return m;
  return from;
}

/**
 * The nearest chord tone to `target`, preferring the direction of the motif's step on a tie and
 * never the previous note when the motif moves (a step must not turn into a repeat).
 */
function snapToChordTone(chord: Chord, target: number, dir: number, prev: number): number {
  if (snapOk(chord, target, dir, prev)) return target;
  for (let d = 1; d < 12; d++) {
    const first = dir >= 0 ? target + d : target - d;
    const second = dir >= 0 ? target - d : target + d;
    if (snapOk(chord, first, dir, prev)) return first;
    if (snapOk(chord, second, dir, prev)) return second;
  }
  return target;
}

function snapOk(chord: Chord, m: number, dir: number, prev: number): boolean {
  return isChordTone(chord, m) && !(dir !== 0 && m === prev);
}

function nearestRoot(chord: Chord, target: number): number {
  for (let d = 0; d < 7; d++) {
    if (pc(target - d) === chord.root) return target - d;
    if (pc(target + d) === chord.root) return target + d;
  }
  return target;
}
