/**
 * Voice limiting for one-shots (DESIGN §13.1): a fixed set of channels, a cap on how many voices
 * sound at once, and a cap per sound. When the per-sound cap is hit, the oldest voice of that sound
 * is stolen. When the global cap is hit, the oldest voice of the lowest priority is stolen, but
 * never one of higher priority than the newcomer: then the newcomer is dropped. A stolen voice
 * keeps its channel for a short release, so the player can fade it out without a click, while the
 * newcomer takes a free channel.
 *
 * Pure bookkeeping in typed arrays (nothing allocates per call): tested in Node.
 */
export class VoicePool {
  /** Sound id per channel; −1 when free. */
  readonly sound: Int32Array;
  readonly start: Float64Array;
  readonly end: Float64Array;
  readonly priority: Float32Array;
  /** 1 while a stolen voice fades out. */
  readonly releasing: Uint8Array;
  /** The channel the last `allocate` stole (the player fades it out), or −1. */
  stolen = -1;

  constructor(
    readonly capacity: number,
    readonly maxActive: number,
    readonly releaseTime = 0.03,
  ) {
    this.sound = new Int32Array(capacity).fill(-1);
    this.start = new Float64Array(capacity);
    this.end = new Float64Array(capacity);
    this.priority = new Float32Array(capacity);
    this.releasing = new Uint8Array(capacity);
  }

  /**
   * Find a channel for a new voice of `sound` that starts at `startAt` (≥ `now`) and lasts
   * `duration` seconds. Returns the channel, or −1 when the voice should be dropped.
   */
  allocate(sound: number, now: number, startAt: number, duration: number, priority: number, maxPerSound: number): number {
    this.stolen = -1;
    this.expire(now);
    let same = 0;
    let oldestSame = -1;
    let active = 0;
    for (let ch = 0; ch < this.capacity; ch++) {
      if (this.sound[ch] < 0 || this.releasing[ch]) continue;
      active++;
      if (this.sound[ch] === sound) {
        same++;
        if (oldestSame < 0 || this.start[ch] < this.start[oldestSame]) oldestSame = ch;
      }
    }
    if (maxPerSound > 0 && same >= maxPerSound) {
      this.steal(oldestSame, now);
    } else if (active >= this.maxActive) {
      let victim = -1;
      for (let ch = 0; ch < this.capacity; ch++) {
        if (this.sound[ch] < 0 || this.releasing[ch] || this.priority[ch] > priority) continue;
        if (
          victim < 0 ||
          this.priority[ch] < this.priority[victim] ||
          (this.priority[ch] === this.priority[victim] && this.start[ch] < this.start[victim])
        )
          victim = ch;
      }
      if (victim < 0) return -1;
      this.steal(victim, now);
    }
    for (let ch = 0; ch < this.capacity; ch++) {
      if (this.sound[ch] >= 0) continue;
      this.sound[ch] = sound;
      this.start[ch] = startAt;
      this.end[ch] = startAt + duration;
      this.priority[ch] = priority;
      this.releasing[ch] = 0;
      return ch;
    }
    return -1;
  }

  /** Voices sounding (not releasing) at `now`. */
  activeCount(now: number): number {
    this.expire(now);
    let n = 0;
    for (let ch = 0; ch < this.capacity; ch++) if (this.sound[ch] >= 0 && !this.releasing[ch]) n++;
    return n;
  }

  /** Voices of one sound sounding at `now`. */
  countOf(sound: number, now: number): number {
    this.expire(now);
    let n = 0;
    for (let ch = 0; ch < this.capacity; ch++) if (this.sound[ch] === sound && !this.releasing[ch]) n++;
    return n;
  }

  /** Forget every voice (after the audio context restarts, say). */
  clear(): void {
    this.sound.fill(-1);
    this.releasing.fill(0);
    this.stolen = -1;
  }

  private steal(ch: number, now: number): void {
    this.releasing[ch] = 1;
    this.end[ch] = Math.min(this.end[ch], now + this.releaseTime);
    this.stolen = ch;
  }

  private expire(now: number): void {
    for (let ch = 0; ch < this.capacity; ch++) {
      if (this.sound[ch] >= 0 && this.end[ch] <= now) {
        this.sound[ch] = -1;
        this.releasing[ch] = 0;
      }
    }
  }
}
