/**
 * The band's instruments, as the game has them at hand. The eight `band-` packs are fetched once and
 * kept as the MP3s they are (1.4 MB for all). What a piece needs is taken out of them when the piece
 * is wanted: only the takes it plays, 1 to 9 MB decoded, where everything at once would be 21. The
 * ones not needed for longest go when there are too many; the title's stay, since a title waits for
 * nobody.
 *
 * Decoding happens off the main thread; taking a piece's takes out of a pack costs a millisecond or two.
 */
import { crisp } from '../crisp';
import { SPRITES, SPRITE_RATE, findClick } from '../sprites';
import { offlineContextClass, type OfflineContextClass } from '../synth/render';
import { takeForNote } from './sampler';
import { isDrum, type BandSound, type Compiled } from './types';

/** Decoded takes kept, unless what is being played needs more (bytes). */
const KEEP_BYTES = 12e6;
const TRIES = 3;

interface Take {
  buffer: AudioBuffer;
  /** When it was last wanted: a counter, not a clock. */
  used: number;
}

export interface RackOptions {
  /** Where `sfx/` is served from (default: Vite's base). */
  base?: string;
  /** null: nothing is ever fetched (tests). */
  fetch?: typeof fetch | null;
  offlineClass?: OfflineContextClass | null;
}

const keyOf = (i: BandSound, take: number): string => `${i}/${take}`;

/** Every take a piece plays. */
export function takesOf(c: Compiled): Set<string> {
  const need = new Set<string>();
  for (const { player, notes } of c.tracks) {
    if (isDrum(player.i)) SPRITES.sounds[player.i]?.[1].forEach((_, v) => need.add(keyOf(player.i, v)));
    else for (const n of notes) need.add(keyOf(player.i, takeForNote(player.i, n)));
  }
  return need;
}

export class Rack {
  /** Called when a piece has become playable. */
  onReady: (() => void) | null = null;
  private readonly files = new Map<string, ArrayBuffer>();
  private readonly fetching = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly takes = new Map<string, Take>();
  private readonly needs = new Map<Compiled, Set<string>>();
  private readonly pinned = new Set<string>();
  /** Pieces being played, and by how many. */
  private readonly inUse = new Map<Compiled, number>();
  /** One pack is decoded at a time: a phone has other things to do. */
  private line: Promise<unknown> = Promise.resolve();
  private readonly preparing = new Map<Compiled, Promise<boolean>>();
  private tick = 0;
  private readonly base: string;
  private readonly fetcher: typeof fetch | null;
  private readonly offlineClass: OfflineContextClass | null;
  private gone = false;

  constructor(o: RackOptions = {}) {
    this.base = o.base ?? import.meta.env?.BASE_URL ?? '/';
    this.fetcher = o.fetch === undefined ? (typeof fetch === 'function' ? (...a) => fetch(...a) : null) : o.fetch;
    this.offlineClass = o.offlineClass === undefined ? offlineContextClass() : o.offlineClass;
  }

  /** Whether everything a piece plays is at hand. */
  ready(c: Compiled): boolean {
    for (const k of this.needOf(c)) if (!this.takes.has(k)) return false;
    return true;
  }

  /** A take, or null when it is not at hand. */
  take(i: BandSound, v: number): AudioBuffer | null {
    return this.takes.get(keyOf(i, v))?.buffer ?? null;
  }

  /** Bring a piece's instruments out. Resolves to whether they are all there. `keep`: and never put them away. */
  prepare(c: Compiled, keep = false): Promise<boolean> {
    const need = this.needOf(c);
    if (keep) for (const k of need) this.pinned.add(k);
    this.tick++;
    for (const k of need) {
      const t = this.takes.get(k);
      if (t) t.used = this.tick;
    }
    if (this.ready(c)) return Promise.resolve(true);
    const going = this.preparing.get(c);
    if (going) return going;
    const p = this.bring(c, need).finally(() => this.preparing.delete(c));
    this.preparing.set(c, p);
    return p;
  }

  /** A piece is being played: its takes stay until it has been released as often as it was held. */
  hold(c: Compiled): void {
    this.inUse.set(c, (this.inUse.get(c) ?? 0) + 1);
  }

  release(c: Compiled): void {
    const n = (this.inUse.get(c) ?? 0) - 1;
    if (n > 0) this.inUse.set(c, n);
    else this.inUse.delete(c);
  }

  /** Fetch these packs, so that whatever is wanted later is only decoding away. */
  async fetchAll(names: readonly string[]): Promise<void> {
    for (const n of names) if (!this.gone) await this.file(n);
  }

  dispose(): void {
    this.gone = true;
    this.files.clear();
    this.takes.clear();
  }

  /** Bytes held: files and takes. */
  get memory(): number {
    let n = 0;
    for (const f of this.files.values()) n += f.byteLength;
    for (const t of this.takes.values()) n += bytesOf(t.buffer);
    return n;
  }

  private needOf(c: Compiled): Set<string> {
    let s = this.needs.get(c);
    if (!s) this.needs.set(c, (s = takesOf(c)));
    return s;
  }

  private async bring(c: Compiled, need: ReadonlySet<string>): Promise<boolean> {
    // All at once from the network, one by one through the decoder.
    const files = c.packs.map((name) => [name, this.file(name)] as const);
    let whole = true;
    for (const [name, coming] of files) {
      const bytes = await coming;
      if (!bytes || this.gone) {
        whole = false;
        continue;
      }
      const job = this.line.then(() => this.unpack(name, bytes, need));
      this.line = job.catch(() => undefined);
      whole = (await job.catch(() => false)) && whole;
    }
    this.tidy(need);
    if (whole && !this.gone) this.onReady?.();
    return whole;
  }

  private async unpack(name: string, bytes: ArrayBuffer, need: ReadonlySet<string>): Promise<boolean> {
    const want: [BandSound, number][] = [];
    for (const k of need) {
      const [i, v] = k.split('/') as [BandSound, string];
      if (SPRITES.sounds[i]?.[0] === name && !this.takes.has(k)) want.push([i, Number(v)]);
    }
    const Offline = this.offlineClass;
    if (!want.length) return true;
    if (!Offline || this.gone) return false;
    const [, , channels, click] = SPRITES.packs[name];
    const desk = new Offline(channels, 1, SPRITE_RATE);
    // The decoder takes the bytes for itself: it gets a copy.
    const pack = await desk.decodeAudioData(bytes.slice(0));
    const x = pack.getChannelData(0);
    const shift = findClick(x) - click;
    this.tick++;
    for (const [i, v] of want) {
      const [start, length] = SPRITES.sounds[i][1][v];
      const b = desk.createBuffer(1, length, SPRITE_RATE);
      crisp(x, start + shift, length, b.getChannelData(0));
      this.takes.set(keyOf(i, v), { buffer: b, used: this.tick });
    }
    return true;
  }

  private file(name: string): Promise<ArrayBuffer | null> {
    const have = this.files.get(name);
    if (have) return Promise.resolve(have);
    const going = this.fetching.get(name);
    if (going) return going;
    const p = this.get(name).finally(() => this.fetching.delete(name));
    this.fetching.set(name, p);
    return p;
  }

  private async get(name: string): Promise<ArrayBuffer | null> {
    const info = SPRITES.packs[name];
    if (!info || !this.fetcher) return null;
    for (let attempt = 0; attempt < TRIES && !this.gone; attempt++) {
      try {
        if (attempt) await new Promise((r) => setTimeout(r, 1200 * attempt));
        const r = await this.fetcher(`${this.base}sfx/${name}.mp3?v=${info[0]}`);
        if (!r.ok) throw new Error(String(r.status));
        const bytes = await r.arrayBuffer();
        if (!this.gone) this.files.set(name, bytes);
        return bytes;
      } catch {
        // Offline, most likely.
      }
    }
    return null;
  }

  /** Put away what has not been wanted for longest, once there is too much. */
  private tidy(now: ReadonlySet<string>): void {
    let total = 0;
    for (const t of this.takes.values()) total += bytesOf(t.buffer);
    if (total <= KEEP_BYTES) return;
    const playing = [...this.inUse.keys()].map((c) => this.needOf(c));
    const old = [...this.takes].filter(([k]) => !now.has(k) && !this.pinned.has(k) && !playing.some((s) => s.has(k))).sort((a, b) => a[1].used - b[1].used);
    for (const [k, t] of old) {
      if (total <= KEEP_BYTES) break;
      this.takes.delete(k);
      total -= bytesOf(t.buffer);
    }
  }
}

const bytesOf = (b: AudioBuffer): number => b.length * b.numberOfChannels * 4;
