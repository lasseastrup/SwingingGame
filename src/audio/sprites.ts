/**
 * The workshop's sounds (`tools/audio/foley`), fetched and decoded a pack at a time once the menu is
 * up. A pack is one MP3 with many sounds end to end; `sfxManifest.json` says where each lies and how
 * loud it is, so the mix (`foley.ts`) asks for loudness rather than gain.
 *
 * Memory is what limits a phone, not the download: decoded audio is 32 bits a sample. So a pack is
 * kept at 16 bits, half of that, and a sound becomes an `AudioBuffer` when it is first played; the
 * ones played lately stay. Making one takes a fraction of a millisecond.
 *
 * Decoders disagree about how much of an MP3's run-in they keep, by up to a thousand samples. Every
 * pack starts with a click: the bank finds it and counts from there.
 */
import manifestJson from './sfxManifest.json';
import { offlineContextClass, type OfflineContextClass } from './synth/render';

/** Start and length in samples from the pack's click-corrected beginning, and loudness (the loudest 100 ms, LUFS). */
type Take = readonly [start: number, length: number, loud: number];
interface Manifest {
  rate: number;
  /** Hash of the file, seconds, channels, where the click should be (samples). */
  packs: Record<string, readonly [hash: string, seconds: number, channels: number, click: number]>;
  /**
   * Pack, takes, and 1 for a sound that is in tune and must stay so. An instrument of the band's has a
   * take for each of its `roots` (MIDI), and where a held note goes round (samples from its start).
   */
  sounds: Record<string, readonly [pack: string, takes: readonly Take[], inTune: number, roots?: readonly number[], rounds?: readonly (readonly [number, number])[]]>;
}

export const SPRITES = manifestJson as unknown as Manifest;
export const SPRITE_RATE = SPRITES.rate;

/** Buffers kept ready to play (bytes): a quarter of a minute, more than is played again and again. */
const KEEP_BYTES = 2e6;
/** Samples turned to 16 bits before giving the frame back. */
const CHUNK = 1 << 17;
const TRIES = 3;

interface Pack {
  pcm: Int16Array[];
  /** What to add to the manifest's positions. */
  shift: number;
}

export interface SpriteOptions {
  /** Where `sfx/` is served from (default: Vite's base). */
  base?: string;
  /** null: nothing is ever fetched (tests, offline renders that bring their own). */
  fetch?: typeof fetch | null;
  offlineClass?: OfflineContextClass | null;
}

export class SpriteBank {
  /** Called after each pack arrives. */
  onPack: ((name: string) => void) | null = null;
  private readonly packs = new Map<string, Pack>();
  private readonly loading = new Map<string, Promise<boolean>>();
  private readonly ready = new Map<number, AudioBuffer>();
  private readyBytes = 0;
  private readonly index = new Map<string, number>(Object.keys(SPRITES.sounds).map((id, i) => [id, i]));
  private readonly base: string;
  private readonly fetcher: typeof fetch | null;
  private readonly offlineClass: OfflineContextClass | null;
  private gone = false;

  constructor(o: SpriteOptions = {}) {
    this.base = o.base ?? import.meta.env?.BASE_URL ?? '/';
    this.fetcher = o.fetch === undefined ? (typeof fetch === 'function' ? (...a) => fetch(...a) : null) : o.fetch;
    this.offlineClass = o.offlineClass === undefined ? offlineContextClass() : o.offlineClass;
  }

  /** Fetch and decode a pack (once; a failure may be tried again). Resolves to whether it is there. */
  load(name: string): Promise<boolean> {
    if (this.packs.has(name)) return Promise.resolve(true);
    const going = this.loading.get(name);
    if (going) return going;
    const p = this.bring(name).then(
      (ok) => {
        this.loading.delete(name);
        if (ok) this.onPack?.(name);
        return ok;
      },
      () => {
        this.loading.delete(name);
        return false;
      },
    );
    this.loading.set(name, p);
    return p;
  }

  /** One after the other, so that decoding never crowds a frame. */
  async loadAll(names: readonly string[]): Promise<void> {
    for (const n of names) await this.load(n);
  }

  has(id: string): boolean {
    const s = SPRITES.sounds[id];
    return !!s && this.packs.has(s[0]);
  }

  /** How many variations a sound has (whether or not they have arrived). */
  takes(id: string): number {
    return SPRITES.sounds[id]?.[1].length ?? 0;
  }

  inTune(id: string): boolean {
    return SPRITES.sounds[id]?.[2] === 1;
  }

  /** The loudest 100 ms of a take (LUFS). */
  loudness(id: string, take: number): number {
    return SPRITES.sounds[id]?.[1][take]?.[2] ?? 0;
  }

  /** A take, ready to play, or null while its pack is on its way. */
  buffer(ctx: BaseAudioContext, id: string, take: number): AudioBuffer | null {
    const s = SPRITES.sounds[id];
    const pack = s && this.packs.get(s[0]);
    const t = s?.[1][take];
    if (!pack || !t) return null;
    const key = this.index.get(id)! * 16 + take;
    const old = this.ready.get(key);
    if (old) {
      // To the back of the queue for the exit.
      this.ready.delete(key);
      this.ready.set(key, old);
      return old;
    }
    const [start, length] = t;
    const buf = ctx.createBuffer(pack.pcm.length, length, SPRITE_RATE);
    for (let c = 0; c < pack.pcm.length; c++) {
      const from = pack.pcm[c];
      const out = buf.getChannelData(c);
      const o = start + pack.shift;
      const n = Math.min(length, from.length - o);
      for (let i = 0; i < n; i++) out[i] = from[o + i] / 32768;
    }
    this.ready.set(key, buf);
    this.readyBytes += bytesOf(buf);
    for (const [k, b] of this.ready) {
      if (this.readyBytes <= KEEP_BYTES || k === key) break;
      this.ready.delete(k);
      this.readyBytes -= bytesOf(b);
    }
    return buf;
  }

  /** Let a pack go (its sounds already playing play on). */
  drop(name: string): void {
    if (!this.packs.delete(name)) return;
    for (const [id, s] of Object.entries(SPRITES.sounds)) {
      if (s[0] !== name) continue;
      for (let t = 0; t < s[1].length; t++) {
        const key = this.index.get(id)! * 16 + t;
        const b = this.ready.get(key);
        if (b) (this.readyBytes -= bytesOf(b)), this.ready.delete(key);
      }
    }
  }

  dispose(): void {
    this.gone = true;
    this.packs.clear();
    this.ready.clear();
    this.readyBytes = 0;
  }

  get held(): string[] {
    return [...this.packs.keys()];
  }

  /** Bytes of audio held. */
  get memory(): number {
    let n = this.readyBytes;
    for (const p of this.packs.values()) for (const c of p.pcm) n += c.byteLength;
    return n;
  }

  private async bring(name: string): Promise<boolean> {
    const info = SPRITES.packs[name];
    const Offline = this.offlineClass;
    if (!info || !this.fetcher || !Offline) return false;
    const [hash, , channels, click] = info;
    for (let attempt = 0; attempt < TRIES && !this.gone; attempt++) {
      try {
        if (attempt) await wait(1500 * attempt);
        const r = await this.fetcher(`${this.base}sfx/${name}.mp3?v=${hash}`);
        if (!r.ok) throw new Error(String(r.status));
        const bytes = await r.arrayBuffer();
        // Decoding into a context of the file's own rate keeps the browser from resampling it to 48 kHz.
        const buf = await new Offline(channels, 1, SPRITE_RATE).decodeAudioData(bytes);
        const shift = findClick(buf.getChannelData(0)) - click;
        const pcm: Int16Array[] = [];
        for (let c = 0; c < buf.numberOfChannels; c++) pcm.push(await narrow(buf.getChannelData(c)));
        if (this.gone) return false;
        this.packs.set(name, { pcm, shift });
        return true;
      } catch {
        // Offline, most likely: the game goes on without.
      }
    }
    return false;
  }
}

/**
 * Where the click at the head of a pack turns over: the zero crossing after its first, positive half.
 * It is written at 1600 and may arrive up to two frames late; the first sound starts at 6400 at the
 * earliest, and may well be louder.
 */
export function findClick(x: Float32Array): number {
  let top = 0;
  let k = 0;
  const n = Math.min(x.length, 6000);
  for (let i = 0; i < n; i++) if (x[i] > top) (top = x[i]), (k = i);
  while (k < n && x[k] > 0) k++;
  return k;
}

async function narrow(x: Float32Array): Promise<Int16Array> {
  const out = new Int16Array(x.length);
  for (let from = 0; from < x.length; from += CHUNK) {
    const to = Math.min(x.length, from + CHUNK);
    for (let i = from; i < to; i++) {
      const v = Math.round(x[i] * 32768);
      out[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    }
    if (to < x.length) await wait(0);
  }
  return out;
}

const bytesOf = (b: AudioBuffer): number => b.length * b.numberOfChannels * 4;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
