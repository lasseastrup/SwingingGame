/**
 * The band, live: a piece of the score being played, note by note, from the takes in the rack. Every
 * player has a strip on the desk (fader, tone, place, hall, echo); the whole piece has one fader more,
 * so that it can leave the room, fall over or be cut off.
 *
 * Notes are scheduled against the audio clock a little ahead of time, like the adaptive music's; a
 * frame that hangs for longer than that costs the notes it hung over, never the place in the tune.
 * What a note sounds like is decided by the same functions the study tool uses (`sampler.ts`,
 * `secondsAt`), so what was measured there is what plays here.
 */
import type { Rng } from '../../core/rng';
import { LOOKAHEAD, MAX_LATE } from '../music';
import { kRate } from '../synth/kit';
import { TONIC, type Chord } from '../theory';
import type { Note } from './notation';
import type { Rack } from './rack';
import { gainFor, rateFor, takeForNote } from './sampler';
import { otherStroke, strike } from './strike';
import { isDrum, secondsAt, type Compiled, type Track } from './types';

const BAR = 16;
/** A slide from one slurred note to the next takes about this long (s). */
const SLUR = 0.028;
/** A layer stays this long after it is no longer wanted (s), and must be this much less wanted. */
const LAYER_HOLD = 4;
const LAYER_SLACK = 0.08;
/** Voices remembered, so that they can sag. */
const MEMORY = 64;

interface Strip {
  track: Track;
  /** Where notes go: the layer's fader. */
  fader: GainNode;
  pump: AudioParam | null;
  pumpTo: number;
  drum: boolean;
  /** The next note, and how often the tune has gone round. */
  next: number;
  lap: number;
  /** The first note after the loop's beginning. */
  again: number;
  lastTake: number;
  /** Playing; heard until (audio time) if not. */
  on: boolean;
  heardUntil: number;
  unwantedSince: number;
}

interface Voice {
  src: AudioBufferSourceNode | null;
  rate: number;
  end: number;
}

/** Leaving faster than this (s) is a cut on the beat. */
const CUT = 0.15;
/** Closer to its end than this (s) nobody can be called back: the fader is about to close. */
const TOO_LATE = 0.05;

/**
 * Close a fader within `seconds` of `at`. A cut is over just before `at`: whatever was going to sound
 * there may already be scheduled, and two downbeats at once are a stumble.
 */
export function close(p: AudioParam, at: number, seconds: number): void {
  const cut = seconds < CUT;
  const from = cut ? at - 0.015 : at;
  p.cancelScheduledValues(from);
  p.setTargetAtTime(0, from, cut ? 0.003 : seconds / 4);
}

export class Performance {
  /** Audio time from which on nothing new is played. */
  endsAt = Infinity;
  private origin = 0;
  private started = false;
  /** When it has rung out and can be taken apart. */
  private goneAt = Infinity;
  private readonly bus: GainNode;
  /** Whoever stands in the middle: as loud in the room as anybody else, so 3 dB less on either side. */
  private readonly middle: GainNode;
  private readonly hall: GainNode;
  private readonly strips: Strip[];
  private readonly kicks: boolean;
  private readonly voices: Voice[] = Array.from({ length: MEMORY }, () => ({ src: null, rate: 1, end: 0 }));
  private head = 0;

  /**
   * @param out where it is heard, `send` the hall
   * @param gainDb on top of the piece's own level
   */
  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    send: AudioNode,
    private readonly rack: Rack,
    private readonly rng: Rng,
    readonly c: Compiled,
    private readonly gainDb: number,
  ) {
    this.bus = this.gain(1, out);
    this.middle = this.gain(Math.SQRT1_2, this.bus);
    this.hall = this.gain(1, send);
    const echo = c.tracks.some((t) => t.player.echo) ? this.echo((60 / c.piece.bpm) * 0.75) : null;
    this.strips = c.tracks.map((t) => this.strip(t, echo));
    this.kicks = this.strips.some((s) => s.pump);
    rack.hold(c);
  }

  /** Play from `step` on, which sounds at audio time `at`. */
  start(at: number, step = 0): void {
    this.origin = at - secondsAt(this.c.piece, step);
    this.started = true;
    for (const s of this.strips) {
      const { notes } = s.track;
      s.lap = 0;
      s.next = 0;
      while (s.next < notes.length && notes[s.next].at < step - 1e-6) s.next++;
    }
  }

  /** Audio time of a step; steps go on counting when the tune goes round. */
  timeOf(step: number): number {
    return this.origin + secondsAt(this.c.piece, step);
  }

  /** The step sounding at audio time `t`. */
  stepAt(t: number): number {
    const sixteenth = 15 / this.c.piece.bpm;
    let s = Math.max(0, Math.floor((t - this.origin) / sixteenth));
    while (this.timeOf(s) <= t) s++;
    while (s > 0 && this.timeOf(s) > t) s--;
    return s;
  }

  /** The first multiple of `every` sixteenths (4 a beat, 16 a bar) at or after `t`: its audio time. */
  nextTime(t: number, every: number): number {
    let s = Math.floor(this.stepAt(t) / every) * every;
    while (this.timeOf(s) < t) s += every;
    return this.timeOf(s);
  }

  /** Where in the written piece it is (sixteenths from its beginning). */
  place(t: number): number {
    const { steps, loopStep } = this.c;
    const s = this.stepAt(t);
    if (s < steps) return s;
    return loopStep < 0 ? steps : loopStep + ((s - steps) % (steps - loopStep));
  }

  chordAt(t: number): Chord {
    return this.c.chords[Math.min(this.c.chords.length - 1, Math.floor(this.place(t) / (BAR / 2)))] ?? TONIC;
  }

  /** Whether it has played its last note and everything has rung out; then it is taken apart. */
  over(now: number): boolean {
    if (now < this.goneAt) return false;
    this.rack.release(this.c);
    // An offline render is still to come when the last note has been written down.
    if (this.ctx.currentTime >= this.goneAt) {
      this.bus.disconnect();
      this.hall.disconnect();
    }
    return true;
  }

  /** Schedule what is due before `now + LOOKAHEAD`. */
  pump(now: number): void {
    if (!this.started) return;
    const horizon = Math.min(now + LOOKAHEAD, this.endsAt);
    const { piece, steps, loopStep } = this.c;
    let playing = false;
    for (const s of this.strips) {
      const { notes } = s.track;
      for (;;) {
        if (s.next >= notes.length) {
          if (loopStep < 0 || s.again >= notes.length) break;
          s.next = s.again;
          s.lap++;
        }
        const n = notes[s.next];
        const shift = s.lap * (steps - loopStep);
        const t = this.origin + secondsAt(piece, n.at + shift);
        if (t >= horizon) {
          playing = true;
          break;
        }
        s.next++;
        if (t < now - MAX_LATE || (!s.on && t > s.heardUntil)) continue;
        this.note(s, n, shift, t, now);
      }
    }
    // A piece that does not go round takes itself apart when it is done.
    if (!playing && loopStep < 0 && this.goneAt === Infinity) this.goneAt = this.timeOf(steps) + 3;
  }

  /** How busy the music should be, 0–1: brings players in and lets them rest. */
  drive(x: number, now: number): void {
    for (const s of this.strips) {
      const { from = 0, until = 1 } = s.track.player;
      if (from <= 0 && until >= 1) continue;
      const wanted = x >= from && x <= until;
      const slack = x >= from - LAYER_SLACK && x <= until + LAYER_SLACK;
      if (wanted === s.on) {
        s.unwantedSince = -1;
        continue;
      }
      if (wanted) {
        s.on = true;
        s.unwantedSince = -1;
        const at = this.started ? Math.max(now, this.nextTime(now, 4) - 0.02) : now;
        s.fader.gain.cancelScheduledValues(now);
        s.fader.gain.setTargetAtTime(1, at, 0.05);
      } else if (!slack) {
        if (s.unwantedSince < 0) s.unwantedSince = now;
        if (now - s.unwantedSince < LAYER_HOLD) continue;
        s.on = false;
        s.heardUntil = now + 1.8;
        s.fader.gain.cancelScheduledValues(now);
        s.fader.gain.setTargetAtTime(0, now, 0.45);
      }
    }
  }

  /** Before the first note: the layers the piece begins with, at once. */
  begin(x: number): void {
    for (const s of this.strips) {
      const { from = 0, until = 1 } = s.track.player;
      s.on = x >= from && x <= until;
      s.heardUntil = 0;
      s.fader.gain.value = s.on ? 1 : 0;
    }
  }

  /** Leave: nothing new after `at`, and quiet within `seconds` of it. */
  leave(at: number, seconds: number): void {
    if (at >= this.endsAt) return;
    this.endsAt = at;
    close(this.bus.gain, at, seconds);
    close(this.hall.gain, at, seconds);
    this.goneAt = Math.min(this.goneAt, at + seconds * 2 + 0.3);
  }

  /** Called back before it has left: it goes on as if nothing had been said. False if it is too late for that. */
  stay(now: number): boolean {
    if (now > this.endsAt - TOO_LATE) return false;
    this.endsAt = Infinity;
    this.goneAt = Infinity;
    this.bus.gain.cancelScheduledValues(now);
    this.hall.gain.cancelScheduledValues(now);
    return true;
  }

  /** Something has happened that is not in the score: whoever is holding a note lets it sink. */
  sag(now: number): void {
    for (const v of this.voices) {
      if (!v.src || v.end < now) continue;
      const r = v.src.playbackRate;
      r.cancelScheduledValues(now);
      r.setTargetAtTime(v.rate * (0.72 + 0.14 * this.rng.next()), now + 0.05 + this.rng.next() * 0.12, 0.45);
    }
    this.leave(now + 0.05, 1.5);
  }

  // -------------------------------------------------------------------------------------------

  private note(s: Strip, n: Note, shift: number, t: number, now: number): void {
    const p = s.track.player;
    const { piece } = this.c;
    const v = s.drum ? otherStroke(p.i, s.lastTake, this.rng.next()) : takeForNote(p.i, n);
    s.lastTake = v;
    const late = (n.nth * (p.strum ?? 0) + (p.loose ? (this.rng.next() * 2 - 1) * p.loose : 0)) / 1000;
    const at = Math.max(now, t + late);
    const rate = s.drum ? 1 : rateFor(p.i, v, n.midi, p.cents);
    const off = s.drum ? Infinity : this.origin + secondsAt(piece, n.at + n.long + shift) + late;
    const struck = strike(this.ctx, this.rack, s.fader, p.i, v, at, off, rate, gainFor(p.i, v, p.lufs + (piece.gain ?? 0) + this.gainDb, n.vel));
    if (!struck) return;
    if (s.drum) {
      if (this.kicks && (p.i === 'kick' || p.i === 'softKick')) this.duck(at, n.vel);
      return;
    }
    if (n.to) {
      for (const [step, midi] of n.to) {
        struck.src.playbackRate.setTargetAtTime(rateFor(p.i, v, midi, p.cents), this.origin + secondsAt(piece, step + shift) - 0.012, SLUR / 2.5);
      }
    }
    const slot = this.voices[this.head];
    this.head = (this.head + 1) % MEMORY;
    slot.src = struck.src;
    slot.rate = rate;
    slot.end = struck.end;
  }

  /** The kick drum has the floor: whoever steps back for it does so now. */
  private duck(at: number, vel: number): void {
    for (const s of this.strips) {
      if (!s.pump) continue;
      s.pump.setTargetAtTime(1 - (1 - s.pumpTo) * vel, at, 0.006);
      s.pump.setTargetAtTime(1, at + 0.035, 0.075);
    }
  }

  private strip(track: Track, echo: AudioNode | null): Strip {
    const { ctx } = this;
    const p = track.player;
    const fader = ctx.createGain();
    let tail: AudioNode = fader;
    const then = <T extends AudioNode>(n: T): T => {
      tail.connect(n);
      tail = n;
      return n;
    };
    if (p.radio) {
      // A small loudspeaker in a wooden box.
      then(this.filter('highpass', 240, 0.7));
      then(this.filter('lowpass', 3400, 0.8));
      const honk = then(this.filter('peaking', 1300, 1));
      honk.gain.value = 4;
    }
    if (p.tone) then(this.filter('lowpass', p.tone, 0.5));
    const pump = p.pump ? then(ctx.createGain()) : null;
    // The hall and the echo hear everybody from in front.
    if (p.hall) tail.connect(this.gain(p.hall, this.hall));
    if (p.echo && echo) tail.connect(this.gain(p.echo, echo));
    if (p.pan && typeof ctx.createStereoPanner === 'function') {
      then(ctx.createStereoPanner()).pan.value = p.pan;
      tail.connect(this.bus);
    } else tail.connect(this.middle);
    const { loopStep } = this.c;
    const again = track.notes.findIndex((n) => n.at >= loopStep - 1e-6);
    return {
      track,
      fader,
      pump: pump?.gain ?? null,
      pumpTo: Math.pow(10, -(p.pump ?? 0) / 20),
      drum: isDrum(p.i),
      next: 0,
      lap: 0,
      again: again < 0 ? track.notes.length : again,
      lastTake: -1,
      on: true,
      heardUntil: 0,
      unwantedSince: -1,
    };
  }

  /** From side to side, a dotted eighth apart, a little darker each time. */
  private echo(time: number): AudioNode {
    const { ctx } = this;
    const input = this.filter('lowpass', 3600, 0.5);
    const left = ctx.createDelay(1.5);
    left.delayTime.value = time;
    const right = ctx.createDelay(1.5);
    right.delayTime.value = time;
    const merger = ctx.createChannelMerger(2);
    input.connect(left);
    const over = this.filter('lowpass', 3600, 0.5);
    left.connect(over);
    over.connect(right);
    right.connect(this.gain(0.42, left));
    left.connect(merger, 0, 0);
    right.connect(merger, 0, 1);
    merger.connect(this.bus);
    merger.connect(this.gain(0.3, this.hall));
    return input;
  }

  private gain(v: number, to: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  }

  private filter(type: BiquadFilterType, f: number, q: number): BiquadFilterNode {
    const b = kRate(this.ctx.createBiquadFilter());
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
}
