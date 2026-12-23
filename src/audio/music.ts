/**
 * The soundtrack player (DESIGN §13.2): turns the composer's bars into sound against the audio
 * clock. A lookahead scheduler hands it each sixteenth a little ahead of time; sampled stems
 * (drums, bass, stabs, arpeggio) play buffers from the bank through velocity lanes, the pads and
 * the lead are real-time voices. Each stem has a layer gain the system fades in and out by the
 * game's state: fades in start on the next beat (the lead's on the next bar), fades out are slow.
 *
 * It runs on any BaseAudioContext, so the sandbox renders the same music offline.
 */
import { Composer, BarPlan, type MusicStyle, type NoteEvent } from './composer';
import { STEMS, STEM_MIX, dbToGain, type Stem } from './mix';
import { STEPS_PER_BAR, Transport } from './scheduler';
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

interface StemChain {
  /** Where notes go. */
  input: GainNode;
  /** The layer fader the system moves. */
  layer: GainNode;
  lanes: GainNode[];
  /** Last target given, for change detection. */
  target: number;
  /**
   * While a layer fades out its notes go on being scheduled until the fade is inaudible, so the
   * fade is a fade and not a cut at the end of the lookahead.
   */
  audibleUntil: number;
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
  private readonly padPump: GainNode;
  private readonly arpTone: BiquadFilterNode;
  private readonly chords: ChordMark[] = Array.from({ length: 8 }, () => ({ time: Infinity, half: Infinity, a: TONIC, b: TONIC }));
  private chordHead = 0;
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
  ) {
    this.transport = new Transport(110, 0.54);
    this.composer = new Composer(seed, style);
    this.rng = new Rng(seed ^ 0x51ed);
    for (const s of STEMS) {
      const input = ctx.createGain();
      input.gain.value = dbToGain(STEM_MIX[s].gainDb);
      const layer = ctx.createGain();
      layer.gain.value = 0;
      const lanes = LANES.map((v) => {
        const g = ctx.createGain();
        g.gain.value = v;
        g.connect(input);
        return g;
      });
      const send = ctx.createGain();
      send.gain.value = STEM_MIX[s].verb;
      layer.connect(out);
      layer.connect(send);
      send.connect(verbSend);
      this.stems[s] = { input, layer, lanes, target: 0, audibleUntil: 0 };
    }
    // Pads: a gentle low-pass and a stereo chorus, then the pump (the challenge's sidechain feel).
    this.padPump = ctx.createGain();
    this.padPump.connect(this.stems.pads.layer);
    const padTone = this.filter('lowpass', 2400, 0.5);
    this.stems.pads.input.connect(padTone);
    this.chorus(padTone, this.padPump);
    // Keys: a touch of darkening.
    const keysTone = this.filter('lowpass', 6500, 0.5);
    this.stems.keys.input.connect(keysTone);
    keysTone.connect(this.stems.keys.layer);
    // Arpeggio: darker in the menu, through a dotted-eighth ping-pong.
    this.arpTone = this.filter('lowpass', 6500, 0.6);
    this.stems.arp.input.connect(this.arpTone);
    this.arpTone.connect(this.stems.arp.layer);
    this.pingPong(this.stems.arp.layer, out, 0.32, 0.38);
    // Lead: a quieter echo of its own.
    this.stems.lead.input.connect(this.stems.lead.layer);
    this.pingPong(this.stems.lead.layer, out, 0.16, 0.28);
    for (const s of ['bass', 'drumsCore', 'drumsFull'] as const) this.stems[s].input.connect(this.stems[s].layer);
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
  }

  private playStep(step: number): void {
    const local = step - this.planStart;
    if (local < 0 || local >= STEPS_PER_BAR) return;
    const t = this.transport.timeOf(step);
    const plan = this.plan;
    if (plan.pump && local % 4 === 0) {
      const g = this.padPump.gain;
      g.setTargetAtTime(0.55, t, 0.01);
      g.setTargetAtTime(1, t + 0.06, 0.09);
    }
    for (let i = 0; i < plan.count; i++) {
      const n = plan.notes[i];
      if (n.step === local) this.playNote(n, t + n.nudge);
    }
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
        this.play(chain, list[Math.floor(this.rng.next() * list.length)], 1, n.vel, t);
      }
    }
  }

  private sampleNote(chain: StemChain, family: NoteFamily, n: NoteEvent, t: number): void {
    if (!this.bank.note(family, n.midi, this.tmp) || !this.tmp.buffer) return;
    this.play(chain, this.tmp.buffer, this.tmp.rate, n.vel, t);
  }

  private play(chain: StemChain, buffer: AudioBuffer, rate: number, vel: number, t: number): void {
    let lane = 0;
    for (let i = 1; i < LANES.length; i++) if (Math.abs(LANES[i] - vel) < Math.abs(LANES[lane] - vel)) lane = i;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (rate !== 1) src.playbackRate.value = rate;
    src.connect(chain.lanes[lane]);
    src.start(Math.max(t, this.ctx.currentTime));
  }

  /** Audio time of the first bar line at or after `now`. */
  nextBarTime(now: number): number {
    const step = this.transport.stepAtOrAfter(now);
    return this.transport.timeOf(Math.ceil(step / STEPS_PER_BAR) * STEPS_PER_BAR);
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
