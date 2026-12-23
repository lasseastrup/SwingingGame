/**
 * The soundtrack player (DESIGN §13.2): turns the composer's bars into sound against the audio
 * clock. A lookahead scheduler hands it each sixteenth a little ahead of time; sampled stems
 * (drums, bass, stabs, arpeggio) play buffers from the bank through velocity lanes, the pads and
 * the lead are real-time voices. Each stem has a layer gain the system fades in and out by the
 * game's state: fades in start on the next beat (the lead's on the next bar), fades out are slow.
 *
 * Some of the score's band sit in (`guests.ts`): slapped strings, a clavinet, brass, hands. They play
 * from the rack, and until their instruments have arrived nobody waits for them.
 *
 * Whatever holds a chord steps back a little for every kick drum once things get going, which is what
 * makes a loud record breathe.
 *
 * It runs on any BaseAudioContext, so the sandbox renders the same music offline.
 */
import { Composer, BarPlan, type MusicStyle, type NoteEvent } from './composer';
import { GUESTS, GUEST_IDS, type Guest, type GuestId } from './guests';
import { STEMS, STEM_MIX, STYLE_DB, dbToGain, type Stem } from './mix';
import type { DrumId } from './patterns';
import { STEPS_PER_BAR, Transport } from './scheduler';
import type { Rack } from './score/rack';
import { gainFor, rateFor, takeFor } from './score/sampler';
import { otherStroke, strike } from './score/strike';
import { isDrum } from './score/types';
import { playLeadNote, playPadNote } from './synth/instruments';
import { kRate } from './synth/kit';
import type { NoteFamily, SoundBank } from './synth/bank';
import { TONIC, type Chord } from './theory';
import { Rng } from '../core/rng';

/** How far ahead notes are scheduled (s): a frame hitch shorter than this is inaudible. */
export const LOOKAHEAD = 0.3;
/** A step later than this behind the clock is skipped rather than played late (s). */
export const MAX_LATE = 0.05;

const LANES = [0.3, 0.45, 0.6, 0.72, 0.86, 1];
/** The drum kit as its audience sees it: what carries the beat is in the middle, the rest to its left (0) or right (1). */
const SEAT: Readonly<Partial<Record<DrumId, 0 | 1>>> = { shaker: 0, tomHigh: 0, crash: 0, hat: 1, openHat: 1, rim: 1, tomLow: 1 };
const SEATS = [-0.45, 0.36] as const;

interface StemChain {
  /** Where notes go. */
  input: GainNode;
  /** The layer fader the system moves. */
  layer: GainNode;
  lanes: GainNode[];
  /** The same for those of the drums that sit on one side. */
  seats: GainNode[][];
  /** Last target given, for change detection. */
  target: number;
  /**
   * While a layer fades out its notes go on being scheduled until the fade is inaudible, so the
   * fade is a fade and not a cut at the end of the lookahead.
   */
  audibleUntil: number;
}

/** Somebody of the band, at their own microphone. */
interface GuestStrip {
  guest: Guest;
  input: AudioNode;
  drum: boolean;
  lastTake: number;
}

/** A group that steps back for the kick drum, and how far (gain) when it is a challenge and when it is not. */
interface Pumped {
  gain: AudioParam;
  challenge: number;
  play: number;
}

interface ChordMark {
  time: number;
  half: number;
  a: Chord;
  b: Chord;
}

export class MusicPlayer {
  readonly transport: Transport;
  readonly composer: Composer;
  /** 0 idle … 4 flow 3; read by the composer at each bar. */
  energy = 0;
  private readonly plan = new BarPlan();
  private planStart = -STEPS_PER_BAR;
  private readonly stems = {} as Record<Stem, StemChain>;
  private readonly pumped: readonly Pumped[];
  private readonly guests = {} as Record<GuestId, GuestStrip>;
  private readonly arpTone: BiquadFilterNode;
  private readonly chords: ChordMark[] = Array.from({ length: 8 }, () => ({ time: Infinity, half: Infinity, a: TONIC, b: TONIC }));
  private chordHead = 0;
  /** How loud each kind of music is, and which one is on. */
  private readonly level: readonly [dry: GainNode, wet: GainNode];
  private levelled: MusicStyle;
  private lastLead = -1;
  /** Recent pad voices and when they end, so a resolution can release the ones it cuts across. */
  private readonly pads: { gain: GainNode | null; end: number }[] = Array.from({ length: 16 }, () => ({ gain: null, end: 0 }));
  private padHead = 0;
  private readonly tmp = { buffer: null as AudioBuffer | null, rate: 1 };
  private readonly rng: Rng;

  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    verbSend: AudioNode,
    private readonly bank: SoundBank,
    seed: number,
    style: MusicStyle = 'menu',
    private readonly rack: Rack | null = null,
  ) {
    this.transport = new Transport(110, 0.54);
    this.composer = new Composer(seed, style);
    this.rng = new Rng(seed ^ 0x51ed);
    this.level = [ctx.createGain(), ctx.createGain()];
    this.level[0].connect(out);
    this.level[1].connect(verbSend);
    for (const g of this.level) g.gain.value = dbToGain(STYLE_DB[style]);
    this.levelled = style;
    const [dry, wet] = this.level;
    for (const s of STEMS) {
      const input = ctx.createGain();
      input.gain.value = dbToGain(STEM_MIX[s].gainDb);
      const layer = ctx.createGain();
      layer.gain.value = 0;
      const lanesTo = (to: AudioNode, gain = 1): GainNode[] =>
        LANES.map((v) => {
          const g = ctx.createGain();
          g.gain.value = v * gain;
          g.connect(to);
          return g;
        });
      const lanes = lanesTo(input);
      const seats = s.startsWith('drums')
        ? SEATS.map((pan) => {
            const p = ctx.createStereoPanner();
            p.pan.value = pan;
            p.connect(input);
            // Panning divides what the middle has twice.
            return lanesTo(p, Math.SQRT2);
          })
        : [];
      const send = ctx.createGain();
      send.gain.value = STEM_MIX[s].verb;
      layer.connect(dry);
      layer.connect(send);
      send.connect(wet);
      this.stems[s] = { input, layer, lanes, seats, target: 0, audibleUntil: 0 };
    }
    const pump = (s: Stem): GainNode => {
      const g = ctx.createGain();
      g.connect(this.stems[s].layer);
      return g;
    };
    const [pads, keys, arp] = [pump('pads'), pump('keys'), pump('arp')];
    this.pumped = [
      { gain: pads.gain, challenge: 0.5, play: 0.66 },
      { gain: keys.gain, challenge: 0.8, play: 0.88 },
      { gain: arp.gain, challenge: 0.72, play: 0.8 },
    ];
    // Pads: a gentle low-pass and a stereo chorus.
    const padTone = this.filter('lowpass', 2400, 0.5);
    this.stems.pads.input.connect(padTone);
    this.chorus(padTone, pads);
    // Keys: a touch of darkening.
    const keysTone = this.filter('lowpass', 6500, 0.5);
    this.stems.keys.input.connect(keysTone);
    keysTone.connect(keys);
    // Arpeggio: darker in the menu, through a dotted-eighth ping-pong.
    this.arpTone = this.filter('lowpass', 6500, 0.6);
    this.stems.arp.input.connect(this.arpTone);
    this.arpTone.connect(arp);
    this.pingPong(this.stems.arp.layer, dry, 0.32, 0.38);
    // Lead: a quieter echo of its own.
    this.stems.lead.input.connect(this.stems.lead.layer);
    this.pingPong(this.stems.lead.layer, dry, 0.16, 0.28);
    for (const s of ['bass', 'drumsCore', 'drumsFull'] as const) this.stems[s].input.connect(this.stems[s].layer);
    for (const id of GUEST_IDS) this.guests[id] = this.guestStrip(GUESTS[id]);
  }

  get running(): boolean {
    return this.transport.running;
  }

  /** Start the transport at audio time `time`, with the first bar planned at once. */
  start(time: number): void {
    this.transport.start(time);
    this.planStart = -STEPS_PER_BAR;
  }

  setStyle(style: MusicStyle): void {
    this.composer.setStyle(style);
  }

  /** A crash into the next bar (a flow level gained), if the drums are in. */
  accent(): void {
    this.composer.accent();
  }

  /** The last ring: land on the tonic at the next beat that is not yet scheduled. */
  resolve(): void {
    if (!this.transport.running) return;
    let hit = this.transport.next;
    while (hit % 4 !== 0) hit++;
    this.composer.resolve(this.plan, hit - this.planStart);
    // Pads already scheduled past the hit would sustain under the tonic: release them there.
    this.releasePads(this.transport.timeOf(hit));
  }

  /** Let go of every pad that would sound past audio time `t`. */
  releasePads(t: number): void {
    for (const p of this.pads) {
      if (!p.gain || p.end <= t) continue;
      p.gain.gain.cancelScheduledValues(t);
      p.gain.gain.setTargetAtTime(0, t, 0.08);
      p.end = t;
    }
  }

  /** The chord sounding at audio time `t` (the tonic before the music starts). */
  chordAt(t: number): Chord {
    let best: ChordMark | null = null;
    for (let i = 0; i < this.chords.length; i++) {
      const c = this.chords[i];
      if (c.time <= t && (!best || c.time > best.time)) best = c;
    }
    if (!best) return TONIC;
    return t < best.half ? best.a : best.b;
  }

  /** The bar being played and its position, for display. */
  position(t: number): { bar: number; beat: number } {
    const step = this.transport.running ? this.transport.stepAt(t) : 0;
    return { bar: Math.floor(step / STEPS_PER_BAR), beat: Math.floor((step % STEPS_PER_BAR) / 4) };
  }

  /**
   * Fade the stems toward `targets` (0–1 per stem, in `STEMS` order). Rising layers come in on the
   * next beat (the lead on the next bar); falling ones fade out from now.
   */
  setTargets(targets: ArrayLike<number>, now: number): void {
    for (let i = 0; i < STEMS.length; i++) {
      const chain = this.stems[STEMS[i]];
      const target = targets[i];
      if (Math.abs(target - chain.target) < 1e-3) continue;
      const g = chain.layer.gain;
      g.cancelScheduledValues(now);
      if (target > chain.target && this.transport.running) {
        const at = STEMS[i] === 'lead' ? this.nextBarTime(now) : this.transport.nextBeatTime(now);
        g.setTargetAtTime(target, Math.max(now, at), 0.12);
      } else {
        g.setTargetAtTime(target, now, target > chain.target ? 0.12 : 0.6);
      }
      // Five time constants of the fade-out: 0.7 % of the level, about −43 dB.
      chain.audibleUntil = target > 0.001 ? Infinity : now + 3;
      chain.target = target;
    }
  }

  /** The layer target last set for a stem. */
  target(stem: Stem): number {
    return this.stems[stem].target;
  }

  /**
   * Schedule every step due before `now + LOOKAHEAD`, and none at or after `until`. Allocates only the
   * nodes of the notes it plays.
   */
  pump(now: number, until = Infinity): void {
    const tr = this.transport;
    if (!tr.running) return;
    tr.beginWindow(now, Math.min(LOOKAHEAD, until - now - 1e-4), MAX_LATE);
    // Bars crossed during a hitch are still planned (silently), so the form stays on track.
    for (let s = tr.skipFrom; s < tr.skipTo; s++) if (s % STEPS_PER_BAR === 0) this.nextBar(s);
    for (let step = tr.take(); step >= 0; step = tr.take()) {
      if (step % STEPS_PER_BAR === 0 || step - this.planStart >= STEPS_PER_BAR) this.nextBar(step - (step % STEPS_PER_BAR));
      this.playStep(step);
    }
  }

  private nextBar(step: number): void {
    this.composer.energy = this.energy;
    this.composer.planBar(this.plan);
    this.planStart = step;
    const t = this.transport.timeOf(step);
    const mark = this.chords[this.chordHead];
    this.chordHead = (this.chordHead + 1) % this.chords.length;
    mark.time = t;
    mark.half = this.transport.timeOf(step + STEPS_PER_BAR / 2);
    mark.a = this.plan.chordA;
    mark.b = this.plan.chordB;
    const soft = this.plan.style === 'menu' || this.plan.style === 'results';
    this.arpTone.frequency.setTargetAtTime(soft ? 1700 : 6500, t, 0.3);
    if (this.plan.style !== this.levelled) {
      this.levelled = this.plan.style;
      for (const g of this.level) g.gain.setTargetAtTime(dbToGain(STYLE_DB[this.levelled]), t, 0.1);
    }
  }

  private playStep(step: number): void {
    const local = step - this.planStart;
    if (local < 0 || local >= STEPS_PER_BAR) return;
    const t = this.transport.timeOf(step);
    const plan = this.plan;
    for (let i = 0; i < plan.count; i++) {
      const n = plan.notes[i];
      if (n.step !== local) continue;
      if (n.who) this.playGuest(n, n.who, t + n.nudge);
      else {
        if (plan.pump && n.drum === 'kick' && n.stem === 'drumsCore' && n.vel > 0.5) this.stepBack(t, plan.style === 'challenge');
        this.playNote(n, t + n.nudge);
      }
    }
  }

  /** The kick drum has the floor. */
  private stepBack(t: number, challenge: boolean): void {
    if (this.stems.drumsCore.target < 0.5) return;
    for (const p of this.pumped) {
      p.gain.setTargetAtTime(challenge ? p.challenge : p.play, t, 0.008);
      p.gain.setTargetAtTime(1, t + 0.055, 0.085);
    }
  }

  /** A note by one of the band. */
  private playGuest(n: NoteEvent, who: GuestId, t: number): void {
    const chain = this.stems[n.stem];
    if (!this.rack || (chain.target <= 0.001 && t > chain.audibleUntil)) return;
    const s = this.guests[who];
    const { i, lufs, loose = 0 } = s.guest;
    const late = loose ? ((this.rng.next() * 2 - 1) * loose) / 1000 : 0;
    const at = Math.max(t + late, this.ctx.currentTime);
    const v = s.drum ? otherStroke(i, s.lastTake, this.rng.next()) : takeFor(i, n.midi);
    s.lastTake = v;
    strike(this.ctx, this.rack, s.input, i, v, at, s.drum ? Infinity : t + late + n.dur * this.transport.stepDuration, s.drum ? 1 : rateFor(i, v, n.midi), gainFor(i, v, lufs, n.vel));
  }

  private playNote(n: NoteEvent, t: number): void {
    const chain = this.stems[n.stem];
    // A silent stem schedules nothing; a fading one plays on under its fade.
    if (chain.target <= 0.001 && t > chain.audibleUntil) return;
    const dur = n.dur * this.transport.stepDuration;
    switch (n.stem) {
      case 'pads': {
        const slot = this.pads[this.padHead];
        this.padHead = (this.padHead + 1) % this.pads.length;
        slot.gain = playPadNote(this.ctx, chain.input, t, n.midi, dur, n.vel * 0.22);
        slot.end = t + dur;
        return;
      }
      case 'lead':
        playLeadNote(this.ctx, chain.input, t, n.midi, dur, n.vel * 0.5, n.glide ? this.lastLead : -1);
        this.lastLead = n.midi;
        return;
      case 'bass':
        this.sampleNote(chain, n.long ? 'bassLong' : 'bassShort', n, t);
        return;
      case 'keys':
        this.sampleNote(chain, n.long ? 'keysLong' : 'keysShort', n, t);
        return;
      case 'arp':
        this.sampleNote(chain, 'pluck', n, t);
        return;
      default: {
        const list = this.bank.drums.get(n.drum);
        if (!list || list.length === 0) return;
        const seat = SEAT[n.drum];
        this.play(seat === undefined ? chain.lanes : chain.seats[seat], list[Math.floor(this.rng.next() * list.length)], 1, n.vel, t);
      }
    }
  }

  private sampleNote(chain: StemChain, family: NoteFamily, n: NoteEvent, t: number): void {
    if (!this.bank.note(family, n.midi, this.tmp) || !this.tmp.buffer) return;
    this.play(chain.lanes, this.tmp.buffer, this.tmp.rate, n.vel, t);
  }

  private play(lanes: readonly GainNode[], buffer: AudioBuffer, rate: number, vel: number, t: number): void {
    let lane = 0;
    for (let i = 1; i < LANES.length; i++) if (Math.abs(LANES[i] - vel) < Math.abs(LANES[lane] - vel)) lane = i;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (rate !== 1) src.playbackRate.value = rate;
    src.connect(lanes[lane]);
    src.start(Math.max(t, this.ctx.currentTime));
  }

  /** Audio time of the first bar line at or after `now`. */
  nextBarTime(now: number): number {
    const step = this.transport.stepAtOrAfter(now);
    return this.transport.timeOf(Math.ceil(step / STEPS_PER_BAR) * STEPS_PER_BAR);
  }

  /** A guest's place: on one side, or in the middle, where the same signal in both ears is 3 dB too much. */
  private guestStrip(guest: Guest): GuestStrip {
    const { ctx } = this;
    let place: AudioNode;
    if (guest.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = guest.pan;
      place = p;
    } else {
      const g = ctx.createGain();
      g.gain.value = Math.SQRT1_2;
      place = g;
    }
    place.connect(this.stems[guest.stem].layer);
    let input = place;
    if (guest.above) {
      input = this.filter('highpass', guest.above, 0.7);
      input.connect(place);
    }
    return { guest, input, drum: isDrum(guest.i), lastTake: -1 };
  }

  private filter(type: BiquadFilterType, f: number, q: number): BiquadFilterNode {
    const b = kRate(this.ctx.createBiquadFilter());
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  /** Dry in the middle, two slowly modulated short delays left and right. */
  private chorus(input: AudioNode, output: AudioNode): void {
    const ctx = this.ctx;
    const dry = ctx.createGain();
    dry.gain.value = 0.7;
    input.connect(dry);
    dry.connect(output);
    const merger = ctx.createChannelMerger(2);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    merger.connect(wet);
    wet.connect(output);
    const voices: [number, number, number][] = [
      [0.012, 0.31, 0.002],
      [0.017, 0.43, 0.0025],
    ];
    voices.forEach(([delay, rate, depth], i) => {
      const d = ctx.createDelay(0.05);
      d.delayTime.value = delay;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const g = ctx.createGain();
      g.gain.value = depth;
      lfo.connect(g);
      g.connect(d.delayTime);
      lfo.start(0);
      input.connect(d);
      d.connect(merger, 0, i);
    });
  }

  /** A dotted-eighth ping-pong echo with darker repeats. */
  private pingPong(input: AudioNode, output: AudioNode, wet: number, feedback: number): void {
    const ctx = this.ctx;
    const time = (60 / 110) * 0.75;
    const send = ctx.createGain();
    send.gain.value = wet;
    const left = ctx.createDelay(1);
    left.delayTime.value = time;
    const right = ctx.createDelay(1);
    right.delayTime.value = time;
    const tone = this.filter('lowpass', 2600, 0.5);
    const fbL = ctx.createGain();
    fbL.gain.value = feedback;
    const fbR = ctx.createGain();
    fbR.gain.value = feedback;
    const merger = ctx.createChannelMerger(2);
    input.connect(send);
    send.connect(tone);
    tone.connect(left);
    left.connect(fbL);
    fbL.connect(right);
    right.connect(fbR);
    fbR.connect(left);
    left.connect(merger, 0, 0);
    right.connect(merger, 0, 1);
    merger.connect(output);
  }
}
