/**
 * The cast's voices (contracts/story.ts, `VoicePlayer`): the recordings `tools/voice/record.mjs`
 * makes, fetched when they are wanted, decoded, kept a while, and played through the voice bus.
 *
 * A handle's clock is the story's clock, so it must always run: with sound it is the audio clock;
 * before the first gesture, without Web Audio or without a recording it is the wall clock, and the
 * line lasts as long as reading it would. It stands still while the game is paused (`pause`) or put
 * to sleep, and the sound with it: a held line goes on from the syllable it stopped at.
 *
 * Nothing queues: whoever calls `play` decides what follows what. Nothing here throws.
 */
import type { VoiceChannel, VoiceHandle, VoicePlayer } from '../contracts/story';
import { findLine } from '../story/script';
import { crisp } from './crisp';
import type { MixGraph } from './graph';
import { SPEECH_DUCK, volumeToGain, type SpeechDuck } from './mix';
import { SmoothParam, glide } from './params';
import { offlineContextClass, type OfflineContextClass } from './synth/render';
import { buildVoiceBus, type VoiceBus } from './voicebus';
import manifest from './voiceManifest.json';

/** Seconds, the file's hash, the envelope (a base-36 digit each), word starts (1/100 s in base 36). */
type Entry = readonly [number, string, string, string];

const LINES = manifest.lines as unknown as Record<string, Entry | undefined>;
const ENVELOPE_RATE = manifest.rate;

/** Decoded speech kept in memory, in seconds of sound (128 KB each at `DECODE_RATE`). */
const KEEP_SECONDS = 36;
/** Speech needs no more than this, and memory is short on a phone. */
const DECODE_RATE = 32000;
/** How long a line waits for its recording before it is shown as text only (s). */
const PATIENCE = 1.2;
const FETCHES = 3;
/** Barks at once; one more pushes the oldest out. */
const MOST_BARKS = 4;
const FADE = 0.02;
/**
 * A compressor looks 6 ms ahead by holding everything back that long. The recordings begin with 30 ms of
 * nothing: starting that much further in puts the first consonant where it belongs again.
 */
const HELD_BACK: Readonly<Record<VoiceChannel, number>> = { announcer: 0.006, radio: 0.006, world: 0, off: 0 };

/** A comfortable reading speed: what a line takes when nothing can be heard. */
export function readingTime(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1.1, 0.7 + words * 0.34);
}

export interface VoiceOptions {
  /** Where the recordings are (default: `voice/` beside the page). */
  base?: string;
  /** Override `fetch` (tests); null means none. */
  fetch?: ((url: string) => Promise<Response>) | null;
  /** Override the OfflineAudioContext class (tests); null means none. */
  offlineClass?: OfflineContextClass | null;
  /** The wall clock, in seconds (tests). */
  wall?: () => number;
  /** Decoded speech to keep, in seconds of sound (a film keeps all of its lines). */
  keep?: number;
}

interface Loaded {
  buffer: AudioBuffer;
  /** Where the sound begins: some decoders leave the encoder's run-in in, some do not. */
  skip: number;
}

class Line implements VoiceHandle {
  /** Seconds into the line when the clock read `since`. */
  position = 0;
  since = 0;
  /** Waiting for its recording: the clock has not started. */
  waiting = false;
  waitUntil = 0;
  over = false;
  source: AudioBufferSourceNode | null = null;
  gain: GainNode | null = null;
  tone: SmoothParam | null = null;
  near: SmoothParam | null = null;
  side: SmoothParam | null = null;
  street: SmoothParam | null = null;
  pan = 0;
  distance = 5;

  constructor(
    private readonly player: SpeechPlayer,
    readonly id: string,
    readonly length: number,
    readonly channel: VoiceChannel,
    readonly volume: number,
    readonly rate: number,
    /** Something somebody on the pavement calls out: it makes no room for itself. */
    readonly bark: boolean,
  ) {}

  get playing(): boolean {
    return this.player.timeOf(this) < this.length && !this.over;
  }

  get time(): number {
    return this.player.timeOf(this);
  }

  level(): number {
    return this.player.levelOf(this);
  }

  /** Cut it off, or have it leave within `fade` seconds. */
  stop(fade?: number): void {
    this.player.end(this, fade);
  }
}

export class SpeechPlayer implements VoicePlayer {
  private ctx: BaseAudioContext | null = null;
  private bus: VoiceBus | null = null;
  private audioNow: (() => number) | null = null;
  private isRunning: () => boolean = () => false;
  private volume = 1;

  private wall: () => number;
  private readonly fetcher: ((url: string) => Promise<Response>) | null;
  private readonly offlineClass: OfflineContextClass | null;
  private readonly base: string;
  private readonly keepSeconds: number;
  private decoder: OfflineAudioContext | null = null;

  // The clock: whichever source is running, joined without jumps, stopped while held.
  private clock = 0;
  private raw = 0;
  private audible = false;
  private paused = false;
  private asleep = false;

  /** For the audio system: a line has begun; everybody who was held may go on. */
  onLine: ((id: string) => void) | null = null;
  onRelease: (() => void) | null = null;
  private duck: SpeechDuck = SPEECH_DUCK;

  private readonly live: Line[] = [];
  /** Decoded recordings, least recently used first (a Map keeps insertion order). */
  private readonly loaded = new Map<string, Loaded>();
  private keeping = 0;
  private readonly loading = new Map<string, Promise<Loaded | null>>();
  private readonly missing = new Set<string>();
  private queue: string[] = [];
  /** Preloaded and not yet played: these are kept first. */
  private readonly wanted = new Set<string>();

  constructor(o: VoiceOptions = {}) {
    this.wall = o.wall ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);
    this.fetcher = o.fetch === undefined ? (typeof fetch === 'function' && typeof window !== 'undefined' ? (url) => fetch(url) : null) : o.fetch;
    this.offlineClass = o.offlineClass === undefined ? offlineContextClass() : o.offlineClass;
    this.base = o.base ?? `${import.meta.env?.BASE_URL ?? './'}voice/`;
    this.keepSeconds = o.keep ?? KEEP_SECONDS;
    this.raw = this.wall();
  }

  /** The audio system calls this once it has a context. Lines already under way become audible. */
  attach(ctx: BaseAudioContext, graph: MixGraph, now: () => number, isRunning: () => boolean): void {
    this.tick();
    this.ctx = ctx;
    this.bus = buildVoiceBus(ctx, graph, volumeToGain(this.volume));
    this.audioNow = now;
    this.isRunning = isRunning;
    this.pump();
  }

  /**
   * While nothing is audible, go by this clock (s) instead of the wall's: a harness that plays a minute
   * of the game in a second, or a film of it a frame at a time, still hears every line out.
   */
  follow(clock: () => number): void {
    this.tick();
    this.wall = clock;
    this.raw = clock();
  }

  /** The voice setting, 0–1. */
  setVolume(v: number): void {
    this.volume = v;
    if (this.bus && this.audioNow) glide(this.bus.volume.gain, volumeToGain(v), this.audioNow(), 0.05);
  }

  // -------------------------------------------------------------------------------------------
  // VoicePlayer

  duration(id: string): number {
    const e = LINES[id];
    if (e && !this.missing.has(id)) return e[0];
    return readingTime(findLine(id)?.text ?? '');
  }

  /** When each word of a line starts (s), for captions and title cards that want to be on the beat of the voice. */
  words(id: string): readonly number[] {
    const e = LINES[id];
    return e && e[3] ? e[3].split(' ').map((w) => parseInt(w, 36) / 100) : [];
  }

  preload(ids: readonly string[]): void {
    for (const id of ids) {
      if (!LINES[id] || this.missing.has(id)) continue;
      this.wanted.add(id);
      if (!this.loaded.has(id) && !this.loading.has(id) && !this.queue.includes(id)) this.queue.push(id);
    }
    this.pump();
  }

  play(id: string, o: { channel?: VoiceChannel; volume?: number; rate?: number } = {}): VoiceHandle {
    this.tick();
    const channel = o.channel ?? findLine(id)?.channel ?? 'world';
    const bark = id.startsWith('bark.');
    const line = new Line(this, id, this.duration(id), channel, o.volume ?? 1, o.rate && o.rate > 0 ? o.rate : 1, bark);
    line.since = this.clock;
    this.live.push(line);
    this.onLine?.(id);
    if (bark) this.thinBarks();
    this.wanted.delete(id);
    const have = this.touch(id);
    if (have) this.begin(line, have);
    else if (LINES[id] && !this.missing.has(id) && this.canLoad()) {
      line.waiting = true;
      line.waitUntil = this.wall() + PATIENCE;
      void this.load(id).then((r) => {
        if (!line.waiting || line.over) return;
        this.tick();
        line.waiting = false;
        line.since = this.clock;
        if (r) this.begin(line, r);
      });
    }
    this.pump();
    return line;
  }

  place(handle: VoiceHandle, pan: number, distance: number): void {
    if (!(handle instanceof Line) || handle.over) return;
    handle.pan = pan < -1 ? -1 : pan > 1 ? 1 : pan;
    handle.distance = distance > 0 ? distance : 0;
    this.position(handle, false);
  }

  stopAll(): void {
    for (let i = this.live.length - 1; i >= 0; i--) this.end(this.live[i]);
  }

  /** Hold every voice where it is, or let them go on. A line played meanwhile waits for the release. */
  pause(on: boolean): void {
    if (on === this.paused) return;
    this.tick();
    this.paused = on;
    this.holdSources(this.paused || this.asleep);
    if (!on) this.onRelease?.();
  }

  // -------------------------------------------------------------------------------------------
  // For the audio system

  /** How far everything else steps back for a voice from now on, for one that is speaking too. */
  makeRoom(duck: SpeechDuck): void {
    if (duck === this.duck) return;
    this.duck = duck;
    this.tick();
    this.room();
  }

  /** The whole system goes to sleep with the page. The context stops by itself: only the clock needs telling. */
  sleep(on: boolean): void {
    this.tick();
    this.asleep = on;
  }

  /** Once a frame: lets finished lines go. */
  update(): void {
    this.tick();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i];
      if (l.waiting && this.wall() > l.waitUntil && !this.held) {
        // The recording is late: the words go on without it.
        l.waiting = false;
        l.since = this.clock;
      }
      if (this.timeOf(l) >= l.length) this.retire(i);
    }
  }

  /** Lines under way (barks included). */
  get active(): number {
    return this.live.length;
  }

  /** For the bench: what is in memory. */
  get memory(): { lines: number; seconds: number; bytes: number } {
    let bytes = 0;
    for (const l of this.loaded.values()) bytes += l.buffer.length * l.buffer.numberOfChannels * 4;
    return { lines: this.loaded.size, seconds: this.keeping, bytes };
  }

  /** Whether a line is decoded and ready to be said. */
  has(id: string): boolean {
    return this.loaded.has(id);
  }

  /** Resolves when everything asked for so far is decoded or has failed (bench, tests). */
  async settled(): Promise<void> {
    this.pump();
    while (this.loading.size) await Promise.all(this.loading.values());
  }

  timeOf(l: Line): number {
    if (l.over) return l.length;
    if (l.waiting) return 0;
    this.tick();
    const t = l.position + (this.clock - l.since) * l.rate;
    return t < 0 ? 0 : t > l.length ? l.length : t;
  }

  levelOf(l: Line): number {
    const t = this.timeOf(l);
    if (l.over || l.waiting || this.held || t >= l.length) return 0;
    const e = LINES[l.id]?.[2];
    if (!e) {
      // No recording: a mouth that moves at the pace of speech while the line is up.
      const flap = Math.sin(t * 21) * 0.5 + 0.5;
      return flap * (0.55 + 0.35 * Math.sin(t * 5.3 + 1));
    }
    const x = t * ENVELOPE_RATE;
    const i = Math.floor(x);
    const a = digit(e, i);
    return (a + (digit(e, i + 1) - a) * (x - i)) / 35;
  }

  end(l: Line, fade?: number): void {
    const i = this.live.indexOf(l);
    if (i >= 0) this.retire(i, fade);
    l.over = true;
  }

  // -------------------------------------------------------------------------------------------

  private get held(): boolean {
    return this.paused || this.asleep;
  }

  /** Bring the clock up to date, from whichever source is running. */
  private tick(): void {
    const audible = this.audioNow !== null && this.isRunning();
    const raw = audible ? this.audioNow!() : this.wall();
    if (audible !== this.audible) {
      // Another source: its reading says nothing about the time that has passed.
      this.audible = audible;
      this.raw = raw;
      if (audible) this.rejoin();
      return;
    }
    const d = raw - this.raw;
    this.raw = raw;
    if (d > 0 && !this.held) this.clock += d;
  }

  /** The audio clock is running (again): lines that went on without it are picked up where they are. */
  private rejoin(): void {
    if (this.held) return;
    for (const l of this.live) {
      if (l.waiting || l.over) continue;
      const have = this.loaded.get(l.id);
      const t = l.position + (this.clock - l.since) * l.rate;
      if (have && t < l.length - 0.25) this.sound(l, have, t);
    }
    this.room();
  }

  private begin(l: Line, r: Loaded): void {
    l.position = 0;
    l.since = this.clock;
    if (this.audible && !this.held) {
      this.sound(l, r, 0);
      this.room();
    }
  }

  /** Start (or restart) the sound of a line at `t` seconds into it. */
  private sound(l: Line, r: Loaded, t: number): void {
    const { ctx, bus } = this;
    if (!ctx || !bus || !this.audioNow) return;
    try {
      this.hush(l);
      const now = this.audioNow();
      const g = ctx.createGain();
      l.gain = g;
      if (l.channel === 'world') {
        const tone = ctx.createBiquadFilter();
        tone.type = 'lowpass';
        tone.Q.value = 0.4;
        l.tone = new SmoothParam(tone.frequency, 0.06, 0.05, 0.05, 20);
        const near = ctx.createGain();
        l.near = new SmoothParam(near.gain, 0.06, 0.05, 0.03);
        g.connect(tone);
        tone.connect(near);
        let last: AudioNode = near;
        if (typeof ctx.createStereoPanner === 'function') {
          const p = ctx.createStereoPanner();
          near.connect(p);
          l.side = new SmoothParam(p.pan, 0.06, 0.05, 0, 0.02);
          last = p;
        }
        last.connect(bus.inputs.world);
        const send = ctx.createGain();
        l.street = new SmoothParam(send.gain, 0.06, 0.05, 0.05);
        last.connect(send);
        send.connect(bus.street);
        this.position(l, true);
      } else g.connect(bus.inputs[l.channel]);
      // A line that starts from the top starts with its first consonant; one picked up again fades in.
      if (t > 0) {
        g.gain.setValueAtTime(0, now);
        g.gain.setTargetAtTime(l.volume, now, 0.01);
      } else g.gain.setValueAtTime(l.volume, now);
      const src = ctx.createBufferSource();
      src.buffer = r.buffer;
      src.playbackRate.value = l.rate;
      src.connect(g);
      src.onended = () => {
        src.disconnect();
        g.disconnect();
      };
      src.start(now, r.skip + t + HELD_BACK[l.channel] * l.rate);
      l.source = src;
    } catch {
      // The words are on the screen; the clock runs all the same.
      l.source = null;
    }
  }

  /** Fade the sound of a line out (the line itself may go on). */
  private hush(l: Line, fade = 0): void {
    const { source, gain } = l;
    l.source = null;
    l.gain = null;
    l.tone = l.near = l.side = l.street = null;
    if (!source || !gain || !this.audioNow) return;
    try {
      const now = this.audioNow();
      gain.gain.cancelScheduledValues(now);
      const tc = Math.max(FADE, fade / 4);
      gain.gain.setTargetAtTime(0, now, tc);
      source.stop(now + tc * 6);
    } catch {
      // It had not started, or has ended.
    }
  }

  private position(l: Line, jump: boolean): void {
    if (!l.near || !l.tone || !l.street || !this.audioNow) return;
    const d = l.distance;
    // Full voice up to a few steps away; then distance takes the level, the consonants, and hands the
    // rest to the street. What the story says stays audible: intelligible beats realistic.
    const fall = Math.pow(1 + Math.max(0, d - 4) / 16, -1.25);
    const gain = Math.max(l.bark ? 0.02 : 0.32, fall) * (l.bark ? 0.62 : 1);
    const tone = Math.max(1600, 15000 * Math.pow(0.5, Math.max(0, d - 4) / 32));
    const street = gain * Math.min(0.55, 0.07 + d / 140);
    const now = this.audioNow();
    if (jump) {
      l.near.jump(gain, now);
      l.tone.jump(tone, now);
      l.street.jump(street, now);
      l.side?.jump(l.pan * 0.8, now);
      return;
    }
    l.near.set(gain, now, this.clock);
    l.tone.set(tone, now, this.clock);
    l.street.set(street, now, this.clock);
    l.side?.set(l.pan * 0.8, now, this.clock);
  }

  /** Have the soundtrack step back for as long as the lines that matter still run, and open the radio. */
  private room(): void {
    const { bus } = this;
    if (!bus || !this.audioNow || !this.audible) return;
    const now = this.audioNow();
    let until = 0;
    let radio = 0;
    if (!this.held) {
      for (const l of this.live) {
        if (l.over || l.waiting || !l.source) continue;
        const left = (l.length - (l.position + (this.clock - l.since) * l.rate)) / l.rate;
        if (!l.bark) until = Math.max(until, left);
        if (l.channel === 'radio') radio = Math.max(radio, left);
      }
    }
    if (until > 0) bus.speaking(now, now + until, this.duck);
    else bus.silent(now);
    if (radio > 0) bus.radio(now, now + radio);
    else bus.radioOff(now);
  }

  private retire(i: number, fade?: number): void {
    const l = this.live[i];
    this.live.splice(i, 1);
    const cut = this.timeOf(l) < l.length;
    l.over = true;
    // A line that has run its course keeps ringing (the Moon has a room of her own).
    if (cut) {
      this.hush(l, fade);
      this.room();
    }
    this.pump();
  }

  private holdSources(on: boolean): void {
    for (const l of this.live) {
      if (l.over || l.waiting) continue;
      const t = l.position + (this.clock - l.since) * l.rate;
      if (on) this.hush(l);
      else {
        const have = this.touch(l.id);
        if (have && this.audible) this.sound(l, have, Math.min(t, l.length));
      }
    }
    this.room();
  }

  private thinBarks(): void {
    let n = 0;
    for (let i = this.live.length - 1; i >= 0; i--) if (this.live[i].bark && ++n > MOST_BARKS) this.end(this.live[i]);
  }

  // -------------------------------------------------------------------------------------------
  // Recordings

  private canLoad(): boolean {
    return this.fetcher !== null && (this.offlineClass !== null || this.ctx !== null);
  }

  private touch(id: string): Loaded | null {
    const r = this.loaded.get(id);
    if (!r) return null;
    this.loaded.delete(id);
    this.loaded.set(id, r);
    return r;
  }

  private pump(): void {
    if (!this.canLoad()) return;
    while (this.queue.length && this.loading.size < FETCHES) {
      // What is waiting to be spoken already fills the memory set aside: the rest comes as lines are used up.
      let ahead = 0;
      for (const id of this.wanted) if (this.loaded.has(id) || this.loading.has(id)) ahead += LINES[id]?.[0] ?? 0;
      if (ahead >= this.keepSeconds) return;
      const id = this.queue.shift()!;
      if (!this.loaded.has(id)) void this.load(id).then(() => this.pump());
    }
  }

  private load(id: string): Promise<Loaded | null> {
    const have = this.loaded.get(id);
    if (have) return Promise.resolve(have);
    let p = this.loading.get(id);
    if (!p) {
      p = this.fetchAndDecode(id).catch(() => null);
      this.loading.set(id, p);
      void p.then((r) => {
        this.loading.delete(id);
        if (r) this.keep(id, r);
        else this.missing.add(id);
      });
    }
    return p;
  }

  private async fetchAndDecode(id: string): Promise<Loaded | null> {
    const e = LINES[id];
    if (!e || !this.fetcher) return null;
    const answer = await this.fetcher(`${this.base}${id}.mp3?v=${e[1]}`);
    if (!answer.ok) return null;
    const data = await answer.arrayBuffer();
    const buffer = await this.decode(data);
    if (buffer.sampleRate === DECODE_RATE) {
      const x = buffer.getChannelData(0);
      crisp(x, 0, x.length, x);
    }
    return { buffer, skip: runIn(buffer) };
  }

  private decode(data: ArrayBuffer): Promise<AudioBuffer> {
    if (!this.decoder && this.offlineClass) {
      try {
        this.decoder = new this.offlineClass(1, 1, DECODE_RATE);
      } catch {
        // An old browser that only knows the usual rates: the real context will do.
      }
    }
    const ctx = this.decoder ?? this.ctx!;
    return new Promise((resolve, reject) => {
      // Old Safari has only the callbacks, everybody else both.
      const p = ctx.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined;
      p?.then(resolve, reject);
    });
  }

  private keep(id: string, r: Loaded): void {
    this.loaded.set(id, r);
    this.keeping += r.buffer.duration;
    for (const [old, v] of this.loaded) {
      if (this.keeping <= this.keepSeconds) break;
      if (old === id || this.live.some((l) => l.id === old)) continue;
      if (this.wanted.has(old)) continue;
      this.loaded.delete(old);
      this.keeping -= v.buffer.duration;
    }
  }
}

function digit(e: string, i: number): number {
  if (i < 0 || i >= e.length) return 0;
  const c = e.charCodeAt(i);
  return c < 58 ? c - 48 : c - 87;
}

/**
 * Silence at the head of a decoded recording beyond the 30 ms it was cut with (s): MP3 carries the
 * encoder's run-in, which some browsers remove and some leave in.
 */
function runIn(b: AudioBuffer): number {
  const x = b.getChannelData(0);
  const n = Math.min(x.length, Math.round(0.2 * b.sampleRate));
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]));
  const floor = Math.max(0.004, peak * 0.05);
  let first = 0;
  while (first < n && Math.abs(x[first]) < floor) first++;
  return first >= n ? 0 : Math.max(0, first / b.sampleRate - 0.03);
}
