/**
 * One-shot playback through a fixed set of voice channels (DESIGN §13.1). Each channel is a gain,
 * a stereo panner and a reverb send, made once and reused; a one-shot only creates its buffer
 * source, which Web Audio requires to be new each time. The voice pool decides which channel a
 * sound gets and which voice to steal; a stolen voice fades out in a few milliseconds.
 */
import { VoicePool } from './voices';

export class SfxPlayer {
  readonly pool: VoicePool;
  private readonly gains: GainNode[] = [];
  private readonly pans: (StereoPannerNode | null)[] = [];
  private readonly sends: (GainNode | null)[] = [];
  private readonly sources: (AudioBufferSourceNode | null)[] = [];

  /**
   * @param dest where the channels' dry signal goes
   * @param send where their reverb sends go (null: no sends)
   */
  constructor(
    private readonly ctx: BaseAudioContext,
    dest: AudioNode,
    send: AudioNode | null,
    channels: number,
    maxActive: number,
  ) {
    // A stolen voice is stopped after 30 ms; its channel is free again only after 35.
    this.pool = new VoicePool(channels, maxActive, 0.035);
    const canPan = typeof ctx.createStereoPanner === 'function';
    for (let i = 0; i < channels; i++) {
      const g = ctx.createGain();
      g.gain.value = 0;
      let p: StereoPannerNode | null = null;
      if (canPan) {
        p = ctx.createStereoPanner();
        g.connect(p);
        p.connect(dest);
      } else g.connect(dest);
      let s: GainNode | null = null;
      if (send) {
        s = ctx.createGain();
        s.gain.value = 0;
        (p ?? g).connect(s);
        s.connect(send);
      }
      this.gains.push(g);
      this.pans.push(p);
      this.sends.push(s);
      this.sources.push(null);
    }
  }

  /**
   * Play `buffer` at audio time `when` (≥ `now`, the audio clock's present). Returns false when the
   * voice limiter dropped it.
   *
   * @param sound a small integer naming the sound, for its voice cap
   */
  play(
    sound: number,
    buffer: AudioBuffer,
    now: number,
    when: number,
    gain: number,
    pan: number,
    rate: number,
    verb: number,
    priority: number,
    maxVoices: number,
  ): boolean {
    const at = Math.max(when, now);
    const ch = this.pool.allocate(sound, now, at, buffer.duration / rate, priority, maxVoices);
    if (this.pool.stolen >= 0) this.fadeOut(this.pool.stolen, now);
    if (ch < 0) return false;
    const g = this.gains[ch].gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(gain, at);
    const p = this.pans[ch];
    if (p) {
      p.pan.cancelScheduledValues(now);
      p.pan.setValueAtTime(pan < -1 ? -1 : pan > 1 ? 1 : pan, at);
    }
    const s = this.sends[ch];
    if (s) {
      s.gain.cancelScheduledValues(now);
      s.gain.setValueAtTime(verb, at);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(this.gains[ch]);
    src.start(at);
    this.sources[ch] = src;
    return true;
  }

  /** Voices sounding at `now`. */
  active(now: number): number {
    return this.pool.activeCount(now);
  }

  /** Silence everything at once (the context is going away). */
  stopAll(now: number): void {
    for (let ch = 0; ch < this.sources.length; ch++) this.fadeOut(ch, now);
    this.pool.clear();
  }

  private fadeOut(ch: number, now: number): void {
    const g = this.gains[ch].gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0, now, 0.006);
    const src = this.sources[ch];
    if (src) {
      try {
        src.stop(now + 0.03);
      } catch {
        // Already stopped.
      }
      this.sources[ch] = null;
    }
  }
}
