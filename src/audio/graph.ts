/**
 * The mix graph (DESIGN §13.3), built once per context:
 *
 *   stems ─┬────────────── music ─ volume ─ scene ─ duck ─ speech ─ words ─ fall LP ─ pause LP ─┐
 *          └─ sends ─ hall ──┘                                                                  │
 *   effects ─┬───────────────── world ─ speech ─┐                                               ├─ master ─ glue ─ limiter ─ out
 *            └─ sends ─ street reverb ─┘         ├─ scene ─ hush ─ lift LP ─ pause LP ─ volume ──┤
 *   wind, ambience ──────────── ambience speech ─┘                                              │
 *   UI ───────────────────────────────────────────── effects volume ───────────────────────────┤
 *   voices (voicebus.ts) ─────────────────────────── voice volume ─────────────────────────────┘
 *
 * Music, effects and voice volume are the settings. Pause ducks and muffles the music and the
 * world, never the UI. The `speech` gains step back while somebody talks, and `words` takes a dip
 * out of the music where the consonants are. `hush` empties the world for a moment (the giant high
 * five), `lift` hollows it out as the Moon leans in. Works on any BaseAudioContext, so the sandbox renders
 * the same mix offline.
 *
 * For a film (`bounce.ts`) the parts have to come out apart. They then go through the very same faders
 * side by side, two channels each, and are told apart again just before the master (`stems`).
 */
import { MASTER, dbToGain } from './mix';
import { kRate } from './synth/kit';

/** The parts of a film's sound. `world` is what is always there: wind, street, the car itself; `effects` is what happens. */
export const PARTS = ['music', 'voice', 'effects', 'world'] as const;
export type Part = (typeof PARTS)[number];

export interface MixGraph {
  readonly ctx: BaseAudioContext;
  /** Music stems in. */
  readonly music: GainNode;
  /** Music reverb send in. */
  readonly musicSend: GainNode;
  readonly musicVolume: GainNode;
  readonly musicScene: GainNode;
  readonly musicDuck: GainNode;
  /** Down while somebody speaks; and a dip where speech lives (`gain` in dB, 0 at rest). */
  readonly musicSpeech: GainNode;
  readonly musicWords: BiquadFilterNode;
  readonly musicFall: BiquadFilterNode;
  readonly musicPause: BiquadFilterNode;
  /** World effects in (dry). */
  readonly world: GainNode;
  /** World effects reverb send in. */
  readonly worldSend: GainNode;
  readonly worldSpeech: GainNode;
  /** The car's engine and tyres in. */
  readonly car: AudioNode;
  /** Wind and ambience in. */
  readonly ambience: GainNode;
  readonly ambienceSpeech: GainNode;
  readonly worldScene: GainNode;
  /** Down for a moment of silence; and closed while the Moon pulls. */
  readonly worldHush: GainNode;
  readonly worldLift: BiquadFilterNode;
  readonly worldPause: BiquadFilterNode;
  readonly sfxVolume: GainNode;
  /** UI effects in. */
  readonly ui: GainNode;
  readonly uiVolume: GainNode;
  /** The voices, finished; and their sends to the music's hall and the street. */
  readonly voices: AudioNode;
  readonly voiceHall: AudioNode;
  readonly voiceStreet: AudioNode;
  /** With `stems`: each part of the mix, on its way into the master. */
  readonly parts: Readonly<Record<Part, GainNode>> | null;
  readonly master: GainNode;
  readonly glue: DynamicsCompressorNode;
  readonly limiter: DynamicsCompressorNode;
  readonly output: GainNode;
}

export interface GraphOptions {
  musicIR: AudioBuffer | null;
  streetIR: AudioBuffer | null;
  musicVolume: number;
  sfxVolume: number;
  /** Master chain settings (default `MASTER`); for tuning. */
  master?: typeof MASTER;
  /** Keep the parts apart as far as the master (offline only: it costs two more reverbs). */
  stems?: boolean;
}

/** Several signals side by side in one, so that one chain of faders and filters serves them all alike. */
function braid(ctx: BaseAudioContext, strands: readonly (readonly [node: AudioNode, channels: number])[]): AudioNode {
  const all = ctx.createChannelMerger(strands.reduce((n, [, c]) => n + c, 0));
  let first = 0;
  for (const [node, channels] of strands) {
    const apart = ctx.createChannelSplitter(channels);
    node.connect(apart);
    for (let c = 0; c < channels; c++) apart.connect(all, c, first + c);
    first += channels;
  }
  return all;
}

/** And apart again: two channels to each of `ends`. */
function unbraid(ctx: BaseAudioContext, node: AudioNode, ends: readonly AudioNode[]): void {
  const apart = ctx.createChannelSplitter(ends.length * 2);
  node.connect(apart);
  ends.forEach((end, i) => {
    const pair = ctx.createChannelMerger(2);
    apart.connect(pair, i * 2, 0);
    apart.connect(pair, i * 2 + 1, 1);
    pair.connect(end);
  });
}

export function buildMixGraph(ctx: BaseAudioContext, destination: AudioNode, o: GraphOptions): MixGraph {
  const gain = (v: number): GainNode => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const lowpass = (f: number): BiquadFilterNode => {
    const b = kRate(ctx.createBiquadFilter());
    b.type = 'lowpass';
    b.frequency.value = f;
    b.Q.value = 0.5;
    return b;
  };
  const compressor = (c: typeof MASTER.glue): DynamicsCompressorNode => {
    const d = ctx.createDynamicsCompressor();
    d.threshold.value = c.threshold;
    d.knee.value = c.knee;
    d.ratio.value = c.ratio;
    d.attack.value = c.attack;
    d.release.value = c.release;
    return d;
  };
  const reverb = (ir: AudioBuffer | null, input: AudioNode, output: AudioNode): void => {
    if (!ir) return;
    const conv = ctx.createConvolver();
    conv.normalize = false;
    conv.buffer = ir;
    input.connect(conv);
    conv.connect(output);
  };

  const m = o.master ?? MASTER;
  const master = gain(dbToGain(m.inputDb));
  const glue = compressor(m.glue);
  const limiter = compressor(m.limiter);
  const output = gain(dbToGain(m.outputDb));
  master.connect(glue);
  glue.connect(limiter);
  limiter.connect(output);
  output.connect(destination);

  // What a strand of a braid carries is always stereo, whoever is playing into it.
  const strand = (): GainNode => {
    const g = gain(1);
    g.channelCount = 2;
    g.channelCountMode = 'explicit';
    return g;
  };
  let parts: Record<Part, GainNode> | null = null;
  if (o.stems) {
    parts = { music: gain(1), voice: gain(1), effects: gain(1), world: gain(1) };
    for (const p of PARTS) parts[p].connect(master);
  }

  const music = o.stems ? strand() : gain(1);
  const musicSend = gain(1);
  const musicVolume = gain(o.musicVolume);
  const musicScene = gain(1);
  const musicDuck = gain(1);
  const musicSpeech = gain(1);
  const musicWords = kRate(ctx.createBiquadFilter());
  musicWords.type = 'peaking';
  musicWords.frequency.value = 2100;
  musicWords.Q.value = 0.55;
  musicWords.gain.value = 0;
  const musicFall = lowpass(20000);
  const musicPause = lowpass(20000);
  reverb(o.musicIR, musicSend, music);
  let voiceHall = musicSend;
  if (parts) {
    const echo = strand();
    reverb(o.musicIR, (voiceHall = gain(1)), echo);
    braid(ctx, [[music, 2], [echo, 2]]).connect(musicVolume);
  } else music.connect(musicVolume);
  musicVolume.connect(musicScene);
  musicScene.connect(musicDuck);
  musicDuck.connect(musicSpeech);
  musicSpeech.connect(musicWords);
  musicWords.connect(musicFall);
  musicFall.connect(musicPause);
  if (parts) unbraid(ctx, musicPause, [parts.music, parts.voice]);
  else musicPause.connect(master);

  const world = o.stems ? strand() : gain(1);
  const worldSend = gain(1);
  const worldSpeech = gain(1);
  const ambience = gain(1);
  const ambienceSpeech = o.stems ? strand() : gain(1);
  const worldScene = gain(1);
  const worldHush = gain(1);
  const worldLift = lowpass(20000);
  const worldPause = lowpass(20000);
  const sfxVolume = gain(o.sfxVolume);
  reverb(o.streetIR, worldSend, world);
  let car = world;
  let voiceStreet = worldSend;
  ambience.connect(ambienceSpeech);
  if (parts) {
    car = strand();
    const echo = strand();
    reverb(o.streetIR, (voiceStreet = gain(1)), echo);
    braid(ctx, [[world, 2], [car, 2], [echo, 2]]).connect(worldSpeech);
    braid(ctx, [[worldSpeech, 6], [ambienceSpeech, 2]]).connect(worldScene);
  } else {
    world.connect(worldSpeech);
    worldSpeech.connect(worldScene);
    ambienceSpeech.connect(worldScene);
  }
  worldScene.connect(worldHush);
  worldHush.connect(worldLift);
  worldLift.connect(worldPause);
  worldPause.connect(sfxVolume);
  if (parts) unbraid(ctx, sfxVolume, [parts.effects, parts.world, parts.voice, parts.world]);
  else sfxVolume.connect(master);

  const ui = gain(1);
  const uiVolume = gain(o.sfxVolume);
  ui.connect(uiVolume);
  uiVolume.connect(parts?.effects ?? master);

  return {
    ctx,
    music,
    musicSend,
    musicVolume,
    musicScene,
    musicDuck,
    musicSpeech,
    musicWords,
    musicFall,
    musicPause,
    world,
    worldSend,
    worldSpeech,
    car,
    ambience,
    ambienceSpeech,
    worldScene,
    worldHush,
    worldLift,
    worldPause,
    sfxVolume,
    ui,
    uiVolume,
    voices: parts?.voice ?? master,
    voiceHall,
    voiceStreet,
    parts,
    master,
    glue,
    limiter,
    output,
  };
}
