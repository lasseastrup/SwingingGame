/**
 * The sound bank (DESIGN §13.1): every effect, instrument note and ambience bed, synthesised once at
 * start-up into AudioBuffers. Recipes render in OfflineAudioContexts, in batches ordered by how soon
 * the game needs them (UI and lines first, fanfares last), each batch laying its sounds end to end
 * in one context and slicing them apart. A batch's sounds are usable as soon as it lands; the
 * system plays nothing for a sound that is not there yet.
 *
 * Renders run one batch at a time, so the wall time is what one core spends on it. The sounds made in
 * plain JavaScript (noise, wind, crickets, birds) come first, except the car's loops, which are
 * made while a batch renders.
 */
import { Rng, mixSeed } from '../../core/rng';
import { crisp, crispLoop } from '../crisp';
import { SFX_IDS, type SfxId } from '../mix';
import { DRUM_IDS, type DrumId } from '../patterns';
import { inKey } from '../theory';
import { BIRD_PHRASES, CITY_HUM, TRAFFIC, birdPhrase, cricketsLoop, windLoop } from './beds';
import { DRUM_RECIPES, bassNote, bellNote, keysNote, pluckNote } from './instruments';
import { Kit, type NoiseSet, type SoundRecipe } from './kit';
import { CAR_LOOP_PARTS, CAR_LOOP_RATE, carLoopPart, type CarLoops } from './motor';
import { fillNoise, normalisePeak } from './noise';
import { emptyBuffer, makeBuffer, offlineContextClass, renderContext, type OfflineContextClass } from './render';
import { MUSIC_HALL, STREET, generateImpulse } from './reverb';
import { SFX_RECIPES } from './sfx';

export type NoteFamily = 'bassShort' | 'bassLong' | 'keysShort' | 'keysLong' | 'pluck' | 'bell';

/**
 * Render rate for everything that has no reason for another: what is above 16 kHz hardly anybody hears,
 * and at 48 kHz it would take half as much again of a phone's memory, and of the time before the game
 * can make its first sound. `crisp` makes up for how browsers play it.
 */
const RATE = 32000;
/** … for the bass and the e-piano, whose content stays under 6 kHz, and for what the city and the wind do in the background. */
const LOW_RATE = 24000;
/** … for the drum kit, which is small, and whose cymbals live up there; and for the noise everything is made of. */
const FULL_RATE = 48000;

/** MIDI ranges rendered per instrument (in-key notes only). */
export const NOTE_RANGES: Readonly<Record<NoteFamily, readonly [number, number]>> = {
  bassShort: [37, 61],
  bassLong: [37, 61],
  keysShort: [57, 81],
  keysLong: [57, 81],
  pluck: [57, 88],
  bell: [74, 100],
};

export interface BatchStats {
  name: string;
  sampleRate: number;
  /** Wall time from the batch's start to its sounds being ready (ms). */
  ms: number;
  /** Main-thread time spent building the graph and slicing (ms). */
  mainMs: number;
  /** Seconds of audio rendered. */
  seconds: number;
  sounds: number;
}

/** The car's loops (`motor.ts`) as buffers, with the engine loops' firing frequencies at rate 1. */
export interface CarBuffers {
  engineLow: AudioBuffer;
  engineHigh: AudioBuffer;
  engineLowHz: number;
  engineHighHz: number;
  roar: AudioBuffer;
  scrub: AudioBuffer;
  squeal: AudioBuffer;
  sparks: AudioBuffer;
}

export interface BankStats {
  sampleRate: number;
  /**
   * Main-thread time for the JavaScript-generated sounds (noise, wind, crickets, birds, the car's
   * loops) (ms).
   */
  jsMs: number;
  /** Main-thread time building offline graphs (ms). */
  buildMs: number;
  /** Main-thread time slicing, fading, normalising and wrapping buffers (ms). */
  sliceMs: number;
  /** Wall time from the start of synthesis to the last batch (ms); 0 until done. */
  totalMs: number;
  /** Main-thread time over all batches, JavaScript-generated beds included (ms). */
  mainThreadMs: number;
  batches: BatchStats[];
  /** Memory held by the buffers (bytes). */
  bytes: number;
  buffers: number;
  error: string | null;
}

export interface BankOptions {
  sampleRate?: number;
  seed?: number;
  /** Override the OfflineAudioContext class (tests). */
  offline?: OfflineContextClass | null;
  /**
   * Most seconds of audio per offline context. Every node of every sound in a context is processed
   * for the context's whole length, so long contexts cost quadratically; short ones pay a small
   * set-up cost each.
   */
  chunkSeconds?: number;
  /** Offline contexts rendering at once (each renders on its own thread in Chromium). */
  concurrency?: number;
}

interface Job {
  family: string;
  variant: number;
  recipe: SoundRecipe;
  /** Where the sliced result goes. */
  store: (b: AudioBuffer) => void;
}

interface Batch {
  name: string;
  jobs: Job[];
  /** Render rate for this batch when it is not the bank's. It plays back at any context rate all the same. */
  sampleRate?: number;
}

interface Rendered {
  buffer: AudioBuffer;
  sampleRate: number;
  from: number;
  length: number;
  channels: number;
  peak: number;
  /** Tail fade (s). */
  fade: number;
}

export class SoundBank {
  readonly sampleRate: number;
  readonly stats: BankStats;
  readonly sfx = new Map<SfxId, AudioBuffer[]>();
  readonly drums = new Map<DrumId, AudioBuffer[]>();
  readonly notes: Record<NoteFamily, (AudioBuffer | undefined)[]> = {
    bassShort: [],
    bassLong: [],
    keysShort: [],
    keysLong: [],
    pluck: [],
    bell: [],
  };
  windL: AudioBuffer | null = null;
  windR: AudioBuffer | null = null;
  cityHum: AudioBuffer | null = null;
  traffic: AudioBuffer | null = null;
  crickets: AudioBuffer | null = null;
  readonly birds: AudioBuffer[] = [];
  /** The car's loops: made while the first batches render, null until then (or if that failed). */
  car: CarBuffers | null = null;

  /** Names of the batches that have landed. */
  readonly loaded = new Set<string>();
  /** Resolves when every batch has landed (or failed: see `stats.error`). Never rejects. */
  readonly ready: Promise<void>;
  /** Called after each batch lands. */
  onBatch: ((name: string) => void) | null = null;

  private readonly seed: number;
  private readonly offline: OfflineContextClass | null;
  private readonly chunkSeconds: number;
  private readonly concurrency: number;
  private readonly impulses = new Map<string, AudioBuffer | null>();
  private factory: BaseAudioContext | null = null;
  private carParts: Partial<CarLoops> | null = null;
  private noise: NoiseSet | null = null;

  constructor(opts: BankOptions = {}) {
    this.sampleRate = opts.sampleRate ?? RATE;
    this.seed = opts.seed ?? 0x50c4e7;
    this.offline = opts.offline === undefined ? offlineContextClass() : opts.offline;
    this.chunkSeconds = opts.chunkSeconds ?? 1.2;
    this.concurrency = opts.concurrency ?? 2;
    this.stats = { sampleRate: this.sampleRate, jsMs: 0, buildMs: 0, sliceMs: 0, totalMs: 0, mainThreadMs: 0, batches: [], bytes: 0, buffers: 0, error: null };
    this.ready = this.run();
  }

  /**
   * A reverb impulse response at `sampleRate` (a ConvolverNode needs its context's rate), made on
   * first use and kept.
   */
  impulse(kind: 'hall' | 'street', sampleRate: number): AudioBuffer | null {
    const key = `${kind}@${sampleRate}`;
    let b = this.impulses.get(key);
    if (b === undefined) {
      try {
        b = makeBuffer(generateImpulse({ ...(kind === 'hall' ? MUSIC_HALL : STREET), sampleRate }), sampleRate, this.factory);
      } catch {
        b = null;
      }
      this.impulses.set(key, b);
    }
    return b;
  }

  /** Buffers of an effect (its variations), or undefined until its batch lands. */
  effect(id: SfxId): AudioBuffer[] | undefined {
    return this.sfx.get(id);
  }

  /**
   * The buffer for a note and the playback rate to play it at: the note itself where it was
   * rendered, else the same pitch class an octave or two away, transposed by rate (only ever
   * downwards for bright families, so nothing aliases).
   */
  note(family: NoteFamily, midi: number, out: { buffer: AudioBuffer | null; rate: number }): boolean {
    const list = this.notes[family];
    let b = list[midi];
    if (b) {
      out.buffer = b;
      out.rate = 1;
      return true;
    }
    for (let oct = 1; oct <= 3; oct++) {
      b = list[midi + 12 * oct];
      if (b) {
        out.buffer = b;
        out.rate = Math.pow(2, -oct);
        return true;
      }
      b = list[midi - 12 * oct];
      if (b && family.startsWith('bass')) {
        out.buffer = b;
        out.rate = Math.pow(2, oct);
        return true;
      }
    }
    out.buffer = null;
    out.rate = 1;
    return false;
  }

  // -------------------------------------------------------------------------------------------

  private async run(): Promise<void> {
    const start = now();
    try {
      const t0 = now();
      this.makeJsSounds();
      this.stats.jsMs = now() - t0;
      this.stats.mainThreadMs += this.stats.jsMs;
      if (!this.offline) {
        for (let part = 0; part < CAR_LOOP_PARTS; part++) this.makeCarLoops(part);
        throw new Error('no OfflineAudioContext');
      }
      let part = -1;
      for (const batch of this.batches()) {
        try {
          const rendering = this.renderBatch(batch);
          // The car's loops are plain JavaScript: computed a part at a time while the batches after
          // the menu's sounds render on the audio threads, they cost the start-up almost no wall
          // time and the main thread no long stall.
          if (batch.name === 'arp') part = 0;
          if (part >= 0 && part < CAR_LOOP_PARTS) this.makeCarLoops(part++);
          await rendering;
          this.loaded.add(batch.name);
          this.onBatch?.(batch.name);
        } catch (e) {
          this.stats.error = `${batch.name}: ${e instanceof Error ? e.message : String(e)}`;
        }
      }
    } catch (e) {
      this.stats.error = e instanceof Error ? e.message : String(e);
    }
    // Nobody needs the raw noise any more.
    this.noise = null;
    this.stats.totalMs = now() - start;
    this.countMemory();
  }

  /** The sounds computed in plain JavaScript: noise for the recipes, wind, crickets, birds, reverbs. */
  private makeJsSounds(): void {
    const sr = Math.min(this.sampleRate, LOW_RATE);
    const offline = this.offline;
    // A one-sample context, kept only to make AudioBuffers where the constructor is missing.
    this.factory = offline ? new offline(1, 1, this.sampleRate) : null;
    const buf = (channels: Float32Array[], rate = sr): AudioBuffer | null => {
      if (rate <= RATE) channels.forEach(crispLoop);
      try {
        return makeBuffer(channels, rate, this.factory);
      } catch {
        return null;
      }
    };
    const n = Math.round(2.5 * FULL_RATE);
    const white = buf([fillNoise(new Float32Array(n), 'white', mixSeed(this.seed, 1))], FULL_RATE);
    const pink = buf([fillNoise(new Float32Array(n), 'pink', mixSeed(this.seed, 2))], FULL_RATE);
    const brown = buf([fillNoise(new Float32Array(n), 'brown', mixSeed(this.seed, 3))], FULL_RATE);
    if (white && pink && brown) this.noise = { white, pink, brown };
    this.windL = buf([windLoop(sr, 3, mixSeed(this.seed, 10))]);
    this.windR = buf([windLoop(sr, 3, mixSeed(this.seed, 11))]);
    this.crickets = buf(cricketsLoop(sr));
    for (let i = 0; i < BIRD_PHRASES; i++) {
      const b = buf([birdPhrase(i, sr, mixSeed(this.seed, 20 + i))]);
      if (b) {
        normalisePeak([b.getChannelData(0)], 0.89);
        this.birds.push(b);
      }
    }
  }

  /** Part `part` of the car's loops; the last part assembles them. */
  private makeCarLoops(part: number): void {
    const t0 = now();
    try {
      const l = (this.carParts ??= {});
      const seed = (salt: number): number => mixSeed(this.seed, salt);
      carLoopPart(l, part, CAR_LOOP_RATE, seed);
      if (part === CAR_LOOP_PARTS - 1) {
        const buf = (d: Float32Array | undefined): AudioBuffer => makeBuffer([d!], CAR_LOOP_RATE, this.factory);
        this.car = {
          engineLow: buf(l.engineLow?.data),
          engineHigh: buf(l.engineHigh?.data),
          engineLowHz: l.engineLow!.baseHz,
          engineHighHz: l.engineHigh!.baseHz,
          roar: buf(l.roar),
          scrub: buf(l.scrub),
          squeal: buf(l.squeal),
          sparks: buf(l.sparks),
        };
        this.carParts = null;
      }
    } catch (e) {
      this.stats.error = `car loops: ${e instanceof Error ? e.message : String(e)}`;
    }
    const ms = now() - t0;
    this.stats.jsMs += ms;
    this.stats.mainThreadMs += ms;
  }

  private batches(): Batch[] {
    const sfx = (ids: readonly SfxId[]): Job[] =>
      ids.flatMap((id) => {
        const recipe = SFX_RECIPES[id];
        return range(recipe.variants).map((v) => ({
          family: id,
          variant: v,
          recipe,
          store: (b) => this.push(this.sfx, id, v, b),
        }));
      });
    const notes = (family: NoteFamily, build: (k: Kit, midi: number) => void, duration: number): Job[] => {
      const [lo, hi] = NOTE_RANGES[family];
      const jobs: Job[] = [];
      for (let m = lo; m <= hi; m++) {
        if (!inKey(m)) continue;
        const midi = m;
        jobs.push({
          family: `${family}:${m}`,
          variant: 0,
          recipe: { duration, channels: 1, variants: 1, normalise: 'each', build: (k) => build(k, midi) },
          store: (b) => (this.notes[family][midi] = b),
        });
      }
      return jobs;
    };
    const ui = SFX_IDS.filter((id) => id.startsWith('ui'));
    return [
      { name: 'ui', jobs: sfx(ui) },
      { name: 'lines', jobs: sfx(['thwip', 'attach', 'attachWood', 'release', 'fizzle', 'zip', 'strain', 'swoop']) },
      { name: 'arp', jobs: notes('pluck', (k, m) => pluckNote(k, m), 0.4) },
      { name: 'car', jobs: sfx(['hop', 'driftChirp', 'driftCharge', 'driftRelease', 'boostFire', 'horn']) },
      {
        name: 'feet',
        jobs: sfx(['stepGround', 'stepRoof', 'stepTerrain', 'stepWater', 'stepWall', 'stepWood', 'landLight', 'landHeavy', 'roll', 'perch']),
      },
      {
        name: 'drums',
        jobs: DRUM_IDS.flatMap((id) => {
          const recipe = DRUM_RECIPES[id];
          return range(recipe.variants).map((v) => ({
            family: id,
            variant: v,
            recipe,
            store: (b) => this.push(this.drums, id, v, b),
          }));
        }),
        sampleRate: Math.max(this.sampleRate, FULL_RATE),
      },
      {
        name: 'bass',
        jobs: [...notes('bassShort', (k, m) => bassNote(k, m, false), 0.32), ...notes('bassLong', (k, m) => bassNote(k, m, true), 0.6)],
        sampleRate: LOW_RATE,
      },
      {
        name: 'keys',
        jobs: [...notes('keysShort', (k, m) => keysNote(k, m, false), 0.36), ...notes('keysLong', (k, m) => keysNote(k, m, true), 1.0)],
        sampleRate: LOW_RATE,
      },
      { name: 'bells', jobs: notes('bell', (k, m) => bellNote(k, 0, m, 1, k.out, 1.15), 1.15) },
      {
        name: 'moves',
        jobs: sfx(['wallrunStart', 'wallrunEnd', 'wallJump', 'stumble', 'diveStart', 'whoosh', 'slingFire', 'slingLaunch', 'splashBig', 'splashSmall', 'leafBurst', 'leafRustle', 'treeKnock']),
      },
      {
        name: 'ambience',
        jobs: [
          { family: 'cityHum', variant: 0, recipe: CITY_HUM, store: (b) => (this.cityHum = this.loop(b)) },
          { family: 'traffic', variant: 0, recipe: TRAFFIC, store: (b) => (this.traffic = this.loop(b)) },
        ],
        sampleRate: LOW_RATE,
      },
      { name: 'modes', jobs: sfx(['ringWhoosh', 'challengeGo', 'fanfareGold', 'fanfareSilver', 'fanfareBronze', 'fanfareDone']) },
    ];
  }

  private async renderBatch(batch: Batch): Promise<void> {
    const started = now();
    const timer = { main: 0 };
    // Short chunks of sounds, each in its own context, a few contexts at a time.
    const chunks: Job[][] = [];
    let cur: Job[] = [];
    let curSeconds = 0;
    for (const j of batch.jobs) {
      if (cur.length && curSeconds + j.recipe.duration > this.chunkSeconds) {
        chunks.push(cur);
        cur = [];
        curSeconds = 0;
      }
      cur.push(j);
      curSeconds += j.recipe.duration;
    }
    if (cur.length) chunks.push(cur);
    const results: Rendered[][] = new Array(chunks.length);
    let nextChunk = 0;
    const worker = async (): Promise<void> => {
      while (nextChunk < chunks.length) {
        const i = nextChunk++;
        results[i] = await this.renderChunk(chunks[i], batch.sampleRate ?? this.sampleRate, timer);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, this.concurrency) }, worker));
    const t = now();
    const rendered = results.flat();
    // Normalise per family (or per sound for 'each'), copying straight from the render into the
    // final buffers with the gain and the tail fade applied in one pass.
    const peaks = new Map<string, number>();
    const keyOf = (i: number): string => (batch.jobs[i].recipe.normalise === 'each' ? `${batch.jobs[i].family}#${i}` : batch.jobs[i].family);
    rendered.forEach((r, i) => peaks.set(keyOf(i), Math.max(peaks.get(keyOf(i)) ?? 0, r.peak)));
    rendered.forEach((r, i) => {
      const p = peaks.get(keyOf(i)) ?? 0;
      batch.jobs[i].store(this.extract(r, p > 1e-9 ? 0.891 / p : 1));
    });
    const sliced = now() - t;
    timer.main += sliced;
    this.stats.sliceMs += sliced;
    this.stats.mainThreadMs += timer.main;
    const total = batch.jobs.reduce((n, j) => n + j.recipe.duration, 0);
    this.stats.batches.push({
      name: batch.name,
      sampleRate: batch.sampleRate ?? this.sampleRate,
      ms: now() - started,
      mainMs: timer.main,
      seconds: total,
      sounds: batch.jobs.length,
    });
  }

  /** Render jobs end to end in one context; returns where each sound lies and its peak. */
  private async renderChunk(jobs: Job[], sr: number, timer: { main: number }): Promise<Rendered[]> {
    let t = now();
    const gap = 0.01;
    const channels = jobs.some((j) => j.recipe.channels === 2) ? 2 : 1;
    const offsets: number[] = [];
    let total = 0;
    for (const j of jobs) {
      offsets.push(total);
      total += j.recipe.duration + gap;
    }
    const ctx = new this.offline!(channels, Math.ceil(total * sr) + 1, sr);
    const kit = new Kit(ctx, this.noise, ctx.destination);
    jobs.forEach((j, i) => {
      kit.t0 = offsets[i];
      kit.out = ctx.destination;
      kit.rng = new Rng(mixSeed(this.seed, hashFamily(j.family) + j.variant * 977));
      j.recipe.build(kit, j.variant);
    });
    const built = now() - t;
    timer.main += built;
    this.stats.buildMs += built;
    const buffer = await renderContext(ctx);
    t = now();
    const out = jobs.map((j, i): Rendered => {
      const from = Math.round(offsets[i] * sr);
      const length = Math.round(j.recipe.duration * sr);
      let peak = 0;
      for (let c = 0; c < j.recipe.channels; c++) {
        const d = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
        for (let k = from; k < from + length; k++) {
          const a = d[k] < 0 ? -d[k] : d[k];
          if (a > peak) peak = a;
        }
      }
      return { buffer, sampleRate: sr, from, length, channels: j.recipe.channels, peak, fade: Math.min(0.15, Math.max(0.008, j.recipe.duration * 0.08)) };
    });
    const sliced = now() - t;
    timer.main += sliced;
    this.stats.sliceMs += sliced;
    return out;
  }

  /**
   * A rendered sound as its own AudioBuffer, scaled by `gain`, with its tail faded so truncation
   * never clicks: a native copy straight from the render, then one pass in place.
   */
  private extract(r: Rendered, gain: number): AudioBuffer {
    const out = emptyBuffer(r.channels, r.length, r.sampleRate, this.factory);
    const fade = Math.min(r.length, Math.max(1, Math.round(r.fade * r.sampleRate)));
    for (let c = 0; c < r.channels; c++) {
      const src = r.buffer.getChannelData(Math.min(c, r.buffer.numberOfChannels - 1));
      const d = out.getChannelData(c);
      if (r.sampleRate <= RATE) crisp(src, r.from, r.length, d, gain);
      else {
        d.set(src.subarray(r.from, r.from + r.length));
        if (gain !== 1) for (let k = 0; k < d.length; k++) d[k] *= gain;
      }
      for (let k = 0; k < fade; k++) d[d.length - 1 - k] *= k / fade;
    }
    return out;
  }

  /** A rendered bed as a seamless loop: half a second of its end cross-faded into its start. */
  private loop(b: AudioBuffer): AudioBuffer {
    const fade = Math.round(0.5 * b.sampleRate);
    const n = b.length - fade;
    const out = emptyBuffer(b.numberOfChannels, n, b.sampleRate, this.factory);
    for (let c = 0; c < b.numberOfChannels; c++) {
      const ch = b.getChannelData(c);
      const d = out.getChannelData(c);
      d.set(ch.subarray(0, n));
      for (let i = 0; i < fade; i++) {
        const t = (i + 0.5) / fade;
        d[i] = ch[i] * Math.sin(t * Math.PI * 0.5) + ch[n + i] * Math.cos(t * Math.PI * 0.5);
      }
    }
    return out;
  }

  private push<K>(map: Map<K, AudioBuffer[]>, key: K, variant: number, b: AudioBuffer): void {
    const list = map.get(key) ?? [];
    list[variant] = b;
    map.set(key, list);
  }

  private countMemory(): void {
    let bytes = 0;
    let count = 0;
    const add = (b: AudioBuffer | null | undefined): void => {
      if (!b) return;
      bytes += b.length * b.numberOfChannels * 4;
      count++;
    };
    for (const list of this.sfx.values()) list.forEach(add);
    for (const list of this.drums.values()) list.forEach(add);
    for (const fam of Object.values(this.notes)) fam.forEach(add);
    [this.windL, this.windR, this.cityHum, this.traffic, this.crickets].forEach(add);
    const c = this.car;
    if (c) [c.engineLow, c.engineHigh, c.roar, c.scrub, c.squeal, c.sparks].forEach(add);
    this.birds.forEach(add);
    this.stats.bytes = bytes;
    this.stats.buffers = count;
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

function hashFamily(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0) % 100000;
}

