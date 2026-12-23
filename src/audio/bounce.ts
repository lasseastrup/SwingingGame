/**
 * Renders a tape (`tape.ts`): the real audio system on an OfflineAudioContext, told everything the game
 * told it, at the time it was told. Run in a browser by `tools/audio/bounce.mjs`.
 *
 * Exactness. The context can only be stopped between two blocks of 128 samples, so it is stopped a block
 * early, and the audio system is given the film's own time for every call instead of the context's: a
 * sound begins on the very sample. Nothing needs a head start here, and the master's two compressors,
 * which hold everything back by 12 ms, are measured and that much is cut off the front.
 *
 * The parts. Music, voices, effects and world are recorded side by side in the same pass, as they go
 * into the master's compressors: they add up to the mix without its master, sample for sample.
 */
import { DEFAULT_LOADOUT } from '../contracts/cosmetics';
import { analyse, encodeWav, toBase64 } from './analysis';
import { FOLEY_PACKS } from './foley';
import { PARTS, buildMixGraph, type Part } from './graph';
import { MASTER, dbToGain } from './mix';
import { PIECES, pieceOf } from './score/pieces';
import { ROLL_CALL } from './guests';
import { Rack } from './score/rack';
import { SPRITES, SpriteBank } from './sprites';
import { SoundBank } from './synth/bank';
import { makeBuffer, offlineContextClass, renderContext } from './synth/render';
import { createAudioSystem } from './system';
import { TapePlayer, linesOf, runIn, type Tape } from './tape';
import { SpeechPlayer } from './voice';

const BLOCK = 128;
/** The render starts at least this long before the film (s). */
const SETTLE = 1.5;
/** The game speaks to the audio system once a frame. If it does not, the music is seen to this often (s). */
const IDLE = 0.1;

export interface BounceOptions {
  /** Only this much of the film (s). What was before is played all the same, unheard: it decides what is on now. */
  from?: number;
  to?: number;
  /** The score has been playing for this long when the film begins (s). */
  lead?: number;
  /** Turn a part up or down before the master (dB). */
  gain?: Partial<Record<Part, number>>;
  /** Told now and then how far it has got (film seconds). */
  progress?: (t: number) => void;
}

export interface Bounce {
  rate: number;
  /** As the game sounds. */
  mix: Float32Array[];
  /** The four parts, as loud as they go into the master's compressors, and what they add up to. */
  parts: Record<Part, Float32Array[]>;
  sum: Float32Array[];
  /** What the tape asked for that could not be done. */
  notes: string[];
  /** How long the master holds a sound back (samples). Cut off. */
  latency: number;
}

/** What every film needs, kept for the next one. */
interface Kit {
  rate: number;
  bank: SoundBank;
  sprites: SpriteBank;
  rack: Rack;
  latency: number;
  missing: string[];
}
let kit: Promise<Kit> | null = null;

async function unpack(rate: number): Promise<Kit> {
  const k: Kit = { rate, bank: new SoundBank({ sampleRate: rate }), sprites: new SpriteBank(), rack: new Rack(), latency: await heldBack(rate), missing: [] };
  await Promise.all([k.bank.ready, k.sprites.loadAll(FOLEY_PACKS)]);
  for (const p of FOLEY_PACKS) if (!k.sprites.held.includes(p)) k.missing.push(`the sounds of “${p}” did not load`);
  for (const name of Object.keys(PIECES)) if (!(await k.rack.prepare(pieceOf(name), true))) k.missing.push(`the band's instruments for “${name}” did not load`);
  if (!(await k.rack.prepare(ROLL_CALL, true))) k.missing.push('the instruments of those who sit in with the music did not load');
  return k;
}

export async function bounce(tape: Tape, o: BounceOptions = {}): Promise<Bounce> {
  const rate = tape.rate || 48000;
  const from = Math.max(0, o.from ?? 0);
  const to = Math.min(o.to ?? Infinity, tape.seconds);
  if (!(to > from)) throw new Error(`nothing to render between ${from} and ${to} s`);

  // Everything that could be asked for is at hand before the clock starts.
  const k = await (kit ??= unpack(rate));
  if (k.rate !== rate) throw new Error('one rate at a time');
  const notes = [...k.missing];
  const loadouts = tape.calls.filter(([, m]) => m === 'applyLoadout').map(([, , a]) => a[0] as { horn?: string; engine?: string });
  const wanted = [DEFAULT_LOADOUT, ...loadouts].flatMap((l) => [`horn-${l.horn}`, `engine-${l.engine}`]);
  await k.sprites.loadAll([...new Set(wanted)].filter((p) => p in SPRITES.packs));
  const voice = new SpeechPlayer({ keep: Infinity });
  const lines = linesOf(tape);
  voice.preload(lines);
  await voice.settled();
  for (const id of lines) if (!voice.has(id)) notes.push(`no recording of “${id}”`);

  const { calls, start, music } = runIn(tape, SETTLE, o.lead ?? 0, (id) => voice.duration(id));
  const C = offlineContextClass()!;
  const zero = Math.round(-start * rate);
  const ctx = new C(2 + 2 * PARTS.length, zero + Math.ceil(to * rate) + k.latency, rate);
  const clockOf = (film: number): number => Math.max(0, film + zero / rate);
  let now = 0;
  const audio = createAudioSystem({ offlineContext: ctx, timeSource: () => now, musicFrom: clockOf(music), stems: true, bank: k.bank, sprites: k.sprites, rack: k.rack, voice, autoUnlock: false });
  const graph = audio.graph!;
  const desk = ctx.createChannelMerger(2 + 2 * PARTS.length);
  const record = (node: AudioNode, first: number): void => {
    const pair = ctx.createChannelSplitter(2);
    node.connect(pair);
    pair.connect(desk, 0, first);
    pair.connect(desk, 1, first + 1);
  };
  graph.output.disconnect();
  record(graph.output, 0);
  PARTS.forEach((p, i) => {
    const node = graph.parts![p];
    node.gain.value = dbToGain(o.gain?.[p] ?? 0);
    record(node, 2 + 2 * i);
  });
  desk.connect(ctx.destination);

  const player = new TapePlayer(calls, audio);
  let rendering: Promise<AudioBuffer> | null = null;
  let told = 0;
  for (;;) {
    const t = player.due(IDLE);
    if (t > to) break;
    const at = Math.max(0, Math.floor((clockOf(t) * rate) / BLOCK) - 1) * BLOCK;
    if (at / rate > ctx.currentTime) {
      const stopped = ctx.suspend(at / rate);
      if (rendering) void ctx.resume();
      else rendering = renderContext(ctx);
      await stopped;
    }
    player.play(t, IDLE, (film) => (now = clockOf(film)));
    if (o.progress && t - told > 5) o.progress((told = t));
  }
  if (rendering) void ctx.resume();
  else rendering = renderContext(ctx);
  const out = await rendering;
  audio.release();
  for (const [method, n] of player.odd) notes.push(`${n} × ${method} could not be followed`);

  const length = Math.round(to * rate) - Math.round(from * rate);
  const first = zero + Math.round(from * rate);
  const pair = (c: number, at: number): Float32Array[] => [0, 1].map((side) => out.getChannelData(c + side).slice(at, at + length));
  const mix = pair(0, first + k.latency);
  const level = dbToGain(MASTER.inputDb);
  const sum = [new Float32Array(length), new Float32Array(length)];
  const parts = Object.fromEntries(
    PARTS.map((p, i) => {
      const x = pair(2 + 2 * i, first);
      x.forEach((side, c) => {
        for (let s = 0; s < length; s++) sum[c][s] += side[s] *= level;
      });
      return [p, x];
    }),
  ) as Record<Part, Float32Array[]>;
  return { rate, mix, parts, sum, notes, latency: k.latency };
}

/** How long the master keeps a sound (samples): two compressors, each looking a few milliseconds ahead. */
async function heldBack(rate: number): Promise<number> {
  const at = Math.round(0.02 * rate);
  const click = new Float32Array(Math.ceil(0.1 * rate));
  click[at] = 0.05;
  const [x] = await throughMaster([click, click], rate);
  let k = 0;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > Math.abs(x[k])) k = i;
  return k - at;
}

/** Whatever has been mixed from the parts, through the game's master: as long as before, held back a little. */
async function throughMaster(x: readonly Float32Array[], rate: number): Promise<Float32Array[]> {
  const ctx = new (offlineContextClass()!)(2, x[0].length, rate);
  // The parts have its input gain already.
  const g = buildMixGraph(ctx, ctx.destination, { musicIR: null, streetIR: null, musicVolume: 1, sfxVolume: 1, master: { ...MASTER, inputDb: 0 } });
  const src = ctx.createBufferSource();
  src.buffer = makeBuffer([...x], rate, ctx);
  src.connect(g.master);
  src.start(0);
  const out = await renderContext(ctx);
  return [0, 1].map((c) => out.getChannelData(c));
}

/** The same, on the sample: its beginning is played to the compressors first, so that they do not begin with a start. */
export async function master(x: readonly Float32Array[], rate: number): Promise<Float32Array[]> {
  const latency = await heldBack(rate);
  const settle = Math.min(x[0].length, Math.round(SETTLE * rate));
  const n = x[0].length;
  const padded = x.map((side) => {
    const y = new Float32Array(settle + n + latency);
    // Backwards, so that it meets the beginning without a step; and from silence.
    for (let i = 0; i < settle; i++) y[settle - 1 - i] = side[i] * Math.min(1, (settle - i) / (0.05 * rate));
    y.set(side, settle);
    return y;
  });
  return (await throughMaster(padded, rate)).map((side) => side.slice(settle + latency, settle + latency + n));
}

// ---------------------------------------------------------------------------------------------
// For tools/audio/bounce.mjs, on the other side of the browser

const files = new Map<string, string>();
const CHUNK = 4 << 20;

export interface BounceReport {
  notes: string[];
  latency: number;
  seconds: number;
  rate: number;
  files: Record<string, { chunks: number; lufs: number; peak: number }>;
}

function hand(report: BounceReport, name: string, x: readonly Float32Array[], rate: number): void {
  const s = analyse(x, rate);
  const text = toBase64(encodeWav(x, rate, 32));
  files.set(name, text);
  report.files[name] = { chunks: Math.ceil(text.length / CHUNK), lufs: s.lufs, peak: s.truePeakDb };
}

/** Bounce, and keep the files to be fetched with `chunkOf`: 'mix', 'sum' (without its master) and the parts asked for. */
export async function bounceFiles(tape: Tape, o: BounceOptions, which: readonly string[]): Promise<BounceReport> {
  const b = await bounce(tape, { ...o, progress: (t) => console.info(`bounce ${Math.round(t)}`) });
  const report: BounceReport = { notes: b.notes, latency: b.latency, seconds: b.mix[0].length / b.rate, rate: b.rate, files: {} };
  files.clear();
  for (const name of which) {
    const x = name === 'mix' ? b.mix : name === 'sum' ? b.sum : b.parts[name as Part];
    if (!x) throw new Error(`no such part: ${name} (there are ${PARTS.join(', ')})`);
    hand(report, name, x, b.rate);
  }
  return report;
}

/** A mix made elsewhere, through the game's master. */
export async function masterFile(x: readonly Float32Array[], rate: number): Promise<BounceReport> {
  const report: BounceReport = { notes: [], latency: 0, seconds: x[0].length / rate, rate, files: {} };
  files.clear();
  hand(report, 'mix', await master(x, rate), rate);
  return report;
}

export function chunkOf(name: string, i: number): string {
  return files.get(name)?.slice(i * CHUNK, (i + 1) * CHUNK) ?? '';
}
